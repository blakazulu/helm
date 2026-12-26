// Run from the repo root: node --test e2e/team-engine.test.mjs
// The engine of a team with several builders (page/script/3241) with stand-ins for the windows and for Rust's git work: what
// each agent is told, who opens when, and that no call to git breaks the rules of team_git.rs.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const part = (f) => readFileSync(new URL('../page/script/' + f, import.meta.url), 'utf8');
const TMR = new Function(part('323-team-rules.js') + ';return TMR;')();
const has = (s, ...words) => { for (const w of words) assert.ok(String(s).includes(w), `"${s}" does not name ${w}`); };
const task = (id, files, needs = [], text = 'Do ' + id) => ({ id, title: 'T' + id, task: text, files: [].concat(files), needs });

/* a broken rule must fail the test even where the engine catches what git throws */
let broken = [];
const rule = (ok, what) => { if (!ok) broken.push(what); };
afterEach(() => { const l = broken; broken = []; assert.deepEqual(l, []); });

/* git: each builder's changed files and version by name, and the merge folder with the rules the engine must keep */
function world(opts = {}) {
  const calls = [], w = { calls, changed: {}, ver: {}, clash: {}, checks: [], check: () => ({ code: 0 }), refuse: null, results: [], settled: [], next: () => null, gone: () => true, toasts: [], typed: [], notes: [], opened: [], closed: [], pushes: [] };
  let busy = 0, heavy = 0;
  const m = (w.m = { log: ['c0'], good: 'c0', open: false, loose: false, n: 0 });
  const head = () => m.log.at(-1), commit = () => { m.log.push('c' + ++m.n); return head(); };
  const nameOf = (dir) => dir.split('/').pop();
  const git = (name, f) => async (...a) => {
    calls.push([name, ...a.slice(1)].join(' '));
    rule(busy++ === 0, 'two git calls at once: ' + name);
    await new Promise((r) => setImmediate(r));
    try { if (m.half && name !== 'undo' && name !== 'remove') throw new Error('The merge folder was left half way.'); return f(...a); } finally { busy--; }
  };
  const begin = () => { if (m.open) throw new Error('A clash is still open.'); m.good = head(); };
  const into = (key, files) => {
    begin();
    if (w.refuse) { const e = w.refuse; w.refuse = null; throw new Error(e); }
    if (m.has?.has(key)) return { t: 'done', head: head(), files: [] };
    if (m.loose) throw new Error('Loose files.');
    if (w.clash[key.split('@')[0]]) { m.open = key; return { t: 'clash', files: w.clash[key.split('@')[0]] }; }
    (m.has ??= new Set()).add(key); return { t: 'done', head: commit(), files };
  };
  const ver = (n) => w.ver[n] ?? 'v0';
  const helm = {
    teamCan: git('can', () => { if (opts.cannot) throw new Error(opts.cannot); return { inner: 0 }; }),
    teamSnapshot: git('snapshot', (dir) => (dir === 'C:/p' ? 'c0' : ver(nameOf(dir)))),
    teamAdd: git('add', (top, team, name) => `C:/w/${team}/${name}`),
    teamReady: git('ready', () => 0),
    teamChanged: git('changed', (dir, base) => (nameOf(dir) === 'm' ? w.mended ?? [] : base === ver(nameOf(dir)) ? [] : w.changed[nameOf(dir)] ?? [])),
    teamMerge: git('merge', (top, team, n) => into(n + '@' + ver(n), w.changed[n] ?? [])),
    teamAbsorb: git('absorb', () => into('user@' + ++m.n, ['a.txt'])),
    teamSettle: git('settle', () => { const s = w.settled.shift() ?? {}; if (s.leftMarkers?.length) return { head: head(), leftMarkers: s.leftMarkers, missing: [] }; if (m.open) { (m.has ??= new Set()).add(m.open); m.open = false; } return { head: commit(), leftMarkers: [], missing: s.missing ?? [] }; }),
    teamUndo: git('undo', () => { m.half = true; if (w.undoFails) { w.undoFails--; throw new Error('In use.'); } while (head() !== m.good) m.log.pop(); m.open = m.loose = m.half = false; return head(); }),
    teamNext: git('next', (top, team, n) => { rule(!m.open, 'next in an open clash'); return w.next(n) ?? head(); }),
    teamResult: git('result', () => w.results.shift() ?? { t: 'put', files: ['a.txt'], failed: [], modes: [], before: 'before1', kept: [] }),
    teamRemove: git('remove', (top, team, n) => ({ gone: w.gone(n), kept: [], before: n === 'm' ? 'before1' : null })),
  };
  const tiles = [];
  const P = {
    TMR, tiles, REAL: true, IN_TAURI: true, TEAM: null, TM: { free: false }, TM_STUCK: 3, SESSION_ID: /^s\d+$/, desktop: { helm },
    log: { debug() {}, info() {}, warn: (a, b) => calls.push('WARN ' + b) }, toast: (x) => w.toasts.push(x), aiHere: () => true, aiLook: async () => {}, aiOf: (id) => ({ n: id, s: id }),
    aiOpen: async (id, cwd, { role, sid }) => {
      if (w.noWindow?.(role)) return null;
      const t = { id: tiles.length, cwd, role, sid: sid || 's' + tiles.length, resumed: sid, tmHold: null, state: 'idle', kind: 'term', ai: id, el: { addEventListener() {}, contains: () => false, classList: { contains: () => false } }, sess: { write: (x) => w.typed.push([t.role, x]) } };
      tiles.push(t); w.opened.push(role); return t;
    },
    closeTile: (t) => { tiles.splice(tiles.indexOf(t), 1); w.closed.push(t.role); },
    tmSay: (t, text, error = false) => { if (!t.tmHold) return; const h = t.tmHold; t.tmHold = null; (t.said ??= []).push({ n: h.n, tool: h.tool, text, error }); },
    tmBadge() {}, tmNote: (t, x) => w.notes.push(x), tmLive: () => true, tmType: (t, x) => w.typed.push([t.role, x]), tmAsking: () => false, tmRests: (t) => t.state !== 'busy', tmStopped: (t) => !!t.stopped, tmKeys: () => false,
    tailOf: (s) => s, performance, setInterval: () => 0, clearInterval() {}, setTimeout: (f) => setImmediate(f),
    shipGit: { exec: async (dir, cmd) => { rule(heavy++ === 0, 'two commands at once'); for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); heavy--; w.checks.push(nameOf(dir) + ':' + cmd); const r = w.check(nameOf(dir), cmd); if (r.loose) m.loose = true; return { out: '', ...r }; } },
    teamShipAsk: (T, t, msg) => { T.ship = { st: 'ask', n: t.tmHold.n, msg }; }, teamPushOf: async (T, t, yes) => w.pushes.push(yes),
  };
  const E = new Function(...Object.keys(P), part('3241-a-team-with-several-builders.js') + ';return{ttStart,ttTick,ttStop,ttClose,ttCall,ttOff,ttPush,ttWindowGone,ttFill,get TT(){return TT;},fits:f=>{ttFits=f;}};')(...Object.values(P));
  w.E = E; w.P = P;
  /* waits until nothing happens any more */
  w.rest = async () => { for (let i = 0, n = 0; i < 5000 && n < 40; i++) { const c = calls.length + w.opened.length + w.checks.length; await new Promise((r) => setImmediate(r)); n = c === calls.length + w.opened.length + w.checks.length ? n + 1 : 0; } };
  w.a = (id) => E.TT.agents.find((a) => a.id === id);
  let n = 0;
  /* a call of an agent, and what it was answered ('' while it waits) */
  w.call = async (id, tool, args = {}) => {
    const a = w.a(id), t = a.t; assert.ok(t, id + ' has no window'); t.tmMet = true; const k = ++n; t.tmHold = { n: k, tool };
    E.ttCall(a, tool, args); await w.rest(); return t.said?.find((s) => s.n === k) ?? { text: '', error: false };
  };
  w.get = async (id) => (await w.call(id, 'get_work')).text;
  w.start = async (tasks, o = {}) => {
    await E.ttStart({ cwd: 'C:/p', goal: 'All good', who: { manager: 'claude', builder: 'claude', reviewer: 'codex' }, check: 'test', ...o });
    await w.get('o'); if (tasks) { const r = await w.call('o', 'set_plan', { goal_facts: 'Use tabs', tasks }); assert.equal(r.error, false, r.text); }
    return w;
  };
  /* builder id hands in version v with these files */
  w.hand = async (id, v, files) => { w.ver[id] = v; w.changed[id] = files; if (w.a(id).box.length) await w.get(id); return w.call(id, 'finish_work', { result: 'Did it' }); };
  /* its review, by its one reviewer */
  w.review = async (id, problems = 0, still = 0) => {
    if (w.a(id).ask) { await w.get(id); const r = await w.call(id, 'open_reviewers', { looks_at: ['the logic'] }); assert.equal(r.error, false, r.text); }
    const r = E.TT.agents.find((a) => a.opener === id && a.t); await w.get(r.id); return w.call(r.id, 'finish_work', { result: 'Found ' + problems, problems, still });
  };
  w.whole = async (id, v, files) => { await w.hand(id, v, files); await w.review(id); };
  w.st = (id) => E.TT.tasks.find((t) => t.id === id).st;
  return w;
}
const step = (w, id) => TMR.step(w.a(id));

