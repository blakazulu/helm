import path from 'node:path';
import type { Page } from '@playwright/test';
import { REPO } from '../fixtures/paths';
import { expect, test } from '../fixtures';
import fs from 'node:fs';

/**
 * The fixed keys that act in one place only (round 39 B, task 3):
 * - a peek or a file window: Alt+1 / Alt+2 / Alt+3 (Preview, Edit, Diff), Ctrl+Enter (pin a peek), Ctrl+O (open in its app, app only)
 * - the preview window: F5 reloads its page only, Alt+Left / Alt+Right go back and forward
 * - Settings and the Control center: Up / Down move through the section list
 * - the cockpit: Left / Right move through its tabs
 *
 * Each key does its action in its scope, the same key with a terminal focused goes to the terminal (nothing happens
 * in the scope), the controls it matches show the keys, and the keys are listed (and no changeable shortcut can take them).
 * Both worlds where the feature exists. Keys go by their code.
 */

type World = 'app' | 'demo';
type Files = { md: string; js: string };
type Body = (page: Page, errors: string[], w: World, f: Files) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const bodies: [string, Body][] = [];

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
}
/** No element has the keys. */
const board = (page: Page) => js(page, 'document.activeElement?.blur()');
/** A terminal has the keys. */
const inTerm = (page: Page) => js(page, "tiles.find(t=>t.term&&t.state!=='dead').term.focus()");
const q = (s: string) => JSON.stringify(s);
const tab = (page: Page) => js<string>(page, 'peek?.v.tab||""');
/** Closes every peek and file window, so a test starts clean. */
async function clean(page: Page) {
  await js(page, "(()=>{closePeek(true);for(const t of tiles.filter(t=>t.kind==='file'))closeTile(t);return 1})()");
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='file').length+document.querySelectorAll('.peek').length")).toBe(0);
}

