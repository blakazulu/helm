// Run from the repo root: node --test e2e/affected.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pageParts, rustUnmapped, select, tagsForChange } from './affected.mjs';

const MAP = { areas: { '@boot': '', '@sidebar': '' }, html: { head: ['@boot'], parts: [] } };

function tempRoot(t, order, files) {
  const dir = mkdtempSync(join(tmpdir(), 'nova-affected-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'page'), { recursive: true });
  writeFileSync(join(dir, 'page', 'order.txt'), order);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'page', name), text);
  return dir;
}

const PARTS = [
  { file: 'head.html', tags: ['@boot'], stress: false },
  { file: 'script/010-a.js', tags: ['@sidebar'], stress: true },
];

test('tagsForChange maps a part to its own tags', () => {
  assert.deepEqual(tagsForChange('page/script/010-a.js', PARTS), { tags: ['@sidebar'], stress: true });
  assert.deepEqual(tagsForChange('page/head.html', PARTS), { tags: ['@boot'], stress: false });
});

test('a change to page/order.txt is the full suite', () => {
  assert.deepEqual(tagsForChange('page/order.txt', PARTS), { full: 'page/order.txt: changes what the page is made of' });
});

test('a page file that is not a listed part is the full suite, with a reason', () => {
  const r = tagsForChange('page/script/999-new.js', PARTS);
  assert.ok(typeof r.full === 'string' && r.full.includes('page/script/999-new.js'), JSON.stringify(r));
});

test('pageParts reports a part missing from html.parts', (t) => {
  const root = tempRoot(t, 'head.html\nb.html\n', { 'head.html': 'h\n', 'b.html': 'b\n' });
  const map = { ...MAP, html: { head: ['@boot'], parts: [{ file: 'head.html', tags: ['@boot'] }] } };
  const { errors } = pageParts(root, map);
  assert.ok(errors.some((e) => e.includes('b.html') && e.includes('html.parts')), errors.join('\n'));
});

test('pageParts reports an html.parts entry with no part, and an unknown tag', (t) => {
  const root = tempRoot(t, 'head.html\n', { 'head.html': 'h\n' });
  const map = { ...MAP, html: { head: ['@boot'], parts: [{ file: 'head.html', tags: ['@nope'] }, { file: 'gone.html', tags: ['@boot'] }] } };
  const { errors } = pageParts(root, map);
  assert.ok(errors.some((e) => e.includes('gone.html')), errors.join('\n'));
  assert.ok(errors.some((e) => e.includes('@nope')), errors.join('\n'));
});

test('pageParts reports nova.html existing', (t) => {
  const root = tempRoot(t, 'head.html\n', { 'head.html': 'h\n' });
  writeFileSync(join(root, 'nova.html'), 'x');
  const map = { ...MAP, html: { head: ['@boot'], parts: [{ file: 'head.html', tags: ['@boot'] }] } };
  const { errors } = pageParts(root, map);
  assert.ok(errors.some((e) => e.includes('nova.html must not exist')), errors.join('\n'));
});

test('pageParts is clean for a matching tree', (t) => {
  const root = tempRoot(t, 'head.html\n', { 'head.html': 'h\n' });
  const map = { ...MAP, html: { head: ['@boot'], parts: [{ file: 'head.html', tags: ['@boot'], stress: true }] } };
  const r = pageParts(root, map);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.parts, [{ file: 'head.html', tags: ['@boot'], stress: true }]);
});

test("a changed src-tauri/src/nova_session/tests.rs maps to the nova_session entry's tags and filter", () => {
  const sel = select({ files: new Map([['src-tauri/src/nova_session/tests.rs', []]]) });
  assert.deepEqual(sel.full, []);
  assert.deepEqual([...sel.rust], ['nova_session']);
  assert.ok(sel.tags.has('@nova'), [...sel.tags.keys()].join(' '));
});

test('check lists nested rust files', () => {
  const rust = { 'a.rs': { tags: [] }, 'dir/': { tags: [] } };
  const files = ['src-tauri/src/a.rs', 'src-tauri/src/dir/mod.rs', 'src-tauri/src/dir/tests.rs', 'src-tauri/src/b.rs', 'src-tauri/src/other/x.rs'];
  assert.deepEqual(rustUnmapped(files, rust), ['src-tauri/src/b.rs', 'src-tauri/src/other/x.rs']);
  // and a directory entry in the real areas.json is found for a nested file
  assert.deepEqual(rustUnmapped(['src-tauri/src/nova_session/mod.rs']), []);
});

test("Drift's sources and its built file ask for @drift only, its stale-file check for nothing", () => {
  for (const f of ['drift/src/x.js', 'lib/drift/drift.js']) {
    const sel = select({ files: new Map([[f, null]]) });
    assert.deepEqual([[...sel.tags.keys()], sel.full, sel.stress.size], [['@drift'], [], 0], f);
  }
  assert.deepEqual(select({ files: new Map([['tools/drift-file.mjs', null]]) }).none, ['tools/drift-file.mjs']);
  assert.equal(select({ files: new Map([['lib/xterm/xterm.js', null]]) }).full.length, 1); // the rest of lib/ still runs everything
});
