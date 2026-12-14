import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * One tooltip for the whole page (the user, 2026-12-14): every control shows Helm's dark tip (the look the top bar's
 * tips had), never the browser's white `title` tip, with the key caps wherever the control has a KEYS id.
 *
 * Checked here: a sidebar button and a window's traffic light show the dark tip with their words; a control with a
 * shortcut shows its caps, and new caps after the shortcut is changed; the tip sits below its control, or above it
 * at the bottom of the window; Esc and a pointer press hide it; no element on the main surfaces (the board, the
 * sidebar, the bar, Settings and every section of it, a menu) keeps a native `title`; a stray title (built by
 * anything) becomes data-tip on hover. Both worlds. Nothing here types into a terminal.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const bodies: [string, Body][] = [];
const TIP = '.tip.on';

/** A live terminal and two windows, so the bar has buttons. */
async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  for (let i = 0; i < 4 && (await js<number>(page, 'hkOrder().length')) < 2; i++) await js(page, 'newTerm()');
  await expect.poll(() => js<number>(page, 'hkOrder().length')).toBeGreaterThanOrEqual(2);
}
/** The pointer away from every control, and the tip gone. */
async function away(page: Page) {
  await page.mouse.move(2, 2);
  await page.mouse.move(640, 300);
  await expect(page.locator(TIP)).toHaveCount(0);
}
/** Every element that would still show the browser's white tooltip (frames and terminals are out of scope). */
const natives = (page: Page) =>
  js<string[]>(
    page,
    "[...document.querySelectorAll('[title]')].filter(e=>e.tagName!=='IFRAME'&&!e.closest('.xterm')).map(e=>(e.id?'#'+e.id:e.tagName.toLowerCase()+'.'+[...e.classList].join('.'))+' '+e.getAttribute('title'))",
  );
const tipBox = (page: Page) =>
  js<{ bg: string; radius: string; top: number; bottom: number; left: number; right: number; up: boolean }>(
    page,
    "(()=>{const t=document.querySelector('.tip.on'),r=t.getBoundingClientRect(),s=getComputedStyle(t);return{bg:s.backgroundColor,radius:s.borderTopLeftRadius,top:r.top,bottom:r.bottom,left:r.left,right:r.right,up:t.classList.contains('up')}})()",
  );
const rectOf = (page: Page, sel: string) =>
  js<{ top: number; bottom: number }>(page, `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return{top:r.top,bottom:r.bottom}})()`);

