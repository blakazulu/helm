// Run from the repo root: node --test tools/build-site.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { NEEDS, build, checkOut, checkSource, startedAs, wrap } from './build-site.mjs';
import { stitch } from './stitch.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'nova-site-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A minimal page tree in a temp root: page/order.txt, head, one script part with the given text, tail, and the lib the build copies. */
function pageTree(dir, scriptText) {
  mkdirSync(join(dir, 'page', 'script'), { recursive: true });
  mkdirSync(join(dir, 'lib', 'xterm'), { recursive: true });
  writeFileSync(join(dir, 'lib', 'xterm', 'xterm.js'), '/* xterm */');
  writeFileSync(join(dir, 'page', 'order.txt'), 'head.html\nscript/010-a.js\ntail.html\n');
  writeFileSync(join(dir, 'page', 'head.html'), '<title>Nova</title>\n<script>\n');
  writeFileSync(join(dir, 'page', 'script', '010-a.js'), scriptText);
  writeFileSync(join(dir, 'page', 'tail.html'), '</script>\n');
}

test('checkSource accepts the real stitched page', () => {
  checkSource(stitch(ROOT));
});

test('checkSource names everything that is missing', () => {
  const html = NEEDS.join('\n').replace('function closeTile(t,nova){', 'function shutTile(t){');
  assert.throws(() => checkSource(html), { message: 'the page no longer has: function closeTile(t,nova){' });
});

