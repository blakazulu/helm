// Run from the repo root: node --test e2e/terminal-lines.test.mjs
// The logical lines that links in a terminal are read from (page/script/360, softLine and joinedLine), on Nova's own xterm.
// xterm keeps its rows in a ring: past the last one getLine gives the first one again, so a reader that waits for "no row"
// never ends when every row continues the one above it. That took all memory of the page (2026-12-28).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
/* xterm without a page: it is never opened, only written to */
const box = { exports: {}, module: { exports: {} }, navigator: { userAgent: 'node', platform: 'Win32', language: 'en' }, setTimeout, clearTimeout, queueMicrotask, console, performance,
  /* asked at load and for no more than that */
  document: new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : box.document), apply: () => box.document, set: () => true }) };
box.window = box.self = box.globalThis = box;
vm.runInNewContext(read('lib/xterm/xterm.js'), box);
const Terminal = box.Terminal ?? box.module.exports.Terminal ?? box.exports.Terminal;

const src = read('page/script/360-sidebar.js'), from = src.indexOf('const TL_EDGE='), to = src.indexOf('/* web addresses printed as plain text');
assert.ok(from > 0 && to > from);
const { softLine, joinedLine } = new Function(src.slice(from, to) + ';return{softLine,joinedLine};')();

/* the buffer, which gives up once a reader asks for far more rows than there are: a failed test, not a full memory */
const watched = (b) => { let n = 0; return { get length() { return b.length; }, getLine: (y) => { if (++n > 50 * b.length + 1000) throw new Error('it never ends'); return b.getLine(y); } }; };
const term = async (text, o = {}) => {
  const t = new Terminal({ cols: 20, rows: 6, scrollback: 10, allowProposedApi: true, ...o });
  await new Promise((r) => t.write(text, r)); return watched(t.buffer.active);
};

test('a line that is longer than the whole buffer ends at its last row', async () => {
  for (const [name, text] of [['the scrollback is full', 'x'.repeat(20 * 60)], ['a full-screen program', '\x1b[?1049h' + 'x'.repeat(20 * 30)]]) {
    const b = await term(text); assert.equal(b.getLine(0).isWrapped, true, name); assert.ok(b.getLine(b.length), name + ': xterm goes round');
    for (const y of [0, 3, b.length - 1]) { const l = softLine(b, y); assert.deepEqual([l.s, l.e, l.text.length], [0, b.length - 1, 20 * b.length], name); assert.equal(joinedLine(b, l, 20), null, name); }
  }
});

test('the last row is not joined with the first one', async () => {
  const b = await term('\x1b[?1049h' + 'first\r\n\r\n\r\n\r\n\r\n' + 'C:/a/' + 'b'.repeat(14)); const l = softLine(b, b.length - 1);
  assert.equal(l.text, 'C:/a/' + 'b'.repeat(14)); assert.equal(joinedLine(b, l, 20), null);
});

test('a wrapped line and a joined one are read as before', async () => {
  const b = await term('one\r\n' + 'y'.repeat(45) + '\r\nend'); assert.deepEqual(softLine(b, 2), { s: 1, e: 3, text: 'y'.repeat(45) }); assert.deepEqual(softLine(b, 0), { s: 0, e: 0, text: 'one' });
  const c = await term('C:/a/' + 'b'.repeat(14) + '\r\n  cc.txt\r\n'); assert.equal(joinedLine(c, softLine(c, 0), 20).text, 'C:/a/' + 'b'.repeat(14) + 'cc.txt');
});

/* ---- the paths in a line (pathsIn), as the agents print them (2027-01-02) ---- */
const from2 = src.indexOf('const TL_EXEC='), to2 = src.indexOf('function pathKind('), from3 = src.indexOf('const TL_WORDS='), to3 = src.indexOf('/* The text around buffer row y');
assert.ok(from2 > 0 && to2 > from2 && from3 > to2 && to3 > from3);
const pathsIn = new Function('REAL', 'FS', src.slice(from2, to2) + ';' + src.slice(from3, to3) + ';return pathsIn;')(true, { sep: '\\', home: 'C:\\me' });
const P = 'C:\\w\\src\\a.ts';
/* the text a path is read from, and the path itself */
const read1 = (text) => pathsIn(text, 'C:\\w').map(([i, n, p]) => [text.substr(i, n), p]);

test('a path in brackets after its label, as Codex and OpenCode print a link', () => {
  for (const t of ['the entry (src/a.ts:12) is', '(src/a.ts)', 'see [src/a.ts].', '[the entry](src/a.ts:12)', '[x](src/a.ts)', 'Read(src/a.ts)']) assert.deepEqual(read1(t), [['src/a.ts', P]], t);
  assert.deepEqual(read1('at (C:/w/src/a.ts:3:4)'), [['C:/w/src/a.ts', P]]);
  /* brackets that are part of the name stay */
  assert.deepEqual(read1('(src/(shop)/a.ts)'), [['src/(shop)/a.ts', 'C:\\w\\src\\(shop)\\a.ts']]);
  assert.deepEqual(read1('src/[id]/a.ts'), [['src/[id]/a.ts', 'C:\\w\\src\\[id]\\a.ts']]);
  /* a name with a space: a longer form, without the bracket */
  assert.ok(pathsIn('open (src/My File.rs)', 'C:\\w')[0][3].some(([, p]) => p === 'C:\\w\\src\\My File.rs'));
});

test('a line, a column or a range after a path is not part of it', () => {
  for (const x of ['', ':12', ':12:3', ':12-20', ':12\u201320', ':12:3-14:9', '#L12', '#L12-L20', '#L12C3-L14C9', '(12,3)']) assert.deepEqual(read1('see src/a.ts' + x + ', ok'), [['src/a.ts', P]], x);
});

test('a wrapped path is joined when the program fills its rows with spaces', async () => {
  const b = await term('\x1b[?1049h' + ('see it src/in').padEnd(20) + '\r\n' + '  dex.ts'.padEnd(20), { cols: 20 });
  assert.equal(joinedLine(b, softLine(b, 1), 20).text, 'see it src/index.ts');
});
