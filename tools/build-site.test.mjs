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

/* ---- what search and answer engines read ---- */
const esc = (s) => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&nbsp;', ' ').replaceAll('&#8209;', '-').replaceAll('&amp;', '&');
const meta = (path, name) => {
  const all = [...page(path).matchAll(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)">`, 'g'))];
  assert.equal(all.length, 1, `${path}: ${name}`);
  return esc(all[0][1]);
};
const title = (path) => esc(page(path).match(/<title>([^<]+)<\/title>/)[1]);
const graph = (path) => {
  const all = [...page(path).matchAll(/<script type="application\/ld\+json">([^]*?)<\/script>/g)];
  assert.ok(all.length, path);
  /* one block for each thing, as some checkers do not look inside an @graph. The @ids still link them */
  return all.map(([, text]) => {
    const { '@context': context, ...node } = JSON.parse(text);
    assert.equal(context, 'https://schema.org');
    assert.ok(node['@type'] && !('@graph' in node), text.slice(0, 80));
    return node;
  });
};
/** Every object and text in a page's JSON-LD, at any depth. */
const deep = (x) => [x, ...(x && typeof x === 'object' ? Object.values(x).flatMap(deep) : [])];
/** The words of a page without its scripts, as a visitor without scripts gets them. */
const words = (path) => esc(page(path).split('<body')[1].replace(/<script[^]*?<\/script>/g, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ');
/** Does this address of the site exist: a page and its anchor, a file, or the demo that the build makes? */
const lives = (url) => {
  const u = new URL(url);
  if (MADE.test(u.pathname)) return true;
  if (PAGES[u.pathname]) return !u.hash || page(u.pathname).includes(`id="${u.hash.slice(1)}"`);
  return existsSync(join(SITE, u.pathname));
};

test('each page has a title and a description of its own, the same in every card', () => {
  const paths = Object.keys(PAGES);
  for (const p of paths) {
    assert.ok(title(p).length >= 30 && title(p).length <= 65, `${title(p).length}: ${title(p)}`);
    assert.ok(meta(p, 'description').length >= 100 && meta(p, 'description').length <= 170, String(meta(p, 'description').length));
    for (const n of ['og:title', 'twitter:title']) assert.equal(meta(p, n), title(p));
    for (const n of ['og:description', 'twitter:description']) assert.equal(meta(p, n), meta(p, 'description'));
    assert.equal(page(p).match(/<link rel="canonical"/g).length, 1);
    assert.doesNotMatch(page(p), /<meta name="(?:robots|googlebot)"/, p);
  }
  assert.equal(new Set(paths.map(title)).size, paths.length);
  assert.equal(new Set(paths.map((p) => meta(p, 'description'))).size, paths.length);
});

test('each page has one h1, and no heading level is skipped', () => {
  for (const p of Object.keys(PAGES)) {
    const levels = [...page(p).matchAll(/<h([1-6])[ >]/g)].map((m) => Number(m[1]));
    assert.equal(levels[0], 1, p);
    assert.equal(levels.filter((l) => l === 1).length, 1, p);
    levels.forEach((l, i) => assert.ok(!i || l <= levels[i - 1] + 1, `${p}: h${levels[i - 1]} then h${l}`));
  }
});

test('the structured data is one linked graph that says what the pages say', () => {
  const seen = new Map();
  for (const p of Object.keys(PAGES)) {
    const nodes = graph(p);
    const ids = nodes.map((n) => n['@id']);
    assert.equal(new Set(ids).size, ids.length, p);
    /* a page is read on its own: what it points to by id alone stands on that same page */
    for (const x of deep(nodes)) if (x && typeof x === 'object' && Object.keys(x).length === 1 && x['@id']) assert.ok(ids.includes(x['@id']), `${p}: nothing has the id ${x['@id']}`);
    for (const n of nodes) {
      assert.ok(n['@type'] && n['@id'].startsWith(HOME + '/'), JSON.stringify(n).slice(0, 80));
      /* one thing, one description: a node that stands on both pages is the same on both */
      if (seen.has(n['@id'])) assert.deepEqual(n, seen.get(n['@id']));
      seen.set(n['@id'], n);
    }
    const own = nodes.find((n) => n['@id'] === `${HOME + p}#webpage`);
    assert.deepEqual([own.url, own.name, own.description], [HOME + p, title(p), meta(p, 'description')]);
    assert.equal(own.isPartOf['@id'], HOME + '/#website');
    assert.equal((own.mainEntity ?? own.about)['@id'], HOME + '/#app');
  }
  for (const x of [...seen.values()].flatMap(deep)) {
    /* no made-up praise, and nothing that goes stale by itself */
    if (x && typeof x === 'object') for (const k of ['aggregateRating', 'review', 'softwareVersion', 'interactionStatistic']) assert.ok(!(k in x), k);
  }
  /* every address in it is there. An @id is a name, not an address */
  for (const n of [...seen.values()].flatMap(deep)) {
    if (n && typeof n === 'object') for (const [k, v] of Object.entries(n)) if (k !== '@id' && typeof v === 'string' && v.startsWith(HOME)) assert.ok(lives(v), `${k}: ${v}`);
  }
  const crumbs = seen.get(HOME + '/features/#breadcrumb').itemListElement;
  assert.deepEqual(crumbs.map((c) => [c.position, c.item]), [[1, HOME + '/'], [2, HOME + '/features/']]);
});

test('both pages name Nova as the publisher, with its logo and its GitHub page', () => {
  for (const p of Object.keys(PAGES)) {
    const nodes = graph(p), org = nodes.find((n) => n['@type'] === 'Organization');
    assert.deepEqual([org['@id'], org.name, org.url], [HOME + '/#organization', 'Nova', HOME + '/']);
    assert.ok(page('/').includes(`href="${org.sameAs}"`), org.sameAs);
    /* a search engine wants a logo of 112 pixels or more on each side */
    const png = readFileSync(join(SITE, new URL(org.logo).pathname));
    assert.ok(png.readUInt32BE(16) >= 112 && png.readUInt32BE(16) === png.readUInt32BE(20), org.logo);
    for (const type of ['WebSite', 'SoftwareApplication']) assert.equal(nodes.find((n) => n['@type'] === type).publisher['@id'], org['@id'], `${p}: ${type}`);
  }
});

test('the questions in the structured data are those on the page, word for word', () => {
  const faq = page('/').split('id="faq"')[1].split('</section>')[0];
  /* a link that stands after the last sentence is a way to go on, not part of the answer */
  const shown = [...faq.matchAll(/<summary>([^<]+)<\/summary><p>([^]*?)<\/p>/g)].map(([, q, a]) => [q, esc(a.replace(/(?<=[.!?]) <a [^>]*>[^<]*<\/a>$/, '').replace(/<[^>]+>/g, ''))]);
  const node = graph('/').find((n) => n['@type'] === 'FAQPage');
  assert.deepEqual([node['@id'], node.isPartOf['@id']], [HOME + '/#faq', HOME + '/#webpage']);
  assert.deepEqual(node.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown);
  for (const q of node.mainEntity) assert.deepEqual([q['@type'], q.acceptedAnswer['@type']], ['Question', 'Answer']);
  assert.ok(!graph('/features/').some((n) => n['@type'] === 'FAQPage'));
});

test('the app and the film in the structured data are those on the page', () => {
  const nodes = graph('/'), app = nodes.find((n) => n['@type'] === 'SoftwareApplication'), film = nodes.find((n) => n['@type'] === 'VideoObject');
  assert.deepEqual([app.offers.price, app.isAccessibleForFree], [0, true]);
  for (const u of [app.downloadUrl, app.license, app.releaseNotes, app.sameAs]) assert.ok(page('/').includes(`href="${u}"`), u);
  assert.match(words('/'), /Nova is free/);
  assert.ok(page('/').includes(`<source src="${new URL(film.contentUrl).pathname}"`));
  assert.ok(film.description.startsWith(page('/').match(/<video[^>]* aria-label="([^"]+)"/)[1]));
  assert.match(film.uploadDate, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/);
  /* the length is read from the film itself: its mvhd box has the time scale and the duration */
  const mp4 = readFileSync(join(SITE, new URL(film.contentUrl).pathname)), at = mp4.indexOf('mvhd') + 4;
  assert.ok(at > 4 && mp4[at] === 0, 'no mvhd box of version 0');
  const s = Math.round(mp4.readUInt32BE(at + 16) / mp4.readUInt32BE(at + 12)), [, m, sec] = film.duration.match(/^PT(?:(\d+)M)?(?:(\d+)S)?$/);
  assert.equal(Number(m ?? 0) * 60 + Number(sec ?? 0), s);
});

test('the main questions have their answer in the page itself, without scripts', () => {
  const faq = page('/').split('id="faq"')[1].split('</section>')[0];
  const items = [...faq.matchAll(/<details[^>]*><summary>([^<]+)<\/summary><p>([^]*?)<\/p><\/details>/g)].map((m) => [m[1], esc(m[2].replace(/<[^>]+>/g, ''))]);
  assert.equal(items.length, faq.match(/<details/g).length);
  for (const [q, a] of items) assert.ok(q.endsWith('?') && a.length > 60, q);
  const answer = (q) => items.find((i) => i[0] === q)?.[1] ?? assert.fail('no answer to: ' + q);
  assert.match(answer('What is Nova?'), /free.*Windows.*Claude Code, Codex and OpenCode/);
  assert.match(answer('What does it cost?'), /free.*account/);
  assert.match(answer('Does it run on macOS or Linux?'), /^No\b.*Windows/);
  assert.match(answer('What leaves my PC?'), /Google.*GitHub/);
  assert.match(answer('Is it signed?'), /^No\b/);
});

/** The text of markup, and of Markdown, with each block (a heading, a list item, a cell, a paragraph) on a line of its own. */
const blocks = (html) => esc(html.replace(/<script[^]*?<\/script>/g, '').replace(/\s+/g, ' ').replace(/<\/?(?:p|li|ol|ul|h[1-6]|div|section|summary|details|dt|dd|dl|td|th|tr|table|figcaption|figure|br|main|header|footer|nav)\b[^>]*>/g, '\n').replace(/<[^>]+>/g, ''));
const mdBlocks = (md) => md.replaceAll('\r', '').replace(/^[ \t]*(?:#+|[-*+>]|\d+\.)[ \t]+/gm, '').replace(/ *\| */g, '\n').replace(/[*`]/g, '');
/** The sentences that say that everybody needs an account. One that says for which agent or service is fine. */
const forAll = (text) => text.split(/\n+|(?<=[.!?:])\s+/).map((s) => s.trim()).filter((s) =>
  /^(?:You (?:also |will |always )*need|Every(?:one|body) needs|Nova (?:itself )?(?:needs|requires))\b(?! no\b).*\baccount\b/i.test(s) && !/^[^,]*\b(?:to use|for) (?:Claude|Codex|OpenCode|Nova AI)/i.test(s) && !/\baccount (?:with|at|for) (?:Anthropic|OpenAI|Google|Claude|Codex)/i.test(s)
  || /\ban account is (?:required|needed)\b/i.test(s));

test('the check for a general need of an account knows the wrong sentences from the right ones', () => {
  for (const s of ['You also need an account for at least one agent.', 'You need Windows 10 or 11 and one coding agent with an account: Claude Code, Codex or OpenCode.', 'Everyone needs an account.', 'An account is required.', 'Nova needs an account.']) assert.equal(forAll(s).length, 1, s);
  for (const s of ['Nova needs no account.', 'Nova itself needs no account: with every agent off, it is a terminal.', 'To use Codex, you need an account with OpenAI.', 'You need an account with OpenAI to use Codex.', 'Claude Code and Codex need a sign-in with your own account.']) assert.deepEqual(forAll(s), [], s);
  /* also as the first words of an answer, a list item, a heading's text or a table cell */
  for (const s of ['<summary>What does it cost?</summary><p>You need an account for one agent.</p>', '<li>Install Nova</li><li><b>You need</b> an account.</li>', '<dt>Start</dt><dd>Everyone needs an account</dd>']) assert.equal(forAll(blocks(s)).length, 1, s);
  for (const s of ['### Install\n\nYou also need an account.', 'Steps\n- You need an account', '1. **You need** an account', '| Start | You need an account |']) assert.equal(forAll(mdBlocks(s)).length, 1, s);
});

test('no place says that Nova itself needs an account, and each says what an agent needs', () => {
  /* the first setup says it too: "None is fine too: Nova is then a terminal." */
  assert.ok(readFileSync(join(ROOT, 'page/script/597-first-run-setup-round-88-a.js'), 'utf8').includes('None is fine too: Nova is then a terminal.'), 'the first setup changed: is Nova still usable without an agent?');
  const md = (f) => mdBlocks(readFileSync(join(ROOT, f), 'utf8')), body = (p) => blocks(page(p).split('<body')[1]);
  const start = blocks(page('/features/').match(/id="start">([^]*?)<\/section>/)[1]);
  assert.deepEqual(forAll(body('/features/')), [], 'the guide says that everybody needs an account');
  for (const [where, text] of [['the homepage', body('/')], ['the first steps of the guide', start], ['README.md', md('README.md')], ['llms.txt', md('site/llms.txt')]]) {
    assert.match(text, /Nova (?:itself )?needs no account|Nova itself needs none/, where);
    assert.match(text, /sign(?:-| )in[^.]*own account/i, where);
    assert.match(text, /OpenCode[^.]*provider/, where);
    assert.deepEqual(forAll(text), [], `${where} says that everybody needs an account. Nova itself needs none: say which agent needs it`);
  }
});

test('the map and robots.txt fit the pages, and the demo is kept out only by its own noindex', () => {
  const locs = [...readFileSync(join(SITE, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, Object.keys(PAGES).map((p) => HOME + p));
  const robots = readFileSync(join(SITE, 'robots.txt'), 'utf8');
  assert.ok(robots.includes(`Sitemap: ${HOME}/sitemap.xml`));
  /* a page that robots.txt blocks is never read, so its noindex would not count */
  assert.doesNotMatch(robots, /^Disallow:[ \t]*\S/mi);
});

test('llms.txt links to places that exist and names the same basics as the pages', () => {
  const text = readFileSync(join(SITE, 'llms.txt'), 'utf8').replaceAll('\r', '');
  assert.match(text, /^# Nova\n\n> Nova is a free, open source/);
  const links = [...text.matchAll(/\]\((https:[^)]+)\)/g)].map((m) => m[1]);
  for (const u of links.filter((u) => u.startsWith(HOME))) assert.ok(lives(u), u);
  for (const p of Object.keys(PAGES)) assert.ok(links.includes(HOME + p), p);
  for (const t of [text, words('/'), words('/features/')]) for (const w of [/Windows 10/, /not (?:on )?macOS or Linux|macOS or Linux\? ?No\b/i, /not signed|signed\? ?No\b/, /\bfree\b/, /Claude Code, Codex and OpenCode/]) assert.match(t, w);
});

test('links to files and places in the repo are right', () => {
  const REPO = 'https://github.com/blakazulu/nova';
  const slug = (h) => h.trim().toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-');
  const heads = (file) => [...readFileSync(join(ROOT, file), 'utf8').matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1]));
  const text = [...Object.keys(PAGES).map(page), readFileSync(join(SITE, 'llms.txt'), 'utf8')].join('\n');
  const links = new Set([...text.matchAll(/https:\/\/github\.com\/blakazulu\/nova[^"\s)]*/g)].map((m) => m[0]));
  for (const u of links) {
    const [path, hash] = u.slice(REPO.length).split('#'), file = path.match(/^\/blob\/master\/(.+)$/)?.[1];
    if (file) assert.ok(existsSync(join(ROOT, file)), u);
    else assert.ok(['', '/issues', '/releases', '/releases/latest', '/releases/latest/download/Nova-setup.exe', '/security/advisories/new'].includes(path), u);
    if (hash && hash !== 'readme' && (!path || file?.endsWith('.md'))) assert.ok(heads(file ?? 'README.md').includes(hash), u);
  }
});

/* Words of what no published release has yet (a version in CHANGELOG.md can be ahead of the releases), so not on the site. Keep the list with each release: it knows only these */
const UNRELEASED = [];
test('each big download button gives the installer itself, not a page to look for it', () => {
  for (const p of Object.keys(PAGES)) assert.deepEqual([...page(p).matchAll(/<a class="btn" href="(https:[^"]+)">Download/g)].map((m) => m[1]), ['https://github.com/blakazulu/nova/releases/latest/download/Nova-setup.exe'], p);
});

test('the pages do not use the listed words of what is not released yet', () => {
  for (const name of [...Object.values(PAGES), 'llms.txt']) for (const w of UNRELEASED) assert.doesNotMatch(readFileSync(join(SITE, name), 'utf8'), w, name);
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
  /* in both cards and in the structured data of each page */
  const each = Object.keys(PAGES).map((p) => page(p).match(/share\.png[^"]*/g)), all = each.flat();
  assert.equal(new Set(all).size, 1, String(all));
  assert.match(all[0], /^share\.png\?v=\d+$/);
  for (const l of each) assert.equal(l.length, 3);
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
  for (const c of ['hero', 'txt', 'bd', 'screen', 'ctl', 'lost', 'con', 'cs', 'deck', 'rail', 'demo', 'slow', 'nav']) assert.match(page('/'), new RegExp(`class="${c}[" ]`), c);
  /* and the data-* marks of the film's buttons, as its selectors write them */
  const marks = new Set([...init.matchAll(/\[(data-[\w-]+)\]/g)].map((m) => m[1]).filter((m) => m !== 'data-t'));
  for (const m of ['data-play', 'data-sound', 'data-captions', 'data-full', 'data-at', 'data-motion']) assert.ok(marks.has(m), 'nova.js no longer asks for ' + m);
  for (const m of marks) assert.match(page('/'), new RegExp(`<button[^>]* ${m}[ =>]`), m);
});

/* the user, 2026-12-29 (round 110 C): one lamp in one color. A copy of the film there let all of its colors onto the page */
test('behind the film is one still lamp, and nothing follows the mouse', () => {
  assert.match(page('/'), /<div class="screen"><div class="lamp" aria-hidden="true"><\/div>/);
  const js = readFileSync(join(SITE, 'nova.js'), 'utf8');
  assert.doesNotMatch(js, /drawImage\(v\b|pointermove|mousemove/);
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
