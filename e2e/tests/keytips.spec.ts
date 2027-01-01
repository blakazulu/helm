import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Hold Ctrl for half a second and every visible control that has a shortcut shows its key (round 39 B,
 * mockups/round39/b-hold.html).
 *
 * The tips show only the last key: the close light X, the bar's window 1 its digit (on the button's top edge), the
 * sidebar fold B. Blue keycaps are exactly Ctrl+Shift, green (class c) Ctrl alone, purple (class s) anything else; the bar shows the legend. Letting go of
 * Ctrl, another key before the half second, a pointer down or Settings > Shortcuts's switch keeps them away. A
 * changed shortcut shows its new key. With Settings open only what is inside it gets a tip.
 *
 * Both worlds. Nothing here types into a terminal.
 */

type World = 'app' | 'demo';
type Tip = { k: string; n: string; t: string; c: string; x: number; y: number };
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const bodies: [string, Body][] = [];

/** A live terminal and two windows at least, so the bar has buttons. */
async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  for (let i = 0; i < 4 && (await js<number>(page, 'hkOrder().length')) < 2; i++) await js(page, 'newTerm()');
  await expect.poll(() => js<number>(page, 'hkOrder().length')).toBeGreaterThanOrEqual(2);
}
/** No element has the keys. */
const board = (page: Page) => js(page, 'document.activeElement?.blur()');
const tips = (page: Page) =>
  js<Tip[]>(
    page,
    "[...document.querySelectorAll('#keytips .keytip')].map(e=>({k:e.dataset.k,n:e.dataset.n||'',t:e.textContent,c:e.className,x:parseFloat(e.style.left),y:parseFloat(e.style.top)}))",
  );
const shown = (page: Page) => js<boolean>(page, "KT.on&&!!document.querySelector('#keytips.on .keytip')");
/** Tips gone: not up, and the overlay emptied once they faded. */
async function gone(page: Page) {
  await expect.poll(() => js<boolean>(page, 'KT.on')).toBe(false);
  await expect.poll(() => js<number>(page, "document.querySelectorAll('#keytips .keytip').length")).toBe(0);
}
/** Ctrl down and held until the tips are up. */
async function hold(page: Page) {
  await page.keyboard.down('Control');
  await expect.poll(() => shown(page), { timeout: 5_000 }).toBe(true);
}
/** The tips must not come: wait past the half second they would need, then check. */
async function never(page: Page) {
  await page.waitForTimeout(800);
  expect(await js<boolean>(page, 'KT.on')).toBe(false);
  expect(await js<number>(page, "document.querySelectorAll('#keytips .keytip').length")).toBe(0);
}

