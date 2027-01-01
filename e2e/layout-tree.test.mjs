// A layout's tree (page/script/321-layout-tree.js), run without a page: node --test e2e/layout-tree.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const src = fs.readFileSync(new URL('../page/script/321-layout-tree.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('/* @layt-start */'), src.indexOf('/* @layt-end */'));
const LT = new Function(`${body}; return LT;`)();

const AREA = { x: 12, y: 12, w: 1200, h: 800 };
const G = 10;
const all = () => true;
const place = (t, present = all, area = AREA) => LT.rects(t, area, present, G);
const size = (slots) => Object.fromEntries(Object.entries(slots).map(([k, r]) => [k, [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)]]));
/** Claude dragged wide: it and Log on the left, Shell over Server on the right. */
function wide() {
  const t = LT.build('grid', ['claude', 'shell', 'log', 'server'], AREA, G);
  t.s = [0.7, 0.3];
  return t;
}

test('a grid of four is two columns of two, filled row by row', () => {
  const s = size(place(LT.build('grid', ['a', 'b', 'c', 'd'], AREA, G)).slots);
  assert.deepEqual(s, { a: [12, 12, 595, 395], b: [617, 12, 595, 395], c: [12, 417, 595, 395], d: [617, 417, 595, 395] });
});

test('side by side, stacked and focus keep their even places', () => {
  assert.deepEqual(size(place(LT.build('cols', ['a', 'b'], AREA, G)).slots), { a: [12, 12, 595, 800], b: [617, 12, 595, 800] });
  assert.deepEqual(size(place(LT.build('rows', ['a', 'b'], AREA, G)).slots), { a: [12, 12, 1200, 395], b: [12, 417, 1200, 395] });
  const f = size(place(LT.build('focus', ['a', 'b', 'c'], AREA, G)).slots);
  assert.deepEqual(f.a, [12, 12, 744, 800]);
  assert.deepEqual(f.c, [766, 417, 446, 395]);
});

test('an odd grid keeps its empty place, and the next window takes it', () => {
  const t = LT.build('grid', ['a', 'b', 'c'], AREA, G);
  assert.deepEqual(size(place(t).slots).c, [12, 417, 595, 395]);
  const after = LT.add(t, 'd', place(t).slots, G);
  assert.deepEqual(size(place(after).slots).d, [617, 417, 595, 395]);
});

test('too many to fit overlap evenly inside the area, with no lines to drag', () => {
  const r = place(LT.build('cols', ['a', 'b', 'c', 'd', 'e', 'f'], AREA, G));
  assert.equal(r.slots.f.x + r.slots.f.w, AREA.x + AREA.w);
  assert.equal(r.slots.a.w, LT.MINW);
  assert.equal(r.lines.length, 0);
});

test('a line stops where a window would get too small', () => {
  const { lines } = place(LT.build('cols', ['a', 'b'], AREA, G));
  assert.equal(lines.length, 1);
  assert.equal(Math.round(lines[0].lenA + lines[0].lo), LT.MINW);
  assert.equal(Math.round(lines[0].lenB - lines[0].hi), LT.MINW);
  assert.deepEqual([lines[0].before, lines[0].after], [['a'], ['b']]);
});

test('a moved line trades room between its two sides only', () => {
  const t = LT.build('cols', ['a', 'b', 'c'], AREA, G);
  const before = place(t).slots;
  LT.move(place(t).lines[0], 60);
  const after = place(t).slots;
  assert.ok(Math.abs(after.a.w - before.a.w - 60) < 0.01);
  assert.ok(Math.abs(after.b.w - before.b.w + 60) < 0.01);
  assert.ok(Math.abs(after.c.w - before.c.w) < 0.01);
  LT.move(place(t).lines[0], 5000);
  assert.ok(Math.abs(place(t).slots.b.w - LT.MINW) < 0.01);
});

test('a line moved beside a minimized window keeps what was dragged', () => {
  const t = LT.build('cols', ['a', 'b', 'c'], AREA, G);
  const here = (id) => id !== 'b';
  LT.move(place(t, here).lines[0], 50);
  const after = place(t, here).slots;
  assert.ok(Math.abs(after.a.w + after.c.w + G - AREA.w) < 0.01);
  assert.ok(after.a.w > after.c.w);
});