test('two builders to the goal: work, check, review, merge, result, push', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')], { setup: 'install' });
  assert.deepEqual(w.opened, ['lead', 'maker', 'maker']);
  assert.equal(w.calls.filter((c) => c.startsWith('add')).length, 3);
  assert.deepEqual(w.checks, ['b1:install', 'b2:install']);
  const t1 = await w.get('b1');
  has(t1, 'task 1 ("T1")', 'Do 1', '- a', 'Use tabs', 'task 2 ("T2"), Builder 2 (b2): b', 'C:/w/');
  const r = await w.hand('b1', 'v1', ['a/x.js']);
  assert.equal(r.error, false);
  assert.equal(step(w, 'b1'), 'In review, round 1 of 3');
  has(await w.get('b1'), 'open_reviewers');
  await w.call('b1', 'open_reviewers', { looks_at: ['the logic'] });
  assert.equal(w.opened.at(-1), 'checker');
  assert.equal(w.a('r1').t.cwd, w.a('b1').dir);
  has(await w.get('r1'), 'Do 1', 'the logic', '- a', 'v1', 'c0', 'a/x.js', 'Did it', w.a('b1').dir);
  /* while it reads, the builder can only wait */
  has((await w.call('b1', 'finish_work', { result: 'x' })).text, 'still open');
  await w.call('r1', 'finish_work', { result: 'Fine', problems: 0, still: 0 });
  assert.equal(w.st('1'), 'done');
  assert.ok(w.checks.includes('m:test'));
  /* nothing is left for either: their windows go, and the folder */
  assert.ok(w.closed.includes('checker') && w.closed.includes('maker'));
  assert.ok(w.calls.some((c) => /^remove \S+ b1/.test(c)));
  /* a note alone wakes nobody */
  has((await w.call('o', 'goal_met', { summary: 'Done' })).text, 'Builder 2 (b2)');
  await w.whole('b2', 'v2', ['b']);
  has(await w.get('o'), 'Every task is merged', 'round 1 of 3: nothing to fix');
  has((await w.call('o', 'ship', { message: 'x' })).text, 'goal_met first');
  has((await w.call('o', 'goal_met', { summary: 'Done' })).text, "in the user's project");
  assert.deepEqual([w.E.TT.st, w.E.TT.sum, w.E.TT.before, w.P.TM.free], ['met', 'Done', 'before1', false]);
  /* the push works after the goal, and a call given up takes it back */
  w.call('o', 'ship', { message: 'Add it' });
  await w.rest();
  assert.equal(w.E.TT.ship.msg, 'Add it');
  const o = w.a('o'), h = o.t.tmHold.n; o.t.tmHold = null; w.E.ttOff(o, h);
  assert.equal(w.E.TT.ship, null);
  has(await w.get('o'), 'Stop here');
  const end = await w.E.ttClose();
  assert.deepEqual([end.stay, end.before, w.E.TT], [[], 'before1', null]);
  assert.equal(w.P.tiles.length, 0);
});

