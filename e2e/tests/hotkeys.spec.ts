import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Window, layout and Needs you shortcuts, and changing them (Settings > Shortcuts).
 *
 * Both worlds: from the board and from inside a terminal, Ctrl+Shift+A opens a Claude
 * window, Ctrl+Shift+X closes the front window, Ctrl+Shift+H folds it, Ctrl+Shift+Enter
 * fills the board with it, Ctrl+Tab and Ctrl+Shift+Tab step through the windows in the bar's
 * order, Ctrl+Shift+1 to 9 jump, Ctrl+Shift+F1 to F5 arrange them and Ctrl+Shift+.
 * goes to the cockpit's Needs you tab. The keys a terminal needs (Ctrl+C, Ctrl+R,
 * Alt+B and the like) still reach its shell: a spy on the session's write sees them.
 * Changing a shortcut: record, refuse a taken combo, warn on a terminal's key (which
 * then stays the shell's inside a terminal), Escape, Backspace, Reset all, and it
 * survives a reload.
 *
 * Keys go by their code (Control+Shift+KeyA, Control+Tab), so nothing
 * depends on the keyboard layout; Hebrew-layout events are fired with their Hebrew key.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];

/** Waits for a live terminal; in the app, Claude windows then run a plain shell instead of Claude Code. */
async function ready(page: Page, w: World) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  if (w === 'app') await js(page, 'makeAgent=(c,co,r,sh,cmd,res,env)=>makeSession(c,co,r,sh,env)');
}
/** The board has the keys (nothing focused). */
const board = (page: Page) => js(page, 'document.activeElement?.blur()');
const live = (page: Page) => js<number>(page, 'hkOrder().length');
const agents = (page: Page) => js<number>(page, "tiles.filter(t=>t.kind==='agent'&&!t.el.classList.contains('closing')).length");
const frontAt = (page: Page) => js<number>(page, 'hkOrder().indexOf(front)');
const folded = (page: Page) => js<boolean>(page, "front.el.classList.contains('min')");
const filled = (page: Page) => js<boolean>(page, '!!front.saved');
/** The windows arrange lays out, with their rounded rects. */
const rects = (page: Page) =>
  js<{ x: number; y: number; w: number; h: number; front: boolean }[]>(
    page,
    "tiles.filter(t=>!t.el.classList.contains('closing')&&t.kind!=='watch'&&!t.corner).map(t=>({x:Math.round(t.x),y:Math.round(t.y),w:t.w,h:t.h,front:t===front}))",
  );
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
/** The board's first live terminal (not a Claude window). */
/** The terminal the tests type into: one of their own (the demo types commands into its sample terminals). */
const TERM = "(tiles.find(t=>t.__hkSpy&&t.state!=='dead'&&!t.el.classList.contains('closing'))||(t=>(t.__hkSpy=1,t))(newTerm()))";
/** Shows that terminal, gives it the keys, and records what it sends to its shell instead of sending it. */
async function spyTerm(page: Page) {
  await js(page, `(t=>{hkShow(t);t.term.clearSelection();t.term.focus();window.__w=[];if(!t.__write)t.__write=t.sess.write;t.sess.write=d=>window.__w.push(d);})(${TERM})`);
  expect(await js<boolean>(page, `!!document.activeElement?.closest('.xterm')&&${TERM}.el.contains(document.activeElement)`)).toBe(true);
}
const unspy = (page: Page) => js(page, `tiles.forEach(t=>{if(t.__write){t.sess.write=t.__write;delete t.__write;}})`);
/** What the terminal sent, without the replies xterm makes on its own to the shell's queries (ConPTY asks for
 *  the cursor position after a resize: ESC [ row ; col R; device attributes ESC [ ? ... c; focus ESC [ I / O). */
const sent = (page: Page) => js<string>(page, String.raw`window.__w.join('').replace(/\x1b\[\??[0-9;]*[cRIO]/g,'')`);
/** Fires a keydown at an element, as another keyboard layout sends it. */
const fire = (page: Page, selector: string, init: KeyboardEventInit) =>
  page.evaluate(
    ([selector, init]) => {
      const el = selector === ':focus' ? document.activeElement! : document.querySelector(selector)!;
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    },
    [selector, init] as const,
  );
const toastText = (page: Page) => js<string>(page, "document.getElementById('toast').classList.contains('on')?document.getElementById('toast').textContent:''");

/** At least n windows on the board (more terminals). */
async function atLeast(page: Page, n: number) {
  for (let i = 0; i < 6 && (await live(page)) < n; i++) await js(page, 'newTerm()');
  await expect.poll(() => live(page)).toBeGreaterThanOrEqual(n);
}

