import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { pageSource } from '../fixtures/page';
import { expect, test } from '../fixtures';

/**
 * The nine new rebindable shortcuts (round 39 B): Fold all (Ctrl+Shift+F6), the recent Claude sessions (Ctrl+Shift+L),
 * the front window's git menu (Ctrl+Shift+K), this project's mockups (Ctrl+Shift+O), Ship (Ctrl+Shift+S), the dev
 * servers (Ctrl+Shift+P), the sidebar file list (Ctrl+Shift+E), talk to Claude (Ctrl+Shift+U, the app only) and talk
 * to Nova AI (Ctrl+Shift+Q).
 *
 * Each default does its action; with no front window (or the wrong one) a toast says why; the controls that do the
 * same show the keys; Settings > Shortcuts lists them; and every id a "keys:" comment names is in KEYS.
 * Both worlds where the feature exists. Keys go by their code, so the keyboard layout does not matter.
 */

type World = 'app' | 'demo';
/** Folders for the world: a git project, a folder that is no project, a project with a mockups folder. */
type Dirs = { git: string; plain: string; mock: string };
type Body = (page: Page, errors: string[], w: World, d: Dirs) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const bodies: [string, Body][] = [];
/* WebView2 runs Tauri's start-up scripts in every frame; the mockups preview's pages (novapreview frames without
   allow-scripts) refuse them and say so in the console, sometimes after their test ended (the app is shared by the
   file's tests): the sandbox at work, not an error of Nova's (as in previews.spec.ts) */
const SANDBOX_NOTE = /^Blocked script execution in 'http:\/\/novapreview\.localhost\/\w+(?:\/[^']+)?' because the document's frame is sandboxed and the 'allow-scripts' permission is not set\.$/;
const real = (errors: string[]) => errors.filter((e) => !SANDBOX_NOTE.test(e));

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
}
/** No element has the keys: the shortcut is pressed on the board. */
const board = (page: Page) => js(page, 'document.activeElement?.blur()');
const toastText = (page: Page) => js<string>(page, "document.getElementById('toast').textContent");
/** A terminal in `dir`, brought to the front; it stays in window.__t. */
async function termIn(page: Page, dir: string) {
  await js(page, `(()=>{const t=createTerm({cwd:${JSON.stringify(dir)},x:140,y:140});window.__t=t;bringToFront(t);})()`);
  await expect.poll(() => js<boolean>(page, 'front===window.__t')).toBe(true);
}
/** Presses `key` with no window in front and expects the toast. */
async function noFront(page: Page, key: string) {
  await js(page, 'window.__f=front;front=null');
  await board(page);
  await page.keyboard.press(key);
  await expect.poll(() => toastText(page)).toBe('No window in front');
  await js(page, 'front=window.__f');
}

bodies.push(['Fold all: every window folds, again every one unfolds; the bar menu shows the keys', async (page, errors) => {
  await ready(page);
  await js(page, 'newTerm()');
  await expect.poll(() => js<number>(page, 'hkOrder().length')).toBeGreaterThanOrEqual(2);
  const folded = () => js<string>(page, "tiles.filter(t=>hkLive(t)).map(t=>t.el.classList.contains('min')?1:0).join('')");
  await board(page);
  await page.keyboard.press('Control+Shift+F6');
  await expect.poll(folded).toMatch(/^1+$/);
  await page.keyboard.press('Control+Shift+F6');
  await expect.poll(folded).toMatch(/^0+$/);
  // one folded window only: the key folds the rest
  await js(page, "fold(tiles.find(t=>hkLive(t)))");
  await page.keyboard.press('Control+Shift+F6');
  await expect.poll(folded).toMatch(/^1+$/);
  await page.keyboard.press('Control+Shift+F6');
  await expect.poll(folded).toMatch(/^0+$/);
  // a minimized window is left as it is: neither folded nor unfolded, still minimized
  await js(page, 'newTerm()');
  await js(page, "(t=>{window.__mz=t;minimize(t,true);})(tiles.find(t=>hkLive(t)&&canMin(t)))");
  await expect.poll(() => js<boolean>(page, '!!__mz.mz')).toBe(true);
  const onBoard = () => js<string>(page, "tiles.filter(t=>hkLive(t)&&!t.mz).map(t=>t.el.classList.contains('min')?1:0).join('')");
  const mzState = () => js<string>(page, "(__mz.mz?'mz':'')+(__mz.el.classList.contains('min')?'+folded':'')");
  await board(page);
  await page.keyboard.press('Control+Shift+F6');
  await expect.poll(onBoard).toMatch(/^1+$/);
  expect(await mzState()).toBe('mz');
  await page.keyboard.press('Control+Shift+F6');
  await expect.poll(onBoard).toMatch(/^0+$/);
  expect(await mzState()).toBe('mz');
  await js(page, 'jump(__mz,true)');
  await expect.poll(() => js<boolean>(page, '!!__mz.mz')).toBe(false);
  expect(await js(page, "hkSub('win.foldall')")).toBe('Ctrl+Shift+F6');
  expect(real(errors)).toEqual([]);
}]);

