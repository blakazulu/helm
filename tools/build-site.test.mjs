// Run from the repo root: node --test tools/build-site.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { NEEDS, build, checkOut, checkSource, startedAs, wrap } from './build-site.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'helm-site-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('checkSource accepts the real helm.html', () => {
  checkSource(readFileSync(join(ROOT, 'helm.html'), 'utf8'));
});

test('checkSource names everything that is missing', () => {
  const html = NEEDS.join('\n').replace('function closeTile(t,nova){', 'function shutTile(t){');
  assert.throws(() => checkSource(html), { message: 'helm.html no longer has: function closeTile(t,nova){' });
});

test('wrap puts before, Helm and the scene in that order, and hides the page from search engines', () => {
  const out = wrap('<title>Helm</title><script>HELM</script>', 'BEFORE', 'SCENE');
  assert.match(out, /^<!doctype html>/);
  assert.match(out, /<meta name="robots" content="noindex">/);
  assert.ok(out.indexOf('BEFORE') < out.indexOf('HELM') && out.indexOf('HELM') < out.indexOf('SCENE'));
});

test('wrap keeps $ signs in the sources', () => {
  const out = wrap("a$&b$'c", '$1', '$$');
  assert.ok(out.includes("a$&b$'c") && out.includes('$1') && out.includes('$$'));
});

test('build rebuilds the folder and copies lib', async (t) => {
  const out = join(tempDir(t), 'demo');
  mkdirSync(out);
  writeFileSync(join(out, 'stale.txt'), 'old');
  await build({ root: ROOT, out });
  assert.ok(existsSync(join(out, 'index.html')));
  assert.ok(existsSync(join(out, 'lib/xterm/xterm.js')));
  assert.ok(!existsSync(join(out, 'stale.txt')));
});

test('a missing name fails the build and keeps the last output', async (t) => {
  const dir = tempDir(t);
  const badRoot = join(dir, 'root');
  const out = join(dir, 'demo');
  mkdirSync(badRoot);
  mkdirSync(out);
  writeFileSync(join(badRoot, 'helm.html'), NEEDS.filter((n) => n !== 'function closeTile(t,nova){').join('\n'));
  writeFileSync(join(out, 'index.html'), 'last good');
  await assert.rejects(build({ root: badRoot, out }), /no longer has: function closeTile/);
  assert.equal(readFileSync(join(out, 'index.html'), 'utf8'), 'last good');
});

/* only the path check runs here, never build(): if the check broke, build() would delete what it is given */
test('only site/demo and the tests own temp folders may be emptied', () => {
  for (const out of [ROOT, join(ROOT, 'site'), join(ROOT, 'site', 'media'), join(ROOT, 'site', 'demo', '..'), join(ROOT, 'site', 'demo', 'lib'),
    join(ROOT, 'docs'), dirname(ROOT), tmpdir(), join(tmpdir(), 'other', 'demo'), join(tmpdir(), 'helm-site-x')]) {
    assert.throws(() => checkOut(out), /refusing to write/, out);
  }
  assert.equal(checkOut(join(ROOT, 'site', 'demo')), join(ROOT, 'site', 'demo'));
  assert.equal(checkOut(join(tmpdir(), 'helm-site-x', 'demo')), join(tmpdir(), 'helm-site-x', 'demo'));
});

test('the script knows it was started directly, also through a linked folder', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'helm-link-'));
  const link = join(dir, 'tools');
  /* the link goes first and the folder is removed only when empty: nothing behind the link is ever touched */
  t.after(() => { unlinkSync(link); rmdirSync(dir); });
  symlinkSync(join(ROOT, 'tools'), link, 'junction');
  assert.equal(startedAs(join(link, 'build-site.mjs')), true);
  assert.equal(startedAs(join(ROOT, 'tools', 'build-site.mjs')), true);
  assert.equal(startedAs(join(ROOT, 'tools', 'build-site.test.mjs')), false);
  assert.equal(startedAs(join(ROOT, 'no-such-file.mjs')), false);
  assert.equal(startedAs(undefined), false);
});

/** Runs site-before.js in a page-like context. `replaceable`: can localStorage be redefined; `throws`: is it blocked. */
function runBefore({ replaceable, throws = false }) {
  const realStorage = new Map();
  const real = {
    getItem: (k) => realStorage.get(k) ?? null,
    setItem: (k, v) => void realStorage.set(k, String(v)),
  };
  const document = {
    createElement: () => ({ style: {} }),
    body: { added: [], append(el) { this.added.push(el); } },
    addEventListener() {},
  };
  const ctx = vm.createContext({ document, realStorage });
  Object.defineProperty(ctx, 'localStorage', {
    configurable: replaceable,
    get() {
      if (throws) throw new Error('storage is blocked');
      return real;
    },
  });
  vm.runInContext('var window = globalThis; window.parent = window;', ctx);
  vm.runInContext(readFileSync(join(ROOT, 'tools/site-before.js'), 'utf8'), ctx);
  return ctx;
}

test('storage is in memory and starts with the tour seen', () => {
  const w = runBefore({ replaceable: true });
  assert.equal(w.localStorage.getItem('canvas-terminal-onboarded'), '1');
  w.localStorage.setItem('k', 'v');
  assert.equal(w.localStorage.getItem('k'), 'v');
  assert.equal(w.localStorage.getItem('missing'), null);
  assert.equal(w.realStorage.size, 0);
  assert.equal(w.__helmSite.storage, 'memory');
  assert.equal(w.document.body.added[0].id, 'helm-site-cover');
});

test('a browser that refuses the stand-in still skips the tour', () => {
  const w = runBefore({ replaceable: false });
  assert.equal(w.realStorage.get('canvas-terminal-onboarded'), '1');
  assert.equal(w.__helmSite.storage, 'real');
});

test('blocked storage does not stop the page', () => {
  assert.doesNotThrow(() => runBefore({ replaceable: false, throws: true }));
});
