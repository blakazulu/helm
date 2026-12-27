import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova AI's tool map (docs/superpowers/specs/2026-12-09-nova-uses-all-of-nova-design.md, piece 2): one declared tool,
 * nova_tool, whose description is a map of NOVA_MAP's entries, one 'name: line' each. {tool, details:true} answers the
 * entry's description and its parameters as JSON schema text and runs nothing; {tool, args} (a JSON object as a
 * string) is checked against the schema (novaSchemaCheck) and runs, even without a details call first; bad args answer
 * an error naming the field plus the schema and run nothing (Review Focus 3). An unknown name goes through novaPick:
 * two close answer choices, none "No such tool. The map lists them." A KEYS id answers its label and "Run it with
 * nova_action". The tests add their own entries to NOVA_MAP (names starting __) and take them out after. They call
 * novaRunTool directly, as Rust's 'tool' event does, in the app and in the demo.
 *
 * The map's entries (piece 4): machine (summary, processes, slow; names only, never paths; never ends a program),
 * pin (the open peek or a named file), file_menu (the terminal link menu's items; Explorer and open in its app are app
 * only, so the demo refuses just those; the clipboard is a stub, never the Windows one), diff (the peek on Diff, or
 * the open window switched to it), recent (RECENT, newest first; open the newest still there) and zoom (Nova's text
 * size, a picture or PDF). Each answers its schema on details. App files: the sandbox's alpha (README.md modified,
 * notes.txt new, src/app.js unchanged); demo: nebula-app (src/server.ts modified, scripts/seed.js new).
 *
 * reopen (REOPEN, memory only: the window closed last comes back at its place; a Claude window in its session),
 * terminal (clear: xterm's own, nothing typed; stop: term.ctrlc, asked first) and git (app only; pull and switch asked
 * first, keyed with the project and the branch; the sandbox's beta gets a bare remote of its own, hidden, so git never
 * leaves the sandbox).
 *
 * new_file (and the files tool's new_folder, which shares novaNewItem): creates at once with no question or approval, the
 * file's text as given, its row shown and selected in the sidebar, never opened; a taken name (any case, a file or a
 * folder), a name that is not one plain name and a folder not under the sidebar folder are refused with nothing made;
 * no folder named: the front window's project, else the sidebar folder; the log never names the item or its text.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox: string) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = {
  ok?: boolean; said?: string; error?: string; choices?: string[]; items?: string[]; count?: number;
  tool?: string; description?: string; parameters?: string; needs_approval?: boolean; phrase?: string;
};
const map = (page: Page, args: Record<string, unknown>) => js<Answer>(page, `novaRunTool('nova_tool',${JSON.stringify(args)})`);

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);NAP.apr=null;true');
}
/** The test entry: what (a or b, needed), n (1 to 5), name; its run counts its calls in __mapRuns. */
const TEST_ENTRY = `{line:'a test entry that answers what it got',nd:'Test entry',
  decl:{description:'A test entry.',parameters:{type:'object',properties:{what:{type:'string',enum:['a','b']},
    n:{type:'integer',minimum:1,maximum:5},name:{type:'string'}},required:['what']}},
  run:a=>{globalThis.__mapRuns=(globalThis.__mapRuns||0)+1;return{ok:true,said:'Ran '+a.what+'.'};}}`;
async function withEntries(page: Page, entries: Record<string, string>, body: () => Promise<void>) {
  await js(page, `globalThis.__mapRuns=0;${Object.entries(entries).map(([k, v]) => `NOVA_MAP[${JSON.stringify(k)}]=${v};`).join('')}true`);
  try {
    await body();
  } finally {
    await js(page, `${Object.keys(entries).map((k) => `delete NOVA_MAP[${JSON.stringify(k)}];`).join('')}delete globalThis.__mapRuns;true`);
  }
}
const runs = (page: Page) => js<number>(page, 'globalThis.__mapRuns');

bodies.push(['the catalog declares nova_tool with the map in its description', async (page, errors) => {
  await ready(page);
  await withEntries(page, { __test: TEST_ENTRY }, async () => {
    const tools = await js<{ name: string; description: string; parameters?: any }[]>(page, 'novaTools(true)');
    const t = tools.find((x) => x.name === 'nova_tool')!;
    expect(t, 'nova_tool is declared').toBeTruthy();
    expect(t.description.startsWith("More of Nova's tools")).toBe(true);
    // "Map:" then one line per entry in NOVA_MAP's order; the test entry was added last, so it is the last line
    const keys = await js<string[]>(page, 'Object.keys(NOVA_MAP)');
    expect(t.description).toContain(` Map:\n${keys[0]}: `);
    expect(t.description.endsWith('\n__test: a test entry that answers what it got')).toBe(true);
    expect(t.parameters.properties.args.type).toBe('string');
    for (const k of keys) expect(t.description).toContain(`\n${k}: `);
    // the map's lines (all but the head) are short
    for (const line of t.description.split('\n').slice(1)) expect(line.length, line).toBeLessThanOrEqual(80);
    // measured 15,349 characters with nova_tool's head and no entries, 17,452 with media, 17,868 with the six map entries, 18,070 with reopen, terminal and git, 18,156 with replace_in_files, 18,273 with new_file (2026-12-09), 16,971 with the file tools merged and show (2026-12-10; the limit 25,000), 19,025 with task and when_free (2026-12-11), 19,224 with claude_usage and claude_model (measured in the demo, 2026-12-11)
    expect(JSON.stringify(tools).length).toBeLessThan(25_000);
  });
  // without entries the head ends as a sentence, never in a bare "Map:"
  const head = await js<string>(page, "(()=>{const k=Object.keys(NOVA_MAP),keep={};for(const x of k){keep[x]=NOVA_MAP[x];delete NOVA_MAP[x];}const d=novaTools(true).find(t=>t.name==='nova_tool').description;Object.assign(NOVA_MAP,keep);return d})()");
  expect(head).not.toContain('Map:');
  expect(head.endsWith('then with tool and args.')).toBe(true);
  // a call without a tool lists the names
  const l = await map(page, {});
  expect(l.ok).toBe(true);
  expect(l.said).toBe('The map lists them.');
  // the entries of this world: the app-only ones (app:true, such as git) are not listed in the demo
  const listed = await js<string[]>(page, 'Object.keys(NOVA_MAP).filter(k=>NOVA_MAP[k].app!==true||IN_TAURI)');
  expect(l.items).toEqual(listed);
  expect(l.count).toBe(listed.length);
  expect(listed.includes('git')).toBe(await js<boolean>(page, 'IN_TAURI'));
  expect(errors).toEqual([]);
}]);

