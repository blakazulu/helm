// Run from the repo root: node --test drift/draw.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawRun, GUARD, PERIL, SILLY, TWIST, WILD, isWild } from './src/runs.js';

const N = 3000, TOYS = ['cheese', 'ball', 'duck'];

/** The same numbers in 0..1 for the same seed (mulberry32), so a failure can be repeated. */
function seeded(a) {
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function draws(seed, mem = {}) {
  const rnd = seeded(seed);
  return Array.from({ length: N }, (_, i) => drawRun('any', TOYS[i % 3], mem, rnd));
}
const runs = draws(119), of = (kind) => runs.filter((r) => r.kind === kind);

/** One whole race, whatever the draw remembered before it. */
function whole(r) {
  assert.ok(['silly', 'wild', 'both'].includes(r.kind), r.kind);
  assert.equal(new Set(r.arms).size, 6);
  assert.ok(r.arms.every((k) => SILLY.includes(k) || WILD.includes(k)), r.arms.join());
  assert.match(r.title, /^\S.* and \S.*$/);
  assert.doesNotMatch(r.title, /undefined/);
}

test('six different weapons, one of them a guard item', () => {
  const has = (r, kind) => r.arms.some((k) => GUARD[kind].includes(k));
  for (const r of runs) {
    whole(r);
    const wild = r.arms.filter(isWild).length;
    assert.equal(wild, { silly: 0, wild: 6, both: 3 }[r.kind]);
    if (r.kind !== 'wild') assert.ok(has(r, 'silly'), `${r.kind}: ${r.arms}`);
    if (r.kind !== 'silly') assert.ok(has(r, 'wild'), `${r.kind}: ${r.arms}`);
  }
});

test('silly, awesome and mixed races come 2 : 2 : 1', () => {
  for (const [kind, want] of [['silly', 1200], ['wild', 1200], ['both', 600]]) {
    const n = of(kind).length;
    assert.ok(Math.abs(n - want) <= want * .05, `${kind}: ${n}, not about ${want}`);
  }
});

test('a kind that was asked for is the kind that comes', () => {
  const mem = {}, rnd = seeded(7);
  for (const want of ['silly', 'silly', 'wild', 'wild', 'wild', 'silly']) assert.equal(drawRun(want, 'duck', mem, rnd).kind, want);
});

test('a hazard in every awesome and mixed race, none in a silly one', () => {
  for (const r of runs) {
    if (r.kind === 'silly') assert.equal(r.peril, null);
    else assert.ok(Object.hasOwn(PERIL, r.peril), `${r.kind}: ${r.peril}`);
  }
  assert.equal(new Set(runs.map((r) => r.peril)).size, Object.keys(PERIL).length + 1);
});

test('never moon gravity with meteors', () => {
  assert.ok(runs.some((r) => r.twist === 'moon') && runs.some((r) => r.peril === 'meteor'));
  assert.ok(!runs.some((r) => r.twist === 'moon' && r.peril === 'meteor'));
});

test('weapons of the last race come back less often than the others', () => {
  for (const [kind, pool] of [['silly', SILLY], ['wild', WILD]]) {
    const n = { last: 0, other: 0 }, came = { last: 0, other: 0 };
    runs.forEach((r, i) => {
      if (!i || r.kind !== kind) return;
      for (const k of pool) {
        const w = runs[i - 1].arms.includes(k) ? 'last' : 'other';
        n[w]++;
        if (r.arms.includes(k)) came[w]++;
      }
    });
    const last = came.last / n.last, other = came.other / n.other;
    assert.ok(n.last > 500 && last < other * .8, `${kind}: ${last.toFixed(2)} of the last ones came back, ${other.toFixed(2)} of the others`);
  }
});

test('the same kind of hazard or rule never twice in a row', () => {
  for (const what of ['peril', 'twist']) {
    const seen = runs.map((r) => r[what]).filter(Boolean);
    assert.ok(seen.length > 1000);
    seen.forEach((k, i) => assert.notEqual(k, seen[i - 1], `${what} ${k} at ${i}`));
  }
  assert.equal(new Set(runs.map((r) => r.twist)).size, Object.keys(TWIST).length + 1);
});

test('an empty, a broken and an old memory all work', () => {
  for (const mem of [{}, { bag: 5, last: 'x' }, { bag: 'ab', last: 7 }, { best: 12 }]) {
    const was = JSON.stringify(mem), rnd = seeded(3);
    for (let i = 0; i < 20; i++) whole(drawRun('any', 'ball', mem, rnd));
    assert.ok(Array.isArray(mem.bag) && mem.last.length === 6, was);
  }
  const old = { best: 12 };
  drawRun('any', 'ball', old, seeded(3));
  assert.equal(old.best, 12);
});

test('a kind that does not exist is dropped from the bag, and the others in it still come', () => {
  const kinds = (bag) => {
    const mem = { bag }, rnd = seeded(9);
    return Array.from({ length: 2 }, () => {
      const r = drawRun('any', 'duck', mem, rnd);
      whole(r);
      return r.kind;
    });
  };
  assert.deepEqual(kinds(['zzz', 'both', null, 7, 'toString', ['silly'], {}, 'wild']), ['both', 'wild']);
  for (const bag of [['zzz'], [['wild']], ['__proto__', 'constructor'], [null, 0]]) kinds(bag);
});

test('the memory is only what the caller gave, and it survives being saved as text', () => {
  const a = {}, b = {}, ra = seeded(5), rb = seeded(5);
  drawRun('any', 'duck', a, ra);
  drawRun('any', 'duck', b, rb);
  assert.deepEqual(a, b);
  const saved = JSON.parse(JSON.stringify(a));
  assert.deepEqual(drawRun('any', 'duck', a, ra), drawRun('any', 'duck', saved, rb));
});

test('the same random numbers give the same races: nothing else is drawn from', () => {
  assert.deepEqual(draws(119), runs);
});