bodies.push(['window keys from the board: new Claude, fold, fill, next, previous, 1 to 9, layouts, close, Needs you', async (page, errors, w) => {
  await ready(page, w);
  await atLeast(page, 3);

  // Ctrl+Shift+A: a new Claude window, in front, with the keys
  await board(page);
  const a0 = await agents(page);
  await page.keyboard.press('Control+Shift+KeyA');
  await expect.poll(() => agents(page)).toBe(a0 + 1);
  expect(await js(page, "front.kind")).toBe('agent');
  expect(await js(page, 'front.el.contains(document.activeElement)')).toBe(true);
  // ...on the Hebrew layout (key "ש") too, never with AltGr
  await board(page);
  await fire(page, 'body', { key: 'ש', code: 'KeyA', ctrlKey: true, shiftKey: true, altKey: true });
  await page.waitForTimeout(300);
  expect(await agents(page)).toBe(a0 + 1);
  await fire(page, 'body', { key: 'ש', code: 'KeyA', ctrlKey: true, shiftKey: true });
  await expect.poll(() => agents(page)).toBe(a0 + 2);

  // Ctrl+Shift+H folds the front window and gives the keys back to the board; again unfolds it
  await board(page);
  await page.keyboard.press('Control+Shift+KeyH');
  await expect.poll(() => folded(page)).toBe(true);
  expect(await js(page, 'front.el.contains(document.activeElement)')).toBe(false);
  await page.keyboard.press('Control+Shift+KeyH');
  await expect.poll(() => folded(page)).toBe(false);

  // Ctrl+Shift+Enter fills the board with it, again restores it
  await board(page);
  await page.keyboard.press('Control+Shift+Enter');
  await expect.poll(() => filled(page)).toBe(true);
  await page.keyboard.press('Control+Shift+Enter');
  await expect.poll(() => filled(page)).toBe(false);

  // Ctrl+Tab and Ctrl+Shift+Tab step through the windows in the bar's order, round the end
  const n = await live(page);
  await board(page);
  const i0 = await frontAt(page);
  await page.keyboard.press('Control+Tab');
  await expect.poll(() => frontAt(page)).toBe((i0 + 1) % n);
  await page.keyboard.press('Control+Shift+Tab');
  await expect.poll(() => frontAt(page)).toBe(i0);
  await page.keyboard.press('Control+Shift+Digit1');
  await expect.poll(() => frontAt(page)).toBe(0);
  await page.keyboard.press('Control+Shift+Tab');
  await expect.poll(() => frontAt(page)).toBe(n - 1);
  // the bar's buttons are those windows with the front one first (the others in that order), and the front one is marked
  expect(await js(page, "[...strip.querySelectorAll('.items button')].map(b=>hkOrder().indexOf(b._tile))")).toEqual(
    await js(page, "[front,...hkOrder().filter(t=>t!==front)].map(t=>hkOrder().indexOf(t))"),
  );
  expect(await js(page, "strip.querySelector('.items button.cur')._tile===front")).toBe(true);

  // Ctrl+Shift+1 to 9 jump; a number with no window says so
  await page.keyboard.press('Control+Shift+Digit2');
  await expect.poll(() => frontAt(page)).toBe(1);
  await page.keyboard.press('Control+Shift+Digit1');
  await expect.poll(() => frontAt(page)).toBe(0);
  expect(n).toBeLessThan(9);
  await page.keyboard.press('Control+Shift+Digit9');
  await expect.poll(() => toastText(page)).toBe('No window 9');
  expect(await frontAt(page)).toBe(0);
  // by the key's code, whatever the layout
  await fire(page, 'body', { key: 'Tab', code: 'Tab', ctrlKey: true });
  await expect.poll(() => frontAt(page)).toBe(1);

  // Ctrl+Shift+F1 to F5: grid, side by side, stacked, cascade, focus
  await board(page);
  await page.keyboard.press('Control+Shift+F2');
  await expect.poll(async () => (await rects(page)).every((r) => r.y === 12)).toBe(true);
  let rs = await rects(page);
  expect(new Set(rs.map((r) => r.x)).size).toBe(rs.length);
  await page.keyboard.press('Control+Shift+F3');
  await expect.poll(async () => (await rects(page)).every((r) => r.x === 12)).toBe(true);
  rs = await rects(page);
  expect(new Set(rs.map((r) => r.y)).size).toBe(rs.length);
  await page.keyboard.press('Control+Shift+F1');
  await expect
    .poll(async () => {
      const r = await rects(page);
      return r.every((a, i) => r.every((b, j) => i === j || !overlap(a, b)));
    })
    .toBe(true);
  await page.keyboard.press('Control+Shift+F4');
  await expect
    .poll(async () => {
      const r = (await rects(page)).sort((a, b) => a.y - b.y);
      return r[0].x === 12 && r[0].y === 12 && r.every((a, i) => !i || (a.x > r[i - 1].x && a.y > r[i - 1].y));
    })
    .toBe(true);
  await page.keyboard.press('Control+Shift+F5');
  await expect
    .poll(async () => {
      const r = await rects(page);
      const f = r.find((x) => x.front)!;
      return f.x === 12 && f.y === 12 && r.every((x) => x.front || (x.w < f.w && x.x > f.x + f.w));
    })
    .toBe(true);

  // Ctrl+Shift+X closes an idle terminal at once; the next one up takes the front
  // the state is set by hand, so the shell's own output (a new shell prints its prompt late under load) must not
  // change it between here and the key: the window stops listening to the shell's activity first
  await js(page, `(t=>{hkShow(t);t.sess.onState(()=>{});setState(t,'idle');})(${TERM})`);
  await board(page);
  const before = await live(page);
  const gone = await js<string>(page, 'front.aid');
  await page.keyboard.press('Control+Shift+KeyX');
  await expect.poll(() => live(page)).toBe(before - 1);
  await expect(page.locator('.dlg')).toHaveCount(0);
  expect(await js(page, `hkLive(front)&&front.aid!==${JSON.stringify(gone)}`)).toBe(true);
  // a terminal running a command asks first: Esc and Cancel keep it, Close closes it
  await js(page, `(t=>{hkShow(t);t.sess.onState(()=>{});setState(t,'busy');})(${TERM})`);
  await board(page);
  const busy = await live(page);
  await page.keyboard.press('Control+Shift+KeyX');
  await expect(page.locator('.dlg h3')).toHaveText(/^Close .+\?$/);
  await expect(page.locator('.dlg p')).toHaveText('It is still running.');
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');
  await expect(page.locator('.dlg')).toHaveCount(0);
  expect(await live(page)).toBe(busy);
  await page.keyboard.press('Control+Shift+KeyX');
  await page.locator('.dlg button', { hasText: 'Cancel' }).click();
  await expect(page.locator('.dlg')).toHaveCount(0);
  expect(await live(page)).toBe(busy);
  await page.keyboard.press('Control+Shift+KeyX');
  await expect(page.locator('.dlg button', { hasText: 'Close' })).toBeFocused();
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await expect.poll(() => live(page)).toBe(busy - 1);
  await expect(page.locator('.dlg')).toHaveCount(0);
  // any Claude window asks from the keyboard, even an idle one
  await js(page, "hkShow(tiles.find(t=>t.kind==='agent'&&hkLive(t)))");
  await board(page);
  const ag = await agents(page);
  await page.keyboard.press('Control+Shift+KeyX');
  await expect(page.locator('.dlg p')).toHaveText('It is still running.');
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await expect.poll(() => agents(page)).toBe(ag - 1);
  await expect(page.locator('.dlg')).toHaveCount(0);
  // the close light: an idle terminal or Claude window closes at once, a working Claude window asks
  const light = async (expr: string, asks: boolean) => {
    const n = await live(page);
    await js(page, `(t=>{hkShow(t);t.el.querySelector('.l-close').click();})(${expr})`);
    if (asks) {
      await expect(page.locator('.dlg p')).toHaveText('It is still running.');
      await page.locator('.dlg button', { hasText: 'Cancel' }).click();
      await expect(page.locator('.dlg')).toHaveCount(0);
      expect(await live(page)).toBe(n);
    } else {
      await expect.poll(() => live(page)).toBe(n - 1);
      await expect(page.locator('.dlg')).toHaveCount(0);
    }
  };
  await js(page, 'openAgent(rootPath)');
  await light("(t=>{t.ag.st='working';return t})(tiles.filter(t=>t.kind==='agent'&&hkLive(t)).at(-1))", true);
  await light("(t=>{t.ag.st='idle';return t})(tiles.filter(t=>t.kind==='agent'&&hkLive(t)).at(-1))", false);
  await js(page, `void ${TERM}`);
  await light(`(t=>{setState(t,'busy');return t})(${TERM})`, false);

  // Ctrl+Shift+. shows the cockpit at its Needs you tab, which takes the keys; Ctrl+. hides it
  await board(page);
  await page.keyboard.press('Control+Shift+Period');
  await expect.poll(() => js(page, 'CK.panel')).toBe(true);
  expect(await js(page, 'CK.tab')).toBe('need');
  expect(await js(page, "document.activeElement===document.querySelector('.ck-tabs [data-v=need]')")).toBe(true);
  await expect(page.locator('#ck-panel .ck-pane[data-pane="need"]')).toBeVisible();
  await page.keyboard.press('Control+Period');
  await expect.poll(() => js(page, 'CK.panel')).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['inside a terminal: the window keys work, and the keys a terminal needs still reach its shell', async (page, errors, w) => {
  await ready(page, w);
  await atLeast(page, 3);
  await spyTerm(page);
  const state = () =>
    // (live windows only: one closed just before may still be fading out)
    js<string>(page, "(ts=>JSON.stringify({n:ts.length,f:ts.indexOf(front),min:ts.map(t=>t.el.classList.contains('min')),fill:ts.map(t=>!!t.saved),xy:ts.map(t=>[Math.round(t.x),Math.round(t.y)]),ck:CK.panel,pf:!!PF.el,side:SIDE.collapsed}))(tiles.filter(hkLive))");
  // a window an earlier test closed may still give its room to the others (sticky layouts, 322)
  let s0 = '';
  await expect.poll(async () => { const was = s0; s0 = await state(); return s0 === was; }, { intervals: [500] }).toBe(true);
  // readline, PowerShell and Claude Code keys: each goes to the shell as its bytes, and nothing on the board changes
  const keys: [string, string][] = [
    ['Control+KeyC', '\x03'], ['Control+KeyD', '\x04'], ['Control+KeyR', '\x12'], ['Control+KeyL', '\x0c'], ['Control+KeyZ', '\x1a'],
    ['Control+KeyA', '\x01'], ['Control+KeyE', '\x05'], ['Control+KeyK', '\x0b'], ['Control+KeyU', '\x15'], ['Control+KeyW', '\x17'],
    ['Control+KeyB', '\x02'], ['Control+KeyJ', '\n'], ['Control+KeyH', '\x08'], ['Control+KeyX', '\x18'],
    ['Alt+KeyB', '\x1bb'], ['Alt+KeyF', '\x1bf'], ['Alt+KeyD', '\x1bd'], ['Alt+Digit1', '\x1b1'],
    ['Control+ArrowLeft', '\x1b[1;5D'], ['Control+ArrowRight', '\x1b[1;5C'], ['Control+Slash', '\x1f'],
  ];
  for (const [key, bytes] of keys) {
    await js(page, 'window.__w=[]');
    await page.keyboard.press(key);
    await expect.poll(() => sent(page), { message: key }).toBe(bytes);
    expect(await state(), key).toBe(s0);
  }

  // the window keys act, and send nothing to the shell
  await js(page, 'window.__w=[]');
  await page.keyboard.press('Control+Shift+Enter');
  await expect.poll(() => filled(page)).toBe(true);
  await page.keyboard.press('Control+Shift+Enter');
  await expect.poll(() => filled(page)).toBe(false);
  await page.keyboard.press('Control+Shift+KeyH');
  await expect.poll(() => folded(page)).toBe(true);
  await page.keyboard.press('Control+Shift+KeyH');
  await expect.poll(() => folded(page)).toBe(false);
  expect(await js(page, `${TERM}.el.contains(document.activeElement)`)).toBe(true);
  const i0 = await frontAt(page);
  const n = await live(page);
  await page.keyboard.press('Control+Tab');
  await expect.poll(() => frontAt(page)).toBe((i0 + 1) % n);
  expect(await sent(page)).toBe('');

  await spyTerm(page);
  await page.keyboard.press('Control+Shift+Digit1');
  await expect.poll(() => frontAt(page)).toBe(0);
  await spyTerm(page);
  await page.keyboard.press('Control+Shift+F2');
  await expect.poll(async () => (await rects(page)).every((r) => r.y === 12)).toBe(true);
  await spyTerm(page);
  await page.keyboard.press('Control+Shift+Period');
  await expect.poll(() => js(page, 'CK.panel')).toBe(true);
  await page.keyboard.press('Control+Period');
  await expect.poll(() => js(page, 'CK.panel')).toBe(false);
  // a Claude window from inside the terminal, then Ctrl+Shift+X from inside that one closes it
  await spyTerm(page);
  const a0 = await agents(page);
  await page.keyboard.press('Control+Shift+KeyA');
  await expect.poll(() => agents(page)).toBe(a0 + 1);
  expect(await js(page, "front.kind==='agent'&&!!document.activeElement?.closest('.xterm')&&front.el.contains(document.activeElement)")).toBe(true);
  await page.keyboard.press('Control+Shift+KeyX');
  await expect(page.locator('.dlg button', { hasText: 'Close' })).toBeFocused();
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await expect.poll(() => agents(page)).toBe(a0);
  // on the Hebrew layout (key "ש") from inside the terminal too, never with AltGr
  await spyTerm(page);
  await fire(page, ':focus', { key: 'ש', code: 'KeyA', ctrlKey: true, shiftKey: true, altKey: true });
  await page.waitForTimeout(300);
  expect(await agents(page)).toBe(a0);
  await fire(page, ':focus', { key: 'ש', code: 'KeyA', ctrlKey: true, shiftKey: true });
  await expect.poll(() => agents(page)).toBe(a0 + 1);
  await js(page, "closeTile(tiles.filter(t=>t.kind==='agent').at(-1))");
  // the spied terminal never got a byte from any of them
  expect(await sent(page)).toBe('');
  await unspy(page);
  expect(errors).toEqual([]);
}]);

const row = (page: Page, id: string) => page.locator(`.prefs .hk[data-key="${id}"]`);
const caps = (page: Page, id: string) => row(page, id).locator('.keys kbd').allTextContents().then((t) => t.join('+'));
const recording = (page: Page, id: string) => expect(row(page, id).locator('.hk-k')).toHaveClass(/\brec\b/);
async function openKeys(page: Page) {
  await board(page);
  await page.keyboard.press('Control+Slash');
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Shortcuts');
}

bodies.push(['changing shortcuts: record, refuse a taken combo, warn on a terminal key, Escape, Backspace, Reset all, kept after a reload', async (page, errors, w) => {
  await ready(page, w);
  await atLeast(page, 2);
  await openKeys(page);
  const reset = page.locator('.prefs [data-act="keys-reset"]');
  await expect(reset).toBeDisabled();
  // only the shortcuts with a default can be changed (Drift, Nova AI, windows, layouts, Needs you and the nine newer ones)
  const changeable = await page.locator('.prefs .hk-k').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.rb));
  expect(changeable).toEqual(await js<string[]>(page, 'KEYS.flatMap(g=>keysHere(g).filter(it=>it.def).map(it=>it.id))'));
  for (const id of ['app.drift', 'app.nova', 'win.new', 'win.claude', 'win.close', 'win.fold', 'win.minimize', 'win.max', 'win.next', 'win.prev', 'win.jump', 'win.grid', 'win.cols', 'win.rows', 'win.cascade', 'win.focus', 'win.free', 'agent.inbox',
    'win.foldall', 'claude.list', 'win.git', 'win.mockups', 'ship.open', 'agent.servers', 'side.focus-list', 'nova.talk', 'app.side-hide'])
    expect(changeable, id).toContain(id);
  expect(changeable.includes('win.talk')).toBe(w === 'app');

  // record: a combo another shortcut uses is refused, and so are AltGr and a key on its own; recording goes on
  await row(page, 'win.claude').locator('.hk-k').click();
  await recording(page, 'win.claude');
  await expect(row(page, 'win.claude').locator('.keys kbd')).toHaveText('Press keys');
  const err = row(page, 'win.claude').locator('.hk-msg.err');
  await page.keyboard.press('Control+Shift+KeyM');
  await expect(err).toHaveText('Ctrl+Shift+M is taken: Open or close the Control center. Pick other keys');
  await page.keyboard.press('Control+KeyS');
  await expect(err).toHaveText('Ctrl+S is taken: Save the file. Pick other keys');
  await page.keyboard.press('Control+Alt+KeyQ');
  await expect(err).toContainText('AltGr');
  await page.keyboard.press('KeyQ');
  await expect(err).toHaveText('Add Ctrl or Alt: without them Q types');
  await page.keyboard.press('Shift+KeyQ');
  await expect(err).toHaveText('Add Ctrl or Alt: without them Shift+Q types');
  // the editor's and text fields' own keys, and Windows' Ctrl+Esc and Ctrl+Shift+Esc
  for (const [key, text] of [
    ['Control+KeyZ', 'Ctrl+Z is undo in the editor and text fields. Pick other keys'],
    ['Control+KeyY', 'Ctrl+Y is redo in the editor and text fields. Pick other keys'],
    ['Control+Shift+KeyZ', 'Ctrl+Shift+Z is redo in the editor and text fields. Pick other keys'],
    ['Control+KeyX', 'Ctrl+X is cut in the editor and text fields. Pick other keys'],
    ['Control+KeyC', 'Ctrl+C is copy in the editor and text fields. Pick other keys'],
    ['Control+KeyV', 'Ctrl+V is paste in the editor and text fields. Pick other keys'],
    ['Control+KeyA', 'Ctrl+A is select all in the editor and text fields. Pick other keys'],
    ['Control+Escape', 'Ctrl+Esc belongs to Windows'],
    ['Control+Shift+Escape', 'Ctrl+Shift+Esc belongs to Windows'],
  ]) {
    await page.keyboard.press(key);
    await expect(err, key).toHaveText(text);
  }
  await expect(page.locator('.prefs .pf-keys-top small')).toContainText('Keys go by their position on the keyboard');
  await recording(page, 'win.claude');
  // a free combo is kept: the table, the list, the store
  await page.keyboard.press('Control+Shift+F9');
  await expect(row(page, 'win.claude').locator('.hk-k')).not.toHaveClass(/\brec\b/);
  expect(await caps(page, 'win.claude')).toBe('Ctrl+Shift+F9');
  await expect(row(page, 'win.claude').locator('.hk-msg')).toHaveCount(0);
  expect(await js(page, "keyText(hkItem('win.claude').k)")).toBe('Ctrl+Shift+F9');
  expect(await js(page, "store.get('canvas-terminal-keys')")).toEqual({ 'win.claude': 'Ctrl+Shift+F9' });
  await expect(reset).toBeEnabled();
  // a changed combo is taken too; Escape cancels and keeps the old keys
  await row(page, 'win.grid').locator('.hk-k').click();
  await page.keyboard.press('Control+Shift+F9');
  await expect(row(page, 'win.grid').locator('.hk-msg.err')).toHaveText('Ctrl+Shift+F9 is taken: New agent window in the sidebar folder. Pick other keys');
  await page.keyboard.press('Control+Shift+Digit4');
  await expect(row(page, 'win.grid').locator('.hk-msg.err')).toHaveText('Ctrl+Shift+4 is taken: Window 1 to 9. Pick other keys');
  await page.keyboard.press('Escape');
  await expect(row(page, 'win.grid').locator('.hk-k')).not.toHaveClass(/\brec\b/);
  expect(await caps(page, 'win.grid')).toBe('Ctrl+Shift+F1');
  await expect(page.locator('.prefs')).toHaveCount(1);
  // a key a terminal needs is kept, with a warning
  await row(page, 'win.fold').locator('.hk-k').click();
  await page.keyboard.press('Control+KeyK');
  expect(await caps(page, 'win.fold')).toBe('Ctrl+K');
  await expect(row(page, 'win.fold').locator('.hk-msg.warn')).toHaveText(/^Saved\. Ctrl\+K: shells read Ctrl keys .*inside a terminal it stays the shell's$/);
  // Window 1 to 9 takes the modifiers with any digit; Alt+1 to 9 is taken (Alt+1, 2, 3 are the file view's tabs)
  await row(page, 'win.jump').locator('.hk-k').click();
  await page.keyboard.press('Alt+KeyQ');
  await expect(row(page, 'win.jump').locator('.hk-msg.err')).toHaveText('Hold the keys with a digit from 1 to 9');
  await page.keyboard.press('Alt+Digit3');
  await expect(row(page, 'win.jump').locator('.hk-msg.err')).toHaveText('Alt+2 is taken: Preview, Edit or Diff tab. Pick other keys');
  await page.keyboard.press('Alt+Shift+Digit3');
  expect(await caps(page, 'win.jump')).toBe('Alt+Shift+1-9');
  await expect(row(page, 'win.jump').locator('.hk-msg.warn')).toContainText('Alt+Shift+1: readline and PowerShell use Alt keys');
  // the + button's tip follows New terminal
  await row(page, 'win.new').locator('.hk-k').click();
  await page.keyboard.press('Control+Shift+KeyW');
  expect(await caps(page, 'win.new')).toBe('Ctrl+Shift+W');
  expect(await js(page, "document.getElementById('new-btn').dataset.tip")).toContain('Ctrl+Shift+W opens the default');
  // the search finds the new keys
  await page.locator('.prefs [data-keyq]').fill('ctrl+shift+f9');
  expect(await page.locator('.prefs .hk').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key))).toEqual(['win.claude']);
  await page.locator('.prefs [data-keyq]').fill('');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);

  // the new keys work and the old ones are free
  await board(page);
  const a0 = await agents(page);
  await page.keyboard.press('Control+Shift+KeyA');
  await page.waitForTimeout(300);
  expect(await agents(page)).toBe(a0);
  await page.keyboard.press('Control+Shift+F9');
  await expect.poll(() => agents(page)).toBe(a0 + 1);
  await board(page);
  await page.keyboard.press('Control+KeyK');
  await expect.poll(() => folded(page)).toBe(true);
  await page.keyboard.press('Control+KeyK');
  await expect.poll(() => folded(page)).toBe(false);
  // a text field keeps a combo without Shift (Ctrl+K), while Ctrl+Shift ones still work there (the deck's root pill
  // turns into the folder field on a click)
  await page.locator('.deck-head .root-pill').click();
  await expect(page.locator('#root-in')).toBeFocused();
  await page.keyboard.press('Control+KeyK');
  await page.waitForTimeout(300);
  expect(await folded(page)).toBe(false);
  await page.keyboard.press('Control+Shift+Enter');
  await expect.poll(() => filled(page)).toBe(true);
  await page.keyboard.press('Control+Shift+Enter');
  await expect.poll(() => filled(page)).toBe(false);
  await js(page, 'hkFocus(front)');
  // (unfolding gave the window's terminal the keys again)
  expect(await js(page, "!!document.activeElement?.closest('.xterm')")).toBe(true);
  await board(page);
  await page.keyboard.press('Alt+Shift+Digit2');
  await expect.poll(() => frontAt(page)).toBe(1);
  await page.keyboard.press('Control+Shift+Digit1');
  await page.waitForTimeout(300);
  expect(await frontAt(page)).toBe(1);
  // inside a terminal, Ctrl+K and Alt+Shift+1 stay the shell's (Alt+Shift+1 is Alt+! there)
  await spyTerm(page);
  const f = await js<number>(page, 'tiles.indexOf(front)');
  await page.keyboard.press('Control+KeyK');
  await expect.poll(() => sent(page)).toBe('\x0b');
  await js(page, 'window.__w=[]');
  await page.keyboard.press('Alt+Shift+Digit1');
  await expect.poll(() => sent(page)).toBe('\x1b!');
  expect(await js(page, 'tiles.indexOf(front)')).toBe(f);
  expect(await folded(page)).toBe(false);
  await unspy(page);

  // kept after a reload
  await page.reload({ waitUntil: 'load' });
  await ready(page, w);
  expect(await js(page, "store.get('canvas-terminal-keys')")).toEqual({
    'win.claude': 'Ctrl+Shift+F9',
    'win.fold': 'Ctrl+KeyK',
    'win.jump': 'Alt+Shift+Digit',
    'win.new': 'Ctrl+Shift+KeyW',
  });
  await openKeys(page);
  expect(await caps(page, 'win.claude')).toBe('Ctrl+Shift+F9');
  expect(await caps(page, 'win.fold')).toBe('Ctrl+K');
  expect(await caps(page, 'win.jump')).toBe('Alt+Shift+1-9');
  await expect(page.locator('.prefs .hk-k.mod')).toHaveCount(4);
  // Backspace while recording goes back to the default
  await row(page, 'win.fold').locator('.hk-k').click();
  await page.keyboard.press('Backspace');
  expect(await caps(page, 'win.fold')).toBe('Ctrl+Shift+H');
  await expect(row(page, 'win.fold').locator('.hk-msg.ok')).toHaveText('Back to the default, Ctrl+Shift+H');
  // Reset all: every default back, nothing kept
  await page.locator('.prefs [data-act="keys-reset"]').click();
  await expect(page.locator('.prefs [data-act="keys-reset"]')).toBeDisabled();
  expect(await caps(page, 'win.claude')).toBe('Ctrl+Shift+A');
  expect(await caps(page, 'win.jump')).toBe('Ctrl+Shift+1-9');
  expect(await caps(page, 'win.new')).toBe('Ctrl+Shift+T');
  await expect(page.locator('.prefs .hk-k.mod')).toHaveCount(0);
  expect(await js(page, "store.get('canvas-terminal-keys')")).toEqual({});
  expect(await js(page, "document.getElementById('new-btn').dataset.tip")).toContain('Ctrl+Shift+T opens the default');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  await board(page);
  const a1 = await agents(page);
  await page.keyboard.press('Control+Shift+KeyA');
  await expect.poll(() => agents(page)).toBe(a1 + 1);
  expect(errors).toEqual([]);
}]);