bodies.push(['details returns the schema and runs nothing', async (page, errors) => {
  await ready(page);
  await withEntries(page, { __test: TEST_ENTRY }, async () => {
    const r = await map(page, { tool: '__test', details: true });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.tool).toBe('__test');
    expect(r.description).toBe('A test entry.');
    const p = JSON.parse(r.parameters!);
    expect(p.properties.what.enum).toEqual(['a', 'b']);
    expect(p.required).toEqual(['what']);
    expect(await runs(page)).toBe(0);
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['bad args answer a clear error with the schema', async (page, errors) => {
  await ready(page);
  await withEntries(page, { __test: TEST_ENTRY }, async () => {
    const bad = async (args: unknown, want: string | RegExp) => {
      const r = await map(page, { tool: '__test', args });
      expect(r.ok, JSON.stringify(r)).toBeUndefined();
      if (typeof want === 'string') expect(r.error).toBe(want);
      else expect(r.error).toMatch(want);
      expect(JSON.parse(r.parameters!).properties.what.enum).toEqual(['a', 'b']);
    };
    // args cut off are closed first (novaJsonLoose): a lone '{' is {}, so the missing field is named
    await bad('{', '__test: what is needed.');
    await bad('not json', '__test: args must be a JSON object.');
    await bad('{"what":', '__test: args must be a JSON object.');
    await bad('[1]', '__test: args must be a JSON object.');
    await bad('5', '__test: args must be a JSON object.');
    await bad('{"what":"c"}', '__test: what must be one of a, b.');
    await bad('{"n":2}', '__test: what is needed.');
    await bad('{"what":"a","n":9}', '__test: n must be a number from 1 to 5.');
    await bad('{"what":"a","n":2.5}', /\bn must be/);
    await bad('{"what":"a","name":3}', '__test: name must be text.');
    await bad('{"what":"a","x":1}', '__test: x is not one of its arguments.');
    expect(await runs(page)).toBe(0);
    // never the arguments in the log
    expect(await js<boolean>(page, "log.text().includes('\"what\"')")).toBe(false);
  });
  // the schema check on its own: arrays of strings, booleans, numbers
  const check = (schema: unknown, args: unknown) => js<string | null>(page, `novaSchemaCheck('t',${JSON.stringify(schema)},${JSON.stringify(args)})`);
  const s = { type: 'object', properties: { l: { type: 'array', items: { type: 'string' } }, b: { type: 'boolean' }, x: { type: 'number', minimum: 0 } } };
  expect(await check(s, { l: ['a', 'b'], b: true, x: 0.5 })).toBeNull();
  expect(await check(s, { l: ['a', 1] })).toBe('t: l must be a list of text.');
  expect(await check(s, { b: 'yes' })).toBe('t: b must be true or false.');
  expect(await check(s, { x: -1 })).toBe('t: x must be a number from 0 up.');
  expect(await check(s, null)).toBe('t: args must be a JSON object.');
  // lists of objects (the news reader's stories, slice 2 Task 5): each item checked as args under "<name>: <k> <i>"
  const o = {
    type: 'object',
    properties: {
      stories: {
        type: 'array',
        maxItems: 12,
        items: { type: 'object', properties: { h: { type: 'string' }, n: { type: 'integer', minimum: 1 } }, required: ['h'] },
      },
      tags: { type: 'array', items: { type: 'string' }, maxItems: 2 },
    },
  };
  expect(await check(o, { stories: [{ h: 'a' }, { h: 'b', n: 2 }] })).toBeNull();
  expect(await check(o, { stories: [] })).toBeNull();
  expect(await check(o, { stories: [{ h: '' }] })).toBe('t: stories 1: h is needed.');
  expect(await check(o, { stories: [{ h: 'x' }, {}] })).toBe('t: stories 2: h is needed.');
  expect(await check(o, { stories: [{ h: 'x', url: 'y' }] })).toBe('t: stories 1: url is not one of its arguments.');
  expect(await check(o, { stories: ['x'] })).toBe('t: stories must be a list of objects.');
  expect(await check(o, { stories: [['x']] })).toBe('t: stories must be a list of objects.');
  expect(await check(o, { stories: [null] })).toBe('t: stories must be a list of objects.');
  expect(await check(o, { stories: { h: 'x' } })).toBe('t: stories must be a list of objects.');
  expect(await check(o, { stories: Array.from({ length: 13 }, (_, i) => ({ h: 'h' + i })) })).toBe('t: stories must be a list of at most 12.');
  expect(await check(o, { stories: [{ h: 'x', n: 0 }] })).toBe('t: stories 1: n must be a number from 1 up.');
  // lists of strings as before, with maxItems too
  expect(await check(o, { tags: ['a', 'b'] })).toBeNull();
  expect(await check(o, { tags: ['a', 1] })).toBe('t: tags must be a list of text.');
  expect(await check(o, { tags: ['a', 'b', 'c'] })).toBe('t: tags must be a list of at most 2.');
  expect(errors).toEqual([]);
}]);

bodies.push(['valid args run without a details call first', async (page, errors) => {
  await ready(page);
  await withEntries(page, { __test: TEST_ENTRY }, async () => {
    expect(await map(page, { tool: '__test', args: '{"what":"a"}' })).toEqual({ ok: true, said: 'Ran a.' });
    expect(await map(page, { tool: '__test', args: '{"what":"b","n":5,"name":"x"}' })).toEqual({ ok: true, said: 'Ran b.' });
    expect(await runs(page)).toBe(2);
    // What Nova AI did shows the entry's own label and its main argument
    expect(await js(page, `ndWords('nova_tool',{tool:'__test',args:'{"what":"a"}'})`)).toEqual({ label: 'Test entry', arg: 'a' });
    expect(await js(page, `ndWords('nova_tool',{tool:'__test',details:true})`)).toEqual({ label: 'Test entry', arg: 'details' });
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['an unknown name answers choices or no such tool', async (page, errors) => {
  await ready(page);
  await withEntries(page, { __alpha1: TEST_ENTRY, __alpha2: TEST_ENTRY }, async () => {
    const r = await map(page, { tool: '__alpha', args: '{"what":"a"}' });
    expect(r.error).toBe('More than one tool fits that name. Which one?');
    expect([...r.choices!].sort()).toEqual(['__alpha1', '__alpha2']);
    expect(await map(page, { tool: 'nothing-like-it' })).toEqual({ error: 'No such tool. The map lists them.' });
    expect(await runs(page)).toBe(0);
  });
  // one good match runs it
  await withEntries(page, { __gamma: TEST_ENTRY }, async () => {
    expect(await map(page, { tool: '__gamm', args: '{"what":"b"}' })).toEqual({ ok: true, said: 'Ran b.' });
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['a shortcut id: details from its label, a run points to nova_action', async (page, errors) => {
  await ready(page);
  const r = await map(page, { tool: 'file.loop', details: true });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect(r.said).toBe('Run it with nova_action.');
  expect(r.tool).toBe('file.loop');
  expect(r.description).toBe(await js<string>(page, "NOVA_LABEL['file.loop']"));
  expect(r.parameters).toBe('nothing');
  // what it takes comes from NOVA_ACTS
  expect((await map(page, { tool: 'win.fold', details: true })).parameters).toMatch(/direction: /);
  expect(await map(page, { tool: 'file.loop', args: '{}' })).toEqual({ error: 'file.loop is a shortcut: run it with nova_action.' });
  // the log names no shortcut id (the entry is other)
  expect(await js<boolean>(page, "log.text().includes('file.loop')")).toBe(false);
  expect(errors).toEqual([]);
}]);

/* ---- the map's entries ---- */
const entry = (page: Page, tool: string, args: Record<string, unknown>) => map(page, { tool, args: JSON.stringify(args) });
/** A file of the world: its absolute path and how Nova AI names it (from the sidebar folder). */
const file = (w: World, sandbox: string, app: string, demo: string) =>
  w === 'app' ? { abs: path.join(sandbox, ...app.split('/')), say: app } : { abs: '~/Code/' + demo, say: demo };
async function clean(page: Page) {
  await js(page, "closePeek(true);for(const t of [...tiles])if(t.kind==='file'||t.__mapTest)closeTile(t);true");
  await expect.poll(() => js<boolean>(page, "!peek&&!tiles.some(t=>t.kind==='file')")).toBe(true);
}

bodies.push(['every entry has a line, a decl and a run; details answer its schema', async (page, errors) => {
  await ready(page);
  const rows = await js<{ k: string; line: boolean; decl: boolean; run: boolean; schema: string }[]>(page,
    "Object.keys(NOVA_MAP).map(k=>{const e=NOVA_MAP[k];return{k,line:typeof e.line==='string'&&!!e.line,decl:!!e.decl&&typeof e.decl.description==='string'&&!!e.decl.parameters,run:typeof e.run==='function',schema:novaMapSchema(e)}})");
  for (const n of ['machine', 'pin', 'file_menu', 'diff', 'recent', 'zoom', 'reopen', 'terminal', 'git', 'new_file']) expect(rows.map((r) => r.k)).toContain(n);
  for (const r of rows) {
    expect(r.line && r.decl && r.run, r.k).toBe(true);
    // novaResult keeps 1,500 characters of parameters: every schema fits whole
    expect(r.schema.length, r.k).toBeLessThanOrEqual(1500);
    const d = await map(page, { tool: r.k, details: true });
    expect(d.ok, r.k).toBe(true);
    expect(d.tool).toBe(r.k);
    expect(d.parameters).toBe(r.schema);
    expect(JSON.parse(d.parameters!).type).toBe('object');
  }
  // fields sent as null count as left out: the entry never sees them; a required one is still named
  await withEntries(page, { __keys: TEST_ENTRY.replace("run:a=>{", "run:a=>{return{ok:true,said:Object.keys(a).join(',')};") }, async () => {
    expect((await map(page, { tool: '__keys', args: '{"what":"a","n":null,"name":null}' })).said).toBe('what');
    expect((await map(page, { tool: '__keys', args: '{"what":null}' })).error).toBe('__keys: what is needed.');
  });
  expect(errors).toEqual([]);
}]);

bodies.push(['machine: summary, processes and what stands out', async (page, errors, w) => {
  await ready(page);
  await expect.poll(() => js<boolean>(page, '!!MC.b&&!!MC.info'), { timeout: 15_000 }).toBe(true);
  const sum = await entry(page, 'machine', {});
  expect(sum.ok, JSON.stringify(sum)).toBe(true);
  expect(sum.said).toContain('CPU');
  expect(sum.said).toContain('RAM');
  expect((await entry(page, 'machine', { what: 'summary' })).said).toMatch(/^CPU \d+%, RAM [\d.]+ of \d+ GB/);
  const pr = await entry(page, 'machine', { what: 'processes' });
  expect(pr.ok, JSON.stringify(pr)).toBe(true);
  expect(pr.items!.length).toBeGreaterThan(0);
  for (const it of pr.items!) {
    expect(it).toMatch(/^(CPU|RAM): /);
    // names only, never paths
    expect(it, it).not.toMatch(/[\\/]/);
  }
  if (w === 'demo') expect(pr.items!.some((x) => x.includes('python.exe'))).toBe(true);
  // a busy PC (the sample stubbed): what stands out names it; nothing is ended
  await js(page, `window.__mcS=MC.b.sample;window.__mcK=MC.b.kill;window.__kills=0;MC.b.kill=async()=>{__kills++;return{ended:0}};
    MC.b.sample=async()=>({cpu:95,ramUsed:MC.info.ramTotal*.9,ramTotal:MC.info.ramTotal,gpu:MC.info.gpu?{load:96,vramUsed:MC.info.gpu.vramTotal/2,vramTotal:MC.info.gpu.vramTotal,temp:60,powerW:100}:null});
    true`);
  try {
    // a sample already on its way (the real one) lands first; then the next is the stub's
    await expect.poll(() => js<boolean>(page, '!MC.inFlight')).toBe(true);
    await js(page, 'MC.at=0;true');
    const slow = await entry(page, 'machine', { what: 'slow' });
    expect(slow.ok, JSON.stringify(slow)).toBe(true);
    expect(slow.said).toMatch(/^CPU 95%, RAM/);
    expect(slow.said).toContain('What stands out: ');
    expect(slow.said).toContain('the CPU is at 95%');
    expect(slow.said).toContain('RAM is 90% full');
    if (await js<boolean>(page, '!!MC.info.gpu')) expect(slow.said).toContain('the GPU is at 96%');
    if (w === 'demo') expect(slow.said).toMatch(/the GPU is at 96% \(python\.exe holds the most VRAM/);
    expect(slow.items!.length).toBeGreaterThan(0);
    expect(await js<number>(page, '__kills')).toBe(0);
  } finally {
    await js(page, 'MC.b.sample=__mcS;MC.b.kill=__mcK;MC.at=0;true');
  }
  expect(await js(page, `ndWords('nova_tool',{tool:'machine',args:'{"what":"slow"}'})`)).toEqual({ label: 'Machine', arg: 'slow' });
  // the log names the entry, never a process
  expect(await js<boolean>(page, "log.text().includes('python.exe')")).toBe(false);
  expect(errors).toEqual([]);
}]);

bodies.push(['pin: the open peek, or a named file, becomes a window', async (page, errors, w, sandbox) => {
  await ready(page);
  await clean(page);
  const f = file(w, sandbox, 'alpha/src/app.js', 'nebula-app/src/index.ts');
  await js(page, `openPeek(${JSON.stringify(f.abs)}).then(()=>true)`);
  await expect.poll(() => js<boolean>(page, '!!peek')).toBe(true);
  const r = await entry(page, 'pin', {});
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect(r.said).toMatch(/^Pinned .*app\.js|^Pinned .*index\.ts/);
  expect(await js<boolean>(page, `!peek&&tiles.some(t=>t.kind==='file'&&FS.norm(t.path)===FS.norm(${JSON.stringify(f.abs)}))`)).toBe(true);
  // the same file again: it is on the board already, and the answer is about that window
  expect((await entry(page, 'pin', { file: f.say })).said).toContain('is on the board already');
  // no peek and no file
  expect((await entry(page, 'pin', {})).error).toBe('No peek is open. Say which file to pin.');
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['file_menu: copy path, terminal and sidebar; Explorer and open in its app are app only', async (page, errors, w, sandbox) => {
  await ready(page);
  const f = file(w, sandbox, 'alpha/README.md', 'nebula-app/README.md');
  // a stub, never the Windows clipboard (only clipboard.spec.ts writes it)
  await js(page, "window.__clip=null;window.__clipW=navigator.clipboard?.writeText;if(navigator.clipboard)navigator.clipboard.writeText=t=>{__clip=t;return Promise.resolve()};true");
  try {
    const c = await entry(page, 'file_menu', { file: f.say, do: 'copy_path' });
    expect(c.ok, JSON.stringify(c)).toBe(true);
    expect(c.said).toMatch(/^Copied the path of .*README\.md\.$/);
    expect(await js<string>(page, '__clip')).toBe(f.abs);
    // the path never reaches the log
    expect(await js<boolean>(page, `log.text().includes(${JSON.stringify(f.abs)})`)).toBe(false);
  } finally {
    await js(page, 'if(navigator.clipboard&&__clipW)navigator.clipboard.writeText=__clipW;true');
  }
  const n = await js<number>(page, 'tiles.length');
  const t = await entry(page, 'file_menu', { file: f.say, do: 'terminal' });
  expect(t.ok, JSON.stringify(t)).toBe(true);
  expect(await js<number>(page, 'tiles.length')).toBe(n + 1);
  expect(await js<string>(page, 'FS.norm(tiles[tiles.length-1].cwd)')).toBe(await js<string>(page, `FS.norm(FS.parent(${JSON.stringify(f.abs)}))`));
  await js(page, 'tiles[tiles.length-1].__mapTest=true;true');
  const s = await entry(page, 'file_menu', { file: f.say, do: 'sidebar' });
  expect(s.ok, JSON.stringify(s)).toBe(true);
  expect(s.said).toContain('in the sidebar');
  expect((await entry(page, 'file_menu', { file: f.say, do: 'print' })).error).toMatch(/^file_menu: do must be one of copy_path, explorer/);
  if (w === 'demo') {
    expect(await entry(page, 'file_menu', { file: f.say, do: 'explorer' })).toEqual({ error: 'Only in the Nova app.' });
    expect(await entry(page, 'file_menu', { file: f.say, do: 'open_app' })).toEqual({ error: 'Only in the Nova app.' });
  }
  // a folder has no app of its own (the app; in the demo open_app refuses first)
  if (w === 'app') expect((await entry(page, 'file_menu', { file: 'alpha/src', do: 'open_app' })).error).toContain('is a folder');
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['diff: the peek on Diff, or the open window switched to it', async (page, errors, w, sandbox) => {
  await ready(page);
  await clean(page);
  const f = file(w, sandbox, 'alpha/README.md', 'nebula-app/src/server.ts');
  if (w === 'app') await js(page, `refreshFor(${JSON.stringify(path.join(sandbox, 'alpha'))}).then(()=>true)`);
  await expect.poll(() => js<boolean>(page, `!!chgOf(${JSON.stringify(f.abs)})`), { timeout: 15_000 }).toBe(true);
  const r = await entry(page, 'diff', { file: f.say });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect(r.said).toMatch(/^The diff of .* is open\.$/);
  expect(await js<string>(page, 'peek&&peek.v.tab')).toBe('Diff');
  await js(page, 'closePeek(true);true');
  // a window of it: that window switches to Diff
  await js(page, `window.__dw=openFileTile(${JSON.stringify(f.abs)});__dw.view.ready.then(()=>true)`);
  expect((await entry(page, 'diff', { file: f.say })).ok).toBe(true);
  expect(await js<string>(page, '__dw.view.tab')).toBe('Diff');
  expect(await js<boolean>(page, '!peek')).toBe(true);
  // no changes, and a new file
  const same = file(w, sandbox, 'alpha/src/app.js', 'nebula-app/src/index.ts');
  expect((await entry(page, 'diff', { file: same.say })).error).toMatch(/has no changes since the last commit\.$/);
  const fresh = file(w, sandbox, 'alpha/notes.txt', 'nebula-app/scripts/seed.js');
  expect((await entry(page, 'diff', { file: fresh.say })).error).toMatch(/is new: it is not in the last commit/);
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['recent: lists the files opened lately and opens the last one', async (page, errors, w, sandbox) => {
  await ready(page);
  await clean(page);
  const f = file(w, sandbox, 'alpha/src/app.js', 'nebula-app/src/index.ts');
  await js(page, `openPeek(${JSON.stringify(f.abs)}).then(()=>{closePeek(true);return true})`);
  const l = await entry(page, 'recent', {});
  expect(l.ok, JSON.stringify(l)).toBe(true);
  expect(l.items![0].replace(/\\/g, '/')).toBe(f.say);
  expect(await js<boolean>(page, '!peek')).toBe(true);
  const o = await entry(page, 'recent', { open: true });
  expect(o.ok, JSON.stringify(o)).toBe(true);
  expect(await js<string>(page, 'peek&&FS.norm(peek.path)')).toBe(await js<string>(page, `FS.norm(${JSON.stringify(f.abs)})`));
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['zoom: the text size bigger and back', async (page, errors) => {
  await ready(page);
  const s0 = await js<number>(page, 'SET.size');
  try {
    await js(page, 'setSize(SET_DEFAULT.size);true');
    const b = await entry(page, 'zoom', { what: 'bigger' });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(await js<number>(page, 'SET.size')).toBe(await js<number>(page, 'SET_DEFAULT.size+1'));
    expect((await entry(page, 'zoom', { what: 'reset' })).ok).toBe(true);
    expect(await js<number>(page, 'SET.size')).toBe(await js<number>(page, 'SET_DEFAULT.size'));
    // a picture or PDF needs one open
    await clean(page);
    expect((await entry(page, 'zoom', { what: 'in' })).error).toBe('No file is open in front.');
  } finally {
    await js(page, `setSize(${s0});true`);
  }
  expect(errors).toEqual([]);
}]);

/* ---- reopen, terminal, git ---- */
type Rect = { kind: string; cwd: string; x: number; y: number; w: number; h: number };
/** The folder a terminal opens in: the sandbox's alpha, or the demo's nebula-app. */
const termDir = (w: World, sandbox: string) => (w === 'app' ? path.join(sandbox, 'alpha') : '~/Code/nebula-app');
/** The newest live window, as a rect. */
const newest = (page: Page) =>
  js<Rect>(page, "(()=>{const t=tiles.filter(t=>hkLive(t)).at(-1);return{kind:t.kind,cwd:FS.norm(t.cwd||t.path||''),x:t.x,y:t.y,w:t.w,h:t.h}})()");
/** Closes a window and waits until it has left tiles (its fade takes 190 ms). That window itself, not a count:
 * a window clean() closed just before may still be fading out and leave at the same time. */
async function closeAndWait(page: Page, expr: string) {
  await js(page, `closeTile(${expr});true`);
  await expect.poll(() => js<boolean>(page, `!tiles.includes(${expr})`)).toBe(true);
}
/** A terminal (marked for clean), its shell started: a prompt shown and quiet. */
async function testTerm(page: Page, cwd: string, rect = { x: 60, y: 70, w: 640, h: 400 }) {
  await js(page, `window.__tt=createTerm({cwd:${JSON.stringify(cwd)},...${JSON.stringify(rect)}});__tt.__mapTest=true;true`);
  await expect
    .poll(() => js<boolean>(page, "(()=>{const b=__tt.term.buffer.active;let s='';for(let i=0;i<b.length;i++)s+=b.getLine(i)?.translateToString(true)||'';return /[>❯$]/.test(s)&&__tt.state==='idle'})()"), { timeout: 20_000 })
    .toBe(true);
}
const heard = (page: Page, text: string) =>
  js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=(a?a.at+500:now-1000);NAP.cap=null;novaHeard(${JSON.stringify(text)},true);return true})()`);

bodies.push(['reopen brings back the window closed last', async (page, errors, w, sandbox) => {
  await ready(page);
  await clean(page);
  await js(page, 'REOPEN.length=0;true');
  expect(await entry(page, 'reopen', {})).toEqual({ ok: true, said: 'Nothing was closed in this run.' });
  const dir = termDir(w, sandbox);
  await testTerm(page, dir);
  const before = await newest(page);
  await closeAndWait(page, '__tt');
  const r = await entry(page, 'reopen', {});
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect(r.said).toMatch(/^Reopened a terminal in /);
  // a fresh shell in the same folder, at the same place and size
  expect(await newest(page)).toEqual(before);
  await js(page, 'tiles.filter(t=>hkLive(t)).at(-1).__mapTest=true;true');
  // a file window and a terminal: the terminal (closed last) comes back first, then the file
  const f = file(w, sandbox, 'alpha/src/app.js', 'nebula-app/src/index.ts');
  await js(page, `window.__tf=openFileTile(${JSON.stringify(f.abs)});true`);
  await testTerm(page, dir, { x: 90, y: 100, w: 600, h: 380 });
  await closeAndWait(page, '__tf');
  await closeAndWait(page, '__tt');
  expect((await entry(page, 'reopen', {})).said).toMatch(/^Reopened a terminal in /);
  expect((await newest(page)).kind).toBe('term');
  await js(page, 'tiles.filter(t=>hkLive(t)).at(-1).__mapTest=true;true');
  expect((await entry(page, 'reopen', {})).said).toMatch(/^Reopened app\.js\.$|^Reopened index\.ts\.$/);
  expect(await newest(page)).toMatchObject({ kind: 'file', cwd: await js<string>(page, `FS.norm(${JSON.stringify(f.abs)})`) });
  // the stack is memory only: never in the log or the store
  expect(await js<boolean>(page, `log.text().includes(${JSON.stringify(dir)})`)).toBe(false);
  await clean(page);
  await js(page, 'REOPEN.length=0;true');
  expect(errors).toEqual([]);
}]);

bodies.push(['terminal clear empties the screen without typing', async (page, errors, w, sandbox) => {
  await ready(page);
  await testTerm(page, termDir(w, sandbox));
  // every write to the shell counted
  await js(page, "__tt.__writes=[];const w0=__tt.sess.write.bind(__tt.sess);__tt.sess.write=d=>{__tt.__writes.push(d);return w0(d)};true");
  await js(page, "__tt.term.write('one\\r\\ntwo\\r\\nthree\\r\\n');true");
  await expect.poll(() => js<boolean>(page, "(()=>{const b=__tt.term.buffer.active;for(let i=0;i<b.length;i++)if(b.getLine(i)?.translateToString(true).includes('three'))return true;return false})()")).toBe(true);
  const r = await entry(page, 'terminal', { action: 'clear', window: await js<string>(page, '__tt.wid') });
  expect(r, JSON.stringify(r)).toEqual({ ok: true });
  // no scrollback, and below the line the cursor is on nothing is left
  await expect
    .poll(() => js<boolean>(page, "(()=>{const b=__tt.term.buffer.active;if(b.baseY!==0)return false;for(let i=1;i<__tt.term.rows;i++)if(b.getLine(i)?.translateToString(true).trim())return false;return true})()"))
    .toBe(true);
  // nothing typed (a terminal's own answers to the shell's queries, escape sequences, are not typing)
  expect(await js<string[]>(page, "__tt.__writes.filter(d=>!d.startsWith('\\x1b'))")).toEqual([]);
  // the window it acted on is the thread's
  expect(await js<boolean>(page, `(async()=>{const c={cancelled:false};await novaRunTool('nova_tool',{tool:'terminal',args:'{"action":"clear"}'},c);return c.win===__tt})()`)).toBe(true);
  expect(await js(page, `ndWords('nova_tool',{tool:'terminal',args:'{"action":"clear"}'})`)).toEqual({ label: 'Terminal', arg: 'clear' });
  await clean(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['terminal stop asks first', async (page, errors, w, sandbox) => {
  await ready(page);
  await testTerm(page, termDir(w, sandbox));
  await js(page, "__tt.__writes=[];const w0=__tt.sess.write.bind(__tt.sess);__tt.sess.write=d=>{__tt.__writes.push(d);return w0(d)};true");
  const args = { action: 'stop', window: await js<string>(page, '__tt.wid') };
  const asked = await entry(page, 'terminal', args);
  expect(asked.needs_approval, JSON.stringify(asked)).toBe(true);
  expect(asked.phrase).toMatch(/^I approve stopping the command in the .* window$/);
  expect(await js<string[]>(page, "__tt.__writes.filter(d=>!d.startsWith('\\x1b'))")).toEqual([]);
  await heard(page, 'I approve stopping the command');
  expect(await entry(page, 'terminal', args)).toEqual({ ok: true });
  expect(await js<string[]>(page, "__tt.__writes.filter(d=>!d.startsWith('\\x1b'))")).toEqual(['\x03']);
  await clean(page);
  expect(errors).toEqual([]);
}]);

/* new_file (a map entry) and the files tool's new_folder share novaNewItem: they create at once, never over anything */
/** What is at a sidebar path (from the sidebar folder) in this world: there, a folder, and a file's text. */
const at = (page: Page, rel: string) => js<{ there: boolean; dir: boolean; text: string | null }>(page,
  `(async()=>{const p=novaJoin(${JSON.stringify(rel)}),e=await novaEntry(p);let text=null;
    if(e&&!e.dir){const l=await FS.load(e.path);text=l.kind==='text'?l.text:null;}return{there:!!e,dir:!!e?.dir,text};})()`);
/** The files tool's new_folder (the new_folder tool before 2026-12-10). */
const newFolder = (page: Page, args: Record<string, unknown>) => js<Answer>(page, `novaRunTool('files',${JSON.stringify({ action: 'new_folder', ...args })})`);
bodies.push(['new_file and new_folder create at once and show the row; taken and bad names, unknown folders refused; nothing named in the log', async (page, errors, w, sandbox) => {
  await ready(page);
  await clean(page);
  // a plain folder (app: the sandbox's notes) and a git project (app: alpha) in each world
  const [plain, proj] = w === 'app' ? ['notes', 'alpha'] : ['pixel-notes', 'nebula-app'];
  const stamp = 'nv' + Date.now().toString(36), f = `${stamp}.txt`, text = `first line\nsecond ${stamp}-TEXT\n`;
  // a file with its text, in a named folder: at once, no question, no approval, not opened, its row selected
  expect(await entry(page, 'new_file', { name: f, folder: plain, text })).toEqual({ ok: true, said: `Created ${f} in ${plain}.` });
  expect(await at(page, `${plain}/${f}`)).toEqual({ there: true, dir: false, text });
  if (w === 'app') expect(fs.readFileSync(path.join(sandbox, plain, f), 'utf8')).toBe(text);
  expect(await js<boolean>(page, '!dialogOpen&&!NAP.apr&&!peek&&!tiles.some(t=>t.kind==="file")')).toBe(true);
  await expect.poll(() => js<string>(page, 'selPath?baseName(selPath):""')).toBe(f);
  await expect.poll(() => js<boolean>(page, `!!rowFor(novaJoin(${JSON.stringify(`${plain}/${f}`)}))`)).toBe(true);
  // taken (any case, or by a folder): refused, the file keeps its text
  const again = await entry(page, 'new_file', { name: f.toUpperCase(), folder: plain, text: 'other' });
  expect(again.error).toContain('already there');
  expect((await at(page, `${plain}/${f}`)).text).toBe(text);
  // a folder; then a file of its name is refused, and so is the folder again
  const d = `${stamp}-dir`;
  expect(await newFolder(page, { to: plain, name: d })).toEqual({ ok: true, said: `Created ${d} in ${plain}.` });
  expect(await at(page, `${plain}/${d}`)).toEqual({ there: true, dir: true, text: null });
  expect((await entry(page, 'new_file', { name: d, folder: plain })).error).toContain('(a folder)');
  expect((await newFolder(page, { to: plain, name: d })).error).toContain('already there');
  // a file in the new, empty folder (no text: empty)
  expect(await entry(page, 'new_file', { name: 'empty.md', folder: `${plain}/${d}` })).toEqual({ ok: true, said: `Created empty.md in ${plain}${w === 'app' ? '\\' : '/'}${d}.` });
  expect(await at(page, `${plain}/${d}/empty.md`)).toEqual({ there: true, dir: false, text: '' });
  // bad names: refused before anything is made
  for (const name of ['a/b.txt', 'a\\b.txt', '..', '.', 'nul', 'CON.txt', 'lpt1.log', 'bad?.txt', 'a:b', 'ends.', 'ends ', 'x'.repeat(256), ''])
    expect((await entry(page, 'new_file', { name, folder: plain })).error, JSON.stringify(name)).toBeTruthy();
  expect((await newFolder(page, { to: plain, name: '..' })).error).toBeTruthy();
  // unknown folder, a folder outside the sidebar folder, "..": refused
  expect((await entry(page, 'new_file', { name: 'x.txt', folder: `no-such-folder-${stamp}` })).error).toContain('No folder');
  expect((await entry(page, 'new_file', { name: 'x.txt', folder: '..' })).error).toContain('..');
  if (w === 'app') expect((await entry(page, 'new_file', { name: 'x.txt', folder: path.dirname(sandbox) })).error).toContain('only inside the sidebar folder');
  expect((await at(page, `no-such-folder-${stamp}/x.txt`)).there).toBe(false);
  // no folder named: the front window's project, else the sidebar folder
  const root = await js<string>(page, 'baseName(spRoot())');
  await js(page, 'window.__front=front;front=null;true');
  try {
    expect(await entry(page, 'new_file', { name: `${stamp}-root.txt` })).toEqual({ ok: true, said: `Created ${stamp}-root.txt in ${root}.` });
    expect((await at(page, `${stamp}-root.txt`)).there).toBe(true);
  } finally {
    await js(page, 'front=__front;delete window.__front;true');
  }
  await js(page, `window.__nt=createTerm({cwd:novaJoin(${JSON.stringify(proj)}),x:60,y:60,type:REAL?null:'ls'});__nt.__mapTest=true;bringToFront(__nt);true`);
  expect(await entry(page, 'new_file', { name: `${stamp}-here.txt` })).toEqual({ ok: true, said: `Created ${stamp}-here.txt in ${proj}.` });
  expect((await at(page, `${proj}/${stamp}-here.txt`)).there).toBe(true);
  await js(page, 'closeTile(__nt);delete window.__nt;true');
  // the log: the kind and ok, never a name, a folder or the text
  const logged = await js<string>(page, 'log.text()');
  expect(logged).toContain('new item');
  expect(logged).not.toContain(stamp);
  await clean(page);
  expect(errors).toEqual([]);
}]);

const TAGS = ['@nova', '@hotkeys', '@machine', '@sidebar', '@previews', '@git', '@windows', '@terminal'];
test.describe('Nova AI tool map (app)', { tag: ['@app', ...TAGS] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app', app.sandbox));

  test("reopen resumes a Claude window's session", async ({ app }) => {
    const { page, sandbox } = app;
    await ready(page);
    await clean(page);
    await js(page, 'REOPEN.length=0;true');
    const dir = path.join(sandbox, 'alpha');
    // fake-claude.mjs (CK.agentCmd() in the app tests) opened in a session
    await js(page, `window.__ta=openAgent(${JSON.stringify(dir)},{cmd:CK.agentCmd()+' --resume nova-map-1'});__ta.__mapTest=true;true`);
    expect(await js<string>(page, '__ta.sid')).toBe('nova-map-1');
    await closeAndWait(page, '__ta');
    const r = await entry(page, 'reopen', {});
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.said).toBe('Reopened Claude in alpha, in its session.');
    const cmd = await js<string>(page, "(()=>{const t=tiles.filter(t=>hkLive(t)).at(-1);t.__mapTest=true;return t.kind==='agent'?t.agentCmd:''})()");
    expect(cmd).toContain('--resume nova-map-1');
    // the session id never reaches the log
    expect(await js<boolean>(page, "log.text().includes('nova-map-1')")).toBe(false);
    await clean(page);
    await js(page, 'REOPEN.length=0;true');
    expect(app.consoleErrors).toEqual([]);
  });

  test('git pull and switch ask first; branches lists', async ({ app }) => {
    const { page, sandbox } = app;
    await ready(page);
    const beta = path.join(sandbox, 'beta');
    // git without the user's config, in the sandbox only: a bare remote beside it (hidden, so no project) and a branch
    const env = { ...process.env, GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...args: string[]) => execFileSync('git', args, { cwd: beta, stdio: 'pipe', windowsHide: true, env }).toString().trim();
    const remote = path.join(sandbox, '.beta-remote.git');
    execFileSync('git', ['clone', '--quiet', '--bare', beta, remote], { stdio: 'pipe', windowsHide: true, env });
    git('remote', 'add', 'origin', remote);
    git('fetch', '--quiet', 'origin');
    git('branch', '--quiet', '-u', 'origin/main');
    git('branch', 'nova-side');
    git('branch', 'nova-other');
    await js(page, `refreshFor(${JSON.stringify(beta)}).then(()=>true)`);
    await expect.poll(() => js<string>(page, `REPOS.get(FS.norm(${JSON.stringify(beta)}))?.upstream||''`), { timeout: 15_000 }).toBe('origin/main');
    // branches: the local ones, the current one marked
    const b = await entry(page, 'git', { action: 'branches', project: 'beta' });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.items).toContain('main (current)');
    expect(b.items).toContain('nova-side');
    // pull asks first, then runs (fetch and fast-forward from the sandbox's own remote)
    const pull = { action: 'pull', project: 'beta' };
    const pa = await entry(page, 'git', pull);
    expect(pa.needs_approval, JSON.stringify(pa)).toBe(true);
    expect(pa.phrase).toBe('I approve pulling beta');
    await heard(page, 'I approve pulling beta');
    expect(await entry(page, 'git', pull)).toEqual({ ok: true, said: 'main is up to date.' });
    // switch asks first, keyed with the branch: a call for another branch drops the first approval
    const sw = { action: 'switch', project: 'beta', branch: 'nova-side' };
    const sa = await entry(page, 'git', sw);
    expect(sa.needs_approval, JSON.stringify(sa)).toBe(true);
    expect(sa.phrase).toBe('I approve switching beta to nova-side');
    const so = await entry(page, 'git', { ...sw, branch: 'nova-other' });
    expect(so.phrase, JSON.stringify(so)).toBe('I approve switching beta to nova-other');
    expect((await entry(page, 'git', sw)).phrase).toBe('I approve switching beta to nova-side');
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    await heard(page, 'I approve switching beta');
    expect(await entry(page, 'git', sw)).toEqual({ ok: true, said: 'On nova-side.' });
    expect(git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('nova-side');
    // a branch it does not have, and one it is on already
    expect((await entry(page, 'git', { action: 'switch', project: 'beta', branch: 'zzzzqqq' })).error).toMatch(/^beta has no branch called /);
    await expect.poll(() => js<string>(page, `REPOS.get(FS.norm(${JSON.stringify(beta)}))?.branch||''`)).toBe('nova-side');
    expect(await entry(page, 'git', { action: 'switch', project: 'beta', branch: 'nova-side' })).toEqual({ ok: true, said: 'beta is on nova-side already.' });
    git('checkout', '--quiet', 'main');
    await js(page, `refreshFor(${JSON.stringify(beta)}).then(()=>true)`);
    await expect.poll(() => js<string>(page, `REPOS.get(FS.norm(${JSON.stringify(beta)}))?.branch||''`)).toBe('main');
    // Ship running in the project: git refuses at once, before any approval
    await js(page, `window.__st=shipOf(${JSON.stringify(beta)}).st;shipOf(${JSON.stringify(beta)}).st='running';true`);
    try {
      expect(await entry(page, 'git', { ...sw, branch: 'nova-other' })).toEqual({ error: 'Ship is running in beta; git waits until it finishes.' });
      expect(await entry(page, 'git', pull)).toEqual({ error: 'Ship is running in beta; git waits until it finishes.' });
      expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
    } finally {
      await js(page, `shipOf(${JSON.stringify(beta)}).st=__st;true`);
    }
    /** A pull that is approved, then run, with Nova's questions answered by answer (askChoice stubbed: no dialog). */
    const pullWith = async (answer: string) => {
      await js(page, `window.__ac=askChoice;window.__asked=0;askChoice=async()=>{__asked++;return ${JSON.stringify(answer)}};true`);
      try {
        expect((await entry(page, 'git', pull)).needs_approval).toBe(true);
        await heard(page, 'I approve pulling beta');
        const r = await entry(page, 'git', pull);
        expect(await js<number>(page, '__asked')).toBe(1);
        return r;
      } finally {
        await js(page, 'askChoice=__ac;true');
      }
    };
    // both sides moved: the merge question said no, so the pull did not happen (an error, never ok)
    git('commit', '--quiet', '--no-verify', '--allow-empty', '-m', 'remote side');
    git('push', '--quiet', 'origin', 'HEAD:main');
    git('reset', '--quiet', '--hard', 'HEAD~1');
    git('commit', '--quiet', '--no-verify', '--allow-empty', '-m', 'local side');
    const head = git('rev-parse', 'HEAD');
    await js(page, `refreshFor(${JSON.stringify(beta)}).then(()=>true)`);
    expect(await pullWith('cancel')).toEqual({ error: 'The pull of beta did not happen: it was cancelled.' });
    expect(git('rev-parse', 'HEAD')).toBe(head);
    // git failing (its remote gone): an error naming the failure
    git('remote', 'set-url', 'origin', path.join(sandbox, '.no-such-remote.git'));
    expect(await pullWith('ok')).toEqual({ error: 'The pull of beta failed. What git said was on screen.' });
    git('remote', 'set-url', 'origin', remote);
    // never a branch or project name in the log
    expect(await js<boolean>(page, "log.text().includes('nova-side')")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI tool map (demo)', { tag: ['@demo', ...TAGS] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo', ''));

  test('app-only entries refuse in the demo', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await withEntries(page, { __apponly: TEST_ENTRY.replace("nd:'Test entry',", "nd:'Test entry',app:true,") }, async () => {
      expect(await map(page, { tool: '__apponly', args: '{"what":"a"}' })).toEqual({ error: 'Only in the Nova app.' });
      // details still answer: they run nothing
      expect((await map(page, { tool: '__apponly', details: true })).ok).toBe(true);
      expect(await runs(page)).toBe(0);
      // the demo's catalog and list leave it out; the app's catalog as sent (all) has it
      const desc = (all: boolean) => js<string>(page, `novaTools(${all}).find(t=>t.name==='nova_tool').description`);
      expect(await desc(false)).not.toContain('\n__apponly: ');
      expect(await desc(true)).toContain('\n__apponly: ');
      expect((await map(page, {})).items).not.toContain('__apponly');
    });
    // git is app only: the demo's catalog leaves it out and a call answers so
    expect(await entry(page, 'git', { action: 'branches' })).toEqual({ error: 'Only in the Nova app.' });
    expect(await js<string>(page, "novaTools(false).find(t=>t.name==='nova_tool').description")).not.toContain('\ngit: ');
    expect(preview.consoleErrors).toEqual([]);
  });
});
