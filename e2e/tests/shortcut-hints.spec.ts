import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Every control and menu item shows its current shortcut keys, read from the KEYS table (round 39 B).
 *
 * The bar's right-click menu shows keys in its right column (Arrange, Minimize, Fold, Close, Fold all), the
 * window lights have tooltips with their keys, the bar's window buttons end with their Window 1 to 9 keys, the
 * fixed controls (Settings, Keyboard shortcuts, Control center, sidebar fold, cockpit) show theirs, and a changed
 * shortcut (Settings > Shortcuts) shows its new keys in all of them: tooltips, aria-keyshortcuts, menus.
 *
 * Both worlds. Nothing here presses a window key into a terminal.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];

/** A live terminal; two windows at least, so the bar has buttons and the menu has a window to talk about. */
async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  // the demo gets a wide page: on its 1280 px page the cockpit pills fill the hub's left wing and the newest window
  // buttons wait behind +N (the hub's overflow), so the front window's own button would not be there to right-click
  if (!(await js<boolean>(page, 'IN_TAURI'))) await page.setViewportSize({ width: 2560, height: 1200 });
  for (let i = 0; i < 4 && (await js<number>(page, 'hkOrder().length')) < 2; i++) await js(page, 'newTerm()');
  await expect.poll(() => js<number>(page, 'hkOrder().length')).toBeGreaterThanOrEqual(2);
}
const board = (page: Page) => js(page, 'document.activeElement?.blur()');
/** The first terminal's light, as `tip|aria-keyshortcuts` (data-tip: the sentence with its keys). */
const light = (page: Page, cls: string) =>
  js<string>(page, `(t=>{const b=t.el.querySelector('.${cls}');return b.dataset.tip+'|'+(b.getAttribute('aria-keyshortcuts')||'')})(tiles.find(t=>t.kind==='term'))`);
/** Opens the bar's menu on the button of the front window (`front`) or of one that is not in front, reads each item's
 *  right column, then closes it. The menu's window is only the one the keys act on when it is the front one. */
