// Run from the repo root: node --test tools/sheets.test.mjs
// What the CSV and Excel previews read from a file (page/script/190-viewers.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../page/script/190-viewers.js', import.meta.url), 'utf8');
const part = src.slice(src.indexOf('/* CSV and TSV: quoted fields'), src.indexOf('const PAGE_ROWS='));
const ctx = vm.createContext({ performance, setTimeout, TextDecoder, clamp: (a, x, b) => Math.min(b, Math.max(a, x)), nf: String, log: { info() {} } });
vm.runInContext(part, ctx);
const csv = async (text, kind = 'csv') => {
  ctx.host = { text, kind, name: 'x', size: text.length, dead: () => false };
  const s = (await vm.runInContext('csvBook(host)', ctx)).sheets[0];
  return JSON.parse(JSON.stringify([s.cols.map((c) => c.n), ...s.rows.map((r) => [...r])]));
};
const dates = (...d) => { ctx.d = d; return JSON.parse(vm.runInContext("JSON.stringify(makeSheet('s',[['When'],...d.map(x=>[new Date(x)])]).rows.map(r=>r[0]))", ctx)); };

test('a file split by semicolons, with decimal commas', async () => {
  assert.deepEqual(await csv('Name;Amount\nA;1,5\nB;2,5\n'), [['Name', 'Amount'], ['A', '1,5'], ['B', '2,5']]);
});
test('tabs and pipes in a .csv file', async () => {
  assert.deepEqual(await csv('a\tb\n1\t2\n'), [['a', 'b'], [1, 2]]);
  assert.deepEqual(await csv('a|b\n1|2\n'), [['a', 'b'], [1, 2]]);
});
test("Excel's sep= line names the separator and is not a row", async () => {
  assert.deepEqual(await csv('\uFEFFsep=;\r\na;b\r\n1;2\r\n'), [['a', 'b'], [1, 2]]);
});
test('commas stay the separator', async () => {
  assert.deepEqual(await csv('a,b;c,d\n1,x;y;z,2\nshort\n'), [['a', 'b;c', 'd'], [1, 'x;y;z', 2], ['short', null, null]].map((r, i) => (i === 1 ? ['1', ...r.slice(1)] : r)));
  assert.deepEqual(await csv('"x;y;z",b\n"1;2",3\n'), [['x;y;z', 'b'], ['1;2', 3]]);
  assert.deepEqual(await csv('title\none; two\n'), [['title'], ['one; two']]);
  assert.deepEqual(await csv('a;b\tc\n1;2\t3\n', 'tsv'), [['a;b', 'c'], ['1;2', 3]]);
});
test('a line break inside quotes does not end the row it is counted in', async () => {
  assert.deepEqual(await csv('a;b\n"1\n,,2";3\n'), [['a', 'b'], ['1\n,,2', 3]]);
});
test('Excel times are not a minute early', () => {
  // Excel keeps a time as a fraction of a day, so it arrives a hair under
  assert.deepEqual(dates('2026-01-02T14:29:59.999Z', '2026-01-02T14:29:45.000Z', '2026-12-22T23:59:59.999Z'), ['2026-01-02 14:30', '2026-01-02 14:29', '2026-12-23']);
});