test('an overlapping plan is refused, and what the orchestrator says about st counts for nothing', async () => {
  const w = await world().start(null);
  let r = await w.call('o', 'set_plan', { tasks: [task('1', 'a'), task('2', 'a/b')] });
  assert.equal(r.error, true); has(r.text, 'same files', 'a/b');
  assert.equal(step(w, 'o'), 'Planning');
  r = await w.call('o', 'set_plan', { tasks: [task('1', 'src/*')] });
  has(r.text, 'patterns');
  r = await w.call('o', 'set_plan', { tasks: [{ ...task('1', 'a'), st: 'done' }] });
  assert.equal(r.error, false);
  assert.equal(w.st('1'), 'now');
  r = await w.call('o', 'goal_met', { summary: 'x' });
  assert.equal(r.error, true);
  assert.equal(step(w, 'o'), 'Watching');
});

test('a file outside goes back with the name of its owner, and give_file gives it', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  await w.hand('b1', 'v1', ['a/x', 'b/y', 'z']);
  const t = await w.get('b1');
  has(t, 'b/y: it belongs to task 2 ("T2"), Builder 2 (b2)', 'z: nobody owns it');
  assert.equal(step(w, 'b1'), 'Building');
  assert.equal((await w.call('o', 'give_file', { task: '1', files: ['z*'] })).error, true);
  assert.equal((await w.call('o', 'give_file', { task: '1', files: ['z'] })).error, false);
  has(await w.get('b1'), 'You own', '- z');
  await w.hand('b1', 'v2', ['a/x', 'z']);
  assert.equal(step(w, 'b1'), 'In review, round 1 of 3');
});