test('a window the stored layout knows nothing of is left out', () => {
  const stored = LT.map(wide(), (id) => (id === 'log' ? undefined : id));
  assert.deepEqual(LT.ids(stored), ['claude', 'shell', 'server']);
});

test('a new window shares the narrow side, and the wide one keeps its size', () => {
  const t = wide();
  const before = size(place(t).slots);
  const after = size(place(LT.add(t, 'new', place(t).slots, G)).slots);
  assert.deepEqual(after.claude, before.claude);
  assert.deepEqual(after.log, before.log);
  assert.equal(after.new[2], before.server[2]);
  assert.equal(after.shell[3], after.new[3]);
});

test('side by side: the large window keeps its width, the small ones make room', () => {
  const t = LT.build('cols', ['a', 'b', 'c'], AREA, G);
  t.s = [0.5, 0.25, 0.25];
  const s = place(t).slots;
  const after = place(LT.add(t, 'd', s, G)).slots;
  assert.ok(Math.abs(after.a.w - s.a.w) < 5);
  assert.ok(Math.abs(after.b.w - after.d.w) < 1);
});

test('where the narrow side is full, the smallest window is halved', () => {
  const t = LT.build('rows', ['a', 'b', 'c', 'd'], AREA, G);
  const after = place(LT.add(t, 'e', place(t).slots, G)).slots;
  assert.equal(Math.round(after.d.h), Math.round(after.e.h));
  assert.ok(after.d.w < 700 && after.e.x > after.d.x);
});

test('a closed window gives its room to its neighbour; the rest stay', () => {
  const t = wide();
  const before = size(place(t).slots);
  const after = size(place(LT.prune(t, (id) => id !== 'server')).slots);
  assert.deepEqual(after.claude, before.claude);
  assert.deepEqual(after.shell, [before.shell[0], 12, before.shell[2], 800]);
});

test('a minimized window lends its room and has it back', () => {
  const t = wide();
  const before = size(place(t).slots);
  const hidden = size(place(t, (id) => id !== 'shell').slots);
  assert.equal(hidden.server[3], 800);
  assert.deepEqual(size(place(t).slots), before);
});

test('swap, storing and reading back', () => {
  const t = wide();
  const s = size(place(t).slots);
  const after = size(place(LT.swap(LT.copy(t), 'claude', 'server')).slots);
  assert.deepEqual([after.server, after.claude], [s.claude, s.server]);
  const order = ['claude', 'shell', 'log', 'server'];
  const stored = JSON.parse(JSON.stringify(LT.map(t, (id) => order.indexOf(id))));
  assert.ok(LT.ok(stored));
  assert.deepEqual(size(place(LT.map(stored, (i) => order[i])).slots), s);
  assert.equal(LT.ok({ d: 'h', k: [{ id: 1 }], s: [1] }), false);
});

test('a team is never narrower than 640 px or lower than 320', () => {
  const s = size(place(LT.build('cols', ['a', 'team'], AREA, G)).slots);
  assert.deepEqual([s.a[2], s.team[2]], [550, 640]);
  const r = size(place(LT.build('rows', ['a', 'b', 'team'], AREA, G)).slots);
  assert.equal(r.team[3], 320);
  const { lines } = place(LT.build('cols', ['team', 'a'], AREA, G));
  LT.move(lines[0], -2000);
  assert.equal(Math.round(place(LT.copy({ ...lines[0].node })).slots.team.w), 640);
});

test('a team that trades places with a window of its row takes its size along; across rows only the places change', () => {
  const t = LT.build('cols', ['team', 'a', 'b'], AREA, G);
  t.s = [0.58, 0.21, 0.21];
  const wide = { ...AREA, w: 1600 };
  const w = place(t, all, wide).slots.team.w, after = place(LT.trade(t, 'team', 'b'), all, wide).slots;
  assert.equal(Math.round(after.team.w), Math.round(w));
  assert.equal(Math.round(after.team.x + after.team.w), wide.x + wide.w);
  const u = { d: 'h', k: [{ id: 'team' }, LT.build('rows', ['a', 'b'], AREA, G)], s: [0.6, 0.4] };
  LT.trade(u, 'team', 'a');
  assert.deepEqual([LT.ids(u), u.s], [['a', 'team', 'b'], [0.6, 0.4]]);
});
