import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { sideCards, sideOpen, sideRow } from '../fixtures/deck';

/** Gives the first terminal the keys with a real click on a blank spot (its bottom row, right of the middle): the middle
 *  can be a path link in the demo's output, whose menu would take the focus. */
async function clickTerm(page: Page, sel = 'section.tile .xterm') {
  const box = (await page.locator(sel).first().boundingBox())!;
  await page.locator(sel).first().click({ position: { x: Math.round(box.width * 0.62), y: Math.round(box.height - 6) } });
}

/**
 * Spotlight search (round 9, variant 1): one centered bar for file names (Shift twice) and search in
 * files (Ctrl+Shift+F). In the app it runs on Rust (the file name index under the sidebar root, kept
 * current by its watcher; ripgrep's crates for contents, streamed and cancellable); in the demo on the
 * sample files. The same checks run in both worlds, on the same few files ("crowns"), which the app
 * test writes into the sandbox from outside Helm and the demo test adds to the sample files.
 *
 * Keys go by name (Shift, Tab, Enter, Control+Shift+F by its code), text goes in with insertText.
 */

type World = 'app' | 'demo';
const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);

const bar = (page: Page) => page.locator('.spot');
const input = (page: Page) => page.locator('.spot .sp-in');
const status = (page: Page) => page.locator('.spot .sp-st');
const fileRows = (page: Page) => page.locator('.spot .sp-vr.f');
const nameRows = (page: Page) => page.locator('.spot .sp-nr');

/** What each world searches: a project folder, the files written there, a name query and its file. */
type Data = { root: string; proj: string; sep: string; nameQ: string; name: string; nameProj: string };

async function shiftTwice(page: Page) {
  await page.keyboard.press('Shift');
  await page.keyboard.press('Shift');
}
/** Whether the bar is open (it does not exist before its first use). */
const isOpen = (page: Page) => page.evaluate(() => !!document.querySelector('.spot.on'));
async function closeAll(page: Page) {
  if (await isOpen(page)) await page.keyboard.press('Escape');
  await read(page, 'closePeek(true)');
  await expect.poll(() => isOpen(page)).toBe(false);
}
/** Focus somewhere that is not a terminal or an editor (the sidebar). */
async function focusSidebar(page: Page) {
  await page.locator('#deck-list').focus();
}
/** "<b>7</b> matches in <b>3</b> files, 12 ms" as numbers, once the search is done. */
async function done(page: Page): Promise<{ matches: number; files: number }> {
  await expect(status(page)).toHaveText(/^\d[\d,]*\+? matches in \d[\d,]* files, \d+ ms$/, { timeout: 15_000 });
  const m = (await status(page).textContent())!.match(/^([\d,]+)\+? matches in ([\d,]+) files/)!;
  return { matches: Number(m[1].replace(/,/g, '')), files: Number(m[2].replace(/,/g, '')) };
}
async function contentSearch(page: Page, q: string) {
  if (!(await isOpen(page)) || (await bar(page).getAttribute('data-mode')) !== 'content') {
    await focusSidebar(page);
    await page.keyboard.press('Control+Shift+KeyF');
  }
  await expect(bar(page)).toHaveAttribute('data-mode', 'content');
  await input(page).fill('');
  await typeText(page, q);
  return done(page);
}

const CROWNS: [string, string][] = [
  ['src/crowns.ts', 'const Crowns = 1;\nlet crowns = crowns + 1;\nconst crownsTotal = 2;\n'],
  ['src/crowns.test.ts', 'expect(crowns).toBe(1);\n'],
  ['docs/crowns.md', '# Crowns\n\nEarn crowns per hunt.\n'],
];

