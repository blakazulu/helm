import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideList } from '../fixtures/deck';

/*
 * The sidebar has a third state: hidden (no sidebar, no rail; the board takes the whole width). Ctrl+Shift+B hides it and
 * brings it back as it was left (open or the rail), and so does "Hide sidebar" in the sidebar's and the rail's right-click
 * menu. While it is hidden, resting the pointer on the window's left edge around the middle (a strip 14 px wide, the
 * middle 40% of the height) fades in a small arrow tab; a click on it brings the sidebar back. The strip is no element,
 * so it covers nothing, and a held button never shows the tab. Ctrl+B on a hidden sidebar brings it back as it was; the
 * Claude list opens from the sidebar shown as a peek; the file-list keys bring the sidebar back open. The state is kept
 * (canvas-terminal-side: hidden). Show in sidebar and a Ctrl+click on a folder link bring a hidden sidebar back first, and
 * so does a step of the welcome tour that points into it; the tab never answers a pointer that is on a window at the
 * board's left edge; a fold that swings under the rail's width looks as it always did. Both worlds.
 *
 * "Nothing shows" is read from the tab's own state: it only ever shows from its rest timer (stab.pending) and only ever
 * goes from its leave timer (stab.leaving), so no timer means nothing is about to happen.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const bodies: [string, Body][] = [];

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
}
/** The sidebar's spring has come to rest. */
const settled = (page: Page) => expect.poll(() => js<boolean>(page, 'sideBusy()'), { timeout: 8_000 }).toBe(false);
/** Starts a test from the open sidebar, with no menu, peek or popover. */
async function reset(page: Page) {
  await js(page, '(()=>{closeMenu(true);closeCPop();rp.hide(true);setHidden(false);setCollapsed(false);document.activeElement?.blur();return 1})()');
  await settled(page);
}
interface Geo {
  hidden: boolean;
  collapsed: boolean;
  cls: string;
  sideW: number;
  sideVis: string;
  surfL: number;
  pad: number;
  rail: string;
  full: string;
  edge: string;
  kept: { hidden?: boolean; collapsed?: boolean } | null;
}
const geo = (page: Page) =>
  js<Geo>(
    page,
    `(()=>{const cs=getComputedStyle(sideEl);return{hidden:SIDE.hidden,collapsed:SIDE.collapsed,cls:app.className,sideW:Math.round(sideEl.getBoundingClientRect().width),sideVis:cs.visibility,
      surfL:Math.round(document.querySelector('#surface').getBoundingClientRect().left-app.getBoundingClientRect().left),pad:Math.round(parseFloat(getComputedStyle(app).paddingLeft)),
      rail:getComputedStyle(railEl).visibility,full:getComputedStyle(sideFull).visibility,edge:getComputedStyle(edgeEl).display,kept:store.get(SIDE_KEY)}})()`,
  );
const tab = (page: Page) => page.locator('#side-tab');
const tabOn = (page: Page) => js<boolean>(page, "document.querySelector('#side-tab').classList.contains('on')");
/** The tab is not showing and nothing is waiting to show it. */
const tabQuiet = (page: Page) => js<boolean>(page, "!stab.on&&!stab.pending&&!document.querySelector('#side-tab').classList.contains('on')");
/** The middle of the window's height, where the arrow tab lives. */
const mid = (page: Page) => js<number>(page, 'Math.round(innerHeight/2)');
const menuNames = (page: Page) => page.locator('.menu.on .mi .nm').allTextContents();
const menuItem = (page: Page, label: string) => page.locator('.menu.on .mi', { has: page.locator('.nm', { hasText: new RegExp(`^${label}$`) }) });

