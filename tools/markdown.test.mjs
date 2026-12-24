// Run from the repo root: node --test tools/markdown.test.mjs
// The Markdown preview's renderer (page/script/032-markdown-preview.js) with the library Helm ships.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ctx = vm.createContext({});
vm.runInContext("const esc=s=>String(s).replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));", ctx);
for (const f of ['lib/markdown-it/markdown-it.umd.min.js', 'page/script/030-syntax-colors-markdown-diff.js', 'page/script/032-markdown-preview.js']) vm.runInContext(read(f), ctx, { filename: f });
const md = (src) => { ctx.src = src; return vm.runInContext('mdRender(src)', ctx); };
const target = (href, dir, root) => { ctx.a = [href, dir, root]; return JSON.parse(vm.runInContext('JSON.stringify(mdTarget(...a))', ctx)); };
const count = (html, re) => (html.match(re) || []).length;

test('a table, with its column alignment', () => {
  const h = md('| A | B |\n|---|:-:|\n| 1 | 2 |');
  assert.equal(count(h, /<table>/g), 1);
  assert.equal(count(h, /<th[ >]/g), 2);
  assert.match(h, /<td style="text-align:center">2<\/td>/);
});

test('numbered lists keep their numbers', () => {
  const h = md('1. one\n2. two');
  assert.match(h, /<ol>/);
  assert.equal(count(h, /<li>/g), 2);
  assert.match(md('3. x'), /<ol start="3">/);
});

test('nested lists stay nested', () => {
  assert.equal(count(md('- a\n  - b\n    - c'), /<ul>/g), 3);
});

test('task lists show boxes', () => {
  const h = md('- [ ] todo\n- [x] done\n- [ ] **bold**\n- [link](a.md)');
  assert.equal(count(h, /<input type="checkbox" disabled/g), 3);
  assert.equal(count(h, / checked/g), 1);
  assert.doesNotMatch(h, /\[[ x]\]/);
  assert.equal(count(h, /<li class="task">/g), 3);
});

test('a wrapped list item is one item, and wrapped lines are one paragraph', () => {
  const h = md('- first\n  goes on');
  assert.equal(count(h, /<li>/g), 1);
  assert.doesNotMatch(h, /<p>/);
  assert.equal(count(md('line one\nline two'), /<p>/g), 1);
});

test('quotes, rules, small headings, italics, strikethrough, underlined titles', () => {
  const h = md('> q\n\n---\n\n#### h\n\n*i* ~~s~~\n\nTitle\n===');
  for (const re of [/<blockquote>/, /<hr>/, /<h4 id="md-h">/, /<em>i<\/em>/, /<s>s<\/s>/, /<h1 id="md-title">/]) assert.match(h, re);
});

test('headings with the same name get their own ids', () => {
  const h = md('# A b!\n\n# A b!');
  assert.match(h, /id="md-a-b"/);
  assert.match(h, /id="md-a-b-1"/);
});

test('a code block is colored and escaped', () => {
  const h = md('```js\nconst a="<b>"\n```');
  assert.match(h, /<pre><code>.*<span class="t3">const<\/span>/);
  assert.doesNotMatch(h, /<b>/);
});

test('the settings block at the top of a file is a code block, not a title', () => {
  const h = md('---\nname: x\n---\n# T');
  assert.match(h, /<pre><code>.*name: x/);
  assert.doesNotMatch(h, /<hr>|<h2/);
  assert.match(h, /<h1/);
});

test('a rule at the top of a file is a rule, not settings', () => {
  const h = md('---\n\nSome *text*\n\n---\nmore');
  assert.doesNotMatch(h, /<pre>/);
  assert.match(h, /<em>text<\/em>/);
  assert.match(md('---\n# note\nname: x\n---\n'), /<pre>/);
});

test('HTML in the file stays text', () => {
  assert.doesNotMatch(md('<img src=x onerror=alert(1)>\n\n<script>1</script>'), /<img|<script/);
});

test('a script link is no link', () => {
  assert.doesNotMatch(md('[x](javascript:alert(1))'), /href/);
});

test('a picture on disk waits for its bytes, one on the web is a link with its text', () => {
  const h = md('![alt](pic.png)');
  assert.match(h, /<img[^>]*data-src="pic.png"[^>]*>/);
  assert.match(h, /alt="alt"/);
  assert.doesNotMatch(h, / src=/);
  const w = md('![alt](https://a.b/c.png)');
  assert.doesNotMatch(w, /<img/);
  assert.match(w, /<a href="https:\/\/a.b\/c.png"[^>]*>alt<\/a>/);
  // a badge: a web picture inside a link is that link's text
  assert.equal(count(md('[![alt](https://a.b/c.png)](https://a.b)'), /<a /g), 1);
});

test('where a link goes', () => {
  const at = (h) => target(h, 'C:\\p\\docs', 'C:\\p');
  assert.deepEqual(at('https://a.b'), { kind: 'web', to: 'https://a.b' });
  assert.deepEqual(at('#A%20b'), { kind: 'hash', to: 'A b' });
  assert.deepEqual(at('../a%20b.md#x'), { kind: 'file', to: 'C:\\p\\a b.md' });
  assert.deepEqual(at('sub/./x.md?raw=1'), { kind: 'file', to: 'C:\\p\\docs\\sub\\x.md' });
  assert.deepEqual(at('../../../../x.md'), { kind: 'file', to: 'C:\\x.md' });
  assert.deepEqual(at('/README.md'), { kind: 'file', to: 'C:\\p\\README.md' });
  assert.deepEqual(at('D:/n/x.md'), { kind: 'file', to: 'D:\\n\\x.md' });
  assert.deepEqual(target('../a.md', '~/Code/x/docs', '~/Code/x'), { kind: 'file', to: '~/Code/x/a.md' });
});

test('network shares and other addresses go nowhere', () => {
  for (const h of ['\\\\host\\x.png', '//host/x.png', '/\\host/x.png', '%5C%5Chost%5Cx.png', 'file://host/x', 'file:///C:/x', 'mailto:a@b.c', 'ftp://a', 'a.md:stream', 'bad%00.md', ''])
    assert.equal(target(h, 'C:\\p\\docs', 'C:\\p').kind, 'none', h);
});
