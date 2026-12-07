import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, smallWindows, test, typeText } from '../fixtures';
import { REPO } from '../fixtures/paths';

/**
 * The page itself never scrolls. A focus or scrollIntoView near the bottom (an answer tray button, a card parked
 * below the window) used to scroll the body by a few px, shifting the whole app and the top bar up. html, body,
 * the sidebar and the surface are now not scroll containers at all (overflow:clip), a guard puts any root scroll
 * back, and fixed overlays focus without scrolling. A sampler reads the roots' scroll and the top bar's place on
 * every frame while the answer tray, the cockpit panel, Spotlight, dialogs, toasts, menus, Settings and the
 * minimize and restore animations are used by keyboard and by click.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const FAKE = path.join(REPO, 'e2e', 'fixtures', 'fake-claude.mjs');

/** Samples on every frame and on every scroll event: the largest scroll of a root and the largest move of the top. */
const SAMPLER = `(()=>{const roots=()=>[document.scrollingElement,document.body,app,surface,document.getElementById('side')];
  const top=()=>(document.getElementById('topbar')||app).getBoundingClientRect().top;
  const S=window.__ns={base:top(),max:0,what:'',stop:false};
  const chk=why=>{for(const r of roots()){const v=Math.abs(r.scrollTop)+Math.abs(r.scrollLeft);if(v>S.max){S.max=v;S.what=why+': '+(r.id||r.tagName)+' scrolled '+v;}}
    const d=Math.abs(top()-S.base);if(d>S.max){S.max=d;S.what=why+': top moved '+d;}};
  const loop=()=>{chk('frame');if(!S.stop)requestAnimationFrame(loop);};loop();
  document.addEventListener('scroll',()=>chk('scroll'),true);})()`;
const sampled = (page: Page) => js<{ max: number; what: string }>(page, '({max:__ns.max,what:__ns.what})');
const still = async (page: Page, step: string) => {
  const s = await sampled(page);
  expect(s, step).toEqual({ max: 0, what: '' });
};

async function ready(page: Page, w: World) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  await js(page, SAMPLER);
}

/** Focus every button in `sel` by keyboard (Tab) and from script (a plain focus(), which may scroll). */
async function focusAll(page: Page, sel: string, tabs = 6) {
  for (let k = 0; k < tabs; k++) await page.keyboard.press('Tab');
  await js(page, `document.querySelectorAll(${JSON.stringify(sel)}).forEach(b=>b.focus())`);
}