test('a failed check goes back, and the third in a row is told to the orchestrator', async () => {
  const w = await world().start([task('1', 'a')]);
  w.check = () => ({ code: 1, out: 'boom' });
  for (let i = 1; i <= 3; i++) { await w.hand('b1', 'v' + i, ['a']); has(w.a('b1').box.at(-1).text, 'it failed', 'boom'); }
  has(await w.get('o'), 'failed 3 times', 'change_task');
});

test('three rounds, then the orchestrator decides: accept with a reason', async () => {
  const w = await world().start([task('1', 'a')]);
  await w.hand('b1', 'v1', ['a']);
  await w.review('b1', 2);
  assert.equal(step(w, 'b1'), 'Fixing');
  has(await w.get('b1'), 'Found 2', 'round 1 of 3');
  assert.equal((await w.call('o', 'accept', { task: '1', reason: 'x' })).error, true);
  await w.hand('b1', 'v2', ['a']);
  /* the same reviewer, with the new version */
  has(w.a('r1').box.at(-1).text, 'new version', 'v2', 'still');
  assert.equal(step(w, 'b1'), 'In review, round 2 of 3');
  await w.review('b1', 1, 1);
  await w.hand('b1', 'v3', ['a']);
  await w.review('b1', 1, 1);
  assert.equal(w.opened.filter((r) => r === 'checker').length, 1);
  assert.equal(w.st('1'), 'now');
  assert.equal(step(w, 'o'), 'Deciding');
  has(await w.get('o'), 'third review', 'accept', 'change_task', 'set_plan');
  has((await w.call('b1', 'get_work')).text, 'orchestrator decides');
  has((await w.call('b1', 'finish_work', { result: 'x' })).text, 'orchestrator decides');
  assert.equal((await w.call('o', 'accept', { task: '1', reason: ' ' })).error, true);
  assert.equal((await w.call('o', 'accept', { task: '1', reason: 'Only style' })).error, false);
  assert.equal(w.st('1'), 'done');
  assert.equal(w.E.TT.tasks[0].left.why, 'Only style');
});

test('a changed task starts over, and the second failure says to ask the user', async () => {
  const w = await world().start([task('1', 'a')]);
  const fail = async () => { for (let i = 0; i < 3; i++) { await w.hand('b1', 'v' + Math.random(), ['a']); await w.review('b1', 1); } };
  await fail();
  assert.ok(!(await w.get('o')).includes('ask_user'));
  await w.call('o', 'change_task', { task: '1', text: 'Do it in blue' });
  assert.equal(step(w, 'b1'), 'Building');
  has(await w.get('b1'), 'changed your task', 'Do it in blue');
  /* the old reviewers are gone, new ones come */
  assert.equal(w.closed.filter((r) => r === 'checker').length, 1);
  await fail();
  has(await w.get('o'), 'ask_user');
});

test('work that changed after its review is not merged', async () => {
  const w = await world().start([task('1', 'a')]);
  await w.hand('b1', 'v1', ['a']); await w.get('b1');
  await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  w.ver.b1 = 'v2';
  await w.get('r1'); await w.call('r1', 'finish_work', { result: 'Fine', problems: 0, still: 0 });
  assert.equal(w.st('1'), 'now');
  assert.ok(!w.calls.some((c) => c.startsWith('merge')));
  has(await w.get('b1'), 'changed after the review');
});

test('a clash opens the git reviewer: marks, missing work and its reason, then merged', async () => {
  const w = world(); w.clash.b2 = ['c.txt'];
  await w.start([task('1', 'a'), task('2', 'b')]);
  await w.whole('b1', 'v1', ['a']);
  await w.whole('b2', 'v2', ['b']);
  assert.equal(w.opened.at(-1), 'joiner');
  has(await w.get('g1'), 'c.txt', 'task 2 ("T2")', 'Do 1', 'MERGE_HEAD', 'Use tabs');
  assert.equal(step(w, 'b2'), 'Merging');
  w.settled = [{ missing: ['c.txt'] }, {}];
  await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  has(await w.get('g1'), 'not in the result', 'c.txt');
  await w.call('g1', 'finish_work', { result: 'x', left_out: [{ file: 'C.txt', reason: 'Task 1 replaces it' }] });
  assert.equal(w.st('2'), 'done');
  assert.ok(w.closed.includes('joiner'));
  has(await w.get('o'), 'C.txt: Task 1 replaces it');
  assert.equal(w.E.TT.head, w.m.log.at(-1));
});