/** The world's root and its search files. The app writes them from outside Helm (the watcher and the walk see them). */
async function setup(page: Page, w: World, sandbox?: string): Promise<Data> {
  if (w === 'app') {
    await expect.poll(() => read<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 30_000 }).toBeGreaterThan(0);
    for (const [rel, text] of CROWNS) {
      const p = path.join(sandbox!, 'beta', rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, text);
    }
    await expect.poll(() => read<boolean>(page, 'IDX.ready'), { timeout: 20_000 }).toBe(true);
    // the watcher brings the new files into the index
    await expect.poll(() => read<number>(page, 'IDX.files'), { timeout: 10_000 }).toBeGreaterThanOrEqual(9);
    return { root: sandbox!, proj: 'beta', sep: '\\', nameQ: 'apjs', name: 'app.js', nameProj: 'alpha' };
  }
  await expect(page.locator('section.tile')).toHaveCount(3);
  await page.evaluate((files) => {
    const F = (globalThis as any).eval('FILES');
    for (const [rel, text] of files) F['nebula-app/' + rel] = text;
  }, CROWNS);
  return { root: '~/Code', proj: 'nebula-app', sep: '/', nameQ: 'srvr', name: 'server.ts', nameProj: 'nebula-app' };
}

type Body = (page: Page, errors: string[], w: World, d: Data) => Promise<void>;
const bodies: [string, Body][] = [];

bodies.push(['Shift twice opens file names: recent files first, fuzzy results with marked letters and the project; Enter peeks, Ctrl+Enter pins', async (page, errors, w, d) => {
  await focusSidebar(page);
  await shiftTwice(page);
  await expect(bar(page)).toHaveClass(/\bon\b/);
  await expect(bar(page)).toHaveAttribute('data-mode', 'names');
  await expect(input(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect.poll(() => isOpen(page)).toBe(false);

  // another key between the taps: no search
  await focusSidebar(page);
  await page.keyboard.press('Shift');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift');
  await page.waitForTimeout(150);
  expect(await isOpen(page)).toBe(false);
  // nor two Shift+clicks (selecting a range in the sidebar); first a pause, so the last tap above does not pair up
  await page.waitForTimeout(500);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.down('Shift');
    await page.locator('#deck-list .pcard').first().click();
    await page.keyboard.up('Shift');
  }
  await page.waitForTimeout(150);
  expect(await isOpen(page)).toBe(false);
  await read(page, 'selectRow(null)');
  // nor Alt+Shift (a keyboard layout switch) followed by a capital letter
  await focusSidebar(page);
  await page.keyboard.press('Alt+Shift');
  await page.keyboard.press('Shift+KeyA');
  await page.waitForTimeout(150);
  expect(await isOpen(page)).toBe(false);
  // nor Shift held a while, twice
  await page.waitForTimeout(500);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.down('Shift');
    await page.waitForTimeout(350);
    await page.keyboard.up('Shift');
  }
  await page.waitForTimeout(150);
  expect(await isOpen(page)).toBe(false);
  // nor both Shift keys pressed together (left and right at once), twice, or once and then a single tap
  await page.waitForTimeout(500);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('ShiftRight');
    await page.keyboard.up('ShiftRight');
    await page.keyboard.up('ShiftLeft');
  }
  await page.keyboard.press('ShiftLeft');
  await page.waitForTimeout(150);
  expect(await isOpen(page)).toBe(false);
  // while one tap of the right Shift and one of the left still counts
  await page.waitForTimeout(500);
  await page.keyboard.press('ShiftRight');
  await page.keyboard.press('ShiftLeft');
  await expect.poll(() => isOpen(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => isOpen(page)).toBe(false);
  // nor in a text field such as the sidebar's folder box (the setting is off); the deck's root pill turns into it on a click
  await page.locator('.root-pill').click();
  await expect(page.locator('#root-in')).toBeFocused();
  await page.waitForTimeout(500);
  await shiftTwice(page);
  await page.waitForTimeout(150);
  expect(await isOpen(page)).toBe(false);
  await page.waitForTimeout(500);

  // a file peeked before is listed first, before anything is typed
  const recent = [d.root, d.proj, 'docs', 'crowns.md'].join(d.sep);
  await read(page, `openPeek(${JSON.stringify(recent)})`);
  await expect(page.locator('.peek.on')).toBeVisible();
  await read(page, 'closePeek(true)');
  await focusSidebar(page);
  await shiftTwice(page);
  await expect(page.locator('.spot .sp-nh')).toHaveText(/recent files/i);
  await expect(nameRows(page).first()).toHaveAttribute('data-tip', recent);
  await expect(nameRows(page).first().locator('.when')).toHaveText('just now');

  // fuzzy: letters may skip; the matched ones are marked, the project chip names the git project
  await typeText(page, d.nameQ);
  await expect(nameRows(page).first().locator('.tx b')).toHaveText(d.name);
  const marked = await nameRows(page).first().locator('.sp-fz').allTextContents();
  expect(marked.join('').toLowerCase()).toBe(d.nameQ);
  await expect(nameRows(page).first().locator('.sp-pj span')).toHaveText(d.nameProj);
  await expect(status(page)).toHaveText(/^\d+ of \d+ files, [\d.]+ ms$/);

  // Enter peeks the highlighted file and closes the bar
  await page.keyboard.press('Enter');
  await expect(page.locator('.peek.on .peek-head b')).toHaveText(d.name);
  expect(await isOpen(page)).toBe(false);
  await read(page, 'closePeek(true)');

  // Ctrl+Enter pins it as a window
  await focusSidebar(page);
  await shiftTwice(page);
  await expect(input(page)).toHaveValue(d.nameQ);
  await expect(nameRows(page).first().locator('.tx b')).toHaveText(d.name);
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => read<string[]>(page, "tiles.filter(t=>t.kind==='file').map(t=>baseName(t.path))")).toContain(d.name);
  await read(page, "for(const t of tiles.filter(t=>t.kind==='file'))requestClose(t)");
  expect(errors).toEqual([]);
}]);