bodies.push(['holding Ctrl shows every key; letting go hides them', async (page, errors) => {
  await ready(page);
  // window 1 in front: its button is the one that is always in the bar
  await js(page, '(bringToFront(hkOrder()[0]),1)');
  await board(page);
  // when Ctrl went down and when the tips came up
  await js(
    page,
    "window.__kt={};addEventListener('keydown',e=>{if(e.key==='Control'&&!e.repeat)__kt.down=performance.now();},true);" +
      "__kt.mo=new MutationObserver(()=>{if(!__kt.on&&document.querySelector('#keytips.on'))__kt.on=performance.now();});" +
      "__kt.mo.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class']})",
  );
  await hold(page);
  const took = await js<number>(page, '__kt.mo.disconnect(),__kt.on-__kt.down');
  expect(took).toBeGreaterThanOrEqual(450);

  const all = await tips(page);
  expect(all.length).toBeGreaterThan(0);
  // the close light: X, blue (Ctrl+Shift), just below the light
  const close = all.filter((t) => t.k === 'win.close');
  expect(close.length).toBeGreaterThan(0);
  for (const t of close) {
    expect(t.t).toBe('X');
    expect(t.c).not.toMatch(/\b(c|s)\b/);
    expect(t.c).toMatch(/\blt\b/);
  }
  const lr = await js<{ x: number; b: number }>(
    page,
    "(r=>({x:r.left+r.width/2,b:r.bottom}))(front.el.querySelector('.l-close').getBoundingClientRect())",
  );
  const mine = close.find((t) => Math.abs(t.x - lr.x) < 1);
  expect(mine, 'the front window\'s close light has a tip').toBeTruthy();
  expect(mine!.y).toBeGreaterThan(lr.b);
  // minimize and fill: D and the Enter arrow
  expect(all.filter((t) => t.k === 'win.minimize' || t.k === 'win.fold').every((t) => t.t === 'D' || t.t === 'H')).toBe(true);
  expect(all.filter((t) => t.k === 'win.max').every((t) => t.t === '↵')).toBe(true);
  // the bar's window 1: its digit, centered on the button's top edge, so no word of the label is covered.
  // The bar is centered and its status ("All idle", "1 working") changes its width while the demo's Claude starts:
  // the tips follow the bar's size, so they are read again together with the button until they agree
  const w1 = all.find((t) => t.k === 'win.jump' && t.n === '1');
  expect(w1, 'window 1 in the bar has a tip').toBeTruthy();
  expect(w1!.t).toBe('1');
  await expect
    .poll(() =>
      js<boolean>(
        page,
        "(()=>{const r=[...strip.querySelectorAll('.items button')].find(b=>b.dataset.keyN==='1').getBoundingClientRect()," +
          "t=[...document.querySelectorAll('#keytips .keytip')].find(e=>e.dataset.k==='win.jump'&&e.dataset.n==='1');" +
          'return !!t&&Math.abs(parseFloat(t.style.left)-(r.left+r.width/2))<1&&Math.abs(parseFloat(t.style.top)-r.top)<1;})()',
      ), { timeout: 3_000 })
    .toBe(true);
  // every tip in the bar sits on its button's top edge (the bar's buttons all carry words)
  const barTops = await js<{ k: string; n: string; top: number }[]>(
    page,
    "[...strip.querySelectorAll('[data-key][data-tl],[data-key][data-tip]')].map(e=>({k:e.dataset.key,n:e.dataset.keyN||'',top:e.getBoundingClientRect().top}))",
  );
  const now = await tips(page);
  for (const b of barTops) {
    const t = now.find((x) => x.k === b.k && x.n === b.n && Math.abs(x.y - b.top) < 1);
    if (now.some((x) => x.k === b.k && x.n === b.n)) expect(t, `${b.k}${b.n} sits on the button's top edge`).toBeTruthy();
  }
  // the sidebar fold (or the rail's Show sidebar): B, green
  const side = all.find((t) => t.k === 'app.sidebar');
  expect(side, 'the sidebar fold has a tip').toBeTruthy();
  expect(side!.t).toBe('B');
  expect(side!.c).toMatch(/\bc\b/);
  // the Settings list's rows and the cockpit's questions are never taken for controls
  expect(all.some((t) => !t.k)).toBe(false);
  // the legend in the bar
  expect(await js<string>(page, "document.querySelector('#keytips .kt-leg').textContent")).toMatch(/^Blue Ctrl\+Shift, green Ctrl/);
  // the overlay never takes the mouse
  expect(await js<string>(page, "getComputedStyle(document.getElementById('keytips')).pointerEvents")).toBe('none');

  // a repeat of the held Ctrl keeps them; letting go hides them
  await page.keyboard.down('Control');
  expect(await shown(page)).toBe(true);
  await page.keyboard.up('Control');
  await gone(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['colors: only exact Ctrl+Shift is blue; nothing to tip shows nothing; a resize moves them in place', async (page, errors) => {
  await ready(page);
  expect(await js(page, "ktCap(['Ctrl','Shift','X'])")).toEqual({ t: 'X', c: '' });
  expect(await js(page, "ktCap(['Ctrl','B'])")).toEqual({ t: 'B', c: 'c' });
  expect(await js(page, "ktCap(['Ctrl','Shift','Alt','X']).c")).toBe('s');
  expect(await js(page, "ktCap(['Ctrl','Alt','X']).c")).toBe('s');
  expect(await js(page, "ktCap(['Alt','1']).c")).toBe('s');
  expect(await js(page, "ktCap(['F5']).c")).toBe('s');
  expect(await js(page, "ktCap(['Ctrl','Shift','Enter']).t")).toBe('↵');

  // a question is open and has no control with a shortcut: the overlay and the legend stay off
  await js(page, "askChoice('Key tips','Nothing here has a shortcut',[['cancel','Cancel']]);true");
  await expect(page.locator('.dlg')).toBeVisible();
  await page.keyboard.down('Control');
  await expect.poll(() => js<boolean>(page, 'KT.on'), { timeout: 5_000 }).toBe(true);
  expect(await js<boolean>(page, "!!document.querySelector('#keytips.on')")).toBe(false);
  expect(await js<number>(page, "document.querySelectorAll('#keytips .keytip,#keytips .kt-leg').length")).toBe(0);
  await page.keyboard.up('Control');
  await gone(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.dlg')).toHaveCount(0);

  // a resize while they are up moves the tips in place: the same elements, none starting over
  await board(page);
  await hold(page);
  await js(page, "window.__tips=[...document.querySelectorAll('#keytips .keytip')]");
  // several resize events in one frame measure them once, in the next frame
  expect(await js<number>(page, "window.__kp=ktPaint;window.__kn=0;ktPaint=()=>{__kn++;return __kp();};for(let i=0;i<5;i++)dispatchEvent(new Event('resize'));__kn")).toBe(0);
  await js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
  expect(await js<number>(page, '__kn')).toBe(1);
  await js(page, 'ktPaint=__kp;1');
  expect(await js<boolean>(page, "window.__tips.every(t=>t.isConnected)&&!document.querySelector('#keytips .kt-new')")).toBe(true);
  expect(await shown(page)).toBe(true);
  await page.keyboard.up('Control');
  await gone(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['another key, a pointer down or the wheel keeps them away', async (page, errors) => {
  await ready(page);
  await board(page);
  // Ctrl then C before the half second: a shortcut, no tips
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyC');
  await never(page);
  await page.keyboard.up('Control');

  // Ctrl then a pointer down (a Ctrl+click or a Ctrl+drag): no tips
  await page.keyboard.down('Control');
  await js(page, "document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,ctrlKey:true}))");
  await never(page);
  await page.keyboard.up('Control');

  // a pointer button held down (a drag on its way), then Ctrl: no tips; once it is let go, Ctrl shows them again
  await js(page, "document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,buttons:1}))");
  await page.keyboard.down('Control');
  await never(page);
  await page.keyboard.up('Control');
  await js(page, "document.body.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,buttons:0}))");
  await hold(page);
  await page.keyboard.up('Control');
  await gone(page);

  // up already: a pointer down, the wheel or another key puts them away while Ctrl is still held
  await hold(page);
  await js(page, "document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,ctrlKey:true}))");
  await gone(page);
  await page.keyboard.up('Control');
  await hold(page);
  await js(page, "document.body.dispatchEvent(new WheelEvent('wheel',{bubbles:true,ctrlKey:true,deltaY:1}))");
  await gone(page);
  await page.keyboard.up('Control');
  await hold(page);
  await page.keyboard.down('Shift');
  await gone(page);
  await page.keyboard.up('Shift');
  await page.keyboard.up('Control');

  // Ctrl with Shift already down: a chord on its way, no tips
  await page.keyboard.down('Shift');
  await page.keyboard.down('Control');
  await never(page);
  await page.keyboard.up('Control');
  await page.keyboard.up('Shift');
  expect(errors).toEqual([]);
}]);

bodies.push(['Settings > Shortcuts turns them off and on', async (page, errors) => {
  await ready(page);
  await board(page);
  await page.keyboard.press('Control+Comma');
  await expect(page.locator('.prefs')).toBeVisible();
  await page.locator('.prefs .pf-it[data-sec="keys"]').click();
  const sw = page.locator('.prefs [data-sw="keytips"]');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(sw.locator('xpath=..')).toContainText('Hold Ctrl to show shortcut keys');
  await expect(sw.locator('xpath=..')).toContainText('Each button shows its key while you hold Ctrl');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  expect(await js(page, "store.get('canvas-terminal-keytips')")).toBe('0');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  await board(page);

  await page.keyboard.down('Control');
  await never(page);
  await page.keyboard.up('Control');

  // on again
  await page.keyboard.press('Control+Comma');
  await page.locator('.prefs .pf-it[data-sec="keys"]').click();
  await page.locator('.prefs [data-sw="keytips"]').click();
  await expect(page.locator('.prefs [data-sw="keytips"]')).toHaveAttribute('aria-checked', 'true');
  expect(await js(page, "store.get('canvas-terminal-keytips')")).toBe('1');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  await board(page);
  await hold(page);
  await page.keyboard.up('Control');
  await gone(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['a changed shortcut shows its new key', async (page, errors) => {
  await ready(page);
  await board(page);
  await js(page, "hkSet('win.close','Ctrl+Shift+KeyW')");
  try {
    await hold(page);
    const close = (await tips(page)).filter((t) => t.k === 'win.close');
    expect(close.length).toBeGreaterThan(0);
    for (const t of close) expect(t.t).toBe('W');
    await page.keyboard.up('Control');
    await gone(page);
  } finally {
    await page.keyboard.up('Control');
    await js(page, "hkSet('win.close',null)");
  }
  expect(await js(page, "hkSub('win.close')")).toBe('Ctrl+Shift+X');
  expect(errors).toEqual([]);
}]);

bodies.push(['with Settings open only what is inside it gets a tip', async (page, errors) => {
  await ready(page);
  await board(page);
  await page.keyboard.press('Control+Comma');
  await expect(page.locator('.prefs')).toBeVisible();
  await page.locator('.prefs .pf-it[data-sec="nova"]').click();
  // the Show Nova AI row names Ctrl+Shift+Y (it is in the "On the board" group: a folded row is
  // not seen, so it gets no tip; the test opens the group)
  await js(page, "novaFoldGo('board');true");
  await js(page, "PF.el.querySelector('[data-sw=novaShow]').scrollIntoView({block:'center'})");
  await hold(page);
  const all = await tips(page);
  expect(all.map((t) => t.k)).toContain('app.nova');
  expect(all.find((t) => t.k === 'app.nova')!.t).toBe('Y');
  // nothing behind the sheet: no window light, no bar button, no top bar
  expect(all.every((t) => t.k === 'app.nova')).toBe(true);
  await page.keyboard.up('Control');
  await gone(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

test.describe('key tips (app)', { tag: ['@app', '@hotkeys', '@windows'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('key tips (demo)', { tag: ['@demo', '@hotkeys', '@windows'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