test('two failed tries of the git reviewer: undone, and the orchestrator decides', async () => {
  const w = world(); w.clash.b2 = ['c.txt'];
  await w.start([task('1', 'a'), task('2', 'b')]);
  await w.whole('b1', 'v1', ['a']);
  const good = w.E.TT.head;
  await w.whole('b2', 'v2', ['b']);
  w.settled = [{ leftMarkers: ['c.txt'] }, { leftMarkers: ['c.txt'] }]; w.undoFails = 2;
  await w.get('g1'); await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  has(await w.get('g1'), 'still have marks');
  await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  assert.deepEqual([w.m.log.at(-1), w.m.open, w.E.TT.head, w.E.TT.job], [good, false, good, null]);
  assert.equal(w.calls.filter((c) => c.startsWith('undo')).length, 3);
  has(await w.get('o'), 'does not go together', 'new id');
  assert.equal((await w.call('o', 'accept', { task: '2', reason: 'x' })).error, true);
  /* a task in its place: a new builder starts from the merged work */
  await w.call('o', 'set_plan', { tasks: [task('1', 'a'), task('3', 'b')] });
  assert.equal(w.a('b2').step, 'stopped');
  assert.ok(w.calls.includes(`add ${w.E.TT.id} b3 ${good}`));
});

test('a check that fails only after the merge opens the git reviewer; loose files of a check are taken out, never a merge', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  w.check = (d) => ({ code: 0, loose: d === 'm' });
  await w.whole('b1', 'v1', ['a']);
  const one = w.E.TT.head;
  assert.equal(w.m.loose, true);
  let bad = 1;
  w.check = (d) => (d === 'm' && bad-- > 0 ? { code: 1, out: 'red' } : { code: 0 });
  await w.whole('b2', 'v2', ['b']);
  assert.ok(w.m.log.includes(one), 'the first merge is still there');
  has(await w.get('g1'), 'red', 'the check of this project');
  await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  assert.deepEqual([w.st('1'), w.st('2')], ['done', 'done']);
  /* an undo from here goes nowhere behind the head */
  assert.equal(w.m.good, w.E.TT.head);
});

test('new packages in a merge: the install command runs again before anybody is called', async () => {
  const w = world(); let n = 0;
  w.check = (d, c) => (d === 'm' && c === 'test' && !n++ ? { code: 1 } : { code: 0 });
  await w.start([task('1', 'package.json')], { setup: 'install' });
  await w.whole('b1', 'v1', ['package.json']);
  assert.deepEqual(w.checks.filter((c) => c.startsWith('m:')), ['m:install', 'm:test', 'm:install', 'm:test']);
  assert.equal(w.st('1'), 'done');
});

test('an agent more than there are places waits; a builder takes the next task in its window', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b'), task('3', 'c'), task('4', 'd', ['1'])], { lim: { builders: 2, reviewers: 1, all: 4 } });
  assert.equal(step(w, 'b3'), 'Waiting for a place');
  assert.equal(w.opened.length, 3);
  await w.hand('b1', 'v1', ['a']); await w.hand('b2', 'v2', ['b']);
  await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x', 'y'] });
  await w.get('b2'); await w.call('b2', 'open_reviewers', { looks_at: ['z'] });
  /* the fifth agent: 4 is all there may be. Only one reviewer for each builder, so it gets both things to look at */
  assert.equal(step(w, 'r2'), 'Waiting for a place');
  has(await w.get('r1'), 'x\ny');
  const win = w.a('b1').t;
  await w.call('r1', 'finish_work', { result: 'Fine', problems: 0, still: 0 });
  assert.equal(w.a('r2').t !== null, true);
  /* b3 never opened: b1 goes on with its task, from the merged work */
  assert.deepEqual([w.a('b1').task, w.a('b1').t === win, w.a('b3')], ['3', true, undefined]);
  has(await w.get('b1'), 'new one', 'Do 3');
  assert.equal(w.a('b1').base, w.E.TT.head);
  assert.equal(step(w, 'b4'), 'Waiting for a place');
  assert.ok(w.P.tiles.length <= 4);
});

