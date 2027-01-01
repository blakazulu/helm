import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { mute } from '../fixtures/mute';
import { REPO } from '../fixtures/paths';
import * as S from '../fixtures/tui-samples';

/**
 * Drift: a 3D boat race over the board (part 770; the game itself is lib/drift/drift.js, built from drift/).
 *
 * Off costs nothing: the file is asked for at the first start only, and after a race nothing of it is left. While it is
 * up it has all the keys (part 065), the board stands faded and inert underneath, and no terminal changes size. The
 * board, the keys and the sidebar come back as they were.
 *
 * DR.test draws tiny pictures (the demo has no graphics card) and gives DR.race.test: run(s) races on for s seconds
 * without drawing. A start ends on the start screen, where racing() presses Race for the user. A first race takes about
 * 4 s without a graphics card, so everything that waits for one has 30 s.
 *
 * What waits for the user pauses it (drWaits, drNeed): the Claude windows here are the demo's scripted Claude, or the fake one
 * in the app, and a Codex window is a plain terminal that aiState says is waiting.
 *
 * The app and its page are one for the whole file. tidy() runs after each test there, also after one that failed: no race,
 * nothing kept (canvas-terminal-drift), one plain terminal at most, the board not scrolled, no errors left for the next one.
 * So no test needs another one before it.
 *
 * Race keys come under the fingers when a card opens or the board comes back, and rest for 800 ms. Those tests stand the
 * page's clock still (freeze, later), so they do not depend on how fast the machine is.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
/** at: where a project of PROJECTS is */
type Body = (page: Page, errors: string[], w: World, at: (project: string) => string) => Promise<void>;
const PROJECTS = { app: ['alpha', 'beta', 'notes'], demo: ['pixel-notes', 'nebula-app', 'orbit-api'] };
const bodies: [string, Body][] = [];

const KEY = 'canvas-terminal-drift';
const RACING = { timeout: 30_000 };
const state = (page: Page) => js<string | null>(page, 'DR.race?.info().state??null');
/** Drift's own start screen. */
const starting = (page: Page) => expect.poll(() => state(page), RACING).toBe('start');
/** A race is up. Race is pressed when the start screen is there. */
const racing = (page: Page) => expect.poll(() => js<string | null>(page, "(()=>{if(DR.race?.info().state==='start')DR.race.test.race();return DR.race?.info().state??null;})()"), RACING).toBe('race');
/** Race is pressed, and nobody waits for the race. */
const press = async (page: Page, map = '') => { await starting(page); await js(page, `DR.race.test.race('${map}')`); };
/** What is left of a race on the page, and what it made inert. */
const left = (page: Page) =>
  js<unknown[]>(page, "[DR.st,!!DR.race,document.querySelectorAll('#drift').length,document.querySelectorAll('body>[inert],#app>[inert]').length,document.documentElement.classList.contains('dr-up')||app.classList.contains('dr-gone')]");
const NOTHING = ['', false, 0, 0, false];
/** How often the game's file was asked for since the page started. */
const asked = (page: Page) => js<number>(page, "performance.getEntriesByType('resource').filter(e=>e.name.endsWith('/drift.js')).length");
/** A changeable shortcut as it is now, as Playwright names it. */
const combo = async (page: Page, id: string) => (await js<string>(page, `hkGet('${id}')`)).replace('Ctrl', 'Control');
/** The board is back in its place, at rest. */
const back = (page: Page) => expect.poll(() => js<boolean>(page, "!DR.away&&getComputedStyle(surface).opacity==='1'")).toBe(true);

/** The page has drawn twice: what a repaint does has happened. */
const painted = (page: Page) => js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
/** The page's clock stands still from now on, and goes on only by later(ms). clockOn gives the real one back. */
const freeze = (page: Page) => js(page, 'window.__clock=performance.now();performance.now=()=>__clock;true');
const later = (page: Page, ms: number) => js(page, `__clock+=${ms};true`);
const clockOn = (page: Page) => js(page, 'delete performance.now;true');

/** No race, a live terminal with the keys (__t; what it is sent goes into __sent, without the
 *  terminal's own replies: a cursor position or a focus report), and no Claude or Codex window (the
 *  demo's scripted Claude would ask something). The app is shared by the tests of this file. */
async function ready(page: Page) {
  test.setTimeout(120_000);
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await mute(page);
  await js(page, "drStop();DR.test=true;for(const t of tiles.filter(t=>t.kind==='agent'||t.ai))closeTile(t);if(!tiles.some(t=>t.kind==='term'&&!t.ai&&t.state!=='dead'))newTerm();true");
  await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term'&&!t.ai&&t.state!=='dead'&&!!t.term)"), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='agent'||t.el.classList.contains('closing')).length")).toBe(0);
  await js(page, "window.__t=tiles.find(t=>t.kind==='term'&&!t.ai&&t.state!=='dead');bringToFront(__t);window.__spy?.dispose();window.__sent='';window.__spy=__t.term.onData(d=>{if(!/^\\x1b\\[(\\d+;\\d+R|I|O)$/.test(d))__sent+=d;});__t.term.focus();true");
  await back(page);
}
const inTerm = (page: Page) => js<boolean>(page, 'document.activeElement===__t.term.textarea');

/** After each test in the app: as the test found it, whatever it did and wherever it stopped. */
async function tidy(page: Page, errors: string[]) {
  await js(page, `delete performance.now;document.querySelectorAll('.dlg [data-ans=cancel]').forEach(b=>b.click());
    closeMenu(true);closePrefs(true);capClose();if(ONB)onbEnd('skipped');nwzEnd('later');
    NOVA.live=false;drStop();DR.calm=0;if(BR.open)brToggle();if(window.__warn){log.warn=__warn;delete window.__warn;}for(const k of ['${KEY}','canvas-terminal-agent-cmd'])localStorage.removeItem(k);
    {const one=tiles.find(t=>t.kind==='term'&&!t.ai&&t.state!=='dead');for(const t of [...tiles])if(t!==one)closeTile(t);}board.scrollTo(0,0);true`);
  await expect.poll(() => js<number>(page, "tiles.length>1?9:document.querySelectorAll('section.tile.closing,.dlg').length")).toBe(0);
  await back(page);
  errors.length = 0;
}

bodies.push(['before the first start drift.js was never asked for; it is asked for once in two starts', async (page, errors) => {
  // a page that has started no race yet, whatever ran before
  await page.reload({ waitUntil: 'load' });
  await ready(page);
  expect(await asked(page)).toBe(0);
  expect(await js(page, "typeof window.NovaDrift+document.querySelectorAll('script[src*=drift]').length")).toBe('undefined0');
  const maps: string[] = [];
  for (let i = 0; i < 2; i++) {
    await js(page, 'void drStart()');
    await racing(page);
    maps.push(await js<string>(page, 'DR.race.info().map'));
    await js(page, 'drStop()');
  }
  expect(await asked(page)).toBe(1);
  // the map of the last race is the one that is chosen
  expect(maps).toEqual(['fjord', 'fjord']);
  expect(errors).toEqual([]);
}]);

bodies.push(['the button, the pill on an empty dock and Ctrl+Shift+G start it and leave it', async (page, errors) => {
  await ready(page);
  const btn = page.locator('#drift-btn');
  await btn.click();
  await racing(page);
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(btn).toHaveClass(/\bon\b/);
  // it covers the button too: the pause menu leaves it, and the shortcut
  await page.keyboard.press('Escape');
  await expect.poll(() => state(page)).toBe('pause');
  await page.locator('#drift').getByRole('button', { name: 'Leave, back to the board' }).click();
  expect(await left(page)).toEqual(NOTHING);
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await back(page);
  // from a terminal
  await js(page, '__t.term.focus()');
  await page.keyboard.press('Control+Shift+KeyG');
  await racing(page);
  await page.keyboard.press('Control+Shift+KeyG');
  expect(await left(page)).toEqual(NOTHING);
  expect(await inTerm(page)).toBe(true);
  // the pill on the empty dock
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  await back(page);
  await expect(page.locator('#strip')).toHaveClass(/\bempty\b/);
  await btn.click();
  await racing(page);
  await page.keyboard.press('Control+Shift+KeyG');
  expect(await left(page)).toEqual(NOTHING);
  await expect(page.locator('#strip')).toHaveClass(/\bempty\b/);
  expect(errors).toEqual([]);
}]);

bodies.push(['after leaving: no #drift, no canvas of it, no key reaches it, nothing is inert', async (page, errors) => {
  await ready(page);
  await js(page, 'void drStart()');
  await racing(page);
  expect((await left(page))[3]).toBeGreaterThan(3);
  expect(await js(page, 'surface.inert&&!app.inert')).toBe(true);
  // the game's handle, its keys counted, and its canvas
  await js(page, "window.__race=DR.race;window.__n=0;{const k=__race.key;__race.key=e=>{__n++;return k(e);};}window.__cv=[...DR.host.shadowRoot.querySelectorAll('canvas')];true");
  await page.keyboard.press('KeyC');
  const n = await js<number>(page, '__n');
  expect(n).toBeGreaterThan(0);
  expect(await js<number>(page, '__cv.length')).toBeGreaterThan(0);
  await js(page, 'drStop()');
  expect(await left(page)).toEqual(NOTHING);
  expect(await js(page, '__cv.some(c=>c.isConnected)')).toBe(false);
  await page.keyboard.press('KeyC');
  const drawn = await js<number>(page, '__race.info().drawn');
  // nothing goes on: no picture is drawn any more
  await page.waitForTimeout(300);
  expect(await js(page, '[__n,__race.info().state,__race.info().drawn]')).toEqual([n, 'off', drawn]);
  await back(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['keys go to the race; after it, typing reaches the same terminal', async (page, errors) => {
  await ready(page);
  await js(page, 'void drStart()');
  // also while it loads
  await page.keyboard.press('KeyD');
  await racing(page);
  for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'Enter']) await page.keyboard.press(k);
  await typeText(page, 'echo lost');
  expect(await js(page, '__sent')).toBe('');
  expect(await state(page)).toBe('race');
  await page.keyboard.press('Control+Shift+KeyG');
  expect(await inTerm(page)).toBe(true);
  await typeText(page, 'echo drift-ok');
  await page.keyboard.press('Enter');
  await expect.poll(() => js<string>(page, '__sent')).toBe('echo drift-ok\r');
  await expect
    .poll(() => js<string>(page, "(()=>{const b=__t.term.buffer.active;let s='';for(let i=0;i<b.length;i++)s+=b.getLine(i)?.translateToString(true)+'\\n';return s})()"), { timeout: 15_000 })
    .toContain('echo drift-ok');
  expect(errors).toEqual([]);
}]);

bodies.push(['a key still held when the race goes away stays out of the terminal until it is let go', async (page, errors) => {
  await ready(page);
  await js(page, 'void drStart()');
  await racing(page);
  // Playwright's second down without an up is a repeat, with its keypress
  await page.keyboard.down('KeyW');
  await js(page, "drHold('go')");
  expect(await inTerm(page)).toBe(true);
  for (let i = 0; i < 5; i++) await page.keyboard.down('KeyW');
  await page.keyboard.up('KeyW');
  expect(await js(page, '__sent')).toBe('');
  // the Enter that presses Leave
  await js(page, 'drBack()');
  await page.locator('#drift').getByRole('button', { name: 'Leave, back to the board' }).focus();
  await page.keyboard.down('Enter');
  expect(await left(page)).toEqual(NOTHING);
  expect(await inTerm(page)).toBe(true);
  for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await js(page, '__sent')).toBe('');
  // pressed anew it is the terminal's
  await page.keyboard.press('Enter');
  await expect.poll(() => js<string>(page, '__sent')).toBe('\r');
  expect(errors).toEqual([]);
}]);

