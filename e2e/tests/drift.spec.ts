import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Drift (round 19): a boat game on a canvas behind the windows.
 *
 * Off costs nothing (no canvas, no loop). On: the canvas is the board's first child and covers its visible
 * area (also when the board scrolls); its loop stops while Helm is away (blur) and the round's time stands
 * still; the islands are the windows that are not folded or minimized. The bar button and Ctrl+Shift+G (also
 * from a terminal) toggle it; it hides the sidebar and shows it again only if it hid it and nobody changed it.
 * Pressing the water steers without taking the focus, also over a window; double-click on the water opens
 * nothing, right-click still opens the board menu; a window over the boat pushes it out. A Claude window
 * waiting on the user pauses it (only the water dims; the windows still take clicks); Go to it jumps there;
 * Answered / Resume needs a click; that card wins over the round-over view. The best score survives a reload.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];

/** Drift off, a live terminal (a new one when an earlier test closed them all; the app is shared by the file's
 *  tests), no Claude window (the demo's scripted Claude would pause the game) and the sidebar at rest. */
async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(page, "drStop();for(const t of tiles.filter(t=>t.kind==='agent'))closeTile(t);if(!tiles.some(t=>t.kind==='term'&&t.state!=='dead'))newTerm();true");
  await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='agent').length")).toBe(0);
  await settle(page);
}
/** The sidebar's spring at rest (starting and stopping Drift folds and unfolds it). */
const settle = (page: Page) => expect.poll(() => js<boolean>(page, '!sideBusy()'), { timeout: 10_000 }).toBe(true);
const frames = (page: Page) => js<number>(page, 'DR.frames');
/** A point on the water (the canvas is what is there), in page coordinates, near the boat. */
const water = (page: Page) =>
  js<{ x: number; y: number }>(
    page,
    `(()=>{const r=board.getBoundingClientRect();for(const [dx,dy] of [[0,-60],[60,0],[-60,0],[0,60],[90,-90],[-90,-90],[90,90],[-90,90]]){const x=r.left+DR.boat.x+dx,y=r.top+DR.boat.y+dy;if(document.elementFromPoint(x,y)===DR.canvas)return{x,y};}throw new Error('no open water near the boat')})()`,
  );
const away = (page: Page) => js(page, `document.hasFocus=()=>false;dispatchEvent(new Event('blur'));true`);
const back = (page: Page) => js(page, `delete document.hasFocus;dispatchEvent(new Event('focus'));true`);

