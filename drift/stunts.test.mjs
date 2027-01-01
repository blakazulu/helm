// Run from the repo root: node --test drift/stunts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOKS } from './src/looks.js';
import { makeCourse } from './src/course.js';
import { outline, wrap } from './src/stunts.js';

const STUNTS = {
  fjord: ['Tipping barge', 'Canyon wall', 'Dry dock', 'Gorge wall', 'Log flume', 'Pipeline', 'Hairpin wall', 'Boathouse roofs'],
  lagoon: ['Whale bounce', 'Stilt houses', 'Waterspout lift', 'Pipeline', 'Shipwreck wall', 'Lily pads', 'Tipping barge'],
  storm: ['Whale bounce', 'Car ferry', 'Anchor chain', 'Broken lighthouse', 'Tipping barge', 'Harbour wall', 'Fish sheds', 'Dry dock'],
};
for (const [id, names] of Object.entries(STUNTS)) {
  test(`${id}: every stunt, on the water of its course and clear of the others`, () => {
    const list = outline(id), C = makeCourse(LOOKS[id]);
    assert.deepEqual(list.map((s) => s.n).sort(), [...names].sort());
    for (const s of list) {
      assert.ok(s.i >= 0 && s.i < C.M, `${s.n}: ${s.i} of ${C.M}`);
      assert.ok(Math.abs(s.o) <= C.w[Math.floor(s.i)], `${s.n}: ${s.o} from the middle, ${C.w[Math.floor(s.i)]} wide`);
      for (const q of list) if (q !== s) assert.ok(Math.abs(wrap(s.i - q.i, C.M)) >= 6, `${s.n} and ${q.n}`);
    }
  });
}