bodies.push(['Alt+1, Alt+2, Alt+3 pick the tab of a peek; a missing tab does nothing; a terminal keeps Alt+1', async (page, errors, _w, f) => {
  await ready(page);
  await board(page);
  await js(page, `openPeek(${q(f.md)})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.kind==="text"&&!!peek.v.tab')).toBe(true);
  await expect(page.locator('.peek .seg button').first()).toHaveText('Preview');
  // the tabs say their keys
  expect(await js<string>(page, "[...peek.v.el.querySelectorAll('.seg button')].map(b=>b.title).join('|')")).toMatch(/^Preview \(Alt\+1\)\|Edit \(Alt\+2\)/);
  await page.keyboard.press('Alt+Digit2');
  await expect.poll(() => tab(page)).toBe('Edit');
  expect(await js(page, 'document.activeElement?.tagName')).toBe('TEXTAREA');
  await page.keyboard.press('Alt+Digit1');
  await expect.poll(() => tab(page)).toBe('Preview');
  // Alt+3 is the Diff tab: only a file with changes has it
  const hasDiff = await js<boolean>(page, "peek.v.tabs().includes('Diff')");
  await page.keyboard.press('Alt+Digit3');
  await expect.poll(() => tab(page)).toBe(hasDiff ? 'Diff' : 'Preview');
  if (hasDiff) expect(await js<string>(page, "peek.v.el.querySelector('.seg button:last-child').title")).toBe('Diff (Alt+3)');
  // a terminal elsewhere has the keys: the peek does not take Alt+2
  await page.keyboard.press('Alt+Digit1');
  await inTerm(page);
  await page.keyboard.press('Alt+Digit2');
  expect(await tab(page)).toBe('Preview');
  await clean(page);

  // a file window with no Preview tab (code): Alt+1 does nothing, Alt+2 stays on Edit
  await js(page, `openFileTile(${q(f.js)})`);
  await expect.poll(() => js<boolean>(page, "(t=>!!t?.view.tab)(tiles.find(t=>t.kind==='file'))")).toBe(true);
  await js(page, "tiles.find(t=>t.kind==='file').view.el.focus()");
  await page.keyboard.press('Alt+Digit1');
  expect(await js(page, "tiles.find(t=>t.kind==='file').view.tab")).toBe('Edit');
  // a Markdown file window: Alt+1 and Alt+2 switch
  await js(page, `openFileTile(${q(f.md)})`);
  await expect.poll(() => js<boolean>(page, `(t=>!!t?.view.tab)(tiles.find(t=>t.kind==='file'&&t.path===${q(f.md)}))`)).toBe(true);
  await js(page, `tiles.find(t=>t.kind==='file'&&t.path===${q(f.md)}).view.el.focus()`);
  await page.keyboard.press('Alt+Digit2');
  await expect.poll(() => js(page, `tiles.find(t=>t.kind==='file'&&t.path===${q(f.md)}).view.tab`)).toBe('Edit');
  await page.keyboard.press('Alt+Digit1');
  await expect.poll(() => js(page, `tiles.find(t=>t.kind==='file'&&t.path===${q(f.md)}).view.tab`)).toBe('Preview');
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['Ctrl+Enter pins a peek (also one opened from search, at its line); a terminal keeps it', async (page, errors, _w, f) => {
  await ready(page);
  await board(page);
  await js(page, `openPeek(${q(f.md)})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.kind==="text"&&!!peek.v.tab')).toBe(true);
  expect(await js<string>(page, "peek.v.el.querySelector('.fv-pin').title")).toBe('Pin to board (Ctrl+Enter)');
  // with a terminal focused the peek stays
  await inTerm(page);
  await page.keyboard.press('Control+Enter');
  expect(await js<boolean>(page, '!!peek')).toBe(true);
  expect(await js<number>(page, "tiles.filter(t=>t.kind==='file').length")).toBe(0);
  // nothing has the keys: it pins
  await board(page);
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='file'&&t.path===" + q(f.md) + ').length')).toBe(1);
  await expect(page.locator('.peek.on')).toHaveCount(0);
  await clean(page);
  // from a search match: pinned at the line
  await js(page, `openPeek(${q(f.md)},{line:1,find:{lines:[[1,[[0,1]]]]}})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.tab==="Edit"')).toBe(true);
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => js<number>(page, "tiles.find(t=>t.kind==='file')?.view.line||0")).toBe(1);
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['pinning an edited peek over a window of the same file hands the window the edits, unsaved', async (page, errors, _w, f) => {
  await ready(page);
  await board(page);
  await js(page, `openFileTile(${q(f.js)})`);
  await expect.poll(() => js<boolean>(page, "(t=>!!t?.view.tab)(tiles.find(t=>t.kind==='file'))")).toBe(true);
  await js(page, `openPeek(${q(f.js)})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.kind==="text"&&!!peek.v.tab')).toBe(true);
  await js(page, "(()=>{const ta=peek.v.el.querySelector('textarea');ta.value='// edited in the peek\\n'+ta.value;ta.dispatchEvent(new Event('input'));ta.blur();})()");
  expect(await js(page, 'peek.v.dirty')).toBe(true);
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.peek.on')).toHaveCount(0);
  await expect.poll(() => js<string>(page, "(v=>v.dirty+'|'+v.draft.split('\\n')[0])(tiles.find(t=>t.kind==='file').view)")).toBe('true|// edited in the peek');
  expect(await js<number>(page, "tiles.filter(t=>t.kind==='file').length")).toBe(1);
  await expect(page.locator('section.tile.k-file .ed textarea')).toHaveValue(/^\/\/ edited in the peek\n/);
  await js(page, "tiles.find(t=>t.kind==='file').view.draft=null;tiles.find(t=>t.kind==='file').view.dirty=false");
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['the window keys give a file window the scoped keys: Ctrl+Tab to it, then Alt+2; a pinned peek has them at once', async (page, errors, _w, f) => {
  await ready(page);
  await clean(page);
  const fileTab = () => js<string>(page, "tiles.find(t=>t.kind==='file')?.view.tab||''");
  // a Markdown file window opens on Edit; asked for Preview, so Alt+2 below has a tab to change
  await js(page, `openFileTile(${q(f.md)},{tab:'Preview'})`);
  await expect.poll(fileTab).toBe('Preview');
  // Ctrl+Tab until the file window is in front: the window itself has the keys (not a field inside it). A terminal
  // comes to the front first (with the keys, as Window n does): the new file window is in front after it opens
  await js(page, "hkShow(tiles.find(t=>t.term&&t.state!=='dead'))");
  expect(await js<string>(page, 'front?.kind')).not.toBe('file');
  for (let i = 0; i < 12 && (await js<string>(page, 'front?.kind')) !== 'file'; i++) await page.keyboard.press('Control+Tab');
  expect(await js<string>(page, 'front?.kind')).toBe('file');
  expect(await js<boolean>(page, "document.activeElement===tiles.find(t=>t.kind==='file').el")).toBe(true);
  await page.keyboard.press('Alt+Digit2');
  await expect.poll(fileTab).toBe('Edit');
  await page.keyboard.press('Alt+Digit1');
  await expect.poll(fileTab).toBe('Preview');
  // nothing has the keys: the front window, a file window, takes them
  await board(page);
  await page.keyboard.press('Alt+Digit2');
  await expect.poll(fileTab).toBe('Edit');
  // ... but not while the Control center covers the page
  await page.keyboard.press('Alt+Digit1');
  await expect.poll(fileTab).toBe('Preview');
  await page.keyboard.press('Control+Shift+KeyM');
  await expect(page.locator('.prefs.ccs')).toHaveCount(1);
  await board(page);
  await page.keyboard.press('Alt+Digit2');
  await page.waitForTimeout(300);
  expect(await fileTab()).toBe('Preview');
  await page.keyboard.press('Control+Shift+KeyM');
  await expect(page.locator('.prefs.ccs')).toHaveCount(0);
  await clean(page);

  // pin a peek with Ctrl+Enter: the new window has the keys, so Alt+2 and Alt+1 switch its tabs
  await board(page);
  await js(page, `openPeek(${q(f.md)})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.kind==="text"&&!!peek.v.tab')).toBe(true);
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='file').length")).toBe(1);
  await expect(page.locator('.peek.on')).toHaveCount(0);
  expect(await js<boolean>(page, "tiles.find(t=>t.kind==='file').el.contains(document.activeElement)")).toBe(true);
  await page.keyboard.press('Alt+Digit2');
  await expect.poll(fileTab).toBe('Edit');
  await page.keyboard.press('Alt+Digit1');
  await expect.poll(fileTab).toBe('Preview');
  await clean(page);

  // a peek opened while the focus is on a button elsewhere (the Changes popover, a picture in a Claude window's strip): the peek has the keys
  await js(page, "document.getElementById('new-btn').focus()");
  await js(page, `openPeek(${q(f.md)})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.kind==="text"&&!!peek.v.tab')).toBe(true);
  await page.keyboard.press('Alt+Digit2');
  await expect.poll(() => tab(page)).toBe('Edit');
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['pinning over a window with other unsaved edits: Esc on the question keeps the peek and its edits', async (page, errors, _w, f) => {
  await ready(page);
  await board(page);
  await clean(page);
  const edit = (where: string, text: string) =>
    js(page, `(()=>{const ta=${where}.el.querySelector('textarea');ta.value=${q(text)}+ta.value;ta.dispatchEvent(new Event('input'));ta.blur();})()`);
  await js(page, `openFileTile(${q(f.js)})`);
  await expect.poll(() => js<boolean>(page, "(t=>!!t?.view.tab)(tiles.find(t=>t.kind==='file'))")).toBe(true);
  await edit("tiles.find(t=>t.kind==='file').view", '// window edit\n');
  await js(page, `openPeek(${q(f.js)})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.kind==="text"&&!!peek.v.tab')).toBe(true);
  await edit('peek.v', '// peek edit\n');
  await board(page);
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.dlg.on')).toHaveCount(1);
  await expect(page.locator('.dlg h3')).toHaveText('Two sets of unsaved edits');
  // Esc: no pin, the peek stays open with its edits, the window keeps its own
  await page.keyboard.press('Escape');
  await expect(page.locator('.dlg')).toHaveCount(0);
  expect(await js<boolean>(page, '!!peek&&peek.v.dirty')).toBe(true);
  expect(await js<string>(page, "peek.v.draft.split('\\n')[0]")).toBe('// peek edit');
  await expect(page.locator('.peek.on')).toHaveCount(1);
  expect(await js<string>(page, "tiles.find(t=>t.kind==='file').view.draft.split('\\n')[0]")).toBe('// window edit');
  // again, and use the peek's: the window takes them
  await board(page);
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.dlg.on')).toHaveCount(1);
  await page.locator('.dlg button', { hasText: "Use the peek's" }).click();
  await expect(page.locator('.peek.on')).toHaveCount(0);
  await expect.poll(() => js<string>(page, "tiles.find(t=>t.kind==='file').view.draft.split('\\n')[0]")).toBe('// peek edit');
  expect(await js<number>(page, "tiles.filter(t=>t.kind==='file').length")).toBe(1);
  await js(page, "tiles.find(t=>t.kind==='file').view.draft=null;tiles.find(t=>t.kind==='file').view.dirty=false");
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['Ctrl+O opens the file in its app (the app only); a terminal keeps it', async (page, errors, w, f) => {
  await ready(page);
  await board(page);
  await js(page, `window.__op=[];if(REAL)desktop.shell.openPath=p=>{__op.push(p);return Promise.resolve();};1`);
  await js(page, `openPeek(${q(f.md)})`);
  await expect.poll(() => js<boolean>(page, 'peek?.v.kind==="text"&&!!peek.v.tab')).toBe(true);
  if (w === 'demo') {
    // no Open button, no key: nothing happens
    await expect(page.locator('.peek .open')).toHaveCount(0);
    await page.keyboard.press('Control+KeyO');
    expect(await js<number>(page, '__op.length')).toBe(0);
    await clean(page);
    expect(errors).toEqual([]);
    return;
  }
  expect(await js<string>(page, "document.querySelector('.peek .open').title")).toBe('Open in its app (Ctrl+O)');
  await inTerm(page);
  await page.keyboard.press('Control+KeyO');
  expect(await js<number>(page, '__op.length')).toBe(0);
  await board(page);
  await page.keyboard.press('Control+KeyO');
  await expect.poll(() => js<string[]>(page, '__op')).toEqual([f.md]);
  await clean(page);
  // a file window
  await js(page, `openFileTile(${q(f.js)})`);
  await expect.poll(() => js<boolean>(page, "(t=>!!t?.view.tab)(tiles.find(t=>t.kind==='file'))")).toBe(true);
  await js(page, "tiles.find(t=>t.kind==='file').view.el.focus()");
  await page.keyboard.press('Control+KeyO');
  await expect.poll(() => js<string[]>(page, '__op')).toEqual([f.md, f.js]);
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['the preview window: F5 reloads its page only, Alt+Left and Alt+Right go back and forward', async (page, errors, w) => {
  await ready(page);
  await board(page);
  await js(page, "window.__keep='still here';window.__pvt=openPreview({top:rootPath,url:'http://localhost:5173/'});1");
  const gen = () => js<number>(page, '__pvt.pv.gen');
  const btn = (n: string) => js<string>(page, `__pvt.body.querySelector('[data-wv=${n}]').title`);
  expect(await btn('reload')).toBe('Reload (F5)');
  expect(await btn('back')).toBe('Back (Alt+←)');
  expect(await btn('fwd')).toBe('Forward (Alt+→)');
  expect(await js(page, "__pvt.body.querySelector('[data-wv=reload]').getAttribute('aria-keyshortcuts')")).toBe('F5');
  // a terminal has the keys: nothing happens to the preview
  const g0 = await gen();
  await inTerm(page);
  // (the demo page would reload on a bare F5 that nothing takes, so only the app is asked)
  if (w === 'app') await page.keyboard.press('F5');
  await page.keyboard.press('Alt+ArrowLeft');
  expect(await gen()).toBe(g0);
  // the preview window has the keys: F5 loads its page again, Helm itself stays
  await js(page, "__pvt.body.querySelector('[data-wv=reload]').focus()");
  await page.keyboard.press('F5');
  await expect.poll(gen).toBeGreaterThan(g0);
  expect(await js(page, 'window.__keep')).toBe('still here');
  // back and forward go through its history
  await js(page, "svPvGo(__pvt,'http://localhost:5174/',true)");
  await expect.poll(() => js<string>(page, '__pvt.pv.hi+"/"+__pvt.pv.hist.length')).toBe('1/2');
  await js(page, "__pvt.body.querySelector('[data-wv=reload]').focus()");
  await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(() => js<string>(page, '__pvt.pv.hi+"|"+svPortOf(__pvt.pv.url)')).toBe('0|5173');
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(() => js<string>(page, '__pvt.pv.hi+"|"+svPortOf(__pvt.pv.url)')).toBe('1|5174');
  expect(await js(page, 'window.__keep')).toBe('still here');
  await js(page, 'closeTile(__pvt)');
  expect(errors).toEqual([]);
}]);

bodies.push(['Up and Down move through the sections of Settings and the Control center; a field keeps its arrows', async (page, errors) => {
  await ready(page);
  await board(page);
  await page.keyboard.press('Control+Comma');
  await expect(page.locator('.prefs')).toHaveCount(1);
  const ids = await js<string[]>(page, "[...PF.el.querySelectorAll('.pf-nav .pf-it')].map(b=>b.dataset.sec)");
  const cur = () => js<string>(page, 'PF.cur');
  const i0 = ids.indexOf(await cur());
  expect(i0).toBeGreaterThanOrEqual(0);
  expect(await js(page, "document.activeElement?.dataset?.sec")).toBe(ids[i0]);
  await page.keyboard.press('ArrowDown');
  await expect.poll(cur).toBe(ids[(i0 + 1) % ids.length]);
  expect(await js(page, "document.activeElement?.dataset?.sec")).toBe(ids[(i0 + 1) % ids.length]);
  await page.keyboard.press('ArrowUp');
  await expect.poll(cur).toBe(ids[i0]);
  // the search field keeps its arrows
  await js(page, "PF.el.querySelector('[data-navq]').focus()");
  await page.keyboard.press('ArrowDown');
  expect(await cur()).toBe(ids[i0]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);

  // the Control center: Machine, Android, Scheduled jobs, Watches
  await board(page);
  await page.keyboard.press('Control+Shift+KeyM');
  await expect(page.locator('.prefs.ccs')).toHaveCount(1);
  const cc = () => js<string>(page, 'CC.cur');
  await expect.poll(() => js(page, "document.activeElement?.dataset?.sec")).toBe(await cc());
  await js(page, "ccShow('machine',false);CC.el.querySelector('.pf-it[data-sec=machine]').focus()");
  await page.keyboard.press('ArrowDown');
  await expect.poll(cc).toBe('android');
  await page.keyboard.press('ArrowUp');
  await expect.poll(cc).toBe('machine');
  await page.keyboard.press('ArrowUp');
  await expect.poll(cc).toBe('watches');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs.ccs')).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

bodies.push(['Left and Right move through the cockpit tabs; elsewhere they do nothing to them', async (page, errors) => {
  await ready(page);
  await js(page, 'ckPanel(true,true);ckTab("need")');
  await expect.poll(() => js<boolean>(page, 'CK.panel')).toBe(true);
  const cur = () => js<string>(page, 'CK.tab');
  await js(page, "document.querySelector('.ck-tabs [data-v=need]').focus()");
  await page.keyboard.press('ArrowRight');
  await expect.poll(cur).toBe('run');
  expect(await js(page, 'document.activeElement?.dataset?.v')).toBe('run');
  await page.keyboard.press('ArrowRight');
  await expect.poll(cur).toBe('ship');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(cur).toBe('run');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(cur).toBe('servers');
  // a terminal has the keys: the tab stays
  await inTerm(page);
  await page.keyboard.press('ArrowRight');
  expect(await cur()).toBe('servers');
  await js(page, 'ckTab("need");ckPanel(false,true)');
  expect(errors).toEqual([]);
}]);

bodies.push(['the keys are listed, and no changeable shortcut can take them', async (page, errors, w) => {
  await ready(page);
  const text = (id: string) => js<string>(page, `keyText(hkItem(${q(id)}).k)`);
  expect(await text('file.view')).toBe('Alt+1+2+3');
  expect(await text('file.pin')).toBe('Ctrl+Enter');
  expect(await text('prev.reload')).toBe('F5');
  expect(await text('prev.nav')).toBe('Alt+←+→');
  expect(await text('app.sections')).toBe('↑+↓');
  expect(await text('agent.tabs')).toBe('←+→');
  expect(await js(page, "hkItem('search.pin').k.join('+')")).toBe('Ctrl+Enter');
  expect(await js<string>(page, "hkItem('file.pin').s")).not.toBe(await js<string>(page, "hkItem('search.pin').s"));
  expect(await js<boolean>(page, "!!hkItem('file.window')")).toBe(true);
  // taken: a recorded combo is refused
  for (const c of ['Alt+Digit1', 'Alt+Digit2', 'Alt+Digit3', 'Alt+ArrowLeft', 'Alt+ArrowRight', 'Ctrl+Enter', 'F5'])
    expect(await js<string>(page, `hkCheck('win.new',${q(c)}).err||''`), c).toContain('is taken');
  if (w === 'app') {
    expect(await text('file.app')).toBe('Ctrl+O');
    expect(await js<string>(page, "hkCheck('win.new','Ctrl+KeyO').err||''")).toContain('is taken');
  } else expect(await js<number>(page, "keysHere({items:[hkItem('file.app')]}).length")).toBe(0);
  await board(page);
  await page.keyboard.press('Control+Slash');
  for (const id of ['file.view', 'file.pin', 'prev.reload', 'prev.nav', 'app.sections', 'agent.tabs', 'file.window', 'search.pin'])
    await expect(page.locator(`.prefs .hk[data-key="${id}"]`), id).toHaveCount(1);
  await expect(page.locator('.prefs .hk[data-key="file.app"]')).toHaveCount(w === 'app' ? 1 : 0);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
}]);

test.describe('scoped keys (app)', { tag: ['@app', '@hotkeys', '@files', '@devservers', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies)
    test(name, async ({ app, sandbox }) => {
      await body(app.page, app.consoleErrors, 'app', { md: path.join(sandbox, 'alpha', 'README.md'), js: path.join(sandbox, 'alpha', 'src', 'app.js') });
    });
});
test.describe('scoped keys (demo)', { tag: ['@demo', '@hotkeys', '@files', '@devservers', '@cockpit'] }, () => {
  for (const [name, body] of bodies)
    test(name, async ({ preview }) => {
      const page = preview.page;
      const md = await js<string>(page, "dfull(Object.keys(FILES).find(k=>k.endsWith('.md')))");
      const code = await js<string>(page, "dfull(Object.keys(FILES).find(k=>/\\.(js|ts|css)$/.test(k)))");
      await body(page, preview.consoleErrors, 'demo', { md, js: code });
    });
});

test.describe('scoped keys are named', { tag: ['@demo', '@hotkeys'] }, () => {
  test('every scoped id has a handler comment in helm.html', () => {
    const src = fs.readFileSync(path.join(REPO, 'helm.html'), 'utf8');
    const named = new Set<string>();
    for (const m of src.matchAll(/keys:((?:\s+[a-z]+\.[a-z0-9-]+)+)/g)) for (const id of m[1].trim().split(/\s+/)) named.add(id);
    for (const id of ['file.view', 'file.pin', 'file.app', 'prev.reload', 'prev.nav', 'app.sections', 'agent.tabs', 'file.window'])
      expect(named.has(id), id).toBe(true);
  });
});
