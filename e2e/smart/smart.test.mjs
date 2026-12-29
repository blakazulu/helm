// Run from the repo root: node --test e2e/smart/smart.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changed, keep, keyOf, note, plan, recall } from './memory.mjs';
import { hunks, sharedChange } from './shared.mjs';

const rust = { 'team.rs': { tags: ['@agents'] }, 'git.rs': { tags: ['@git'] }, 'e2e.rs': 'full', 'lib.rs': 'full', 'logging.rs': 'full' };
const parts = [{ file: 'a.js', tags: ['@boot'] }, { file: 'b.js', tags: ['@sidebar'] }, { file: 'n.js', tags: ['@git'] }];
const CMD = "use crate::git;\nuse crate::team::{\n    self, X,\n};\n\n/// words\n#[tauri::command]\npub async fn git_status(p: String) -> R {\n    logging::timed(|| git::status(p))\n}\n\nconst SLOW: u32 = 3;\n\n#[tauri::command]\npub fn team_take() -> R {\n    team::take()\n}\n\n#[tauri::command]\npub fn plain() -> u8 {\n    1\n}\n";
const ctx = { rust, parts, commands: CMD, users: (c) => ({ toml_edit: ['team'], tauri: ['lib', 'git'], many: ['git', 'team', 'a', 'b', 'c'] })[c] ?? [] };
const go = (f, a, b) => sharedChange(f, a, b, ctx);

test('hunks', () => assert.deepEqual(hunks('a\nb\nc\nd', 'a\nx\nc\ny\nd'), [{ del: ['b'], add: ['x'] }, { del: [], add: ['y'] }]));

test('order.txt: a new part asks for its tags; a part taken out or moved is everything', () => {
  assert.deepEqual(go('page/order.txt', 'a.js\r\nb.js\r\n', 'a.js\nn.js\nb.js\n').tags, ['@git', '@boot']);
  assert.ok(go('page/order.txt', 'a.js\nb.js', 'b.js\na.js').full);
  assert.ok(go('page/order.txt', 'a.js\nb.js', 'a.js').full);
  assert.ok(go('page/order.txt', 'a.js', 'a.js\nzz.js').full);
});

test('lib.rs: a module, a command, a call of one module; start-up code is everything', () => {
  const L = 'mod git;\nfn run() {\n    go();\n    commands::git_status,\n}\n', f = 'src-tauri/src/lib.rs';
  assert.deepEqual(go(f, L, L.replace('mod git;', 'mod git;\nmod team;')).tags, ['@agents', '@boot']);
  assert.deepEqual(go(f, L, L.replace('    commands::git', '    commands::team_take,\n    commands::git')).modules, ['team']);
  assert.deepEqual(go(f, L, L.replace('    go();', '    // words\n    if let Some(c) = team::main() {\n        exit(c);\n    }\n    go();')).modules, ['team']);
  assert.deepEqual(go(f, L, L.replace('    go();', '    // words\n    go();')).tags, []);
  assert.ok(go(f, L, L.replace('go();', 'stop();')).full);
  assert.ok(go(f, L, L.replace('    go();', '    more();\n    go();')).full);
  assert.ok(go(f, L, L.replace('    go();', '    e2e::x();\n    go();')).full);
  assert.ok(go(f, L, L.replace('mod git;', 'mod git;\nmod e2e;')).full);
  assert.ok(go(f, L, L.replace('    commands::git', '    commands::plain,\n    commands::git')).full);
});

test('commands.rs: a changed command asks for its module; code outside is everything', () => {
  const f = 'src-tauri/src/commands.rs';
  assert.deepEqual(go(f, CMD, CMD.replace('git::status(p)', 'git::status(p, 1)')).tags, ['@git']);
  assert.deepEqual(go(f, CMD, CMD + '\npub fn more() {\n    team::more()\n}\n').tags, ['@agents']);
  assert.deepEqual(go(f, CMD, CMD.replace('/// words', '/// other words')).tags, []);
  assert.deepEqual(go(f, CMD, CMD.replace('use crate::git;', 'use crate::team as git;')).modules.sort(), ['git', 'team']);
  assert.ok(go(f, CMD, CMD.replace('use crate::git;', 'use crate::git;\nuse std::fs;')).full);
  assert.ok(go(f, CMD, CMD.replace('SLOW: u32 = 3', 'SLOW: u32 = 4')).full);
  assert.ok(go(f, CMD, CMD.replace('    1\n', '    2\n')).full);
});

test('Cargo.toml and Cargo.lock', () => {
  const T = '[package]\nname = "nova"\nversion = "1.0.0"\n\n[dependencies]\ntauri = "2"\nmany = "1"\n', f = 'src-tauri/Cargo.toml';
  assert.deepEqual(go(f, T, T + '# words\ntoml_edit = "0.25"\n').modules, ['team']);
  assert.deepEqual(go(f, T, T.replace('1.0.0', '1.0.1')).tags, ['@boot', '@settings', '@update']);
  assert.ok(go(f, T, T.replace('tauri = "2"', 'tauri = "3"')).full);
  assert.ok(go(f, T, T.replace('many = "1"', 'many = "2"')).full);
  assert.ok(go(f, T, T + '\n[profile.release]\nlto = true\n').full);
  const P = (n, v) => `[[package]]\nname = "${n}"\nversion = "${v}"\n\n`, l = 'src-tauri/Cargo.lock';
  assert.deepEqual(go(l, P('a', 1) + P('nova', 1), P('a', 1) + P('b', 1) + P('nova', 2)).tags, []);
  assert.ok(go(l, P('a', 1), P('a', 2)).full);
  assert.ok(sharedChange(l, undefined, '', ctx).full);
});

