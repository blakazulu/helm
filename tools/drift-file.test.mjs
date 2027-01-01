// Run from the repo root: node --test tools/drift-file.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDrift, driftHash } from './drift-file.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MESSAGE = 'lib/drift/drift.js is older than its sources. Run node drift/build.mjs';
const FILES = {
  'drift/src/index.js': "export{a}from'./deep/a.js';\n",
  'drift/src/deep/a.js': 'export const a=1;\nexport const b=2;\n',
  'drift/src/race.css': '.a{\n  color:red}\n',
  'drift/build.mjs': '// build\n',
  'drift/package-lock.json': '{\n}\n',
};

/** A small made-up repo whose built file is up to date. `eol` is how its sources end their lines. */
function tempRoot(t, eol = '\n') {
  const dir = mkdtempSync(join(tmpdir(), 'nova-drift-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const d of ['drift/src/deep', 'lib/drift', 'tools']) mkdirSync(join(dir, d), { recursive: true });
  for (const [name, text] of Object.entries(FILES)) writeFileSync(join(dir, name), text.replaceAll('\n', eol));
  writeFileSync(join(dir, 'lib/drift/source.sha256'), driftHash(dir) + '\n');
  writeFileSync(join(dir, 'lib/drift/drift.js'), '// built\n');
  return dir;
}

test('a matching hash passes', (t) => {
  const dir = tempRoot(t);
  assert.match(driftHash(dir), /^[0-9a-f]{64}$/);
  checkDrift(dir);
});

test('one changed byte in any source, the build or the lock file throws', (t) => {
  for (const name of Object.keys(FILES)) {
    const dir = tempRoot(t);
    writeFileSync(join(dir, name), FILES[name].replace(/.\n$/, '#\n'));
    assert.throws(() => checkDrift(dir), { message: MESSAGE }, name);
  }
});

test('a new, a renamed and a removed source throw', (t) => {
  const more = tempRoot(t), moved = tempRoot(t), less = tempRoot(t);
  writeFileSync(join(more, 'drift/src/b.js'), '');
  renameSync(join(moved, 'drift/src/deep/a.js'), join(moved, 'drift/src/deep/b.js'));
  rmSync(join(less, 'drift/src/race.css'));
  for (const dir of [more, moved, less]) assert.throws(() => checkDrift(dir), { message: MESSAGE });
});

test('a missing hash file throws', (t) => {
  const dir = tempRoot(t);
  rmSync(join(dir, 'lib/drift/source.sha256'));
  assert.throws(() => checkDrift(dir), { message: MESSAGE });
});

test('a missing built file throws, although its hash is there', (t) => {
  const dir = tempRoot(t);
  rmSync(join(dir, 'lib/drift/drift.js'));
  assert.throws(() => checkDrift(dir), { message: MESSAGE });
});

test('the same sources with CRLF have the same hash', (t) => {
  const lf = tempRoot(t), crlf = tempRoot(t, '\r\n');
  copyFileSync(join(lf, 'lib/drift/source.sha256'), join(crlf, 'lib/drift/source.sha256'));
  checkDrift(crlf);
});

test('started on its own it says so and ends with 1, or says nothing and ends with 0', (t) => {
  const dir = tempRoot(t), script = join(dir, 'tools', 'drift-file.mjs');
  copyFileSync(join(ROOT, 'tools', 'drift-file.mjs'), script);
  const run = () => { const r = spawnSync(process.execPath, [script], { encoding: 'utf8' }); return [r.status, r.stdout + r.stderr]; };
  assert.deepEqual(run(), [0, '']);
  writeFileSync(join(dir, 'drift/src/index.js'), '');
  assert.deepEqual(run(), [1, MESSAGE + '\n']);
});

test('started through a linked folder it checks all the same', (t) => {
  const dir = tempRoot(t), away = mkdtempSync(join(tmpdir(), 'nova-drift-link-')), link = join(away, 'tools');
  /* the link goes first: what it leads to is not this folder's */
  t.after(() => { rmdirSync(link); rmSync(away, { recursive: true, force: true }); });
  copyFileSync(join(ROOT, 'tools', 'drift-file.mjs'), join(dir, 'tools', 'drift-file.mjs'));
  symlinkSync(join(dir, 'tools'), link, 'junction');
  rmSync(join(dir, 'lib/drift/drift.js'));
  const r = spawnSync(process.execPath, [join(link, 'drift-file.mjs')], { encoding: 'utf8' });
  assert.deepEqual([r.status, r.stdout + r.stderr], [1, MESSAGE + '\n']);
});
