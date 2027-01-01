import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { REPO } from '../fixtures/paths';
import { takeFromRecycleBin } from '../fixtures/recycle';

/**
 * Nova AI acts (the bridge and nova_action). The page owns the tool catalog (novaTools(), sent with nova_start) and runs
 * each call (novaRunTool, which these tests call directly, as Rust's 'tool' event does). nova_action runs one of Nova's
 * own actions by its KEYS id, through the same HK_RUN entry the keys use (or NOVA_RUN, for the keys that act on what
 * has the keys), on the windows it names; a toast the action shows meanwhile (no window in front) is the error Nova AI
 * says. Every KEYS id is runnable, the same as another (NOVA_SAME), done by a typed tool (NOVA_BY_TOOL) or in
 * NOVA_SKIP with a reason. Only delete, paste into a terminal and Ctrl+C in a terminal need the user's spoken approval
 * (the user, 2026-12-08); everything else runs at once, closing windows and panels, move, copy, rename and save too
 * (an unsaved file still stops a close, a running window still gets Nova's question). The first call answers
 * needs_approval with the phrase, and the same call again runs only once a
 * 'heard' caption approved it: one that started after Nova AI finished speaking, and she spoke after the request (most
 * tests feed the caption through novaHeard with that timing set up; one drives the 'state' and 'heard' events through
 * novaEvent). One approval at a time. In the app, a session with a key starting "ok-tool-" plays the sandbox's tool
 * exchange: Gemini calls nova_action win.grid, which runs at once, the answer goes back through nova_tool_result, and
 * Nova AI says "Done.".
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string; choices?: string[]; needs_approval?: boolean; phrase?: string };
const run = (page: Page, name: string, args: unknown) =>
  js<Answer>(page, `novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)})`);
/** The user's words as Rust's 'heard' event brings them, said once Nova AI asked for them: she finished speaking after the
 *  request and has been quiet a second (or, with talking, while she still speaks). A request made in the last 1.5 s
 *  is moved back that far so her speaking fits between it and the words; an older one (an expired test) stays. */