test('more reviewers open only while there is a place', async () => {
  const w = await world().start([task('1', 'a')], { lim: { builders: 2, reviewers: 3, all: 4 } });
  await w.hand('b1', 'v1', ['a']); await w.get('b1');
  await w.call('b1', 'open_reviewers', { looks_at: ['x', 'y', 'z'] });
  assert.deepEqual(w.opened.slice(2), ['checker', 'checker']);
  has(await w.get('r1'), 'x\nz'); has(await w.get('r2'), 'y');
  await w.call('r1', 'finish_work', { result: 'A', problems: 0, still: 0 });
  assert.equal(w.a('b1').step, 'review');
  await w.call('r2', 'finish_work', { result: 'B', problems: 1, still: 0 });
  has(await w.get('b1'), 'Reviewer 1 (r1), 0 problems', 'Reviewer 2 (r2), 1 problem');
});

test('no memory: the second builder waits, the first one never does', async () => {
  const w = world(); let room = false; w.E.fits(async () => room);
  await w.start([task('1', 'a'), task('2', 'b')]);
  assert.equal(step(w, 'b1'), 'Building');
  assert.equal(step(w, 'b2'), 'Waiting for memory');
  room = true; w.E.ttTick(); await w.rest();
  assert.equal(step(w, 'b2'), 'Building');
});

test('a stopped builder takes its reviewers along, and its task waits for the orchestrator', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  w.E.ttStop(w.a('b1')); await w.rest();
  assert.deepEqual([step(w, 'b1'), step(w, 'r1'), w.st('1')], ['Stopped', 'Stopped', 'next']);
  assert.ok(!w.a('b3'), 'nobody takes it by itself');
  has(await w.get('o'), 'Builder 1 (b1) is gone', 'free again', w.a('b1').dir);
  has((await w.call('o', 'goal_met', { summary: 'x' })).text, 'Builder 2');
  await w.call('o', 'change_task', { task: '1', text: 'Again' });
  has(await w.get('b3'), 'Again');
});

test('a builder stopped in the middle of its clash: the merge is undone, and the next one goes on', async () => {
  const w = world(); w.clash.b1 = ['a'];
  await w.start([task('1', 'a'), task('2', 'b')]);
  await w.whole('b1', 'v1', ['a']);
  await w.whole('b2', 'v2', ['b']);
  assert.equal(w.st('2'), 'now');
  w.E.ttStop(w.a('b1')); await w.rest();
  assert.equal(w.m.open, false);
  assert.equal(w.a('g1').step, 'stopped');
  assert.equal(w.st('2'), 'done');
});

test('a crash: opened again twice with its work, then the orchestrator is told', async () => {
  const w = await world().start([task('1', 'a')]);
  await w.get('b1');
  for (const n of [1, 2]) {
    const old = w.a('b1').t; old.state = 'dead'; w.E.ttWindowGone(w.a('b1')); await w.rest();
    assert.notEqual(w.a('b1').t, old);
    /* its session the first time, a new one the second */
    assert.equal(!!w.a('b1').t.resumed, n === 1);
    has(await w.get('b1'), 'opened again', 'Do 1');
  }
  assert.equal(w.calls.filter((c) => c.startsWith('add')).length, 2);
  w.E.ttWindowGone(w.a('b1')); await w.rest();
  assert.equal(step(w, 'b1'), 'Stopped');
  has(await w.get('o'), 'did not help', 'free again');
});

test('an agent at rest: one reminder, then it is opened again; one that waits in a call is left alone', async () => {
  const w = await world().start([task('1', 'a')]);
  await w.get('b1');
  const tick = async (n) => { for (let i = 0; i < n; i++) w.E.ttTick(); await w.rest(); };
  await tick(200);
  assert.deepEqual([w.typed.length, w.notes.length], [0, 1], 'its hook said nothing: only the user can see');
  const t = w.a('b1').t; t.stopped = true;
  await tick(16);
  assert.equal(w.typed.length, 1); has(w.typed[0][1], 'finish_work');
  await tick(16);
  assert.equal(w.typed.length, 1);
  assert.notEqual(w.a('b1').t, t);
  assert.equal(w.a('o').opens, 0);
});

test('a lost reviewer: its builder opens another one, and after two the orchestrator decides', async () => {
  const w = await world().start([task('1', 'a')]);
  await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  w.noWindow = (r) => r === 'checker';
  const lose = async (id) => { w.E.ttWindowGone(w.a(id)); await w.rest(); };
  await lose('r1');
  has(await w.get('b1'), 'open_reviewers again');
  assert.equal(step(w, 'b1'), 'In review, round 1 of 3');
  await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  has(await w.get('o'), 'nobody checked it', 'accept');
});