test('tauri.conf.json: the version alone asks for its tags; anything else is everything', () => {
  const C = (o) => JSON.stringify({ version: '1.0.0', app: { windows: [{ width: 1 }] }, ...o }, null, 2), f = 'src-tauri/tauri.conf.json';
  assert.deepEqual(go(f, C(), C({ version: '1.0.1' })).tags, ['@boot', '@settings', '@update']);
  assert.deepEqual(go(f, C(), C().replace(/\n/g, '\r\n')).tags, []);
  assert.ok(go(f, C(), C({ version: '1.0.1', app: { windows: [{ width: 2 }] } })).full);
  assert.ok(go(f, C(), '{').full);
});

const T = (project, file, title, ...tags) => ({ project, file, title, tags });
const base = { id: 'base', files: {} }, one = { id: 'one', files: {} };
const mem = (rows, snaps = { one }) => ({ last: new Map(rows.map(([t, r]) => [keyOf(t), { s: 'one', ok: true, ...r }])), snap: (id) => snaps[id] ?? null });
const needs = (m) => (s) => ({ full: false, tags: new Set(), specs: new Set(), ...m[s.id] });
const names = (p) => p.run.map((t) => `${t.project} ${t.title}`);

test('plan: only what a change since the last pass asks for, and what failed', () => {
  const a = T('demo', 'a', 'a', '@git'), b = T('demo', 'b', 'b', '@rail'), c = T('demo', 'c', 'c', '@git'), d = T('demo', 'd', 'd', '@rail');
  const need = needs({ base: { tags: new Set(['@git', '@rail']) }, one: { tags: new Set(['@rail']) } });
  // a passed since, b passed before a @rail change, c has no result, d failed
  assert.deepEqual(names(plan([a, b, c, d], mem([[a, {}], [b, {}], [d, { ok: false }]]), { need, base })), ['demo b', 'demo c', 'demo d']);
  // a snapshot that is gone: compared with the base
  assert.deepEqual(names(plan([a], mem([[a, { s: 'lost' }]]), { need, base })), ['demo a']);
  assert.deepEqual(names(plan([a], mem([[a, {}]]), { need: needs({ one: { full: true } }), base })), ['demo a']);
  assert.deepEqual(names(plan([a, b], mem([[a, {}], [b, {}]]), { need: needs({ one: { specs: new Set(['b']) } }), base })), ['demo b']);
});

test('plan: nothing to test runs nothing; else the smoke tests come along', () => {
  const s = T('app', 's', 'boots', '@boot', '@smoke'), a = T('demo', 'a', 'a', '@git');
  assert.deepEqual(names(plan([s, a], mem([[s, {}], [a, {}]]), { need: needs({}), base })), []);
  assert.deepEqual(names(plan([s, a], mem([[s, {}], [a, {}]]), { need: needs({ one: { tags: new Set(['@git']) } }), base })), ['app boots', 'demo a']);
});

test('plan: an app test brings its file; a demo twin stays out but for the first', () => {
  const l = [T('app', 'f', 'X (app) > one', '@git'), T('app', 'f', 'X (app) > two', '@rail'), T('app', 'f', 'X (app) > three', '@git'),
    T('demo', 'f', 'X (demo) > one', '@git'), T('demo', 'f', 'X (demo) > two', '@rail'), T('demo', 'f', 'X (demo) > three', '@git'), T('demo', 'f', 'only here', '@git')];
  const o = { need: needs({ base: { tags: new Set(['@git']) } }), base };
  const p = plan(l, mem([]), o);
  assert.deepEqual(names(p), ['app X (app) > one', 'app X (app) > two', 'app X (app) > three', 'demo X (demo) > one', 'demo only here']);
  assert.deepEqual(p.left.map((t) => t.title), ['X (demo) > three']);
  assert.equal(p.twinOf(p.left[0]), l[2]);
  assert.ok(names(plan(l, mem([]), { ...o, twins: true })).includes('demo X (demo) > three'));
  // the app's pass counts for the demo's copy too: nothing asks for it any more
  const passed = plan(l, mem([l[0], l[1], l[2], l[3], l[6]].map((t) => [t, {}])), { need: needs({ base: { full: true } }), base });
  assert.deepEqual([passed.run, passed.left, passed.why.fresh], [[], [], 7]);
  // the app skips it: the demo has to run it
  assert.ok(names(plan(l, mem([[l[2], { skip: true }]], { one: base }), o)).includes('demo X (demo) > three'));
});

test('the memory: the last result counts, a cut off line does not', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nova-memory-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  keep({ id: 'x', files: { a: '1' }, text: {} }, dir);
  note({ k: 'k', s: 'x', ok: false }, dir); note({ k: 'k', s: 'x', ok: true }, dir);
  appendFileSync(join(dir, 'results.jsonl'), '{"k":"k","ok":fal');
  const m = recall(dir);
  assert.equal(m.last.get('k').ok, true);
  assert.deepEqual(changed(m.snap('x'), { files: { b: '2' } }), ['a', 'b']);
  assert.equal(m.snap('gone'), null);
});

test('a failure is kept with its place and its plain text, and a very long one is cut', async () => {
  const { why } = await import('./reporter.mjs');
  assert.equal(why({ error: { message: '\x1b[31mError: no\x1b[39m\n', location: { file: 'C:\\e2e\\tests\\a.spec.ts', line: 7 } } }), 'a.spec.ts:7: Error: no');
  assert.equal(why({ status: 'timedOut', errors: [] }), 'timedOut');
  assert.equal(why({ errors: [{ message: 'x'.repeat(5000) }] }).length, 1200);
});