bodies.push(['a sidebar button and a traffic light show the dark tip with their words', async (page, errors) => {
  await ready(page);
  await away(page);
  await page.locator('#new-btn').hover();
  const tip = page.locator(TIP);
  await expect(tip).toContainText('New terminal: pick a shell');
  // Helm's dark tip, the top bar's look: dark glass, 7 px corners, below the button
  const b = await tipBox(page);
  expect(b.bg).toBe('rgba(44, 44, 54, 0.94)');
  expect(b.radius).toBe('7px');
  const r = await rectOf(page, '#new-btn');
  expect(b.top).toBeGreaterThanOrEqual(r.bottom);
  expect(b.up).toBe(false);
  // the button keeps no native title, and its name
  expect(await page.locator('#new-btn').getAttribute('title')).toBeNull();
  await expect(page.locator('#new-btn')).toHaveAttribute('aria-label', 'New terminal');
  // straight on to a window's close light: its tip at once
  const close = page.locator('section.tile.front .l-close').first();
  await close.hover();
  await expect(tip).toContainText('Close', { timeout: 300 });
  await expect(tip.locator('kbd')).toHaveText(['Ctrl', 'Shift', 'X']);
  await away(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['a control with a shortcut shows its caps, and the new caps once the shortcut changes', async (page, errors) => {
  await ready(page);
  await away(page);
  const tip = page.locator(TIP);
  await page.locator('#new-btn').hover();
  await expect(tip.locator('kbd')).toHaveText(['Ctrl', 'Shift', 'T']);
  await expect(tip).toContainText('opens the default');
  await away(page);
  await js(page, "hkSet('win.new','Ctrl+Shift+F8');true");
  try {
    await page.locator('#new-btn').hover();
    await expect(tip.locator('kbd')).toHaveText(['Ctrl', 'Shift', 'F8']);
    await away(page);
  } finally {
    await js(page, "hkSet('win.new',null);true");
  }
  // a window's lights name their keys too
  await page.locator('section.tile.front .l-max').first().hover();
  await expect(tip.locator('kbd').first()).toHaveText('Ctrl');
  await away(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['at the bottom of the window the tip goes above its control', async (page, errors) => {
  await ready(page);
  await away(page);
  const btn = page.locator('#strip .items button[data-key]').first();
  await btn.hover();
  await expect(page.locator(TIP)).toBeVisible();
  const r = await btn.boundingBox();
  const b = await tipBox(page);
  const vh = await js<number>(page, 'innerHeight');
  expect(b.bottom).toBeLessThanOrEqual(vh);
  // above the bar button (the dock sits on the board's bottom edge) or below it when there is room
  if (b.up) expect(b.bottom).toBeLessThanOrEqual(r!.y + 0.5);
  else expect(b.top).toBeGreaterThanOrEqual(r!.y + r!.height - 0.5);
  // never over the pointer: the pointer rests in the button's middle
  const px = r!.x + r!.width / 2, py = r!.y + r!.height / 2;
  expect(px >= b.left && px <= b.right && py >= b.top && py <= b.bottom).toBe(false);
  await away(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['Esc and a pointer press hide the tip; it stays away until the pointer leaves', async (page, errors) => {
  await ready(page);
  await away(page);
  const tip = page.locator(TIP);
  await page.locator('#new-btn').hover();
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await away(page);
  const close = page.locator('section.tile.front .l-close').first();
  await close.hover();
  await expect(tip).toBeVisible();
  await page.mouse.down({ button: 'right' });
  await expect(tip).toHaveCount(0);
  await page.mouse.up({ button: 'right' });
  await page.keyboard.press('Escape');
  await away(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['no element on the main surfaces keeps a native title; a stray one becomes data-tip on hover', async (page, errors) => {
  await ready(page);
  await away(page);
  expect(await natives(page)).toEqual([]);
  // a menu (right-click on the board)
  await js(page, "openMenu(200,200,{groups:[{title:'Test',items:[['●','One','var(--gold)',()=>{}]]}]});true");
  expect(await natives(page)).toEqual([]);
  await page.keyboard.press('Escape');
  // Settings, every section
  await page.keyboard.press('Control+Comma');
  await expect(page.locator('.prefs')).toBeVisible();
  const secs = await js<string[]>(page, "[...document.querySelectorAll('.prefs .pf-it[data-sec]')].map(b=>b.dataset.sec)");
  expect(secs.length).toBeGreaterThan(5);
  for (const s of secs) {
    await page.locator(`.prefs .pf-it[data-sec="${s}"]`).click();
    expect(await natives(page), s).toEqual([]);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  // the Control center
  await js(page, 'ccToggle();true');
  await expect(page.locator('.prefs.ccs')).toBeVisible();
  expect(await natives(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs.ccs')).toHaveCount(0);
  // a title written by anything else: the browser never gets to show it
  await js(page, "(()=>{const b=document.createElement('button');b.id='tip-stray';b.title='Stray words (Ctrl+S)';b.style.cssText='position:fixed;left:300px;top:300px;width:30px;height:30px;z-index:9999';document.body.appendChild(b);return true})()");
  await page.locator('#tip-stray').hover();
  // its keys written at the end show as caps
  await expect(page.locator(TIP)).toHaveText('Stray wordsCtrlS');
  await expect(page.locator(TIP).locator('kbd')).toHaveText(['Ctrl', 'S']);
  expect(await page.locator('#tip-stray').getAttribute('title')).toBeNull();
  await expect(page.locator('#tip-stray')).toHaveAttribute('aria-label', 'Stray words (Ctrl+S)');
  // removed under the pointer: the tip goes with it
  await js(page, "document.getElementById('tip-stray').remove();true");
  await expect(page.locator(TIP)).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

test.describe('one tooltip (app)', { tag: ['@app', '@tooltips', '@hotkeys'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});
test.describe('one tooltip (demo)', { tag: ['@demo', '@tooltips', '@hotkeys'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