bodies.push(['off costs nothing; on draws behind the windows; stops while away; islands; text size', async (page, errors) => {
  await ready(page);
  expect(await js(page, "!!document.querySelector('#board canvas.drift')")).toBe(false);
  expect(await js(page, 'DR.raf')).toBe(0);
  await js(page, 'drStart()');
  await settle(page);
  expect(await js(page, 'board.firstElementChild.className')).toBe('drift');
  const f0 = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(f0 + 5);
  // away: no frames, the clock stands still
  await away(page);
  const f1 = await frames(page), l1 = await js<number>(page, 'DR.left');
  await page.waitForTimeout(1000);
  expect(await frames(page)).toBe(f1);
  expect(await js<number>(page, 'DR.left')).toBe(l1);
  await back(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(f1);
  // islands: windows that are not folded or minimized
  await js(page, "newTerm()");
  await js(page, "minimize(tiles.filter(t=>t.kind==='term').at(-1),true)");
  expect(await js<number>(page, 'drIslands().length')).toBe(await js<number>(page, "tiles.filter(t=>!away(t)&&!t.el.classList.contains('closing')).length"));
  // text size
  await js(page, 'setSize(20)');
  await expect.poll(() => js<number>(page, 'DR.k')).toBe(1.25);
  await js(page, 'setSize(16)');
  await js(page, 'drStop()');
  expect(await js(page, "!!document.querySelector('#board canvas.drift')||!!document.querySelector('#dr-hud')")).toBe(false);
  expect(await js(page, 'DR.raf')).toBe(0);
  const f2 = await frames(page);
  await page.waitForTimeout(500);
  expect(await frames(page)).toBe(f2);
  expect(errors).toEqual([]);
}]);

bodies.push(['a scrolled board: the canvas covers the visible area and the islands move with the scroll', async (page, errors) => {
  await ready(page);
  await js(page, 'drStart()');
  await settle(page);
  await js(page, "const t=tiles.find(t=>t.kind==='term');t.x=board.clientWidth-80;place(t);boardScroll();true");
  await expect.poll(() => js<boolean>(page, "board.classList.contains('scroll')")).toBe(true);
  await expect.poll(() => js<number>(page, 'board.scrollLeft=100,board.scrollLeft')).toBe(100);
  await expect
    .poll(() => js<number[]>(page, "(()=>{const c=DR.canvas.getBoundingClientRect(),b=board.getBoundingClientRect();return[Math.round(c.left-b.left),Math.round(c.width-board.clientWidth)]})()"))
    .toEqual([0, 0]);
  expect(await js<number>(page, "(()=>{const t=tiles.find(t=>t.kind==='term');return drIslands().find(r=>r.t===t).x-(t.x+(t.off||0)-board.scrollLeft)})()")).toBe(0);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['the bar button and Ctrl+Shift+G (also from a terminal) toggle it; the sidebar hides completely and comes back', async (page, errors) => {
  await ready(page);
  await js(page, 'setHidden(false);setCollapsed(false)');
  await page.locator('#drift-btn').click();
  expect(await js(page, 'DR.on')).toBe(true);
  await expect(page.locator('#drift-btn')).toHaveAttribute('aria-pressed', 'true');
  // hidden, not folded to the rail (the user, 2026-12-14)
  expect(await js(page, '[SIDE.hidden,SIDE.collapsed]')).toEqual([true, false]);
  await page.locator('#drift-btn').click();
  expect(await js(page, 'DR.on')).toBe(false);
  expect(await js(page, 'SIDE.hidden')).toBe(false);
  // from a terminal; the focus stays there
  await js(page, "tiles.find(t=>t.kind==='term').term.focus()");
  await page.keyboard.press('Control+Shift+KeyG');
  expect(await js(page, 'DR.on')).toBe(true);
  expect(await js(page, "!!document.activeElement.closest('.xterm')")).toBe(true);
  // Drift's hide is never saved
  expect(await js(page, 'store.get(SIDE_KEY).hidden')).toBe(false);
  // the user showed it while on: stopping leaves it as it is
  await js(page, 'setHidden(false)');
  await page.keyboard.press('Control+Shift+KeyG');
  expect(await js(page, 'DR.on')).toBe(false);
  expect(await js(page, 'SIDE.hidden')).toBe(false);
  // started already hidden: stays hidden
  await js(page, 'setHidden(true);drStart();drStop()');
  expect(await js(page, 'SIDE.hidden')).toBe(true);
  await js(page, 'setHidden(false)');
  // the bar stays while on with no windows
  await js(page, 'drStart()');
  await js(page, 'for(const t of tiles.slice())closeTile(t)');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  await expect(page.locator('#strip')).toBeVisible();
  await expect(page.locator('#drift-btn')).toBeVisible();
  await page.locator('#drift-btn').click();
  // stopped with nothing open: the bar stays as the empty dock's Drift pill (round 78 C)
  await expect(page.locator('#strip')).toBeVisible();
  await expect(page.locator('#strip')).toHaveClass(/\bempty\b/);
  expect(errors).toEqual([]);
}]);

bodies.push(['the water: steering, over a window, no double-click terminal, the board menu, the push-out', async (page, errors) => {
  await ready(page);
  await js(page, 'drStart()');
  await settle(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(2);
  const p = await water(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 200, p.y - 80);
  await expect.poll(() => js<boolean>(page, '!!DR.steer')).toBe(true);
  await expect.poll(() => js<number>(page, 'Math.hypot(DR.boat.vx,DR.boat.vy)')).toBeGreaterThan(0);
  // held over a window: still steering
  const t = await js<{ x: number; y: number }>(page, "(()=>{const r=tiles.find(t=>!away(t)).el.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()");
  await page.mouse.move(t.x, t.y);
  await expect.poll(() => js<number>(page, `Math.round(DR.steer.x+board.getBoundingClientRect().left-${t.x})`)).toBe(0);
  await page.mouse.up();
  expect(await js(page, 'DR.steer')).toBe(null);
  // double-click on the water opens nothing
  const n = await js<number>(page, 'tiles.length');
  const q = await water(page);
  await page.mouse.dblclick(q.x, q.y);
  await page.waitForTimeout(300);
  expect(await js<number>(page, 'tiles.length')).toBe(n);
  // right-click still opens the board menu
  await page.mouse.click(q.x, q.y, { button: 'right' });
  await expect(page.locator('.menu')).toContainText('New window here');
  await js(page, 'closeMenu(true)');
  // a window over the boat pushes it out
  await js(page, "const t=tiles.find(t=>!away(t));const r=drIslands().find(r=>r.t===t);DR.boat.x=r.x+r.w/2;DR.boat.y=r.y+r.h/2;DR.boat.vx=DR.boat.vy=0;true");
  await expect
    .poll(() => js<boolean>(page, "(()=>{const m=12*DR.k,b=DR.boat;return!drIslands().some(r=>b.x>r.x-m+1&&b.x<r.x+r.w+m-1&&b.y>r.y-m+1&&b.y<r.y+r.h+m-1)})()"))
    .toBe(true);
  // after Drift, the double-click on empty board opens a terminal again
  await js(page, 'drStop()');
  await settle(page);
  // the app's test screen is small: a window can fill the board, so the windows step aside first
  await js(page, 'for(const t of tiles)if(!t.mz)minimize(t,true);true');
  const e = await js<{ x: number; y: number }>(
    page,
    "(()=>{const r=board.getBoundingClientRect();for(let y=r.top+40;y<r.bottom-80;y+=30)for(let x=r.left+40;x<r.right-40;x+=30){const el=document.elementFromPoint(x,y);if(el===board||el===svg)return{x,y};}throw new Error('no empty board')})()",
  );
  await page.mouse.dblclick(e.x, e.y);
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(n + 1);
  expect(errors).toEqual([]);
}]);

bodies.push(['the best score is kept (and survives a reload in the demo)', async (page, errors, w) => {
  await ready(page);
  await js(page, "store.set('canvas-terminal-drift',null);DR.best=0;drStart();DR.score=7;DR.left=0.01");
  await expect.poll(() => js<boolean>(page, 'DR.over')).toBe(true);
  await expect(page.locator('#dr-hud')).toContainText('Round over: 7 lights');
  if (w === 'app') {
    expect(await js(page, "store.get('canvas-terminal-drift')")).toEqual({ best: 7 });
    await js(page, 'drStop()');
    expect(errors).toEqual([]);
    return;
  }
  await page.reload();
  await expect.poll(() => js<number>(page, "store.get('canvas-terminal-drift')?.best")).toBe(7);
  expect(await js(page, 'DR.best')).toBe(7);
  expect(await js(page, 'DR.on')).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['an empty board says nothing is open and names the Drift key; any window or Drift hides it', async (page, errors) => {
  await ready(page);
  await js(page, 'for(const t of [...tiles])closeTile(t,true);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  const note = page.locator('.board-empty');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Nothing is open');
  await expect(note).toContainText('Drift');
  await js(page, 'drToggle();true');
  await expect(note).toBeHidden();
  await js(page, 'drStop();true');
  await expect(note).toBeVisible();
  await js(page, 'newTerm();true');
  await expect(note).toBeHidden();
  expect(errors).toEqual([]);
}]);

test.describe('Drift in the app', { tag: ['@app', '@drift'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
  test('typing still reaches the terminal while Drift runs', async ({ app }) => {
    const { page } = app;
    await ready(page);
    await js(page, 'drStart()');
    await settle(page);
    // steering first: the press on the water must not take the focus from the terminal
    // its own new terminal (a real shell)
    await js(page, 'window.__drT=newTerm();true');
    await expect.poll(() => js<boolean>(page, "__drT.state!=='dead'&&!!__drT.term"), { timeout: 30_000 }).toBe(true);
    await js(page, '__drT.term.focus()');
    const p = await water(page);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 80, p.y - 40);
    await page.mouse.up();
    expect(await js(page, "!!document.activeElement.closest('.xterm')")).toBe(true);
    await typeText(page, 'echo drift-ok');
    await page.keyboard.press('Enter');
    await expect
      .poll(() => js<string>(page, "(()=>{const b=__drT.term.buffer.active;let s='';for(let i=0;i<b.length;i++)s+=b.getLine(i)?.translateToString(true)+'\\n';return s})()"), { timeout: 15_000 })
      .toMatch(/^drift-ok\s*$/m);
    expect(await js(page, "!!document.activeElement.closest('.xterm')")).toBe(true);
    expect(await js(page, 'DR.on')).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });
});
test.describe('Drift in the demo', { tag: ['@demo', '@drift'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
  test("Claude waiting pauses it: Go to it, Answered, Resume; the card wins over the round's end", async ({ preview }) => {
    test.setTimeout(90_000);
    const { page } = preview;
    await expect.poll(() => js(page, `tiles.filter(t=>t.kind==='agent').length`), { timeout: 15_000 }).toBe(1);
    await js(page, 'drStart()');
    // the scripted demo Claude asks for permission
    await expect.poll(() => js(page, 'ckWaiting().length'), { timeout: 30_000 }).toBe(1);
    await expect.poll(() => js(page, 'DR.paused&&DR.why')).toBe('need');
    await expect(page.locator('#dr-card')).toContainText(`Claude in ${await js<string>(page, 'ckName(ckWaiting()[0])')} is asking you something.`);
    await expect(page.locator('#dr-hud')).toBeHidden();
    const l = await js<number>(page, 'DR.left');
    await page.waitForTimeout(1000);
    expect(await js<number>(page, 'DR.left')).toBe(l);
    // the windows still take clicks: nothing covers them
    expect(await js(page, "(()=>{const t=ckWaiting()[0],r=t.el.getBoundingClientRect();return t.el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})()")).toBe(true);
    await page.locator('#dr-card [data-dr=go]').click();
    expect(await js(page, "front===tiles.find(t=>t.kind==='agent')")).toBe(true);
    // answered from the tray: the card says so, and the game waits for Resume
    await js(page, "ckWaiting()[0].ckTray.querySelector('[data-ck=answer]').click()");
    await expect(page.locator('#dr-card')).toContainText('Answered');
    expect(await js(page, 'DR.paused')).toBe(true);
    await page.locator('#dr-card [data-dr=resume]').click();
    // the demo Claude may ask again at once; either way the card follows ckWaiting
    await expect.poll(() => js(page, '!DR.paused||DR.why===\'need\'&&ckWaiting().length===1')).toBe(true);
    // the user's own Pause
    await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))closeTile(t)");
    await expect.poll(() => js(page, 'ckWaiting().length')).toBe(0);
    if (await js(page, 'DR.paused')) await page.locator('#dr-card [data-dr=resume]').click();
    await page.locator('#dr-hud [data-dr=pause]').click();
    await expect(page.locator('#dr-card')).toHaveText(/Paused\s*Resume/);
    await page.locator('#dr-card [data-dr=resume]').click();
    expect(await js(page, 'DR.paused')).toBe(false);
    // a waiting Claude wins over the round's end; Resume brings the round-over view back
    await js(page, 'DR.left=0.01');
    await expect.poll(() => js(page, 'DR.over')).toBe(true);
    // a new demo Claude in styles has a question of its own (the first one's edit is already applied)
    await js(page, "openAgent(DEMO_ROOT+'/styles')");
    await expect.poll(() => js(page, 'ckWaiting().length'), { timeout: 30_000 }).toBe(1);
    await expect.poll(() => js(page, 'DR.why')).toBe('need');
    await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))closeTile(t)");
    await expect(page.locator('#dr-card')).toContainText('Answered');
    await page.locator('#dr-card [data-dr=resume]').click();
    await expect(page.locator('#dr-hud')).toContainText('Round over');
    expect(preview.consoleErrors).toEqual([]);
  });
});