bodies.push(['Shift twice stays with a terminal unless Settings > Terminals allows it', async (page, errors, w) => {
  await clickTerm(page);
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.xterm'))).toBe(true);
  await shiftTwice(page);
  await page.waitForTimeout(150);
  expect(await isOpen(page)).toBe(false);
  // the switch in Settings > Terminals (off by default)
  await page.keyboard.press('Control+Comma');
  await page.locator('.prefs .pf-it[data-sec="terminal"]').click();
  const sw = page.locator('.prefs [data-sw="shiftSearch"]');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.prefs [data-out="index"]')).toContainText('Skips .git, node_modules');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  await clickTerm(page);
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.xterm'))).toBe(true);
  await shiftTwice(page);
  await expect(bar(page)).toHaveClass(/\bon\b/);
  // the bar's field has the focus before Esc: an Esc sent a frame early goes to the terminal and the bar stays
  await expect(input(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bar(page)).not.toHaveClass(/\bon\b/);
  // the focus goes back to the terminal
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.xterm'))).toBe(true);
  await read(page, 'SET.shiftSearch=false;applySettings(true)');
  expect(errors).toEqual([]);
}]);

bodies.push(['Ctrl+Shift+F opens search in files; Tab, "/" and "#" switch; Backspace in an empty box goes back', async (page, errors) => {
  await focusSidebar(page);
  await page.keyboard.press('Control+Shift+KeyF');
  await expect(bar(page)).toHaveAttribute('data-mode', 'content');
  await expect(page.locator('.spot .sp-flt')).toBeVisible();
  await expect(page.locator('.spot .sp-tok')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(bar(page)).toHaveAttribute('data-mode', 'names');
  await expect(page.locator('.spot .sp-flt')).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(bar(page)).toHaveAttribute('data-mode', 'content');
  // Ctrl+Shift+F again closes it
  await page.keyboard.press('Control+Shift+KeyF');
  await expect.poll(() => isOpen(page)).toBe(false);
  for (const prefix of ['/', '#']) {
    await focusSidebar(page);
    await shiftTwice(page);
    await expect(bar(page)).toHaveAttribute('data-mode', 'names');
    await input(page).fill('');
    await typeText(page, prefix);
    await expect(bar(page)).toHaveAttribute('data-mode', 'content');
    await expect(input(page)).toHaveValue('');
    await page.keyboard.press('Backspace');
    await expect(bar(page)).toHaveAttribute('data-mode', 'names');
    await page.keyboard.press('Escape');
  }
  // works from a terminal too
  await clickTerm(page);
  await page.keyboard.press('Control+Shift+KeyF');
  await expect(bar(page)).toHaveAttribute('data-mode', 'content');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
}]);

bodies.push(['search in files: grouped by file with counts and the time, a preview, Enter peeks at the line with the match marked, Ctrl+Enter pins', async (page, errors, w, d) => {
  const r = await contentSearch(page, 'crowns');
  expect(r).toEqual({ matches: 7, files: 3 });
  await expect(fileRows(page)).toHaveCount(3);
  const counts = await fileRows(page).locator('.cnt').allTextContents();
  expect(counts.map(Number).sort()).toEqual([1, 2, 4]);
  for (const t of await page.locator('.spot .sp-vr.l mark').allTextContents()) expect(t.toLowerCase()).toBe('crowns');
  // the first match is selected and previewed in context
  await expect(page.locator('.spot .sp-vr.l.sel')).toHaveCount(1);
  await expect(page.locator('.spot .sp-pv .sp-cl.cur mark').first()).toHaveText(/crowns/i);

  // move to the second line of crowns.ts and peek it
  const rows = await read<{ t: string; rel: string; n: number }[]>(page, "SP.c.rows.map(r=>({t:r.t,rel:r.g.rel,n:r.t==='l'?r.h.n:0}))");
  const target = rows.findIndex((x) => x.t === 'l' && x.rel.endsWith('crowns.ts') && x.n === 2);
  expect(target).toBeGreaterThan(0);
  const sel = await read<number>(page, 'SP.c.vl.sel');
  const step = target > sel ? 'ArrowDown' : 'ArrowUp';
  for (let i = 0; i < Math.abs(target - sel); ) {
    await page.keyboard.press(step);
    i = Math.abs((await read<number>(page, 'SP.c.vl.sel')) - sel);
  }
  await expect(page.locator('.spot .sp-pv .sp-pv-h .ln')).toHaveText(':2');
  await page.keyboard.press('Enter');
  const pk = page.locator('.peek.on');
  await expect(pk.locator('.peek-head b')).toHaveText('crowns.ts');
  await expect(pk.locator('.ed-cur')).toBeVisible();
  expect(await read<number>(page, 'peek.v.line')).toBe(2);
  await expect(pk.locator('.ed-find mark')).toHaveCount(4);
  await expect(pk.locator('.mc')).toHaveText('2 of 3 lines');
  // Enter and Shift+Enter step through the matching lines
  await page.keyboard.press('Enter');
  await expect(pk.locator('.mc')).toHaveText('3 of 3 lines');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await expect(pk.locator('.mc')).toHaveText('1 of 3 lines');
  // Ctrl+Enter pins it at that line
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.peek.on')).toHaveCount(0);
  await expect.poll(() => read<number>(page, "tiles.find(t=>t.kind==='file'&&baseName(t.path)==='crowns.ts')?.view.line||0")).toBe(1);
  const tile = page.locator('section.tile.k-file', { hasText: 'crowns.ts' });
  await expect(tile.locator('.ed-cur')).toBeVisible();

  // Ctrl+Enter from the results pins too
  await page.keyboard.press('Control+Shift+KeyF');
  await expect(input(page)).toHaveValue('crowns');
  await done(page);
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => isOpen(page)).toBe(false);
  await read(page, "for(const t of tiles.filter(t=>t.kind==='file'))requestClose(t)");
  expect(errors).toEqual([]);
}]);

bodies.push(['filters: match case, whole word, regex, include and exclude', async (page, errors) => {
  await contentSearch(page, 'crowns');
  const tg = (t: string) => page.locator(`.spot .sp-tg[data-t="${t}"]`);
  // Alt+C: match case
  await page.keyboard.press('Alt+KeyC');
  await expect(tg('cs')).toHaveAttribute('aria-pressed', 'true');
  await input(page).fill('Crowns');
  expect(await done(page)).toEqual({ matches: 2, files: 2 });
  await page.keyboard.press('Alt+KeyC');
  // Alt+W: whole word (crownsTotal is not one)
  await input(page).fill('crowns');
  await page.keyboard.press('Alt+KeyW');
  await expect(tg('ww')).toHaveAttribute('aria-pressed', 'true');
  expect(await done(page)).toEqual({ matches: 6, files: 3 });
  await page.keyboard.press('Alt+KeyW');
  // Alt+R: a regular expression; a broken one says so
  await page.keyboard.press('Alt+KeyR');
  await expect(tg('rx')).toHaveAttribute('aria-pressed', 'true');
  await input(page).fill('crowns\\w+');
  expect(await done(page)).toEqual({ matches: 1, files: 1 });
  await input(page).fill('crowns(');
  await expect(status(page)).toHaveClass(/\berr\b/);
  await tg('rx').click();
  // include and exclude globs
  await input(page).fill('crowns');
  await page.locator('.spot [data-g="inc"]').fill('*.ts');
  await page.locator('.spot [data-g="exc"]').fill('*.test.*');
  expect(await done(page)).toEqual({ matches: 4, files: 1 });
  await page.locator('.spot [data-g="inc"]').fill('docs/**');
  await page.locator('.spot [data-g="exc"]').fill('');
  expect(await done(page)).toEqual({ matches: 2, files: 1 });
  await page.locator('.spot [data-g="inc"]').fill('');
  expect(await done(page)).toEqual({ matches: 7, files: 3 });
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
}]);

bodies.push(['right-click a folder: Search in this folder; the scope menu goes back to everything', async (page, errors, w, d) => {
  await closeAll(page);
  const projPath = [d.root, d.proj].join(d.sep);
  const src = [projPath, 'src'].join(d.sep);
  const row = (p: string) => page.locator(sideRow(p));
  // the project's drawer (a folder written after it was listed shows once the sidebar catches up)
  await sideOpen(page, projPath);
  if (!(await row(src).isVisible())) await read(page, `syncListings?.()`).catch(() => {});
  await expect(row(src)).toBeVisible({ timeout: 10_000 });
  await row(src).click({ button: 'right' });
  await expect(page.locator('.menu .mi', { hasText: 'Search in ' + d.proj })).toBeVisible();
  await page.locator('.menu .mi', { hasText: 'Search in this folder' }).click();
  await expect(bar(page)).toHaveAttribute('data-mode', 'content');
  await expect(page.locator('.spot .sp-scope')).toHaveClass(/\bfolder\b/);
  await expect(page.locator('.spot .sp-scope .nm')).toHaveText([d.proj, 'src'].join(d.sep));
  await input(page).fill('');
  await typeText(page, 'crowns');
  expect(await done(page)).toEqual({ matches: 5, files: 2 });
  // the scope menu: everything again
  await page.locator('.spot .sp-scope').click();
  await page.locator('.menu .mi', { hasText: 'everything' }).click();
  await expect(page.locator('.spot .sp-scope')).not.toHaveClass(/\bfolder\b/);
  expect(await done(page)).toEqual({ matches: 7, files: 3 });
  await page.keyboard.press('Escape');
  await sideCards(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['typing fast leaves only the last query\'s results', async (page, errors) => {
  await contentSearch(page, 'crowns');
  // each keystroke starts a search (after the light debounce); a new one cancels the running one
  await input(page).fill('');
  for (const q of ['e', 'ex', 'exp', 'expe', 'expect']) {
    await input(page).fill(q);
    await page.waitForTimeout(q.length % 2 ? 130 : 20);
  }
  await done(page);
  for (const t of await page.locator('.spot .sp-vr.l mark').allTextContents()) expect(t.toLowerCase()).toBe('expect');
  const files = await read<string[]>(page, "SP.c.rows.filter(r=>r.t==='f').map(r=>baseName(r.g.path))");
  expect(files).toContain('crowns.test.ts');
  for (const f of files) expect(await read<boolean>(page, `SP.c.rows.filter(r=>r.t==='f'&&baseName(r.g.path)==='${f}').every(r=>r.g.lines.every(l=>/expect/i.test(l.text)))`)).toBe(true);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
}]);

bodies.push(['thousands of hits keep the DOM rows bounded (virtualized list)', async (page, errors, w, d) => {
  const files: [string, string][] = [];
  for (let i = 0; i < 12; i++) files.push([`many/needles-${i}.txt`, Array.from({ length: 400 }, (_, j) => `needle ${i}-${j}`).join('\n') + '\n']);
  if (w === 'app') {
    for (const [rel, text] of files) {
      const p = path.join(d.root, 'notes', rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, text);
    }
  } else {
    await page.evaluate((fs) => {
      const F = (globalThis as any).eval('FILES');
      for (const [rel, text] of fs) F['notes/' + rel] = text;
    }, files);
  }
  const r = await contentSearch(page, 'needle');
  expect(r).toEqual({ matches: 4800, files: 12 });
  expect(await read<number>(page, 'SP.c.rows.length')).toBe(4812);
  const domRows = () => page.evaluate(() => document.querySelectorAll('.spot .sp-vr').length);
  expect(await domRows()).toBeLessThan(80);
  // scrolled to the end: still bounded, and the last rows are drawn
  await page.locator('.spot .sp-vs').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.spot .sp-vr.l .ln')].some((e) => e.textContent === '400'))).toBe(true);
  expect(await domRows()).toBeLessThan(80);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
}]);

/* ---------------- both worlds ---------------- */

test.describe('search (app)', { tag: ['@app', '@search'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies)
    test(name, async ({ app, sandbox }) => {
      const d = await setup(app.page, 'app', sandbox);
      await body(app.page, app.consoleErrors, 'app', d);
    });

  test('the index skips Helm\'s own folders, and files made, renamed or deleted outside Helm show up and go without a restart', async ({ app, sandbox }) => {
    const { page } = app;
    await setup(page, 'app', sandbox);
    // the sandbox holds Helm's logs and WebView2 profile: never indexed
    const info = await page.evaluate(() => (globalThis as any).eval('desktop').helm.indexInfo());
    expect(info.files).toBeLessThan(100);
    expect(info.repos.map((r: string) => path.basename(r)).sort()).toEqual(['alpha', 'beta']);
    await closeAll(page);
    await focusSidebar(page);
    await shiftTwice(page);
    await input(page).fill('');
    await typeText(page, 'zebrafile');
    await expect(page.locator('.spot .sp-names .sp-empty')).toContainText('No file names match');
    const made = path.join(sandbox, 'notes', 'zebrafile-e2e.md');
    fs.writeFileSync(made, '# zebra\n');
    await expect(nameRows(page).first().locator('.tx b')).toHaveText('zebrafile-e2e.md', { timeout: 5_000 });
    const moved = path.join(sandbox, 'notes', 'zebrafile-moved.md');
    fs.renameSync(made, moved);
    await expect(nameRows(page).first().locator('.tx b')).toHaveText('zebrafile-moved.md', { timeout: 5_000 });
    await expect(nameRows(page)).toHaveCount(1);
    fs.rmSync(moved);
    await expect(page.locator('.spot .sp-names .sp-empty')).toContainText('No file names match', { timeout: 5_000 });
    // a folder moved in comes with everything in it
    const tmp = path.join(sandbox, 'zebra-tmp');
    fs.mkdirSync(path.join(tmp, 'deep'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'deep', 'zebrafile-deep.ts'), 'x\n');
    fs.renameSync(tmp, path.join(sandbox, 'beta', 'zebra-dir'));
    await expect(nameRows(page).first().locator('.tx b')).toHaveText('zebrafile-deep.ts', { timeout: 5_000 });
    await expect(nameRows(page).first().locator('.sp-pj span')).toHaveText('beta');
    await page.keyboard.press('Escape');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('search safety (app)', { tag: ['@app', '@search'] }, () => {
  /** Answers from the page within `ms`, or "stuck" when its main thread is busy. */
  const responsive = (page: Page, ms = 3000) =>
    Promise.race([page.evaluate(() => 'ok'), new Promise<string>((r) => setTimeout(() => r('stuck'), ms))]);

  test('a regex that would hang the browser\'s engine never runs in the page: the preview and the peek mark only what Rust found', async ({ app, sandbox }) => {
    const { page } = app;
    await setup(page, 'app', sandbox);
    // "(\w+)*;" backtracks for ages in JavaScript on a long word with no ";" (Rust's engine is linear)
    fs.writeFileSync(path.join(sandbox, 'notes', 'slow.txt'), 'x;\n' + 'a'.repeat(40) + '!\n' + 'yy;\n');
    await closeAll(page);
    await contentSearch(page, 'never-there');
    await page.locator('.spot .sp-tg[data-t="rx"]').click();
    await input(page).fill('(\\w+)*;');
    const r = await done(page);
    expect(r.files).toBeGreaterThanOrEqual(1);
    expect(await responsive(page)).toBe('ok');
    const rows = await read<{ rel: string; n: number }[]>(page, "SP.c.rows.filter(r=>r.t==='l').map(r=>({rel:r.g.rel,n:r.h.n}))");
    const i = rows.findIndex((x) => x.rel.endsWith('slow.txt'));
    expect(i).toBeGreaterThanOrEqual(0);
    // to that file's first line, then peek it: the long line sits in the preview and the editor, unmarked
    while ((await read<string>(page, "SP.c.rows[SP.c.vl.sel]?.g.rel||''")).endsWith('slow.txt') === false) await page.keyboard.press('ArrowDown');
    await expect(page.locator('.spot .sp-pv .sp-cl.cur mark')).toHaveText('x;');
    expect(await responsive(page)).toBe('ok');
    await page.keyboard.press('Enter');
    await expect(page.locator('.peek.on .ed-find mark')).toHaveCount(2);
    await expect(page.locator('.peek.on .mc')).toHaveText('1 of 2 lines');
    expect(await responsive(page)).toBe('ok');
    await read(page, 'closePeek(true)');
    await read(page, 'SP.st.rx=false');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a recent file outside the root whose Hebrew name straddles the root\'s length does not break the name search', async ({ app, sandbox }) => {
    const { page } = app;
    await setup(page, 'app', sandbox);
    // the root minus its last character, then Hebrew: the byte where the root ends falls inside a letter
    const odd = sandbox.slice(0, -1) + 'שלום\\todo.md';
    const res = await page.evaluate(
      ([p]) => (globalThis as any).eval('desktop').helm.indexQuery('todo', 5, [p, 'C:\\שלום\\todo.md']),
      [odd],
    );
    expect(res.items.map((x: any) => x.rel)).toContain('notes\\todo.md');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('search (demo)', { tag: ['@demo', '@search'] }, () => {
  for (const [name, body] of bodies)
    test(name, async ({ preview }) => {
      const d = await setup(preview.page, 'demo');
      await body(preview.page, preview.consoleErrors, 'demo', d);
    });
});
