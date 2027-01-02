import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { sideCards, sideList } from '../fixtures/deck';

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
    const text = `Installer: C:${BS}Code${BS}x${BS}Nova_0.7.0_x64-setup.exe (3.86 MiB) see src/app.ts:42:7 and "~/Code/a b/c.txt" -rf --out=a/b https://x.io/a/b ok.`;
    const got = await page.evaluate((a) => (globalThis as any).pathsIn(a.text, a.cwd) as [number, number, string][], { text, cwd: '~/Code/proj' });
    const sep = await js<string>(page, 'FS.sep');
    const paths = got.map((g) => g[2]);
    expect(paths).toContain(`C:${BS}Code${BS}x${BS}Nova_0.7.0_x64-setup.exe`.split(BS).join(sep));
    expect(paths).toContain('~/Code/proj/src/app.ts'.split('/').join(sep));
    expect(paths).toContain('~/Code/a b/c.txt'.split('/').join(sep));
    expect(paths.some((p) => p.includes('io/a/b') || p.includes('--out'))).toBe(false);
  });

  test('a click on an existing path in a terminal: the menu; Show in sidebar selects it; a program asks first', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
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
    await expect.poll(() => js<string[]>(page, `[...document.querySelectorAll(${JSON.stringify(sideList + ' .row.sel')})].map(r=>r.dataset.path)`), { timeout: 8000 }).toEqual([file]);
    await sideCards(page);

    // a program: Open asks first, Cancel leaves everything alone
    await js(page, `void linkOpen(${JSON.stringify(top + '/setup.exe')})`);
    await expect(page.getByText('Opening it runs it with Windows')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Opening it runs it with Windows')).toHaveCount(0);
  });
});