bodies.push(['Claude sessions: the key opens the list, again closes it; on the rail when the sidebar is folded', async (page, errors) => {
  await ready(page);
  expect(await js<string>(page, "document.getElementById('claude-drop').dataset.tip")).toBe(
    'Claude: recent sessions and folders (Ctrl+Shift+L). Drop a folder to start Claude Code there',
  );
  expect(await js(page, "document.getElementById('rail-claude').getAttribute('aria-keyshortcuts')")).toBe('Control+Shift+L');
  // from a terminal too
  await js(page, "tiles.find(t=>t.term&&t.state!=='dead').term.focus()");
  await page.keyboard.press('Control+Shift+KeyL');
  await expect.poll(() => js<string>(page, 'cpAnchor?.id||""')).toBe('claude-drop');
  await expect(page.locator('#cpop')).toHaveClass(/\bon\b/);
  expect(await js(page, "document.activeElement===cpEl.querySelector('input')")).toBe(true);
  // again (the search field has the keys): closes
  await page.keyboard.press('Control+Shift+KeyL');
  await expect.poll(() => js<string>(page, 'cpAnchor?.id||""')).toBe('');
  // folded sidebar: the rail's button is the anchor
  await js(page, 'setCollapsed(true)');
  await board(page);
  await page.keyboard.press('Control+Shift+KeyL');
  await expect.poll(() => js<string>(page, 'cpAnchor?.id||""')).toBe('rail-claude');
  await page.keyboard.press('Escape');
  await expect.poll(() => js<string>(page, 'cpAnchor?.id||""')).toBe('');
  await js(page, 'setCollapsed(false)');
  // a rebind follows to the tooltip
  await js(page, "hkSet('claude.list','Ctrl+Shift+F9')");
  expect(await js<string>(page, "document.getElementById('claude-drop').dataset.tip")).toContain('(Ctrl+Shift+F9)');
  await js(page, "hkSet('claude.list',null)");
  expect(real(errors)).toEqual([]);
}]);

bodies.push(["git menu: the front window's menu opens; no repository or no window says so", async (page, errors, w, d) => {
  await ready(page);
  await termIn(page, d.git);
  await expect.poll(() => js<boolean>(page, '!!window.__t.wg&&!window.__t.wg.hidden'), { timeout: 20_000 }).toBe(true);
  expect(await js<string>(page, 'window.__t.wg.dataset.tip')).toMatch(/\(Ctrl\+Shift\+K\)$/);
  await board(page);
  await page.keyboard.press('Control+Shift+KeyK');
  await expect.poll(() => js<string>(page, "menu?.dataset.from||''")).toBe(await js<string>(page, "'wg:'+window.__t.aid"));
  await expect(page.locator('.menu.on')).toContainText('Switch branch');
  await page.keyboard.press('Escape');
  await expect.poll(() => js<boolean>(page, '!!menu')).toBe(false);
  // a window in no repository
  await termIn(page, d.plain);
  await board(page);
  await page.keyboard.press('Control+Shift+KeyK');
  await expect.poll(() => toastText(page)).toBe('No git repository in this window');
  expect(await js<boolean>(page, '!!menu')).toBe(false);
  await noFront(page, 'Control+Shift+KeyK');
  expect(real(errors)).toEqual([]);
}]);

