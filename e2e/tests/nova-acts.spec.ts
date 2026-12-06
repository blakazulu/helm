import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { REPO } from '../fixtures/paths';
import { takeFromRecycleBin } from '../fixtures/recycle';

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
/** Heard events as Rust sends them to the page ([text, done, new, turn]: `new` and a turn number when the user's
 * voice proved a new turn after the last tool answer). */
const heard = (page: Page, evs: [string, boolean, boolean, number?][]) =>
  js(page, `for(const [text,done,nw,turn] of ${JSON.stringify(evs)})novaHeard({t:'heard',text,done,new:nw,turn:turn??0});true`);
/** The user says `text` in a new turn (the next number, as Rust gives it); answers that turn. */
const say = (page: Page, text: string) =>
  js<number>(page, `(()=>{const n=NOVA_HEARD.last+1;for(const done of [false,true])novaHeard({t:'heard',text:${JSON.stringify(text)},done,new:true,turn:n});return n})()`);

async function ready(page: Page, w: World) {
  await expect.poll(() => js<boolean>(page, 'REAL===IN_TAURI&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  // Claude windows run a plain shell in the app (the real one is kept for the Claude tools' tests)
  if (w === 'app')
    await js(page, 'if(!makeAgent.plain)window.__realAgent=makeAgent;makeAgent=(c,co,r,sh,cmd,res,env)=>makeSession(c,co,r,sh,env);makeAgent.plain=true;true');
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
  // labels the model can act on, and win.max once (win.fill is the same action)
  expect(act.description).toContain('\nship.open: Open Ship: commit, push and merge');
  expect(act.description).toContain('\nside.focus-list: Show the sidebar file list');
  expect(act.description).toContain('\napp.drift: Start or stop Drift, a game');
  expect(act.description).toContain('\nwin.max: ');
  expect(act.description).not.toContain('win.fill');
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
    'win.max', 'win.layouts', 'search.names', 'search.content', 'agent.panel', 'agent.next', 'claude.open', 'claude.close', 'win.grid'])
    expect(await js<boolean>(page, `novaActable(${JSON.stringify(id)})`), id).toBe(true);
  expect(await js<boolean>(page, "novaActable('win.fill')")).toBe(false);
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
  // a toggle says where it left things
  const folded = await js<boolean>(page, 'SIDE.collapsed');
  expect(await run(page, 'helm_action', { id: 'app.sidebar' })).toEqual({ ok: true, said: folded ? 'The sidebar is shown.' : 'The sidebar is folded.' });
  await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(!folded);
  expect(await run(page, 'helm_action', { id: 'app.sidebar' })).toEqual({ ok: true, said: folded ? 'The sidebar is folded.' : 'The sidebar is shown.' });
  await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(folded);
  // an action that would do nothing says why: the search bar never opens over Settings
  await js(page, "openPrefs('settings',true);true");
  const over = await run(page, 'helm_action', { id: 'search.names' });
  expect(over.ok).toBeUndefined();
  expect(over.error).toContain('Settings is open');
  expect(await js<boolean>(page, 'SP.open')).toBe(false);
  await js(page, 'closePrefs(true);true');
  expect(await run(page, 'helm_action', { id: 'search.names' })).toEqual({ ok: true });
  expect(await js<string>(page, "SP.open&&SP.mode")).toBe('names');
  expect(await run(page, 'helm_action', { id: 'search.close' })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'SP.open')).toBe(false);
  const panel = await js<boolean>(page, '!!CK.panel');
  expect(await run(page, 'helm_action', { id: 'agent.panel' })).toEqual({ ok: true, said: panel ? 'The agent panel is closed.' : 'The agent panel is open.' });
  expect(await js<boolean>(page, '!!CK.panel')).toBe(!panel);
  expect((await run(page, 'helm_action', { id: 'agent.panel' })).said).toBe(panel ? 'The agent panel is open.' : 'The agent panel is closed.');
  // the Claude list's close is fine when it is not open; its open says why it cannot
  expect(await run(page, 'helm_action', { id: 'claude.close' })).toEqual({ ok: true });
  expect(await run(page, 'helm_action', { id: 'claude.open' })).toEqual({ error: 'The Claude list is not open' });
  // the bar's menu opens without a pointer
  expect(await run(page, 'helm_action', { id: 'win.layouts' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!!menu')).toBe(true);
  await js(page, 'closeMenu(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['the Claude tools are in the catalog, each with its parameters', async (page, errors, w) => {
  await ready(page, w);
  const tools = await js<{ name: string; description: string; parameters?: any }[]>(page, 'novaTools()');
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  for (const n of ['list_projects', 'recent_sessions', 'open_claude', 'resume_claude', 'send_to_claude', 'claude_status'])
    expect(by[n]?.description, n).toBeTruthy();
  expect(by.open_claude.parameters.required).toEqual(['project']);
  expect(by.resume_claude.parameters.required).toEqual(['project']);
  expect(by.send_to_claude.parameters.required).toEqual(['target', 'instructions']);
  expect(by.list_projects.parameters).toBeUndefined();
  expect(JSON.stringify(tools).length).toBeLessThan(16_000);
  expect(errors).toEqual([]);
}]);

bodies.push(['novaMatch: fuzzy names, Hebrew spoken names, two good matches ask', async (page, errors, w) => {
  await ready(page, w);
  const m = (name: string, list: string[]) => js<{ item?: string; label?: string; error?: string; choices?: string[] }>(
    page, `novaMatch('x',${JSON.stringify(name)},${JSON.stringify(list)})`);
  const L = ['alpha', 'beta', 'notes', 'gamma-one', 'gamma-two', 'pixel-notes', 'nebula-app'];
  expect(await m('alpha', L)).toEqual({ item: 'alpha', label: 'alpha' });
  expect((await m('Alpha', L)).item).toBe('alpha');
  expect((await m('nebula app', L)).item).toBe('nebula-app');
  // Hebrew spoken names
  expect((await m('אלפא', L)).item).toBe('alpha');
  expect((await m('ביתא', L)).item).toBe('beta');
  expect((await m('נבולה', L)).item).toBe('nebula-app');
  // two good matches: Nova asks, never guesses
  const g = await m('gamma', L);
  expect(g.item).toBeUndefined();
  expect(g.error).toBeTruthy();
  expect(g.choices).toEqual(['gamma-one', 'gamma-two']);
  expect((await m('gamma two', L)).item).toBe('gamma-two');
  // one letter off a 4-letter name is another name: no match (a float edge never lets it through)
  const meta = await m('beta', ['meta', 'alpha']);
  expect(meta.item).toBeUndefined();
  expect(meta.error).toBeTruthy();
  // nothing close
  const z = await m('zzzz', L);
  expect(z.error).toBeTruthy();
  expect(z.item).toBeUndefined();
  expect(errors).toEqual([]);
}]);

bodies.push(['list_projects names the sidebar folder\'s projects', async (page, errors, w) => {
  await ready(page, w);
  const want = w === 'app' ? ['alpha', 'beta', 'notes'] : ['nebula-app', 'orbit-api', 'pixel-notes'];
  await expect.poll(async () => {
    const r = await js<{ ok?: boolean; items?: string[] }>(page, "novaRunTool('list_projects',{})");
    return want.every((n) => r.items?.includes(n));
  }, { timeout: 15_000 }).toBe(true);
  const r = await run(page, 'list_projects', {}) as Answer & { items: string[] };
  expect(r.ok).toBe(true);
  // no hidden folders (the sandbox's own .helm-e2e)
  expect(r.items.some((n) => n.startsWith('.'))).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['a called-off open_claude or resume_claude opens nothing', async (page, errors, w) => {
  await ready(page, w);
  const n = () => js<number>(page, "tiles.filter(t=>t.kind==='agent').length");
  const n0 = await n();
  const project = w === 'app' ? 'alpha' : 'nebula-app';
  for (const [tool, args] of [['open_claude', { project, instructions: 'push' }], ['resume_claude', { project }]] as const) {
    const r = await js<Answer>(page, `novaRunTool(${JSON.stringify(tool)},${JSON.stringify(args)},{cancelled:true})`);
    expect(r.ok, tool).toBeUndefined();
    expect(r.error, tool).toBeTruthy();
  }
  expect(await n()).toBe(n0);
  // a background wait's note is shown untapped: a running call never takes it for its answer
  expect(await js<string[]>(page, "(()=>{const tap=[];TOAST_TAPS.add(tap);try{toast('note',10,{untapped:true});toast('mine',10);}finally{TOAST_TAPS.delete(tap);}return tap})()")).toEqual(['mine']);
  expect(errors).toEqual([]);
}]);

bodies.push(['a call called off while it waits in the queue never runs', async (page, errors, w) => {
  await ready(page, w);
  await js(page, `(()=>{window.__hits=[];window.__ans=[];window.__ta=novaToolAnswer;novaToolAnswer=(id)=>{__ans.push(id)};
    let go;window.__go=new Promise(r=>{go=r});window.__open=go;
    NOVA_TOOLS.__slow={decl:{name:'__slow'},run:async()=>{__hits.push('slow');await __go;return{ok:true}}};
    NOVA_TOOLS.__hit={decl:{name:'__hit'},run:()=>{__hits.push('hit');return{ok:true}}};
    novaToolCall({id:'s1',name:'__slow',args:{}});novaToolCall({id:'h1',name:'__hit',args:{}});novaToolCall({id:'h2',name:'__hit',args:{}});
    return true})()`);
  try {
    await expect.poll(() => js<string[]>(page, '__hits')).toEqual(['slow']);
    // Rust calls h1 off (a toolcancel) while s1 still runs: h1 waits in the queue
    await js(page, "(()=>{const c=NOVA_CALLS.get('h1');c.cancelled=true;NOVA_CALLS.delete('h1');__open();return true})()");
    await js(page, 'NOVA_TQ.then(()=>true)');
    expect(await js<string[]>(page, '__hits')).toEqual(['slow', 'hit']);
    expect(await js<string[]>(page, '__ans')).toEqual(['s1', 'h2']);
  } finally {
    await js(page, 'novaToolAnswer=window.__ta;delete NOVA_TOOLS.__slow;delete NOVA_TOOLS.__hit;NOVA_CALLS.clear();true');
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the 30 s budget: a call is stamped when it comes, and its waits end in time', async (page, errors, w) => {
  await ready(page, w);
  // novaLeft: at most the wait asked for, never past 27 s from the call's start
  expect(await js<number>(page, 'novaLeft({t0:performance.now()},5000)')).toBeGreaterThan(4900);
  const left = await js<number>(page, 'novaLeft({t0:performance.now()-26000},5000)');
  expect(left).toBeGreaterThan(500);
  expect(left).toBeLessThanOrEqual(1000);
  expect(await js<number>(page, 'novaLeft({t0:performance.now()-40000},5000)')).toBe(0);
  // a call from the session is stamped on arrival (the queue's wait counts)
  await js(page, `(()=>{window.__ta=novaToolAnswer;novaToolAnswer=()=>{};let go;window.__go=new Promise(r=>{go=r});window.__open=go;
    NOVA_TOOLS.__slow={decl:{name:'__slow'},run:async()=>{await __go;return{ok:true}}};
    novaToolCall({id:'b1',name:'__slow',args:{}});return true})()`);
  try {
    expect(await js<boolean>(page, "typeof NOVA_CALLS.get('b1').t0==='number'")).toBe(true);
  } finally {
    await js(page, "__open();NOVA_TQ.then(()=>{novaToolAnswer=window.__ta;delete NOVA_TOOLS.__slow;NOVA_CALLS.clear()}).then(()=>true)");
  }
  // an action that never ends, in a call 26.5 s old: it answers within the budget, not after the 5 s settle
  await js(page, "window.__grid=HK_RUN['win.grid'];HK_RUN['win.grid']=()=>new Promise(()=>{});true");
  try {
    const [took, r] = await js<[number, Answer]>(page, "(async()=>{const t=performance.now();const r=await novaRunTool('helm_action',{id:'win.grid'},{cancelled:false,t0:performance.now()-26500});return [performance.now()-t,r]})()");
    expect(took).toBeLessThan(2000);
    // still running: no state is reported (it would be the one before)
    expect(r).toEqual({ ok: true, said: 'Helm is still doing it.' });
  } finally {
    await js(page, "HK_RUN['win.grid']=window.__grid;true");
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the user\'s turns: only captions Rust marks new are kept, by turn; the yes is words, not an echo', async (page, errors, w) => {
  await ready(page, w);
  const t0 = await js<number>(page, "NOVA_HEARD.said='Move a into b?';NOVA_HEARD.last");
  const last = () => js<number>(page, 'NOVA_HEARD.last');
  const turn = (n: number) => js<{ text: string; nova: string } | null>(page, `NOVA_HEARD.turns.get(${n})??null`);
  // the request's own caption (pieces and done, also late ones) is never new: nothing kept
  await heard(page, [['Move a', false, false], ['Move a into b', false, false], ['Move a into b', true, false], [' please', false, false], [' please', true, false]]);
  expect(await last()).toBe(t0);
  // the user's new turn: kept under its number, growing with its pieces, with what Nova had said when it began
  await heard(page, [['Yes', false, true, t0 + 1]]);
  await js(page, "NOVA_HEARD.said='Moving it now';true");
  await heard(page, [['Yes do', false, true, t0 + 1], ['Yes do it', true, true, t0 + 1]]);
  expect(await turn(t0 + 1)).toEqual({ text: 'Yes do it', nova: 'Move a into b?' });
  expect(await last()).toBe(t0 + 1);
  // the words: a yes word and no no-word, whole words, English and Hebrew; Nova's own caption heard back is no yes
  const yesOf = (text: string, nova = '') =>
    js<boolean>(page, `(()=>{NOVA_HEARD.said=${JSON.stringify(nova)};const n=NOVA_HEARD.last+1;novaHeard({t:'heard',text:${JSON.stringify(text)},done:true,new:true,turn:n});return novaYes(n-1,n)})()`);
  for (const t of ['Yes', 'yes do it', 'Okay!', 'Go ahead.', 'כן', 'כן, תעשה', 'בסדר גמור', 'יאללה'])
    expect(await yesOf(t), t).toBe(true);
  for (const t of ['Move it', 'yesterday', 'No', 'Wait, yes', 'Don\u2019t, yes', 'לא', 'כן... רגע', 'stop'])
    expect(await yesOf(t), t).toBe(false);
  expect(await yesOf('shall I go ahead', 'Move a into b? Shall I go ahead?')).toBe(false);
  expect(await yesOf('Yes', 'Move a into b? Shall I go ahead?')).toBe(true);
  // turns outside (plan, call] never count
  const n = await last();
  expect(await js<boolean>(page, `novaYes(${n},${n})`)).toBe(false);
  await js(page, "NOVA_HEARD.said='';true");
  expect(errors).toEqual([]);
}]);

bodies.push(['typing into Claude: no Enter when a menu came up meanwhile; Esc clears what Helm thinks is typed', async (page, errors, w) => {
  await ready(page, w);
  await js(page, "window.__ct=openAgent(rootPath);true");
  await expect.poll(() => js<boolean>(page, '!!(window.__ct.sess&&window.__ct.term)'), { timeout: 30_000 }).toBe(true);
  await js(page, `(()=>{const t=window.__ct;window.__wr=[];window.__w0=t.sess.write;t.sess.write=d=>{__wr.push(d)};
    window.__scr=AGP.screen;AGP.screen=l=>({...__scr(l),ask:{menu:true,kind:'choice',q:'Pick one',opts:[]}});return true})()`);
  try {
    await js(page, "novaType(window.__ct,'hello');true");
    await expect.poll(() => js<string>(page, "$('#toast').textContent"), { timeout: 5_000 }).toContain('did not press Enter');
    expect(await js<string[]>(page, '__wr')).toEqual(['hello']);
    expect(await js<boolean>(page, '!!window.__ct.novaTyping')).toBe(false);
    // the text left in the box counts as typed, so Nova never adds a second text to it
    expect(await js<string>(page, 'window.__ct.ckLine')).toBe('hello');
  } finally {
    await js(page, 'AGP.screen=window.__scr;window.__ct.sess.write=window.__w0;true');
  }
  // Esc, Ctrl+U and Ctrl+C clear the line Helm keeps for the input box; an arrow key does not
  // Claude Code clears its box on a second Esc ("Esc again to clear"): one Esc keeps the line, two within a second clear it
  await js(page, "(()=>{const t=window.__ct;t.ckEscAt=0;t.ckLine='half typed';ckTyped(t,'\\x1b');return true})()");
  expect(await js<string>(page, 'window.__ct.ckLine')).toBe('half typed');
  await js(page, "(()=>{ckTyped(window.__ct,'\\x1b');return true})()");
  expect(await js<string>(page, 'window.__ct.ckLine')).toBe('');
  await js(page, "(()=>{const t=window.__ct;t.ckEscAt=Date.now()-5000;t.ckLine='half typed';ckTyped(t,'\\x1b');return true})()");
  expect(await js<string>(page, 'window.__ct.ckLine')).toBe('half typed');
  // Ctrl+U and Ctrl+C clear it at once
  for (const k of ['\x15', '\x03']) {
    await js(page, `(()=>{const t=window.__ct;t.ckLine='half typed';ckTyped(t,${JSON.stringify(k)});return true})()`);
    expect(await js<string>(page, 'window.__ct.ckLine'), JSON.stringify(k)).toBe('');
  }
  await js(page, "(()=>{const t=window.__ct;t.ckLine='half typed';ckTyped(t,'\\x1b[A');return true})()");
  expect(await js<string>(page, 'window.__ct.ckLine')).toBe('half typed');
  await js(page, 'window.__ct.ckLine="";closeTile(window.__ct);delete window.__ct;true');
  expect(errors).toEqual([]);
}]);

const FAKE = path.join(REPO, 'e2e', 'fixtures', 'fake-claude.mjs');
type Rec = { ev: string; data?: string; text?: string };
const records = (file: string): Rec[] =>
  fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
/** The command the next Claude windows run: the fake Claude, logging to `log`. */
async function useFake(page: Page, log: string, extra: Record<string, string> = {}) {
  const env = Object.entries({ FAKE_CLAUDE_LOG: log, ...extra }).map(([k, v]) => `$env:${k}='${v.replace(/'/g, "''")}'`).join('; ');
  await js(page, `store.set('canvas-terminal-agent-cmd',${JSON.stringify(`${env}; node '${FAKE}'`)})`);
}
const claudeIn = (dir: string) => `tiles.find(t=>t.kind==='agent'&&t.state!=='dead'&&FS.norm(t.cwd)===FS.norm(${JSON.stringify(dir)}))`;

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

test.describe('Nova acts: the Claude tools (app)', { tag: ['@app', '@nova', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('open_claude types the instructions once Claude is ready; send_to_claude never types into a waiting or working one; claude_status', async ({ app, sandbox }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await expect.poll(() => js(page, "REAL&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
    await ready(page, 'app');
    // the real Claude windows (the fake Claude), not the plain shell the other tests use
    await js(page, 'makeAgent=window.__realAgent;true');
    const alpha = path.join(sandbox, 'alpha'), beta = path.join(sandbox, 'beta'), notes = path.join(sandbox, 'notes');
    const logA = path.join(sandbox, '.helm-e2e', 'nova-a.jsonl'), logB = path.join(sandbox, '.helm-e2e', 'nova-b.jsonl');
    const logN = path.join(sandbox, '.helm-e2e', 'nova-n.jsonl');
    const prompts = (f: string) => records(f).filter((r) => r.ev === 'prompt').map((r) => r.text);
    // what was typed (not Helm's own redraw request or a terminal's reply to a query)
    const keys = (f: string) => records(f).filter((r) => r.ev === 'key' && !/^[\x1b\x0c]/.test(r.data ?? '')).map((r) => r.data).join('');
    try {
      // an ambiguous project: Nova asks, nothing opens
      fs.mkdirSync(path.join(sandbox, 'gamma-one'));
      fs.mkdirSync(path.join(sandbox, 'gamma-two'));
      const n0 = await js<number>(page, "tiles.filter(t=>t.kind==='agent').length");
      const amb = await run(page, 'open_claude', { project: 'gamma', instructions: 'push' });
      expect(amb.ok).toBeUndefined();
      expect(amb.choices).toEqual(['gamma-one', 'gamma-two']);
      expect(await js<number>(page, "tiles.filter(t=>t.kind==='agent').length")).toBe(n0);
      expect((await run(page, 'open_claude', { project: 'zzzz-none' })).error).toBeTruthy();

      // open_claude with instructions: typed once Claude sits idle at its input box, then Enter
      await useFake(page, logA);
      const r = await run(page, 'open_claude', { project: 'alpha', instructions: 'push' });
      expect(r.ok).toBe(true);
      expect(r.said).toContain('alpha');
      await expect.poll(() => prompts(logA), { timeout: 60_000 }).toEqual(['push']);
      expect(keys(logA)).toBe('push\r');
      await expect.poll(() => js<string>(page, `${claudeIn(alpha)}?.ag?.st`), { timeout: 20_000 }).toBe('done');

      // a window waiting on a question: refused with the reason, nothing typed
      await useFake(page, logB);
      await js(page, `openAgent(${JSON.stringify(beta)},{cmd:CK.agentCmd()});true`);
      await expect.poll(() => js<string>(page, `${claudeIn(beta)}?.ag?.st`), { timeout: 30_000 }).toBe('idle');
      await js(page, `${claudeIn(beta)}.term.input('go\\r')`);
      await expect.poll(() => js<string>(page, `${claudeIn(beta)}?.ag?.st`), { timeout: 30_000 }).toBe('waiting');
      const kb = keys(logB);
      const refused = await run(page, 'send_to_claude', { target: 'beta', instructions: 'yes' });
      expect(refused.ok).toBeUndefined();
      expect(refused.error).toContain('asking you');
      await page.waitForTimeout(600);
      expect(keys(logB)).toBe(kb);

      // a working one: refused too
      await useFake(page, logN, { FAKE_CLAUDE_SCENARIO: 'stubborn' });
      await js(page, `openAgent(${JSON.stringify(notes)},{cmd:CK.agentCmd()});true`);
      await expect.poll(() => js<string>(page, `${claudeIn(notes)}?.ag?.st`), { timeout: 30_000 }).toBe('idle');
      await js(page, `${claudeIn(notes)}.term.input('think\\r')`);
      await expect.poll(() => js<string>(page, `${claudeIn(notes)}?.ag?.st`), { timeout: 30_000 }).toBe('working');
      const kn = keys(logN);
      expect((await run(page, 'send_to_claude', { target: 'notes', instructions: 'stop' })).error).toContain('working');
      await page.waitForTimeout(600);
      expect(keys(logN)).toBe(kn);

      // claude_status: working, waiting (with its question) and finished
      const st = (await run(page, 'claude_status', {})) as Answer & { items: string[] };
      expect(st.ok).toBe(true);
      expect(st.items).toEqual(expect.arrayContaining([
        expect.stringMatching(/^alpha: finished/),
        expect.stringMatching(/^beta: waiting on you: Do you want to proceed\?/),
        expect.stringMatching(/^notes: working/),
      ]));

      // called off before it types: nothing typed
      const ka = keys(logA);
      const off = await js<Answer>(page, "novaRunTool('send_to_claude',{target:'alpha',instructions:'push'},{cancelled:true})");
      expect(off.ok).toBeUndefined();
      await page.waitForTimeout(400);
      expect(keys(logA)).toBe(ka);
      // send_to_claude to the finished one, named in Hebrew: typed, then Enter
      const sent = await run(page, 'send_to_claude', { target: 'אלפא', instructions: 'push' });
      expect(sent).toEqual({ ok: true, said: 'Sent to Claude in alpha.' });
      await expect.poll(() => prompts(logA), { timeout: 20_000 }).toEqual(['push', 'push']);
      // a project without a Claude window, and nothing to send
      fs.rmSync(path.join(sandbox, 'gamma-one'), { recursive: true, force: true });
      expect((await run(page, 'send_to_claude', { target: 'gamma-two', instructions: 'hi' })).error).toBe('No Claude window is open in gamma-two.');
      expect((await run(page, 'send_to_claude', { target: 'alpha', instructions: '  ' })).error).toBeTruthy();
      // Nova's own log lines have the tool's line, never what was typed or named (other areas log their own way)
      expect(await js<boolean>(page, "JSON.stringify(log.entries().filter(e=>e.area==='nova')).includes('gamma')")).toBe(false);
      expect(await js<boolean>(page, "JSON.stringify(log.entries().filter(e=>e.area==='nova')).includes('push')")).toBe(false);
    } finally {
      fs.rmSync(path.join(sandbox, 'gamma-one'), { recursive: true, force: true });
      fs.rmSync(path.join(sandbox, 'gamma-two'), { recursive: true, force: true });
      await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))ckEnd(t);true");
      await js(page, "store.set('canvas-terminal-agent-cmd',null);true");
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('open_claude in a folder Claude asks to trust: a key answers it, then the instructions go in', async ({ app, sandbox }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await expect.poll(() => js(page, "REAL&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
    await ready(page, 'app');
    await js(page, 'makeAgent=window.__realAgent;true');
    const delta = path.join(sandbox, 'delta');
    fs.mkdirSync(delta, { recursive: true });
    const log = path.join(sandbox, '.helm-e2e', 'nova-trust.jsonl');
    const prompts = () => records(log).filter((r) => r.ev === 'prompt').map((r) => r.text);
    try {
      await useFake(page, log, { FAKE_CLAUDE_TRUST: '1' });
      // the call waits (up to 10 s inside it); meanwhile the trust question shows and the user answers it with a key
      const call = js<Answer>(page, "novaRunTool('open_claude',{project:'delta',instructions:'push'})");
      await expect.poll(() => js<string>(page, `${claudeIn(delta)}?.ag?.st`), { timeout: 30_000 }).toBe('waiting');
      expect(await js<string>(page, `${claudeIn(delta)}.ag.ask.q`)).toContain('trust');
      expect(prompts()).toEqual([]);
      await js(page, `${claudeIn(delta)}.term.input('1')`);
      const r = await call;
      expect(r.ok).toBe(true);
      // answering the menu is no prompt of the user's: the instructions still go in, once, with Enter
      await expect.poll(prompts, { timeout: 60_000 }).toEqual(['push']);
      expect(records(log).find((x) => x.ev === 'pick')).toBeTruthy();
      // a background note never becomes a later call's answer: helm_action win.grid still answers ok
      expect(await run(page, 'helm_action', { id: 'win.grid' })).toEqual({ ok: true });
    } finally {
      await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))ckEnd(t);true");
      await js(page, "store.set('canvas-terminal-agent-cmd',null);true");
      fs.rmSync(delta, { recursive: true, force: true });
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova acts: open_claude called off (app)', { tag: ['@app', '@nova', '@cockpit'] }, () => {
  test('called off while it waits for Claude: the window stays, a note says nothing was typed, and nothing is typed later', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await expect.poll(() => js(page, "REAL&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
    await ready(page, 'app');
    await js(page, 'makeAgent=window.__realAgent;true');
    const echo = path.join(sandbox, 'echo');
    fs.mkdirSync(echo, { recursive: true });
    const log = path.join(sandbox, '.helm-e2e', 'nova-off.jsonl');
    const prompts = () => records(log).filter((r) => r.ev === 'prompt').map((r) => r.text);
    try {
      // Claude asks to trust the folder, so the call waits inside itself
      await useFake(page, log, { FAKE_CLAUDE_TRUST: '1' });
      await js(page, "window.__ctx={cancelled:false};window.__oc=novaRunTool('open_claude',{project:'echo',instructions:'push'},window.__ctx);true");
      await expect.poll(() => js<string>(page, `${claudeIn(echo)}?.ag?.st`), { timeout: 30_000 }).toBe('waiting');
      await js(page, 'window.__ctx.cancelled=true;true');
      expect(await js<Answer>(page, 'window.__oc')).toEqual({ error: 'Called off.' });
      expect(await js<string>(page, "$('#toast').textContent")).toBe('Claude in echo is open; Nova typed nothing');
      expect(await js<boolean>(page, `!!${claudeIn(echo)}`)).toBe(true);
      // the user answers the question later: Nova types nothing
      await js(page, `${claudeIn(echo)}.term.input('1')`);
      await expect.poll(() => records(log).some((x) => x.ev === 'pick'), { timeout: 20_000 }).toBe(true);
      await page.waitForTimeout(1500);
      expect(prompts()).toEqual([]);
    } finally {
      await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))ckEnd(t);true");
      await js(page, "store.set('canvas-terminal-agent-cmd',null);true");
      fs.rmSync(echo, { recursive: true, force: true });
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova acts (demo)', { tag: ['@demo', '@nova', '@hotkeys'] }, () => {
  test('the Claude tools answer from the demo: projects, sessions, open, resume, status', async ({ preview }) => {
    const { page } = preview;
    await ready(page, 'demo');
    const rs = (await run(page, 'recent_sessions', { project: 'nebula' })) as Answer & { items: string[] };
    expect(rs.ok).toBe(true);
    expect(rs.said).toBe('3 recent sessions in nebula-app');
    expect(rs.items[0]).toContain('Paste into the sidebar root');
    expect(await run(page, 'open_claude', { project: 'orbit' })).toEqual({ ok: true, said: 'Opened Claude in orbit-api.' });
    const st = (await run(page, 'claude_status', {})) as Answer & { items: string[] };
    expect(st.ok).toBe(true);
    expect(st.items.some((s) => s.startsWith('orbit-api: '))).toBe(true);
    const res = await run(page, 'resume_claude', { project: 'nebula-app' });
    expect(res).toEqual({ ok: true, said: 'Resumed Paste into the sidebar root in nebula-app.' });
    expect(await js<boolean>(page, "tiles.some(t=>t.kind==='agent'&&t.agentCmd==='claude --resume a3f9c2e1-5b7d-4c1a-9e3f-1d2b3c4d5e6f')")).toBe(true);
    // by words of the session's title
    expect((await run(page, 'resume_claude', { project: 'nebula-app', which: 'activity bar' })).said).toBe('Resumed Activity bar in nebula-app.');
    expect((await run(page, 'resume_claude', { project: 'nebula-app', which: '9' })).error).toBe('nebula-app has 3 recent sessions.');
    expect(preview.consoleErrors).toEqual([]);
  });

  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('an app-only action answers that it needs the app', async ({ preview }) => {
    const { page } = preview;
    await ready(page, 'demo');
    expect(await run(page, 'helm_action', { id: 'file.app' })).toEqual({ error: 'Only in the Helm app.' });
    expect(preview.consoleErrors).toEqual([]);
  });
});

/**
 * Nova acts: search and files. Files only under the sidebar folder: a path outside it or with ".." in it is refused
 * before anything is looked up; a name that fits two things asks. Move and copy answer the plan first and run only on
 * a second call with confirmed:true for that same plan. Delete opens Helm's own question and only the user's click
 * there deletes (to the Recycle Bin).
 */
type Listed = Answer & { items?: string[]; count?: number };
const runL = (page: Page, name: string, args: unknown) => run(page, name, args) as Promise<Listed>;
const write = (p: string, text: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
/** The user says yes in a new turn, as after Nova read a plan. */
const yes = (page: Page) => say(page, 'Yes');

test.describe('Nova acts: search and files (app)', { tag: ['@app', '@nova', '@sidebar', '@search'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('catalog: the file tools with their parameters', async ({ app }) => {
    const { page } = app;
    await ready(page, 'app');
    const tools = await js<{ name: string; description: string; parameters?: any }[]>(page, 'novaTools()');
    const by = Object.fromEntries(tools.map((t) => [t.name, t]));
    for (const n of ['search_files', 'search_in_files', 'open_file', 'project_status', 'move_items', 'copy_items', 'rename_item', 'new_folder', 'delete_items', 'file_view'])
      expect(by[n]?.description, n).toBeTruthy();
    expect(by.move_items.parameters.required).toEqual(['items', 'to']);
    expect(by.move_items.parameters.properties.confirmed.type).toBe('boolean');
    expect(by.delete_items.parameters.properties).not.toHaveProperty('confirmed');
    expect(by.file_view.parameters.properties.tab.enum).toEqual(['preview', 'edit', 'diff']);
    expect(JSON.stringify(tools).length).toBeLessThan(16_000);
    expect(new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']').test(JSON.stringify(tools))).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a git project one level down is found without opening its folder in the sidebar', async ({ app, sandbox }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await ready(page, 'app');
    const orion = path.join(sandbox, 'team', 'orion');
    write(path.join(orion, 'todo.txt'), 'x\n');
    execFileSync('git', ['init', '-q'], { cwd: orion });
    try {
      // the sidebar never listed team's folders, so only the name index knows orion is a project
      expect(await js<boolean>(page, `!!rowFor(${JSON.stringify(orion)})`)).toBe(false);
      await expect.poll(async () => (await runL(page, 'list_projects', {})).items ?? [], { timeout: 30_000 }).toContain('orion');
      const st = await runL(page, 'project_status', { project: 'orion' });
      expect(st.ok).toBe(true);
      expect(st.said).toMatch(/^orion\b/);
      expect(st.said).toContain('1 changed file');
      expect(await run(page, 'open_claude', { project: 'orion' })).toEqual({ ok: true, said: 'Opened Claude in orion.' });
      expect(await js<boolean>(page, `tiles.some(t=>t.kind==='agent'&&FS.norm(t.cwd)===FS.norm(${JSON.stringify(orion)}))`)).toBe(true);
    } finally {
      await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))closeTile(t);true");
      fs.rmSync(path.join(sandbox, 'team'), { recursive: true, force: true });
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('project_status, search by name and by kind, search in files, open_file and file_view', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await ready(page, 'app');
    // alpha as the sandbox made it: README.md modified, notes.txt not tracked
    const st = await runL(page, 'project_status', { project: 'alpha' });
    expect(st.ok).toBe(true);
    expect(st.said).toContain('2 changed files');
    expect(st.count).toBe(2);
    expect(st.items!.some((s) => s.endsWith(path.join('alpha', 'README.md')))).toBe(true);
    expect(st.items!.some((s) => s.endsWith(path.join('alpha', 'notes.txt')))).toBe(true);
    expect((await run(page, 'project_status', { project: 'notes' })).error).toBe('notes is not a git project.');
    // a name that fits two projects asks, never picks
    fs.mkdirSync(path.join(sandbox, 'gamma-one'));
    fs.mkdirSync(path.join(sandbox, 'gamma-two'));
    try {
      const amb = await run(page, 'project_status', { project: 'gamma' });
      expect(amb.ok).toBeUndefined();
      expect(amb.choices).toEqual(['gamma-one', 'gamma-two']);
      expect((await run(page, 'search_in_files', { text: 'x', project: 'gamma' })).choices).toEqual(['gamma-one', 'gamma-two']);
    } finally {
      fs.rmSync(path.join(sandbox, 'gamma-one'), { recursive: true, force: true });
      fs.rmSync(path.join(sandbox, 'gamma-two'), { recursive: true, force: true });
    }

    // file names: alpha's app.js, and the search bar shows the same search
    const app_js = path.join('alpha', 'src', 'app.js');
    await expect.poll(async () => (await runL(page, 'search_files', { query: 'app.js' })).items ?? [], { timeout: 30_000 }).toContain(app_js);
    expect(await js<string>(page, "SP.open&&SP.mode==='names'&&SP.inp.value")).toBe('app.js');
    await js(page, 'spClose(true);true');
    // a folder by kind
    const dirs = await runL(page, 'search_files', { query: 'src', kind: 'folder' });
    expect(dirs.ok).toBe(true);
    expect(dirs.items).toContain(path.join('alpha', 'src'));
    expect(dirs.items!.some((s) => s.endsWith('.js'))).toBe(false);
    // the search bar shows the files in the best folder
    expect(await js<string>(page, "SP.open&&SP.mode==='names'&&SP.inp.value")).toBe('alpha/src/');
    await expect.poll(() => js<boolean>(page, "SP.items.some(it=>it.path.endsWith('app.js'))"), { timeout: 15_000 }).toBe(true);
    await js(page, 'spClose(true);true');
    // nothing by that name
    const none = await runL(page, 'search_files', { query: 'zzqqxx-nothing' });
    expect(none).toEqual({ ok: true, said: 'No file names match that.' });
    await js(page, 'spClose(true);true');

    // text in files: README.md line 3, in alpha only; the bar shows it
    const g = await runL(page, 'search_in_files', { text: 'A test project', project: 'alpha' });
    expect(g.ok).toBe(true);
    expect(g.said).toBe('1 match in 1 file in alpha');
    expect(g.items).toEqual([path.join('alpha', 'README.md') + ':3: A test project, changed.']);
    expect(await js<string>(page, "SP.open&&SP.mode==='content'&&SP.st.q")).toBe('A test project');
    await js(page, 'spClose(true);true');
    expect((await runL(page, 'search_in_files', { text: 'A test project', project: 'beta' })).said).toBe('No file in beta has that text.');
    await js(page, 'spClose(true);true');
    // the log never has the words searched for
    expect(await js<boolean>(page, "log.text().includes('zzqqxx')||log.text().includes('A test project')")).toBe(false);

    // open_file by path and by name; a folder is not a file
    const op = await run(page, 'open_file', { path_or_name: 'alpha/README.md' });
    expect(op).toEqual({ ok: true, said: `Opened ${path.join('alpha', 'README.md')}.` });
    const readme = path.join(sandbox, 'alpha', 'README.md');
    const tile = `tiles.find(t=>t.kind==='file'&&FS.norm(t.path)===FS.norm(${JSON.stringify(readme)}))`;
    await expect.poll(() => js<boolean>(page, `!!${tile}?.view?.tab`)).toBe(true);
    // file_view switches the front file window's tab
    expect(await run(page, 'file_view', { tab: 'edit' })).toEqual({ ok: true, said: 'README.md shows Edit.' });
    expect(await js<string>(page, `${tile}.view.tab`)).toBe('Edit');
    expect((await run(page, 'file_view', { tab: 'diff' })).ok).toBe(true);
    expect(await js<string>(page, `${tile}.view.tab`)).toBe('Diff');
    expect((await run(page, 'file_view', { tab: 'sideways' })).error).toBeTruthy();
    await js(page, `closeTile(${tile});true`);
    expect((await run(page, 'open_file', { path_or_name: 'app.js' })).said).toBe(`Opened ${app_js}.`);
    expect((await run(page, 'open_file', { path_or_name: 'alpha/src' })).error).toContain('is a folder');
    await js(page, "for(const t of tiles.filter(t=>t.kind==='file'))closeTile(t);true");
    expect(app.consoleErrors).toEqual([]);
  });

  test('paths outside the sidebar folder or with ".." are refused, and nothing moves', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page, 'app');
    const box = path.join(sandbox, 'nova-out');
    write(path.join(box, 'a.txt'), 'a\n');
    fs.mkdirSync(path.join(box, 'dest'), { recursive: true });
    const refused: [string, Record<string, unknown>][] = [
      ['move_items', { items: ['nova-out/../alpha/README.md'], to: 'nova-out/dest' }],
      ['move_items', { items: ['nova-out/a.txt'], to: '..' }],
      ['move_items', { items: ['nova-out/a.txt'], to: 'nova-out/dest/...' }],
      ['move_items', { items: ['nova-out/a.txt'], to: path.dirname(sandbox) }],
      ['copy_items', { items: [path.join(path.dirname(sandbox), 'x.txt')], to: 'nova-out/dest' }],
      ['copy_items', { items: ['C:\\Windows\\win.ini'], to: 'nova-out/dest' }],
      ['copy_items', { items: ['C:win.ini'], to: 'nova-out/dest' }],
      ['open_file', { path_or_name: '..\\..\\x.txt' }],
      ['open_file', { path_or_name: path.join(path.dirname(sandbox), 'x.txt') }],
      ['delete_items', { items: [sandbox] }],
      ['delete_items', { items: ['nova-out/a.txt/..'] }],
      ['rename_item', { item: sandbox, new_name: 'x' }],
      ['rename_item', { item: 'nova-out/a.txt', new_name: '../b.txt' }],
      ['new_folder', { parent: '..', name: 'x' }],
    ];
    for (const [tool, args] of refused) {
      const r = await run(page, tool, args);
      expect(r.ok, tool + ' ' + JSON.stringify(args)).toBeUndefined();
      expect(r.error, tool + ' ' + JSON.stringify(args)).toBeTruthy();
    }
    expect((await run(page, 'move_items', { items: ['nova-out/a.txt'], to: '..' })).error).toContain('..');
    expect((await run(page, 'move_items', { items: ['nova-out/a.txt'], to: path.dirname(sandbox) })).error).toContain('only inside the sidebar folder');
    // no question came up and nothing moved
    expect(await js<boolean>(page, 'dialogOpen')).toBe(false);
    expect(fs.readdirSync(box).sort()).toEqual(['a.txt', 'dest']);
    expect(fs.readdirSync(path.join(box, 'dest'))).toEqual([]);
    expect(fs.existsSync(path.join(sandbox, 'alpha', 'README.md'))).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('move_items and copy_items: the plan first; only a confirmed call for that plan runs', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page, 'app');
    const box = path.join(sandbox, 'nova-move');
    write(path.join(box, 'a.txt'), 'a\n');
    write(path.join(box, 'b.txt'), 'b\n');
    fs.mkdirSync(path.join(box, 'dest'), { recursive: true });
    const rel = (...p: string[]) => path.join('nova-move', ...p);

    // the plan: nothing moves
    const plan = await runL(page, 'move_items', { items: ['nova-move/a.txt'], to: 'nova-move/dest' });
    expect(plan.ok).toBe(true);
    expect(plan.said).toContain(`Move ${rel('a.txt')} into ${rel('dest')}.`);
    expect(plan.said).toContain('confirmed true');
    expect(plan.items).toEqual([rel('a.txt')]);
    expect(fs.existsSync(path.join(box, 'a.txt'))).toBe(true);
    // confirmed for another plan than the last one: the plan again, nothing moves
    const other = await runL(page, 'move_items', { items: ['nova-move/b.txt'], to: 'nova-move/dest', confirmed: true });
    expect(other.said).toMatch(/^Nothing was moved yet/);
    expect(fs.readdirSync(path.join(box, 'dest'))).toEqual([]);
    // the plan, then confirmed before the user said anything: refused, nothing moves, the plan stays
    await runL(page, 'move_items', { items: ['nova-move/a.txt'], to: 'nova-move/dest' });
    expect(await runL(page, 'move_items', { items: ['nova-move/a.txt'], to: 'nova-move/dest', confirmed: true })).toEqual({ error: 'Ask the user first and wait for their yes.' });
    expect(fs.existsSync(path.join(box, 'a.txt'))).toBe(true);
    // the request's own caption ending after the plan (its tail and done, not new) is no yes
    await heard(page, [['move a.txt into dest', false, false], ['move a.txt into dest', true, false], [' please', false, false]]);
    expect(await runL(page, 'move_items', { items: ['nova-move/a.txt'], to: 'nova-move/dest', confirmed: true })).toEqual({ error: 'Ask the user first and wait for their yes.' });
    expect(fs.existsSync(path.join(box, 'a.txt'))).toBe(true);
    const confirm = { items: ['nova-move/a.txt'], to: 'nova-move/dest', confirmed: true };
    const noYes = { error: 'I did not hear a yes. Ask the user again.' };
    // a new turn without a yes word, a no, and Nova's own question heard back: refused, the plan stays
    await say(page, 'Hmm, let me think');
    expect(await runL(page, 'move_items', confirm)).toEqual(noYes);
    await say(page, 'No');
    expect(await runL(page, 'move_items', confirm)).toEqual(noYes);
    await js(page, "NOVA_HEARD.said='Move a.txt into dest? Say yes to go ahead.';true");
    await say(page, 'say yes to go ahead');
    await js(page, "NOVA_HEARD.said='';true");
    expect(await runL(page, 'move_items', confirm)).toEqual(noYes);
    expect(fs.existsSync(path.join(box, 'a.txt'))).toBe(true);
    // the user's yes, but the call carries no turn higher than the plan's (it came before the yes): refused
    const yt = await yes(page);
    expect(await js<Answer>(page, `novaRunTool('move_items',${JSON.stringify(confirm)},{cancelled:false,turn:${yt - 1}})`)).toEqual({ error: 'Ask the user first and wait for their yes.' });
    expect(fs.existsSync(path.join(box, 'a.txt'))).toBe(true);
    // the call after that yes (its turn): moved
    const moved = await js<Answer>(page, `novaRunTool('move_items',${JSON.stringify(confirm)},{cancelled:false,turn:${yt}})`);
    expect(moved).toEqual({ ok: true, said: 'Moved 1 item.' });
    expect(fs.existsSync(path.join(box, 'a.txt'))).toBe(false);
    expect(fs.readFileSync(path.join(box, 'dest', 'a.txt'), 'utf8')).toBe('a\n');
    // a confirmed plan is used once
    await yes(page);
    expect((await runL(page, 'move_items', { items: ['nova-move/dest/a.txt'], to: 'nova-move', confirmed: true })).said).toMatch(/^Nothing was moved yet/);
    expect(fs.existsSync(path.join(box, 'dest', 'a.txt'))).toBe(true);

    // copy: the plan, then confirmed (a Hebrew yes); then again into the same folder, where the name is taken: both kept
    await runL(page, 'copy_items', { items: ['nova-move/b.txt'], to: 'nova-move/dest' });
    await say(page, 'כן');
    expect(await runL(page, 'copy_items', { items: ['nova-move/b.txt'], to: 'nova-move/dest', confirmed: true })).toEqual({ ok: true, said: 'Copied 1 item.' });
    expect(fs.existsSync(path.join(box, 'b.txt'))).toBe(true);
    const again = await runL(page, 'copy_items', { items: ['nova-move/b.txt'], to: 'nova-move/dest' });
    expect(again.said).toContain('b.txt is already there');
    expect(fs.readdirSync(path.join(box, 'dest')).filter((n) => n.startsWith('b')).length).toBe(1);
    await say(page, 'yes do it');
    // a toast shown by something else while it runs never becomes the answer: its own result does
    await js(page, "window.__tt=setInterval(()=>toast('Unrelated note'),5);true");
    try {
      expect(await runL(page, 'copy_items', { items: ['nova-move/b.txt'], to: 'nova-move/dest', confirmed: true })).toEqual({ ok: true, said: 'Copied 1 item.' });
    } finally {
      await js(page, 'clearInterval(window.__tt);true');
    }
    expect(fs.readdirSync(path.join(box, 'dest')).filter((n) => n.startsWith('b')).length).toBe(2);
    expect(fs.readFileSync(path.join(box, 'dest', 'b.txt'), 'utf8')).toBe('b\n');

    // a folder into itself, and a move to where it is already
    expect((await run(page, 'move_items', { items: ['nova-move/dest'], to: 'nova-move/dest' })).error).toContain('into itself');
    expect((await run(page, 'move_items', { items: ['nova-move/b.txt'], to: 'nova-move' })).error).toContain('already');
    // a called-off confirmed call moves nothing
    await runL(page, 'move_items', { items: ['nova-move/b.txt'], to: 'nova-move/dest' });
    await yes(page);
    const off = await js<Answer>(page, "novaRunTool('move_items',{items:['nova-move/b.txt'],to:'nova-move/dest',confirmed:true},{cancelled:true})");
    expect(off.ok).toBeUndefined();
    expect(fs.existsSync(path.join(box, 'b.txt'))).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('delete_items opens Helm\'s question; only a click on Delete sends it to the Recycle Bin', async ({ app, sandbox }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await ready(page, 'app');
    const box = path.join(sandbox, 'nova-del');
    const name = 'nova-bin-' + Date.now() + '.txt', file = path.join(box, name);
    write(file, 'bin\n');
    const dlg = page.locator('.dlg.on');
    const ask = `novaRunTool('delete_items',{items:[${JSON.stringify('nova-del/' + name)}]})`;

    // Cancel: nothing deleted, and the answer says so (a toast from something else meanwhile is not the answer)
    await js(page, `window.__del=${ask};true`);
    await expect(dlg).toContainText(`Move ${name} to the Recycle Bin?`);
    expect(fs.existsSync(file)).toBe(true);
    await js(page, "toast('Unrelated note');true");
    await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(await js<Answer>(page, 'window.__del')).toEqual({ ok: true, said: 'You cancelled it. Nothing was deleted.' });
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(fs.existsSync(file)).toBe(true);

    // a call called off while the question is up stops waiting; the question stays for the user, who cancels
    await js(page, `window.__ctx={cancelled:false};window.__del=novaRunTool('delete_items',{items:[${JSON.stringify('nova-del/' + name)}]},window.__ctx);true`);
    await expect(dlg).toContainText(`Move ${name} to the Recycle Bin?`);
    await js(page, 'window.__ctx.cancelled=true;true');
    expect((await js<Answer>(page, 'window.__del')).said).toContain('only a click on Delete there deletes');
    await expect(dlg).toBeVisible();
    // while the question is up, no other file action runs
    expect((await run(page, 'rename_item', { item: 'nova-del/' + name, new_name: 'other.txt' })).error).toContain('Answer it first');
    expect((await run(page, 'delete_items', { items: ['nova-del/' + name] })).error).toContain('Answer it first');
    await dlg.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(fs.existsSync(file)).toBe(true);

    // Delete: to the Recycle Bin (a toast from something else while the question is up is not the answer)
    await js(page, `window.__del=${ask};true`);
    await expect(dlg).toContainText(`Move ${name} to the Recycle Bin?`);
    expect(fs.existsSync(file)).toBe(true);
    await js(page, "toast('Unrelated note');true");
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    expect(await js<Answer>(page, 'window.__del')).toEqual({ ok: true, said: `Moved ${name} to the Recycle Bin.` });
    expect(fs.existsSync(file)).toBe(false);
    expect(takeFromRecycleBin(box, name.replace('.txt', ''))).toBe(1);
    expect(app.consoleErrors).toEqual([]);
  });

  test('new_folder and rename_item: a named folder, never over a taken name', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page, 'app');
    const box = path.join(sandbox, 'nova-names');
    fs.mkdirSync(box, { recursive: true });
    expect(await run(page, 'new_folder', { parent: 'nova-names', name: 'made-by-nova' })).toEqual({ ok: true, said: `Made the folder ${path.join('nova-names', 'made-by-nova')}.` });
    expect(fs.statSync(path.join(box, 'made-by-nova')).isDirectory()).toBe(true);
    expect((await run(page, 'new_folder', { parent: 'nova-names', name: 'Made-By-Nova' })).error).toContain('already there');
    expect((await run(page, 'new_folder', { parent: 'nova-names', name: 'a/b' })).error).toBeTruthy();
    expect((await run(page, 'new_folder', { parent: 'nova-names', name: 'a:b' })).error).toBeTruthy();
    expect(fs.readdirSync(box)).toEqual(['made-by-nova']);
    write(path.join(box, 'taken.txt'), 't\n');
    expect(await run(page, 'rename_item', { item: 'nova-names/made-by-nova', new_name: 'renamed' })).toEqual({ ok: true, said: `Renamed ${path.join('nova-names', 'made-by-nova')} to renamed.` });
    expect(fs.readdirSync(box).sort()).toEqual(['renamed', 'taken.txt']);
    expect((await run(page, 'rename_item', { item: 'nova-names/renamed', new_name: 'taken.txt' })).error).toContain('already there');
    expect((await run(page, 'rename_item', { item: 'nova-names/renamed', new_name: '..' })).error).toBeTruthy();
    expect(fs.readdirSync(box).sort()).toEqual(['renamed', 'taken.txt']);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova acts: search and files (demo)', { tag: ['@demo', '@nova', '@sidebar', '@search'] }, () => {
  test('search, open_file, file_view, project_status and a confirmed move on the fake folder; the app-only tools say so', async ({ preview }) => {
    const { page } = preview;
    await ready(page, 'demo');
    const names = await runL(page, 'search_files', { query: 'server.ts' });
    expect(names.ok).toBe(true);
    expect(names.items).toContain('nebula-app/src/server.ts');
    expect(await js<string>(page, "SP.open&&SP.mode==='names'&&SP.inp.value")).toBe('server.ts');
    await js(page, 'spClose(true);true');
    expect((await runL(page, 'search_files', { query: 'components', kind: 'folder' })).items).toEqual(['nebula-app/src/components']);
    expect(await js<string>(page, "SP.open&&SP.mode==='names'&&SP.inp.value")).toBe('nebula-app/src/components/');
    await js(page, 'spClose(true);true');
    const g = await runL(page, 'search_in_files', { text: 'createServer', project: 'nebula' });
    expect(g.ok).toBe(true);
    expect(g.items).toContain('nebula-app/src/server.ts:5: export function createServer() {');
    await js(page, 'spClose(true);true');

    expect(await run(page, 'open_file', { path_or_name: 'server.ts' })).toEqual({ ok: true, said: 'Opened nebula-app/src/server.ts.' });
    const tile = "tiles.find(t=>t.kind==='file'&&t.path==='~/Code/nebula-app/src/server.ts')";
    await expect.poll(() => js<boolean>(page, `!!${tile}?.view?.tab`)).toBe(true);
    expect((await run(page, 'file_view', { tab: 'diff' })).ok).toBe(true);
    expect(await js<string>(page, `${tile}.view.tab`)).toBe('Diff');
    expect(await run(page, 'file_view', { tab: 'preview' })).toEqual({ error: 'server.ts has no Preview view.' });
    await js(page, `closeTile(${tile});true`);
    // a name that fits two files asks
    expect((await run(page, 'open_file', { path_or_name: 'README.md' })).choices?.length).toBeGreaterThan(1);

    const st = await runL(page, 'project_status', { project: 'nebula-app' });
    expect(st.ok).toBe(true);
    expect(st.said).toMatch(/^nebula-app, branch main: \d+ changed files?, 2 commits to push\.$/);

    // move: the plan, then confirmed
    expect((await runL(page, 'move_items', { items: ['scripts/notes.md'], to: 'pixel-notes' })).said).toContain('Move scripts/notes.md into pixel-notes.');
    expect(await js<boolean>(page, "'scripts/notes.md' in FILES")).toBe(true);
    expect((await runL(page, 'move_items', { items: ['scripts/notes.md'], to: 'pixel-notes', confirmed: true })).error).toBe('Ask the user first and wait for their yes.');
    expect(await js<boolean>(page, "'scripts/notes.md' in FILES")).toBe(true);
    await yes(page);
    expect((await runL(page, 'move_items', { items: ['scripts/notes.md'], to: 'pixel-notes', confirmed: true })).ok).toBe(true);
    expect(await js<boolean[]>(page, "['scripts/notes.md' in FILES,'pixel-notes/notes.md' in FILES]")).toEqual([false, true]);
    expect((await run(page, 'move_items', { items: ['../x'], to: 'pixel-notes' })).error).toContain('..');
    for (const tool of ['rename_item', 'new_folder', 'delete_items'])
      expect(await run(page, tool, { item: 'pixel-notes', items: ['pixel-notes'], name: 'x', new_name: 'x' })).toEqual({ error: 'Only in the Helm app.' });
    expect(preview.consoleErrors).toEqual([]);
  });
});