bodies.push(['Ctrl+Shift+B hides the sidebar completely and brings it back as it was; the board takes the whole width; kept across a reload', async (page, errors) => {
  await ready(page);
  await reset(page);
  const open = await geo(page);
  expect(open.hidden).toBe(false);
  expect(open.sideW).toBeGreaterThan(200);
  const places = await js<number[]>(page, 'tiles.map(t=>Math.round(t.x))');

  // hidden: no sidebar, no rail, no resize edge; the board starts at the window's own padding
  await page.keyboard.press('Control+Shift+KeyB');
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(true);
  await settled(page);
  const gone = await geo(page);
  expect(gone.cls).toMatch(/\bside-hidden\b/);
  expect(gone.sideW).toBe(0);
  expect(gone.sideVis).toBe('hidden');
  expect(gone.surfL).toBe(gone.pad);
  expect(gone.rail).toBe('hidden');
  expect(gone.full).toBe('hidden');
  expect(gone.edge).toBe('none');
  expect(gone.collapsed).toBe(false);
  expect(gone.kept?.hidden).toBe(true);
  // the windows keep their places on the board
  expect(await js<number[]>(page, 'tiles.map(t=>Math.round(t.x))')).toEqual(places);
  await expect(tab(page)).not.toHaveClass(/\bon\b/);

  // kept across a reload
  await page.reload({ waitUntil: 'load' });
  await ready(page);
  await settled(page);
  const again = await geo(page);
  expect(again.hidden).toBe(true);
  expect(again.sideVis).toBe('hidden');
  expect(again.surfL).toBe(again.pad);

  // back as it was: open, at its width
  await page.keyboard.press('Control+Shift+KeyB');
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(false);
  await settled(page);
  const back = await geo(page);
  expect(back.cls).not.toMatch(/\bside-hidden\b|\bcollapsed\b/);
  expect(back.sideW).toBe(open.sideW);
  expect(back.sideVis).toBe('visible');
  expect(back.surfL).toBe(open.surfL);
  expect(back.kept?.hidden).toBe(false);

  // from the rail it comes back as the rail, with either key
  await js(page, 'void setCollapsed(true)');
  await settled(page);
  const rail = await geo(page);
  expect(rail.cls).toMatch(/\bcollapsed\b/);
  for (const key of ['Control+Shift+KeyB', 'Control+KeyB']) {
    await page.keyboard.press('Control+Shift+KeyB');
    await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(true);
    await settled(page);
    expect((await geo(page)).surfL).toBe(gone.pad);
    // Ctrl+B is never taken from a field or a terminal: the keys are on the page here
    await js(page, 'void document.activeElement?.blur()');
    await page.keyboard.press(key);
    await expect.poll(() => js<boolean>(page, 'SIDE.hidden'), { message: key }).toBe(false);
    await settled(page);
    const r = await geo(page);
    expect(r.collapsed, key).toBe(true);
    expect(r.sideW, key).toBe(rail.sideW);
    expect(r.rail, key).toBe('visible');
  }
  // from inside a terminal too
  await js(page, "void tiles.find(t=>t.kind==='term').term.focus()");
  await page.keyboard.press('Control+Shift+KeyB');
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(true);
  await settled(page);
  await reset(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['the arrow tab shows only while the pointer rests on the middle of the left edge, and a click brings the sidebar back', async (page, errors) => {
  await ready(page);
  await reset(page);
  const y = await mid(page);
  // with the sidebar showing there is no tab, wherever the pointer rests
  await page.mouse.move(400, y, { steps: 2 });
  await page.mouse.move(5, y, { steps: 3 });
  expect(await tabQuiet(page)).toBe(true);

  await page.mouse.move(400, y, { steps: 2 });
  await js(page, 'void setHidden(true)');
  await settled(page);
  expect(await tabOn(page)).toBe(false);
  // the strip is no element: what is under the pointer there is the page as always, never the tab
  expect(await js<string>(page, `document.elementFromPoint(5,${y})?.id||''`)).not.toBe('side-tab');

  // outside the strip: too far right, too high, too low
  for (const [x, yy] of [[40, y], [5, Math.round(y * 0.4)], [5, Math.round(y * 1.6)]]) {
    // by way of x=40, so the pointer never crosses the middle of the edge on its way (a slow crossing is a rest there)
    await page.mouse.move(40, yy, { steps: 2 });
    await page.mouse.move(x, yy, { steps: 3 });
    expect(await tabQuiet(page), `${x},${yy}`).toBe(true);
  }
  // with a button held (a window being moved or resized) it stays away
  await page.mouse.move(400, y, { steps: 2 });
  await page.evaluate((yy) => document.dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: yy, buttons: 1, bubbles: true })), y);
  expect(await tabQuiet(page)).toBe(true);
  await page.evaluate((yy) => document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400, clientY: yy, buttons: 0, bubbles: true })), y);

  // resting in the strip: the tab fades in on the edge, a small glass button with an arrow
  await page.mouse.move(5, y + 30, { steps: 3 });
  await expect.poll(() => tabOn(page)).toBe(true);
  await expect(tab(page)).toHaveCSS('opacity', '1');
  await expect(tab(page)).toHaveAttribute('aria-label', 'Show sidebar');
  await expect(tab(page)).toHaveAttribute('data-tip', 'Show sidebar (Ctrl+Shift+B)');
  await expect.poll(async () => Math.round((await tab(page).boundingBox())!.x)).toBe(0);
  const box = (await tab(page).boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(24);
  expect(box.height).toBeLessThanOrEqual(64);
  expect(Math.abs(box.y + box.height / 2 - y)).toBeLessThanOrEqual(40);
  expect(await js<string>(page, "getComputedStyle(document.querySelector('#side-tab')).transitionDuration")).toContain('0.15s');
  // it stays while the pointer is on it, and goes a moment after the pointer left
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
  expect(await js<boolean>(page, 'stab.on&&!stab.leaving')).toBe(true);
  await page.mouse.move(400, y, { steps: 3 });
  await expect.poll(() => tabOn(page)).toBe(false);

  // back in the strip, a click on the tab: the sidebar returns and the tab goes
  await page.mouse.move(5, y, { steps: 3 });
  await expect.poll(() => tabOn(page)).toBe(true);
  await tab(page).click();
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(false);
  await settled(page);
  expect(await tabOn(page)).toBe(false);
  expect((await geo(page)).sideVis).toBe('visible');
  await reset(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['Hide sidebar is in the right-click menu of the sidebar and of the rail', async (page, errors, w) => {
  await ready(page);
  await reset(page);
  // the sidebar's header (its fold button)
  await page.locator('#side-btn').click({ button: 'right' });
  await expect(page.locator('.menu.on .hd').first()).toHaveText('Sidebar');
  expect(await menuNames(page)).toEqual(['Collapse to rail', 'Hide sidebar']);
  await expect(menuItem(page, 'Hide sidebar').locator('.sub')).toHaveText('Ctrl+Shift+B');
  await expect(menuItem(page, 'Collapse to rail').locator('.sub')).toHaveText('Ctrl+B');
  await menuItem(page, 'Hide sidebar').click();
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(true);
  await settled(page);
  await expect(page.locator('.menu')).toHaveCount(0);
  await reset(page);

  // empty space under the cards: the app's menu for the sidebar's folder ends with Hide sidebar; the demo has the sidebar's own menu there
  // (the demo's five projects and loose files overflow the list: its empty space is the padding at the end, scrolled to)
  await page.locator('#deck-list').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const tree = (await page.locator('#deck-list').boundingBox())!;
  await page.mouse.click(tree.x + 3, tree.y + tree.height - 4, { button: 'right' });
  await expect(page.locator('.menu.on')).toBeVisible();
  const names = await menuNames(page);
  expect(names.at(-1)).toBe('Hide sidebar');
  if (w === 'demo') expect(names).toEqual(['Collapse to rail', 'Hide sidebar']);
  else expect(names).toContain('New folder');
  // a row keeps its own menu
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu')).toHaveCount(0);
  await page.locator('#deck-list .row').first().click({ button: 'right' });
  await expect(page.locator('.menu.on')).toBeVisible();
  expect(await menuNames(page)).not.toContain('Hide sidebar');
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu')).toHaveCount(0);

  // the rail
  await js(page, 'void setCollapsed(true)');
  await settled(page);
  // the empty middle of the rail (no chip or button under it)
  const rail = (await page.locator('#rail').boundingBox())!;
  await page.mouse.click(rail.x + rail.width / 2, rail.y + rail.height * 0.62, { button: 'right' });
  await expect(page.locator('.menu.on .hd').first()).toHaveText('Sidebar');
  expect(await menuNames(page)).toEqual(['Show sidebar', 'Hide sidebar']);
  await menuItem(page, 'Hide sidebar').click();
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden')).toBe(true);
  await settled(page);
  expect((await geo(page)).collapsed).toBe(true);
  await reset(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['while hidden: the Claude list opens from a peek, the file-list keys bring the sidebar back, and Nova and Settings know the shortcut', async (page, errors) => {
  await ready(page);
  await reset(page);
  await js(page, 'void setHidden(true)');
  await settled(page);

  // the Claude list: the sidebar shows as a peek over the board, the list hangs on its Claude button, hidden stays hidden
  await page.keyboard.press('Control+Shift+KeyL');
  await expect(page.locator('#cpop')).toHaveClass(/\bon\b/);
  await expect(page.locator('#rpeek')).toHaveClass(/\bon\b/);
  expect(await js<string>(page, 'cpAnchor?.id')).toBe('claude-drop');
  expect(await js<boolean>(page, "rpeekEl.contains(document.querySelector('#claude-drop'))")).toBe(true);
  expect(await js<boolean>(page, 'SIDE.hidden')).toBe(true);
  // the list was placed where the button rests, not where the growing peek had it: placing it again later changes nothing
  const placed = await js<string>(page, 'cpEl.style.left+" "+cpEl.style.bottom');
  // (once the peek has finished growing: no transition of its own is running any more)
  await expect.poll(() => js<number>(page, 'rpeekEl.getAnimations().length'), { timeout: 5_000 }).toBe(0);
  // compared as numbers: the same place can print as 90.625px or 90.6249px
  const again = await js<string>(page, '(cpPlace(cpAnchor),cpEl.style.left+" "+cpEl.style.bottom)');
  const px = (v: string) => v.split(' ').map(parseFloat);
  px(again).forEach((n, i) => expect(Math.abs(n - px(placed)[i])).toBeLessThan(0.01));
  await page.mouse.move(700, 300, { steps: 2 });
  await page.keyboard.press('Escape');
  await expect(page.locator('#cpop')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
  expect((await geo(page)).hidden).toBe(true);
  expect(await tabOn(page)).toBe(false);

  // the peek's own button keeps the sidebar open: no longer hidden, no longer a peek
  await js(page, 'void rp.show()');
  await expect(page.locator('#rpeek')).toHaveClass(/\bon\b/);
  await page.locator('#side-btn').click();
  await expect.poll(() => js<boolean>(page, 'SIDE.hidden||SIDE.collapsed||rp.on')).toBe(false);
  await settled(page);
  expect((await geo(page)).sideVis).toBe('visible');

  // Ctrl+Shift+E (the keys into the file list) from hidden and folded: the sidebar is back open and has the keys at once
  await js(page, 'void (setCollapsed(true),setHidden(true))');
  await settled(page);
  await page.keyboard.press('Control+Shift+KeyE');
  expect(await js<boolean>(page, "!SIDE.hidden&&!SIDE.collapsed&&!!document.activeElement?.closest('#tree,#deck-list')")).toBe(true);
  await settled(page);

  // Nova: the action is there, labelled, and says where it left the sidebar
  expect(await js<boolean>(page, "novaActable('app.side-hide')&&!!NOVA_LABEL['app.side-hide']")).toBe(true);
  await js(page, "void HK_RUN['app.side-hide']()");
  await settled(page);
  expect(await js<string>(page, "NOVA_NOW['app.side-hide']()")).toBe('The sidebar is hidden.');
  expect(await js<string>(page, "NOVA_NOW['app.sidebar']()")).toBe('The sidebar is hidden.');
  await js(page, "void HK_RUN['app.sidebar']()");
  await settled(page);
  expect(await js<string>(page, "NOVA_NOW['app.sidebar']()")).toBe('The sidebar is shown.');
  await js(page, "void (setCollapsed(true),HK_RUN['app.side-hide'](),HK_RUN['app.side-hide']())");
  await settled(page);
  expect(await js<string>(page, "NOVA_NOW['app.side-hide']()")).toBe('The sidebar is back, folded to the rail.');
  await reset(page);

  // the one KEYS table: changeable, Ctrl+Shift+B by default, and taken for anything else
  expect(await js<string>(page, "hkItem('app.side-hide').def+' '+keyText(hkItem('app.side-hide').k)")).toBe('Ctrl+Shift+KeyB Ctrl+Shift+B');
  expect(await js<string>(page, "hkCheck('win.new','Ctrl+Shift+KeyB').err")).toBe('Ctrl+Shift+B is taken: Hide the sidebar completely and bring it back. Pick other keys');
  await page.keyboard.press('Control+Slash');
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Keyboard shortcuts');
  await expect(page.locator('.prefs .hk[data-key="app.side-hide"]')).toContainText('Hide the sidebar completely and bring it back');
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
  expect(errors).toEqual([]);
}]);

bodies.push(['reduced motion: the sidebar is gone and back at once, and the tab only fades', async (page, errors, w) => {
  test.skip(w === 'app', 'the media setting is emulated in the demo browser');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  await reset(page);
  await js(page, 'void setHidden(true)');
  // no spring: the width is at its end in the same turn. What is drawn follows within the 1 ms that the page's
  // reduced-motion rule gives every style change, so the drawn state is read once it is there
  expect(await js<boolean>(page, 'sideBusy()')).toBe(false);
  expect(await js<boolean>(page, 'SW.x===slotFor()&&SW.to===SW.x&&SW.v===0&&!SW.on')).toBe(true);
  await expect.poll(async () => (await geo(page)).sideVis).toBe('hidden');
  const gone = await geo(page);
  expect(gone.sideW).toBe(0);
  expect(gone.surfL).toBe(gone.pad);
  expect(await js<string>(page, "getComputedStyle(document.querySelector('#side-tab')).translate")).toMatch(/^(none|0px( 0px)?)$/);
  await js(page, 'void setHidden(false)');
  expect(await js<boolean>(page, 'sideBusy()')).toBe(false);
  expect(await js<boolean>(page, 'SW.x===slotFor()&&SW.to===SW.x&&SW.v===0&&!SW.on')).toBe(true);
  await expect.poll(async () => (await geo(page)).sideVis).toBe('visible');
  await expect.poll(async () => (await geo(page)).sideW).toBeGreaterThan(200);
  await page.emulateMedia({ reducedMotion: null });
  expect(errors).toEqual([]);
}]);

bodies.push(['Show in sidebar and a Ctrl+click on a folder link bring a hidden sidebar back, open, with the row shown', async (page, errors) => {
  await ready(page);
  await reset(page);
  // a project card (the deck view shows it selected)
  const dir = await js<string>(page, "document.querySelector('#deck-list .pcard').dataset.path");
  // hidden from the rail: it comes back open, since a row cannot be seen on the rail
  for (const how of ['sideShow', 'linkDefault'] as const) {
    await js(page, 'void setCollapsed(true)');
    await settled(page);
    await js(page, 'void setHidden(true)');
    await settled(page);
    expect((await geo(page)).sideVis).toBe('hidden');
    await js(page, how === 'sideShow' ? `void sideShow(${JSON.stringify(dir)})` : `void linkDefault(${JSON.stringify(dir)},'dir')`);
    expect(await js<boolean[]>(page, '[SIDE.hidden,SIDE.collapsed]'), how).toEqual([false, false]);
    await settled(page);
    const back = await geo(page);
    expect(back.sideVis, how).toBe('visible');
    expect(back.sideW, how).toBeGreaterThan(200);
    await expect(page.locator(`${sideList} .row.sel`), how).toHaveAttribute('data-path', dir);
  }
  // the follow of the focused window never brings it back by itself
  await js(page, 'void setHidden(true)');
  await settled(page);
  await js(page, `(async()=>{await sideReveal(${JSON.stringify(dir)});return 1})()`);
  expect(await js<boolean>(page, 'SIDE.hidden')).toBe(true);
  await reset(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['a tour step that points into a hidden sidebar brings it back and points at the button', async (page, errors) => {
  await ready(page);
  await reset(page);
  await js(page, 'void setHidden(true)');
  await settled(page);
  try {
    await js(page, 'void onbStart(true)');
    await expect(page.locator('.onb')).toHaveCount(1);
    // the first step (the board) leaves the sidebar hidden
    expect(await js<boolean>(page, 'SIDE.hidden')).toBe(true);
    // the + button's step: the sidebar is back, and the hole is on the button once it has arrived
    await js(page, 'void onbGo(1)');
    expect(await js<boolean>(page, 'SIDE.hidden')).toBe(false);
    await settled(page);
    await expect
      .poll(() =>
        js<number[]>(page, "(()=>{const h=document.querySelector('.onb-hole').getBoundingClientRect(),b=document.querySelector('#new-btn').getBoundingClientRect();return [Math.round(h.left-(b.left-6)),Math.round(h.top-(b.top-6)),+document.querySelector('.onb-hole').classList.contains('none')]})()"),
      )
      .toEqual([0, 0, 0]);
    // folded to the rail the open sidebar's + keeps its box, out of sight: it is no target, the card stands in the middle
    await js(page, 'void setCollapsed(true)');
    await settled(page);
    await expect.poll(() => js<boolean>(page, "document.querySelector('.onb-hole').classList.contains('none')")).toBe(true);
  } finally {
    await js(page, "void(ONB&&onbEnd('skipped'))");
    await expect(page.locator('.onb')).toHaveCount(0);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the arrow tab leaves a window at the left edge its resize edge, and a fold under the rail\'s width does not fade', async (page, errors) => {
  await ready(page);
  await reset(page);
  // a fold or an edge release that swings under the rail's width: the sidebar is as solid as ever
  expect(await js<string[]>(page, "(()=>{const was=SW.x;SW.x=railW()-9;sideRender();const o=[sideEl.style.opacity,String(side.vis)];SW.x=was;sideRender();return o})()")).toEqual(['', '1']);
  // on its way to hidden it fades with its width, and the flag is down again at rest
  await js(page, 'void setHidden(true)');
  expect(await js<boolean>(page, 'side.fade')).toBe(true);
  await settled(page);
  expect(await js<string>(page, "String(side.fade)+' '+sideEl.style.opacity")).toBe('false 0');

  // a window at the board's left edge, across the middle of the height
  const y = await mid(page);
  await js(page, "(()=>{const t=tiles.find(t=>t.kind==='term'&&!away(t));t.x=0;t.y=Math.max(0,innerHeight/2-board.getBoundingClientRect().top-80);t.off=0;place(t);front=t;return 1})()");
  const edge = await js<{ x: number; cls: string } | null>(
    page,
    `(()=>{for(let x=14;x>=0;x--){const e=document.elementFromPoint(x,${y});if(e?.closest('.tile'))return {x,cls:e.className};}return null})()`,
  );
  expect(edge, 'the window reaches into the strip').not.toBeNull();
  // the pointer on the window or its resize edge: the window's, the tab stays away
  await page.mouse.move(300, y, { steps: 2 });
  await page.mouse.move(edge!.x, y, { steps: 4 });
  expect(await tabQuiet(page)).toBe(true);
  // left of the window, on the window's own padding: the strip's, the tab comes
  await page.mouse.move(1, y, { steps: 3 });
  await expect.poll(() => tabOn(page)).toBe(true);
  await page.mouse.move(400, y, { steps: 3 });
  await expect.poll(() => tabOn(page)).toBe(false);
  await reset(page);
  expect(errors).toEqual([]);
}]);

test.describe.configure({ mode: 'serial' });

test.describe('the fully hidden sidebar (app)', { tag: ['@app', '@sidebar', '@rail', '@hotkeys'] }, () => {
  for (const [name, body] of bodies)
    test(name, async ({ app }) => {
      await body(app.page, app.consoleErrors, 'app');
    });
});
test.describe('the fully hidden sidebar (demo)', { tag: ['@demo', '@sidebar', '@rail', '@hotkeys'] }, () => {
  for (const [name, body] of bodies)
    test(name, async ({ preview }) => {
      await body(preview.page, preview.consoleErrors, 'demo');
    });
});