bodies.push(["mockups: the front window's project mockups open in a preview window; none says so", async (page, errors, w, d) => {
  await ready(page);
  await termIn(page, d.git);
  await board(page);
  const n0 = await js<number>(page, 'svPreviews().length');
  await page.keyboard.press('Control+Shift+KeyO');
  await expect.poll(() => toastText(page)).toBe('No mockups folder in this project');
  expect(await js<number>(page, 'svPreviews().length')).toBe(n0);
  await termIn(page, d.mock);
  await board(page);
  await page.keyboard.press('Control+Shift+KeyO');
  await expect.poll(() => js<number>(page, 'svPreviews().length'), { timeout: 15_000 }).toBe(n0 + 1);
  await expect.poll(() => js<string>(page, "svPreviews().at(-1).pv.mockDir||''")).toMatch(/[\\/]mockups$/);
  await noFront(page, 'Control+Shift+KeyO');
  // the Claude window's mockup button shows the keys
  await js(page, `openAgent(${JSON.stringify(d.mock)})`);
  await expect.poll(() => js<string>(page, "document.querySelector('section.tile .ck-mock')?.dataset.tip||''")).toBe("Open this project's mockups (Ctrl+Shift+O)");
  expect(real(errors)).toEqual([]);
}]);

bodies.push(['Ship and the dev servers: Ship opens, the cockpit shows its Servers tab', async (page, errors) => {
  await ready(page);
  expect(await js<string>(page, "document.querySelector('[data-ck=open-ship]').dataset.tip")).toBe('Ship: push each project by its convention (Ctrl+Shift+S)');
  expect(await js<string>(page, "document.querySelector('.ck-tabs [data-v=servers]').dataset.tip")).toBe('Servers (Ctrl+Shift+P)');
  await js(page, "tiles.find(t=>t.term&&t.state!=='dead').term.focus()");
  await page.keyboard.press('Control+Shift+KeyS');
  await expect(page.locator('.prefs.ck-ship')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs.ck-ship')).toHaveCount(0);
  await board(page);
  await page.keyboard.press('Control+Shift+KeyP');
  await expect.poll(() => js<string>(page, "CK.panel+'|'+CK.tab")).toBe('true|servers');
  await expect(page.locator('.ck-pane[data-pane=servers]')).toBeVisible();
  expect(await js(page, "document.activeElement?.dataset?.v")).toBe('servers');
  await js(page, 'ckPanel(false,true)');
  expect(real(errors)).toEqual([]);
}]);

bodies.push(['sidebar list: the keys move into the file list, the folded sidebar unfolds first', async (page, errors) => {
  await ready(page);
  await expect.poll(() => js<number>(page, 'visRows().length'), { timeout: 15_000 }).toBeGreaterThan(0);
  await js(page, 'setCollapsed(true)');
  await js(page, "tiles.find(t=>t.term&&t.state!=='dead').term.focus()");
  await page.keyboard.press('Control+Shift+KeyE');
  await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(false);
  await expect.poll(() => js<boolean>(page, "!!document.activeElement?.matches('#tree .row,#deck-list .row')")).toBe(true);
  // the selected row is the one that takes the keys
  const second = await js<string>(page, 'visRows()[1]?.dataset.path||visRows()[0].dataset.path');
  await js(page, `selectRow(${JSON.stringify(second)})`);
  await board(page);
  await page.keyboard.press('Control+Shift+KeyE');
  await expect.poll(() => js<string>(page, "document.activeElement?.dataset?.path||''")).toBe(second);
  expect(real(errors)).toEqual([]);
}]);

bodies.push(['talk to Claude: dictation in the front Claude window; Nova AI live, another window or the demo say why', async (page, errors, w) => {
  await ready(page);
  if (w === 'demo') {
    await board(page);
    await page.keyboard.press('Control+Shift+KeyU');
    await expect.poll(() => toastText(page)).toBe('Talk to Claude needs the Nova app');
    expect(real(errors)).toEqual([]);
    return;
  }
  // a stand-in Claude window whose session only notes what is typed (as in mic.spec.ts)
  await js(
    page,
    "window.__mic=(()=>{const t=tiles.find(t=>t.term&&t.state!=='dead'),typed=[];t.kind='agent';t.sess={...t.sess,write:s=>typed.push(s)};t.sl=slDemo(t.aid);slPaint(t);micAdd(t);bringToFront(t);return {t,typed};})()",
  );
  const mic = page.locator('.tile .mic');
  await expect(mic).toHaveAttribute('data-st', 'idle');
  await expect.poll(() => js<string>(page, '__mic.t.mic.b.dataset.tip')).toBe('Talk to Claude (Ctrl+Shift+U)');
  await board(page);
  await page.keyboard.press('Control+Shift+KeyU');
  await expect(mic).toHaveAttribute('data-st', 'wait');
  expect(await js<string[]>(page, '__mic.typed')).toEqual([' ']);
  // nothing starts on screen: the space is taken back
  await expect(mic).toHaveAttribute('data-st', 'idle', { timeout: 8000 });
  // Nova AI has the microphone: her talk ends, then dictation starts (the user, 2026-12-07; here no session runs in
  // Rust, so the stop finds none and the page clears itself)
  await js(page, 'NOVA.live=true');
  await page.keyboard.press('Control+Shift+KeyU');
  await expect(mic).toHaveAttribute('data-st', 'wait', { timeout: 3000 });
  expect(await js<boolean>(page, 'NOVA.live')).toBe(false);
  expect(await js<string[]>(page, '__mic.typed.filter(s=>s===" ")')).toEqual([' ', ' ']);
  await expect(mic).toHaveAttribute('data-st', 'idle', { timeout: 8000 });
  // a terminal in front
  await js(page, "(()=>{const t=tiles.find(t=>t.kind==='term'&&t.state!=='dead');if(t)bringToFront(t);else newTerm();})()");
  await expect.poll(() => js<string>(page, 'front?.kind')).toBe('term');
  await page.keyboard.press('Control+Shift+KeyU');
  await expect.poll(() => toastText(page)).toBe('Talk works in a Claude window');
  await noFront(page, 'Control+Shift+KeyU');
  expect(real(errors)).toEqual([]);
}]);

bodies.push(['talk to Nova AI: talks as a click on NOVA AI does, and a hidden Nova AI stays hidden; off says so', async (page, errors) => {
  await ready(page);
  await js(page, 'window.__talk=0;window.__ot=novaOnTalk;novaOnTalk=()=>{window.__talk++}');
  try {
    await js(page, 'novaShow(false)');
    expect(await js<boolean>(page, 'novaVisible()')).toBe(false);
    await js(page, "tiles.find(t=>t.term&&t.state!=='dead').term.focus()");
    await page.keyboard.press('Control+Shift+KeyQ');
    await expect.poll(() => js<number>(page, 'window.__talk')).toBe(1);
    // round 43 A: the key no longer shows Nova AI; a hidden Nova AI talks
    expect(await js<boolean>(page, 'novaVisible()')).toBe(false);
    // a click on NOVA AI is the same
    await page.locator('#nova-ai').click();
    await expect.poll(() => js<number>(page, 'window.__talk')).toBe(2);
    expect(await js<boolean>(page, 'novaVisible()')).toBe(false);
    // shown: the key only talks
    await js(page, 'novaShow(true)');
    await page.keyboard.press('Control+Shift+KeyQ');
    await expect.poll(() => js<number>(page, 'window.__talk')).toBe(3);
    // the sphere says both keys
    expect(await js<string>(page, 'NOVA.hit.dataset.tip')).toBe('Nova AI: click or Ctrl+Shift+Q to talk, drag to move, scroll to resize. Ctrl+Shift+Y minimizes it');
    // Nova AI turned off
    await js(page, 'SET.nova=false');
    await board(page);
    await page.keyboard.press('Control+Shift+KeyQ');
    await expect.poll(() => toastText(page)).toBe('Nova AI is off. Turn it on in Settings > Nova AI');
    expect(await js<number>(page, 'window.__talk')).toBe(3);
  } finally {
    await js(page, 'SET.nova=true;novaOnTalk=window.__ot;delete window.__ot;novaShow(false);true');
  }
  expect(real(errors)).toEqual([]);
}]);

bodies.push(['Settings > Shortcuts lists the nine, each with its default', async (page, errors, w) => {
  await ready(page);
  await board(page);
  await page.keyboard.press('Control+Slash');
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Shortcuts');
  const want: [string, string][] = [
    ['win.foldall', 'Ctrl+Shift+F6'], ['claude.list', 'Ctrl+Shift+L'], ['win.git', 'Ctrl+Shift+K'], ['win.mockups', 'Ctrl+Shift+O'],
    ['ship.open', 'Ctrl+Shift+S'], ['agent.servers', 'Ctrl+Shift+P'], ['side.focus-list', 'Ctrl+Shift+E'], ['win.talk', 'Ctrl+Shift+U'],
    ['nova.talk', 'Ctrl+Shift+Q'],
  ];
  for (const [id, keys] of want) {
    const row = page.locator(`.prefs .hk[data-key="${id}"]`);
    // Talk to Claude needs the app's microphone: listed in the app only
    if (id === 'win.talk' && w === 'demo') {
      await expect(row).toHaveCount(0);
      continue;
    }
    await expect(row, id).toHaveCount(1);
    expect(await row.locator('.keys kbd').allTextContents().then((t) => t.join('+')), id).toBe(keys);
    await expect(row.locator('.hk-k'), id).toHaveCount(1);
    // the default passes the same check a recorded combo goes through
    expect(await js(page, `hkCheck(${JSON.stringify(id)},hkItem(${JSON.stringify(id)}).def)`), id).toEqual({});
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  expect(real(errors)).toEqual([]);
}]);

test.describe('new shortcuts (app)', { tag: ['@app', '@hotkeys', '@windows', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies)
    test(name, async ({ app, sandbox }) => {
      // alpha gets a mockups folder (one page), so it is the project with mockups
      const dir = path.join(sandbox, 'alpha', 'mockups');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'a.html'), '<!doctype html><h1>a</h1>');
      await body(app.page, app.consoleErrors, 'app', { git: path.join(sandbox, 'beta'), plain: path.join(sandbox, 'notes'), mock: path.join(sandbox, 'alpha') });
    });
});
test.describe('new shortcuts (demo)', { tag: ['@demo', '@hotkeys', '@windows', '@cockpit'] }, () => {
  for (const [name, body] of bodies)
    test(name, async ({ preview }) =>
      body(preview.page, preview.consoleErrors, 'demo', { git: '~/Code/orbit-api', plain: '~/Code', mock: '~/Code/pixel-notes' }),
    );
});

