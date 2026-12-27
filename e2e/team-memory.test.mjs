// Run from the repo root: node --test e2e/team-memory.test.mjs
// What an agent takes (page/script/3243-what-an-agent-takes.js) with stand-ins for the windows and for Rust.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const part = (f) => readFileSync(new URL('../page/script/' + f, import.meta.url), 'utf8');
const rules = part('323-team-rules.js');
const TMR = new Function(rules.slice(rules.indexOf('/* @tmr-start'), rules.indexOf('/* @tmr-end */')) + ';return TMR;')();
const GB = 2 ** 30;

function world() {
  const w = { t: 1_000_000, tiles: [], asked: [], used: {}, free: 21, kept: {}, logs: [] };
  const P = {
    TMR, tiles: w.tiles, IN_TAURI: true, REAL: true, ttFits: null, setInterval: () => 0, Date: { now: () => w.t },
    store: { get: (k) => w.kept[k] ?? null, set: (k, v) => { w.kept[k] = structuredClone(v); } }, log: { info: (...a) => w.logs.push(a), warn() {} },
    ttHeld: (a) => a.waits === 'place' || a.waits === 'memory', tmLive: (t) => t.state !== 'dead', tmAi: (t) => (t.kind === 'agent' ? 'claude' : t.ai),
    desktop: { nova: { teamMem: async (pids) => { w.asked.push(pids); if (w.broken) throw new Error('no'); return { free: w.free * GB, used: pids.map((p) => (w.used[p] ?? 0) * GB) }; } } },
  };
  const E = new Function(...Object.keys(P), part('3243-what-an-agent-takes.js') + ';return{memTick,memTakes,fits:ttFits};')(...Object.values(P));
  const win = (pid, ai) => { const t = { kind: ai === 'claude' ? 'agent' : 'term', ai: ai === 'claude' ? undefined : ai, sess: { pid } }; w.tiles.push(t); return t; };
  return Object.assign(w, { E, win, tick: async (s = 0) => { w.t += s * 1000; await E.memTick(); } });
}
const KEY = 'canvas-terminal-team-mem';

test('an agent is measured once, after a minute, with the highest of the last five kept', async () => {
  const w = world();
  w.win(1, 'claude'); w.win(2, 'codex'); w.win(3, undefined); // the last is a plain terminal
  w.used = { 1: 1.234, 2: 0.4, 3: 9 };
  await w.tick(); await w.tick(59);
  assert.deepEqual(w.asked, []);
  assert.deepEqual(w.E.memTakes(), { claude: 0.9, codex: 0.35, open: 1 });
  await w.tick(1);
  assert.deepEqual(w.asked, [[1, 2]]);
  assert.deepEqual(w.kept[KEY], { claude: 1.23, codex: 0.4 });
  assert.deepEqual(w.E.memTakes(), { claude: 1.23, codex: 0.4, open: 1 });
  await w.tick(600);
  assert.equal(w.asked.length, 1);
  for (let i = 0; i < 5; i++) { w.win(10 + i, 'claude'); w.used[10 + i] = 1; await w.tick(); await w.tick(60); }
  assert.equal(w.kept[KEY].claude, 1);
  assert.equal(w.kept[KEY].codex, 0.4);
});
test('a window whose program is gone or not there yet gives no number', async () => {
  const w = world();
  const dead = w.win(1, 'claude'), over = w.win(2, 'claude'), none = w.win(null, 'codex');
  w.win(3, 'codex'); // only its shell so far
  dead.state = 'dead'; over.ag = { st: 'ended' }; w.used = { 1: 1, 2: 1, 3: 0.03 };
  await w.tick(); await w.tick(60);
  assert.deepEqual(w.asked, [[3]]);
  assert.equal(w.kept[KEY], undefined);
  w.used[3] = 0.5; await w.tick(20);
  assert.deepEqual(w.kept[KEY], { codex: 0.5 });
  // one that never has a program is not asked about for ever
  none.sess.pid = 4; for (let i = 0; i < 30; i++) await w.tick(20);
  assert.ok(w.asked.length < 10, String(w.asked.length));
});
test('nothing of a window is logged but its program and a size', async () => {
  const w = world(); const t = w.win(1, 'claude'); t.cwd = 'C:/secret'; w.used = { 1: 1 };
  await w.tick(); await w.tick(60);
  assert.deepEqual(w.logs, [['agents', 'agent memory measured', { agent: 'claude', mb: 1024 }]]);
});
test('whether one more agent of a team fits', async () => {
  const w = world(), o = w.win(1, 'claude'), b = w.win(2, 'claude');
  const T = { who: { orchestrator: 'claude', builder: 'claude', reviewer: 'codex' }, agents: [{ role: 'orchestrator', t: o, step: 'watching' }, { role: 'builder', t: b, step: 'building' }, { role: 'reviewer', t: null, step: 'reading', waits: 'place' }] };
  const fits = (free, role = 'builder') => { w.free = free; return w.E.fits(T, { role }); };
  w.used = { 1: 0.9, 2: 0.1 };
  // 0.8 GB more for the builder that opened just now
  assert.deepEqual([await fits(3.7), await fits(3.6), await fits(3.2, 'reviewer')], [true, false, true]);
  w.t += 60_000; // by now it takes what it takes
  assert.deepEqual([await fits(2.9), await fits(2.8)], [true, false]);
  // not known: never a block
  w.broken = true; assert.equal(await fits(0.1), true);
});
test('what was let through but has no window yet counts too, one that only waits does not', async () => {
  const w = world(), o = w.win(1, 'claude'), b = w.win(2, 'claude');
  const T = { who: { orchestrator: 'claude', builder: 'claude', reviewer: 'open' }, agents: [{ role: 'orchestrator', t: o, step: 'watching' }, { role: 'builder', t: b, step: 'review' }] };
  const fits = (free, a) => { w.free = free; return w.E.fits(T, a); }, r = (x = {}) => { const a = { role: 'reviewer', t: null, step: 'reading', waits: '', ...x }; T.agents.push(a); return a; };
  await fits(9, { role: 'builder' }); w.t += 60_000;
  // three reviewers of one builder, 1 GB each: they open only after all three were looked at
  r(); assert.deepEqual([await fits(4, r()), await fits(3.9, T.agents[3])], [true, false]);
  const c = r(); assert.deepEqual([await fits(5, c), await fits(3.1, c), await fits(4.9, c)], [true, false, false]);
  // no place yet, gone until the user answers, or over
  T.agents.splice(2); for (const x of [{ waits: 'place' }, { waits: 'memory' }, { lost: true, waits: 'user' }, { gone: true }, { step: 'stopped' }]) r(x);
  assert.equal(await fits(3, r()), true);
});