async function barMenu(page: Page, which: 'front' | 'other' = 'front') {
  const i = await js<number>(
    page,
    `[...strip.querySelectorAll('.items button')].findIndex(b=>(b._tile===front)===${which === 'front'}&&b._tile.kind==='term')`,
  );
  expect(i).toBeGreaterThanOrEqual(0);
  // one the bar has no room for has no button to click; the menu is the same
  await js(page, `(b=>{const was=b.hidden;b.hidden=false;const r=b.getBoundingClientRect();b.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2}));b.hidden=was;})(strip.querySelectorAll('.items button')[${i}])`);
  await expect(page.locator('.menu .mi').first()).toBeVisible();
  const rows = await page.locator('.menu .mi').evaluateAll((els) =>
    Object.fromEntries(els.map((e) => [e.querySelector('.nm')!.textContent, e.querySelector('.sub')?.textContent ?? ''])),
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu')).toHaveCount(0);
  return rows as Record<string, string>;
}
const row = (page: Page, id: string) => page.locator(`.prefs .hk[data-key="${id}"]`);
async function openKeys(page: Page) {
  await board(page);
  await page.keyboard.press('Control+Slash');
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Shortcuts');
}

bodies.push(['hints show the keys', async (page, errors, w) => {
  await ready(page);
  // two terminals, the newer one in front, so the bar has a window that is and one that is not
  await js(page, 'newTerm()');
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='term'&&!t.el.classList.contains('closing')).length")).toBeGreaterThanOrEqual(2);
  await board(page);

  // the bar's right-click menu: keys in the right column
  const rows = await barMenu(page);
  expect(rows['Grid']).toBe('Ctrl+Shift+F1');
  expect(rows['Side by side']).toBe('Ctrl+Shift+F2');
  expect(rows['Stacked']).toBe('Ctrl+Shift+F3');
  expect(rows['Cascade']).toBe('Ctrl+Shift+F4');
  expect(rows['Focus front window']).toBe('Ctrl+Shift+F5');
  expect(rows['Free: windows stay put']).toContain('Ctrl+Shift+F8');
  expect(rows['Minimize']).toBe('Ctrl+Shift+D');
  expect(rows['Fold']).toBe('Ctrl+Shift+H');
  expect(rows['Close']).toBe('Ctrl+Shift+X');
  // Fold all / Unfold all take win.foldall once it is in the table (nothing before)
  const foldAll = await js<string>(page, "hkSub('win.foldall')");
  expect(rows['Fold all']).toBe(foldAll);
  expect(rows['Unfold all']).toBe(foldAll);
  // Show names the window's own digit
  expect(rows['Show']).toMatch(/^Ctrl\+Shift\+[1-9]$/);
  // a window that is not in front: its Show keeps the digit, but Minimize, Fold and Close show no keys (they act on the front window)
  const other = await barMenu(page, 'other');
  expect(other['Show']).toMatch(/^Ctrl\+Shift\+[1-9]$/);
  expect(other['Minimize']).toBe('');
  expect(other['Fold']).toBe('');
  expect(other['Close']).toBe('');
  expect(other['Grid']).toBe('Ctrl+Shift+F1');

  // the board's right-click: Claude here. Straight on the board: a new terminal opens 1024 x 768 (WSIZE), so on the
  // test's 1280 x 800 page it covers nearly all of the board and no point of it is sure to be free
  await js(
    page,
    "(()=>{const r=board.getBoundingClientRect();board.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+40}));return true})()",
  );
  await expect(page.locator('.menu .mi').first()).toBeVisible();
  const boardRows = await page.locator('.menu .mi').evaluateAll((els) =>
    Object.fromEntries(els.map((e) => [e.querySelector('.nm')!.textContent, e.querySelector('.sub')?.textContent ?? ''])),
  );
  expect(boardRows['Claude here']).toBe('Ctrl+Shift+A');
  await page.keyboard.press('Escape');

  // the window lights have tooltips with their keys, and aria-keyshortcuts in step
  expect(await light(page, 'l-close')).toBe('Close (Ctrl+Shift+X)|Control+Shift+X');
  expect(await light(page, 'l-min')).toBe('Minimize (Ctrl+Shift+D)|Control+Shift+D');
  expect(await light(page, 'l-max')).toBe('Fill the board (Ctrl+Shift+Enter)|Control+Shift+Enter');

  // a bar window button ends with its own Window 1 to 9 keys
  const bar = await js<{ title: string; key: string; n: number }[]>(
    page,
    "[...strip.querySelectorAll('.items button')].map(b=>({title:b.dataset.tip||'',key:b.dataset.key||'',n:hkOrder().indexOf(b._tile)+1})).filter(x=>x.key)",
  );
  expect(bar.length).toBeGreaterThan(0);
  for (const b of bar) {
    expect(b.key).toBe('win.jump');
    if (b.title) expect(b.title.endsWith(`(Ctrl+Shift+${b.n})`), b.title).toBe(true);
  }
  expect(bar.some((b) => b.title)).toBe(true);

  // the fixed controls: tooltip, the top bar's tip, aria-keyshortcuts
  if (w === 'app') {
    const tb = await js<string[]>(page, "['tb-set','tb-keys','tb-cc'].map(i=>document.getElementById(i).dataset.kbd)");
    expect(tb).toEqual(['Ctrl+,', 'Ctrl+/', 'Ctrl+Shift+M']);
    expect(await js(page, "document.getElementById('tb-set').getAttribute('aria-keyshortcuts')")).toBe('Control+Comma');
  } else {
    expect(await js(page, "document.getElementById('set-btn').dataset.tip")).toBe('Settings (Ctrl+,)');
    expect(await js(page, "document.getElementById('keys-btn').dataset.tip")).toBe('Keyboard shortcuts (Ctrl+/)');
    expect(await js(page, "document.getElementById('cc-btn').dataset.tip")).toBe('Control center: machine, Android, scheduled jobs, watches (Ctrl+Shift+M)');
  }
  expect(await js(page, "document.getElementById('side-btn').dataset.tip")).toBe('Collapse to rail (Ctrl+B)');
  expect(await js(page, "document.getElementById('rail-show').dataset.tip")).toBe('Show sidebar (Ctrl+B)');
  expect(await js(page, "document.getElementById('new-btn').dataset.tip")).toBe('New terminal: pick a shell (Ctrl+Shift+T opens the default)');
  expect(await js(page, "document.getElementById('drift-btn').dataset.tip")).toBe('Drift: a 3D boat race (Ctrl+Shift+G)');
  expect(await js(page, "document.querySelector('.ck-pill.ic').dataset.tip")).toBe('Cockpit (Ctrl+.)');
  expect(await js(page, "document.querySelector('#ck-panel [data-ck=panel]').dataset.tip")).toBe('Hide (Ctrl+.)');
  // the cockpit's Needs you tab: agent.inbox (Ctrl+Shift+.)
  expect(await js(page, "document.querySelector('#ck-panel [data-v=need]').dataset.tip")).toBe('Needs you (Ctrl+Shift+.)');
  expect(await js(page, "document.querySelector('#ck-panel [data-v=need]').getAttribute('aria-keyshortcuts')")).toBe('Control+Shift+Period');
  expect(await js<string>(page, "document.getElementById('ck-need').dataset.tip")).toMatch(
    /^(Nothing is waiting on you \(Ctrl\+J\)|\d+ waiting on you\. Click or press Ctrl\+J for the next one)$/,
  );

  // the Settings sheet's own rows are never taken for controls: the keys list keeps its rows as drawn
  await openKeys(page);
  expect(await row(page, 'win.close').locator('.keys kbd').allTextContents().then((t) => t.join('+'))).toBe('Ctrl+Shift+X');
  expect(await js(page, "document.querySelector('.prefs .hk[data-key]').dataset.tip||''")).toBe('');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);

  // the helpers
  expect(await js(page, "hkTip('win.close','Close')")).toBe('Close (Ctrl+Shift+X)');
  expect(await js(page, "hkTip('win.jump','Window',3)")).toBe('Window (Ctrl+Shift+3)');
  expect(await js(page, "hkKeysOf('win.jump',2)")).toEqual(['Ctrl', 'Shift', '2']);
  expect(await js(page, "hkKeysOf('app.settings')")).toEqual(['Ctrl', ',']);
  expect(await js(page, "hkKeysOf('no.such.id')")).toEqual([]);
  expect(errors).toEqual([]);
}]);