const bodies: [string, (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>][] = [];

bodies.push(['the page never scrolls: direct scrolls, a card parked below, toasts, dialogs, Spotlight, menus, Settings, the panel, minimize', async (page, errors, w) => {
  await ready(page, w);

  // straight at the roots, and a card parked below the window brought into view and focused
  await js(page, `[document.scrollingElement,document.body,app,surface,document.getElementById('side')].forEach(r=>{r.scrollTop=50;r.scrollLeft=50;})`);
  await js(page, `(c=>{c.tabIndex=0;c.style.cssText='position:absolute;left:20px;top:calc(100vh + 400px);width:200px;height:80px';document.body.appendChild(c);c.scrollIntoView();c.focus();c.remove();})(document.createElement('div'))`);
  await js(page, `(c=>{c.tabIndex=0;c.style.cssText='position:absolute;left:20px;top:calc(100% + 300px);width:200px;height:80px';surface.appendChild(c);c.scrollIntoView({block:'end'});c.focus();c.remove();})(document.createElement('div'))`);
  await page.waitForTimeout(100);
  await still(page, 'direct scrolls and a parked card');

  // toasts
  await js(page, "toast('A toast for the test',800)");
  await page.waitForTimeout(300);
  await still(page, 'toast');

  // a dialog: every button by Tab and from script, then Escape
  await js(page, "askChoice('A question for the test','Body text',[['a','First'],['b','Second'],['c','Third',true]]);0");
  await expect(page.locator('.dlg.on')).toHaveCount(1);
  await focusAll(page, '.dlg.on button');
  await page.locator('.dlg.on button').first().click();
  await expect(page.locator('.dlg.on')).toHaveCount(0);
  await still(page, 'dialog');

  // Spotlight
  await js(page, "spOpen('names')");
  await typeText(page, 'app');
  await focusAll(page, '.spot button', 4);
  await js(page, 'spClose(true)');
  await still(page, 'Spotlight');

  // the + menu, by click and arrows
  await page.locator('#new-btn').click();
  await expect(page.locator('.menu.on')).toHaveCount(1);
  for (let k = 0; k < 5; k++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await still(page, 'menu');

  // Settings
  await js(page, 'openPrefs()');
  await expect.poll(() => js<boolean>(page, '!!PF.el')).toBe(true);
  await focusAll(page, '.prefs.on button', 8);
  await js(page, 'closePrefs(true)');
  await still(page, 'Settings');

  // the cockpit panel: each tab by click
  await js(page, 'ckPanel(true)');
  await expect(page.locator('#ck-panel')).toHaveClass(/\bon\b/);
  for (const b of await page.locator('#ck-panel [data-ck=tab]').all()) await b.click();
  await focusAll(page, '#ck-panel button', 6);
  await js(page, 'ckPanel(false,true)');
  await still(page, 'cockpit panel');

  // minimize and restore, animated (sampled on every frame of them)
  const t = await js<number>(page, 'tiles.indexOf(newTerm())');
  await js(page, `minimize(tiles[${t}])`);
  await expect.poll(() => js<boolean>(page, `tiles[${t}].el.classList.contains('mz')`)).toBe(true);
  await js(page, `restore(tiles[${t}])`);
  await expect.poll(() => js<boolean>(page, `!tiles[${t}].mzA`)).toBe(true);
  await still(page, 'minimize and restore');
  expect(errors).toEqual([]);
}]);

bodies.push(['the page never scrolls while the answer tray is used by keyboard and by click', async (page, errors, w) => {
  test.setTimeout(120_000);
  await ready(page, w);
  await smallWindows(page);
  let a: string;
  if (w === 'app') {
    // a fake Claude Code that asks for permission after a prompt (the test types it)
    const log = path.join(await js<string>(page, 'E2E_ROOT'), '.helm-e2e', 'fake-scroll.jsonl');
    await js(page, `store.set('canvas-terminal-agent-cmd',${JSON.stringify(`$env:FAKE_CLAUDE_LOG='${log.replace(/'/g, "''")}'; node '${FAKE}'`)})`);
    await js(page, `openAgent(E2E_ROOT+'\\\\alpha',{cmd:CK.agentCmd()})`);
    a = "tiles.filter(t=>t.kind==='agent').at(-1)";
    await expect.poll(() => js<string>(page, `${a}.ag?.st`), { timeout: 30_000 }).toBe('idle');
    await js(page, `${a}.term.input('go\\r')`);
  } else {
    a = "tiles.filter(t=>t.kind==='agent')[0]";
    await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='agent').length"), { timeout: 15_000 }).toBe(1);
  }
  await expect.poll(() => js<string>(page, `${a}.ag?.st`), { timeout: 30_000 }).toBe('waiting');
  const tray = page.locator('section.tile.k-agent .ck-tray.on').first();
  await expect(tray).toBeVisible();
  await js(page, `bringToFront(${a})`);
  // the bar floats over the windows and may lie on the tray: out of the pointer's way
  await js(page, `strip.style.pointerEvents='none'`);
  // every tray button: focused from script (a plain focus()), by Playwright (scrolls into view if needed), hovered
  const n = await tray.locator('button').count();
  expect(n).toBeGreaterThan(1);
  for (let k = 0; k < n; k++) {
    const b = tray.locator('button').nth(k);
    await b.evaluate((e) => (e as HTMLElement).focus());
    await b.focus();
    await b.hover();
    await b.scrollIntoViewIfNeeded();
  }
  for (let k = 0; k < 6; k++) await page.keyboard.press('Tab');
  await still(page, 'answer tray, focused');
  // answer by click: that question goes (the agent goes on, or asks the next one)
  const asked = await js<string>(page, `JSON.stringify(${a}.ag.ask)`);
  await tray.locator('.ck-qk.pri, .ck-opt').first().click();
  await expect
    .poll(() => js<string>(page, `${a}.ag?.st==='waiting'?JSON.stringify(${a}.ag.ask):'answered'`), { timeout: 15_000 })
    .not.toBe(asked);
  await page.waitForTimeout(300);
  await still(page, 'answer tray, answered');
  expect(errors).toEqual([]);
}]);

test.describe('the page never scrolls (app)', { tag: ['@app', '@windows', '@dialogs', '@cockpit', '@search'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));
});

test.describe('the page never scrolls (demo)', { tag: ['@demo', '@windows', '@dialogs', '@cockpit', '@search'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