test.describe('every handled key is listed', { tag: ['@demo', '@hotkeys', '@settings'] }, () => {
  test('every id a "keys:" comment names is in KEYS, and every KEYS id has a handler comment', async ({ preview }) => {
    const src = pageSource();
    const named = new Set<string>();
    for (const m of src.matchAll(/keys:((?:\s+[a-z]+\.[a-z0-9-]+)+)/g)) for (const id of m[1].trim().split(/\s+/)) named.add(id);
    const listed = await js<string[]>(preview.page, 'KEYS.flatMap(g=>g.items.map(it=>it.id))');
    expect([...named].filter((id) => !listed.includes(id)), 'handled but not in KEYS').toEqual([]);
    expect(listed.filter((id) => !named.has(id)), 'in KEYS without a handler comment').toEqual([]);
    for (const id of ['win.foldall', 'claude.list', 'win.git', 'win.mockups', 'ship.open', 'agent.servers', 'side.focus-list', 'win.talk', 'nova.talk'])
      expect(named.has(id), id).toBe(true);
  });
  test('the keys of the viewers, the tour, sub-menus, fields and holding Ctrl are listed in Settings too', async ({ preview }) => {
    const page = preview.page;
    const more: [string, string][] = [
      ['app.keytips', 'Ctrl'], ['app.tour', '←+→'], ['app.submenu', '→'],
      ['file.zoom', '++-'], ['file.zoomfit', 'F+0'], ['file.zoom1', 'A+1'], ['file.pan', '←+→+↑+↓'],
      ['file.play', 'Space+K'], ['file.seek', '←+→'], ['file.ends', 'Home+End'], ['file.frame', ',+.'], ['file.loop', 'L'], ['file.mute', 'M'],
      ['file.page', 'Enter'], ['term.scroll', 'Shift+PageUp+PageDown'], ['term.rclick', 'Right-click'],
      ['side.root', 'Enter'], ['prev.address', 'Enter'], ['agent.send', 'Enter'],
    ];
    for (const [id, keys] of more) expect(await js<string>(page, `(it=>it?keyText(it.k):'')(hkItem(${JSON.stringify(id)}))`), id).toBe(keys);
    expect(await js<string>(page, "hkItem('app.keytips').d")).toBe("Hold to show every button's key");
    // none of them leaves a combo a changeable shortcut could take that it did not refuse before (all plain keys or Shift)
    expect(await js<string>(page, "hkCheck('win.new','Ctrl+Shift+KeyW').err||''")).toBe('');
    await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term')"), { timeout: 30_000 }).toBe(true);
    await js(page, 'document.activeElement?.blur()');
    await page.keyboard.press('Control+Slash');
    await expect(page.locator('.prefs')).toHaveCount(1);
    for (const [id] of more) await expect(page.locator(`.prefs .hk[data-key="${id}"]`), id).toHaveCount(1);
    await page.locator('.prefs [data-keyq]').fill('hold');
    await expect(page.locator('.prefs .hk[data-key="app.keytips"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.prefs')).toHaveCount(0);
  });
});
