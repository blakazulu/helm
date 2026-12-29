// Run from the repo root: node --test tools/build-site.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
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
  writeFileSync(join(dir, 'lib', 'README.md'), 'about the repo');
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
  assert.ok(!existsSync(join(out, 'lib/README.md')));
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
/* made by the build on each deploy. The pictures and the film (video/nova-capture, video/nova-film) are committed */
const MADE = /^\/demo\//;

test('every link and file on the pages exists, also the place a link points to', () => {
  for (const from of Object.keys(PAGES)) {
    for (const [, url] of page(from).matchAll(/\s(?:href|src|poster|srcset)="([^"]+)"/g)) {
      if (/^https:\/\//.test(url) || url.startsWith('data:')) continue;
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
    assert.ok(page(from).includes(`${HOME}/media/nova/share.png?v=`), from);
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

test('the files that nova.css and nova.js name exist too', () => {
  const css = readFileSync(join(SITE, 'nova.css'), 'utf8');
  const urls = [...css.matchAll(/url\((\/[^)"']+)\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 4);
  for (const u of urls) assert.ok(existsSync(join(SITE, u)), u);
  for (const [, id] of readFileSync(join(SITE, 'nova.js'), 'utf8').matchAll(/href='\/features\/#([^']+)'/g)) assert.ok(page('/features/').includes(`id="${id}"`), id);
});

test('a link to the site shows the new card: one version of the picture everywhere', () => {
  const all = Object.keys(PAGES).flatMap((p) => page(p).match(/share\.png[^"]*/g));
  assert.equal(new Set(all).size, 1, String(all));
  assert.match(all[0], /^share\.png\?v=\d+$/);
  assert.equal(all.length, 5);
});

test('the old name is nowhere a visitor or a search engine can see it, and the old address still leads here', () => {
  for (const name of [...Object.values(PAGES), 'nova.css', 'nova.js', 'llms.txt', 'robots.txt', 'sitemap.xml']) assert.doesNotMatch(readFileSync(join(SITE, name), 'utf8'), /helm/i, name);
  assert.match(readFileSync(join(SITE, '_redirects'), 'utf8'), /^https:\/\/helm\.esekpo\.co\.il\/\*\s+https:\/\/nova\.esekpo\.co\.il\/:splat\s+301!/m);
});

test('the pictures with the old name lead to those of today, and no page uses one', () => {
  const rules = readFileSync(join(SITE, '_redirects'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/));
  /* the first rule that fits wins, so the old address stays on top */
  assert.equal(rules[0][0], 'https://helm.esekpo.co.il/*');
  const old = ['share.jpg', 'share-v2.png', 'icon.png', 'hero-full.webp', 'hero-narrow.webp', 'mockup-1.webp', 'mockup-2.webp', 'mockup-3.webp'].map((f) => '/media/' + f);
  assert.deepEqual(rules.slice(1).map((r) => r[0]), old);
  for (const [from, to, status] of rules.slice(1)) {
    /* without the "!" Netlify serves the old file, as it still exists */
    assert.equal(status, '301!', from);
    assert.ok(to.startsWith('/media/nova/') && existsSync(join(SITE, to)), to);
    for (const name of [...Object.values(PAGES), 'nova.css', 'nova.js', 'llms.txt']) assert.ok(!readFileSync(join(SITE, name), 'utf8').includes(from), `${name}: ${from}`);
  }
});

test('the built demo does not say the old name either', async (t) => {
  const out = join(tempDir(t), 'demo');
  await build({ root: ROOT, out });
  const demo = readFileSync(join(out, 'index.html'), 'utf8');
  assert.deepEqual(demo.match(/.{0,40}helm.{0,40}/gi) ?? [], []);
  assert.ok(demo.includes('Documents\\\\Nova\\\\Memory'));
  /* what the build copies next to it */
  for (const f of readdirSync(join(out, 'lib'), { recursive: true, withFileTypes: true })) {
    if (f.isFile()) assert.doesNotMatch(readFileSync(join(f.parentPath, f.name), 'utf8'), /\bhelm\b/i, f.name);
  }
});

test('nothing on the site comes from a mockup folder', () => {
  for (const name of [...Object.values(PAGES), 'nova.css', 'nova.js']) assert.doesNotMatch(readFileSync(join(SITE, name), 'utf8'), /["'(]\/?(?:\.\.\/)*mockups\//, name);
});

test('the homepage has every place that nova.js looks for', () => {
  const js = readFileSync(join(SITE, 'nova.js'), 'utf8');
  const init = js.slice(js.indexOf('function init(){'), js.indexOf('function guidePage(){'));
  const ids = [...init.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]);
  assert.ok(ids.length > 6);
  for (const id of ids) assert.ok(page('/').includes(`id="${id}"`), id);
  for (const c of ['hero', 'txt', 'bd', 'screen', 'spill', 'ctl', 'lost', 'con', 'cs', 'deck', 'rail', 'demo', 'slow', 'nav']) assert.match(page('/'), new RegExp(`class="${c}[" ]`), c);
  /* and the data-* marks of the film's buttons, as its selectors write them */
  const marks = new Set([...init.matchAll(/\[(data-[\w-]+)\]/g)].map((m) => m[1]).filter((m) => m !== 'data-t'));
  for (const m of ['data-play', 'data-sound', 'data-captions', 'data-full', 'data-at', 'data-motion']) assert.ok(marks.has(m), 'nova.js no longer asks for ' + m);
  for (const m of marks) assert.match(page('/'), new RegExp(`<button[^>]* ${m}[ =>]`), m);
});

test('without scripts every feature still has its words and a picture', () => {
  const deck = page('/').split('<div class="deck">')[1].split('</section>')[0];
  const all = deck.split(/<div><h3>/).slice(1);
  assert.equal(all.length, 6);
  for (const f of all) assert.match(f, /^[^<]+<\/h3><p>[^<]+<\/p><div class="(?:shot|dials)/);
  /* nova.js puts something to try in the place of these */
  for (const i of [0, 2, 3]) assert.ok(all[i].includes('class="shot'), all[i].slice(0, 40));
  assert.match(page('/'), /<html lang="en" class="still">/);
});

test('the film can be used without a mouse and without sound', () => {
  const film = page('/').split('id="film"')[1].split('</section>')[0];
  for (const m of ['data-play', 'data-sound', 'data-captions', 'data-full', 'data-big']) assert.equal(film.split(new RegExp(` ${m}[ >]`)).length, 2, m);
  assert.equal(film.match(/<button/g).length, 9);
  for (const [b] of film.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)) assert.ok(/aria-label="[^"]+"/.test(b) || b.replace(/<[^>]+>/g, '').trim(), b);
  assert.match(film, /<video[^>]* controls muted playsinline preload="none"/);
  assert.match(film, /<track kind="captions" src="\/media\/nova-tour\.vtt" srclang="en" label="English" default>/);
  assert.match(readFileSync(join(SITE, 'media/nova-tour.vtt'), 'utf8'), /^WEBVTT/);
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

/* one list for the page, the film, its captions and its script */
const CHAPTERS = [[0, 'One board'], [13.5, 'Agent teams'], [29, 'Mockups and phone'], [42, 'Point and refine']];

test("the film's chapters have the shared names and times", () => {
  assert.deepEqual([...page('/').matchAll(/data-at="([\d.]+)">([^<]+)</g)].map((m) => [Number(m[1]), m[2]]), CHAPTERS);
});

const script = JSON.parse(readFileSync(join(ROOT, 'video/nova-social.json'), 'utf8'));
test("the film's script has the same chapters", () => {
  assert.deepEqual(script.chapters.map((c) => [c.start, c.title]), CHAPTERS);
});
test('the captions and the film in words say what the voice says', () => {
  const lines = script.scenes.flatMap((x) => x.lines), clock = (t) => `00:00:${t.toFixed(3).padStart(6, '0')}`;
  const cues = readFileSync(join(SITE, 'media/nova-tour.vtt'), 'utf8').replaceAll('\r', '').trim().split('\n\n').slice(1).map((c) => c.split('\n').slice(1));
  assert.deepEqual(cues, lines.map((l) => [`${clock(l.from)} --> ${clock(l.to)}`, l.text]));
  /* the words of each scene stand together, under the chapter they belong to; the last two scenes are the end */
  const part = page('/features/').match(/id="film-text">([\s\S]*?)<\/section>/)[1], said = [...part.matchAll(/<h3>([^<]+), 0:(\d\d)<\/h3>\s*<p>([^<]+)<\/p>\s*<p><b>On screen:<\/b> [^<]{40}/g)].map((m) => [m[1], Number(m[2]), m[3]]);
  const words = (...ids) => script.scenes.filter((x) => ids.includes(x.id)).flatMap((x) => x.lines).map((l) => l.text).join(' ');
  assert.deepEqual(said, [...script.chapters.map((c) => [c.title, Math.floor(c.start), words(c.scene)]), ['The end', 53, words('close', 'address')]]);
  for (const x of script.scenes) assert.ok(part.includes(`"${x.headline}"`), `the film in words leaves out the headline of ${x.id}`);
});