/** Every default, as Playwright names the key, with the action it runs (win.jump: each digit). */
const DEFAULTS: [string, string][] = [
  ['Control+Shift+KeyT', 'win.new'], ['Control+Shift+KeyA', 'win.claude'], ['Control+Shift+KeyX', 'win.close'], ['Control+Shift+KeyH', 'win.fold'], ['Control+Shift+KeyD', 'win.minimize'],
  ['Control+Shift+Enter', 'win.max'], ['Control+Tab', 'win.next'], ['Control+Shift+Tab', 'win.prev'],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n): [string, string] => [`Control+Shift+Digit${n}`, 'win.jump']),
  ['Control+Shift+F1', 'win.grid'], ['Control+Shift+F2', 'win.cols'], ['Control+Shift+F3', 'win.rows'], ['Control+Shift+F4', 'win.cascade'],
  ['Control+Shift+F5', 'win.focus'], ['Control+Shift+Period', 'agent.inbox'], ['Control+Shift+KeyG', 'app.drift'], ['Control+Shift+KeyY', 'app.nova'],
  ['Control+Shift+F6', 'win.foldall'], ['Control+Shift+KeyL', 'claude.list'], ['Control+Shift+KeyK', 'win.git'], ['Control+Shift+KeyO', 'win.mockups'],
  ['Control+Shift+KeyS', 'ship.open'], ['Control+Shift+KeyP', 'agent.servers'], ['Control+Shift+KeyE', 'side.focus-list'], ['Control+Shift+KeyU', 'win.talk'],
  ['Control+Shift+KeyQ', 'nova.talk'], ['Control+Shift+KeyB', 'app.side-hide'],
];

