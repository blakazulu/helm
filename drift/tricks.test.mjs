// Run from the repo root: node --test drift/tricks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Race } from './src/race.js';

const DT = 1 / 120, KEYS = { r: 1, p: 0 };
/** One jump: on(t) says what the keys do t seconds after take-off; deck: it starts on a stunt, else on a wave. */
function jump(seconds, deck, on, before = null) {
  const said = [], race = Object.assign(Object.create(Race.prototype), { auto: false, ev: (k) => said.push(k) });
  const b = { me: true, stun: 0, airT: 0, tr: 0, tp: 0, air: null, vx: 40, vz: 0, slam: 0, boost: 0, deck: deck ? {} : null, trick: before };
  race.twist(b, DT, true);
  b.deck = null;
  for (let t = 0; t < seconds; t += DT) { b.airT += DT; b.trick = on(t); race.twist(b, DT, false); }
  race.landed(b);
  return said;
}

test('a drift that goes on over a wave is no trick, and no belly flop', () => {
  assert.deepEqual(jump(0.3, false, () => KEYS, KEYS), []);
  assert.deepEqual(jump(1, false, () => KEYS, KEYS), []);
});
test('Space pressed in the air is a trick, also over a wave', () => {
  assert.deepEqual(jump(1.3, false, (t) => (t > 0.15 && t < 1.02 ? KEYS : null)), ['trick', 'clean']);
});
test('off a stunt Space may be down already', () => {
  assert.deepEqual(jump(1.2, true, (t) => (t < 0.95 ? KEYS : null), KEYS), ['trick', 'clean']);
  assert.ok(jump(0.5, true, () => KEYS, KEYS).includes('badland'));
});
