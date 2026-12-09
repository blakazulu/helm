// Run from the repo root: node --test tools/stitch.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoHelmHtml, partList, stitch } from './stitch.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'tools', 'stitch.mjs');

function tempRoot(t, order, files) {
  const dir = mkdtempSync(join(tmpdir(), 'helm-stitch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'page'), { recursive: true });
  writeFileSync(join(dir, 'page', 'order.txt'), order);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'page', name), text);
  return dir;
}

test('joins the listed parts in order with nothing between them', (t) => {
  const dir = tempRoot(t, 'a.html\nb.html\n', { 'a.html': 'a\n', 'b.html': 'b\n' });
  assert.equal(stitch(dir), 'a\nb\n');
});

test('a listed part that is missing throws', (t) => {
  const dir = tempRoot(t, 'a.html\nb.html\n', { 'a.html': 'a\n' });
  assert.throws(() => partList(dir), { message: 'page/b.html is listed in order.txt but missing' });
});

test('a path listed twice throws', (t) => {
  const dir = tempRoot(t, 'a.html\nb.html\na.html\n', { 'a.html': 'a\n', 'b.html': 'b\n' });
  assert.throws(() => partList(dir), { message: 'page/a.html is listed twice in order.txt' });
});

test('a path with .. or a leading slash throws', (t) => {
  const up = tempRoot(t, 'a.html\n../outside.html\n', { 'a.html': 'a\n' });
  assert.throws(() => partList(up), { message: 'page/../outside.html must stay inside page/' });
  const abs = tempRoot(t, 'a.html\n/etc/hosts\n', { 'a.html': 'a\n' });
  assert.throws(() => partList(abs), { message: 'page//etc/hosts must stay inside page/' });
});

test('a part not listed throws', (t) => {
  const dir = tempRoot(t, 'a.html\n', { 'a.html': 'a\n', 'c.html': 'c\n' });
  assert.throws(() => partList(dir), { message: 'page/c.html is not listed in order.txt' });
});

test('a part without a final newline throws', (t) => {
  const dir = tempRoot(t, 'a.html\n', { 'a.html': 'a' });
  assert.throws(() => stitch(dir), { message: 'page/a.html does not end with a newline' });
});

test('blank and # lines in order.txt are ignored', (t) => {
  const dir = tempRoot(t, '# note\n\na.html\n\n# more\nb.html\n', { 'a.html': 'a\n', 'b.html': 'b\n' });
  assert.deepEqual(partList(dir), ['a.html', 'b.html']);
});

test('assertNoHelmHtml throws when helm.html exists and not otherwise', (t) => {
  const dir = tempRoot(t, '', {});
  assert.doesNotThrow(() => assertNoHelmHtml(dir));
  writeFileSync(join(dir, 'helm.html'), 'x');
  assert.throws(() => assertNoHelmHtml(dir), { message: 'helm.html must not exist: the page is built from page/ (see page/order.txt)' });
});

test('the command line writes --out and fails with exit code 1 on a missing part', (t) => {
  const dir = tempRoot(t, 'a.html\n', { 'a.html': 'a\n' });
  const out = join(dir, 'out.html');
  const ok = spawnSync(process.execPath, [SCRIPT, '--root', dir, '--out', out], { cwd: dir });
  assert.equal(ok.status, 0, String(ok.stderr));
  assert.equal(readFileSync(out, 'utf8'), 'a\n');
  writeFileSync(join(dir, 'page', 'order.txt'), 'a.html\nzz.html\n');
  const bad = spawnSync(process.execPath, [SCRIPT, '--root', dir, '--out', out], { cwd: dir });
  assert.equal(bad.status, 1);
  assert.match(String(bad.stderr), /page\/zz\.html is listed in order\.txt but missing/);
});

test('the command line works from another working folder, with --root or the script place as root', (t) => {
  const dir = tempRoot(t, 'a.html\n', { 'a.html': 'a\n' });
  const elsewhere = mkdtempSync(join(tmpdir(), 'helm-stitch-cwd-'));
  t.after(() => rmSync(elsewhere, { recursive: true, force: true }));
  const withRoot = spawnSync(process.execPath, [SCRIPT, '--root', dir, '--out', 'o.html'], { cwd: elsewhere });
  assert.equal(withRoot.status, 0, String(withRoot.stderr));
  assert.equal(readFileSync(join(elsewhere, 'o.html'), 'utf8'), 'a\n');
  // no --root: the repo (found from the script) is used, never the working folder
  const dflt = spawnSync(process.execPath, [SCRIPT], { cwd: dir, maxBuffer: 64e6 });
  if (dflt.status !== 0) assert.ok(String(dflt.stderr).includes(join(ROOT, 'page')), String(dflt.stderr));
  else assert.notEqual(String(dflt.stdout), 'a\n');
});

const tracked = execFileSync('git', ['ls-files', '--eol', 'page/'], { cwd: ROOT, encoding: 'utf8' }).trim();
test('partsAreLf', { skip: tracked ? false : 'page/ has no tracked files yet (Task 2 creates them)' }, () => {
  for (const line of tracked.split('\n')) {
    assert.ok(line.startsWith('i/lf') && line.includes('w/lf'), `not LF: ${line}`);
  }
});

test('pageShape: the real page has the expected frame', () => {
  const page = stitch(ROOT);
  assert.ok(page.startsWith('<title>Helm</title>\n<style>\n'));
  assert.ok(page.endsWith('</script>\n'));
  const lines = page.split('\n');
  const styleEnd = lines.indexOf('</style>');
  assert.ok(styleEnd > 0);
  assert.equal(lines.slice(styleEnd + 1).filter((l) => l === '<script>').length, 1);
});