test('wrap puts before, Nova and the scene in that order, and hides the page from search engines', () => {
  const out = wrap('<title>Nova</title><script>NOVA</script>', 'BEFORE', 'SCENE');
  assert.match(out, /^<!doctype html>/);
  assert.match(out, /<meta name="robots" content="noindex">/);
  assert.ok(out.indexOf('BEFORE') < out.indexOf('NOVA') && out.indexOf('NOVA') < out.indexOf('SCENE'));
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

/* the parts are one script: a name that two of them declare stops the whole page, and no test of a single part sees it */
test('the script of the stitched page can be read as one', () => {
  const l = [...stitch(ROOT).matchAll(/<script>([^]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(l.some((x) => x.length > 1e6)); for (const x of l) new vm.Script(x);
});

test('build() on a page tree writes site/demo/index.html that contains the stitched text', async (t) => {
  const dir = tempDir(t);
  const root = join(dir, 'root');
  const out = join(dir, 'demo');
  pageTree(root, NEEDS.join('\n') + '\n');
  await build({ root, out });
  const built = readFileSync(join(out, 'index.html'), 'utf8');
  assert.ok(built.includes(stitch(root)));
  assert.ok(existsSync(join(out, 'lib/xterm/xterm.js')));
});

test('checkSource still names a missing NEEDS entry against the stitched text', (t) => {
  const root = join(tempDir(t), 'root');
  pageTree(root, NEEDS.filter((n) => n !== 'function closeTile(t,nova){').join('\n') + '\n');
  assert.throws(() => checkSource(stitch(root)), /no longer has: function closeTile\(t,nova\)\{/);
});

test('a missing name fails the build and keeps the last output', async (t) => {
  const dir = tempDir(t);
  const badRoot = join(dir, 'root');
  const out = join(dir, 'demo');
  mkdirSync(out);
  pageTree(badRoot, NEEDS.filter((n) => n !== 'function closeTile(t,nova){').join('\n') + '\n');
  writeFileSync(join(out, 'index.html'), 'last good');
  await assert.rejects(build({ root: badRoot, out }), /no longer has: function closeTile/);
  assert.equal(readFileSync(join(out, 'index.html'), 'utf8'), 'last good');
});

/* only the path check runs here, never build(): if the check broke, build() would delete what it is given */
test('only site/demo and the tests own temp folders may be emptied', () => {
  for (const out of [ROOT, join(ROOT, 'site'), join(ROOT, 'site', 'media'), join(ROOT, 'site', 'demo', '..'), join(ROOT, 'site', 'demo', 'lib'),
    join(ROOT, 'docs'), dirname(ROOT), tmpdir(), join(tmpdir(), 'other', 'demo'), join(tmpdir(), 'nova-site-x')]) {
    assert.throws(() => checkOut(out), /refusing to write/, out);
  }
  assert.equal(checkOut(join(ROOT, 'site', 'demo')), join(ROOT, 'site', 'demo'));
  assert.equal(checkOut(join(tmpdir(), 'nova-site-x', 'demo')), join(tmpdir(), 'nova-site-x', 'demo'));
});

test('the script knows it was started directly, also through a linked folder', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nova-link-'));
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
  assert.equal(w.__novaSite.storage, 'memory');
  assert.equal(w.document.body.added[0].id, 'nova-site-cover');
});

test('a browser that refuses the stand-in still skips the tour', () => {
  const w = runBefore({ replaceable: false });
  assert.equal(w.realStorage.get('canvas-terminal-onboarded'), '1');
  assert.equal(w.__novaSite.storage, 'real');
});

test('blocked storage does not stop the page', () => {
  assert.doesNotThrow(() => runBefore({ replaceable: false, throws: true }));
});

/* ---- the pages of the website (site/) ---- */
const SITE = join(ROOT, 'site');
const PAGES = { '/': 'index.html', '/features/': 'features/index.html' };
const HOME = 'https://nova.esekpo.co.il';
const page = (path) => readFileSync(join(SITE, PAGES[path]), 'utf8');
/* made elsewhere: the demo by the build, the pictures and the film by video/ (video/nova-film, video/nova-capture) */
const MADE = /^\/(demo\/|media\/)/;

test('every link and file on the pages exists, also the place a link points to', () => {
  for (const from of Object.keys(PAGES)) {
    for (const [, url] of page(from).matchAll(/\s(?:href|src|poster)="([^"]+)"/g)) {
      if (/^https:\/\//.test(url)) continue;
      const u = new URL(url, HOME + from);
      if (MADE.test(u.pathname)) continue;
      if (PAGES[u.pathname]) assert.ok(!u.hash || page(u.pathname).includes(`id="${u.hash.slice(1)}"`), `${from}: ${url}`);
      else assert.ok(existsSync(join(SITE, u.pathname)), `${from}: ${url}`);
    }
  }
});

test('ids are used once, and every picture has an alt text and a size', () => {
  for (const from of Object.keys(PAGES)) {
    const ids = [...page(from).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, from);
    for (const [img] of page(from).matchAll(/<img[^>]*>/g)) for (const a of ['alt', 'width', 'height']) assert.ok(img.includes(` ${a}="`), img);
  }
});

test('each page names itself, and the map lists them all', () => {
  const map = readFileSync(join(SITE, 'sitemap.xml'), 'utf8');
  for (const from of Object.keys(PAGES)) {
    assert.ok(page(from).includes(`<link rel="canonical" href="${HOME + from}">`), from);
    assert.ok(page(from).includes(`<meta property="og:url" content="${HOME + from}">`), from);
    assert.ok(page(from).includes(`${HOME}/media/nova/share.png`), from);
    assert.ok(map.includes(`<loc>${HOME + from}</loc>`), from);
  }
});

test('the pages load nothing from another server, and hold no long dashes', () => {
  for (const name of [...Object.values(PAGES), 'nova.css', 'nova.js', 'llms.txt']) {
    const text = readFileSync(join(SITE, name), 'utf8');
    assert.doesNotMatch(text, /[\u2013\u2014]/, name);
    assert.doesNotMatch(text, /<(?:script|img|video|source|track|iframe)[^>]*\ssrc="(?:https?:)?\/\//, name);
    assert.doesNotMatch(text, /<link[^>]*rel="(?:stylesheet|preload|preconnect)"[^>]*href="(?:https?:)?\/\//, name);
    assert.doesNotMatch(text, /url\(["']?(?:https?:)?\/\//, name);
  }
});

test('the old name is only where the pages explain it, and the old address still leads here', () => {
  for (const from of Object.keys(PAGES)) assert.doesNotMatch(page(from).replaceAll("Had Helm, Nova's old name?", ''), /helm/i, from);
  assert.match(readFileSync(join(SITE, '_redirects'), 'utf8'), /^https:\/\/helm\.esekpo\.co\.il\/\*\s+https:\/\/nova\.esekpo\.co\.il\/:splat\s+301!/m);
});

test('the fonts come with their license', () => {
  for (const f of ['unbounded.woff2', 'mona-sans.woff2']) assert.equal(readFileSync(join(SITE, 'fonts', f)).toString('latin1', 0, 4), 'wOF2');
  for (const f of ['OFL-unbounded.txt', 'OFL-mona-sans.txt']) assert.match(readFileSync(join(SITE, 'fonts', f), 'utf8'), /SIL OPEN FONT LICENSE/i);
});

test("the homepage listens for the demo's own messages", () => {
  const js = readFileSync(join(SITE, 'nova.js'), 'utf8');
  const made = readFileSync(join(ROOT, 'tools/site-before.js'), 'utf8') + readFileSync(join(ROOT, 'tools/site-scene.js'), 'utf8');
  for (const m of ['nova-demo-ready', 'nova-demo-leave']) assert.ok(js.includes(m) && made.includes(m), m);
});

test("the film's chapters are those of its script", () => {
  const { chapters } = JSON.parse(readFileSync(join(ROOT, 'video/nova-social.json'), 'utf8'));
  const shown = [...page('/').matchAll(/data-at="([\d.]+)">([^<]+)</g)].map((m) => [Number(m[1]), m[2]]);
  assert.deepEqual(shown, chapters.map((c) => [c.start, c.title]));
});