test('the user changed the same lines: both are brought together, then the result', async () => {
  const w = world(); w.clash.user = ['a.txt'];
  w.results = [{ t: 'clash', files: ['a.txt'], kept: [], before: null }];
  await w.start([task('1', 'a')]);
  await w.whole('b1', 'v1', ['a']); await w.get('o');
  has((await w.call('o', 'goal_met', { summary: 'Done' })).text, 'get_work and wait');
  has(await w.get('g1'), "the user's own work", 'a.txt');
  /* the orchestrator is not stuck in its call: the git reviewer can ask it */
  const wait = w.call('g1', 'ask_opener', { question: 'Which?' }); await wait;
  has(await w.get('o'), 'Which?');
  await w.call('o', 'answer', { id: 'q1', text: 'Both' });
  await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  has(await w.get('o'), "in the user's project");
  assert.equal(w.E.TT.st, 'met');
});

test('files in the way: tried again, told, and the first way back is kept', async () => {
  const w = await world().start([task('1', 'a')]);
  const put = (files, failed, before) => ({ t: 'put', files, failed: failed.map((file) => ({ file, why: 'It is open in another program.' })), modes: [], before, kept: [] });
  w.results = [put([], ['x', 'y'], 'empty'), put(['x'], ['y'], 'first'), put([], ['y'], 'late'), put(['y'], [], 'late')];
  await w.whole('b1', 'v1', ['a']); await w.get('o');
  const r = await w.call('o', 'goal_met', { summary: 'Done' });
  assert.equal(r.error, true); has(r.text, 'y: It is open', 'goal_met again');
  assert.equal(w.E.TT.st, 'run');
  await w.call('o', 'goal_met', { summary: 'Done' });
  assert.deepEqual([w.E.TT.st, w.E.TT.before, w.E.TT.put], ['met', 'first', ['x', 'y']]);
});

test('an undo that failed is called again before anything else, and the result comes after it', async () => {
  const w = world(); w.clash.user = ['a.txt'];
  w.results = [{ t: 'clash', files: ['a.txt'], kept: [], before: null }];
  await w.start([task('1', 'a')]);
  await w.whole('b1', 'v1', ['a']); await w.get('o');
  await w.call('o', 'goal_met', { summary: 'Done' });
  w.settled = [{ leftMarkers: ['a.txt'] }, { leftMarkers: ['a.txt'] }]; w.undoFails = 5;
  for (let i = 0; i < 2; i++) { await w.get('g1'); await w.call('g1', 'finish_work', { result: 'x', left_out: [] }); }
  assert.deepEqual([w.m.half, w.E.TT.st, w.E.TT.job], [true, 'run', null]);
  has(await w.get('o'), 'could not bring both together', 'ask_user');
  await w.call('o', 'goal_met', { summary: 'Done' });
  assert.deepEqual([w.m.half, w.E.TT.st], [false, 'met']);
});

test('merged work that is gone from the merge folder stops the goal, never quietly', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  await w.whole('b1', 'v1', ['a']);
  w.m.log.pop(); w.m.good = 'c0'; w.m.loose = true;
  await w.whole('b2', 'v2', ['b']);
  await w.get('b2');
  await w.whole('b2', 'v3', ['b']);
  assert.ok(w.calls.some((c) => c.startsWith('WARN the merge folder is not')));
  await w.get('o');
  const r = await w.call('o', 'goal_met', { summary: 'x' });
  assert.equal(r.error, true);
  assert.equal(w.E.TT.st, 'run');
});

test('work git refuses goes back once, then to the orchestrator', async () => {
  const w = await world().start([task('1', 'a')]);
  const real = w.P.desktop.helm.teamMerge; w.P.desktop.helm.teamMerge = async (...a) => { w.refuse = 'A Git project inside.'; return real(...a); };
  await w.whole('b1', 'v1', ['a']);
  has(await w.get('b1'), 'A Git project inside.');
  await w.whole('b1', 'v2', ['a']);
  has(await w.get('o'), 'could not be merged twice');
});

test('Stop, and a close with work the project does not have', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  await w.whole('b1', 'v1', ['a']);
  w.gone = (n) => n !== 'b2';
  w.E.ttStop(); await w.rest();
  assert.ok(w.E.TT.agents.every((a) => a.gone || a.step === 'stopped'));
  assert.ok(w.typed.some(([r, x]) => r === 'maker' && x === '\x1b'));
  has((await w.call('b2', 'get_work')).text, 'stopped');
  const r = await w.E.ttClose();
  assert.deepEqual(r.stay.sort(), ['b2', 'm']);
  assert.ok(!w.calls.some((c) => /^remove \S+ m/.test(c)), 'merged work is never deleted without a question');
});