const heard = (page: Page, text: string, talking = false) =>
  js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=${talking};NAP.talkEnd=${talking ? 'now' : '(a?a.at+500:now-1000)'};NAP.cap=null;novaHeard(${JSON.stringify(text)},true);NAP.talking=false;return true})()`);
/** The answer to a second call that needs approval while one is pending: settle the pending one first. */
const oneAtATime = async (page: Page) => ({
  error: `One approval at a time: ask the user to finish the first one (say "${await js<string>(page, 'NAP.apr.phrase')}") or cancel it, then ask for this one.`,
});

async function ready(page: Page, w: World) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  // Claude windows run a plain shell in the app (the real one is kept for the Claude tools' tests)
  if (w === 'app')
    await js(page, 'if(!makeAgent.plain)window.__realAgent=makeAgent;makeAgent=(c,co,r,sh,cmd,res,env)=>makeSession(c,co,r,sh,env);makeAgent.plain=true;true');
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);true');
}
/** The shells have started: each terminal shows its prompt and has been quiet since. Until then a new terminal in the
 *  app is busy with its own start, and closing a busy terminal asks Nova's "still running" question on screen. */
async function shellsStarted(page: Page) {
  await expect
    .poll(
      () =>
        js<boolean>(
          page,
          "hkOrder().filter(t=>t.term).every(t=>{const b=t.term.buffer.active;let s='';for(let i=0;i<b.length;i++)s+=b.getLine(i)?.translateToString(true)||'';return /[>❯]/.test(s)&&t.state==='idle'})",
        ),
      { timeout: 20_000 },
    )
    .toBe(true);
}
/** A board with only `n` new terminals, their shells started. Every test that closes a terminal by voice, or reads a
 *  phrase that names what still runs, starts from here: a close asked for while a shell starts gets Nova's question. */
async function freshTerms(page: Page, n: number) {
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  await js(page, `for(let i=0;i<${n};i++)newTerm();true`);
  await expect.poll(() => js<number>(page, 'hkOrder().filter(t=>t.term).length')).toBe(n);
  await shellsStarted(page);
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
/** Removes a folder a Claude window worked in: its shell and the fake Claude end a moment after ckEnd, and Windows
 *  refuses to remove a folder that is a live process's current folder (EPERM), so it tries until they are gone. */
async function rmFree(dir: string) {
  await expect
    .poll(async () => {
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
        return true;
      } catch {
        return false;
      }
    }, { timeout: 15_000 })
    .toBe(true);
}

bodies.push(['the catalog: nova_action lists the runnable actions by id and label, never a skipped one', async (page, errors, w) => {
  await ready(page, w);
  const tools = await js<{ name: string; description: string; parameters?: any }[]>(page, 'novaTools()');
  const act = tools.find((t) => t.name === 'nova_action')!;
  expect(act).toBeTruthy();
  expect(act.description).toContain('\nwin.grid: Arrange: grid');
  expect(act.description).toContain('\napp.settings: Open Settings');
  // the keys that act on what has the keys run on what the call names, with their arguments
  // the window argument once, as a legend: w (one window) and ws (several, or all)
  expect(act.description).toContain("w is window: one window's id, name or bar number; ws is window: several, or all.");
  expect(act.description).toContain('\nterm.copy: Copy the selected text of a terminal [w]');
  expect(act.description).toContain('\nwin.close: Close windows (Claude and terminal windows too) [ws]');
  expect(act.description).toContain('\nwin.minimize: ');
  expect(act.description).toContain('direction: minimize or restore');
  // the rarely said ones (NOVA_RARE) by id only, in one line: still runnable, fewer bytes (Now 3)
  const rare = act.description.split('\n').at(-1)!;
  expect(rare).toMatch(/^Also, by id \(/);
  // the shortcut lookup is found from here (nova_tool, nova-map.spec.ts)
  expect(rare).toContain('never guess what one does or takes: nova_tool with tool:<id> and details:true says it');
  for (const id of ['search.toggles', 'side.focus-list', 'file.zoomfit', 'claude.close']) {
    expect(rare, id).toContain(id);
    expect(act.description, id).not.toContain('\n' + id + ':');
  }
  expect(act.parameters.properties.option.description).toContain('case, word or regex');
  expect(act.description).toContain('\nfile.page: Go to page n of the open PDF [n]');
  expect(act.description).not.toContain('term.undo');
  expect(act.description).not.toContain('side.delete');
  expect(act.description).not.toContain('agent.answer');
  expect(act.description).not.toContain('side.purge');
  // labels the model can act on, and win.max once (win.fill is the same action)
  expect(act.description).toContain('\nship.open: Open Ship: commit, push and merge');
  expect(act.description).toContain('\napp.drift: Start or stop Drift, a 3D boat race');
  expect(act.description).toContain('\nwin.max: ');
  expect(act.description).not.toContain('win.fill');
  // Nova AI shows and hides itself (round 43 A: a hidden Nova AI talks on); the tour waits for the talk's end (its Nova AI step holds Nova AI)
  expect(act.description).toContain('\napp.nova: ');
  expect(act.description).toContain('\napp.tour: Start the welcome tour (it starts once this talk ends)');
  // the app-only actions only where they run
  if (w === 'app') expect(act.description).toContain('\nfile.app: ');
  else expect(act.description).not.toContain('file.app');
  expect(act.parameters.required).toEqual(['id']);
  expect(act.parameters.properties.id.type).toBe('string');
  expect(act.parameters.properties.window.type).toBe('array');
  for (const p of ['n', 'direction', 'option', 'text']) expect(act.parameters.properties[p], p).toBeTruthy();
  // close_panel closes what Esc closes, by name
  const cp = tools.find((t) => t.name === 'close_panel')!;
  expect(cp.parameters.properties.what.enum).toEqual(expect.arrayContaining(['settings', 'ship', 'control_center', 'search', 'peek']));
  // compact: the whole catalog stays far under Rust's 32 KB cap. Measured as the app sends it (its app-only actions
  // too, also in the demo): 13,286 characters on 2026-12-07, 14,640 on 2026-12-08, 13,134 with NOVA_RARE, 14,418 with see_app and use_app, 14,833 with scroll and folder, 14,932 with menu, 15,349 with nova_tool (its map empty; the limit rose to 20,000 for the map, 2026-12-09), 16,000 with ship, 16,685 with scripts, 17,452 with media, 17,868 with the first map entries, 18,070 with reopen, terminal and git, 18,156 with replace_in_files, 18,568 with terminal find, 16,310 with the file tools merged (files, search_files, file.view) and shorter descriptions, 16,456 with three routing lines, 16,971 with show and no kinds yet (the limit rose to 25,000 for Nova AI's cards, 2026-12-10), 17,336 with show's kinds pad and time (measured in the demo, 2026-12-10), 17,717 with answer and news (measured in the demo, 2026-12-10), 17,824 with digest (measured in the demo, 2026-12-10), 17,834 with the nova.chime key (measured in the demo, 2026-12-11), 18,271 with show's kinds error and claude (measured in the demo, 2026-12-11), 18,738 with plan and command (measured in the demo, 2026-12-11), 19,025 with task and when_free (measured in the demo, 2026-12-11), 19,224 with claude_usage and claude_model (measured in the demo, 2026-12-11)
  const appTools = await js<{ name: string }[]>(page, 'novaTools(true)');
  expect(JSON.stringify(appTools).length).toBeLessThan(25_000);
  expect(JSON.stringify(appTools).length).toBeGreaterThanOrEqual(JSON.stringify(tools).length);
  if (w === 'app') expect(JSON.stringify(appTools)).toBe(JSON.stringify(tools));
  // every tool the page declares is one of Rust's fixed log words (nova_live::TOOL_NAMES), so none logs as "other"
  const rs = fs.readFileSync(path.join(REPO, 'src-tauri', 'src', 'nova_live.rs'), 'utf8');
  const list = /pub const TOOL_NAMES: &\[&str\] = &\[([\s\S]*?)\];/.exec(rs)![1];
  const logWords = [...list.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  expect(appTools.map((t) => t.name).filter((n) => !logWords.includes(n)), 'add these to TOOL_NAMES in nova_live.rs').toEqual([]);
  // no dashes Nova's UI text never uses
  expect(new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']').test(JSON.stringify(tools))).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['every KEYS id is runnable by nova_action, the same as another, done by a typed tool, or in NOVA_SKIP with a reason', async (page, errors, w) => {
  await ready(page, w);
  const neither = await js<string[]>(page, 'KEYS.flatMap(g=>g.items).map(it=>it.id).filter(id=>!novaActable(id)&&!NOVA_SKIP[id]&&!NOVA_SAME[id]&&!NOVA_BY_TOOL[id])');
  expect(neither, 'new KEYS ids need an HK_RUN or NOVA_RUN entry, a NOVA_SAME or NOVA_BY_TOOL entry, or a NOVA_SKIP reason').toEqual([]);
  const stray = await js<string[]>(page, '[NOVA_SKIP,NOVA_SAME,NOVA_BY_TOOL,NOVA_RUN,NOVA_ACTS].flatMap(o=>Object.keys(o)).filter(id=>!hkItem(id))');
  expect(stray, 'the Nova AI tables name only KEYS ids').toEqual([]);
  // one place each: a skipped id is not also another's or a tool's
  expect(await js<string[]>(page, 'Object.keys(NOVA_SKIP).filter(id=>NOVA_SAME[id]||NOVA_BY_TOOL[id])')).toEqual([]);
  // the same-as ids point at runnable ones, the tools named exist
  expect(await js<string[]>(page, 'Object.values(NOVA_SAME).filter(id=>!novaActable(id))')).toEqual([]);
  expect(await js<string[]>(page, "Object.values(NOVA_BY_TOOL).flatMap(s=>s.split(' or ')).filter(n=>!NOVA_TOOLS[n])")).toEqual([]);
  const noReason = await js<string[]>(page, "Object.entries(NOVA_SKIP).filter(([,r])=>typeof r!=='string'||r.length<5).map(([id])=>id)");
  expect(noReason).toEqual([]);
  // the actions the plan names are runnable, and the keys that act on what has the keys
  for (const id of ['app.settings', 'app.shortcuts', 'app.control', 'app.sidebar', 'app.bigger', 'app.smaller', 'app.size0',
    'win.max', 'win.layouts', 'search.names', 'search.content', 'agent.panel', 'agent.next', 'claude.open', 'claude.close', 'win.grid',
    'term.copy', 'term.paste', 'term.ctrlc', 'term.scroll', 'file.zoom', 'file.play', 'file.page', 'search.mode', 'search.toggles',
    'app.sections', 'agent.tabs', 'prev.nav', 'app.tour'])
    expect(await js<boolean>(page, `novaActable(${JSON.stringify(id)})`), id).toBe(true);
  expect(await js<boolean>(page, "novaActable('win.fill')")).toBe(false);
  // the approval table (the user, 2026-12-08): only paste and Ctrl+C in a terminal ask (and the files tool's delete);
  // closing windows and panels, saving, arranging, folding, filling, minimizing, opening and showing run at once
  const asks = (id: string) => js<boolean | string>(page, `(()=>{const a=NOVA_ACTS[${JSON.stringify(id)}]?.approve;return typeof a==='function'?'fn':!!a})()`);
  for (const id of ['term.paste', 'term.ctrlc'])
    expect(await asks(id), id).toBe(true);
  expect(await js<string[]>(page, 'Object.keys(NOVA_ACTS).filter(id=>NOVA_ACTS[id].approve)')).toEqual(['term.paste', 'term.ctrlc']);
  for (const id of ['win.close', 'file.save', 'app.control', 'search.close', 'claude.list', 'claude.close', 'agent.panel', 'file.inspector', 'win.fold', 'win.max', 'win.grid', 'win.cols', 'win.rows', 'win.cascade', 'win.focus', 'win.free', 'win.foldall', 'win.minimize', 'side.edge',
    'claude.open', 'app.sidebar', 'app.drift', 'win.jump', 'win.git', 'term.copy', 'term.scroll', 'file.zoom', 'search.mode', 'agent.tabs', 'app.settings', 'win.next'])
    expect(await asks(id), id).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['one files tool for the sidebar file actions, one search_files for names and text, the file view in nova_action: each in its own words', async (page, errors, w) => {
  await ready(page, w);
  // 2026-12-10 (Batch 1 item 1): move_items, copy_items, rename_item, new_folder and delete_items are files' actions,
  // search_in_files is search_files' kind text, file_view is nova_action file.view
  const names = await js<string[]>(page, 'novaTools(true).map(t=>t.name)');
  expect(names).toEqual(expect.arrayContaining(['files', 'search_files', 'open_file', 'nova_action']));
  for (const n of ['move_items', 'copy_items', 'rename_item', 'new_folder', 'delete_items', 'search_in_files', 'file_view']) expect(names, n).not.toContain(n);
  // the keys a typed tool does name the tool
  expect(await js<string[]>(page, "['side.rename','side.newdir','side.delete','side.copy','side.cut','side.paste','side.drag','side.dragcopy'].map(id=>NOVA_BY_TOOL[id])"))
    .toEqual(Array(8).fill('files'));
  expect(await js<string>(page, "NOVA_BY_TOOL['search.folder']")).toBe('search_files');
  expect(await js<boolean>(page, "novaActable('file.view')&&!NOVA_BY_TOOL['file.view']&&!NOVA_ACTS['file.view'].approve")).toBe(true);
  // "What Nova AI did" says each action in its own words, as the old tools' rows did
  const words = (name: string, args: unknown) => js<{ label: string; arg: string }>(page, `ndWords(${JSON.stringify(name)},${JSON.stringify(args)})`);
  expect(await words('files', { action: 'move', items: ['a/b.txt'], to: 'x/docs' })).toEqual({ label: 'Move to docs', arg: 'b.txt' });
  expect(await words('files', { action: 'copy', items: ['logo.png'], to: 'assets' })).toEqual({ label: 'Copy to assets', arg: 'logo.png' });
  expect(await words('files', { action: 'rename', items: ['a/notes.txt'], name: 'todo.txt' })).toEqual({ label: 'Rename', arg: 'notes.txt to todo.txt' });
  expect(await words('files', { action: 'new_folder', name: 'drafts' })).toEqual({ label: 'New folder', arg: 'drafts' });
  expect(await words('files', { action: 'delete', items: ['old.log'] })).toEqual({ label: 'Delete to Recycle Bin', arg: 'old.log' });
  expect(await words('search_files', { query: 'TODO', kind: 'text' })).toEqual({ label: 'Search in files', arg: 'TODO' });
  expect(await words('search_files', { query: 'src', kind: 'folder' })).toEqual({ label: 'Find folders', arg: 'src' });
  expect(await words('search_files', { query: 'app.js' })).toEqual({ label: 'Find files', arg: 'app.js' });
  // the old argument names still work (a model may send them): rename's item and new_name, new_folder's parent
  expect(await words('files', { action: 'rename', item: 'notes.txt', new_name: 'todo.txt' })).toEqual({ label: 'Rename', arg: 'notes.txt to todo.txt' });
  // "Undo later" shows on an approved success of the file actions (only delete asks)
  expect(await js<string[]>(page, '[...ND_UNDO]')).toEqual(['files']);
  // a call that names no action, or one files does not have, names the actions; rename takes one item
  expect(await run(page, 'files', { items: ['x'] })).toEqual({ error: 'Say move, copy, rename, delete or new_folder.' });
  if (w === 'app') expect(await run(page, 'files', { action: 'rename', items: ['a.txt', 'b.txt'], name: 'c.txt' })).toEqual({ error: 'Rename one item at a time.' });
  // search_in_files' text argument is read as a text search
  const t = await run(page, 'search_files', { text: 'zzqq-no-such-text-xx' });
  expect(t.ok).toBe(true);
  expect(t.said).toMatch(/^No file has that text\.|^Nothing found yet/);
  await js(page, 'spClose(true);true');
  // file.view: the option names the view; none open answers so
  await js(page, "closePeek(true);for(const t of tiles.filter(t=>t.kind==='file'))closeTile(t);true");
  expect(await run(page, 'nova_action', { id: 'file.view' })).toEqual({ error: 'Say preview, edit or diff.' });
  expect(await run(page, 'nova_action', { id: 'file.view', option: 'diff' })).toEqual({ error: 'No file is open in front.' });
  expect(errors).toEqual([]);
}]);

bodies.push(['nova_action win.grid arranges the windows in a grid at once (arranging needs no approval)', async (page, errors, w) => {
  await ready(page, w);
  await twoWindows(page);
  expect(new Set((await sizes(page)).map((s) => s.join('x'))).size).toBeGreaterThan(1);
  // a success says nothing more: Nova AI confirms it in a word or two ("Done.")
  expect(await run(page, 'nova_action', { id: 'win.grid' })).toEqual({ ok: true });
  // one cell size for every window: the grid's
  expect(new Set((await sizes(page)).map((s) => s.join('x'))).size).toBe(1);
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  // the other layouts, filling the board and the sidebar's width run at once too
  for (const id of ['win.cascade', 'win.cols', 'win.rows', 'win.focus', 'win.free', 'side.edge'])
    expect((await run(page, 'nova_action', { id })).needs_approval, id).toBeUndefined();
  expect(await run(page, 'nova_action', { id: 'win.max' })).toEqual({ ok: true, said: 'The front window fills the board.' });
  expect(await run(page, 'nova_action', { id: 'win.max' })).toEqual({ ok: true, said: 'The front window is back to its own size.' });
  expect(errors).toEqual([]);
}]);

bodies.push(['spoken approval: only the user\'s own words, said after Nova AI asked and while she is quiet, approve; a no takes it back; one at a time', async (page, errors, w) => {
  await ready(page, w);
  // two terminals, their shells started: Ctrl+C in a terminal is one of the actions that still ask
  await freshTerms(page, 2);
  const st = { id: 'term.ctrlc', window: ['1'] };
  const ask = async () => {
    const r = await run(page, 'nova_action', st);
    expect(r.needs_approval, JSON.stringify(r)).toBe(true);
    return r.phrase!;
  };
  const refusedNow = async (why: string) => expect((await run(page, 'nova_action', st)).error, why).toContain('I did not hear the approval');
  // a negation before the approval
  const phrase = await ask();
  expect(phrase).toMatch(/^I approve stopping the command in the .* window$/);
  await heard(page, "I don't approve stopping the command");
  await refusedNow('negated');
  await heard(page, 'I do not approve stopping the command');
  await refusedNow('negated');
  // "approve" alone, the subject of another action, or a generic word for one window is not this approval
  await heard(page, 'I approve');
  await refusedNow('no subject');
  await heard(page, 'I approve closing the search bar');
  await refusedNow('another subject');
  await heard(page, 'I approve stopping the window');
  await refusedNow('a generic word for one window');
  // said while Nova AI speaks (her own voice, or within 800 ms of it): not the user's approval
  await heard(page, 'I approve stopping the command', true);
  await refusedNow('while Nova AI speaks');
  // a caption that started before Nova AI finished asking (she has not spoken since the request): not an approval
  await js(page, "(()=>{const a=NAP.apr;a.at=performance.now()-3000;NAP.talking=false;NAP.talkEnd=a.at-1000;NAP.cap=null;novaHeard('I approve stopping the command',true);return true})()");
  await refusedNow('before Nova AI asked');
  // a later no takes it back, and so does "no" on its own
  await heard(page, 'I approve stopping the command');
  await heard(page, 'no wait, cancel');
  await refusedNow('taken back');
  await heard(page, 'I approve stopping the command');
  await heard(page, 'no');
  await refusedNow('a plain no');
  // telling Nova AI to stop takes it back too ("stop", "enough", "די", "מספיק")
  for (const stop of ['stop', 'Nova AI, enough', 'די', 'מספיק']) {
    await heard(page, 'I approve stopping the command');
    await heard(page, stop);
    await refusedNow(stop);
  }
  // "no problem" after the approval is no refusal; "approved" and "approval" count
  await heard(page, 'I approve stopping the command, no problem');
  expect(await run(page, 'nova_action', st)).toEqual({ ok: true });
  await ask();
  await heard(page, 'Approved, stopping the command');
  expect(await run(page, 'nova_action', st)).toEqual({ ok: true });
  // Hebrew "אל" alone is "to", never a refusal; "אל תעשה" is
  await ask();
  await heard(page, 'אני מאשר לעצור את הפקודה');
  await heard(page, 'תעביר אל הצד');
  expect(await run(page, 'nova_action', st)).toEqual({ ok: true });
  // ...also just before the approve word ("תעביר את X אל docs, מאשר" approves)
  await ask();
  await heard(page, 'לעצור אל הפקודה, מאשר');
  expect(await run(page, 'nova_action', st)).toEqual({ ok: true });
  await ask();
  await heard(page, 'אני מאשר לעצור את הפקודה');
  await heard(page, 'אל תעשה את זה');
  await refusedNow('אל תעשה');
  await js(page, 'NAP.apr=null;true');
  // a caption from before the request never counts
  await ask();
  await js(page, "NAP.cap={at:performance.now()-60000,clean:true,after:performance.now()-61000};novaHeard('I approve stopping the command',true);true");
  await refusedNow('from before the request');
  // too late: past 2 minutes the request is gone and the next call asks again
  await js(page, 'NAP.apr.at-=121000;true');
  await heard(page, 'I approve stopping the command');
  await ask();
  // one approval at a time: a second action that needs one is answered, and never replaces the first
  const paste = { id: 'term.paste', window: ['2'] };
  expect(await run(page, 'nova_action', paste)).toEqual(await oneAtATime(page));
  expect((await oneAtATime(page)).error).toContain(`(say "${phrase}") or cancel it`);
  expect(await js<string>(page, 'NAP.apr.phrase')).toBe(phrase);
  // actions that need no approval still run meanwhile (closing a panel too)
  const size = await js<number>(page, 'SET.size');
  expect(await run(page, 'nova_action', { id: 'app.bigger' })).toMatchObject({ ok: true });
  await js(page, `setSize(${size});true`);
  await js(page, "openPrefs('settings',true);true");
  expect(await run(page, 'close_panel', { what: 'settings' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!!PF.el')).toBe(false);
  // once the user refuses the first, the second may ask; an approval for the first then no longer runs it
  await heard(page, 'no');
  expect((await run(page, 'nova_action', paste)).phrase).toMatch(/^I approve pasting into the .* window$/);
  await heard(page, phrase);
  expect(await run(page, 'nova_action', st)).toEqual(await oneAtATime(page));
  await js(page, 'NAP.apr=null;true');
  // the log never has the phrase
  expect(await js<boolean>(page, "log.text().includes('I approve')")).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['generic words and counts approve only 3 or more things; one or two windows or items are named back', async (page, errors, w) => {
  await ready(page, w);
  await freshTerms(page, 2);
  // two windows: said by their names, never "2 windows"; generic words and counts drop for fewer than 3 things
  expect(await js<string>(page, 'novaWinsSay(hkOrder())')).not.toMatch(/\b2 windows\b/);
  expect(await js<string[]>(page, "novaSubject(['dagi','window','windows','2','two','items','קבצים'],2)")).toEqual(['dagi']);
  expect(await js<string[]>(page, "novaSubject(['window','windows','3'],3)")).toEqual(['window', 'windows', '3']);
  expect(await js<string>(page, "novaItemsSay(['a/x.txt','a/y.txt'])")).toBe('x.txt and y.txt');
  expect(await js<string>(page, "novaItemsSay(['a/x.txt','a/y.txt','a/z.txt'])")).toBe('3 items');
  // one window: its phrase's subject words have no generic word
  expect((await run(page, 'nova_action', { id: 'term.paste', window: ['1'] })).needs_approval).toBe(true);
  expect(await js<boolean>(page, "NAP.apr.words.some(novaGeneric)")).toBe(false);
  await js(page, 'NAP.apr=null;true');
  expect(errors).toEqual([]);
}]);

bodies.push(['closing windows by voice runs at once; a running one gets Nova\'s question, which only the user answers', async (page, errors, w) => {
  await ready(page, w);
  // (in the app a shell's first output makes it busy for 1.2 s, which would undo the states set below)
  await freshTerms(page, 3);
  // window 2 runs a command (as the shell's busy state says); the others are idle
  await js(page, "hkOrder().forEach((t,i)=>{t.state=i===1?'busy':'idle'});true");
  // no approval: the idle ones close at once, the running one gets the question on screen
  expect(await run(page, 'nova_action', { id: 'win.close', window: ['all'] })).toEqual({ ok: true, said: 'Nova asks first: answer the question on screen.' });
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  await expect.poll(() => js<number>(page, 'hkOrder().length')).toBe(1);
  expect(await js<boolean>(page, 'dialogOpen')).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => js<boolean>(page, 'dialogOpen')).toBe(false);
  expect(await js<number>(page, 'hkOrder().length')).toBe(1);
  // idle now: it closes at once, with no question
  await js(page, "hkOrder()[0].state='idle';true");
  expect(await run(page, 'nova_action', { id: 'win.close', window: ['1'] })).toEqual({ ok: true });
  await expect.poll(() => js<number>(page, 'hkOrder().length')).toBe(0);
  expect(await js<boolean>(page, 'dialogOpen')).toBe(false);
  // a Claude window (its session ends with it) always gets Nova's question
  await js(page, 'window.__ic=openAgent(rootPath);true');
  await expect.poll(() => js<boolean>(page, '!!(window.__ic.sess&&window.__ic.term)'), { timeout: 30_000 }).toBe(true);
  await js(page, "window.__ic.ag&&(window.__ic.ag.st='idle');true");
  expect(await run(page, 'nova_action', { id: 'win.close', window: ['1'] })).toEqual({ ok: true, said: 'Nova asks first: answer the question on screen.' });
  expect(await js<boolean>(page, 'dialogOpen')).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => js<boolean>(page, 'dialogOpen')).toBe(false);
  expect(await js<boolean>(page, 'tiles.includes(window.__ic)')).toBe(true);
  await js(page, 'closeTile(window.__ic);delete window.__ic;newTerm();true');
  expect(errors).toEqual([]);
}]);

bodies.push(['term.paste never goes into a Claude window; Ctrl+C reaches Claude only while it works and asks nothing', async (page, errors, w) => {
  await ready(page, w);
  await js(page, 'window.__ag=openAgent(rootPath);true');
  await expect.poll(() => js<boolean>(page, '!!(window.__ag.sess&&window.__ag.term)'), { timeout: 30_000 }).toBe(true);
  const id = await js<string>(page, 'window.__ag.wid');
  await js(page, 'window.__scr=AGP.screen;true');
  try {
    expect(await run(page, 'nova_action', { id: 'term.paste', window: [id] }))
      .toEqual({ error: 'Nova AI never pastes into a Claude window. To give Claude text, use send_to_claude.' });
    // the cockpit's model, read from the screen now: idle, or waiting on a question, refuses
    await js(page, "AGP.screen=l=>({...__scr(l),st:'idle',ask:null});true");
    expect((await run(page, 'nova_action', { id: 'term.ctrlc', window: [id] })).error).toContain('is not working, so there is nothing to stop');
    await js(page, "AGP.screen=l=>({...__scr(l),st:'waiting',ask:{menu:true,kind:'choice',q:'Pick one',opts:[]}});true");
    expect((await run(page, 'nova_action', { id: 'term.ctrlc', window: [id] })).error).toContain('is asking you something');
    expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
    // working: asks for the approval, and checks again before it sends (a question that came meanwhile stops it)
    await js(page, "AGP.screen=l=>({...__scr(l),st:'working',ask:null});true");
    const ask = await run(page, 'nova_action', { id: 'term.ctrlc', window: [id] });
    expect(ask.phrase).toMatch(/^I approve stopping Claude in the .* window$/);
    await heard(page, ask.phrase!);
    await js(page, "AGP.screen=l=>({...__scr(l),st:'waiting',ask:{menu:true,kind:'choice',q:'Pick one',opts:[]}});true");
    expect((await run(page, 'nova_action', { id: 'term.ctrlc', window: [id] })).error).toContain('is asking you something');
  } finally {
    await js(page, 'AGP.screen=window.__scr;NAP.apr=null;closeTile(window.__ag);delete window.__ag;true');
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['win.jump by id reaches a watch window, which the bar does not list; a missing bar number says so', async (page, errors, w) => {
  await ready(page, w);
  await js(page, `(()=>{const x={id:'wnova1',name:'nova watch',cmd:'echo hi',cwd:'',every:5};WT.list.push(x);
    WT.st[x.id]={out:null,prev:null,since:0,fresh:false,checking:false,err:false,nextAt:Date.now()+600000,showDiff:false,roll:false,demo:0};
    window.__wt=wtTile(x);window.__wx=x;return true})()`);
  try {
    if (!(await js<boolean>(page, "hkOrder().some(t=>t.kind!=='watch')"))) await js(page, 'newTerm();true');
    await expect.poll(() => js<boolean>(page, "hkOrder().some(t=>t.kind!=='watch')")).toBe(true);
    // the watch window keeps its own window id
    const id = await js<string>(page, 'window.__wt.wid');
    expect(id).toMatch(/^w\d+$/);
    const list = (await run(page, 'list_windows', {})) as Answer & { items: { id: string; kind: string; bar?: number }[] };
    expect(list.items.find((x) => x.id === id)).toMatchObject({ kind: 'watch' });
    expect(list.items.find((x) => x.id === id)!.bar).toBeUndefined();
    await js(page, 'bringToFront(hkOrder()[0]);true');
    expect(await run(page, 'nova_action', { id: 'win.jump', window: [id] })).toEqual({ ok: true });
    expect(await js<boolean>(page, 'front===window.__wt')).toBe(true);
    // by number, also while the watch is in front
    expect(await run(page, 'nova_action', { id: 'win.jump', n: 9 })).toEqual({ error: 'There is no window 9 in the bar.' });
    expect(await run(page, 'nova_action', { id: 'win.jump', n: 1 })).toEqual({ ok: true });
  } finally {
    await js(page, 'closeTile(window.__wt);WT.list=WT.list.filter(x=>x!==window.__wx);delete WT.st[window.__wx.id];delete window.__wt;delete window.__wx;true');
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['windows by name, number, several or all: minimize, restore, fold and unfold several at once', async (page, errors, w) => {
  await ready(page, w);
  await freshTerms(page, 3);
  const names = await js<string[]>(page, 'hkOrder().map(novaWinName)');
  const mz = () => js<boolean[]>(page, 'hkOrder().map(t=>!!t.mz)');
  const folded = () => js<boolean[]>(page, "hkOrder().map(t=>t.el.classList.contains('min'))");
  // two windows by their bar numbers, at once (minimizing needs no approval)
  const mini = await run(page, 'nova_action', { id: 'win.minimize', window: ['1', '2'] });
  // a success says nothing more: Nova AI only confirms it in a word or two
  expect(mini).toEqual({ ok: true });
  expect(await mz()).toEqual([true, true, false]);
  // restore: at once, every minimized window when none is named
  expect(await run(page, 'nova_action', { id: 'win.minimize', direction: 'restore' })).toEqual({ ok: true });
  expect(await mz()).toEqual([false, false, false]);
  // all of them, folded at once
  expect(await run(page, 'nova_action', { id: 'win.fold', window: ['all'] })).toEqual({ ok: true });
  expect(await folded()).toEqual([true, true, true]);
  // the same call again unfolds them (the direction follows what they are); one named direction
  expect(await run(page, 'nova_action', { id: 'win.fold', window: ['all'] })).toEqual({ ok: true });
  expect(await folded()).toEqual([false, false, false]);
  expect((await run(page, 'nova_action', { id: 'win.fold', window: '1, 3', direction: 'fold' })).ok).toBe(true);
  expect(await folded()).toEqual([true, false, true]);
  expect((await run(page, 'nova_action', { id: 'win.fold', window: ['1'], direction: 'fold' })).said).toBe('Those windows are folded already.');
  expect(await run(page, 'nova_action', { id: 'win.foldall', direction: 'unfold' })).toEqual({ ok: true });
  expect(await folded()).toEqual([false, false, false]);
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  // by a name several windows share: Nova AI asks which, nothing closes (closing needs no approval)
  if (names.filter((n) => n === names[2]).length > 1) {
    const one = await run(page, 'nova_action', { id: 'win.close', window: [names[2] + ' window'] });
    expect(one.choices, JSON.stringify(one)).toBeTruthy();
    expect(await js<number>(page, 'hkOrder().length')).toBe(3);
  }
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  // wrong targets: answered, nothing runs
  expect((await run(page, 'nova_action', { id: 'win.minimize', window: ['7'] })).error).toBe('There is no window 7 in the bar.');
  expect((await run(page, 'nova_action', { id: 'win.minimize', window: ['zzqq-none'] })).error).toContain('No window is called');
  expect((await run(page, 'nova_action', { id: 'win.max', window: ['all'] })).error).toBe('That works on one window at a time. Which one?');
  expect((await run(page, 'nova_action', { id: 'win.grid', window: ['1'] })).error).toContain('takes no window');
  expect((await run(page, 'nova_action', { id: 'win.minimize', direction: 'sideways' })).error).toBe('Say minimize or restore.');
  expect(await mz()).toEqual([false, false, false]);
  expect(errors).toEqual([]);
}]);

bodies.push(['window-targeted close and jump: by number, at once; an unsaved file is refused', async (page, errors, w, sandbox) => {
  await ready(page, w);
  // a terminal that is still starting counts as running, and a running one gets Nova's question on screen instead
  await freshTerms(page, 2);
  // win.jump by window number: at once
  expect(await run(page, 'nova_action', { id: 'win.jump', window: ['1'] })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'front===hkOrder()[0]')).toBe(true);
  // close window 2 (not the front one)
  await js(page, 'window.__w2=hkOrder()[1];true');
  expect(await run(page, 'nova_action', { id: 'win.close', window: ['2'] })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  await expect.poll(() => js<boolean>(page, 'tiles.includes(window.__w2)')).toBe(false);
  expect(await js<number>(page, 'hkOrder().length')).toBe(1);
  // a file with unsaved changes: refused, nothing asked
  const file = w === 'app' ? path.join(sandbox!, 'alpha', 'README.md') : await js<string>(page, "dfull(Object.keys(FILES).find(k=>k.endsWith('.md')))");
  await js(page, `(()=>{const t=openFileTile(${JSON.stringify(file)});window.__ft=t;bringToFront(t);return true})()`);
  await expect.poll(() => js<boolean>(page, '!!window.__ft.view')).toBe(true);
  await js(page, 'window.__ft.view.dirty=true;true');
  const dirty = await run(page, 'nova_action', { id: 'win.close' });
  expect(dirty.error).toContain('has unsaved changes');
  expect(await js<boolean>(page, '!NAP.apr&&!dialogOpen&&tiles.includes(window.__ft)')).toBe(true);
  await js(page, 'window.__ft.view.dirty=false;closeTile(window.__ft);delete window.__ft;delete window.__w2;true');
  expect(errors).toEqual([]);
}]);

bodies.push(['window ids: list_windows describes each window; ids stay through reorder and other closes; close and minimize by id', async (page, errors, w) => {
  await ready(page, w);
  // (a shell still starting counts as running and would get Nova's question instead of closing)
  await freshTerms(page, 3);
  type Win = { id: string; kind: string; title: string; project?: string; state?: string; bar?: number; front?: boolean; minimized?: boolean; folded?: boolean };
  const list = async () => (await run(page, 'list_windows', {})) as Answer & { items: Win[]; count: number };
  const l0 = await list();
  expect(l0.ok).toBe(true);
  expect(l0.count).toBe(3);
  expect(l0.said).toBe('3 windows');
  const ids = l0.items.map((x) => x.id);
  expect(new Set(ids).size).toBe(3);
  for (const x of l0.items) {
    expect(x.id).toMatch(/^w\d+$/);
    expect(x.kind).toBe('terminal');
    expect(['running', 'idle']).toContain(x.state);
    expect(x.title).toBeTruthy();
    // no paths: the project is a folder name
    expect(x.project ?? '').not.toMatch(/[\\/]/);
  }
  expect(l0.items.map((x) => x.bar)).toEqual([1, 2, 3]);
  expect(l0.items.filter((x) => x.front).length).toBe(1);
  // the same ids the windows carry, never shown on screen
  expect(await js<string[]>(page, 'hkOrder().map(t=>t.wid)')).toEqual(ids);
  expect(await js<boolean>(page, `document.body.innerText.includes(${JSON.stringify(ids[0])})`)).toBe(false);
  // reorder (the bar's order changes) and close another: the ids stay with their windows
  await js(page, `(()=>{const t=tiles.find(t=>t.wid===${JSON.stringify(ids[2])});tiles.splice(tiles.indexOf(t),1);tiles.unshift(t);return true})()`);
  expect(await js<string[]>(page, 'hkOrder().map(t=>t.wid)')).toEqual([ids[2], ids[0], ids[1]]);
  expect(await run(page, 'nova_action', { id: 'win.close', window: [ids[0]] })).toEqual({ ok: true });
  await expect.poll(() => js<string[]>(page, 'hkOrder().map(t=>t.wid)')).toEqual([ids[2], ids[1]]);
  const l1 = await list();
  expect(l1.items.map((x) => x.id)).toEqual([ids[2], ids[1]]);
  // a closed window's id is gone and never reused
  expect((await run(page, 'nova_action', { id: 'win.minimize', window: [ids[0]] })).error).toContain(`No window has the id ${ids[0]}`);
  await js(page, 'newTerm();true');
  await expect.poll(() => js<number>(page, 'hkOrder().length')).toBe(3);
  const fresh = await js<string>(page, `hkOrder().find(t=>!${JSON.stringify(ids)}.includes(t.wid)).wid`);
  expect(ids).not.toContain(fresh);
  // minimize a list of ids at once; list_windows shows it
  expect(await run(page, 'nova_action', { id: 'win.minimize', window: [ids[1], ids[2]] })).toEqual({ ok: true });
  expect(await js<boolean[]>(page, `[${JSON.stringify(ids[1])},${JSON.stringify(ids[2])},${JSON.stringify(fresh)}].map(id=>!!tiles.find(t=>t.wid===id).mz)`)).toEqual([true, true, false]);
  expect((await list()).items.filter((x) => x.minimized).map((x) => x.id).sort()).toEqual([ids[1], ids[2]].sort());
  // ids win over names, and work for one-window actions too
  expect(await run(page, 'nova_action', { id: 'win.jump', window: [fresh] })).toEqual({ ok: true });
  expect(await js<string>(page, 'front.wid')).toBe(fresh);
  await js(page, "for(const t of tiles)if(t.mz)restore(t,true);true");
  // Nova AI's log has the tool's word, never an id
  expect(await js<boolean>(page, `JSON.stringify(log.entries().filter(e=>e.area==='nova')).includes(${JSON.stringify(JSON.stringify(ids[1]))})`)).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['newly reachable keys: terminal scroll and copy, the search bar\'s mode and options, close_panel', async (page, errors, w) => {
  await ready(page, w);
  await js(page, "if(!hkOrder().some(t=>t.kind==='term'))newTerm();true");
  await expect.poll(() => js<boolean>(page, "hkOrder().some(t=>t.kind==='term'&&!!t.term)")).toBe(true);
  await js(page, "(()=>{const t=hkOrder().find(t=>t.kind==='term');bringToFront(t);hkFocus(t);t.term.clearSelection();return true})()");
  // at once: scroll, and copy says when nothing is selected
  expect(await run(page, 'nova_action', { id: 'term.scroll', direction: 'top' })).toEqual({ ok: true });
  expect((await run(page, 'nova_action', { id: 'term.copy' })).error).toContain('Nothing is selected');
  expect((await run(page, 'nova_action', { id: 'term.scroll', direction: 'left' })).error).toBe('Say up, down, top or bottom.');
  // Ctrl+C asks first, and the short form is enough
  const cc = await run(page, 'nova_action', { id: 'term.ctrlc' });
  expect(cc.phrase).toMatch(/^I approve stopping the command in the .* window$/);
  expect(cc.said).toContain('Ask the user to approve it: "I approve stopping" is enough');
  await js(page, 'NAP.apr=null;true');
  // the search bar: switch the mode, then an option of search in files
  expect(await run(page, 'nova_action', { id: 'search.mode' })).toEqual({ error: 'The search bar is not open.' });
  expect(await run(page, 'nova_action', { id: 'search.names' })).toEqual({ ok: true });
  expect(await run(page, 'nova_action', { id: 'search.toggles', option: 'case' })).toEqual({ error: 'Those are options of search in files; switch the search bar first (search.mode).' });
  expect(await run(page, 'nova_action', { id: 'search.mode' })).toEqual({ ok: true, said: 'The search bar searches in files.' });
  expect(await run(page, 'nova_action', { id: 'search.toggles', option: 'whole word' })).toEqual({ ok: true, said: 'Whole word is on.' });
  expect(await js<boolean>(page, 'SP.st.ww')).toBe(true);
  expect(await run(page, 'nova_action', { id: 'search.toggles', option: 'whole word' })).toEqual({ ok: true, said: 'Whole word is off.' });
  expect((await run(page, 'nova_action', { id: 'search.toggles', option: 'bold' })).error).toBe('Say case, word or regex.');
  // closing the search bar runs at once (the user, 2026-12-08); close_panel closes it by name, at once too
  expect(await run(page, 'nova_action', { id: 'search.close' })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'SP.open')).toBe(false);
  expect(await run(page, 'nova_action', { id: 'search.names' })).toEqual({ ok: true });
  expect(await run(page, 'close_panel', { what: 'search' })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'SP.open')).toBe(false);
  // Settings: its sections, then closed by name
  expect(await run(page, 'close_panel', { what: 'settings' })).toEqual({ ok: true, said: 'Settings is not open.' });
  expect(await run(page, 'nova_action', { id: 'app.settings' })).toEqual({ ok: true });
  expect((await run(page, 'nova_action', { id: 'app.sections' })).said).toMatch(/^Settings shows /);
  expect(await run(page, 'close_panel', { what: 'settings' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!!PF.el')).toBe(false);
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  expect((await run(page, 'close_panel', { what: 'everything' })).error).toMatch(/^Say which: settings, /);
  // a picture or video action with none open says so
  expect((await run(page, 'nova_action', { id: 'file.play' })).error).toBeTruthy();
  expect(errors).toEqual([]);
}]);

bodies.push(['a skipped, an unknown or a missing id is an error, and nothing runs', async (page, errors, w) => {
  await ready(page, w);
  await js(page, 'window.__run={...HK_RUN};window.__hits=[];for(const k in HK_RUN)HK_RUN[k]=()=>window.__hits.push(k)');
  try {
    for (const args of [{ id: 'term.undo' }, { id: 'nope' }, {}, { id: 'nova.talk' }, { id: 'agent.answer' }, { id: 42 }, { id: 'side.delete' }]) {
      const r = await run(page, 'nova_action', args);
      expect(r.error, JSON.stringify(args)).toBeTruthy();
      expect(r.ok).toBeUndefined();
    }
    expect((await run(page, 'nova_action', { id: 'term.undo' })).error).toContain("the shell's own line editing");
    // an id a typed tool does names the tool
    expect((await run(page, 'nova_action', { id: 'side.delete' })).error).toBe('nova_action does not do side.delete; the files tool does.');
    expect((await run(page, 'nova_action', { id: 'app.escape' })).error).toContain('the close_panel tool does');
    // win.jump needs its number
    expect((await run(page, 'nova_action', { id: 'win.jump' })).error).toBe('Say which window, 1 to 9.');
    expect((await run(page, 'nova_action', { id: 'win.jump', n: 12 })).error).toBe('Say which window, 1 to 9.');
    expect(await js<string[]>(page, 'window.__hits')).toEqual([]);
    // a tool Nova AI does not have, and one that throws: still an answer, never a throw
    expect((await run(page, 'no_such_tool', {})).error).toBeTruthy();
    await js(page, "NOVA_TOOLS.__boom={decl:{name:'__boom'},run:()=>{throw new Error('boom')}};true");
    expect((await run(page, '__boom', {})).error).toContain('boom');
  } finally {
    await js(page, 'delete NOVA_TOOLS.__boom;Object.assign(HK_RUN,window.__run);true');
  }
  // the log has the tool and ok, never the arguments
  await run(page, 'nova_action', { id: 'zz-private-zz' });
  expect(await js<boolean>(page, "log.text().includes('zz-private-zz')")).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['a toast is the error: win.close with no window in front', async (page, errors, w) => {
  await ready(page, w);
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  expect(await run(page, 'nova_action', { id: 'win.close' })).toEqual({ error: 'No window in front' });
  expect(await run(page, 'nova_action', { id: 'win.foldall' })).toEqual({ error: 'No windows' });
  // a window again for the next tests
  await js(page, 'newTerm();true');
  expect(errors).toEqual([]);
}]);

bodies.push(['while Nova asks a question on screen nothing runs, approved or not: Nova AI never answers it', async (page, errors, w) => {
  await ready(page, w);
  await freshTerms(page, 2);
  await twoWindows(page);
  // an approval asked for (and given) before the question came up
  const n0 = await js<number>(page, 'hkOrder().length');
  const stop = { id: 'term.ctrlc', window: ['1'] };
  const ask = await run(page, 'nova_action', stop);
  expect(ask.needs_approval).toBe(true);
  await heard(page, ask.phrase!);
  await js(page, "window.__q=askChoice('A question','Its body',[['a','First'],['b','Second',true]]);true");
  await expect.poll(() => js<boolean>(page, 'dialogOpen')).toBe(true);
  expect((await run(page, 'nova_action', stop)).error).toContain('Answer it first');
  expect((await run(page, 'nova_action', { id: 'win.close', window: ['1'] })).error).toContain('Answer it first');
  expect((await run(page, 'nova_action', { id: 'win.grid' })).error).toContain('Answer it first');
  expect((await run(page, 'nova_action', { id: 'app.settings' })).error).toContain('Answer it first');
  expect(new Set((await sizes(page)).map((s) => s.join('x'))).size).toBeGreaterThan(1);
  expect(await js<number>(page, 'hkOrder().length')).toBe(n0);
  await page.keyboard.press('Escape');
  await expect.poll(() => js<boolean>(page, 'dialogOpen')).toBe(false);
  await js(page, 'NAP.apr=null;true');
  expect(errors).toEqual([]);
}]);

bodies.push(['input-free actions run as from their keys: Settings, the text size, the sidebar, search, the cockpit', async (page, errors, w) => {
  await ready(page, w);
  expect(await run(page, 'nova_action', { id: 'app.settings' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!!PF.el')).toBe(true);
  await js(page, 'closePrefs(true);true');
  const size = await js<number>(page, 'SET.size');
  try {
    const r = await run(page, 'nova_action', { id: 'app.bigger' });
    expect(r).toEqual({ ok: true, said: `Nova text size ${Math.min(24, size + 1)} pixels` });
    expect(await js<number>(page, 'SET.size')).toBe(Math.min(24, size + 1));
  } finally {
    await js(page, `setSize(${size});true`);
  }
  // a toggle says where it left things
  const folded = await js<boolean>(page, 'SIDE.collapsed');
  // folding it and showing it both run at once
  expect(await run(page, 'nova_action', { id: 'app.sidebar' })).toEqual({ ok: true, said: folded ? 'The sidebar is shown.' : 'The sidebar is folded.' });
  await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(!folded);
  expect(await run(page, 'nova_action', { id: 'app.sidebar' })).toEqual({ ok: true, said: folded ? 'The sidebar is folded.' : 'The sidebar is shown.' });
  await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(folded);
  // an action that would do nothing says why: the search bar never opens over Settings
  await js(page, "openPrefs('settings',true);true");
  const over = await run(page, 'nova_action', { id: 'search.names' });
  expect(over.ok).toBeUndefined();
  expect(over.error).toContain('Settings is open');
  expect(await js<boolean>(page, 'SP.open')).toBe(false);
  await js(page, 'closePrefs(true);true');
  expect(await run(page, 'nova_action', { id: 'search.names' })).toEqual({ ok: true });
  expect(await js<string>(page, "SP.open&&SP.mode")).toBe('names');
  // closing panels runs at once too (the user, 2026-12-08)
  expect(await run(page, 'nova_action', { id: 'search.close' })).toEqual({ ok: true });
  expect(await js<boolean>(page, 'SP.open')).toBe(false);
  const panel = await js<boolean>(page, '!!CK.panel');
  expect(await run(page, 'nova_action', { id: 'agent.panel' })).toEqual({ ok: true, said: panel ? 'The agent panel is closed.' : 'The agent panel is open.' });
  expect(await js<boolean>(page, '!!CK.panel')).toBe(!panel);
  expect((await run(page, 'nova_action', { id: 'agent.panel' })).said).toBe(panel ? 'The agent panel is open.' : 'The agent panel is closed.');
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  // the Claude list's close is fine when it is not open; its open says why it cannot
  expect(await run(page, 'nova_action', { id: 'claude.close' })).toEqual({ ok: true });
  expect(await run(page, 'nova_action', { id: 'claude.open' })).toEqual({ error: 'The Claude list is not open' });
  // the bar's menu opens without a pointer, and close_panel closes an open menu at once (no approval)
  expect(await run(page, 'nova_action', { id: 'win.layouts' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!!menu')).toBe(true);
  expect(await run(page, 'close_panel', { what: 'menu' })).toEqual({ ok: true });
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  await expect.poll(() => js<boolean>(page, '!menu')).toBe(true);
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
  expect(by.resume_claude.parameters.required).toBeUndefined();
  expect(by.resume_claude.parameters.properties.which.type).toBe('array');
  expect(by.resume_claude.parameters.properties.count.type).toBe('integer');
  // the target is optional (the front or only Claude window); the tools say which one is for an open window
  expect(by.send_to_claude.parameters.required).toEqual(['instructions']);
  expect(by.send_to_claude.description).toMatch(/already open/);
  // a busy Claude gets the task later only with when_free and the user's own "I approve waiting": a boolean, never required
  expect(by.send_to_claude.parameters.properties.when_free.type).toBe('boolean');
  expect(by.send_to_claude.parameters.properties.when_free.description).toMatch(/I approve waiting/);
  expect(by.send_to_claude.description).toMatch(/A card tracks the task\.$/);
  expect(by.open_claude.description).toMatch(/send_to_claude/);
  expect(by.list_projects.parameters).toBeUndefined();
  // 15,349 with nova_tool, 16,000 with ship, 16,685 with scripts, 17,452 with media, 17,868 with the map entries machine, pin, file_menu, diff, recent and zoom, 18,070 with reopen, terminal and git, 18,156 with replace_in_files, 18,273 with new_file (2026-12-09), 16,310 with the file tools merged, 16,971 with show (2026-12-10; the limit 25,000), 17,336 with its kinds pad and time, 17,717 with answer and news, 17,824 with digest (measured in the demo, 2026-12-10), 17,834 with the nova.chime key (measured in the demo, 2026-12-11), 18,271 with show's kinds error and claude (measured in the demo, 2026-12-11), 18,738 with plan and command (measured in the demo, 2026-12-11), 19,025 with task and when_free (measured in the demo, 2026-12-11), 19,224 with claude_usage and claude_model (measured in the demo, 2026-12-11)
  expect(JSON.stringify(await js(page, 'novaTools(true)')).length).toBeLessThan(25_000);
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
  // two good matches: Nova AI asks, never guesses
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

bodies.push(['open_terminal opens a terminal in the project named, else in the sidebar folder', async (page, errors, w) => {
  await ready(page, w);
  const proj = w === 'app' ? 'alpha' : 'orbit-api';
  const n0 = await js<number>(page, "tiles.filter(t=>t.kind==='term').length");
  // the project's folder is found first (the app lists it from the disk)
  await expect.poll(async () => (await js<Answer>(page, `novaRunTool('open_terminal',{project:${JSON.stringify(proj)}})`)).ok, { timeout: 15_000 }).toBe(true);
  await expect.poll(() => js<boolean>(page, `tiles.some(t=>t.kind==='term'&&baseName(t.cwd||'')===${JSON.stringify(proj)})`)).toBe(true);
  expect((await run(page, 'open_terminal', {})).said).toBe('Opened a terminal in the sidebar folder.');
  expect(await js<number>(page, "tiles.filter(t=>t.kind==='term').length")).toBeGreaterThanOrEqual(n0 + 2);
  expect((await run(page, 'open_terminal', { project: 'zzzz-none' })).error).toBeTruthy();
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
  // no hidden folders (the sandbox's own .nova-e2e)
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

bodies.push(['the same call again in the same turn is answered, not run twice; a success says it is done', async (page, errors, w) => {
  await ready(page, w);
  await js(page, `(()=>{window.__hits=[];window.__ans=[];window.__ta=novaToolAnswer;novaToolAnswer=(id,r)=>{__ans.push([id,r])};
    NOVA_TOOLS.__hit={decl:{name:'__hit'},run:a=>{__hits.push(a.x);return a.x==='bad'?{error:'no'}:{ok:true}}};
    NOVA_TOOLS.use_app_was=NOVA_TOOLS.use_app;NOVA_TOOLS.use_app={decl:{name:'use_app'},run:()=>{__hits.push('use');return{ok:true}}};
    NOVA_LAST_RUN=null;return true})()`);
  try {
    await js(page, `(()=>{novaToolCall({id:'r1',name:'__hit',args:{x:'a',y:1},turn:4});
      novaToolCall({id:'r2',name:'__hit',args:{y:1,x:'a'},turn:4});
      novaToolCall({id:'r3',name:'__hit',args:{x:'a',y:1},turn:5});
      novaToolCall({id:'r4',name:'__hit',args:{x:'bad'},turn:5});novaToolCall({id:'r5',name:'__hit',args:{x:'bad'},turn:5});
      novaToolCall({id:'r6',name:'use_app',args:{action:'scroll'},turn:5});novaToolCall({id:'r7',name:'use_app',args:{action:'scroll'},turn:5});
      novaToolCall({id:'r8',name:'__hit',args:{x:'c'}});novaToolCall({id:'r9',name:'__hit',args:{x:'c'}});
      return NOVA_TQ.then(()=>true)})()`);
    // r2 repeats r1 (same args in any order, same turn): not run; a new turn, an error and a step run again;
    // without a turn (not from a live session) nothing is held back
    expect(await js<string[]>(page, '__hits')).toEqual(['a', 'a', 'bad', 'bad', 'use', 'use', 'c', 'c']);
    const ans = await js<[string, Record<string, unknown>][]>(page, '__ans');
    expect(ans.map(a => a[0])).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9']);
    expect(ans[0][1].ok).toBe(true);
    expect(String(ans[0][1].done)).toContain('Do not call it again');
    expect(ans[0][1].repeated).toBeUndefined();
    expect(ans[1][1].repeated).toBe(true);
    expect(String(ans[1][1].done)).toContain('not run again');
    expect(ans[3][1]).toEqual({ error: 'no' });
  } finally {
    await js(page, 'novaToolAnswer=window.__ta;delete NOVA_TOOLS.__hit;NOVA_TOOLS.use_app=NOVA_TOOLS.use_app_was;delete NOVA_TOOLS.use_app_was;NOVA_LAST_RUN=null;NOVA_CALLS.clear();true');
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
  await js(page, "window.__grid=HK_RUN['win.next'];HK_RUN['win.next']=()=>new Promise(()=>{});true");
  try {
    const [took, r] = await js<[number, Answer]>(page, "(async()=>{const t=performance.now();const r=await novaRunTool('nova_action',{id:'win.next'},{cancelled:false,t0:performance.now()-26500});return [performance.now()-t,r]})()");
    expect(took).toBeLessThan(2000);
    // still running: no state is reported (it would be the one before)
    expect(r).toEqual({ ok: true, said: 'Nova is still doing it.' });
  } finally {
    await js(page, "HK_RUN['win.next']=window.__grid;true");
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['typing into Claude: no Enter when a menu came up meanwhile; Esc clears what Nova thinks is typed', async (page, errors, w) => {
  await ready(page, w);
  // the demo's Claude window opened without a command types its sample prompt ("Add rate limiting ...") 500 ms later,
  // one key at a time through the same write: with a command it types nothing, so only Nova AI's writes are recorded
  await js(page, "window.__ct=openAgent(rootPath,REAL?{}:{cmd:'claude'});true");
  await expect.poll(() => js<boolean>(page, '!!(window.__ct.sess&&window.__ct.term)'), { timeout: 30_000 }).toBe(true);
  // the screen shows a menu, read as AGP reads one: waiting with the menu as its question
  await js(page, `(()=>{const t=window.__ct;window.__wr=[];window.__w0=t.sess.write;t.sess.write=d=>{__wr.push(d)};
    window.__scr=AGP.screen;AGP.screen=l=>({...__scr(l),st:'waiting',ask:{menu:true,kind:'choice',q:'Pick one',opts:[]}});return true})()`);
  try {
    await js(page, "novaType(window.__ct,'hello');true");
    await expect.poll(() => js<string>(page, "$('#toast').textContent"), { timeout: 5_000 }).toContain('did not press Enter');
    // Nova AI wrote the text and no Enter. xterm's own replies to the starting shell (a cursor position report,
    // ESC[1;1R, for its device status query) go through the same write and are no typing of Nova AI's
    expect(await js<string[]>(page, "__wr.filter(d=>!/^\\x1b\\[[\\d;?]*[Rcn]$/.test(d))")).toEqual(['hello']);
    expect(await js<boolean>(page, '!!window.__ct.novaTyping')).toBe(false);
    // the text left in the box counts as typed, so Nova AI never adds a second text to it
    expect(await js<string>(page, 'window.__ct.ckLine')).toBe('hello');
  } finally {
    await js(page, 'AGP.screen=window.__scr;window.__ct.sess.write=window.__w0;true');
  }
  // Esc, Ctrl+U and Ctrl+C clear the line Nova keeps for the input box; an arrow key does not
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

test.describe('Nova AI acts (app)', { tag: ['@app', '@nova', '@hotkeys'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));

  test('a tool call from the session reaches the page and its answer goes back (the sandbox tool exchange)', async ({ app }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await ready(page, 'app');
    await twoWindows(page);
    await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
    await js(page, "desktop.nova.novaKeyAdd('Tools','ok-tool-1').then(()=>true)");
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
      expect(call.name).toBe('nova_action');
      expect(call.args).toEqual({ id: 'win.grid' });
      expect(ev.filter((e) => e.t === 'state').map((e) => e.s)).toContain('working');
      // arranging needs no approval (the controller's ruling, 2026-12-07): the grid ran at once, one cell size for every
      // window, and no approval was asked for
      expect(new Set((await sizes(page)).map((s) => s.join('x'))).size).toBe(1);
      expect(ev.some((e) => e.t === 'heard')).toBe(true);
      // the answer reached the fake Gemini (no error in it): it said "Done."
      expect(ev.some((e) => e.t === 'said' && e.done && e.text === 'Done.')).toBe(true);
      expect(ev.some((e) => e.t === 'toolcancel')).toBe(false);
      // the log has the tool's word, never its arguments
      expect(await js<boolean>(page, "log.text().includes('win.grid')||log.text().includes('I approve')")).toBe(false);
      expect(await js<boolean>(page, 'NAP.apr===null')).toBe(true);
    } finally {
      await js(page, 'if(window.__ne){novaEvent=window.__ne;delete window.__ne;}if(NOVA.live)novaStop();true');
      await expect.poll(() => js<boolean>(page, 'NOVA.live'), { timeout: 15_000 }).toBe(false);
      await js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
      await js(page, "NOVA.auto=true;novaApply();store.set(NOVA_KEY,null);true");
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('spoken approval through the session\'s own events: state and caption pieces via novaEvent, also a caption after the call', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await ready(page, 'app');
    // a session as the page sees it, fed by hand through novaEvent (no helper sets NAP); the answers are caught
    // a terminal whose Ctrl+C (one of the actions that still ask) is counted, not sent
    await freshTerms(page, 1);
    await js(page, "(()=>{const t=hkOrder()[0];window.__cc=0;window.__cw=t.sess.write;t.sess.write=d=>{if(d==='\\x03')__cc++;else return __cw.call(t.sess,d)};window.__ct=t;return true})()");
    await js(page, "window.__ans=[];window.__ta=novaToolAnswer;novaToolAnswer=(id,r)=>{__ans.push([id,r])};NOVA.live=true;window.__id=++NOVA.sess;true");
    const ev = (m: Record<string, unknown>) => js(page, `novaEvent(__id,${JSON.stringify(m)});true`);
    const call = (id: string) => ev({ t: 'tool', id, name: 'nova_action', args: { id: 'term.ctrlc', window: ['1'] } });
    const sent = () => js<number>(page, '__cc');
    const answer = (id: string) => expect.poll(() => js<[string, Answer][]>(page, `__ans.filter(a=>a[0]===${JSON.stringify(id)})`), { timeout: 10_000 }).toHaveLength(1)
      .then(() => js<Answer>(page, `__ans.find(a=>a[0]===${JSON.stringify(id)})[1]`));
    /* Nova AI asks (speaks after the request), then goes quiet for longer than the 800 ms rule */
    const novaAsks = async () => {
      await ev({ t: 'state', s: 'speaking' });
      await ev({ t: 'said', text: 'Say: I approve stopping the command.', done: true });
      await ev({ t: 'state', s: 'listening' });
      await page.waitForTimeout(1000);
    };
    try {
      await ev({ t: 'state', s: 'listening' });
      // the first call asks for the phrase
      await call('c1');
      expect((await answer('c1')).needs_approval).toBe(true);
      // the user says it before Nova AI asked for it (she has not spoken since the request): no approval
      await ev({ t: 'heard', text: 'I approve stopping the command', done: true });
      await call('c2');
      expect((await answer('c2')).error).toContain('I did not hear the approval');
      expect(await sent()).toBe(0);
      // Nova AI asks; words said while she still speaks are no approval
      await ev({ t: 'state', s: 'speaking' });
      await ev({ t: 'heard', text: 'I approve', done: false });
      await ev({ t: 'heard', text: 'I approve stopping the command', done: true });
      await ev({ t: 'state', s: 'listening' });
      await page.waitForTimeout(1000);
      await call('c3');
      expect((await answer('c3')).error).toContain('I did not hear the approval');
      expect(await sent()).toBe(0);
      // Nova AI asks again, then the user says it in pieces once she is quiet: the call runs
      await novaAsks();
      await ev({ t: 'heard', text: 'I approve', done: false });
      await ev({ t: 'heard', text: 'I approve stopping', done: false });
      await ev({ t: 'heard', text: 'I approve stopping the command', done: true });
      await call('c4');
      expect(await answer('c4')).toEqual({ ok: true, done: 'Done: nova_action term.ctrlc finished. Do not call it again for this request.' });
      expect(await sent()).toBe(1);
      // a caption that comes after the call (the transcript lags): the call waits for it, up to 3 s
      await call('c5');
      expect((await answer('c5')).needs_approval).toBe(true);
      await novaAsks();
      await call('c6');
      await page.waitForTimeout(500);
      await ev({ t: 'heard', text: 'I approve stopping', done: false });
      await ev({ t: 'heard', text: 'I approve stopping the command, no problem', done: true });
      expect(await answer('c6')).toEqual({ ok: true, done: 'Done: nova_action term.ctrlc finished. Do not call it again for this request.' });
      expect(await sent()).toBe(2);
      // the log never has a phrase or a caption
      expect(await js<boolean>(page, "log.text().includes('I approve')")).toBe(false);
    } finally {
      await js(page, "novaEvent(__id,{t:'ended',reason:'stopped'});novaToolAnswer=window.__ta;delete window.__ta;window.__ct.sess.write=window.__cw;delete window.__ct;true");
    }
    expect(await js<boolean>(page, 'NOVA.live||!!NAP.apr')).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a tool event after the page let its session go is still answered', async ({ app }) => {
    const { page } = app;
    await ready(page, 'app');
    // the answer goes to nova_tool_result, which says no session took it
    await js(page, "window.__sent=[];window.__tr=desktop.nova.novaToolResult;desktop.nova.novaToolResult=(id,r)=>{__sent.push([id,r]);return window.__tr(id,r)};true");
    try {
      await js(page, "novaEvent(NOVA.sess+100,{t:'tool',id:'77',name:'nova_action',args:{id:'win.grid'}});true");
      await expect.poll(() => js<unknown[]>(page, '__sent')).toEqual([['77', { error: 'Nova AI stopped.' }]]);
    } finally {
      await js(page, 'desktop.nova.novaToolResult=window.__tr;delete window.__tr;true');
    }
    expect(await js<boolean>(page, "desktop.nova.novaToolResult('78',{ok:true})")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI acts: the Claude tools (app)', { tag: ['@app', '@nova', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('open_claude types the instructions once Claude is ready; send_to_claude never types into a waiting or working one; claude_status', async ({ app, sandbox }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await expect.poll(() => js(page, "REAL&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
    await ready(page, 'app');
    // the real Claude windows (the fake Claude), not the plain shell the other tests use
    await js(page, 'makeAgent=window.__realAgent;true');
    const alpha = path.join(sandbox, 'alpha'), beta = path.join(sandbox, 'beta'), notes = path.join(sandbox, 'notes');
    const logA = path.join(sandbox, '.nova-e2e', 'nova-a.jsonl'), logB = path.join(sandbox, '.nova-e2e', 'nova-b.jsonl');
    const logN = path.join(sandbox, '.nova-e2e', 'nova-n.jsonl');
    const ctrlA = path.join(sandbox, '.nova-e2e', 'nova-a.ctrl');
    const prompts = (f: string) => records(f).filter((r) => r.ev === 'prompt').map((r) => r.text);
    // what was typed (not Nova's own redraw request or a terminal's reply to a query)
    const keys = (f: string) => records(f).filter((r) => r.ev === 'key' && !/^[\x1b\x0c]/.test(r.data ?? '')).map((r) => r.data).join('');
    try {
      // an ambiguous project: Nova AI asks, nothing opens
      fs.mkdirSync(path.join(sandbox, 'gamma-one'));
      fs.mkdirSync(path.join(sandbox, 'gamma-two'));
      const n0 = await js<number>(page, "tiles.filter(t=>t.kind==='agent').length");
      const amb = await run(page, 'open_claude', { project: 'gamma', instructions: 'push' });
      expect(amb.ok).toBeUndefined();
      expect(amb.choices).toEqual(['gamma-one', 'gamma-two']);
      expect(await js<number>(page, "tiles.filter(t=>t.kind==='agent').length")).toBe(n0);
      expect((await run(page, 'open_claude', { project: 'zzzz-none' })).error).toBeTruthy();

      // open_claude with instructions: typed once Claude sits idle at its input box, then Enter
      // (the fake's turn lasts until Nova has read it at work: Nova reads the screen on a few timers, a turn of 1.2 s can
      // be over before the first of them under load, and a turn Nova never saw working ends idle, not finished)
      await useFake(page, logA, { FAKE_CLAUDE_CTRL: ctrlA, FAKE_CLAUDE_HOLD: '1' });
      const r = await run(page, 'open_claude', { project: 'alpha', instructions: 'push' });
      expect(r.ok).toBe(true);
      expect(r.said).toContain('alpha');
      await expect.poll(() => prompts(logA), { timeout: 60_000 }).toEqual(['push']);
      expect(keys(logA)).toBe('push\r');
      await expect.poll(() => js<string>(page, `${claudeIn(alpha)}?.ag?.st`), { timeout: 20_000 }).toBe('working');
      fs.writeFileSync(ctrlA, 'finish');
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
      expect(sent).toEqual({ ok: true, said: 'Claude in alpha started on it.', task: expect.stringMatching(/^t\d+$/) });
      await expect.poll(() => prompts(logA), { timeout: 20_000 }).toEqual(['push', 'push']);
      // by its id from list_windows; with no target and several Claude windows: the front one if it is Claude, else
      // the choices (never a guess)
      const wid = await js<string>(page, `${claudeIn(alpha)}.wid`);
      // that push holds too (FAKE_CLAUDE_HOLD): it works until the test says finish. Read as send_to_claude reads it
      // (the screen again): t.ag.st alone can still be the state from before the push until the cockpit's next read,
      // which is how this step passed before while Claude was still working
      const why = `(r=>r.ok?'ok':r.why)(novaClaudeReady(${claudeIn(alpha)}))`;
      await expect.poll(() => js<string>(page, why), { timeout: 20_000 }).toContain('is working');
      fs.writeFileSync(ctrlA, 'finish');
      await expect.poll(() => js<string>(page, why), { timeout: 30_000 }).toBe('ok');
      expect(await run(page, 'send_to_claude', { target: wid, instructions: 'push' })).toEqual({ ok: true, said: 'Claude in alpha started on it.', task: expect.stringMatching(/^t\d+$/) });
      await expect.poll(() => prompts(logA), { timeout: 20_000 }).toEqual(['push', 'push', 'push']);
      expect((await run(page, 'send_to_claude', { target: 'w999', instructions: 'push' })).error).toContain('No window has the id');
      await js(page, "front=tiles.find(t=>t.kind!=='agent'&&hkLive(t))||null;true");
      const pick = await run(page, 'send_to_claude', { instructions: 'push' });
      expect(pick.error).toContain('Which one');
      expect((pick as Answer & { choices: string[] }).choices.length).toBeGreaterThan(1);
      // a project without a Claude window, and nothing to send
      fs.rmSync(path.join(sandbox, 'gamma-one'), { recursive: true, force: true });
      expect((await run(page, 'send_to_claude', { target: 'gamma-two', instructions: 'hi' })).error).toBe('No Claude window is open in gamma-two.');
      expect((await run(page, 'send_to_claude', { target: 'alpha', instructions: '  ' })).error).toBeTruthy();
      // Nova AI's own log lines have the tool's line, never what was typed or named (other areas log their own way)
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
    const log = path.join(sandbox, '.nova-e2e', 'nova-trust.jsonl');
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
      // a background note never becomes a later call's answer: nova_action win.next still answers ok
      expect(await run(page, 'nova_action', { id: 'win.next' })).toEqual({ ok: true });
    } finally {
      await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))ckEnd(t);true");
      await js(page, "store.set('canvas-terminal-agent-cmd',null);true");
      await rmFree(delta);
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI acts: open_claude called off (app)', { tag: ['@app', '@nova', '@cockpit'] }, () => {
  test('called off while it waits for Claude: the window stays, a note says nothing was typed, and nothing is typed later', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await expect.poll(() => js(page, "REAL&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 }).toBe(true);
    await ready(page, 'app');
    await js(page, 'makeAgent=window.__realAgent;true');
    const echo = path.join(sandbox, 'echo');
    fs.mkdirSync(echo, { recursive: true });
    const log = path.join(sandbox, '.nova-e2e', 'nova-off.jsonl');
    const prompts = () => records(log).filter((r) => r.ev === 'prompt').map((r) => r.text);
    try {
      // Claude asks to trust the folder, so the call waits inside itself
      await useFake(page, log, { FAKE_CLAUDE_TRUST: '1' });
      await js(page, "window.__ctx={cancelled:false};window.__oc=novaRunTool('open_claude',{project:'echo',instructions:'push'},window.__ctx);true");
      await expect.poll(() => js<string>(page, `${claudeIn(echo)}?.ag?.st`), { timeout: 30_000 }).toBe('waiting');
      await js(page, 'window.__ctx.cancelled=true;true');
      expect(await js<Answer>(page, 'window.__oc')).toEqual({ error: 'Called off.', task: expect.stringMatching(/^t\d+$/) });
      // its task (slice 6) is not sent, with the note's words
      expect(await js<string[]>(page, '[tkCur().st,tkCur().why]')).toEqual(['off', 'Claude in echo is open; Nova AI typed nothing.']);
      expect(await js<string>(page, "$('#toast').textContent")).toBe('Claude in echo is open; Nova AI typed nothing');
      expect(await js<boolean>(page, `!!${claudeIn(echo)}`)).toBe(true);
      // the user answers the question later: Nova AI types nothing
      await js(page, `${claudeIn(echo)}.term.input('1')`);
      await expect.poll(() => records(log).some((x) => x.ev === 'pick'), { timeout: 20_000 }).toBe(true);
      await page.waitForTimeout(1500);
      expect(prompts()).toEqual([]);
    } finally {
      await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))ckEnd(t);true");
      await js(page, "store.set('canvas-terminal-agent-cmd',null);true");
      await rmFree(echo);
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI acts (demo)', { tag: ['@demo', '@nova', '@hotkeys'] }, () => {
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
    // numbered, so resume_claude's which can name them
    expect(rs.items[0]).toMatch(/^1\. nebula-app: /);
    expect(rs.items[1]).toMatch(/^2\. nebula-app: /);
    const resumed = (id: string) => js<number>(page, `tiles.filter(t=>t.kind==='agent'&&t.state!=='dead'&&t.agentCmd==='claude --resume ${id}').length`);
    // resuming runs at once (opening needs no approval), with a short answer
    expect(await resumed('a3f9c2e1-5b7d-4c1a-9e3f-1d2b3c4d5e6f')).toBe(0);
    expect(await run(page, 'resume_claude', { project: 'nebula-app' })).toEqual({ ok: true, said: 'Resumed Paste into the sidebar root.' });
    expect(await resumed('a3f9c2e1-5b7d-4c1a-9e3f-1d2b3c4d5e6f')).toBe(1);
    expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
    // one already open only comes to the front
    expect(await run(page, 'resume_claude', { project: 'nebula-app' })).toEqual({ ok: true, said: 'That session is already open; it is in front now.' });
    // by words of the session's title
    expect((await run(page, 'resume_claude', { project: 'nebula-app', which: 'activity bar' })).said).toBe('Resumed Activity bar.');
    expect((await run(page, 'resume_claude', { project: 'nebula-app', which: '9' })).error).toBe('nebula-app has 3 recent sessions.');
    expect(preview.consoleErrors).toEqual([]);
  });

  test('resume_claude opens several sessions at once: the newest N of all projects, or a list of numbers; open ones are skipped', async ({ preview }) => {
    const { page } = preview;
    await ready(page, 'demo');
    await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))closeTile(t);true");
    const open = () => js<number>(page, "tiles.filter(t=>t.kind==='agent'&&t.state!=='dead'&&!t.el.classList.contains('closing')&&/^claude --resume /.test(t.agentCmd||'')).length");
    await expect.poll(open).toBe(0);
    const all = (await run(page, 'recent_sessions', {})) as Answer & { items: string[] };
    expect(all.items.length).toBeGreaterThanOrEqual(4);
    // the newest 4 across all projects, at once, with a short answer
    expect(await run(page, 'resume_claude', { count: 4 })).toEqual({ ok: true, said: 'Resumed 4 sessions.' });
    expect(await open()).toBe(4);
    // a list of numbers, one of them already open: only the new one opens, and the answer says so
    const two = await run(page, 'resume_claude', { which: ['1', '5'] });
    expect(two.ok).toBe(true);
    expect(two.said).toMatch(/^Resumed .*\. One was already open\.$/);
    expect(await open()).toBe(5);
    // all of them open already: nothing opens
    expect(await run(page, 'resume_claude', { which: ['2', '3'] })).toEqual({ ok: true, said: 'Those sessions are already open.' });
    // limits
    expect((await run(page, 'resume_claude', { count: 9 })).error).toBe('Nova AI resumes at most 8 sessions at once.');
    expect((await run(page, 'resume_claude', { count: 0 })).error).toBe('Say how many sessions, 1 to 8.');
    expect((await run(page, 'resume_claude', { which: ['99'] })).error).toMatch(/recent sessions\.$/);
    expect(await open()).toBe(5);
    await js(page, "for(const t of tiles.filter(t=>t.kind==='agent'))closeTile(t);true");
    expect(preview.consoleErrors).toEqual([]);
  });

  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('the approval verb alone approves the one pending action; another subject beside it does not', async ({ preview }) => {
    const v = (text: string, act: string, words: string[]) =>
      js<string | null>(preview.page, `novaVerdict(novaToks(${JSON.stringify(text)}),${JSON.stringify(words)},novaVerbsOf(${JSON.stringify(act)}))`);
    const act = 'deleting test-delete.txt', words = ['test-delete.txt', 'test', 'delete', 'txt'];
    expect(await v('I approve deleting', act, words)).toBe('yes');
    expect(await v('I approve deleting it', act, words)).toBe('yes');
    expect(await v('I approve delete', act, words)).toBe('yes');
    expect(await v('approve deleting test-delete.txt', act, words)).toBe('yes');
    expect(await v('מאשר מחיקה', act, words)).toBe('yes');
    // the verb with another subject, a bare approve, a negation or a cancel never approve
    expect(await v('I approve deleting settings', act, words)).toBeNull();
    expect(await v('I approve', act, words)).toBeNull();
    expect(await v('I approve closing', act, words)).toBeNull();
    expect(await v('I do not approve deleting', act, words)).toBe('no');
    expect(await v('I approve deleting, wait', act, words)).toBe('no');
  });

  test('the bare verb and its -ing form both approve, for every verb that asks, and never another verb', async ({ preview }) => {
    const bare: Record<string, string> = { closing: 'close', folding: 'fold', unfolding: 'unfold', minimizing: 'minimize', filling: 'fill', restoring: 'restore',
      arranging: 'arrange', stacking: 'stack', cascading: 'cascade', stopping: 'stop', pasting: 'paste', saving: 'save', hiding: 'hide', resetting: 'reset',
      opening: 'open', deleting: 'delete', moving: 'move', copying: 'copy', renaming: 'rename', resuming: 'resume', pushing: 'push', killing: 'kill',
      ending: 'end', changing: 'change', pausing: 'pause', removing: 'remove', restarting: 'restart', discarding: 'discard', clearing: 'clear',
      answering: 'answer', pulling: 'pull', switching: 'switch', replacing: 'replace', running: 'run', committing: 'commit', starting: 'start' };
    const res = await js<{ missing: string[]; own: string[]; other: string[] }>(preview.page, `(()=>{const bare=${JSON.stringify(bare)},verbs=[...NOVA_VERBS];
      const hit=(v,w)=>novaVerdict(novaToks('I approve '+w),['zzsubject'],novaVerbsOf(v+' a thing'))==='yes';
      const out={missing:verbs.filter(v=>!bare[v]).concat(Object.keys(bare).filter(v=>!NOVA_VERBS.has(v))),own:[],other:[]};
      for(const v of Object.keys(bare)){
        for(const w of [v,bare[v]])if(!hit(v,w))out.own.push(v+':'+w);
        for(const u of Object.keys(bare))if(u!==v)for(const w of [u,bare[u]])if(hit(v,w))out.other.push(v+' accepts '+w);}
      return out;})()`);
    expect(res.missing).toEqual([]);
    expect(res.own).toEqual([]);
    expect(res.other).toEqual([]);
  });

  test('an app-only action answers that it needs the app', async ({ preview }) => {
    const { page } = preview;
    await ready(page, 'demo');
    expect(await run(page, 'nova_action', { id: 'file.app' })).toEqual({ error: 'Only in the Nova app.' });
    expect(preview.consoleErrors).toEqual([]);
  });
});

/**
 * Nova AI acts: search and files. Files only under the sidebar folder: a path outside it or with ".." in it is refused
 * before anything is looked up; a name that fits two things asks. Move, copy and rename run at once; delete runs only
 * after the user said the approval phrase (no question on screen; to the Recycle Bin only).
 */
type Listed = Answer & { items?: string[]; count?: number };
const runL = (page: Page, name: string, args: unknown) => run(page, name, args) as Promise<Listed>;
const write = (p: string, text: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

test.describe('Nova AI acts: search and files (app)', { tag: ['@app', '@nova', '@sidebar', '@search'] }, () => {
  test.describe.configure({ mode: 'serial' });

  test('catalog: the file tools with their parameters', async ({ app }) => {
    const { page } = app;
    await ready(page, 'app');
    const tools = await js<{ name: string; description: string; parameters?: any }[]>(page, 'novaTools()');
    const by = Object.fromEntries(tools.map((t) => [t.name, t]));
    for (const n of ['search_files', 'open_file', 'project_status', 'files'])
      expect(by[n]?.description, n).toBeTruthy();
    // one tool for the sidebar's file actions (2026-12-10: move_items, copy_items, rename_item, new_folder and
    // delete_items before), one search for names and text, the file view in nova_action
    for (const n of ['search_in_files', 'move_items', 'copy_items', 'rename_item', 'new_folder', 'delete_items', 'file_view']) expect(by[n], n).toBeUndefined();
    expect(by.files.parameters.required).toEqual(['action']);
    expect(by.files.parameters.properties.action.enum).toEqual(['move', 'copy', 'rename', 'delete', 'new_folder']);
    expect(by.files.parameters.properties.items.type).toBe('array');
    expect(by.files.parameters.properties).not.toHaveProperty('confirmed');
    // only delete asks (the user, 2026-12-08); move, copy, rename and closing a panel run at once
    expect(by.files.description).toContain("Only delete asks the user's spoken approval; it goes to the Recycle Bin.");
    expect(by.files.description).toContain('copy keeps the original');
    // routing lines (2026-12-10, after the merge's eval): a new file is nova_tool's new_file, never a folder;
    // "make yourself smaller" is Nova AI's own size, not Nova's text
    expect(by.files.description).toContain('(a new file: nova_tool new_file)');
    expect(by.nova_settings.parameters.properties.size.description).toContain('Your own size');
    for (const n of ['close_panel', 'resume_claude']) expect(by[n].description, n).not.toContain('approval');
    expect(by.search_files.parameters.properties.kind.enum).toEqual(['file', 'folder', 'text']);
    expect(by.search_files.parameters.properties.folder.type).toBe('string');
    expect(by.search_files.parameters.required).toEqual(['query']);
    const act = by.nova_action;
    expect(act.description).toContain('\nfile.view: Show the open file as Preview, Edit or Diff [option: preview, edit or diff]');
    expect(act.parameters.properties.option.description).toContain('file.view: preview, edit or diff');
    expect(act.description).toContain('\napp.smaller: Smaller text, the same way (not you: nova_settings size)');
    // the app's catalog as sent (its app-only actions in): measured 13,286 characters on 2026-12-07, 15,349 with nova_tool and 16,000 with ship and 16,685 with scripts and 17,452 with media and 17,868 with the first map entries and 18,070 with reopen, terminal and git and 18,156 with replace_in_files and 18,273 with new_file on 2026-12-09, 18,568 with terminal find; 16,310 with the file tools merged and shorter descriptions and 16,456 with three routing lines and 16,971 with show (2026-12-10, the limit raised to 25,000 for Nova AI's cards), 17,717 with show's kinds pad, time, answer and news, 17,824 with digest (measured in the demo, 2026-12-10), 17,834 with the nova.chime key (measured in the demo, 2026-12-11), 18,271 with show's kinds error and claude (measured in the demo, 2026-12-11), 18,738 with plan and command (measured in the demo, 2026-12-11), 19,025 with task and when_free (measured in the demo, 2026-12-11), 19,224 with claude_usage and claude_model (measured in the demo, 2026-12-11)
    expect(JSON.stringify(tools).length).toBeLessThan(25_000);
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
      // the closed window's process may still hold its folder for a moment (EPERM): try again until it lets go
      await expect.poll(() => { try { fs.rmSync(path.join(sandbox, 'team'), { recursive: true, force: true }); return true; } catch { return false; } }, { timeout: 15_000 }).toBe(true);
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('project_status, search by name and by kind, search in files, open_file and nova_action file.view', async ({ app, sandbox }) => {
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
      expect((await run(page, 'search_files', { kind: 'text', query: 'x', project: 'gamma' })).choices).toEqual(['gamma-one', 'gamma-two']);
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
    const g = await runL(page, 'search_files', { kind: 'text', query: 'A test project', project: 'alpha' });
    expect(g.ok).toBe(true);
    expect(g.said).toBe('1 match in 1 file in alpha');
    expect(g.items).toEqual([path.join('alpha', 'README.md') + ':3: A test project, changed.']);
    expect(await js<string>(page, "SP.open&&SP.mode==='content'&&SP.st.q")).toBe('A test project');
    await js(page, 'spClose(true);true');
    expect((await runL(page, 'search_files', { kind: 'text', query: 'A test project', project: 'beta' })).said).toBe('No file in beta has that text.');
    await js(page, 'spClose(true);true');
    // the log never has the words searched for
    expect(await js<boolean>(page, "log.text().includes('zzqqxx')||log.text().includes('A test project')")).toBe(false);

    // open_file by path and by name; a folder is not a file
    const op = await run(page, 'open_file', { path_or_name: 'alpha/README.md' });
    expect(op).toEqual({ ok: true, said: `Opened ${path.join('alpha', 'README.md')}.` });
    const readme = path.join(sandbox, 'alpha', 'README.md');
    const tile = `tiles.find(t=>t.kind==='file'&&FS.norm(t.path)===FS.norm(${JSON.stringify(readme)}))`;
    await expect.poll(() => js<boolean>(page, `!!${tile}?.view?.tab`)).toBe(true);
    // file.view switches the front file window's tab (the file_view tool before 2026-12-10)
    expect(await run(page, 'nova_action', { id: 'file.view', option: 'edit' })).toEqual({ ok: true });
    expect(await js<string>(page, `${tile}.view.tab`)).toBe('Edit');
    expect((await run(page, 'nova_action', { id: 'file.view', option: 'diff' })).ok).toBe(true);
    expect(await js<string>(page, `${tile}.view.tab`)).toBe('Diff');
    expect((await run(page, 'nova_action', { id: 'file.view', option: 'sideways' })).error).toBeTruthy();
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
      ['files', { action: 'move', items: ['nova-out/../alpha/README.md'], to: 'nova-out/dest' }],
      ['files', { action: 'move', items: ['nova-out/a.txt'], to: '..' }],
      ['files', { action: 'move', items: ['nova-out/a.txt'], to: 'nova-out/dest/...' }],
      ['files', { action: 'move', items: ['nova-out/a.txt'], to: path.dirname(sandbox) }],
      ['files', { action: 'copy', items: [path.join(path.dirname(sandbox), 'x.txt')], to: 'nova-out/dest' }],
      ['files', { action: 'copy', items: ['C:\\Windows\\win.ini'], to: 'nova-out/dest' }],
      ['files', { action: 'copy', items: ['C:win.ini'], to: 'nova-out/dest' }],
      ['open_file', { path_or_name: '..\\..\\x.txt' }],
      ['open_file', { path_or_name: path.join(path.dirname(sandbox), 'x.txt') }],
      ['files', { action: 'delete', items: [sandbox] }],
      ['files', { action: 'delete', items: ['nova-out/a.txt/..'] }],
      ['files', { action: 'rename', items: [sandbox], name: 'x' }],
      ['files', { action: 'rename', items: ['nova-out/a.txt'], name: '../b.txt' }],
      ['files', { action: 'new_folder', to: '..', name: 'x' }],
    ];
    for (const [tool, args] of refused) {
      const r = await run(page, tool, args);
      expect(r.ok, tool + ' ' + JSON.stringify(args)).toBeUndefined();
      expect(r.error, tool + ' ' + JSON.stringify(args)).toBeTruthy();
    }
    expect((await run(page, 'files', { action: 'move', items: ['nova-out/a.txt'], to: '..' })).error).toContain('..');
    expect((await run(page, 'files', { action: 'move', items: ['nova-out/a.txt'], to: path.dirname(sandbox) })).error).toContain('only inside the sidebar folder');
    // no question came up and nothing moved
    expect(await js<boolean>(page, 'dialogOpen')).toBe(false);
    expect(fs.readdirSync(box).sort()).toEqual(['a.txt', 'dest']);
    expect(fs.readdirSync(path.join(box, 'dest'))).toEqual([]);
    expect(fs.existsSync(path.join(sandbox, 'alpha', 'README.md'))).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('files move and copy run at once, with no approval and nothing asked on screen; a taken name keeps both', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await ready(page, 'app');
    const box = path.join(sandbox, 'nova-move');
    write(path.join(box, 'a.txt'), 'a\n');
    write(path.join(box, 'b.txt'), 'b\n');
    fs.mkdirSync(path.join(box, 'dest'), { recursive: true });
    const mv = { items: ['nova-move/a.txt'], to: 'nova-move/dest' };

    // the first call moves it (a toast from something else before it is not the answer); no question on screen
    await js(page, "toast('Unrelated note');true");
    expect(await run(page, 'files', { action: 'move', ...mv })).toEqual({ ok: true });
    expect(await js<boolean>(page, 'dialogOpen||!!NAP.apr')).toBe(false);
    expect(fs.existsSync(path.join(box, 'a.txt'))).toBe(false);
    expect(fs.readFileSync(path.join(box, 'dest', 'a.txt'), 'utf8')).toBe('a\n');
    // the same move again: refused, it is there already
    expect((await run(page, 'files', { action: 'move', items: ['nova-move/dest/a.txt'], to: 'nova-move/dest' })).error).toContain('already');

    // copy
    const cp = { items: ['nova-move/b.txt'], to: 'nova-move/dest' };
    expect(await run(page, 'files', { action: 'copy', ...cp })).toEqual({ ok: true });
    expect(fs.existsSync(path.join(box, 'b.txt'))).toBe(true);
    expect(fs.readFileSync(path.join(box, 'dest', 'b.txt'), 'utf8')).toBe('b\n');

    // a name already there: both are kept, and the answer says so
    expect(await run(page, 'files', { action: 'copy', ...cp })).toEqual({ ok: true, said: 'b.txt was already in dest, so the copied one got a number added; both are kept.' });
    expect(fs.readdirSync(path.join(box, 'dest')).filter((n) => n.startsWith('b')).length).toBe(2);

    // a call called off: nothing moves
    const off = await js<Answer>(page, "novaRunTool('files',{ action: 'move', items:['nova-move/b.txt'],to:'nova-move/dest' },{cancelled:true})");
    expect(off.error).toBeTruthy();
    expect(fs.existsSync(path.join(box, 'b.txt'))).toBe(true);

    // a folder into itself, and a move to where it is already: refused
    expect((await run(page, 'files', { action: 'move', items: ['nova-move/dest'], to: 'nova-move/dest' })).error).toContain('into itself');
    expect((await run(page, 'files', { action: 'move', items: ['nova-move/dest/a.txt'], to: 'nova-move/dest' })).error).toContain('already');
    expect(await js<boolean>(page, 'dialogOpen||!!NAP.apr')).toBe(false);
    // Nova AI's log lines never have the names
    expect(await js<boolean>(page, "JSON.stringify(log.entries().filter(e=>e.area==='nova')).includes('a.txt')")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('files delete sends to the Recycle Bin only after the spoken approval, with no question on screen; unsaved changes stop it', async ({ app, sandbox }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await ready(page, 'app');
    const box = path.join(sandbox, 'nova-del');
    const name = 'nova-bin-' + Date.now() + '.txt', file = path.join(box, name);
    write(file, 'bin\n');
    const del = { items: ['nova-del/' + name] };

    const ask = await run(page, 'files', { action: 'delete', ...del });
    expect(ask.needs_approval).toBe(true);
    expect(ask.phrase).toBe(`I approve deleting ${name}`);
    expect(await js<boolean>(page, 'dialogOpen')).toBe(false);
    expect(fs.existsSync(file)).toBe(true);
    // not heard: nothing deleted
    expect((await run(page, 'files', { action: 'delete', ...del })).error).toContain('I did not hear the approval');
    // "approve" with another subject, or taken back: nothing deleted
    await heard(page, 'I approve closing settings');
    expect((await run(page, 'files', { action: 'delete', ...del })).error).toContain('I did not hear the approval');
    await heard(page, `I approve deleting ${name}`);
    await heard(page, 'no, cancel that');
    expect((await run(page, 'files', { action: 'delete', ...del })).error).toContain('I did not hear the approval');
    expect(fs.existsSync(file)).toBe(true);

    // two items are named back: "2 items" or "the files" is no approval; from 3 the count and "items" are enough
    for (const g of ['g1.txt', 'g2.txt', 'g3.txt']) write(path.join(box, g), 'g\n');
    await js(page, 'NAP.apr=null;true');
    const two = { items: ['nova-del/g1.txt', 'nova-del/g2.txt'] };
    expect((await run(page, 'files', { action: 'delete', ...two })).phrase).toBe('I approve deleting g1.txt and g2.txt');
    await heard(page, 'I approve deleting 2 items');
    expect((await run(page, 'files', { action: 'delete', ...two })).error).toContain('I did not hear the approval');
    await heard(page, 'I approve deleting the files');
    expect((await run(page, 'files', { action: 'delete', ...two })).error).toContain('I did not hear the approval');
    await js(page, 'NAP.apr=null;true');
    const three = { items: ['nova-del/g1.txt', 'nova-del/g2.txt', 'nova-del/g3.txt'] };
    expect((await run(page, 'files', { action: 'delete', ...three })).phrase).toBe('I approve deleting 3 items');
    expect(await js<boolean>(page, "NAP.apr.words.includes('3')&&NAP.apr.words.includes('items')")).toBe(true);
    await js(page, 'NAP.apr=null;true');
    expect(['g1.txt', 'g2.txt', 'g3.txt'].every((g) => fs.existsSync(path.join(box, g)))).toBe(true);
    for (const g of ['g1.txt', 'g2.txt', 'g3.txt']) fs.rmSync(path.join(box, g));

    // an open file with unsaved changes in it: refused before any request
    await js(page, `(()=>{const t=openFileTile(${JSON.stringify(file)});window.__ft=t;return true})()`);
    await expect.poll(() => js<boolean>(page, '!!window.__ft.view')).toBe(true);
    await js(page, 'window.__ft.view.dirty=true;NAP.apr=null;true');
    expect((await run(page, 'files', { action: 'delete', ...del })).error).toBe(`${name} has unsaved changes. Save or close it first; nothing was deleted.`);
    expect(await js<boolean>(page, '!!NAP.apr')).toBe(false);
    await js(page, 'window.__ft.view.dirty=false;closeTile(window.__ft);delete window.__ft;true');

    // approved: to the Recycle Bin, no question on screen (a toast from something else meanwhile is not the answer)
    await heard(page, (await run(page, 'files', { action: 'delete', ...del })).phrase!);
    await js(page, "toast('Unrelated note');true");
    expect(await run(page, 'files', { action: 'delete', ...del })).toEqual({ ok: true });
    expect(await js<boolean>(page, 'dialogOpen')).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
    expect(takeFromRecycleBin(box, name.replace('.txt', ''))).toBe(1);
    expect(app.consoleErrors).toEqual([]);
  });

  test('files new_folder and rename: a named folder and a rename at once, never over a taken name', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page, 'app');
    const box = path.join(sandbox, 'nova-names');
    fs.mkdirSync(box, { recursive: true });
    expect(await run(page, 'files', { action: 'new_folder', to: 'nova-names', name: 'made-by-nova' })).toEqual({ ok: true, said: 'Created made-by-nova in nova-names.' });
    expect(fs.statSync(path.join(box, 'made-by-nova')).isDirectory()).toBe(true);
    expect((await run(page, 'files', { action: 'new_folder', to: 'nova-names', name: 'Made-By-Nova' })).error).toContain('already there');
    expect((await run(page, 'files', { action: 'new_folder', to: 'nova-names', name: 'a/b' })).error).toBeTruthy();
    expect((await run(page, 'files', { action: 'new_folder', to: 'nova-names', name: 'a:b' })).error).toBeTruthy();
    expect(fs.readdirSync(box)).toEqual(['made-by-nova']);
    write(path.join(box, 'taken.txt'), 't\n');
    expect(await run(page, 'files', { action: 'rename', items: ['nova-names/made-by-nova'], name: 'renamed' })).toEqual({ ok: true });
    expect(fs.readdirSync(box).sort()).toEqual(['renamed', 'taken.txt']);
    // a taken name and a bad one are refused
    expect((await run(page, 'files', { action: 'rename', items: ['nova-names/renamed'], name: 'taken.txt' })).error).toContain('already there');
    expect((await run(page, 'files', { action: 'rename', items: ['nova-names/renamed'], name: '..' })).error).toBeTruthy();
    expect(await js<boolean>(page, '!!NAP.apr')).toBe(false);
    expect(fs.readdirSync(box).sort()).toEqual(['renamed', 'taken.txt']);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI acts: search and files (demo)', { tag: ['@demo', '@nova', '@sidebar', '@search'] }, () => {
  test("the search bar Nova AI opened closes once she acts on what she found; one the user typed in stays", async ({ preview }) => {
    const { page } = preview;
    await ready(page, 'demo');
    const open = () => js<boolean>(page, 'SP.open');
    await runL(page, 'search_files', { query: 'server.ts' });
    expect(await open()).toBe(true);
    // another search or a listing keeps it
    await runL(page, 'project_status', { project: 'nebula-app' });
    expect(await open()).toBe(true);
    // an act closes it
    expect((await run(page, 'open_file', { path_or_name: 'server.ts' })).ok).toBe(true);
    await expect.poll(open).toBe(false);
    await js(page, "tiles.filter(t=>t.kind==='file').forEach(t=>closeTile(t));true");
    // the user typed in it: it is theirs and stays
    await runL(page, 'search_files', { query: 'server.ts' });
    expect(await open()).toBe(true);
    await page.locator('.spot input').first().pressSequentially('x');
    expect((await run(page, 'open_file', { path_or_name: 'server.ts' })).ok).toBe(true);
    expect(await open()).toBe(true);
    await js(page, "spClose(true);tiles.filter(t=>t.kind==='file').forEach(t=>closeTile(t));true");
  });

  test('search, open_file, file.view, project_status and a move on the fake folder (at once); the app-only actions say so', async ({ preview }) => {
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
    const g = await runL(page, 'search_files', { kind: 'text', query: 'createServer', project: 'nebula' });
    expect(g.ok).toBe(true);
    expect(g.items).toContain('nebula-app/src/server.ts:5: export function createServer() {');
    await js(page, 'spClose(true);true');

    expect(await run(page, 'open_file', { path_or_name: 'server.ts' })).toEqual({ ok: true, said: 'Opened nebula-app/src/server.ts.' });
    const tile = "tiles.find(t=>t.kind==='file'&&t.path==='~/Code/nebula-app/src/server.ts')";
    await expect.poll(() => js<boolean>(page, `!!${tile}?.view?.tab`)).toBe(true);
    expect((await run(page, 'nova_action', { id: 'file.view', option: 'diff' })).ok).toBe(true);
    expect(await js<string>(page, `${tile}.view.tab`)).toBe('Diff');
    expect(await run(page, 'nova_action', { id: 'file.view', option: 'preview' })).toEqual({ error: 'server.ts has no Preview view.' });
    await js(page, `closeTile(${tile});true`);
    // a name that fits two files asks
    expect((await run(page, 'open_file', { path_or_name: 'README.md' })).choices?.length).toBeGreaterThan(1);

    const st = await runL(page, 'project_status', { project: 'nebula-app' });
    expect(st.ok).toBe(true);
    expect(st.said).toMatch(/^nebula-app, branch main: \d+ changed files?, 2 commits to push\.$/);

    // move: at once, no approval, no question on screen
    const mv = { items: ['scripts/notes.md'], to: 'pixel-notes' };
    expect(await run(page, 'files', { action: 'move', ...mv })).toEqual({ ok: true });
    expect(await js<boolean>(page, '!dialogOpen&&!NAP.apr')).toBe(true);
    expect(await js<boolean[]>(page, "['scripts/notes.md' in FILES,'pixel-notes/notes.md' in FILES]")).toEqual([false, true]);
    expect((await run(page, 'files', { action: 'move', items: ['../x'], to: 'pixel-notes' })).error).toContain('..');
    for (const action of ['rename', 'delete'])
      expect(await run(page, 'files', { action, items: ['pixel-notes'], name: 'x' })).toEqual({ error: 'Only in the Nova app.' });
    // a call with no action, or an unknown one, names the actions
    expect(await run(page, 'files', { items: ['pixel-notes'] })).toEqual({ error: 'Say move, copy, rename, delete or new_folder.' });
    expect(await run(page, 'files', { action: 'zap', items: ['pixel-notes'] })).toEqual({ error: 'Say move, copy, rename, delete or new_folder.' });
    // new_folder works in the demo too (its fake folder; nova-map.spec.ts has more)
    expect(await run(page, 'files', { action: 'new_folder', to: 'pixel-notes', name: 'drafts' })).toEqual({ ok: true, said: 'Created drafts in pixel-notes.' });
    expect(await js<boolean>(page, "DEMO_DIRS.has('pixel-notes/drafts')")).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });
});
