import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova's tool map (docs/superpowers/specs/2026-12-09-nova-uses-all-of-helm-design.md, piece 2): one declared tool,
 * helm_tool, whose description is a map of NOVA_MAP's entries, one 'name: line' each. {tool, details:true} answers the
 * entry's description and its parameters as JSON schema text and runs nothing; {tool, args} (a JSON object as a
 * string) is checked against the schema (novaSchemaCheck) and runs, even without a details call first; bad args answer
 * an error naming the field plus the schema and run nothing (Review Focus 3). An unknown name goes through novaPick:
 * two close answer choices, none "No such tool. The map lists them." A KEYS id answers its label and "Run it with
 * helm_action". The tests add their own entries to NOVA_MAP (names starting __) and take them out after. They call
 * novaRunTool directly, as Rust's 'tool' event does, in the app and in the demo.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = {
  ok?: boolean; said?: string; error?: string; choices?: string[]; items?: string[]; count?: number;
  tool?: string; description?: string; parameters?: string;
};
const map = (page: Page, args: Record<string, unknown>) => js<Answer>(page, `novaRunTool('helm_tool',${JSON.stringify(args)})`);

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

bodies.push(['the catalog declares helm_tool with the map in its description', async (page, errors) => {
  await ready(page);
  await withEntries(page, { __test: TEST_ENTRY }, async () => {
    const tools = await js<{ name: string; description: string; parameters?: any }[]>(page, 'novaTools(true)');
    const t = tools.find((x) => x.name === 'helm_tool')!;
    expect(t, 'helm_tool is declared').toBeTruthy();
    expect(t.description.startsWith("More of Helm's tools")).toBe(true);
    expect(t.description).toContain(' Map:\n__test: ');
    expect(t.parameters.properties.args.type).toBe('string');
    for (const k of await js<string[]>(page, 'Object.keys(NOVA_MAP)')) expect(t.description).toContain(`\n${k}: `);
    // the map's lines (all but the head) are short
    for (const line of t.description.split('\n').slice(1)) expect(line.length, line).toBeLessThanOrEqual(80);
    // measured 15,349 characters with helm_tool's head and no entries (2026-12-09)
    expect(JSON.stringify(tools).length).toBeLessThan(20_000);
  });
  // without entries the head ends as a sentence, never in a bare "Map:"
  const head = await js<string>(page, "(()=>{const k=Object.keys(NOVA_MAP),keep={};for(const x of k){keep[x]=NOVA_MAP[x];delete NOVA_MAP[x];}const d=novaTools(true).find(t=>t.name==='helm_tool').description;Object.assign(NOVA_MAP,keep);return d})()");
  expect(head).not.toContain('Map:');
  expect(head.endsWith('then with tool and args.')).toBe(true);
  // a call without a tool lists the names
  const l = await map(page, {});
  expect(l.ok).toBe(true);
  expect(l.said).toBe('The map lists them.');
  expect(l.count).toBe(await js<number>(page, 'Object.keys(NOVA_MAP).length'));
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
    await bad('{', '__test: args must be a JSON object.');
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
  expect(errors).toEqual([]);
}]);

bodies.push(['valid args run without a details call first', async (page, errors) => {
  await ready(page);
  await withEntries(page, { __test: TEST_ENTRY }, async () => {
    expect(await map(page, { tool: '__test', args: '{"what":"a"}' })).toEqual({ ok: true, said: 'Ran a.' });
    expect(await map(page, { tool: '__test', args: '{"what":"b","n":5,"name":"x"}' })).toEqual({ ok: true, said: 'Ran b.' });
    expect(await runs(page)).toBe(2);
    // What Nova did shows the entry's own label and its main argument
    expect(await js(page, `ndWords('helm_tool',{tool:'__test',args:'{"what":"a"}'})`)).toEqual({ label: 'Test entry', arg: 'a' });
    expect(await js(page, `ndWords('helm_tool',{tool:'__test',details:true})`)).toEqual({ label: 'Test entry', arg: 'details' });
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

bodies.push(['a shortcut id: details from its label, a run points to helm_action', async (page, errors) => {
  await ready(page);
  const r = await map(page, { tool: 'file.loop', details: true });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect(r.said).toBe('Run it with helm_action.');
  expect(r.tool).toBe('file.loop');
  expect(r.description).toBe(await js<string>(page, "NOVA_LABEL['file.loop']"));
  expect(r.parameters).toBe('nothing');
  // what it takes comes from NOVA_ACTS
  expect((await map(page, { tool: 'win.fold', details: true })).parameters).toMatch(/direction: /);
  expect(await map(page, { tool: 'file.loop', args: '{}' })).toEqual({ error: 'file.loop is a shortcut: run it with helm_action.' });
  // the log names no shortcut id (the entry is other)
  expect(await js<boolean>(page, "log.text().includes('file.loop')")).toBe(false);
  expect(errors).toEqual([]);
}]);

test.describe('Nova tool map (app)', { tag: ['@app', '@nova', '@hotkeys'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe('Nova tool map (demo)', { tag: ['@demo', '@nova', '@hotkeys'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));

  test('app-only entries refuse in the demo', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await withEntries(page, { __apponly: TEST_ENTRY.replace("nd:'Test entry',", "nd:'Test entry',app:true,") }, async () => {
      expect(await map(page, { tool: '__apponly', args: '{"what":"a"}' })).toEqual({ error: 'Only in the Helm app.' });
      // details still answer: they run nothing
      expect((await map(page, { tool: '__apponly', details: true })).ok).toBe(true);
      expect(await runs(page)).toBe(0);
    });
    expect(preview.consoleErrors).toEqual([]);
  });
});