test('one team at a time, and a project that cannot have several builders says why', async () => {
  const w = world({ cannot: 'No commit yet.' });
  assert.equal(await w.E.ttStart({ cwd: 'C:/p', goal: 'x', who: { manager: 'claude', builder: 'claude', reviewer: 'codex' } }), null);
  has(w.toasts[0], 'No commit yet.');
  assert.equal(w.E.TT, null);
  const v = await world().start(null);
  assert.equal(await v.E.ttStart({ cwd: 'C:/q', goal: 'x', who: {} }), null);
  assert.equal(v.E.TT.goal, 'All good');
});

test('a team stopped in the middle of a clash leaves only good work in the merge folder', async () => {
  const w = world(); w.clash.b1 = ['a'];
  await w.start([task('1', 'a')]);
  await w.whole('b1', 'v1', ['a']);
  assert.ok(w.m.open);
  w.E.ttStop(); await w.rest();
  assert.deepEqual([w.m.open, w.m.log.at(-1), w.E.TT.job], [false, 'c0', null]);
});

test('a team stopped while a refused merge is tried again leaves nothing half merged', async () => {
  const w = await world().start([task('1', 'a')]);
  w.refuse = 'Loose.';
  const real = w.P.desktop.helm.teamUndo; let once = true;
  w.P.desktop.helm.teamUndo = async (...a) => { const r = await real(...a); if (once) { once = false; w.E.ttStop(); await w.rest(); } return r; };
  await w.whole('b1', 'v1', ['a']);
  await w.rest();
  assert.deepEqual([w.E.TT.st, w.m.log.at(-1), w.calls.filter((c) => c.startsWith('merge')).length], ['stopped', 'c0', 1]);
});

test('builders that hand in at the same moment: one git call and one check at a time', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b'), task('3', 'c')]);
  for (const id of ['b1', 'b2', 'b3']) { await w.get(id); w.ver[id] = 'v' + id; w.changed[id] = [{ b1: 'a', b2: 'b', b3: 'c' }[id]]; }
  for (const id of ['b1', 'b2', 'b3']) { const a = w.a(id); a.t.tmHold = { n: 900, tool: 'finish_work' }; w.E.ttCall(a, 'finish_work', { result: 'x' }); }
  await w.rest();
  assert.deepEqual(w.checks, ['b1:test', 'b2:test', 'b3:test']);
  assert.ok(['b1', 'b2', 'b3'].every((id) => w.a(id).ask));
});

test('a builder stopped just as its work is merged: the task is done, and nobody builds it again', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  const real = w.P.desktop.helm.teamMerge; let n = 0;
  w.P.desktop.helm.teamMerge = async (...a) => { const r = await real(...a); if (++n === 2) w.E.ttStop(w.a('b1')); return r; };
  await w.whole('b1', 'v1', ['a']);
  assert.deepEqual([w.st('1'), w.E.TT.tasks[0].held, w.E.TT.job, w.m.log.at(-1)], ['done', false, null, w.E.TT.head]);
  await w.whole('b2', 'v2', ['b']);
  has(await w.get('o'), 'Every task is merged');
});

test('no builder takes its next task while a clash is open', async () => {
  const w = world(); w.clash.b2 = ['b'];
  await w.start([task('1', 'a'), task('2', 'b'), task('3', 'c', ['2'])]);
  await w.whole('b1', 'v1', ['a']);
  await w.whole('b2', 'v2', ['b']);
  assert.ok(w.m.open);
  await w.call('o', 'set_plan', { tasks: [task('1', 'a'), task('2', 'b'), task('3', 'c', ['2']), task('4', 'd')] });
  assert.equal(w.a('b1').task, '1');
  assert.ok(!w.calls.some((c) => c.startsWith('next')));
  await w.get('g1');
  const r = await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  assert.equal(r.error, false, r.text);
  assert.ok(w.calls.some((c) => c.startsWith('next')));
  assert.deepEqual([w.st('3'), w.st('4')], ['now', 'now']);
});

test('an idle builder makes way for a reviewer when the team is full', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b'), task('3', 'c', ['2'])], { lim: { builders: 2, reviewers: 1, all: 4 } });
  await w.whole('b1', 'v1', ['a']);
  assert.equal(step(w, 'b1'), TMR.step({ ...w.a('b1'), step: 'merged' }));
  assert.ok(w.a('b1').t, 'it waits for task 3');
  await w.hand('b2', 'v2', ['b']);
  w.E.TT.lim.all = 3;
  await w.get('b2'); await w.call('b2', 'open_reviewers', { looks_at: ['x'] });
  assert.equal(w.a('b1').gone, true);
  assert.ok(w.a('r2').t);
  assert.equal(w.P.tiles.length, 3);
});