bodies.push(['a sheet over the race, Ctrl and the wheel, and the globe of the browser', async (page, errors) => {
  await ready(page);
  const size = () => js<unknown[]>(page, '[SET.size,SET.tsize]');
  const s = await size();
  await js(page, 'void drStart()');
  await racing(page);
  // the wheel does not change the text of the covered board
  await js(page, "DR.host.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-200,bubbles:true,cancelable:true}));true");
  expect(await size()).toEqual(s);
  // the Captain's log lies over the race and takes Esc; no race starts or comes back under it
  await js(page, 'DR.race.pause();capOpen()');
  await page.keyboard.press('Escape');
  expect(await js(page, '[CAPX.on,DR.race.info().state]')).toEqual([false, 'pause']);
  await js(page, "drHold('go');capOpen();drBack()");
  expect(await js(page, 'DR.st')).toBe('hold');
  await js(page, 'capClose();drBack()');
  expect(await js(page, 'DR.st')).toBe('up');
  // the browser's panel opens on the board, not under the race; a press that takes the race away leaves an open one open
  await js(page, 'brToggle()');
  expect(await js(page, '[DR.st,BR.open]')).toEqual(['hold', true]);
  await js(page, 'drBack();brToggle()');
  expect(await js(page, '[DR.st,BR.open]')).toEqual(['hold', true]);
  await js(page, 'brToggle();drStop()');
  expect(await js(page, 'BR.open')).toBe(false);
  await back(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['two quick taps on Shift do not open the search', async (page, errors) => {
  await ready(page);
  // from no field, where two taps open it
  await js(page, 'document.activeElement.blur();void drStart()');
  await racing(page);
  await page.keyboard.press('Shift');
  await page.keyboard.press('Shift');
  expect(await js(page, '!!SP.open')).toBe(false);
  expect(await state(page)).toBe('race');
  await js(page, 'drStop()');
  // a tap in the race and one right after it are no pair. All in one go: a pair is 400 ms at most
  await js(page, "window.__tap=()=>{for(const t of ['keydown','keyup'])document.body.dispatchEvent(new KeyboardEvent(t,{key:'Shift',code:'ShiftLeft',shiftKey:t==='keydown',bubbles:true,cancelable:true}));};true");
  await js(page, 'void drStart()');
  await racing(page);
  await js(page, 'document.activeElement.blur();DR.from=null;__tap();drStop();document.activeElement.blur();__tap();true');
  expect(await js(page, '!!SP.open')).toBe(false);
  // the same two taps with no race open it, so the check above can fail. Time has to pass first: a pair is 400 ms at most
  await page.waitForTimeout(450);
  await js(page, '__tap();__tap();true');
  expect(await js(page, '!!SP.open')).toBe(true);
  await js(page, 'spClose(true)');
  expect(errors).toEqual([]);
}]);

bodies.push(['the shortcuts for a new window, the sidebar, the cockpit and Settings do nothing in a race', async (page, errors) => {
  await ready(page);
  const board = () => js<unknown[]>(page, '[tiles.length,SIDE.collapsed,SIDE.hidden,!!CK.panel,!!PF.el,!!CC.el,SET.size,SET.tsize]');
  const before = await board();
  await js(page, 'void drStart()');
  await racing(page);
  const keys = ['Control+KeyB', 'Control+Period', 'Control+Comma', 'Control+Slash', 'Control+Shift+KeyM', 'Control+Shift+KeyF', 'Control+Equal'];
  for (const id of ['win.new', 'win.claude', 'win.close', 'app.side-hide', 'agent.inbox', 'claude.list', 'ship.open']) keys.push(await combo(page, id));
  for (const k of keys) {
    await page.keyboard.press(k);
    expect(await board(), k).toEqual(before);
    expect(await state(page), k).toBe('race');
  }
  expect(await js(page, '[!!SP.open,!!SH.el,!!menu]')).toEqual([false, false, false]);
  await js(page, 'drStop()');
  await back(page);
  expect(await board()).toEqual(before);
  expect(errors).toEqual([]);
}]);

bodies.push(['a changed Drift shortcut starts and leaves it too', async (page, errors) => {
  await ready(page);
  await js(page, "HKB['app.drift']='Ctrl+Shift+F9';hkApply();true");
  try {
    await page.keyboard.press('Control+Shift+F9');
    await racing(page);
    // the old one is a key like any other now
    await page.keyboard.press('Control+Shift+KeyG');
    expect(await state(page)).toBe('race');
    await page.keyboard.press('Control+Shift+F9');
    expect(await left(page)).toEqual(NOTHING);
    expect(await inTerm(page)).toBe(true);
  } finally {
    await js(page, "delete HKB['app.drift'];hkApply();true");
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['every terminal has the same rows, columns and place before, during and after', async (page, errors) => {
  await ready(page);
  await js(page, 'newTerm();true');
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.term).length")).toBeGreaterThan(1);
  // a board that is scrolled keeps its place too
  await js(page, 'window.__x0=__t.x;__t.x=board.clientWidth-80;place(__t);boardScroll();true');
  await expect.poll(() => js<number>(page, 'board.scrollLeft=100,board.scrollLeft')).toBe(100);
  const size = () => js<string>(page, 'JSON.stringify([board.clientWidth,board.clientHeight,board.scrollLeft,board.scrollTop,...tiles.map(t=>[t.wid,t.term?.cols,t.term?.rows,t.x,t.y,t.w,t.h,t.el.offsetWidth,t.el.offsetHeight])])');
  const place = () => js<string>(page, "JSON.stringify([...document.querySelectorAll('section.tile,#side,.hubdock')].map(e=>{const r=e.getBoundingClientRect();return[r.x,r.y,r.width,r.height].map(Math.round)}))");
  // the dock says "2 working" until the shells are up, and is another width once all are idle: first their prompts
  await expect.poll(() => js<boolean>(page, "tiles.filter(t=>t.term).every(t=>{const b=t.term.buffer.active;let s='';for(let i=0;i<b.length;i++)s+=b.getLine(i)?.translateToString(true)||'';return /[>❯$]/.test(s)&&t.state==='idle'})"), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => js<number>(page, "document.querySelectorAll('#strip .state.busy').length"), { timeout: 30_000 }).toBe(0);
  // the new window has come to rest: the same twice in a row
  let s = '', p = '';
  await expect.poll(async () => {
    const was = s + p;
    s = await size();
    p = await place();
    return s + p === was;
  }, { intervals: [150] }).toBe(true);
  await js(page, 'void drStart()');
  await racing(page);
  expect(await size()).toBe(s);
  // out of view: xterm draws nothing by itself
  expect(await js<number>(page, 'surface.getBoundingClientRect().right')).toBeLessThan(0);
  await js(page, "drHold('go')");
  await back(page);
  expect(await size()).toBe(s);
  expect(await place()).toBe(p);
  await js(page, 'drBack();drStop()');
  await back(page);
  expect(await size()).toBe(s);
  expect(await place()).toBe(p);
  await js(page, '__t.x=__x0;place(__t);boardScroll();true');
  expect(errors).toEqual([]);
}]);

bodies.push(['losing the focus pauses it; a key held then does not drive after Resume', async (page, errors) => {
  await ready(page);
  const speed = () => js<number>(page, "+DR.host.shadowRoot.querySelector('#spd b').textContent");
  const resume = async () => {
    await page.locator('#drift').getByRole('button', { name: 'Resume' }).click();
    await racing(page);
  };
  await js(page, 'void drStart()');
  await racing(page);
  // the keys go somewhere else in the page: a control that lies over the race, as the top bar's do
  await js(page, "{const b=document.createElement('button');b.id='__other';document.body.append(b);b.focus();}true");
  await expect.poll(() => state(page)).toBe('pause');
  await js(page, "document.getElementById('__other').remove();true");
  await resume();
  // another program, with a key held down
  await page.keyboard.down('KeyW');
  // the opening card and the countdown first; then a hazard may hold the boat for a moment
  await js(page, 'DR.race.test.run(10)');
  await expect.poll(async () => (await js(page, 'DR.race.test.run(1)'), speed())).toBeGreaterThan(20);
  await js(page, "dispatchEvent(new Event('blur'));true");
  expect(await state(page)).toBe('pause');
  await resume();
  await js(page, 'DR.race.test.run(20)');
  expect(await speed()).toBeLessThan(10);
  await page.keyboard.up('KeyW');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['pressing the shortcut again while it loads: the board, and no race after all', async (page, errors) => {
  await ready(page);
  await page.keyboard.press('Control+Shift+KeyG');
  expect(await js(page, 'DR.st')).toBe('up');
  await page.keyboard.press('Control+Shift+KeyG');
  expect(await left(page)).toEqual(NOTHING);
  expect(await inTerm(page)).toBe(true);
  // the file is there now, and its start would come right after it: none does
  await expect.poll(() => js<boolean>(page, '!!window.NovaDrift'), RACING).toBe(true);
  await page.waitForTimeout(500);
  expect(await left(page)).toEqual(NOTHING);
  // and once the game itself is loading: a build that went on would take its next step within a picture or two
  await js(page, 'void drStart()');
  await expect.poll(() => js<boolean>(page, '!!DR.race'), { ...RACING, intervals: [20] }).toBe(true);
  await js(page, 'window.__race=DR.race;DR.race.test.race();true');
  expect(await state(page)).toBe('load');
  await page.keyboard.press('Control+Shift+KeyG');
  await page.waitForTimeout(500);
  expect(await js(page, '__race.info().state')).toBe('off');
  expect(await left(page)).toEqual(NOTHING);
  await back(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['the window that had the keyboard is gone: leaving gives it to the front window, with no error', async (page, errors) => {
  await ready(page);
  await js(page, 'window.__gone=newTerm();true');
  await expect.poll(() => js<boolean>(page, '!!__gone.term')).toBe(true);
  await js(page, '__gone.term.focus();void drStart()');
  await racing(page);
  await js(page, 'closeTile(__gone);bringToFront(__t);true');
  await expect.poll(() => js<boolean>(page, 'tiles.includes(__gone)')).toBe(false);
  await js(page, 'drStop()');
  expect(await inTerm(page)).toBe(true);
  // with no window at all: nowhere
  await js(page, 'void drStart()');
  await racing(page);
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  await js(page, 'drStop()');
  expect(await left(page)).toEqual(NOTHING);
  expect(await js(page, 'document.activeElement===document.body')).toBe(true);
  expect(errors).toEqual([]);
}]);

/* ---- what waits for the user ---- */
/** A race past its opening card and the first countdown, so that Resume counts. */
async function underway(page: Page) {
  await js(page, 'void drStart()');
  await racing(page);
  await js(page, 'DR.race.test.run(12)');
}
const button = (page: Page, name: string) => page.locator('#drift').getByRole('button', { name, exact: true });
/** The card says who waits, and why. */
async function card(page: Page, title: string, text: string) {
  await expect.poll(() => state(page), RACING).toBe('ask');
  await expect(page.locator('#drift #ask h2')).toHaveText(title);
  await expect(page.locator('#drift #ask p')).toHaveText(text);
}
const clock = (page: Page) => js<number>(page, 'DR.race.info().clock');
/** window[name]: a terminal that Codex runs in, as far as Nova knows, quiet at its prompt. */
async function codex(page: Page, name: string, dir: string) {
  await js(page, `window.${name}=createTerm({cwd:${JSON.stringify(dir)},x:60,y:60,w:480,h:260,ai:'codex'});true`);
  await expect.poll(() => js<boolean>(page, `${name}.state==='idle'&&!!${name}.term?.buffer.active.getLine(0)?.translateToString(true)`), { timeout: 30_000 }).toBe(true);
}
/** aiAsk: its title says that it asks, so nothing that the shell draws ends the wait. */
const asks = (page: Page, name: string) => js(page, `${name}.aiAsk=true;aiState(${name},'waiting');true`);
const answered = (page: Page, name: string) => js(page, `${name}.aiAsk=false;aiState(${name},'working');true`);
/** window[name]: a Claude window at its prompt. */
async function claude(page: Page, w: World, name: string, dir: string) {
  if (w === 'app') await js(page, `store.set('canvas-terminal-agent-cmd',${JSON.stringify(`node '${path.join(REPO, 'e2e', 'fixtures', 'fake-claude.mjs')}'`)});true`);
  await js(page, `window.${name}=openAgent(${JSON.stringify(dir)},{cmd:CK.agentCmd(),x:40,y:40,w:640,h:420});ckOf(${name});true`);
  await expect
    .poll(() => js<boolean>(page, `(b=>{for(let i=0;b&&i<b.length;i++)if(b.getLine(i)?.translateToString(true).includes('? for shortcuts'))return true;return false;})(${name}.term?.buffer.active)`), { timeout: 30_000 })
    .toBe(true);
}
/** A prompt: it works for 2.5 s and then asks for a permission. The answer "1" makes it work again, and then ask about something else. */
const prompt = (page: Page, name: string) => js(page, `${name}.term.input('go\\r');true`);

bodies.push(['a waiting Claude pauses it and the card names its project; the clock stands still', async (page, errors, w, at) => {
  await ready(page);
  const [name] = PROJECTS[w];
  await claude(page, w, '__a', at(name));
  await underway(page);
  await prompt(page, '__a');
  await card(page, 'Claude is asking', `Claude in ${name} needs an answer from you. The race waits.`);
  await expect(button(page, 'Go to it')).toBeVisible();
  await expect(button(page, 'Resume the race')).toBeVisible();
  const then = await clock(page);
  // it stands still
  await page.waitForTimeout(300);
  expect(await clock(page)).toBe(then);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['Go to it: on hold, the window in front with the keyboard; the button brings back the same race at the same second', async (page, errors, w, at) => {
  await ready(page);
  await codex(page, '__x', at(PROJECTS[w][0]));
  await js(page, 'bringToFront(__t);__t.term.focus();true');
  await underway(page);
  await asks(page, '__x');
  await expect.poll(() => state(page)).toBe('ask');
  const then = await clock(page), map = await js(page, 'DR.race.info().map');
  await button(page, 'Go to it').click();
  expect(await js(page, '[DR.st,front===__x,document.activeElement===__x.term.textarea,DR.el.hidden,surface.inert]')).toEqual(['hold', true, true, true, false]);
  const btn = page.locator('#drift-btn');
  await expect(btn).toHaveClass(/\bon\b/);
  await expect(btn).toHaveAttribute('data-tip', /^Back to the race \(.+\)$/);
  await back(page);
  // answered there: the race comes back with its pause menu
  await answered(page, '__x');
  await btn.click();
  expect(await js(page, '[DR.st,DR.race.info().state,DR.race.info().clock,DR.race.info().map]')).toEqual(['up', 'pause', then, map]);
  // on hold again with nothing open: the pill says it
  await js(page, "drHold('go');for(const t of [...tiles])closeTile(t);true");
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  await expect(btn.locator('.dl')).toHaveText('Back to the race');
  await expect(btn.locator('.dsub')).toHaveText('On hold');
  await js(page, 'drStop()');
  await expect(btn.locator('.dl')).toHaveText('Play Drift');
  await expect(btn.locator('.dsub')).toHaveText('Click to play');
  expect(errors).toEqual([]);
}]);

bodies.push(['Resume the race without answering: that question stays quiet; the next one from the same window pauses it', async (page, errors, w, at) => {
  await ready(page);
  await claude(page, w, '__a', at(PROJECTS[w][0]));
  await underway(page);
  await prompt(page, '__a');
  await expect.poll(() => state(page), RACING).toBe('ask');
  await button(page, 'Resume the race').click();
  await racing(page);
  await js(page, 'ckPaint();true');
  await painted(page);
  expect(await js(page, '[DR.race.info().state,__a.ag.st]')).toEqual(['race', 'waiting']);
  // answered somewhere else, on the phone for example: it works on, and asks the next one
  await js(page, "ckAnswer(__a,{opt:'1'});true");
  await expect.poll(() => js(page, '__a.ag.st')).toBe('working');
  expect(await state(page)).toBe('race');
  await expect.poll(() => state(page), RACING).toBe('ask');
  // a race that comes back from hold asks again about what still waits
  await js(page, "drHold('go');drBack()");
  expect(await state(page)).toBe('ask');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['answered elsewhere: the card says Answered, and Resume counts 3, 2, 1', async (page, errors, w, at) => {
  await ready(page);
  await codex(page, '__x', at(PROJECTS[w][0]));
  await underway(page);
  await asks(page, '__x');
  await expect.poll(() => state(page)).toBe('ask');
  await answered(page, '__x');
  await expect(page.locator('#drift #ask h2')).toHaveText('Answered');
  await expect(button(page, 'Go to it')).toBeHidden();
  // it waits for the user
  expect(await state(page)).toBe('ask');
  await js(page, "window.__said=[];{const m=DR.host.shadowRoot.querySelector('#msg');new MutationObserver(()=>{if(__said.at(-1)!==m.textContent)__said.push(m.textContent);}).observe(m,{childList:true,characterData:true,subtree:true});}true");
  await button(page, 'Resume').click();
  expect(await state(page)).toBe('count');
  await racing(page);
  expect((await js<string[]>(page, '__said')).filter((s) => /^\d$/.test(s))).toEqual(['3', '2', '1']);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['three wait: the card names the oldest and says 2 more wait after this', async (page, errors, w, at) => {
  await ready(page);
  const [a, b, c] = PROJECTS[w];
  await codex(page, '__x', at(a));
  await codex(page, '__y', at(b));
  await codex(page, '__z', at(c));
  await underway(page);
  // not in the order of the windows
  for (const n of ['__y', '__z', '__x']) {
    await asks(page, n);
    // each at a time of its own
    await expect.poll(() => js<boolean>(page, `Date.now()>${n}.aiSince`), { intervals: [5] }).toBe(true);
  }
  const says = (name: string, more = '') => card(page, 'Codex is asking', `Codex in ${name} needs an answer from you. The race waits.${more}`);
  await says(b, ' 2 more wait after this.');
  await answered(page, '__y');
  await says(c, ' 1 more waits after this.');
  await answered(page, '__z');
  await says(a);
  await button(page, 'Go to it').click();
  expect(await js(page, 'front===__x')).toBe(true);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a waiting Codex window pauses it', async (page, errors, w, at) => {
  await ready(page);
  const [name] = PROJECTS[w];
  await codex(page, '__x', at(name));
  await underway(page);
  await asks(page, '__x');
  await card(page, 'Codex is asking', `Codex in ${name} needs an answer from you. The race waits.`);
  // its window is gone: nobody waits any more
  await js(page, 'closeTile(__x);true');
  await expect(page.locator('#drift #ask h2')).toHaveText('Answered');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['it starts waiting before the game is there, while a race loads, and over the results; closing the card brings the results back', async (page, errors, w, at) => {
  await ready(page);
  await codex(page, '__x', at(PROJECTS[w][0]));
  // before there is a game that could show it
  expect(await js(page, "void drStart();__x.aiAsk=true;aiState(__x,'waiting');DR.race?.info().state??null")).toBe(null);
  await expect.poll(() => state(page), RACING).toBe('ask');
  await button(page, 'Not now').click();
  await answered(page, '__x');
  await press(page);
  await asks(page, '__x');
  expect(await state(page)).toBe('load');
  await expect.poll(() => state(page), RACING).toBe('ask');
  await button(page, 'Resume the race').click();
  await racing(page);
  await answered(page, '__x');
  await js(page, 'DR.race.test.finish()');
  await expect.poll(() => state(page), RACING).toBe('done');
  await asks(page, '__x');
  await expect.poll(() => state(page)).toBe('ask');
  await expect(page.locator('#drift #res')).toBeHidden();
  await button(page, 'Resume the race').click();
  await expect.poll(() => state(page)).toBe('done');
  await expect(page.locator('#drift #res')).toBeVisible();
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

/* ---- race keys and the cards ---- */
/** The button that has the keys in the race, or null. */
const onButton = (page: Page) => js<string | null>(page, "DR.host.shadowRoot.activeElement?.closest('button')?.textContent??null");
const PRESSES = ['Enter', 'Space', 'Escape'];

bodies.push(['keys tapped as the asking card opens do nothing; after a moment Enter goes there, and the next keys stay out of its terminal', async (page, errors, w, at) => {
  await ready(page);
  await codex(page, '__x', at(PROJECTS[w][0]));
  await js(page, "window.__xsent='';__x.term.onData(d=>{if(!/^\\x1b\\[(\\d+;\\d+R|I|O)$/.test(d))__xsent+=d;});bringToFront(__t);__t.term.focus();true");
  await underway(page);
  try {
    await freeze(page);
    await asks(page, '__x');
    for (const ms of [0, 790]) {
      await later(page, ms);
      for (const k of PRESSES) await page.keyboard.press(k);
      // the question is not marked as seen either
      expect(await js(page, '[DR.st,DR.race.info().state,DR.seen.size]'), `${ms} ms`).toEqual(['up', 'ask', 0]);
      expect(await onButton(page)).toBe('Go to it');
    }
    await later(page, 20);
    await page.keyboard.press('Enter');
    expect(await js(page, '[DR.st,front===__x,document.activeElement===__x.term.textarea]')).toEqual(['hold', true, true]);
    for (const k of ['Enter', 'ArrowDown', 'Space', 'KeyW', 'Digit1']) await page.keyboard.press(k);
    expect(await js(page, '[__xsent,__sent]')).toEqual(['', '']);
    await later(page, 810);
    await page.keyboard.press('KeyK');
    expect(await js(page, '[__xsent,__sent]')).toEqual(['k', '']);
  } finally {
    await clockOn(page);
  }
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a key that was down when a card opened presses nothing until it is let go; a click counts at once', async (page, errors, w, at) => {
  await ready(page);
  await codex(page, '__x', at(PROJECTS[w][0]));
  await underway(page);
  try {
    await freeze(page);
    for (const k of ['Enter', 'Space']) {
      await page.keyboard.down(k);
      await asks(page, '__x');
      await later(page, 900);
      // Playwright's second down without an up is a repeat
      for (let i = 0; i < 3; i++) await page.keyboard.down(k);
      await page.keyboard.up(k);
      expect(await js(page, '[DR.st,DR.race.info().state]'), k).toEqual(['up', 'ask']);
      // and it is answered elsewhere, and asked again, so the card rests anew: the mouse need not wait
      await answered(page, '__x');
      await asks(page, '__x');
      await button(page, 'Resume the race').click();
      await racing(page);
      await answered(page, '__x');
    }
  } finally {
    await clockOn(page);
  }
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['every card that opens by itself rests: results, Answered, another question, lost focus, a failure, and the way back by Nova AI', async (page, errors, w, at) => {
  await ready(page);
  const [a, b] = PROJECTS[w];
  await codex(page, '__x', at(a));
  await codex(page, '__y', at(b));
  await underway(page);
  /** None of the three keys does anything to the card that is up, not even 790 ms on. */
  const rests = async (s: string) => {
    for (const ms of [0, 790]) {
      await later(page, ms);
      for (const k of PRESSES) await page.keyboard.press(k);
      expect(await js(page, '[DR.st,DR.race.info().state,DR.seen.size]'), `${s}, ${ms} ms`).toEqual(['up', s, 0]);
    }
    await later(page, 20);
  };
  try {
    await freeze(page);
    await asks(page, '__x');
    await later(page, 900);
    // the card is up long enough, and then says something else
    await asks(page, '__y');
    await rests('ask');
    await answered(page, '__y');
    await answered(page, '__x');
    await expect(page.locator('#drift #ask h2')).toHaveText('Answered');
    await rests('ask');
    await page.keyboard.press('Enter');
    await racing(page);
    await js(page, "dispatchEvent(new Event('blur'));true");
    await rests('pause');
    // the user's own Esc: it answers at once
    await page.keyboard.press('Escape');
    await racing(page);
    await page.keyboard.press('Escape');
    expect(await state(page)).toBe('pause');
    await page.keyboard.press('Enter');
    await racing(page);
    // Nova AI brings it back while the user types
    await js(page, "drHold('go');novaRunTool('nova_action',{id:'app.drift'},{cancelled:false}).then(()=>1)");
    await rests('pause');
    await page.keyboard.press('Enter');
    await racing(page);
    await js(page, 'DR.race.test.finish()');
    expect(await onButton(page)).toBe('Race again, new weapons');
    await rests('done');
    await js(page, "DR.host.shadowRoot.querySelector('#gl').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();true");
    await expect.poll(() => state(page)).toBe('fail');
    await rests('fail');
    await page.keyboard.press('Enter');
    await racing(page);
  } finally {
    await clockOn(page);
  }
  await js(page, 'drStop()');
  only(errors, /WebGL/);
}]);

bodies.push(['Tab does nothing in a race, and goes round the buttons of a card without leaving it', async (page, errors, w, at) => {
  await ready(page);
  await js(page, 'void drStart()');
  // before there is a game
  await page.keyboard.press('Tab');
  await racing(page);
  for (const k of ['Tab', 'Tab', 'Shift+Tab']) await page.keyboard.press(k);
  expect(await js(page, '[DR.race.info().state,document.activeElement===DR.host]')).toEqual(['race', true]);
  await page.keyboard.press('Escape');
  const all = await js<string[]>(page, "[...DR.host.shadowRoot.querySelectorAll('#pause button')].map(b=>b.textContent)");
  const seen: (string | null)[] = [];
  for (let i = 0; i <= all.length; i++) {
    seen.push(await onButton(page));
    await page.keyboard.press('Tab');
  }
  expect(seen).toEqual([...all, all[0]]);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  expect(await onButton(page)).toBe(all.at(-1));
  expect(await state(page)).toBe('pause');
  // with the keyboard nowhere it comes back to the card
  await js(page, 'document.activeElement.blur();true');
  await page.keyboard.press('Tab');
  expect(await onButton(page)).toBe(all[0]);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a menu of the top bar shows over the race and has the keys that work it', async (page, errors) => {
  await ready(page);
  await js(page, 'if(SET.nova===false){SET.nova=true;applySettings();}true');
  await underway(page);
  const n = await js<number>(page, 'tiles.length');
  // as a right-click on NOVA AI opens it
  const open = async () => {
    await js(page, "novaMenu(300,40,'btn');true");
    await expect.poll(() => js<boolean>(page, "!!document.activeElement.closest('.menu')")).toBe(true);
  };
  await open();
  expect(await js(page, "(()=>{const m=menu,r=m.getBoundingClientRect();return m.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()")).toBe(true);
  const first = await js<string>(page, 'document.activeElement.textContent');
  await page.keyboard.press('ArrowDown');
  expect(await js(page, "document.activeElement.closest('.menu')&&document.activeElement.textContent")).not.toBe(first);
  // no other key gets through to the board
  await page.keyboard.press(await combo(page, 'win.new'));
  expect(await js(page, '[!!menu,tiles.length]')).toEqual([true, n]);
  // Esc closes the menu and not the card of the race
  await page.keyboard.press('Escape');
  expect(await js(page, '[!!menu,DR.st,DR.race.info().state]')).toEqual([false, 'up', 'pause']);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['no race starts or comes back under the tour or the setup wizard', async (page, errors) => {
  await ready(page);
  const key = await combo(page, 'app.drift');
  await js(page, 'onbStart(true);true');
  await page.keyboard.press(key);
  expect(await js(page, '[!!ONB,DR.st]')).toEqual([true, '']);
  await js(page, "onbEnd('skipped');true");
  await js(page, "nwzOpen({via:'test'});true");
  await page.keyboard.press(key);
  expect(await js(page, '[!!NWZ.el,DR.st]')).toEqual([true, '']);
  // the button and the key say why, where they can be reached
  await js(page, 'drToggle();true');
  expect(await js(page, 'DR.st')).toBe('');
  await expect(page.locator('.toast.on')).toHaveText('Drift cannot start until the setup is closed.');
  await js(page, "nwzEnd('later');true");
  await underway(page);
  await js(page, "drHold('go');onbStart(true);drBack()");
  expect(await held(page)).toBe('hold');
  await js(page, "onbEnd('skipped');drBack()");
  expect(await held(page)).toBe('up');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['the tour, and what the menu of NOVA AI shows on the board, put the race on hold first', async (page, errors) => {
  await ready(page);
  await js(page, 'if(SET.nova===false){SET.nova=true;applySettings();}true');
  await underway(page);
  await js(page, 'onbStart(true);true');
  expect(await js(page, '[!!ONB,DR.st]')).toEqual([true, 'hold']);
  await js(page, "onbEnd('skipped');drBack()");
  expect(await js(page, 'DR.st')).toBe('up');
  await js(page, "novaMenu(300,40,'btn');true");
  await page.locator('.menu .mi', { hasText: 'What Nova AI did' }).click();
  expect(await js(page, '[!!ND.el,DR.st]')).toEqual([true, 'hold']);
  await js(page, 'ndClose();drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a terminal that came to the front during a race has the keys after it', async (page, errors) => {
  await ready(page);
  await underway(page);
  await js(page, 'window.__n=newTerm();true');
  await expect.poll(() => js<boolean>(page, 'tiles.length>1&&front!==__t&&!!front.term')).toBe(true);
  expect(await js(page, 'DR.st')).toBe('up');
  await js(page, 'drStop()');
  await back(page);
  expect(await js(page, 'document.activeElement===front.term.textarea')).toBe(true);
  expect(errors).toEqual([]);
}]);

bodies.push(['Settings closed over a paused race: Enter works on its card at once', async (page, errors) => {
  await ready(page);
  await underway(page);
  await js(page, "DR.race.pause();document.activeElement.blur();openPrefs('appearance',true);true");
  // the card that opened by itself rests for a moment
  await page.waitForTimeout(900);
  await js(page, 'closePrefs(true);document.activeElement.blur();true');
  await page.keyboard.press('Enter');
  await expect.poll(() => state(page)).not.toBe('pause');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a question of Nova (askChoice) puts the race on hold and can be answered', async (page, errors) => {
  await ready(page);
  await underway(page);
  await js(page, "window.__r='';void askChoice('Keep it?','A question of a test.',[['cancel','No'],['yes','Yes',true]]).then(r=>{__r=r;});true");
  expect(await js(page, 'DR.st')).toBe('hold');
  const yes = page.getByRole('alertdialog', { name: 'Keep it?' }).getByRole('button', { name: 'Yes' });
  await expect(yes).toBeFocused();
  // no race under a question
  await js(page, 'drBack()');
  expect(await js(page, 'DR.st')).toBe('hold');
  await yes.click();
  await expect.poll(() => js(page, '__r')).toBe('yes');
  await js(page, 'drBack()');
  expect(await state(page)).toBe('pause');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

/** On without an answer. */
async function raceOn(page: Page) {
  await button(page, 'Resume the race').click();
  await racing(page);
}
/** Nothing new: after every repaint the race still goes on. */
async function quiet(page: Page) {
  await js(page, 'ckPaint();true');
  await painted(page);
  expect(await state(page)).toBe('race');
}

bodies.push(['a menu that takes the place of another one while Claude waits pauses it again; the same question in other words does not', async (page, errors, w, at) => {
  await ready(page);
  await claude(page, w, '__a', at(PROJECTS[w][0]));
  // the screens come from here, through Nova's own reader
  await js(page, 'window.__scan=ckScan;ckScan=()=>{};true');
  const show = (screen: string) => js(page, `ckApply(__a,AGP.screen(${JSON.stringify(S.lines(screen))}));ckPaint();true`);
  const hook = () => js(page, "CK.hooks.set(__a.aid,{event:'Notification',kind:'permission',ts:Date.now()+500});true");
  const second = S.permission.replace('git push origin main', 'rm -rf node_modules');
  try {
    await underway(page);
    await show(S.permission);
    await expect.poll(() => state(page)).toBe('ask');
    const since = await js(page, '__a.ag.since');
    await raceOn(page);
    await show(S.permission);
    await quiet(page);
    await show(second);
    await expect.poll(() => state(page)).toBe('ask');
    // the wait itself is the same one
    expect(await js(page, '__a.ag.since')).toBe(since);
    await raceOn(page);
    // the menu cannot be read for a moment, and comes back
    await hook();
    await show(S.working);
    expect(await js(page, '[__a.ag.st,__a.ag.ask.kind]')).toEqual(['waiting', 'hook']);
    await quiet(page);
    await show(second);
    await quiet(page);
    // it works on, and the hook tells of a question before its menu is read
    await js(page, 'CK.hooks.delete(__a.aid);true');
    await show(S.working);
    expect(await js(page, '__a.ag.st')).toBe('working');
    await hook();
    await show(S.working);
    await expect.poll(() => state(page)).toBe('ask');
    await raceOn(page);
    await show(S.permission);
    expect(await js(page, '__a.ag.ask.menu')).toBe(true);
    await quiet(page);
    // a question of its reply, first off the screen and then in the mod's words
    await js(page, 'CK.hooks.delete(__a.aid);true');
    await show(S.working);
    await show(S.question);
    await expect.poll(() => state(page)).toBe('ask');
    await raceOn(page);
    await js(page, "window.__wk=wkAsk;wkAsk=t=>t===__a?{kind:'work',q:'Which one?',opts:[],items:[{t:'Which one?',opts:[{k:'a'},{k:'b'}]}]}:__wk(t);true");
    await show(S.question);
    expect(await js(page, '__a.ag.ask.kind')).toBe('work');
    await quiet(page);
  } finally {
    await js(page, 'ckScan=__scan;if(window.__wk)wkAsk=__wk;CK.hooks.delete(__a.aid);drStop();true');
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a second permission that Codex asks for while it waits already pauses it again', async (page, errors, w, at) => {
  await ready(page);
  await codex(page, '__x', at(PROJECTS[w][0]));
  await underway(page);
  const hook = () => js(page, "__x.aiAsk=true;aiHook(__x,{event:'PermissionRequest',ts:Math.max(Date.now(),(__x.aiTs||0)+1),session:''});true");
  await hook();
  await expect.poll(() => state(page)).toBe('ask');
  await raceOn(page);
  await quiet(page);
  await hook();
  await expect.poll(() => state(page)).toBe('ask');
  await raceOn(page);
  await quiet(page);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a card of Nova in the window of an agent pauses it: a website and a helper; one window is one entry', async (page, errors, w, at) => {
  await ready(page);
  const [name] = PROJECTS[w], says = `Codex in ${name} needs an answer from you. The race waits.`;
  await codex(page, '__x', at(name));
  await underway(page);
  await js(page, "window.__ok=null;void Promise.resolve(brMay(__x,'https://drift.example')).then(r=>{__ok=r;});true");
  await card(page, 'Codex is asking', says);
  await raceOn(page);
  await quiet(page);
  // its program asks as well: another question, in the same window
  await asks(page, '__x');
  await expect.poll(() => state(page)).toBe('ask');
  expect(await js(page, 'drWaits().length')).toBe(1);
  await answered(page, '__x');
  await js(page, 'DR.seen.clear();drNeed();true');
  await card(page, 'Codex is asking', says);
  await button(page, 'Go to it').click();
  expect(await js(page, '[DR.st,front===__x]')).toEqual(['hold', true]);
  await back(page);
  await page.locator('.br-ask [data-bk=yes]').click();
  await expect.poll(() => js(page, '__ok')).toBe(true);
  expect(await js(page, 'drWaits().length')).toBe(0);
  await js(page, 'drBack();DR.race.resume();true');
  await racing(page);
  await js(page, "tmAsk(__x,'claude','Look at the login');true");
  await card(page, 'Codex is asking', says);
  await js(page, "tmDrop(TM.pairs.find(p=>p.from===__x));true");
  await expect(page.locator('#drift #ask h2')).toHaveText('Answered');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a mockup that an agent saved opens under the race: it goes on, and no key of it reaches a terminal', async (page, errors, w, at) => {
  await ready(page);
  const top = at(PROJECTS[w][0]), sep = w === 'app' ? path.sep : '/', dir = `${top}${sep}mockups`, file = `${dir}${sep}drift-race.html`, was = w === 'app' && fs.existsSync(dir);
  if (w === 'app') {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, '<!doctype html><input autofocus>');
  } else await js(page, `FS.write(${JSON.stringify(file)},'<!doctype html><input autofocus>')`);
  const drive = async () => { for (const k of ['KeyW', 'Space', 'KeyE', 'Enter']) await page.keyboard.press(k); };
  try {
    await underway(page);
    await drive();
    await js(page, `svMockOpen(${[top, dir, file].map((x) => JSON.stringify(x)).join()}).then(()=>1)`);
    await drive();
    expect(await js(page, '[DR.st,__sent,front===svPreviews()[0]]')).toEqual(['up', '', true]);
    expect(await state(page)).toBe('race');
    await expect(page.locator('#drift > .toast')).toHaveText(/ is open under the race$/);
    // from the bar too
    await js(page, `minimize(svPreviews()[0],true);svMockOpen(${[top, dir, file].map((x) => JSON.stringify(x)).join()}).then(()=>1)`);
    await drive();
    expect(await js(page, '[DR.st,__sent,svPreviews()[0].mz]')).toEqual(['up', '', false]);
    await js(page, 'drStop()');
    expect(await inTerm(page)).toBe(true);
    await expect(page.locator('section.tile.k-preview')).toBeVisible();
  } finally {
    await js(page, 'drStop();for(const t of svPreviews())closeTile(t);true');
    if (w === 'app') fs.rmSync(was ? file : dir, { recursive: true, force: true });
  }
  // the browser says that the mockup's field was not given the keyboard and its scripts do not run: as it should be
  expect(errors.filter((e) => !/^Blocked (autofocusing on|script execution in .*sandboxed)/.test(e))).toEqual([]);
  errors.length = 0;
}]);

bodies.push(['a question of Nova that opens by itself in a race: the keys that steer and fire do not answer it at first', async (page, errors) => {
  await ready(page);
  await underway(page);
  // time stands still for the question, however slow the machine is
  await js(page, "window.__now=performance.now.bind(performance);window.__at=__now();performance.now=()=>__at;window.__r='';void askChoice('Keep it?','A question of a test.',[['cancel','No'],['yes','Yes',true]]).then(r=>{__r=r;});performance.now=()=>__at+790;true");
  const yes = page.getByRole('alertdialog', { name: 'Keep it?' }).getByRole('button', { name: 'Yes' });
  try {
    await page.keyboard.press('Space');
    await expect(yes).toBeFocused();
    for (const k of ['Enter', 'Space', 'KeyE', 'KeyW', 'Escape']) await page.keyboard.press(k);
    expect(await js(page, '[DR.st,__r,__sent]')).toEqual(['hold', '', '']);
  } finally {
    await js(page, 'delete performance.now;true');
  }
  await expect.poll(() => js<boolean>(page, 'performance.now()>DR.calm')).toBe(true);
  await page.keyboard.press('Enter');
  await expect.poll(() => js(page, '__r')).toBe('yes');
  expect(await js(page, '__sent')).toBe('');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a Claude that finishes in a race is told, although its window is on the board', async (page, errors, w, at) => {
  await ready(page);
  await claude(page, w, '__a', at(PROJECTS[w][0]));
  await js(page, 'bringToFront(__a);true');
  await expect.poll(() => js(page, 'ckSeen(__a)')).toBe(true);
  await underway(page);
  expect(await js(page, 'ckSeen(__a)')).toBe(false);
  // the Stop hook of Claude Code
  await js(page, "SET.notify=true;CK.sent.length=0;__a.ag.st='done';__a.ag.src='hooks';ckDoneNote(__a,{event:'Stop'});true");
  expect(await js(page, 'CK.sent.map(s=>s.kind)')).toEqual(['done']);
  expect(await state(page)).toBe('race');
  await js(page, "drHold('go')");
  await back(page);
  expect(await js(page, 'ckSeen(__a)')).toBe(true);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a toast shows over the race', async (page, errors) => {
  await ready(page);
  await underway(page);
  await js(page, "toast('Saved by a test');true");
  const t = page.locator('#drift > .toast');
  await expect(t).toHaveText('Saved by a test');
  await expect(t).toHaveClass(/\bon\b/);
  await expect(t).toHaveCSS('opacity', '1');
  expect(await state(page)).toBe('race');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['resized while on hold and in a race: the canvas has the shape of its place', async (page, errors) => {
  await ready(page);
  await underway(page);
  // how far the shape of the picture is from that of its place, and whether it fills it
  const off = () => js<number>(page, "(()=>{const c=DR.host.shadowRoot.querySelector('#gl'),r=c.getBoundingClientRect(),h=DR.host.getBoundingClientRect();return h.width&&r.width===h.width&&r.height===h.height?Math.abs(c.width/c.height/(h.width/h.height)-1):9})()");
  // the place itself changes, as with the window: that works in both worlds
  const width = () => js<number>(page, 'DR.host.clientWidth');
  const full = await width();
  await js(page, "drHold('go');DR.el.style.right='400px';drBack()");
  expect(await width()).toBe(full - 400);
  await expect.poll(off).toBeLessThan(0.01);
  await js(page, 'DR.race.resume()');
  await racing(page);
  await js(page, "DR.el.style.right='0';DR.el.style.bottom='300px';true");
  expect(await width()).toBe(full);
  await expect.poll(off).toBeLessThan(0.01);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['an empty board says nothing is open and names the Drift key; any window or a race hides it', async (page, errors) => {
  await ready(page);
  await js(page, 'for(const t of [...tiles])closeTile(t,true);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  const note = page.locator('.board-empty');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Nothing is open');
  await expect(note).toContainText('starts Drift, a 3D boat race');
  await js(page, 'drToggle();true');
  await expect(note).toBeHidden();
  await js(page, "drHold('go')");
  await expect(note).toBeVisible();
  await expect(note).toContainText(/\S goes back to the race$/);
  await js(page, 'drBack()');
  await expect(note).toBeHidden();
  await js(page, 'drStop();true');
  await expect(note).toBeVisible();
  await js(page, 'newTerm();true');
  await expect(note).toBeHidden();
  expect(errors).toEqual([]);
}]);

/** Nova AI runs one of her tools, as a talk does. */
const nova = (page: Page, tool: string, args: object = {}, ctx = '{cancelled:false}') => js<any>(page, `novaRunTool(${JSON.stringify(tool)},${JSON.stringify(args)},${ctx})`);
const held = (page: Page) => js<string>(page, 'DR.st');

bodies.push(['an action of Nova AI that opens a window puts the race on hold', async (page, errors) => {
  await ready(page);
  await underway(page);
  // on hold before the tool runs, not after it
  await js(page, "window.__at=[];window.__or=NOVA_TOOLS.open_terminal.run;NOVA_TOOLS.open_terminal.run=(...a)=>{__at.push(DR.st);return __or(...a);};true");
  try {
    const n = await js<number>(page, 'tiles.length');
    expect((await nova(page, 'open_terminal')).error).toBeUndefined();
    expect(await js(page, '__at')).toEqual(['hold']);
    expect(await js(page, 'tiles.length')).toBe(n + 1);
    await back(page);
  } finally {
    await js(page, 'NOVA_TOOLS.open_terminal.run=__or;true');
  }
  // an entry of nova_tool's map too, and an approval she asks for
  await js(page, 'drBack()');
  expect(await held(page)).toBe('up');
  await nova(page, 'nova_tool', { tool: 'zoom', args: '{"what":"reset"}' });
  expect(await held(page)).toBe('hold');
  await js(page, 'drBack()');
  expect((await js<any>(page, "novaApprove({cancelled:false},{tool:'x',key:'k',act:'closing it',words:[]})")).needs_approval).toBe(true);
  expect(await held(page)).toBe('hold');
  await js(page, 'NAP.apr=null;drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['list_windows and see_app do not', async (page, errors) => {
  await ready(page);
  await underway(page);
  for (const t of ['list_windows', 'list_projects', 'nova_usage']) await nova(page, t);
  // the list of her map, what an entry takes, and an action that is refused run nothing
  expect((await nova(page, 'nova_action', { id: 'no.such' })).error).toBeTruthy();
  expect((await nova(page, 'nova_action', { id: 'win.close', window: ['no such window'] })).error).toBeTruthy();
  await nova(page, 'nova_tool', {});
  await nova(page, 'nova_tool', { tool: 'zoom', details: true });
  const see = JSON.stringify(await nova(page, 'see_app', { where: 'all' }));
  expect(see).toContain('Drift (the race is up)');
  expect(await held(page)).toBe('up');
  expect(await state(page)).toBe('race');
  // the race has no button that she could press
  expect(await js(page, "seeScan().groups.find(g=>g.el?.id==='drift').ctrls.length")).toBe(0);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['app.drift starts, brings back and leaves it, and says which', async (page, errors) => {
  await ready(page);
  const says = async () => JSON.stringify(await nova(page, 'nova_action', { id: 'app.drift' }));
  expect(await says()).toContain('Drift is on.');
  await racing(page);
  await js(page, "drHold('go')");
  expect(await js(page, "NOVA_NOW['app.drift']()")).toBe('Drift is on hold.');
  expect(await says()).toContain('Drift is on.');
  expect(await held(page)).toBe('up');
  expect(await says()).toContain('Drift is off.');
  expect(await left(page)).toEqual(NOTHING);
  // under a sheet it does not start, and she says why
  await js(page, 'openPrefs();true');
  expect(await says()).toContain('Drift cannot start until Settings is closed.');
  expect(await js(page, 'DR.on')).toBe(false);
  await js(page, 'closePrefs(true);true');
  expect(errors).toEqual([]);
}]);

/** The page's clock stands still, then ms after the last hold: however slow the machine is, it is that moment. */
const clockAt = (page: Page, ms: number) => js(page, `{const at=DR.calm-800+${ms};performance.now=()=>at;}true`);

bodies.push(['after a hold no race key reaches the terminal for a moment; after the user left the race none is lost', async (page, errors) => {
  await ready(page);
  await underway(page);
  try {
    // whoever took the race away: Nova AI, the user's Go to it, a click on a notification, the globe, a question
    for (const reason of ['go', 'jump', 'browser', 'ask']) {
      await js(page, `drHold('${reason}')`);
      await clockAt(page, 790);
      for (const k of ['Enter', 'ArrowDown', 'KeyY']) await page.keyboard.press(k);
      expect(await js(page, '__sent'), reason).toBe('');
      await clockOn(page);
      await js(page, 'drBack()');
    }
    await js(page, "drHold('nova')");
    await clockAt(page, 400);
    expect(await inTerm(page)).toBe(true);
    for (const k of ['KeyD', 'KeyE', 'Space', 'Enter', 'Shift+KeyA', 'Escape']) await page.keyboard.press(k);
    // one that went down in that time stays the race's until it is let go
    await page.keyboard.down('KeyW');
    await clockAt(page, 900);
    await page.keyboard.down('KeyW');
    await page.keyboard.up('KeyW');
    expect(await js(page, '__sent')).toBe('');
    await page.keyboard.press('KeyL');
    await expect.poll(() => js(page, '__sent')).toBe('l');
    // the user's own way out: the next key is meant for the board
    await clockOn(page);
    await js(page, 'drBack()');
    await page.keyboard.press('Control+Shift+KeyG');
    expect(await held(page)).toBe('');
    await page.keyboard.press('KeyM');
    await expect.poll(() => js(page, '__sent')).toBe('lm');
    // Nova AI ends it, or the game does by itself: that is not the user's own way out
    for (const end of ["novaRunTool('nova_action',{id:'app.drift'},{cancelled:false}).then(()=>1)", "drFail()"]) {
      await js(page, 'void drStart()');
      await racing(page);
      await js(page, end);
      expect(await held(page)).toBe('');
      await clockAt(page, 790);
      await page.keyboard.press('Enter');
      expect(await js(page, '__sent')).toBe('lm');
      await clockOn(page);
    }
  } finally {
    await clockOn(page);
  }
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['the Enter that Nova AI sends herself reaches the field, right after her hold', async (page, errors) => {
  await ready(page);
  await js(page, "tfOpen(__t).then(()=>{const q=__t.el.querySelector('.tf-q');window.__got=[];for(const k of ['keydown','keyup'])q.addEventListener(k,e=>{__got.push(k+' '+e.key+' '+e.isTrusted);});return true;})");
  await underway(page);
  // the user holds Enter: hers goes through all the same, and theirs stays swallowed
  await page.keyboard.down('Enter');
  const r = await nova(page, 'use_app', { action: 'type', name: await js(page, "__t.el.querySelector('.tf-q').getAttribute('aria-label')"), text: 'zz', enter: true });
  expect(r.error).toBeUndefined();
  expect(await held(page)).toBe('hold');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await js(page, "[__t.el.querySelector('.tf-q').value,...__got]")).toEqual(['zz', 'keydown Enter false', 'keyup Enter false']);
  expect(await js(page, '__sent')).toBe('');
  await js(page, 'tfClose(__t);drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a hold of hers while Settings lies over the race takes no letter from it, and closing it gives the keys to the window', async (page, errors) => {
  await ready(page);
  await underway(page);
  await js(page, 'openPrefs();true');
  const q = page.locator('.prefs [data-navq]');
  // Settings takes the focus itself, a moment after it opened
  await expect.poll(() => js(page, "!!document.activeElement.closest('.prefs')")).toBe(true);
  await q.focus();
  await js(page, "drHold('nova')");
  expect(await js(page, '[DR.st,DR.calm]')).toEqual(['hold', 0]);
  await expect(q).toBeFocused();
  await page.keyboard.press('KeyD');
  await expect(q).toHaveValue('d');
  // closed, the keys are in the window again: the race that had them is away
  await js(page, 'closePrefs(true);true');
  expect(await inTerm(page)).toBe(true);
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a card of hers that waits for a yes takes no key of the race for a moment', async (page, errors) => {
  await ready(page);
  await underway(page);
  // the command card, with a yes and a no of the test's own
  await js(page, "window.__did=[];{const d=NS_KINDS.command;window.__was={review:d.review,approve:d.approve,cancel:d.cancel};Object.assign(d,{review:()=>true,approve:()=>{__did.push('yes');},cancel:()=>{__did.push('no');return true;}});}drHold('nova');nsOpen('command',{focus:true});true");
  try {
    await clockAt(page, 400);
    expect(await js(page, "document.activeElement.matches('.ns-card')")).toBe(true);
    for (const k of ['Enter', 'Escape', 'Space', 'KeyE']) await page.keyboard.press(k);
    expect(await js(page, '__did')).toEqual([]);
    await clockAt(page, 900);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    expect(await js(page, '__did')).toEqual(['yes', 'no']);
  } finally {
    await clockOn(page);
    await js(page, "Object.assign(NS_KINDS.command,__was);nsClose('command');drStop();true");
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a web search in a race: she is told to say it, and the results wait in the Web card', async (page, errors) => {
  await ready(page);
  const said = () => js<string>(page, "wsAnswer([{title:'One',uri:'https://example.com/',snippet:'text'}]).said");
  const plain = await said();
  expect(plain).toContain('in this same reply call show with kind answer');
  await underway(page);
  expect(await said()).toContain('do not call show; the results wait in the Web card.');
  // what a search leaves behind: its sources, and the wait for the card
  await js(page, "NOVA.live=true;ngTake(7,[{title:'One',uri:'https://example.com/',snippet:'text'}],'a test');wsAutoArm(7,'a test','news');true");
  try {
    await expect.poll(() => js(page, "!!NS.chips.get('web')?.card")).toBe(true);
    expect(await held(page)).toBe('up');
    expect(await js(page, '[WEB.sel.k,ANS.list.at(-1).seen]')).toEqual(['a', false]);
    await js(page, "drHold('go')");
    await expect(page.locator('.ns-card[data-kind=web]')).toBeVisible();
    await expect.poll(() => js(page, 'ANS.list.at(-1).seen')).toBe(true);
    expect(await said()).toBe(plain);
    // shown because the user asks: that holds
    await js(page, 'drBack()');
    await nova(page, 'show', { kind: 'answer', open: true });
    expect(await held(page)).toBe('hold');
  } finally {
    await js(page, "ngReset();ANS.list=[];WEB.sel=null;NOVA.live=false;nsClose('web');drStop();true");
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the tour that was asked for in a talk waits for the end of the race and of the next talk', async (page, errors) => {
  await ready(page);
  await js(page, "window.__tour=HK_RUN['app.tour'];window.__tours=0;HK_RUN['app.tour']=()=>{__tours++;};true");
  try {
    expect(await js(page, 'novaIntroBusy()')).toBe(false);
    await underway(page);
    expect(await js(page, 'novaIntroBusy()')).toBe(true);
    await js(page, "NAP.tourAfter=true;novaEnded('test');true");
    // it looks again once a second: it does not come in a race, nor in the next talk
    await page.waitForTimeout(1_200);
    expect(await js(page, '[__tours,DR.st]')).toEqual([0, 'up']);
    await js(page, "NOVA.live=true;drHold('go');true");
    await page.waitForTimeout(1_200);
    expect(await js(page, '__tours')).toBe(0);
    await js(page, 'NOVA.live=false;true');
    await expect.poll(() => js(page, '__tours')).toBe(1);
  } finally {
    await js(page, "HK_RUN['app.tour']=__tour;NOVA.live=false;drStop();true");
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a question that Nova AI brings up over a race takes no key for a moment', async (page, errors) => {
  await ready(page);
  await underway(page);
  await js(page, "window.__r='';drHold('nova');void askChoice('Keep it?','A question of a test.',[['cancel','No'],['yes','Yes',true]]).then(r=>{__r=r;});true");
  await expect(page.getByRole('alertdialog', { name: 'Keep it?' }).getByRole('button', { name: 'Yes' })).toBeFocused();
  try {
    // past the 150 ms of every question, within the moment after a race
    await clockAt(page, 400);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    expect(await js(page, '__r')).toBe('');
    await clockAt(page, 900);
    await page.keyboard.press('Enter');
    await expect.poll(() => js(page, '__r')).toBe('yes');
  } finally {
    await clockOn(page);
  }
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['a step of a plan of hers waits for the end of the race and never takes it away', async (page, errors) => {
  await ready(page);
  await underway(page);
  await js(page, "window.__px=PL.x;PL.x={state:'run',cur:-1,steps:[{tool:'open_terminal',args:{},st:'pend',asks:false}],t0:performance.now(),stopAfter:false};window.__n0=tiles.length;window.__t0=PL.x.t0;plNext();true");
  // it looks again once a second, and does not run
  await page.waitForTimeout(1_200);
  expect(await js(page, '[DR.st,tiles.length-__n0,PL.x.steps[0].st]')).toEqual(['up', 0, 'pend']);
  await js(page, "drHold('go')");
  await expect.poll(() => js(page, '[tiles.length-__n0,PL.x.steps[0].st]'), { timeout: 10_000 }).toEqual([1, 'done']);
  // the wait is none of the plan's own time
  expect(await js<number>(page, 'PL.x.t0-__t0')).toBeGreaterThan(1_100);
  await js(page, 'PL.x=__px;drStop()');
  expect(errors).toEqual([]);
}]);

/* ---- what stays between starts, and what goes wrong ---- */
type Kept = { v: number; map: string; kind: string; level: string; by: string; sound: boolean; best: Record<string, number>; mem: any };
const stored = (page: Page) => js<Kept>(page, `JSON.parse(localStorage.getItem('${KEY}'))`);
const store = (page: Page, raw: string) => js(page, `localStorage.setItem('${KEY}',${JSON.stringify(raw)});true`);
const forget = (page: Page) => js(page, `localStorage.removeItem('${KEY}');true`);
const info = (page: Page) => js<{ map: string; kind: string; level: string; sound: boolean }>(page, 'DR.race.info()');
const START = { v: 2, course: 2, map: null, kind: 'any', level: 'high', by: 'auto', sound: true, best: {}, mem: {} };
const MAPS = ['fjord', 'lagoon', 'storm'];
/** The errors of a failure that a test made: each is one of these, and they are none of the next test's. */
function only(errors: string[], ...known: RegExp[]) {
  expect(errors.filter((e) => !known.some((k) => k.test(e)))).toEqual([]);
  errors.length = 0;
}
/** Why Drift failed, as it tells Nova's log. Listened to and not read there: the log only counts what comes twice in 2 s. */
const listen = (page: Page) => js(page, "window.__why=[];window.__warn||=log.warn;log.warn=(a,m,d)=>{if(a==='drift'&&m==='failed')__why.push(d.reason);__warn(a,m,d);};true");
const why = (page: Page) => js<string[]>(page, '__why');

bodies.push(['map, kind of weapons, level, sound and best laps survive a reload; the next race is on the same map', async (page, errors) => {
  await ready(page);
  await forget(page);
  try {
    await js(page, 'void drStart()');
    await racing(page);
    const { map } = await info(page);
    const first = await stored(page);
    expect({ ...first, mem: {} }).toEqual({ ...START, map });
    expect(first.mem.last).toHaveLength(6);
    // the user's own picks in the pause menu, and M
    await page.keyboard.press('Escape');
    await button(page, 'Awesome').click();
    await racing(page);
    await page.keyboard.press('Escape');
    await button(page, 'Low').click();
    await racing(page);
    await page.keyboard.press('KeyM');
    await js(page, 'DR.race.test.finish()');
    await expect.poll(() => state(page), RACING).toBe('done');
    const was = await stored(page);
    expect(was).toMatchObject({ v: 2, map, kind: 'wild', level: 'low', by: 'user', sound: false });
    expect(Object.keys(was.best)).toEqual([map]);
    expect(was.best[map]).toBeGreaterThan(5);
    await js(page, 'drStop()');

    await page.reload({ waitUntil: 'load' });
    await ready(page);
    expect(await js(page, 'drKept()')).toEqual(was);
    // the level that is on already can be picked too, and the race goes on
    await js(page, "drKeep({level:'high',by:'user'});{const s=drKept();s.by='auto';store.set('canvas-terminal-drift',s);}void drStart()");
    await racing(page);
    await page.keyboard.press('Escape');
    await button(page, 'High').click();
    expect(await state(page)).toBe('pause');
    expect(await stored(page)).toMatchObject({ level: 'high', by: 'user' });
    await js(page, `drStop();store.set('canvas-terminal-drift',${JSON.stringify(was)});true`);
    // a race that is slow by itself does not change the level that the user picked
    await js(page, "drKeep({level:'medium',by:'auto'});true");
    expect(await stored(page)).toEqual(was);
    // a best lap that nobody can beat, on every map
    await js(page, 'drKeep({best:{fjord:1.5,lagoon:1.5,storm:1.5}});true');
    await js(page, 'void drStart()');
    await racing(page);
    const now = await info(page);
    expect(now).toMatchObject({ kind: 'wild', level: 'low', sound: false });
    expect(now.map).toBe(map);
    await expect(page.locator('#drift #best')).toHaveText('0:01.50');
    await js(page, 'DR.race.test.finish()');
    await expect.poll(() => state(page), RACING).toBe('done');
    await expect(page.locator('#drift #res p')).toContainText('Best lap 0:01.50.');
    expect((await stored(page)).best).toEqual({ fjord: 1.5, lagoon: 1.5, storm: 1.5 });
    await js(page, 'drStop()');
  } finally {
    await js(page, 'drStop()');
    await forget(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the old {best: 12} and a broken value start with the defaults', async (page, errors) => {
  await ready(page);
  const kept = () => js<Kept>(page, 'drKept()');
  try {
    for (const raw of ['{"best":12}', '{"v":1,"kind":"wild","sound":false}', 'no json', 'null', '5', '"x"', '[]', '{"v":"2","kind":"wild"}']) {
      await store(page, raw);
      expect(await kept(), raw).toEqual(START);
    }
    // every part of it wrong, and each part by itself
    const bad = { v: 2, course: 2, map: 'moon', kind: 'both', level: 'ultra', by: 'user', sound: 'no', best: { fjord: 0, lagoon: -4, storm: '31', moon: 9 }, mem: [1] };
    await store(page, JSON.stringify(bad));
    expect(await kept()).toEqual(START);
    await store(page, '{"v":2,"course":2,"map":["fjord"],"kind":{},"level":["low"],"best":{"fjord":1e999,"storm":null},"mem":"x"}');
    expect(await kept()).toEqual(START);
    await store(page, '{"v":2,"course":2,"map":"storm","kind":7,"level":"low","by":5,"sound":false,"best":{"fjord":-1,"storm":41.5},"mem":null}');
    expect(await kept()).toEqual({ ...START, map: 'storm', level: 'low', sound: false, best: { storm: 41.5 } });
    // laps from before the stunts are of other courses; the rest stays
    await store(page, '{"v":2,"map":"storm","kind":"wild","best":{"storm":61}}');
    expect(await kept()).toEqual({ ...START, map: 'storm', kind: 'wild' });
    // the first level is Low when Nova's effects are reduced
    await store(page, '{"best":12}');
    expect(await js(page, '{const was=SET.lite;SET.lite=true;const l=drKept().level;SET.lite=was;l}')).toBe('low');
    // a worse lap, and one that is none, replace nothing; the race's own level counts until the user picks one
    await js(page, "drKeep({best:{fjord:30}});for(const t of[31,0,-1,NaN,Infinity,'5x'])drKeep({best:{fjord:t}});drKeep({level:'medium',by:'auto'});true");
    expect(await stored(page)).toEqual({ ...START, level: 'medium', best: { fjord: 30 } });

    // and a race starts from such values: what it saves is whole
    for (const raw of ['{"best":12}', '{"v":2,"map":9,"best":[],"mem":{"bag":["zzz",["wild"],null],"last":5,"kind":{},"peril":7,"twist":[]}}']) {
      await store(page, raw);
      await js(page, 'void drStart()');
      await racing(page);
      const s = await stored(page);
      expect({ ...s, map: null, mem: {} }, raw).toEqual(START);
      expect(MAPS).toContain(s.map);
      expect(s.mem.last).toHaveLength(6);
      await js(page, 'drStop()');
    }
  } finally {
    await js(page, 'drStop()');
    await forget(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['no WebGL: the card says so and Leave works', async (page, errors) => {
  await ready(page);
  await listen(page);
  await js(page, "window.__gc=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){return k==='webgl2'&&this.id==='gl'?null:__gc.call(this,k,...a);};true");
  try {
    await js(page, 'void drStart()');
    await press(page);
    await expect.poll(() => state(page), RACING).toBe('fail');
    await expect(page.locator('#drift #fail h2')).toHaveText('This PC cannot start 3D graphics (WebGL) here.');
    await expect(button(page, 'Start again')).toBeHidden();
    await expect(button(page, 'Leave')).toBeFocused();
    expect(await why(page)).toEqual(['webgl']);
    await button(page, 'Leave').click();
    expect(await left(page)).toEqual(NOTHING);
    expect(await inTerm(page)).toBe(true);
  } finally {
    await js(page, 'HTMLCanvasElement.prototype.getContext=__gc;drStop();true');
  }
  only(errors, /WebGL/);
}]);

bodies.push(['the graphics card stops the race: a card with Start again', async (page, errors) => {
  await ready(page);
  await js(page, 'void drStart()');
  await racing(page);
  await js(page, "DR.host.shadowRoot.querySelector('#gl').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();true");
  await expect.poll(() => state(page)).toBe('fail');
  await expect(page.locator('#drift #fail h2')).toHaveText('The graphics card stopped the race.');
  await button(page, 'Start again').click();
  await racing(page);
  await js(page, 'drStop()');
  expect(await left(page)).toEqual(NOTHING);
  only(errors, /WebGL/);
}]);

bodies.push(['an error in the game closes the race and Nova goes on', async (page, errors) => {
  await ready(page);
  await listen(page);
  await js(page, 'void drStart()');
  await racing(page);
  await js(page, 'DR.race.test.fail()');
  await expect.poll(() => left(page)).toEqual(NOTHING);
  await expect(page.locator('.toast.on')).toHaveText('Drift could not start');
  expect(await why(page)).toEqual(['threw']);
  await back(page);
  expect(await inTerm(page)).toBe(true);
  await typeText(page, 'echo on');
  await expect.poll(() => js(page, '__sent')).toBe('echo on');
  // the next one is a race like any other
  await js(page, 'void drStart()');
  await racing(page);
  await js(page, 'drStop()');
  only(errors, /Drift stopped/);
}]);

bodies.push(['a question and a failure card: the question is on top in both orders, and closing it brings the failure back', async (page, errors, w, at) => {
  await ready(page);
  const [name] = PROJECTS[w], says = `Codex in ${name} needs an answer from you.`;
  const lose = () => js(page, "DR.host.shadowRoot.querySelector('#gl').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();true");
  const failure = async () => {
    await expect.poll(() => state(page)).toBe('fail');
    await expect(page.locator('#drift #fail h2')).toHaveText('The graphics card stopped the race.');
    await expect(page.locator('#drift #ask')).toBeHidden();
  };
  await listen(page);
  await codex(page, '__x', at(name));
  await underway(page);
  // the question first
  await asks(page, '__x');
  await card(page, 'Codex is asking', `${says} The race waits.`);
  await lose();
  // no race waits any more, and none can go on
  await card(page, 'Codex is asking', says);
  await expect(button(page, 'Go to it')).toBeVisible();
  await expect(button(page, 'Resume the race')).toHaveCount(0);
  await expect.poll(() => why(page)).toEqual(['lost']);
  await button(page, 'Not now').click();
  await failure();
  // that one stays quiet; the next one comes over the failure
  await js(page, 'ckPaint();drNeed();true');
  await failure();
  await answered(page, '__x');
  await asks(page, '__x');
  await card(page, 'Codex is asking', says);
  // answered elsewhere: back to the failure
  await answered(page, '__x');
  await expect(page.locator('#drift #ask h2')).toHaveText('Answered');
  await button(page, 'Close').click();
  await failure();
  // Go to it, answered there: the failure card is still there
  await asks(page, '__x');
  await expect.poll(() => state(page)).toBe('ask');
  await button(page, 'Go to it').click();
  expect(await js(page, '[DR.st,front===__x]')).toEqual(['hold', true]);
  await answered(page, '__x');
  await js(page, 'drBack()');
  await failure();
  expect(await why(page)).toEqual(['lost']);
  await button(page, 'Start again').click();
  await racing(page);
  await js(page, 'drStop()');
  only(errors, /WebGL/);
}]);

/** Runs `act` while the game's sound throws at every change: its way to stand still fails, and nothing of Nova's does. */
const deaf = (page: Page, act: string) =>
  js(page, `{const p=AudioParam.prototype,f=p.setTargetAtTime;p.setTargetAtTime=()=>{throw new Error('asked for by a test');};try{${act}}finally{p.setTargetAtTime=f;}}true`);

bodies.push(['an error while it loads, on hold and coming back: the board, the toast and the keyboard', async (page, errors) => {
  await ready(page);
  const over = async (reason: string) => {
    await expect.poll(() => left(page), RACING).toEqual(NOTHING);
    await expect(page.locator('.toast.on')).toHaveText('Drift could not start');
    expect((await why(page))[0]).toBe(reason);
    await back(page);
    expect(await inTerm(page)).toBe(true);
    await js(page, "document.querySelectorAll('.toast').forEach(t=>t.classList.remove('on'));true");
  };
  // the end of the first load, and of one that a button starts
  for (const next of [false, true]) {
    await listen(page);
    await js(page, 'void drStart()');
    if (next) {
      await racing(page);
      await page.keyboard.press('Escape');
    } else await starting(page);
    await js(page, "window.__sc=structuredClone;window.structuredClone=()=>{throw new Error('asked for by a test');};true");
    try {
      if (next) await page.locator('#drift #pause').getByRole('button', { name: 'Choose another map' }).click();
      await js(page, 'DR.race.test.race()');
      await over('threw');
      expect(await why(page)).toEqual(['threw']);
    } finally {
      await js(page, 'window.structuredClone=__sc;true');
    }
  }
  // it cannot wait: who put it on hold goes on, on the board
  await listen(page);
  await js(page, 'void drStart()');
  await racing(page);
  await deaf(page, "drHold('go');window.__after=DR.st;");
  expect(await js(page, '__after')).toBe('');
  await over('threw');
  // it cannot come back
  await listen(page);
  await js(page, 'void drStart()');
  await racing(page);
  await js(page, "drHold('go')");
  await back(page);
  await deaf(page, 'drBack();');
  await over('threw');
  await js(page, 'void drStart()');
  await racing(page);
  await js(page, 'drStop()');
  only(errors, /Drift stopped|Drift did not stop cleanly/);
}]);

bodies.push(['a whole race on each map, from the start to the results', async (page, errors) => {
  await ready(page);
  await forget(page);
  try {
    await js(page, 'void drStart()');
    const maps: string[] = [];
    for (let i = 0; i < 3; i++) {
      await press(page, MAPS[i]);
      await racing(page);
      maps.push((await info(page)).map);
      await js(page, 'DR.race.test.finish()');
      await expect.poll(() => state(page), RACING).toBe('done');
      await expect(page.locator('#drift #res h2')).toHaveText(/^You (won|finished [2-6](nd|rd|th))$/);
      await expect(page.locator('#drift #res li')).toHaveCount(6);
      if (i < 2) await page.locator('#drift #res').getByRole('button', { name: 'Choose another map' }).click();
    }
    expect(maps).toEqual(MAPS);
    const { best } = await stored(page);
    expect(Object.keys(best).sort()).toEqual(MAPS);
  } finally {
    await js(page, 'drStop()');
    await forget(page);
  }
  expect(errors).toEqual([]);
}]);

/* ---- the start screen ---- */
bodies.push(['Ctrl+Shift+G and Enter: a race, and no key of it reaches the terminal', async (page, errors) => {
  await ready(page);
  await page.keyboard.press('Control+Shift+KeyG');
  await starting(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(() => state(page), RACING).toBe('race');
  expect(await js(page, '[DR.race.info().map,__sent]')).toEqual(['lagoon', '']);
  await js(page, 'drStop()');
  await forget(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['Esc on the start screen: the board, and the keys back in the same terminal', async (page, errors) => {
  await ready(page);
  await page.keyboard.press('Control+Shift+KeyG');
  await starting(page);
  await page.keyboard.press('Escape');
  expect(await left(page)).toEqual(NOTHING);
  await back(page);
  expect(await inTerm(page)).toBe(true);
  expect(await js(page, '__sent')).toBe('');
  expect(errors).toEqual([]);
}]);

bodies.push(['a Claude that waits shows over the start screen: Go to it and back, then Not now', async (page, errors, w, at) => {
  await ready(page);
  const [name] = PROJECTS[w];
  await codex(page, '__x', at(name));
  await js(page, 'void drStart()');
  await starting(page);
  await page.keyboard.press('ArrowLeft');
  await asks(page, '__x');
  await card(page, 'Codex is asking', `Codex in ${name} needs an answer from you.`);
  await button(page, 'Go to it').click();
  expect(await js(page, '[DR.st,front===__x]')).toEqual(['hold', true]);
  await answered(page, '__x');
  await page.locator('#drift-btn').click();
  expect(await js(page, '[DR.st,DR.race.info().state,DR.race.info().map]')).toEqual(['up', 'start', 'storm']);
  await asks(page, '__x');
  await expect.poll(() => state(page)).toBe('ask');
  await button(page, 'Not now').click();
  await js(page, 'ckPaint();drNeed();true');
  expect(await state(page)).toBe('start');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['Nova AI on the start screen: her action puts it on hold, and Enter rests when she starts Drift', async (page, errors) => {
  await ready(page);
  // the clock stands still, so the moment in which Enter rests is not over
  await freeze(page);
  await nova(page, 'nova_action', { id: 'app.drift' });
  await starting(page);
  await page.keyboard.press('Enter');
  expect(await state(page)).toBe('start');
  await clockOn(page);
  await nova(page, 'nova_tool', { tool: 'zoom', args: '{"what":"reset"}' });
  expect(await js(page, '[DR.st,DR.race.info().state]')).toEqual(['hold', 'held']);
  await js(page, 'drBack()');
  expect(await state(page)).toBe('start');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

bodies.push(['Settings over the start screen and closed again: still there, and Enter races', async (page, errors) => {
  await ready(page);
  await js(page, 'void drStart()');
  await starting(page);
  await js(page, 'openPrefs();true');
  expect(await state(page)).toBe('start');
  await js(page, 'closePrefs(true);true');
  expect(await js(page, '[DR.st,DR.race.info().state]')).toEqual(['up', 'start']);
  await page.keyboard.press('Enter');
  await expect.poll(() => state(page), RACING).toBe('race');
  await js(page, 'drStop()');
  expect(errors).toEqual([]);
}]);

test.describe('Drift in the app', { tag: ['@app', '@drift'] }, () => {
  test.afterEach(({ app }) => tidy(app.page, app.consoleErrors));
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', (n) => path.join(sandbox, n)));

  test('twelve terminals and a race: no terminal loses its picture', async ({ app }) => {
    const { page } = app;
    await ready(page);
    await js(page, "while(tiles.filter(t=>t.kind==='term').length<12)newTerm();true");
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.gpu).length'), { timeout: 60_000 }).toBe(12);
    // the event does not bubble, but it can be caught on its way down
    await js(page, "window.__lost=0;for(const t of tiles)t.el.addEventListener('webglcontextlost',()=>{__lost++;},true);true");
    await js(page, 'void drStart()');
    await racing(page);
    // the browser would say so a moment after the race took its picture: it does not
    await page.waitForTimeout(300);
    expect(await js(page, '[__lost,tiles.filter(t=>t.gpu).length]')).toEqual([0, 12]);
    await js(page, 'drStop()');
    await back(page);
    expect(await js(page, '[__lost,tiles.filter(t=>t.gpu).length]')).toEqual([0, 12]);
    expect(app.consoleErrors).toEqual([]);
  });

  test('offline, and with no refused request', async ({ app }) => {
    const { page } = app;
    await ready(page);
    const out: string[] = [];
    const outside = (url: URL) => /^https?:$/.test(url.protocol) && !/^(127\.0\.0\.1|localhost|.+\.localhost)$/.test(url.hostname);
    await page.route(outside, (route) => {
      out.push(new URL(route.request().url()).hostname);
      return route.abort('internetdisconnected');
    });
    try {
      // Nova's real rules (CSP): what they refuse is told to the page
      await js(page, "window.__csp=[];document.addEventListener('securitypolicyviolation',e=>__csp.push(e.effectiveDirective+' '+e.blockedURI));true");
      // the page is shared and an earlier test has the file already: it is loaded anew, now that nothing outside answers
      await js(page, "document.querySelectorAll('script[src*=drift]').forEach(s=>s.remove());window.NovaDrift=undefined;drLibP=null;true");
      await js(page, 'void drStart()');
      await racing(page);
      expect(await js(page, "document.querySelectorAll('script[src*=drift]').length+typeof NovaDrift")).toBe('1object');
      // the game's own font, made from bytes, is there
      expect(await js(page, "[...document.fonts].filter(f=>/Barlow/.test(f.family)&&f.status==='loaded').length")).toBeGreaterThan(0);
      await js(page, 'DR.race.test.finish()');
      await expect.poll(() => state(page), RACING).toBe('done');
      await js(page, 'drStop()');
      expect(await js(page, '__csp')).toEqual([]);
      expect(out).toEqual([]);
    } finally {
      await page.unroute(outside);
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Drift in the demo', { tag: ['@demo', '@drift'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => {
    const top = await js<string>(preview.page, 'DEMO_TOP');
    await body(preview.page, preview.consoleErrors, 'demo', (n) => `${top}/${n}`);
  });

  test('the file is missing: the toast, the board, and a later start works', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await listen(page);
    let answer: 'none' | 'empty' = 'none', n = 0;
    await page.route('**/lib/drift/drift.js', (route) => {
      n++;
      return answer === 'none' ? route.fulfill({ status: 404 }) : route.fulfill({ contentType: 'text/javascript', headers: { 'cache-control': 'no-store' }, body: 'void 0;' });
    });
    // no file, and then one without the game in it
    for (const a of ['none', 'empty'] as const) {
      answer = a;
      await js(page, "document.querySelectorAll('.toast').forEach(t=>t.classList.remove('on'));void drStart()");
      await expect.poll(() => left(page), RACING).toEqual(NOTHING);
      await expect(page.locator('.toast.on')).toHaveText('Drift could not start');
      await back(page);
      expect(await inTerm(page)).toBe(true);
    }
    expect(n).toBe(2);
    expect(await why(page)).toEqual(['file', 'file']);
    await page.unroute('**/lib/drift/drift.js');
    await js(page, 'void drStart()');
    await racing(page);
    await js(page, 'drStop()');
    only(preview.consoleErrors, /Failed to load resource/);
  });

  test('the race is quieter during a talk', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    // the volume that the game asks for: the last ramp of its output, a quarter or whole
    await js(page, "window.__v=[];window.__ramp=AudioParam.prototype.linearRampToValueAtTime;AudioParam.prototype.linearRampToValueAtTime=function(v,t){if(v===.25||v===1)__v.push(v);return __ramp.call(this,v,t);};true");
    try {
      await underway(page);
      await js(page, '__v.length=0;NOVA.live=true');
      await expect.poll(() => js(page, '__v.at(-1)')).toBe(0.25);
      await js(page, 'NOVA.live=false;true');
      await expect.poll(() => js(page, '__v.at(-1)')).toBe(1);
    } finally {
      await js(page, 'NOVA.live=false;AudioParam.prototype.linearRampToValueAtTime=__ramp;drStop();true');
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a team that needs a decision pauses it, and Go to it shows the team', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    // the made-up run of the demo, up to the question of builder 2
    await js(page, `(TT_DEMO_MS=150,document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),
      teamStart(DEMO_TOP+'/pixel-notes','A login that holds',{manager:'claude',builder:'claude',reviewer:'claude'},0,'',null,{lim:{builders:2,reviewers:1,all:6}}).then(()=>1))`);
    await js(page, 'void drStart()');
    // it asks over the start screen: no race waits yet
    await card(page, 'Your team needs you', 'Builder 2 waits for you.');
    const team = async () => {
      await button(page, 'Go to it').click();
      expect(await js(page, 'DR.st')).toBe('hold');
      await expect(page.locator('.tt-need')).toBeVisible();
      await expect(page.locator('.tt-map')).toBeFocused();
    };
    await team();
    // also when the team is in the bar
    await js(page, "teamMode('min');drBack()");
    expect(await state(page)).toBe('ask');
    await team();
    // put aside: that question stays quiet, and one behind it still pauses the race
    await js(page, 'drBack()');
    await button(page, 'Not now').click();
    await racing(page);
    await js(page, 'ttPaint();true');
    expect(await state(page)).toBe('race');
    await js(page, "TT.agents[0].stalled=true;ttPaint();true");
    await card(page, 'Your team needs you', 'The orchestrator needs you. The race waits.');
    await js(page, 'drStop();ttClose().then(()=>1)');
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the team of three pauses it when it stops and when it wants to push, once for all its windows', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    // its made-up run waits: every stop comes from here
    await js(page, `(TEAM_DEMO_MS=1e9,document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),
      teamStart(DEMO_TOP+'/pixel-notes','A login that holds',{manager:'codex',builder:'claude',reviewer:'codex'},2).then(()=>1))`);
    await expect.poll(() => js(page, '!!TEAM?.t.manager')).toBe(true);
    await underway(page);
    for (const [st, text] of [
      ['stuck', 'The same problem came back 3 times. Continue, or stop and look.'],
      ['limit', '2 rounds are over and there is more to do. Continue until done?'],
      ['check', 'The check failed 3 times. Continue, or stop and look.'],
    ]) {
      await js(page, `teamAsk('${st}',()=>{});true`);
      await card(page, 'Your team needs you', `${text} The race waits.`);
      await raceOn(page);
      await js(page, 'teamPaint();true');
      await quiet(page);
      await js(page, 'teamGo();true');
      expect(await js(page, 'drWaits().length')).toBe(0);
    }
    // a window of it that rests with a question of its last reply is no second wait
    await js(page, "teamAsk('stuck',()=>{});teamOpen('builder').then(()=>{ckOf(TEAM.t.builder).st='waiting';TEAM.t.builder.ag.ask={kind:'ask',q:'More?',opts:[]};})");
    expect(await js(page, "drWaits().map(w=>w.title)")).toEqual(['Your team needs you']);
    await js(page, "TEAM.t.builder.ag.st='idle';TEAM.t.builder.ag.ask=null;teamMode('min');true");
    await button(page, 'Go to it').click();
    expect(await js(page, '[DR.st,TEAM.mode,front===TEAM.t.manager]')).toEqual(['hold', 'open', true]);
    await expect(page.locator('.tmg [data-g=go]')).toBeVisible();
    // the question about a push
    await js(page, "teamGo();drBack();DR.race.resume();true");
    await racing(page);
    await js(page, "TEAM.ship={st:'ask',at:Date.now(),top:TEAM.cwd,msg:'A message',files:[],branch:'main'};teamPaint();true");
    await card(page, 'Your team needs you', 'Commit and push? The race waits.');
    await js(page, 'drStop();teamClose();TEAM_DEMO_MS=3200;true');
    expect(preview.consoleErrors).toEqual([]);
  });
});
