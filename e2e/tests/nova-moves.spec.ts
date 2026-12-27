import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards, sideOpen } from '../fixtures/deck';
import { minimalPdf, PDF_PAGES } from '../fixtures/files';

/**
 * Nova AI's moves (docs/superpowers/specs/2026-12-09-nova-uses-all-of-nova-design.md, piece 1): use_app learns to
 * scroll, and see_app reads the files of a folder in the sidebar. seeScan lists every scroll area that can scroll as
 * a control of kind scroll (named by what it holds, its state the place it is at: "Rows 40 to 62 of 180", "Page 4 of
 * 12"); use_app {action:'scroll'} moves it and says where it is now, or "Already at the bottom." when nothing moves.
 * A terminal is scrolled by nova_action term.scroll, never by use_app. use_app {action:'menu'} right-clicks a
 * control and answers the menu that opened as an outline; with item it picks there (and in the sub-menu the pick
 * opened), each pick a press: NOVA_PRESS_ASK items (Stop the dev server, Pull, a branch to switch to) wait for the
 * user's spoken approval, an item that is not there presses nothing. The outline names a control's shortcut id
 * (key app.settings). The tests call novaRunTool directly, as Rust's 'tool' event does, in the app and in the demo.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox: string) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string; choices?: string[]; outline?: string; count?: number; needs_approval?: boolean; phrase?: string };
const run = (page: Page, name: string, args: unknown) => js<Answer>(page, `novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)})`);
const see = async (page: Page, where?: string, extra: Record<string, unknown> = {}) => {
  const r = await run(page, 'see_app', { ...(where ? { where } : {}), ...extra });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.outline!;
};
const use = (page: Page, args: Record<string, unknown>) => run(page, 'use_app', args);
/** The user's words as Rust's 'heard' event brings them, once Nova AI asked for them (as in nova-see-use.spec.ts). */
const heard = (page: Page, text: string) =>
  js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=a?a.at+500:now-1000;NAP.cap=null;novaHeard(${JSON.stringify(text)},true);return true})()`);

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);closePeek(true);treeSearch(false);setHidden(false);setCollapsed(false);true');
}
/** A board with only n new terminals. */
async function terms(page: Page, n: number) {
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  await js(page, `for(let i=0;i<${n};i++)newTerm();true`);
  await expect.poll(() => js<number>(page, 'hkOrder().filter(t=>t.term).length')).toBe(n);
}
/** The demo's nebula-app/src gets 20 more files (the sample file system), so its drawer level scrolls. */
const demoMany = (page: Page) =>
  js<string>(page, `(()=>{for(let i=0;i<20;i++){const k=NP+'src/many-'+String(i).padStart(2,'0')+'.ts';FILES[k]=ORIG[k]='x';}return dfull(NP+'src');})()`);
/**
 * A sidebar that scrolls: the Fleet Deck's drawer at a folder with many files (the app's `notes` gets 60, the demo's
 * nebula-app/src 20); then the drawer's list is held to 180 px high so it scrolls at any window size. `unfill` takes the
 * height off again.
 */
async function fill(page: Page, w: World, sandbox: string) {
  let dir = path.join(sandbox, 'notes');
  if (w === 'app') {
    for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(dir, `file-${String(i).padStart(2, '0')}.txt`), `${i}\n`);
  } else dir = await demoMany(page);
  await sideOpen(page, dir);
  await js(page, `reloadDir(${JSON.stringify(dir)})`);
  const rows = await js<number>(page, `(()=>{const t=$('#tree');t.style.flex='none';t.style.height='180px';return visRows().length})()`);
  expect(rows).toBeGreaterThan(w === 'app' ? 60 : 12);
  await expect.poll(() => js<boolean>(page, "$('#tree').scrollHeight>$('#tree').clientHeight+1")).toBe(true);
  await js(page, "$('#tree').scrollTop=0;true");
}
const unfill = async (page: Page) => {
  await js(page, "$('#tree').style.flex='';$('#tree').style.height='';true");
  await sideCards(page);
};

bodies.push(['scroll: the sidebar scrolls and says where it is', async (page, errors, w, sandbox) => {
  await ready(page);
  await fill(page, w, sandbox);
  expect(await js<number>(page, "$('#tree').scrollTop")).toBe(0);
  const d = await use(page, { action: 'scroll', where: 'sidebar', direction: 'down' });
  expect(d.ok, JSON.stringify(d)).toBe(true);
  expect(d.said).toMatch(/^Rows \d+ to \d+ of \d+$/);
  expect(await js<number>(page, "$('#tree').scrollTop")).toBeGreaterThan(0);
  // a line is less than a page; a bad amount is refused
  await use(page, { action: 'scroll', where: 'sidebar', direction: 'top' });
  await use(page, { action: 'scroll', where: 'sidebar', direction: 'down', amount: 'line' });
  const line = await js<number>(page, "$('#tree').scrollTop");
  expect(line).toBeGreaterThan(0);
  expect(line).toBeLessThan(100);
  expect((await use(page, { action: 'scroll', where: 'sidebar', amount: 'soon' })).error).toBe('Say page, line or a number of pages.');
  expect((await use(page, { action: 'scroll', where: 'sidebar', direction: 'sideways' })).error).toBe('Say up, down, top or bottom.');
  // the bottom: the last row's number is the total
  const b = await use(page, { action: 'scroll', where: 'sidebar', direction: 'bottom' });
  const m = /^Rows \d+ to (\d+) of (\d+)$/.exec(b.said ?? '');
  expect(m, JSON.stringify(b)).toBeTruthy();
  expect(m![1]).toBe(m![2]);
  // already there: nothing moves
  const top = await js<number>(page, "$('#tree').scrollTop");
  expect(await use(page, { action: 'scroll', where: 'sidebar', direction: 'bottom' })).toEqual({ ok: true, said: 'Already at the bottom.' });
  expect(await js<number>(page, "$('#tree').scrollTop")).toBe(top);
  // back up: a page, then the top
  const up = await use(page, { action: 'scroll', where: 'sidebar', direction: 'up' });
  expect(up.said).toMatch(/^Rows \d+ to \d+ of \d+$/);
  expect(await use(page, { action: 'scroll', name: 'sidebar files', direction: 'top' })).toMatchObject({ ok: true, said: expect.stringMatching(/^Rows 1 to \d+ of \d+$/) });
  expect(await use(page, { action: 'scroll', where: 'sidebar', direction: 'up' })).toEqual({ ok: true, said: 'Already at the top.' });
  // a press on the area is no scroll
  expect((await use(page, { action: 'press', name: 'sidebar files' })).error).toBe('"sidebar files" is a scroll area; say scroll.');
  await unfill(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['scroll: a PDF scrolls by page and says the page', async (page, errors, w, sandbox) => {
  await ready(page);
  let file: string;
  if (w === 'app') {
    file = path.join(sandbox, 'notes', 'moves.pdf');
    fs.writeFileSync(file, minimalPdf(PDF_PAGES));
  } else file = await js<string>(page, "dfull('nebula-app/docs/Q3-report.pdf')");
  await js(page, `openPeek(${JSON.stringify(file)});true`);
  await expect.poll(() => js<number>(page, "document.querySelectorAll('.peek .pdfv .pg').length"), { timeout: 30_000 }).toBeGreaterThan(1);
  await expect.poll(() => js<boolean>(page, "(()=>{const e=document.querySelector('.peek .pdfv');return !!e&&e.scrollHeight>e.clientHeight+1})()")).toBe(true);
  // the outline names it, with its Inspector beside it
  expect(await see(page, 'peek')).toMatch(/\[b\d+ scroll PDF pages: Page 1 of \d+\]/);
  // where alone: the file's own area, not the Inspector's
  const d = await use(page, { action: 'scroll', where: 'peek', direction: 'down' });
  expect(d.said, JSON.stringify(d)).toMatch(/^Page \d+ of \d+$/);
  expect(await js<number>(page, "document.querySelector('.peek .pdfv').scrollTop")).toBeGreaterThan(0);
  const b = await use(page, { action: 'scroll', name: 'PDF pages', direction: 'bottom' });
  const m = /^Page (\d+) of (\d+)$/.exec(b.said ?? '');
  expect(m, JSON.stringify(b)).toBeTruthy();
  expect(m![1]).toBe(m![2]);
  expect(await use(page, { action: 'scroll', name: 'PDF pages', direction: 'bottom' })).toEqual({ ok: true, said: 'Already at the bottom.' });
  await js(page, 'closePeek(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['the outline names scroll areas', async (page, errors, w, sandbox) => {
  await ready(page);
  await fill(page, w, sandbox);
  const o = await see(page, 'sidebar');
  expect(o).toContain('scroll sidebar files:');
  expect(o).toMatch(/\[b\d+ scroll sidebar files: Rows 1 to \d+ of \d+\]/);
  // a scroll area is never cut by the caps, even when the rows are
  if (w === 'app') expect(o).toMatch(/ and \d+ more \[b\d+ scroll sidebar files/);
  // the front of Nova lists it too; a ref scrolls it
  const ref = /\[(b\d+) scroll sidebar files/.exec(o)![1];
  expect((await use(page, { action: 'scroll', ref, direction: 'down' })).said).toMatch(/^Rows \d+ to \d+ of \d+$/);
  await unfill(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['a terminal is never scrolled by use_app', async (page, errors) => {
  await ready(page);
  await terms(page, 1);
  const wid = await js<string>(page, 'hkOrder()[0].wid');
  const a = await use(page, { action: 'scroll', where: wid, direction: 'up' });
  expect(a.error).toBe('Nova AI scrolls a terminal with nova_action term.scroll.');
  expect((await use(page, { action: 'scroll', name: 'terminal', direction: 'up' })).error).toContain('nova_action term.scroll');
  // nothing named, a terminal in front: refused, never another area (the sidebar) scrolled instead
  const bare = await use(page, { action: 'scroll', direction: 'up' });
  expect(bare.error, JSON.stringify(bare)).toBe('Nova AI scrolls a terminal with nova_action term.scroll.');
  expect((await use(page, { action: 'scroll' })).error).toContain('nova_action term.scroll');
  expect(errors).toEqual([]);
}]);

bodies.push(['scroll: a region with a main area and lists in it scrolls the main area; a list by its name', async (page, errors) => {
  await ready(page);
  // Settings > Nova AI has the section body and the voice list, both made to overflow whatever the window's size
  await js(
    page,
    `openPrefs('nova',true);pfShow('nova');
     const b=document.querySelector('.prefs .pf-body'),l=document.querySelector('.prefs .nv-list');
     b.style.flex='none';b.style.height='160px';l.style.flex='none';l.style.height='90px';true`,
  );
  await expect.poll(() => js<boolean>(page, "(()=>{const b=document.querySelector('.prefs .pf-body'),l=document.querySelector('.prefs .nv-list');return b.scrollHeight>b.clientHeight+1&&l.scrollHeight>l.clientHeight+1})()")).toBe(true);
  // the page scrolls the voice list to the chosen voice a frame after it opens (novaListScroll, again when the app's
  // voices are read): both areas go to the top only once the reads are in, and stay there for two frames
  await expect
    .poll(() => js<boolean>(page, "NOVA.voicesBusy||NOVA.prefsState==='reading'?false:new Promise(r=>{const b=document.querySelector('.prefs .pf-body'),l=document.querySelector('.prefs .nv-list');b.scrollTop=0;l.scrollTop=0;requestAnimationFrame(()=>requestAnimationFrame(()=>r(b.scrollTop===0&&l.scrollTop===0)))})"))
    .toBe(true);
  const tops = () => js<number[]>(page, "[document.querySelector('.prefs .pf-body').scrollTop,document.querySelector('.prefs .nv-list').scrollTop]");
  // "scroll Settings": the section's own area, never a question about the lists in it
  const a = await use(page, { action: 'scroll', where: 'settings', direction: 'down' });
  expect(a.ok, JSON.stringify(a)).toBe(true);
  expect(a.choices).toBeUndefined();
  const [body, list] = await tops();
  expect(body).toBeGreaterThan(0);
  expect(list).toBe(0);
  // a list by its name still scrolls
  const b = await use(page, { action: 'scroll', name: 'voices', direction: 'down' });
  expect(b.ok, JSON.stringify(b)).toBe(true);
  expect((await tops())[1]).toBeGreaterThan(0);
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(["files in projects: see_app with folder opens it and lists its rows", async (page, errors, w) => {
  await ready(page);
  const name = w === 'app' ? 'alpha' : 'nebula-app/src';
  const leaf = name.split('/').pop()!;
  // the cards first: the Fleet Deck's drawer opens the folder
  await sideCards(page);
  const o = await see(page, 'sidebar', { folder: name });
  const side = o.split('\n').find((l) => l.startsWith('sidebar'))!;
  expect(side).toBeTruthy();
  if (w === 'app') {
    expect(side).toMatch(/\[b\d+ file README\.md\]/);
    expect(side).toMatch(/\[b\d+ file notes\.txt\]/);
    expect(side).not.toMatch(/folder beta|folder notes/);
  } else {
    expect(side).toMatch(/\[b\d+ file index\.ts\]/);
    expect(side).toMatch(/\[b\d+ file server\.ts\]/);
    expect(side).not.toMatch(/file package\.json|folder orbit-api/);
  }
  expect(await js<string>(page, 'baseName(DECK.top||"")')).toBe(name.split('/')[0]);
  if (w !== 'app') expect(await js<boolean>(page, `!!rowFor(DECK.top+FS.sep+${JSON.stringify(leaf)})?.classList.contains('open')`)).toBe(true);
  // by name alone
  expect(await see(page, undefined, { folder: leaf })).toMatch(/\[b\d+ file /);
  // a folder that is not there
  expect((await run(page, 'see_app', { folder: 'no-such/folder' })).error).toContain('The sidebar has no folder "no-such/folder"');
  await sideCards(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['files in projects: after a scroll, see_app with folder lists the next rows', async (page, errors, w, sandbox) => {
  await ready(page);
  if (w === 'app') {
    const dir = path.join(sandbox, 'notes');
    for (let i = 0; i < 70; i++) fs.writeFileSync(path.join(dir, `many-${String(i).padStart(2, '0')}.txt`), `${i}\n`);
  } else await demoMany(page);
  const folder = w === 'app' ? 'notes' : 'nebula-app/src';
  // a short tree, so the folder has more rows than the view shows
  await js(page, "const t=$('#tree');t.style.flex='none';t.style.height='110px';true");
  const first = await see(page, 'sidebar', { folder });
  const rows = (o: string) => [...o.matchAll(/\[b\d+ (?:file|folder) ([^\]:]+?)(?:: \w+)?\]/g)].map((m) => m[1]);
  const a = rows(first);
  expect(a.length).toBeGreaterThan(2);
  if (w === 'app') expect(first).toContain('Say scroll for more.');
  expect((await use(page, { action: 'scroll', where: 'sidebar', direction: 'down', amount: '2' })).ok).toBe(true);
  const second = await see(page, 'sidebar', { folder });
  const b = rows(second);
  expect(b.length).toBeGreaterThan(0);
  // the rows that scrolled out of view are not listed again; the next ones are
  expect(b).not.toContain(a[0]);
  expect(b[0]).not.toBe(a[0]);
  expect(a).toContain(b[0]);
  await js(page, "const t=$('#tree');t.style.flex='';t.style.height='';true");
  await sideCards(page);
  expect(errors).toEqual([]);
}]);

bodies.push(["menu: a folder's right-click menu is read as an outline", async (page, errors, w) => {
  await ready(page);
  await js(page, 'NAP.apr=null;true');
  const name = w === 'app' ? 'alpha' : 'pixel-notes';
  const o = await use(page, { action: 'menu', name, where: 'sidebar' });
  expect(o.ok, JSON.stringify(o)).toBe(true);
  const first = o.outline!.split('\n')[0];
  expect(first.startsWith('menu "'), first).toBe(true);
  expect(first).toContain(`"Open in ${name}"`);
  expect(first).toMatch(/\[b1 Open with Claude\]/);
  expect(first).toMatch(/\[b\d+ Show in File Explorer\]/);
  expect(await js<boolean>(page, '!!menu')).toBe(true);
  // the refs are see_app's: a press by ref picks in the menu
  expect(await js<boolean>(page, "NOVA_SEE.refs.get('b1')?.closest('.menu')===menu")).toBe(true);
  expect(errors).toEqual([]);
}]);

bodies.push(['menu: an item that is not there presses nothing', async (page, errors, w) => {
  await ready(page);
  await js(page, 'NAP.apr=null;true');
  const name = w === 'app' ? 'alpha' : 'pixel-notes';
  const n = await js<number>(page, 'tiles.length');
  const r = await use(page, { action: 'menu', name, where: 'sidebar', item: ['No such item'] });
  expect(r.error, JSON.stringify(r)).toContain('No item "No such item" in that menu; nothing was pressed.');
  // the menu's item names, so Nova AI can pick again
  expect(r.error).toContain('Open with Claude');
  // nothing ran: no window opened, the menu is still up
  expect(await js<number>(page, 'tiles.length')).toBe(n);
  expect(await js<boolean>(page, '!!menu')).toBe(true);
  // an item that opens no sub-menu with a second item: refused before anything is pressed
  const two = await use(page, { action: 'menu', name, where: 'sidebar', item: ['Open with Claude', 'More'] });
  expect(two.error, JSON.stringify(two)).toContain('opens no sub-menu; nothing was pressed');
  expect(await js<number>(page, 'tiles.length')).toBe(n);
  // with no control and no menu open: says so
  await js(page, 'closeMenu(true);true');
  expect((await use(page, { action: 'menu' })).error).toContain('No menu is open.');
  expect(errors).toEqual([]);
}]);

bodies.push(['menu: a pick runs', async (page, errors, w) => {
  await ready(page);
  await js(page, 'NAP.apr=null;for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  const [folder, file] = w === 'app' ? ['alpha', 'README.md'] : ['nebula-app', 'package.json'];
  const o = await see(page, 'sidebar', { folder });
  const ref = new RegExp(`\\[(b\\d+) file ${file.replace('.', '\\.')}\\]`).exec(o)?.[1];
  expect(ref, o).toBeTruthy();
  const r = await use(page, { action: 'menu', ref, item: ['Pin to board'] });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  await expect.poll(() => js<boolean>(page, `tiles.some(t=>t.kind==='file'&&baseName(t.path)===${JSON.stringify(file)})`)).toBe(true);
  expect(await js<boolean>(page, '!menu')).toBe(true);
  expect(errors).toEqual([]);
}]);

bodies.push(['menu: a control without a right-click menu says so', async (page, errors) => {
  await ready(page);
  await terms(page, 1);
  const wid = await js<string>(page, "hkOrder().find(t=>t.term).wid");
  const r = await use(page, { action: 'menu', name: 'Fill board', where: wid });
  expect(r.error, JSON.stringify(r)).toBe('"Fill board" has no right-click menu.');
  expect(await js<boolean>(page, '!menu')).toBe(true);
  // a region with a menu of its own: the window bar's layouts
  const bar = await use(page, { action: 'menu', where: 'window bar' });
  expect(bar.ok, JSON.stringify(bar)).toBe(true);
  expect(bar.outline).toMatch(/^menu ".*": .*\[b\d+ Grid\]/);
  await js(page, 'closeMenu(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['the outline names shortcut ids', async (page, errors, w) => {
  await ready(page);
  // Settings' button: the app's top bar (#tb-set), the demo's sidebar header (#set-btn)
  const o = await see(page, w === 'app' ? 'bars' : 'sidebar');
  expect(o).toMatch(/\[b\d+ Settings \(key app\.settings\)\]/);
  expect(errors).toEqual([]);
}]);

test.describe('Nova AI moves (app)', { tag: ['@app', '@nova', '@sidebar', '@previews', '@scrollbars'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app', app.sandbox));
});

test.describe('Nova AI moves (demo)', { tag: ['@demo', '@nova', '@sidebar', '@previews', '@scrollbars', '@devservers', '@wingit'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo', ''));

  test('menu: an ask-first item waits for the spoken approval', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await expect.poll(() => js(page, 'REPOS.size'), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `svRun(${JSON.stringify(top)},'npm run dev')`);
    const running = () => js<boolean>(page, `svState().servers.some(s=>s.st==='running'&&s.top===${JSON.stringify(top)})`);
    await expect.poll(running, { timeout: 15_000 }).toBe(true);
    const call = { action: 'menu', name: 'pixel-notes', where: 'sidebar', item: ['Stop the dev server'] };
    const a = await use(page, call);
    expect(a.needs_approval, JSON.stringify(a)).toBe(true);
    expect(a.phrase).toBe('I approve stopping Stop the dev server in the menu "Open in pixel-notes"');
    expect(await running()).toBe(true);
    await heard(page, 'I approve stopping');
    const b = await use(page, call);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    await expect.poll(running, { timeout: 15_000 }).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("menu: an approval for one folder's menu never runs a pick in another folder's menu", async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await js(page, 'NAP.apr=null;true');
    await expect.poll(() => js(page, 'REPOS.size'), { timeout: 15_000 }).toBe(5);
    const [a, b] = await js<string[]>(page, `[dfull('pixel-notes'),dfull('nebula-app')]`);
    await js(page, `svRun(${JSON.stringify(a)},'npm run dev');svRun(${JSON.stringify(b)},'npm run dev');true`);
    const running = (top: string) => js<boolean>(page, `svState().servers.some(s=>s.st==='running'&&s.top===${JSON.stringify(top)})`);
    await expect.poll(() => running(a), { timeout: 15_000 }).toBe(true);
    await expect.poll(() => running(b), { timeout: 15_000 }).toBe(true);
    const stop = (name: string) => use(page, { action: 'menu', name, where: 'sidebar', item: ['Stop the dev server'] });
    expect((await stop('pixel-notes')).needs_approval).toBe(true);
    await heard(page, 'I approve stopping');
    // the same words for nebula-app's menu: another approval (one at a time), nothing pressed
    const other = await stop('nebula-app');
    expect(other.ok, JSON.stringify(other)).toBeUndefined();
    expect(other.needs_approval || /One approval at a time/.test(other.error ?? ''), JSON.stringify(other)).toBe(true);
    expect(await running(b)).toBe(true);
    // the approved one still runs for its own menu only
    expect((await stop('pixel-notes')).ok).toBe(true);
    await expect.poll(() => running(a), { timeout: 15_000 }).toBe(false);
    expect(await running(b)).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('menu: a sub-menu pick', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await js(page, 'NAP.apr=null;true');
    const t = "tiles.find(t=>t.kind==='term'&&hkLive(t))";
    await expect.poll(() => js<boolean>(page, `!!${t}?.wg&&${t}.wg.getClientRects().length>0`)).toBe(true);
    const wid = await js<string>(page, `${t}.wid`);
    const pill = () => js<string>(page, `${t}.wg.querySelector('.nm')?.textContent||''`);
    const from = await pill();
    const to = from === 'staging' ? 'main' : 'staging';
    // the git chip has no right-click menu: a press opens its menu, then menu with no control works in the open one
    expect((await use(page, { action: 'press', name: 'Git', where: wid })).ok).toBe(true);
    // one item answers the sub-menu it opens, named after its menu (project and branch)
    const sub = await use(page, { action: 'menu', item: ['Switch branch'] });
    expect(sub.ok, JSON.stringify(sub)).toBe(true);
    expect(sub.outline).toMatch(new RegExp(`^menu ".+ · ${from} > Switch branch.*\\[b\\d+ ${to}\\]`));
    // the branch waits for the spoken approval; nothing switched
    const call = { action: 'menu', item: ['Switch branch', to] };
    const a = await use(page, call);
    expect(a.needs_approval, JSON.stringify(a)).toBe(true);
    expect(a.phrase).toMatch(new RegExp(`^I approve switching ${to} in the menu ".+ · ${from} > Switch branch`));
    expect(await pill()).toBe(from);
    await heard(page, 'I approve switching');
    const b = await use(page, call);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    // Claude working in the project: Nova asks first, and the approved pick covers its answer
    if (b.said?.startsWith('Nova asks')) expect((await use(page, { action: 'press', name: 'Go on' })).ok).toBe(true);
    await expect.poll(pill, { timeout: 10_000 }).toBe(to);
    expect(preview.consoleErrors).toEqual([]);
  });
});