test.describe('wrapped paths in terminal output', { tag: ['@demo', '@terminal'] }, () => {
  test('a full-screen program that takes the mouse (Codex, OpenCode): a link\'s path in brackets, scrolled in under the pointer, gives the menu', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    await js(page, 'closeMenu(true)');
    const file = await js<string>(page, `dfull('nebula-app')+FS.sep+'src'+FS.sep+'index.ts'`);
    const idx = await js<number>(page, `tiles.indexOf(createTerm({cwd:dfull('nebula-app'),x:60,y:70,w:760,h:420,type:null,ai:'codex'}))`);
    const write = (s: string) => page.evaluate(([i, s]) => new Promise<void>((r) => (globalThis as any).eval('tiles')[i as number].term.write(s, () => r())), [idx, s] as const);
    const ESC = String.fromCharCode(27);
    await write(`${ESC}[?1049h${ESC}[?1000h${ESC}[?1003h${ESC}[?1006h${ESC}[2J${ESC}[3;1Honly words on this row, and no path`);
    const spot = await js<{ x: number; y: number }>(
      page,
      `(()=>{const t=tiles[${idx}].term,r=t.element.querySelector('.xterm-screen').getBoundingClientRect();return {x:r.left+18.5*r.width/t.cols,y:r.top+2.5*r.height/t.rows};})()`,
    );
    await page.mouse.move(spot.x - 6, spot.y);
    await page.mouse.move(spot.x, spot.y);
    await page.waitForTimeout(400);
    expect(await js(page, `tiles[${idx}].hoverLink||null`)).toBe(null);
    // the program draws its rows again: the path is under the pointer, which did not move
    await write(`${ESC}[2J${ESC}[3;1Hthe entry (src/index.ts:12) is here`);
    await expect.poll(() => js(page, `tiles[${idx}].hoverLink?.path`), { timeout: 5000 }).toBe(file);
    await page.mouse.click(spot.x, spot.y);
    await expect(page.locator('.menu .mi', { hasText: 'Show in Explorer' })).toBeVisible();
  });

  test('a path wrapped by the program or by the terminal is one link on both rows', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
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

test.describe('paths with spaces in terminal output', { tag: ['@demo', '@terminal'] }, () => {
  test('a path with spaces is one link: plain, with " - ", with brackets, quoted, before a period, wrapped, relative', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('nebula-app')`);
    const sep = await js<string>(page, 'FS.sep');
    const sheet = `${top}${sep}Hotjar recordings Oct-Nov 2026 - by area.xlsx`;
    const plan = `${top}${sep}my notes${sep}plan (final) b.md`;
    const copy = `${top}${sep}Copy (2)`;
    await js(page, `Promise.all([FS.write(${JSON.stringify(sheet)},'x'),FS.write(${JSON.stringify(plan)},'y'),FS.write(${JSON.stringify(copy + sep + 'a.txt')},'z')])`);
    const idx = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(top)},x:60,y:70,w:900,h:420,link:front,type:null});return tiles.indexOf(t);})()`);
    const cols = await js<number>(page, `tiles[${idx}].term.cols`);
    /** Writes the lines on a clear screen; the links on screen row y (1-based) and how many paths that looked up. */
    const links = async (lines: string[], y: number) => {
      const ESC = String.fromCharCode(27);
      const NL = String.fromCharCode(13, 10);
      const out = `${ESC}[2J${ESC}[3J${ESC}[H${lines.join(NL)}${NL}`;
      return js<{ texts: string[]; checks: number }>(
        page,
        `new Promise(done=>{const t=tiles[${idx}],term=t.term;term.write(${JSON.stringify(out)},()=>{
          let p,checks=0;const real=term.registerLinkProvider;term.registerLinkProvider=x=>{p=x;};termLinks({cwd:t.cwd},term,document.createElement('div'));term.registerLinkProvider=real;
          const kind=pathKind;globalThis.pathKind=q=>{checks++;return kind(q);};
          p.provideLinks(${y},ls=>{globalThis.pathKind=kind;done({texts:(ls||[]).map(l=>l.text),checks});});});})`,
      );
    };
    const texts = async (lines: string[], y = 1) => (await links(lines, y)).texts;
    // the user's case: a path with spaces and " - " in a line of output
    expect(await texts([`saved ${sheet} ok`])).toEqual([sheet]);
    // a period at the end of the line is not part of it
    expect(await texts([`saved ${sheet}.`])).toEqual([sheet]);
    // brackets inside the name stay, a bracket around the sentence goes
    expect(await texts([`see ${plan} now`])).toEqual([plan]);
    expect(await texts([`(see ${plan})`])).toEqual([plan]);
    // a folder whose name ends in a bracket
    expect(await texts([`in ${copy} and more`])).toEqual([copy]);
    // quoted: taken whole, with one lookup
    const quoted = await links([`open "${plan}" now`], 1);
    expect(quoted.texts).toEqual([plan]);
    expect(quoted.checks).toBe(1);
    // relative to the terminal's folder
    expect(await texts(['open ./my notes/plan (final) b.md, then'])).toEqual(['./my notes/plan (final) b.md']);
    expect(await texts(['open my notes/plan (final) b.md'])).toEqual([]);
    expect(await texts(['open src/index.ts and the rest'])).toEqual(['src/index.ts']);
    // a path that exists as it stands is never made longer
    const whole = await links([`built ${top}${sep}src${sep}index.ts done and more words`], 1);
    expect(whole.texts).toEqual([`${top}${sep}src${sep}index.ts`]);
    expect(whole.checks).toBe(1);
    // wrapped by the terminal: one link on both rows
    const soft = ['y'.repeat(cols - 30) + ' ' + sheet];
    expect(await texts(soft, 1)).toEqual([sheet]);
    expect(await texts(soft, 2)).toEqual([sheet]);
    // wrapped by a program at a space (the space is gone, the rest is indented)
    const cut = sheet.indexOf(' Oct');
    const hard = ['  ' + 'x'.repeat(cols - 5 - cut) + ' : ' + sheet.slice(0, cut), '  ' + sheet.slice(cut + 1) + ' done'];
    expect(await texts(hard, 1)).toEqual([sheet]);
    expect(await texts(hard, 2)).toEqual([sheet]);
    // only a path that exists is a link
    expect(await texts([`missing ${top}${sep}nope${sep}none here it is`])).toEqual([]);
  });

  test('prose with slashes costs a capped number of lookups', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('nebula-app')`);
    const prose = 'this and/or that either/or neither/nor some C:/nope/x words go on and on and on for a long while here and there and everywhere and/or more of it';
    const got = await page.evaluate((a) => (globalThis as any).pathsIn(a.prose, a.top) as [number, number, string, [number, string][]][], { prose, top });
    const cap = await js<{ line: number; call: number; words: number; base: number }>(page, '({line:TL_MORE,call:TL_CALL,words:TL_WORDS,base:TL_BASE})');
    expect(cap).toEqual({ line: 12, call: 24, words: 8, base: 24 });
    // the longer forms: at most TL_MORE a line, the rooted word first, at most TL_WORDS for one word
    expect(got.reduce((n, c) => n + c[3].length, 0)).toBeLessThanOrEqual(cap.line);
    const rooted = got.find((c) => c[2].startsWith('C:'))!;
    expect(rooted[3].length).toBe(cap.words);
    for (const c of got) expect(c[3].map((m) => m[0])).toEqual([...c[3].map((m) => m[0])].sort((a, b) => b - a));
    // a quoted path and one with a line number get none
    const fixed = await page.evaluate((a) => (globalThis as any).pathsIn(a.text, a.top) as [number, number, string, unknown[]][], { text: 'see "src/a b.ts" and src/index.ts:42:7 for more words', top });
    expect(fixed.map((c) => c[3].length)).toEqual([0, 0]);
    // a hover over a full row of it, joined with its neighbours: never more than the words plus TL_CALL lookups
    const idx = await js<number>(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(top)},x:60,y:70,w:900,h:420,link:front,type:null});return tiles.indexOf(t);})()`);
    const cols = await js<number>(page, `tiles[${idx}].term.cols`);
    const row = (prose + ' ' + prose).slice(0, cols - 2).trimEnd();
    const ESC = String.fromCharCode(27);
    const NL = String.fromCharCode(13, 10);
    const out = `${ESC}[2J${ESC}[3J${ESC}[H${[row, row, row].join(NL)}${NL}`;
    const seen = await js<{ checks: number; links: number; words: number }>(
      page,
      `new Promise(done=>{const t=tiles[${idx}],term=t.term;term.write(${JSON.stringify(out)},()=>{
        let p,checks=0;const real=term.registerLinkProvider;term.registerLinkProvider=x=>{p=x;};termLinks({cwd:t.cwd},term,document.createElement('div'));term.registerLinkProvider=real;
        const kind=pathKind;globalThis.pathKind=q=>{checks++;return kind(q);};
        p.provideLinks(2,ls=>{globalThis.pathKind=kind;done({checks,links:(ls||[]).length,words:pathsIn(${JSON.stringify(row)},t.cwd).length});});});})`,
    );
    expect(seen.links).toBe(0);
    // the row is read three times (its own line, and joined with its neighbours both ways): each word once per reading at most,
    // and never more than TL_CALL longer forms over all of them
    expect(seen.checks).toBeLessThanOrEqual(seen.words * 7 + cap.call);
    expect(seen.checks).toBeGreaterThan(0);

    // a word of punctuation only (" - ") is not one of the TL_WORDS words: eight names joined by dashes are all tried
    const dashed = await page.evaluate((top) => (globalThis as any).pathsIn('C:/nope/a - b - c - d - e - f - g - h - i tail more', top) as [number, number, string, [number, string][]][], top);
    expect(dashed[0][3].map((m) => m[1].split(' ').pop()).join('')).toBe('ihgfedcb');
    // ... and a run of nothing but dashes ends by itself
    const run = await page.evaluate((top) => (globalThis as any).pathsIn('C:/nope/a ' + '- '.repeat(40) + 'b', top) as [number, number, string, unknown[]][], top);
    expect(run[0][3].length).toBe(0);

    // one word is asked about once, also while its answer is still on its way (the demo asks by listing the folder)
    const once = await js<{ lists: number; kinds: (string | null)[]; later: number }>(
      page,
      `(async()=>{let lists=0;const real=FS.list;FS.list=p=>{lists++;return real(p);};
        try{const p=${JSON.stringify(top)}+'/src/never-there-'+Date.now()+'.ts';const kinds=await Promise.all([pathKind(p),pathKind(p),pathKind(p)]);const n=lists;await pathKind(p);return {lists:n,kinds,later:lists};}
        finally{FS.list=real;}})()`,
    );
    expect(once).toEqual({ lists: 1, kinds: [null, null, null], later: 1 });

    // a line of sixty different words: at most TL_BASE are asked about as they stand, plus at most TL_CALL longer forms
    const many = Array.from({ length: 60 }, (_, i) => 'd' + String(i).padStart(2, '0') + '/x').join(' ');
    const crowd = await js<{ lists: number; links: number; words: number }>(
      page,
      `new Promise(done=>{const t=tiles[${idx}],term=t.term;term.write(${JSON.stringify(`${ESC}[2J${ESC}[3J${ESC}[H${many}${NL}`)},()=>{
        let p,lists=0;const reg=term.registerLinkProvider;term.registerLinkProvider=x=>{p=x;};termLinks({cwd:t.cwd},term,document.createElement('div'));term.registerLinkProvider=reg;
        const real=FS.list;FS.list=q=>{lists++;return real(q);};TL_SEEN.clear();
        p.provideLinks(1,ls=>{FS.list=real;done({lists,links:(ls||[]).length,words:pathsIn(${JSON.stringify(many)},t.cwd).length});});});})`,
    );
    expect(crowd.words).toBe(60);
    expect(crowd.links).toBe(0);
    expect(crowd.lists).toBeGreaterThan(0);
    expect(crowd.lists).toBeLessThanOrEqual(cap.base + cap.call);
  });
});

test.describe('paths in terminal output (app)', { tag: ['@app', '@terminal'] }, () => {
  test('a real Windows path with spaces is one link: a click on any word of it gives the menu, Open peeks at the file', async ({ app, sandbox }) => {
    const { page } = app;
    const file = path.join(sandbox, 'notes', 'Hotjar recordings Oct-Nov 2026 - by area.txt');
    fs.writeFileSync(file, 'by area\n');
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
    const t = `tiles.find(t=>t.term)`;
    await expect.poll(() => js<string>(page, `ckLines(${t},20).join(' ')`), { timeout: 20_000 }).toContain('>');
    await page.locator('section.tile .term').first().click();
    await typeText(page, `echo "wrote ${file}."`);
    await page.keyboard.press('Enter');
    const row = `(()=>{const b=${t}.term.buffer.active;for(let i=b.length-1;i>=0;i--)if(b.getLine(i).translateToString(true).startsWith('wrote '))return i;return -1;})()`;
    await expect.poll(() => js<number>(page, row), { timeout: 15_000 }).toBeGreaterThan(-1);
    /** The middle of the output's character at index i (it may have wrapped onto the next rows). */
    const at = (i: number) =>
      js<{ x: number; y: number }>(
        page,
        `(()=>{const term=${t}.term,sc=term.element.querySelector('.xterm-screen').getBoundingClientRect(),i=${i};
          return {x:sc.left+(i%term.cols+.5)*sc.width/term.cols,y:sc.top+(${row}+Math.floor(i/term.cols)-term.buffer.active.viewportY+.5)*sc.height/term.rows};})()`,
      );
    // the first word, and one after the spaces: both are the whole file
    for (const i of [8, 'wrote '.length + file.length - 4]) {
      const spot = await at(i);
      await page.mouse.move(spot.x - 4, spot.y);
      await page.mouse.move(spot.x, spot.y);
      await expect.poll(() => js(page, `${t}.hoverLink?.path`), { timeout: 5000 }).toBe(file);
    }
    const spot = await at('wrote '.length + file.length - 4);
    await page.mouse.click(spot.x, spot.y);
    await expect(page.locator('.menu .mi', { hasText: 'Show in Explorer' })).toBeVisible();
    await page.locator('.menu .mi', { hasText: 'Open' }).first().click();
    await expect(page.locator('.peek')).toContainText('by area.txt');
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek')).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });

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
    await js(page, "desktop.nova.clipText=()=>Promise.resolve(null);desktop.nova.clipRead=()=>Promise.resolve({paths:[],cut:false});desktop.nova.clipImage=()=>Promise.resolve(null)");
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

/** Writes the lines on a clear screen of a new terminal in `cwd`; the links on row y: their text and the file they open. */
const linksIn = (page: Page, cwd: string, lines: string[], y: number) => {
  const ESC = String.fromCharCode(27);
  const out = `${ESC}[2J${ESC}[3J${ESC}[H${lines.join(String.fromCharCode(13, 10))}`;
  return js<[string, string][]>(
    page,
    `new Promise(done=>{const t=createTerm({cwd:${JSON.stringify(cwd)},x:60,y:70,w:900,h:420,link:front,type:null}),term=t.term;
      term.write(${JSON.stringify(out)},()=>{let p;const real=term.registerLinkProvider,o={cwd:t.cwd};term.registerLinkProvider=x=>{p=x;};termLinks(o,term,document.createElement('div'));term.registerLinkProvider=real;
        p.provideLinks(${y},ls=>{const got=(ls||[]).map(l=>{l.hover();return [l.text,o.hoverLink.path];});closeTile(t);done(got);});});})`,
  );
};

test.describe('the end of a path in terminal output', { tag: ['@demo', '@terminal'] }, () => {
  test('a folder and file from deeper in the project is a link to it', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('nebula-app')`);
    await js(page, `FS.write(${JSON.stringify(top + '/notes/2026/evidence/a.jpg')},'x')`);
    const line = 'The comparison is in evidence\\a.jpg. It and/or evidence\\none.jpg';
    expect(await linksIn(page, top, [line], 1)).toEqual([['evidence\\a.jpg', top + '/notes/2026/evidence/a.jpg']]);
  });

  test('a file name alone is a link; several files with that name: a click asks which', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('nebula-app')`);
    const files = ['/shop/cart.js', '/cart.js', '/admin/cart.js', '/shop/only.js'].map((f) => top + f);
    await js(page, `Promise.all(${JSON.stringify(files)}.map(f=>FS.write(f,'x')))`);
    // one file; not a sentence's words, a version, an address, a mail address, a longer path or a name nothing has
    const line = 'Fixed only.js:42. See e.g. v1.2.3, https://x.io/only.js, a@only.js, nope/only.js and none.js';
    expect(await linksIn(page, top, [line], 1)).toEqual([['only.js', top + '/shop/only.js']]);
    // several: the window's own folder first
    expect(await linksIn(page, top, ['in (cart.js),'], 1)).toEqual([['cart.js', top + '/cart.js']]);
    await js(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(top)},x:60,y:70,w:760,h:420,link:front,type:null});globalThis.nameTile=t;})()`);
    await js(page, `new Promise(r=>nameTile.term.write(${JSON.stringify('\u001b[2J\u001b[Hcart.js')},r))`);
    const at = await js<{ x: number; y: number }>(page, `(()=>{const r=nameTile.term.element.querySelector('.xterm-screen').getBoundingClientRect();return {x:r.left+20,y:r.top+8};})()`);
    const hover = async () => {
      // a closing menu fades out on top of the link
      await expect(page.locator('.menu')).toHaveCount(0);
      await page.mouse.move(at.x + 4, at.y + 120);
      await page.mouse.move(at.x, at.y);
      await expect.poll(() => js(page, `nameTile.hoverLink?.all?.length`), { timeout: 5000 }).toBe(3);
    };
    const row = (s: string) => page.locator('.menu .mi', { hasText: s });
    await hover();
    await page.mouse.click(at.x, at.y);
    await expect(page.locator('.menu .hd')).toHaveText('Which cart.js?');
    expect((await page.locator('.menu .mi .nm').allTextContents()).map((s) => s.trim()).sort()).toEqual(['This folder', 'admin', 'shop']);
    await expect(page.locator('.menu .mi .nm').first()).toHaveText('This folder');
    // the pick gets the usual menu
    await row('admin').click();
    await expect(row('Copy path')).toBeVisible();
    await page.keyboard.press('Escape');
    // Ctrl+click: the pick opens at once
    await hover();
    await page.keyboard.down('Control');
    await page.mouse.click(at.x, at.y);
    await page.keyboard.up('Control');
    await row('shop').click();
    await expect(page.locator('.peek')).toBeVisible();
  });
});

test.describe('the end of a path in terminal output (app)', { tag: ['@app', '@terminal'] }, () => {
  test('is found in a git-ignored folder, the newest of several, and opens on a click', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    const top = path.join(sandbox, 'beta');
    const name = 'polish-07-crest-pictures-mockup-against-game.txt';
    const put = (run: string, age: number) => {
      const f = path.join(top, '.agent-notes', run, 'evidence', name);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, run);
      const at = Date.now() / 1000 - age;
      fs.utimesSync(f, at, at);
      return f;
    };
    fs.appendFileSync(path.join(top, '.gitignore'), '\n.agent-notes/\n');
    put('old', 900);
    const file = put('new', 5);
    // the user's case, as Claude Code prints it: colored, on an indented second row
    const said = `evidence\\${name}`;
    const rows = ['- Crest pictures: they are redrawn with smooth curves and sit close to the mockup. It is a', `  sharp star again. The comparison is in \u001b[34m${said}\u001b[39m.`];
    expect(await linksIn(page, top, rows, 2)).toEqual([[said, file]]);
    // a file that is there from the window's folder still wins
    fs.mkdirSync(path.join(top, 'evidence'));
    fs.writeFileSync(path.join(top, 'evidence', name), 'here');
    await js(page, 'TL_SEEN.clear()');
    expect(await linksIn(page, top, rows, 2)).toEqual([[said, path.join(top, 'evidence', name)]]);
    fs.rmSync(path.join(top, 'evidence'), { recursive: true });
    await js(page, `TL_SEEN.clear();linkDefault(${JSON.stringify(file)},'file')`);
    await expect(page.locator('.peek')).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