bodies.push(['hints follow a rebind', async (page, errors) => {
  await ready(page);
  await openKeys(page);

  // rebind Close to Ctrl+Shift+W through Settings > Shortcuts
  await row(page, 'win.close').locator('.hk-k').click();
  await page.keyboard.press('Control+Shift+KeyW');
  await expect(row(page, 'win.close').locator('.keys kbd')).toHaveText(['Ctrl', 'Shift', 'W']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  await board(page);

  // the close light: tooltip and aria-keyshortcuts
  expect(await light(page, 'l-close')).toBe('Close (Ctrl+Shift+W)|Control+Shift+W');
  // the bar's menu
  expect((await barMenu(page))['Close']).toBe('Ctrl+Shift+W');
  // a window made after the change gets the new keys at once
  await js(page, 'newTerm()');
  expect(await js<string>(page, "tiles.filter(t=>t.kind==='term').at(-1).el.querySelector('.l-close').dataset.tip")).toBe('Close (Ctrl+Shift+W)');

  // the Needs you tab follows agent.inbox
  await openKeys(page);
  await row(page, 'agent.inbox').locator('.hk-k').click();
  await page.keyboard.press('Control+Shift+F9');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  expect(await js(page, "document.querySelector('#ck-panel [data-v=need]').dataset.tip")).toBe('Needs you (Ctrl+Shift+F9)');

  // another change: New terminal (the sentence template) and Window 1 to 9 (the digit)
  await openKeys(page);
  await row(page, 'win.new').locator('.hk-k').click();
  await page.keyboard.press('Control+Shift+F10');
  await row(page, 'win.jump').locator('.hk-k').click();
  // (Alt+1 to 9 is taken by the file view's tabs; Alt+Shift with a digit is free)
  await page.keyboard.press('Alt+Shift+Digit3');
  await expect(row(page, 'win.jump').locator('.keys kbd')).toHaveText(['Alt', 'Shift', '1-9']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  expect(await js(page, "document.getElementById('new-btn').dataset.tip")).toBe('New terminal: pick a shell (Ctrl+Shift+F10 opens the default)');
  expect(await js(page, "document.getElementById('new-btn').getAttribute('aria-keyshortcuts')")).toBe('Control+Shift+F10');
  const first = await js<string>(page, "[...strip.querySelectorAll('.items button')].find(b=>b.dataset.key==='win.jump'&&b.dataset.tip).dataset.tip");
  expect(first).toMatch(/\(Alt\+Shift\+[1-9]\)$/);

  // Reset all: the defaults are back everywhere
  await openKeys(page);
  await page.locator('.prefs [data-act="keys-reset"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  await board(page);
  expect(await light(page, 'l-close')).toBe('Close (Ctrl+Shift+X)|Control+Shift+X');
  expect((await barMenu(page))['Close']).toBe('Ctrl+Shift+X');
  expect(await js(page, "document.getElementById('new-btn').dataset.tip")).toBe('New terminal: pick a shell (Ctrl+Shift+T opens the default)');
  expect(errors).toEqual([]);
}]);

test.describe('shortcut hints (app)', { tag: ['@app', '@hotkeys', '@windows'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('shortcut hints (demo)', { tag: ['@demo', '@hotkeys', '@windows'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
