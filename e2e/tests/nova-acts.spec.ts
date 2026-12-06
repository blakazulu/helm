import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova acts (the bridge and helm_action). The page owns the tool catalog (novaTools(), sent with nova_start) and runs
 * each call (novaRunTool, which these tests call directly, as Rust's 'tool' event does). helm_action runs one of Helm's
 * own actions by its KEYS id, through the same HK_RUN entry the keys use; a toast the action shows meanwhile (no window
 * in front) is the error Nova says; an action that asks first leaves its question up. Every KEYS id is runnable or in
 * NOVA_SKIP with a reason. In the app, a session with a key starting "ok-tool-" plays the sandbox's tool exchange:
 * Gemini calls helm_action win.grid, the page runs it, its answer goes back through nova_tool_result, and Nova says
 * "Done.".
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string; choices?: string[] };
const run = (page: Page, name: string, args: unknown) =>
  js<Answer>(page, `novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)})`);

async function ready(page: Page, w: World) {
  await expect.poll(() => js<boolean>(page, 'REAL===IN_TAURI&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  // Claude windows run a plain shell in the app
  if (w === 'app') await js(page, 'makeAgent=(c,co,r,sh,cmd,res,env)=>makeSession(c,co,r,sh,env)');
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);true');
}
/** At least two windows on the board (not minimized), of different sizes. */
async function twoWindows(page: Page) {
  await js(page, "while(tiles.filter(t=>hkLive(t)&&!t.mz&&t.kind!=='watch').length<2)newTerm();true");
  await js(
    page,
    "(()=>{const ts=tiles.filter(t=>hkLive(t)&&!t.mz&&t.kind!=='watch');[[420,300],[700,460]].forEach(([w,h],i)=>{const t=ts[i];t.w=w;t.h=h;t.el.style.width=w+'px';t.el.style.height=h+'px';});return true})()",
  );
}
const sizes = (page: Page) => js<number[][]>(page, "tiles.filter(t=>hkLive(t)&&!t.mz&&t.kind!=='watch'&&!t.corner).map(t=>[t.w,t.h])");

bodies.push(['the catalog: helm_action lists the runnable actions by id and label, never a skipped one', async (page, errors, w) => {
  await ready(page, w);
  const tools = await js<{ name: string; description: string; parameters?: any }[]>(page, 'novaTools()');
  const act = tools.find((t) => t.name === 'helm_action')!;
  expect(act).toBeTruthy();
  expect(act.description).toContain('\nwin.grid: Arrange: grid');
  expect(act.description).toContain('\napp.settings: Open Settings');
  expect(act.description).not.toContain('term.copy');
  expect(act.description).not.toContain('agent.answer');
  expect(act.description).not.toContain('side.purge');
  // the actions that would end the talk unanswered: hiding Nova, the tour (its Nova step holds Nova)
  expect(act.description).not.toContain('app.nova');
  expect(act.description).not.toContain('app.tour');
  // the app-only actions only where they run
  if (w === 'app') expect(act.description).toContain('\nfile.app: ');
  else expect(act.description).not.toContain('file.app');
  expect(act.parameters.required).toEqual(['id']);
  expect(act.parameters.properties.id.type).toBe('string');
  // compact: the whole catalog stays far under Rust's 32 KB cap
  expect(JSON.stringify(tools).length).toBeLessThan(16_000);
  // no dashes Helm's UI text never uses
  expect(new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']').test(JSON.stringify(tools))).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['every KEYS id is runnable by helm_action or in NOVA_SKIP with a reason', async (page, errors, w) => {
  await ready(page, w);
  const neither = await js<string[]>(page, 'KEYS.flatMap(g=>g.items).map(it=>it.id).filter(id=>!novaActable(id)&&!NOVA_SKIP[id])');
  expect(neither, 'new KEYS ids need an HK_RUN entry or a NOVA_SKIP reason').toEqual([]);
  const stray = await js<string[]>(page, 'Object.keys(NOVA_SKIP).filter(id=>!hkItem(id))');
  expect(stray, 'NOVA_SKIP names only KEYS ids').toEqual([]);
  const noReason = await js<string[]>(page, "Object.entries(NOVA_SKIP).filter(([,r])=>typeof r!=='string'||r.length<5).map(([id])=>id)");
  expect(noReason).toEqual([]);
  // the actions the plan names are runnable
  for (const id of ['app.settings', 'app.shortcuts', 'app.control', 'app.sidebar', 'app.bigger', 'app.smaller', 'app.size0',
    'win.fill', 'win.layouts', 'search.names', 'search.content', 'agent.panel', 'agent.next', 'claude.open', 'claude.close', 'win.grid'])
    expect(await js<boolean>(page, `novaActable(${JSON.stringify(id)})`), id).toBe(true);
  expect(errors).toEqual([]);
}]);

bodies.push(['helm_action win.grid arranges the windows in a grid', async (page, errors, w) => {
  await ready(page, w);
  await twoWindows(page);
  expect(new Set((await sizes(page)).map((s) => s.join('x'))).size).toBeGreaterThan(1);
  expect(await run(page, 'helm_action', { id: 'win.grid' })).toEqual({ ok: true });
  // one cell size for every window: the grid's
  expect(new Set((await sizes(page)).map((s) => s.join('x'))).size).toBe(1);
  expect(errors).toEqual([]);
}]);

bodies.push(['a skipped, an unknown or a missing id is an error, and nothing runs', async (page, errors, w) => {
  await ready(page, w);
  await js(page, 'window.__run={...HK_RUN};window.__hits=[];for(const k in HK_RUN)HK_RUN[k]=()=>window.__hits.push(k)');
  try {
    for (const args of [{ id: 'term.copy' }, { id: 'nope' }, {}, { id: 'nova.talk' }, { id: 'agent.answer' }, { id: 42 }]) {
      const r = await run(page, 'helm_action', args);
      expect(r.error, JSON.stringify(args)).toBeTruthy();
      expect(r.ok).toBeUndefined();
    }
    expect((await run(page, 'helm_action', { id: 'term.copy' })).error).toContain('a key inside a terminal');
    // win.jump needs its number
    expect((await run(page, 'helm_action', { id: 'win.jump' })).error).toBe('Say which window, 1 to 9.');
    expect((await run(page, 'helm_action', { id: 'win.jump', n: 12 })).error).toBe('Say which window, 1 to 9.');
    expect(await js<string[]>(page, 'window.__hits')).toEqual([]);
    // a tool Nova does not have, and one that throws: still an answer, never a throw
    expect((await run(page, 'no_such_tool', {})).error).toBeTruthy();
    await js(page, "NOVA_TOOLS.__boom={decl:{name:'__boom'},run:()=>{throw new Error('boom')}};true");
    expect((await run(page, '__boom', {})).error).toContain('boom');
  } finally {
    await js(page, 'delete NOVA_TOOLS.__boom;Object.assign(HK_RUN,window.__run);true');
  }
  // the log has the tool and ok, never the arguments
  await run(page, 'helm_action', { id: 'zz-private-zz' });
  expect(await js<boolean>(page, "log.text().includes('zz-private-zz')")).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['a toast is the error: win.close with no window in front', async (page, errors, w) => {
  await ready(page, w);
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  expect(await run(page, 'helm_action', { id: 'win.close' })).toEqual({ error: 'No window in front' });
  expect(await run(page, 'helm_action', { id: 'win.foldall' })).toEqual({ error: 'No windows' });
  // a window again for the next tests
  await js(page, 'newTerm();true');
  expect(errors).toEqual([]);
}]);

bodies.push(['an action that asks first leaves its question up: Nova never answers it', async (page, errors, w, sandbox) => {
  await ready(page, w);
  const file = w === 'app' ? path.join(sandbox!, 'alpha', 'README.md') : await js<string>(page, "dfull(Object.keys(FILES).find(k=>k.endsWith('.md')))");
  await js(page, `(()=>{const t=openFileTile(${JSON.stringify(file)});window.__ft=t;bringToFront(t);return true})()`);
  await expect.poll(() => js<boolean>(page, '!!window.__ft.view')).toBe(true);
  await js(page, 'window.__ft.view.dirty=true;true');
  const r = await run(page, 'helm_action', { id: 'win.close' });
  expect(r.ok).toBe(true);
  expect(r.said).toContain('asks first');
  expect(await js<boolean>(page, 'dialogOpen')).toBe(true);
  // while the question is up nothing else runs
  expect((await run(page, 'helm_action', { id: 'win.grid' })).error).toContain('Answer it first');
  await page.keyboard.press('Escape');
  await expect.poll(() => js<boolean>(page, 'dialogOpen')).toBe(false);
  expect(await js<boolean>(page, 'tiles.includes(window.__ft)')).toBe(true);
  await js(page, 'window.__ft.view.dirty=false;closeTile(window.__ft);delete window.__ft;true');
  expect(errors).toEqual([]);
}]);

bodies.push(['input-free actions run as from their keys: Settings, the text size, the sidebar, search, the cockpit', async (page, errors, w) => {
  await ready(page, w);
  expect(await run(page, 'helm_action', { id: 'app.settings' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!!PF.el')).toBe(true);
  await js(page, 'closePrefs(true);true');
  const size = await js<number>(page, 'SET.size');
  try {
    const r = await run(page, 'helm_action', { id: 'app.bigger' });
    expect(r).toEqual({ ok: true, said: `Text size ${Math.min(24, size + 1)} pixels` });
    expect(await js<number>(page, 'SET.size')).toBe(Math.min(24, size + 1));
  } finally {
    await js(page, `setSize(${size});true`);
  }
  const folded = await js<boolean>(page, 'SIDE.collapsed');
  expect(await run(page, 'helm_action', { id: 'app.sidebar' })).toEqual({ ok: true });
  await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(!folded);
  await run(page, 'helm_action', { id: 'app.sidebar' });
  await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(folded);
  expect(await run(page, 'helm_action', { id: 'search.names' })).toEqual({ ok: true });
  expect(await js<string>(page, "SP.open&&SP.mode")).toBe('names');
  expect(await run(page, 'helm_action', { id: 'search.close' })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'SP.open')).toBe(false);
  const panel = await js<boolean>(page, '!!CK.panel');
  expect(await run(page, 'helm_action', { id: 'agent.panel' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!!CK.panel')).toBe(!panel);
  await run(page, 'helm_action', { id: 'agent.panel' });
  // the Claude list's close is fine when it is not open; its open says why it cannot
  expect(await run(page, 'helm_action', { id: 'claude.close' })).toEqual({ ok: true });
  expect(await run(page, 'helm_action', { id: 'claude.open' })).toEqual({ error: 'The Claude list is not open' });
  // the bar's menu opens without a pointer
  expect(await run(page, 'helm_action', { id: 'win.layouts' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!!menu')).toBe(true);
  await js(page, 'closeMenu(true);true');
  expect(errors).toEqual([]);
}]);

test.describe('Nova acts (app)', { tag: ['@app', '@nova', '@hotkeys'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));

  test('a tool call from the session reaches the page and its answer goes back (the sandbox tool exchange)', async ({ app }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await ready(page, 'app');
    await twoWindows(page);
    await js(page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');
    await js(page, "desktop.helm.novaKeyAdd('Tools','ok-tool-1').then(()=>true)");
    await js(page, "SET.nova=true;novaShow(true);novaSetState('resting');true");
    await expect(page.locator('#nova')).toBeVisible();
    await js(page, "window.__ev=[];if(!window.__ne){window.__ne=novaEvent;novaEvent=(id,m)=>{if(m&&m.t!=='level')__ev.push(m);return __ne(id,m)};}true");
    try {
      await js(page, 'novaOnTalk();true');
      const ended = () => js<string | null>(page, "(__ev.find(e=>e.t==='ended')||{}).reason??null");
      await expect.poll(ended, { timeout: 30_000 }).toBe('quiet');
      const ev = await js<{ t: string; s?: string; name?: string; args?: any; id?: string; text?: string; done?: boolean }[]>(page, '__ev');
      const call = ev.find((e) => e.t === 'tool')!;
      expect(call).toBeTruthy();
      expect(call.name).toBe('helm_action');
      expect(call.args).toEqual({ id: 'win.grid' });
      expect(ev.filter((e) => e.t === 'state').map((e) => e.s)).toContain('working');
      // the page ran it: the grid
      expect(new Set((await sizes(page)).map((s) => s.join('x'))).size).toBe(1);
      // the answer reached the fake Gemini: it said "Done."
      expect(ev.some((e) => e.t === 'said' && e.done && e.text === 'Done.')).toBe(true);
      expect(ev.some((e) => e.t === 'toolcancel')).toBe(false);
      // the log has the tool's word, never its arguments
      expect(await js<boolean>(page, "log.text().includes('win.grid')")).toBe(false);
    } finally {
      await js(page, 'if(window.__ne){novaEvent=window.__ne;delete window.__ne;}if(NOVA.live)novaStop();true');
      await expect.poll(() => js<boolean>(page, 'NOVA.live'), { timeout: 15_000 }).toBe(false);
      await js(page, 'desktop.helm.novaKeys().then(l=>Promise.all(l.map(k=>desktop.helm.novaKeyRemove(k.id)))).then(()=>true)');
      await js(page, "NOVA.auto=true;novaApply();store.set(NOVA_KEY,null);true");
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('a tool event after the page let its session go is still answered', async ({ app }) => {
    const { page } = app;
    await ready(page, 'app');
    // the answer goes to nova_tool_result, which says no session took it
    await js(page, "window.__sent=[];window.__tr=desktop.helm.novaToolResult;desktop.helm.novaToolResult=(id,r)=>{__sent.push([id,r]);return window.__tr(id,r)};true");
    try {
      await js(page, "novaEvent(NOVA.sess+100,{t:'tool',id:'77',name:'helm_action',args:{id:'win.grid'}});true");
      await expect.poll(() => js<unknown[]>(page, '__sent')).toEqual([['77', { error: 'Nova stopped.' }]]);
    } finally {
      await js(page, 'desktop.helm.novaToolResult=window.__tr;delete window.__tr;true');
    }
    expect(await js<boolean>(page, "desktop.helm.novaToolResult('78',{ok:true})")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova acts (demo)', { tag: ['@demo', '@nova', '@hotkeys'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('an app-only action answers that it needs the app', async ({ preview }) => {
    const { page } = preview;
    await ready(page, 'demo');
    expect(await run(page, 'helm_action', { id: 'file.app' })).toEqual({ error: 'Only in the Helm app.' });
    expect(preview.consoleErrors).toEqual([]);
  });
});
