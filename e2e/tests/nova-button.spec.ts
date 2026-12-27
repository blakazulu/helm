import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Round 43 A (mockups/round43/a-gather.html): hiding Nova AI gathers its dots into the NOVA AI button in the top bar
 * (quadratic curves, staggered, shrinking, about 1.25 s, a gold ring on the button as the last ones land); showing is
 * the reverse. The flight draws on a temporary .nova-fly canvas that exists only while it runs (NOVA.fly), and nothing
 * runs once it lands. Reduced motion: the same overlay, a fade only, no ring. Hiding keeps a talk going (its captions
 * move to .nova-capdock under the button). The start, the automation gate, the tour's hold and turning Nova AI off change
 * at once, with no flight. nova_settings (Nova AI's own tool) reads and changes its voice, personality, humor, captions,
 * shown or hidden and size, at once and with no approval (the wake word too: e2e/tests/nova-wake.spec.ts).
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string; choices?: string[]; needs_approval?: boolean };
const run = (page: Page, name: string, args: unknown) =>
  js<Answer>(page, `novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)})`);
const landed = (page: Page) => js<boolean>(page, '!NOVA.fly&&!document.querySelector(".nova-fly")');

async function shown(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  // the bar never floats (the user, 2026-12-14): a hide gathers into the hub, where a hidden Nova AI rests (nova-hub.spec.ts)
  await js(page, "closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();SET.nova=true;SET.novaCaps=true;novaShow(true);novaSetState('resting');true");
  await expect(page.locator('#nova')).toBeVisible();
  await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
}
async function putBack(page: Page) {
  if (page.isClosed()) return;
  await js(
    page,
    "if(NOVA.demo)novaDemo();SET.nova=true;SET.novaCaps=true;NOVA.want=NOVA_SIZE;" +
      "NOVA.sig=(SET.nova!==false)+'|'+(SET.novaShow!==false);NOVA.auto=true;novaApply();novaFlyEnd();true",
  );
  await expect(page.locator('#nova')).toBeHidden();
}