bodies.push(['every default reaches Nova and never the shell; what xterm 6 itself sends for them', async (page, errors, w) => {
  await ready(page, w);
  await spyTerm(page);
  // Nova's actions stand still, so only the routing is measured
  await js(page, 'window.__run={...HK_RUN};window.__hits=[];for(const k in HK_RUN)HK_RUN[k]=n=>window.__hits.push(k)');
  for (const [key, id] of DEFAULTS) {
    await js(page, `window.__w=[];window.__hits=[];${TERM}.term.focus()`);
    await page.keyboard.press(key);
    await expect.poll(() => js<string[]>(page, 'window.__hits'), { message: key }).toEqual([id]);
    await page.waitForTimeout(50);
    expect(await sent(page), key).toBe('');
  }
  // With Nova's keys off, xterm sends nothing for the letters, digits (but 2), brackets and period; Ctrl+Shift+Enter
  // is a plain Enter, Ctrl+Tab a Tab, Ctrl+Shift+Tab a Shift+Tab, Ctrl+Shift+2 is Ctrl+@ (as Ctrl+Space), and the F keys are their modifier sequences
  const own: Record<string, string> = {
    'Control+Shift+Enter': '\r', 'Control+Shift+Digit2': '\x00', 'Control+Tab': '\t', 'Control+Shift+Tab': '\x1b[Z',
    'Control+Shift+F1': '\x1b[1;6P', 'Control+Shift+F2': '\x1b[1;6Q', 'Control+Shift+F3': '\x1b[1;6R', 'Control+Shift+F4': '\x1b[1;6S', 'Control+Shift+F5': '\x1b[15;6~',
    'Control+Shift+F6': '\x1b[17;6~',
  };
  await js(page, 'HK_BOUND=[]');
  try {
    for (const [key] of DEFAULTS) {
      if (key === 'Control+Shift+KeyT' || key === 'Control+Shift+Period') continue;
      await js(page, `window.__w=[];${TERM}.term.focus()`);
      await page.keyboard.press(key);
      await page.waitForTimeout(50);
      const raw = await js<string>(page, "window.__w.join('')");
      expect(raw, key).toBe(own[key] ?? '');
    }
  } finally {
    await js(page, 'hkApply();Object.assign(HK_RUN,window.__run)');
    await unspy(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['stored shortcuts are checked when Nova starts: broken, taken, reserved and duplicate ones are dropped', async (page, errors, w) => {
  await ready(page, w);
  await js(
    page,
    `localStorage.setItem('canvas-terminal-keys',JSON.stringify({
      'win.fold':'Ctrl+Shift+F9', 'win.max':'Ctrl+Shift+F9',
      'win.claude':'Ctrl+Shift+KeyM', 'win.next':'Shift+KeyQ', 'win.prev':'Ctrl+Bogus', 'win.jump':'Ctrl+Shift+KeyJ',
      'win.grid':42, 'win.cols':'Ctrl+Alt+KeyQ', 'win.rows':'Ctrl+KeyZ', 'nope.id':'Ctrl+Shift+KeyU',
      'win.cascade':'Shift+Ctrl+KeyU', 'win.close':'Ctrl+Shift+Shift+KeyU', 'agent.inbox':'Ctrl+Escape', 'win.new':'Meta+Ctrl+KeyU',
      'win.focus':'Ctrl+Shift+F12'
    }))`,
  );
  await page.reload({ waitUntil: 'load' });
  await ready(page, w);
  // the first of two with the same keys goes; everything else broken goes; the store is cleaned up
  const kept = { 'win.max': 'Ctrl+Shift+F9', 'win.focus': 'Ctrl+Shift+F12' };
  expect(await js(page, 'HKB')).toEqual(kept);
  expect(await js(page, "JSON.parse(localStorage.getItem('canvas-terminal-keys'))")).toEqual(kept);
  expect(await js(page, "keyText(hkItem('win.fold').k)")).toBe('Ctrl+Shift+H');
  expect(await js(page, "keyText(hkItem('win.jump').k)")).toBe('Ctrl+Shift+1-9');
  // garbage that is not even an object is ignored too
  await js(page, "localStorage.setItem('canvas-terminal-keys','[1,2]')");
  await page.reload({ waitUntil: 'load' });
  await ready(page, w);
  expect(await js(page, 'HKB')).toEqual({});
  expect(await js(page, "keyText(hkItem('win.max').k)")).toBe('Ctrl+Shift+Enter');
  // a shortcut that cannot be kept (storage blocked) says so
  await js(page, "window.__set=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new Error('full')}");
  await openKeys(page);
  await row(page, 'win.fold').locator('.hk-k').click();
  await page.keyboard.press('Control+Shift+F9');
  await expect(page.locator('.prefs .toast')).toHaveText('Could not keep the shortcuts: they last until Nova restarts');
  await js(page, 'Storage.prototype.setItem=window.__set');
  await page.locator('.prefs [data-act="keys-reset"]').click();
  await page.keyboard.press('Escape');
  expect(await js(page, "JSON.parse(localStorage.getItem('canvas-terminal-keys'))")).toEqual({});
  expect(errors).toEqual([]);
}]);

bodies.push(['stored shortcuts that Nova\'s own keys now use are reset, with one toast after start', async (page, errors, w) => {
  await ready(page, w);
  // Alt+1 to 9 is now the file view's tabs (Alt+1, 2, 3), Ctrl+Shift+K the git menu's default: both are reset
  await js(
    page,
    `localStorage.setItem('canvas-terminal-keys',JSON.stringify({
      'win.jump':'Alt+Digit', 'win.fold':'Ctrl+Shift+KeyK', 'win.new':'Ctrl+Shift+KeyW'
    }))`,
  );
  await page.reload({ waitUntil: 'load' });
  await ready(page, w);
  expect(await js(page, 'HKB')).toEqual({ 'win.new': 'Ctrl+Shift+KeyW' });
  expect(await js(page, "JSON.parse(localStorage.getItem('canvas-terminal-keys'))")).toEqual({ 'win.new': 'Ctrl+Shift+KeyW' });
  expect(await js(page, "keyText(hkItem('win.jump').k)")).toBe('Ctrl+Shift+1-9');
  expect(await js(page, "keyText(hkItem('win.fold').k)")).toBe('Ctrl+Shift+H');
  await expect
    .poll(() => toastText(page), { timeout: 10_000 })
    .toBe('Some of your shortcuts now belong to new Nova keys and were reset. See Settings > Shortcuts.');
  expect(await js(page, 'HK_RESET')).toBe(false);

  // two changed ones with the same keys: the first goes, but that is not Nova's doing, so no toast
  await js(page, `localStorage.setItem('canvas-terminal-keys',JSON.stringify({'win.fold':'Ctrl+Shift+F9','win.max':'Ctrl+Shift+F9'}))`);
  await page.reload({ waitUntil: 'load' });
  await ready(page, w);
  expect(await js(page, 'HKB')).toEqual({ 'win.max': 'Ctrl+Shift+F9' });
  await page.waitForTimeout(1500);
  expect(await toastText(page)).not.toContain('new Nova keys');
  await js(page, "localStorage.setItem('canvas-terminal-keys','{}')");
  await page.reload({ waitUntil: 'load' });
  await ready(page, w);
  expect(errors).toEqual([]);
}]);

test.describe('hotkeys (app)', { tag: ['@app', '@hotkeys'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('hotkeys (demo)', { tag: ['@demo', '@hotkeys'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