bodies.push(['a hide gathers the dots into the hub on a temporary canvas, rings it, then she rests there; a show is the reverse', async (page, errors) => {
  await shown(page);
  // the bar never floats (the user, 2026-12-14): the gather lands in the hub (novaRingEl), where she rests
  await js(
    page,
    "window.__land=0;window.__ring=novaRingEl();window.__mo=new MutationObserver(()=>{if(__ring.classList.contains('land'))__land++});__mo.observe(__ring,{attributes:true,attributeFilter:['class']});true",
  );
  try {
    await js(page, 'novaShow(false);true');
    // hidden at once (the key's state), the flight on its own canvas over the board, under the top bar
    expect(await js<boolean>(page, 'novaVisible()')).toBe(false);
    expect(await js<boolean>(page, '!!NOVA.fly&&NOVA.fly.goal===0')).toBe(true);
    const cv = await js<{ n: number; z: string; pe: string; inBody: boolean }>(
      page,
      "(()=>{const c=document.querySelectorAll('.nova-fly');const s=c[0]&&getComputedStyle(c[0]);return{n:c.length,z:s?.zIndex,pe:s?.pointerEvents,inBody:c[0]?.parentNode===document.body}})()",
    );
    expect(cv).toEqual({ n: 1, z: '23', pe: 'none', inBody: true });
    // about 1.25 s, then the canvas is gone and the loop stops
    const t0 = Date.now();
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    expect(Date.now() - t0).toBeGreaterThan(700);
    await expect.poll(() => js<number>(page, '__land')).toBeGreaterThan(0);
    // at rest in the hub: her canvases in the hub button, #nova hidden
    await expect.poll(() => js<string>(page, 'novaHubState()')).toBe('hub');
    expect(await js<boolean>(page, 'NOVA.cv.parentNode===HUB.core&&NOVA.el.hidden')).toBe(true);
    // the log names the flight, never what is on screen
    expect(await js<boolean>(page, '/flight/.test(log.text())')).toBe(true);
    // showing flies out of the button: Nova AI is there at once, its own canvases wait for the dots
    await js(page, 'novaShow(true);true');
    expect(await js<boolean>(page, "novaVisible()&&!!NOVA.fly&&NOVA.fly.goal===1&&NOVA.el.classList.contains('fly')")).toBe(true);
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    expect(await js<boolean>(page, "NOVA.el.classList.contains('fly')")).toBe(false);
    // reversed mid-flight: the same flight turns back, one canvas only
    await js(page, 'novaShow(false);true');
    await page.waitForTimeout(300);
    await js(page, 'novaShow(true);true');
    expect(await js<number>(page, "document.querySelectorAll('.nova-fly').length")).toBe(1);
    expect(await js<number>(page, 'NOVA.fly.goal')).toBe(1);
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    expect(await js<boolean>(page, 'novaVisible()')).toBe(true);
  } finally {
    await js(page, 'window.__mo?.disconnect();true');
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the Settings switch flies the same way; the automation gate, the tour hold and turning Nova AI off do not fly', async (page, errors) => {
  await shown(page);
  try {
    // the switch is in the "On the board" group and waits for Apply like every Nova AI pick
    await js(page, "NOVA.edit={};PF.last='nova';openPrefs();novaFoldGo('board');true");
    const sw = page.locator('.prefs [data-sw=novaShow]');
    const apply = page.locator('.prefs [data-act=nova-apply]');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(await js<boolean>(page, '!NOVA.fly&&novaVisible()'), 'nothing flies before Apply').toBe(true);
    await apply.click();
    await expect.poll(() => js<boolean>(page, '!!NOVA.fly'), { timeout: 5_000 }).toBe(true);
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    await sw.click();
    await apply.click();
    await expect.poll(() => js<boolean>(page, '!!NOVA.fly&&novaVisible()'), { timeout: 5_000 }).toBe(true);
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
  } finally {
    await js(page, 'novaDiscard();closePrefs(true);true');
  }
  // turning Nova AI off: gone at once
  await js(page, 'SET.nova=false;applySettings(true);true');
  try {
    expect(await js<boolean>(page, "!NOVA.fly&&NOVA.el.hidden&&NOVA.btn.hidden")).toBe(true);
  } finally {
    await js(page, 'SET.nova=true;applySettings(true);true');
  }
  await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
  // the tour's hold shows and hides at once
  await js(page, 'novaShow(false);novaFlyEnd();true');
  await js(page, 'novaHold(true);true');
  try {
    expect(await js<boolean>(page, 'novaVisible()&&!NOVA.fly')).toBe(true);
  } finally {
    await js(page, 'novaHold(false);true');
  }
  expect(await js<boolean>(page, '!novaVisible()&&!NOVA.fly')).toBe(true);
  // the automation gate: at once
  await shown(page);
  await putBack(page);
  expect(await js<boolean>(page, '!NOVA.fly')).toBe(true);
  expect(errors).toEqual([]);
}]);

bodies.push(['Nova going out of view ends a flight at once', async (page, errors) => {
  await shown(page);
  await js(page, 'novaShow(false);true');
  expect(await js<boolean>(page, '!!NOVA.fly')).toBe(true);
  await js(page, "Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));true");
  try {
    expect(await landed(page)).toBe(true);
    expect(await js<boolean>(page, 'novaVisible()')).toBe(false);
  } finally {
    await js(page, "delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));true");
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['nova_settings answers the settings and changes only what was asked, at once, with no approval', async (page, errors, w) => {
  await shown(page);
  const before = await js<{ voice: string; persona: string; humor: number }>(page, '({...novaPrefs()})');
  try {
    // the catalog has it, with the voices and their genders; never a key
    const decl = await js<{ description: string; parameters: { properties: Record<string, unknown> } }>(
      page,
      "novaTools().find(t=>t.name==='nova_settings')",
    );
    expect(decl.description).toMatch(/female: .*Kore/);
    expect(Object.keys(decl.parameters.properties).sort()).toEqual(['captions', 'humor', 'persona', 'shown', 'size', 'voice', 'wake']);
    expect(JSON.stringify(decl)).not.toMatch(/api.?key/i);
    // no arguments: what it is now
    const now = await run(page, 'nova_settings', {});
    expect(now.ok).toBe(true);
    expect(now.said).toMatch(/^Voice \w+ \((female|male|neutral)\), personality \w+, humor [a-z ]+, captions on, Nova AI shown, size \d+ px(, wake word (on|off))?\.$/);
    // several at once
    const r = await run(page, 'nova_settings', { voice: 'Kore', persona: 'coach', humor: 'plenty', captions: false, size: 'smallest' });
    expect(r.needs_approval).toBeUndefined();
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.said).toMatch(/^Voice Kore, /);
    expect(r.said).toContain('personality Coach');
    expect(r.said).toContain('captions off');
    expect(r.said).toContain('size 420 px');
    const p = await js<{ voice: string; persona: string; humor: number }>(page, 'novaPrefs()');
    expect([p.voice, p.persona, p.humor]).toEqual(['kore', 'coach', 2]);
    expect(await js(page, 'SET.novaCaps')).toBe(false);
    expect(await js<boolean>(page, "NOVA.cap.classList.contains('nocap')")).toBe(true);
    expect(await js(page, 'Math.round(NOVA.want)')).toBe(420);
    // the same again: nothing changes
    expect((await run(page, 'nova_settings', { voice: 'kore', captions: 'off' })).said).toBe('Already so.');
    // bad words are refused and change nothing
    expect((await run(page, 'nova_settings', { voice: 'Bobby', captions: true })).error).toMatch(/no voice called/);
    expect(await js(page, 'SET.novaCaps')).toBe(false);
    expect((await run(page, 'nova_settings', { persona: 'pirate' })).error).toMatch(/straight, wisecracker/);
    expect((await run(page, 'nova_settings', { size: 'huge' })).error).toMatch(/bigger, smaller/);
    // hiding itself: the dots fly, the talk would go on
    const h = await run(page, 'nova_settings', { shown: false });
    expect(h.said).toBe('Hidden.');
    expect(await js<boolean>(page, '!novaVisible()&&!!NOVA.fly')).toBe(true);
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    expect((await run(page, 'nova_settings', { shown: true, captions: true, size: 'default' })).ok).toBe(true);
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    expect(await js<boolean>(page, 'novaVisible()&&SET.novaCaps===true&&Math.round(NOVA.want)===NOVA_SIZE')).toBe(true);
    // nova_action can show and hide Nova AI too now
    expect(await js<boolean>(page, "!NOVA_SKIP['app.nova']&&novaActable('app.nova')")).toBe(true);
    // the log has the settings' names, never a voice or a personality
    const txt = await js<string>(page, 'log.text()');
    const lines = txt.split('\n').filter((l) => /settings/.test(l) && /changed/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    expect(/kore|coach|plenty/i.test(lines.join('\n'))).toBe(false);
    if (w === 'app') {
      // saved where Settings saves them: Rust has the pick
      await expect.poll(() => js<string>(page, 'NOVA.prefsState'), { timeout: 5_000 }).toBe('read');
    }
  } finally {
    await js(page, `novaSet(${JSON.stringify({ voice: before.voice, persona: before.persona, humor: before.humor })});SET.novaCaps=true;applySettings(true);true`);
    if (w === 'app') await js(page, 'novaPrefsFlush().then(()=>true)');
  }
  expect(errors).toEqual([]);
}]);

/** The open menu's items: label, key hint or check mark, and the checked state a screen reader hears. */
const menuItems = (page: Page) =>
  js<{ nm: string; sub: string; role: string; checked: string | null }[]>(
    page,
    "[...document.querySelectorAll('.menu.on .mi')].map(b=>({nm:b.querySelector('.nm').textContent,sub:b.querySelector('.sub')?.textContent??'',role:b.getAttribute('role'),checked:b.getAttribute('aria-checked')}))",
  );
const item = (page: Page, nm: string) => page.locator('.menu.on .mi').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${nm}$`) }) });

bodies.push(["a right-click on Nova AI or on NOVA AI opens Nova AI's menu: talk, hide or show, captions, wake word, settings", async (page, errors) => {
  await shown(page);
  // the demo's talk stands in for a talk; in the app no talk starts here (the item is checked by its label only)
  await js(page, 'window.__ob=novaBtnClick;window.__talks=[];novaBtnClick=v=>{__talks.push(v)};true');
  try {
    // on Nova AI (only its round middle takes the mouse)
    const hit = await js<{ x: number; y: number }>(page, '(()=>{const r=NOVA.hit.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()');
    await page.mouse.click(hit.x, hit.y, { button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await js(page, 'menu.dataset.from')).toBe('nova-nova');
    // nothing else happened: no drag, no talk
    expect(await js(page, '__talks')).toEqual([]);
    const its = await menuItems(page);
    const keyOf = (id: string) => js<string>(page, `hkSub(${JSON.stringify(id)})`);
    expect(its[0]).toMatchObject({ nm: 'Start a talk', sub: await keyOf('nova.talk') });
    expect(its[1]).toMatchObject({ nm: 'Minimize', sub: await keyOf('app.nova') });
    expect(its[2]).toMatchObject({ nm: 'Show what you and Nova AI say', sub: '✓', role: 'menuitemcheckbox', checked: 'true' });
    // the wake word shows only in the app with its model installed (the sandbox and the demo have none)
    const wake = await js<boolean>(page, 'IN_TAURI&&NWK.known&&NWK.installed');
    expect(its.some((i) => i.nm === 'Wake on Hey Nova')).toBe(wake);
    expect(its[its.length - 1].nm).toBe('Nova AI settings');
    // the keyboard: the first item has the focus, as in every menu
    expect(await js(page, "document.activeElement?.querySelector('.nm')?.textContent")).toBe('Start a talk');
    // the captions item toggles the setting and the menu closes
    await item(page, 'Show what you and Nova AI say').click();
    await expect(page.locator('.menu.on')).toHaveCount(0);
    expect(await js(page, 'SET.novaCaps')).toBe(false);
    expect(await js<boolean>(page, "NOVA.cap.classList.contains('nocap')")).toBe(true);
    await page.mouse.click(hit.x, hit.y, { button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    expect((await menuItems(page))[2]).toMatchObject({ sub: '', checked: 'false' });
    // Start a talk is a click on NOVA AI from the menu
    await item(page, 'Start a talk').click();
    expect(await js(page, '__talks')).toEqual(['menu']);
    // on NOVA AI: the same menu
    await page.locator('#nova-ai').click({ button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await js(page, 'menu.dataset.from')).toBe('nova-btn');
    expect((await menuItems(page)).map((i) => i.nm).slice(0, 3)).toEqual(['Start a talk', 'Minimize', 'Show what you and Nova AI say']);
    // Minimize rests her; on NOVA AI the item then reads Break NOVA out, and brings her back
    await item(page, 'Minimize').click();
    expect(await js<boolean>(page, 'novaVisible()')).toBe(false);
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    await page.locator('#nova-ai').click({ button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    expect((await menuItems(page))[1].nm).toBe('Break NOVA out');
    await item(page, 'Break NOVA out').click();
    expect(await js<boolean>(page, 'novaVisible()')).toBe(true);
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    // the menu key on the focused NOVA AI opens it under the button
    await js(page, "NOVA.btn.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:0,clientY:0}));true");
    await expect(page.locator('.menu.on')).toBeVisible();
    const placed = await js<boolean>(page, "(()=>{const m=document.querySelector('.menu.on').getBoundingClientRect(),b=NOVA.btn.getBoundingClientRect();return m.top>=b.bottom-1})()");
    expect(placed).toBe(true);
    // a talk running: the first item ends it
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu.on')).toHaveCount(0);
    // (only the label is read: no talk runs)
    await js(page, 'NOVA.live=true;true');
    await page.locator('#nova-ai').click({ button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    expect((await menuItems(page))[0].nm).toBe('End the talk');
    // Nova AI settings opens Settings > Nova AI
    await item(page, 'Nova AI settings').click();
    await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova AI');
    // no dashes or emojis in it
    expect(its.map((i) => i.nm).join(' ')).not.toMatch(/[–—\u{1F300}-\u{1FAFF}]/u);
  } finally {
    await js(page, "novaBtnClick=window.__ob;delete window.__ob;NOVA.live=false;closeMenu(true);closePrefs(true);SET.novaCaps=true;applySettings(true);true");
  }
  expect(errors).toEqual([]);
}]);

test.describe('NOVA AI and the gather (app)', { tag: ['@app', '@nova'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => putBack(app.page));
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));

  test('a running talk hears a new voice from its next reply: the page asks Rust to restyle it', async ({ app }) => {
    const { page } = app;
    await shown(page);
    await expect.poll(() => js<string>(page, '(novaPrefsRead(),NOVA.prefsState)'), { timeout: 5_000 }).toBe('read');
    const before = await js<string>(page, 'novaPrefs().voice');
    await js(page, "window.__rs=0;window.__nr=desktop.nova.novaRestyle;desktop.nova.novaRestyle=()=>{__rs++;return __nr()};true");
    try {
      // not live: saved, nothing to restyle
      await run(page, 'nova_settings', { voice: before === 'kore' ? 'Puck' : 'Kore' });
      await js(page, 'novaPrefsFlush().then(()=>true)');
      expect(await js<number>(page, '__rs')).toBe(0);
      // Settings > Nova AI open with a draft (round 44 A): Nova AI's own change is in use at once, the user's touched field stays
      // in the draft, the untouched voice follows
      await js(page, "openPrefs();pfShow('nova',false);novaEdit('humor',novaPrefs().humor===3?0:3);true");
      await run(page, 'nova_settings', { voice: 'Leda' });
      await js(page, 'novaPrefsFlush().then(()=>true)');
      expect(await js(page, 'novaChanged()')).toEqual(['humor']);
      expect(await js(page, 'novaDraft().voice')).toBe('leda');
      await expect(page.locator('.prefs [data-nv-v=leda]')).toHaveClass(/\buse\b/);
      // a close the user did not make with Settings' own close keeps the draft (round 44 A review)
      await js(page, 'closePrefs(true);true');
      expect(await js(page, 'novaChanged()')).toEqual(['humor']);
      await js(page, 'novaDiscard();true');
      expect(await js(page, 'novaChanged()')).toEqual([]);
      // live: the save asks for a restyle (no session runs in Rust here, so it answers false)
      await js(page, 'NOVA.live=true;true');
      const r = await run(page, 'nova_settings', { voice: 'Charon' });
      expect(r.said).toContain('from your next reply');
      await js(page, 'novaPrefsFlush().then(()=>true)');
      await expect.poll(() => js<number>(page, '__rs')).toBe(1);
      expect(await js<boolean>(page, '__nr()')).toBe(false);
    } finally {
      await js(page, `NOVA.live=false;desktop.nova.novaRestyle=window.__nr;novaSet({voice:${JSON.stringify(before)}});novaPrefsFlush().then(()=>true)`);
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('NOVA AI and the gather (demo)', { tag: ['@demo', '@nova'] }, () => {
  test.afterEach(async ({ preview }) => putBack(preview.page));
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('a click on NOVA AI plays the demo talk with Nova AI at rest in the hub: she rises with her captions, and it stops', async ({ preview }) => {
    const { page } = preview;
    await shown(page);
    await js(page, 'novaShow(false);true');
    await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
    await page.locator('#nova-ai').click();
    await expect(page.locator('#nova-ai.on')).toBeVisible();
    await expect(page.locator('#nova-ai')).toHaveAttribute('aria-pressed', 'true');
    // the bar never floats (the user, 2026-12-14): a talk rises her out of the hub (nova-hub-rise.spec.ts)
    await expect.poll(() => js<string>(page, 'NOVA.fly?"fly":novaHubState()'), { timeout: 5_000 }).toBe('risen');
    await expect(page.locator('#nova .nova-cap.on .nova-you:not(.off)')).toContainText('Hey Nova', { timeout: 10_000 });
    // the swarm never turns red: it keeps its colors
    expect(await js<boolean>(page, "!NOVA.el.classList.contains('on')&&getComputedStyle(NOVA.el).filter==='none'")).toBe(true);
    await page.locator('#nova-ai').click();
    await expect(page.locator('#nova-ai.on')).toHaveCount(0);
    expect(await js<boolean>(page, '!NOVA.demo')).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('reduced motion: the hide and show fade in place, no ring', async ({ preview }) => {
    const { page } = preview;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await shown(page);
      await js(page, "window.__land=0;window.__mo=new MutationObserver(()=>{if(NOVA.btn.classList.contains('land'))__land++});__mo.observe(NOVA.btn,{attributes:true,attributeFilter:['class']});true");
      await js(page, 'novaShow(false);true');
      expect(await js<boolean>(page, '!!NOVA.fly')).toBe(true);
      await expect.poll(() => landed(page), { timeout: 5_000 }).toBe(true);
      expect(await js<number>(page, '__land')).toBe(0);
      // the mic dot does not pulse
      await js(page, 'novaMic(true);true');
      expect(await js<string>(page, "getComputedStyle(NOVA.btn.querySelector('i')).animationName")).toBe('none');
      await js(page, 'novaMic(false);window.__mo.disconnect();true');
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
    expect(preview.consoleErrors).toEqual([]);
  });
});
