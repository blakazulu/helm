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

/* git: each builder's changed files and version by name, and the merge folder with the rules the engine must keep, as strict
   as team_git.rs: `missing` comes only from an open clash, `next` gives null for work that is not merged, an early error of
   `merge` leaves the good head as it was, and `undo` refuses to take out what the project has. In the merge folder a file
   is a name and who changed it: tree by commit, now what is on the disk */
function world(opts = {}) {
  const calls = [], w = { calls, changed: {}, ver: {}, clash: {}, checks: [], check: () => ({ code: 0 }), refuse: null, results: [], settled: [], early: null, next: null, gone: () => true, toasts: [], typed: [], notes: [], opened: [], closed: [], pushes: [], mocks: {}, copied: [], cards: [], shown: [], logs: [], clock: 1000 };
  /* no two moments are the same, so what came before a call and what came after it never mix */
  const now = () => ++w.clock;
  let busy = 0, heavy = 0;
  const m = (w.m = { log: ['c0'], good: 'c0', open: false, n: 0, has: new Set(), put: '', tree: { c0: {} }, now: {} });
  const head = () => m.log.at(-1), commit = () => { const c = 'c' + ++m.n; m.log.push(c); m.tree[c] = { ...m.now }; return c; };
  const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort(), loose = () => diff(m.tree[head()], m.now).length > 0;
  const was = {};
  const nameOf = (dir) => dir.split('/').pop();
  const git = (name, f) => async (...a) => {
    calls.push([name, ...a.slice(1)].join(' '));
    rule(busy++ === 0, 'two git calls at once: ' + name);
    await new Promise((r) => setImmediate(r));
    try { if (m.half && name !== 'undo' && name !== 'remove') throw new Error('The merge folder was left half way.'); return f(...a); } finally { busy--; }
  };
  const begin = () => {
    if (w.early) { const e = w.early; w.early = null; throw new Error(e); }
    if (m.open) throw new Error('A clash is still open.'); m.good = head();
  };
  const into = (key, files) => {
    begin();
    if (w.refuse) { const e = w.refuse; w.refuse = null; throw new Error(e); }
    if (m.has.has(key)) return { t: 'done', head: head(), files: [] };
    if (loose()) throw new Error('Loose files.');
    const old = { ...m.now }, clash = w.clash[key.split('@')[0]];
    for (const f of files) m.now[f] = key;
    if (clash) { for (const f of clash) m.now[f] = 'marks ' + key; m.open = key; return { t: 'clash', files: clash }; }
    m.has.add(key); const c = commit(); return { t: 'done', head: c, files: diff(old, m.now) };
  };
  const ver = (n) => w.ver[n] ?? 'v0';
  const helm = {
    teamOwn: async () => { if (!w.own) throw new Error('Not read.'); return w.own; },
    teamCan: git('can', () => { if (opts.cannot) throw new Error(opts.cannot); return { inner: 0 }; }),
    teamSnapshot: git('snapshot', (dir) => { const n = nameOf(dir); if (dir === 'C:/p') return 'c0'; (was[n] ??= {})[ver(n)] = [...(w.changed[n] ?? [])]; return ver(n); }),
    teamAdd: git('add', (top, team, name) => `C:/w/${team}/${name}`),
    teamReady: git('ready', () => 0),
    teamChanged: git('changed', (dir, base) => {
      const n = nameOf(dir); if (n === 'm') { rule(m.tree[base], 'no such commit: ' + base); return diff(m.tree[base], m.now); }
      return base === ver(n) ? [] : (w.changed[n] ?? []).filter((f) => !was[n]?.[base]?.includes(f));
    }),
    teamMerge: git('merge', (top, team, n) => into(n + '@' + ver(n), w.changed[n] ?? [])),
    teamAbsorb: git('absorb', () => into('user@' + ++m.n, w.user ?? ['a.txt'])),
    teamSettle: git('settle', () => {
      const s = w.settled.shift() ?? {}; rule(m.open || !s.missing?.length && !s.leftMarkers?.length, 'settle finds nothing without an open clash');
      if (s.leftMarkers?.length) return { head: head(), leftMarkers: s.leftMarkers, missing: [] };
      if (m.open) { for (const f in m.now) if (m.now[f].startsWith('marks')) m.now[f] = 'solved'; m.has.add(m.open); m.open = false; commit(); } else if (loose()) commit();
      return { head: head(), leftMarkers: [], missing: s.missing ?? [] };
    }),
    teamUndo: git('undo', () => {
      if (m.put && m.log.indexOf(m.put) > m.log.indexOf(m.good)) throw new Error('The project has this work.');
      m.half = true; if (w.undoFails) { w.undoFails--; throw new Error('In use.'); }
      while (head() !== m.good) m.log.pop(); m.now = { ...m.tree[head()] }; m.open = m.half = false; return head();
    }),
    teamNext: git('next', (top, team, n) => {
      rule(!m.open, 'next in an open clash'); if (w.next) return w.next(n); if (!m.has.has(n + '@' + ver(n)) && w.ver[n]) return null;
      w.ver[n] = head(); w.changed[n] = [];
      /* the mockups of the others are new files in its folder now */
      if (w.others) (w.mocks[n] ??= []).push({ f: w.others, t: now() });
      return head();
    }),
    teamMockups: git('mockups', (dir, ms) => { rule(ms > 1000, 'no time to look from'); if (w.noLook) throw new Error('Not read.'); return [...new Set((w.mocks[nameOf(dir)] ?? []).filter((x) => x.t > ms).map((x) => x.f))].sort(); }),
    teamMockupsCopy: git('copy', (dir, ms, top, folder) => {
      rule(top === 'C:/p' && TMR.path(folder) !== null && !folder.includes('/'), 'copied to ' + folder); if (w.noCopy) throw new Error('No place.');
      return [...new Set((w.mocks[nameOf(dir)] ?? []).filter((x) => x.t > ms).map((x) => x.f))].sort().map((file) => { const at = `mockups/${folder}/${file.slice(8)}`; w.copied.push(at); return { file, at }; });
    }),
    teamResult: git('result', () => { const r = w.results.shift() ?? { t: 'put', files: ['a.txt'], failed: [], modes: [], before: 'before1', kept: [] }; if (r.t === 'put' && r.files.length) m.put = head(); return r; }),
    teamRemove: git('remove', (top, team, n) => ({ gone: w.gone(n), kept: [], before: n === 'm' ? 'before1' : null })),
  };
  const tiles = [];
  const P = {
    TMR, tiles, REAL: true, IN_TAURI: true, TEAM: null, TM: { free: false }, TM_STUCK: 3, SESSION_ID: /^s\d+$/, desktop: { helm },
    log: { debug: (...a) => w.logs.push(a), info: (...a) => w.logs.push(a), warn: (...a) => { w.logs.push(a); calls.push('WARN ' + a[1]); } }, Date: { now },
    tmUserCard: (t, x, f) => { const c = { t, ...x, f }; w.cards.push(c); return () => w.cards.splice(w.cards.indexOf(c), 1); },
    /* the cockpit's own: what it types into a window counts */
    ckTryAnswer: new Function('ckScan,ckDot,ckPaint,ckSleep,ckSoon,dgAnswered,toast,log', part('450-the-drawer-and-its-cards.js').match(/function ckTryAnswer[^]*?(?=\nfunction ckFocus)/)[0] + ';return ckTryAnswer;')((t) => w.scan?.(t), () => {}, () => {}, async () => {}, () => {}, () => {}, () => {}, { info() {} }),
    svMockRoot: (p) => p.replace(/\/[^/]*$/, ''), svMockOpen: async (top, dir, file) => { w.shown.push(file); }, FS: { sep: '/' }, toast: (x) => w.toasts.push(x), aiHere: () => true, aiLook: async () => {}, aiOf: (id) => ({ n: id, s: id }),
    aiOpen: async (id, cwd, { role, sid }) => {
      if (w.noWindow?.(role)) return null;
      const t = { id: tiles.length, cwd, role, sid: sid || 's' + tiles.length, resumed: sid, tmHold: null, state: 'idle', kind: 'term', ai: id, el: { addEventListener() {}, contains: () => false, classList: { contains: () => false } }, sess: { write: (x) => w.typed.push([t.role, x]) } };
      tiles.push(t); w.opened.push(role); return t;
    },
    closeTile: (t) => { tiles.splice(tiles.indexOf(t), 1); w.closed.push(t.role); },
    tmSay: (t, text, error = false) => { if (!t.tmHold) return; const h = t.tmHold; t.tmHold = null; (t.said ??= []).push({ n: h.n, tool: h.tool, text, error }); },
    tmBadge() {}, tmNote: (t, x) => w.notes.push(x), tmLive: () => true, tmType: (t, x) => w.typed.push([t.role, x]), tmAsking: (t) => t.ag?.st === 'waiting' || t.aiSt === 'waiting', tmRests: (t) => t.state !== 'busy', tmStopped: (t) => !!t.stopped, tmKeys: () => false,
    tailOf: (s) => s, performance, setInterval: () => 0, clearInterval() {}, setTimeout: (f) => setImmediate(f),
    shipGit: { exec: async (dir, cmd) => { rule(heavy++ === 0, 'two commands at once'); for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); heavy--; w.checks.push(nameOf(dir) + ':' + cmd); const r = w.check(nameOf(dir), cmd); if (r.loose) m.now['made.log'] = 'check'; return { out: '', ...r }; } },
    teamShipAsk: (T, t, msg) => { T.ship = { st: 'ask', n: t.tmHold.n, msg }; }, teamPushOf: async (T, t, yes) => w.pushes.push(yes),
  };
  const E = new Function(...Object.keys(P), part('3241-a-team-with-several-builders.js') + ';return{ttStart,ttTick,ttStop,ttClose,ttCall,ttOff,ttPush,ttWindowGone,ttFill,ttSend,ttAnswer,ttAgain,get TT(){return TT;},fits:f=>{ttFits=f;}};')(...Object.values(P));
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
  assert.equal(w.m.now['made.log'], 'check');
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

test('Codex is no builder while its own Windows sandbox is off, and solves no clash unless it is on', async () => {
  const w = world(); w.own = { claude: '', codex: 'off' };
  assert.equal(await w.E.ttStart({ cwd: 'C:/p', goal: 'x', who: { manager: 'claude', builder: 'codex', reviewer: 'claude' } }), null);
  assert.match(w.toasts[0], /Codex.*sandbox is off/); assert.deepEqual([w.E.TT, w.opened], [null, []]);
  const git = async (own, who) => { const w = world(); w.own = own; await w.E.ttStart({ cwd: 'C:/p', goal: 'x', who: { manager: 'claude', builder: 'claude', reviewer: 'codex', ...who } }); return w.E.TT.who.git; };
  assert.equal(await git({ codex: 'on' }), 'codex');
  assert.equal(await git({ codex: 'off' }), 'claude');
  /* it could not be read */
  assert.equal(await git(null), 'claude');
  assert.equal(await git({ codex: 'off' }, { git: 'open' }), 'open');
});
test('no memory: the second builder waits, the first one never does', async () => {
  const w = world(); let room = false; w.E.fits(async () => room);
  await w.start([task('1', 'a'), task('2', 'b')]);
  assert.equal(step(w, 'b1'), 'Building');
  assert.equal(step(w, 'b2'), 'Waiting for memory');
  room = true; w.E.ttTick(); await w.rest();
  assert.equal(step(w, 'b2'), 'Building');
});

test('the memory is looked at again once a copy is ready: the builder waits without holding up the others, and is not made twice', async () => {
  const w = world(); let room = false; w.E.fits(async (T, a) => !a.dir || room);
  const setups = () => w.checks.filter((c) => c.endsWith(':get it')).length, made = () => w.calls.filter((c) => String(c).startsWith('add')).length;
  await w.start([task('1', 'a'), task('2', 'b')], { setup: 'get it' });
  assert.deepEqual([step(w, 'b1'), step(w, 'b2')], ['Building', 'Waiting for memory']);
  assert.deepEqual([setups(), w.opened.filter((r) => r === 'maker').length], [2, 1]);
  const n = made();
  // the first one gets its review meanwhile
  await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  assert.ok(w.a('r1').t);
  w.E.ttTick(); await w.rest(); assert.equal(step(w, 'b2'), 'Waiting for memory');
  room = true; w.E.ttTick(); await w.rest();
  assert.equal(step(w, 'b2'), 'Building');
  assert.deepEqual([setups(), made()], [2, n]);
  has(await w.get('b2'), 'Do 2');
});
test('a ready copy opens once another builder is done, and goes away when it is not needed any more', async () => {
  const waits = async (...more) => { const w = world(); w.E.fits(async (T, a) => !a.dir); await w.start([task('1', 'a'), task('2', 'b'), ...more], { lim: { builders: 2 } }); assert.equal(step(w, 'b2'), 'Waiting for memory'); return w; };
  // the first builder is done and closes, which makes room
  let w = await waits(); await w.whole('b1', 'v1', ['a']); w.E.ttTick(); await w.rest();
  assert.deepEqual([w.a('b1').gone, step(w, 'b2'), w.calls.filter((c) => c.startsWith('add')).length], [true, 'Building', 3]);
  // more tasks wait: it stays, and takes the task in its own window
  w = await waits(task('3', 'c')); await w.whole('b1', 'v1', ['a']); w.E.ttTick(); await w.rest();
  assert.deepEqual([w.a('b2'), w.a('b1').task, w.E.TT.trees.has('b2')], [undefined, '2', false]);
  // the plan leaves the task out
  w = await waits(); await w.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', 'a')] }); await w.rest();
  assert.deepEqual([w.a('b2'), w.E.TT.trees.has('b2')], [undefined, false]);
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
  w.m.log.pop(); w.m.good = 'c0'; w.m.now = { x: 'loose' };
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

/* ---- review 1 ---- */
const hold = (w, name) => { const real = w.P.desktop.helm[name], g = {}, p = new Promise((r) => (g.go = r)); w.P.desktop.helm[name] = async (...a) => { const r = await real(...a); g.in = true; await p; return r; }; return g; };
const spin = async (f) => { for (let i = 0; i < 3000 && !f(); i++) await new Promise((r) => setImmediate(r)); assert.ok(f(), 'it never came'); };

test('a task changed while its reviewer reads, or waits for a place: the builder can hand in again', async () => {
  for (const how of ['change', 'plan', 'waits']) {
    const w = await world().start([task('1', 'a'), task('2', 'b')], how === 'waits' ? { lim: { builders: 2, reviewers: 1, all: 4 } } : {});
    if (how === 'waits') { await w.hand('b2', 'v2', ['b']); await w.get('b2'); await w.call('b2', 'open_reviewers', { looks_at: ['x'] }); }
    await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
    if (how === 'waits') assert.equal(step(w, w.E.TT.agents.at(-1).id), 'Waiting for a place');
    const r = await (how === 'plan' ? w.call('o', 'set_plan', { tasks: [task('1', 'a', [], 'New'), task('2', 'b')] }) : w.call('o', 'change_task', { task: '1', text: 'New' }));
    assert.equal(r.error, false, r.text);
    has(await w.get('b1'), 'New');
    const f = await w.call('b1', 'finish_work', { result: 'x' });
    assert.equal(f.error, false, how + ': ' + f.text);
    assert.equal(step(w, 'b1'), 'In review, round 1 of 3');
  }
});

test('a builder stopped while its merge is given up: one undo, and the next merge stays in', async () => {
  const w = world(); w.clash.b1 = ['a'];
  const gates = []; let gate = false;
  const real = w.P.shipGit.exec;
  w.P.shipGit.exec = async (dir, cmd) => { if (gate && !dir.endsWith('/m')) await new Promise((r) => gates.push(r)); return real(dir, cmd); };
  await w.start([task('1', 'a'), task('2', 'b'), task('3', 'c'), task('4', 'd')], { lim: { builders: 4, reviewers: 1, all: 12 } });
  await w.whole('b1', 'v1', ['a']);
  await w.whole('b2', 'v2', ['b']);
  gate = true;
  const fin = async (id, v, f) => { await w.get(id); w.ver[id] = v; w.changed[id] = [f]; await w.call(id, 'finish_work', { result: 'x' }); };
  await fin('b3', 'v3', 'c');
  w.settled = [{ leftMarkers: ['a'] }, { leftMarkers: ['a'] }];
  for (let i = 0; i < 2; i++) { await w.get('g1'); await w.call('g1', 'finish_work', { result: 'x', left_out: [] }); }
  /* it is given up, and waits for the check of b3. The check of b4 stands behind that */
  await fin('b4', 'v4', 'd');
  w.E.ttStop(w.a('b1')); await w.rest();
  gates.shift()(); await w.rest();
  gates.shift()(); await w.rest();
  assert.equal(w.st('2'), 'done');
  assert.equal(w.m.log.at(-1), w.E.TT.head);
  assert.ok(w.m.now.b, "b2's work is in the merge folder");
  assert.ok(!w.E.TT.short);
  assert.equal(w.calls.filter((c) => c.startsWith('undo')).length, 1);
});

test('a repair after a failed check: work that is gone needs a reason, of this task and of earlier ones', async () => {
  const w = await world().start([task('1', 'a'), task('2', ['b', 'b2'])]);
  await w.whole('b1', 'v1', ['a']);
  let bad = 1; w.check = (d) => (d === 'm' && bad-- > 0 ? { code: 1, out: 'red' } : { code: 0 });
  await w.whole('b2', 'v2', ['b', 'b2']);
  has(await w.get('g1'), 'left_out');
  delete w.m.now.b; delete w.m.now.a;
  await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  assert.equal(w.st('2'), 'now');
  const t = await w.get('g1');
  has(t, 'not in the result', '- a\n', '- b\n'); assert.ok(!t.includes('- b2'));
  /* one comes back, the other has its reason */
  w.m.now.a = 'b1@v1';
  await w.call('g1', 'finish_work', { result: 'x', left_out: [{ file: 'b', reason: 'It broke the build' }] });
  assert.equal(w.st('2'), 'done');
  has(await w.get('o'), 'b: It broke the build');
});

test('what is dropped in the second try after a clash is seen too, and a reason given once still counts', async () => {
  const w = world(); w.clash.b2 = ['c.txt'];
  await w.start([task('1', 'a'), task('2', ['b', 'c.txt'])]);
  await w.whole('b1', 'v1', ['a']);
  await w.whole('b2', 'v2', ['b', 'c.txt']);
  w.settled = [{ missing: ['c.txt'] }];
  let bad = 1; w.check = (d) => (d === 'm' && bad-- > 0 ? { code: 1, out: 'red' } : { code: 0 });
  await w.get('g1'); await w.call('g1', 'finish_work', { result: 'x', left_out: [{ file: 'c.txt', reason: 'Task 1 has it' }] });
  has(await w.get('g1'), 'red');
  delete w.m.now.b;
  await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  /* the second failure: given up, and the reason is told */
  assert.equal(w.st('2'), 'now');
  const t = await w.get('o'); has(t, '- b\n'); assert.ok(!t.includes('- c.txt'));
});

test("what the user changed beside the clash is looked for as well", async () => {
  const w = world(); w.clash.user = ['a.txt']; w.user = ['a.txt', 'u.txt'];
  w.results = [{ t: 'clash', files: ['a.txt'], kept: [], before: null }];
  await w.start([task('1', 'a')]);
  await w.whole('b1', 'v1', ['a']); await w.get('o');
  await w.call('o', 'goal_met', { summary: 'Done' });
  delete w.m.now['u.txt'];
  await w.get('g1'); await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  has(await w.get('g1'), 'not in the result', '- u.txt');
  await w.call('g1', 'finish_work', { result: 'x', left_out: [{ file: 'u.txt', reason: 'It is empty' }] });
  assert.equal(w.E.TT.st, 'met');
  assert.deepEqual(w.E.TT.out.map((o) => o.file), ['u.txt']);
});

test('a close or a stop while the result is written: the user is told what is in the project, and the way back', async () => {
  const put = (failed = []) => ({ t: 'put', files: ['a.txt'], failed, modes: [], before: 'before1', kept: [{ file: 'a.txt', at: 'a.helm.txt' }] });
  const run = async (r) => { const w = await world().start([task('1', 'a')]); await w.whole('b1', 'v1', ['a']); await w.get('o'); w.results = [r]; const g = hold(w, 'teamResult'), T = w.E.TT; w.call('o', 'goal_met', { summary: 'x' }); await spin(() => g.in); return { w, g, T }; };
  {
    const { w, g } = await run(put()); let end; w.E.ttClose().then((r) => (end = r)); await w.rest();
    assert.equal(end, undefined, 'the close waits for the result');
    g.go(); await w.rest();
    assert.deepEqual([end.stay, end.before, end.kept.map((k) => k.at)], [[], 'before1', ['a.helm.txt']]);
    has(w.toasts.join('|'), 'is in your project', 'a.helm.txt', 'before1');
  }
  {
    const { w, g, T } = await run(put()); w.E.ttStop(); await w.rest(); g.go(); await w.rest();
    assert.equal(T.st, 'met');
    has(w.toasts.join('|'), 'is in your project');
    assert.deepEqual((await w.E.ttClose()).stay, []);
  }
  {
    const { w, g, T } = await run(put([{ file: 'b', why: 'In use.' }])); w.E.ttStop(); await w.rest(); g.go(); await w.rest();
    assert.equal(T.st, 'stopped');
    has(w.toasts.join('|'), 'A part of the team');
    const end = await w.E.ttClose();
    assert.deepEqual([end.stay, end.before], [['m'], 'before1']);
  }
});

test('an agent that owes something and calls get_work is told what, it does not wait', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  await w.get('b1'); await w.call('b1', 'ask_opener', { question: 'Which?' });
  has(await w.get('o'), 'Which?');
  has(await w.get('o'), 'q1', 'Which?', 'answer');
  await w.call('o', 'answer', { id: 'q1', text: 'Red' });
  has(await w.get('b1'), 'finish_work', 'Do 1');
  w.E.ttStop(w.a('b1')); w.E.ttStop(w.a('b2')); await w.rest(); await w.get('o');
  assert.equal(step(w, 'o'), 'Deciding');
  await w.call('o', 'change_task', { task: '1', text: 'N' });
  assert.equal(step(w, 'o'), 'Deciding');
  const t = await w.get('o'); has(t, 'task 2', 'change_task'); assert.ok(!t.includes('task 1'));
  await w.call('o', 'change_task', { task: '2', text: 'N' });
  /* now it has nothing to do, and waits */
  assert.equal(await w.get('o'), '');
  /* the builder that is to open its reviewers */
  const b = w.E.TT.agents.at(-1).id; await w.hand(b, 'v9', ['b']); await w.get(b);
  has(await w.get(b), 'open_reviewers');
});

test('an orchestrator without a plan, or with every task merged, is told so; after three times it waits and the user is called', async () => {
  const w = await world().start(null);
  for (let i = 0; i < 3; i++) has(await w.get('o'), 'set_plan');
  assert.equal(w.notes.length, 0);
  assert.equal(await w.get('o'), '');
  assert.equal(w.notes.length, 1);
  await w.call('o', 'set_plan', { tasks: [task('1', 'a')] });
  await w.whole('b1', 'v1', ['a']); has(await w.get('o'), 'Every task is merged');
  has(await w.get('o'), 'goal_met');
});

test('a held task: an orchestrator whose turn ended is reminded', async () => {
  const w = await world().start([task('1', 'a')]);
  w.E.ttStop(w.a('b1')); await w.rest(); await w.get('o');
  w.a('o').t.tmHold = null; w.a('o').t.stopped = true;
  for (let i = 0; i < 16; i++) w.E.ttTick(); await w.rest();
  assert.equal(w.typed.length, 1); has(w.typed[0][1], 'decision');
});

test("a file written while the check runs: another builder's goes back, nobody's is named to the reviewers and the orchestrator", async () => {
  for (const [f, mine] of [['b/y', false], ['out.log', true]]) {
    const w = await world().start([task('1', 'a'), task('2', 'b')]);
    w.check = (d) => { if (d === 'b1') { w.ver.b1 = 'v1x'; w.changed.b1 = ['a', f]; } return { code: 0 }; };
    await w.hand('b1', 'v1', ['a']);
    const t = await w.get('b1');
    if (!mine) { has(t, 'not yours', 'b/y: it belongs to task 2'); assert.equal(step(w, 'b1'), 'Building'); continue; }
    has(t, 'open_reviewers');
    await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
    const r = await w.get('r1');
    has(r, 'v1x', 'The files that changed:\n- a\n- out.log', 'while the check ran');
    await w.call('r1', 'finish_work', { result: 'ok', problems: 0, still: 0 });
    assert.equal(w.st('1'), 'done');
    has(w.a('o').box.map((m) => m.text).join('|'), 'while the check ran', 'out.log');
  }
});

test('a file the check made stops being free when another task gets it', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  w.check = (d) => { if (d === 'b1' && !w.changed.b1.includes('out.log')) { w.ver.b1 += 'x'; w.changed.b1 = ['a', 'out.log']; } return { code: 0 }; };
  await w.whole('b1', 'v1', ['a']); assert.equal(w.st('1'), 'done');
  const v = await world().start([task('1', 'a'), task('2', 'b')]);
  v.check = (d) => { if (d === 'b1' && !v.changed.b1.includes('out.log')) { v.ver.b1 += 'x'; v.changed.b1 = ['a', 'out.log']; } return { code: 0 }; };
  await v.hand('b1', 'v1', ['a']); await v.review('b1', 1);
  await v.call('o', 'give_file', { task: '2', files: ['out.log'] });
  await v.hand('b1', 'v2', ['a', 'out.log']);
  has(await v.get('b1'), 'out.log: it belongs to task 2');
});

test('a folder that cannot be used again: that builder leaves, and a new one opens for the task', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b', ['1'])]);
  /* it wrote something after its work was merged */
  const real = w.P.desktop.helm.teamNext; w.P.desktop.helm.teamNext = async (...a) => { w.ver.b1 = 'later'; return real(...a); };
  await w.whole('b1', 'v1', ['a']);
  assert.equal(w.a('b1').gone, true);
  assert.deepEqual([w.a('b2').task, step(w, 'b2')], ['2', 'Building']);
});

test('an early error of a merge: the undo after it takes no earlier work out', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  await w.whole('b1', 'v1', ['a']);
  w.early = 'Another git call is at work.';
  await w.whole('b2', 'v2', ['b']);
  assert.deepEqual([w.st('2'), w.E.TT.short, !!w.m.now.a, !!w.m.now.b], ['done', undefined, true, true]);
});

/* ---- review 2 ---- */
test('a question that comes after the third reminder, into a call that waits, is not forgotten', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  w.E.ttStop(w.a('b1')); await w.rest(); await w.get('o');
  /* it puts the held task off until it waits, and the user was called about that */
  for (let i = 0; i < 4; i++) await w.get('o');
  assert.deepEqual([w.a('o').t.tmHold?.tool, w.notes.length], ['get_work', 1]);
  await w.get('b2'); await w.call('b2', 'ask_opener', { question: 'Which?' });
  has(w.a('o').t.said.at(-1).text, 'Which?');
  for (let i = 0; i < 3; i++) has(await w.get('o'), 'First answer', 'q1', 'Which?');
  assert.equal(await w.get('o'), '');
  assert.equal(w.notes.length, 2, 'the user is called about this one too');
});

test("a file that an earlier task changed too, put back to that task's version, needs a reason", async () => {
  const w = await world().start([task('1', 's'), task('2', 's', ['1'])]);
  await w.whole('b1', 'v1', ['s']);
  let bad = 1; w.check = (d) => (d === 'm' && bad-- > 0 ? { code: 1, out: 'red' } : { code: 0 });
  await w.whole('b1', 'v2', ['s']);
  assert.equal(w.m.now.s, 'b1@v2');
  /* still different from the start, so only what this merge brought in can show it */
  w.m.now.s = 'b1@v1';
  await w.get('g1'); await w.call('g1', 'finish_work', { result: 'x', left_out: [] });
  assert.equal(w.st('2'), 'now');
  has(await w.get('g1'), 'not in the result', '- s');
  await w.call('g1', 'finish_work', { result: 'x', left_out: [{ file: 's', reason: 'It broke the build' }] });
  assert.equal(w.st('2'), 'done');
});

/* ---- waiting for the user ---- */
const click = { isTrusted: true };
const mock = (w, id, ...files) => { for (const f of files) (w.mocks[id] ??= []).push({ f: 'mockups/' + f, t: ++w.clock }); };
const texts = (w, id) => w.a(id).box.map((m) => m.text).join('|');
const answer = async (w, id, x, e = click) => { w.clock += 1000; const r = w.E.ttAnswer(e, id, x); await w.rest(); return r; };
const tick = async (w, n) => { for (let i = 0; i < n; i++) w.E.ttTick(); await w.rest(); };
const two = (o) => world().start([task('1', 'a'), task('2', 'b')], o);

test('an agent that asks the user is held while another one is merged; both notices; only a trusted click answers', async () => {
  const w = await two();
  await w.get('b1'); await w.get('o');
  assert.equal((await w.call('b1', 'ask_user', { question: 'Which color?', choices: ['Red', ' Blue ', 7, ''] })).text, '');
  assert.equal(step(w, 'b1'), 'Waits for you');
  /* the orchestrator waited in its call, and hears of it at once */
  has(w.a('o').t.said.at(-1).text, 'Builder 1 (b1) waits for the user', 'Which color?');
  assert.deepEqual(w.cards.map((c) => [c.t === w.a('b1').t, c.who, c.text, c.choices]), [[true, 'Builder 1 (b1)', 'Which color?', ['Red', 'Blue', '7']]]);
  assert.equal(w.notes.length, 1);
  await w.whole('b2', 'v2', ['b']);
  assert.deepEqual([w.st('2'), w.st('1'), step(w, 'b1')], ['done', 'now', 'Waits for you']);
  await w.get('o'); assert.equal(await w.get('o'), '');
  const id = w.E.TT.asks.find((q) => q.to === 'user').id;
  for (const e of [null, {}, { isTrusted: false }, { isTrusted: 1 }]) assert.equal(await answer(w, id, { pick: 0 }, e), false);
  assert.equal(await answer(w, 'q99', { pick: 0 }), false);
  assert.equal(await answer(w, id, { pick: 5 }), false);
  assert.equal(step(w, 'b1'), 'Waits for you');
  assert.equal(await answer(w, id, { pick: 1 }), true);
  has(w.a('b1').t.said.at(-1).text, 'The user answers', 'Which color?', 'Blue');
  assert.equal(step(w, 'b1'), 'Building');
  has(w.a('o').t.said.at(-1).text, 'The user answered Builder 1 (b1)', 'Blue');
  assert.deepEqual([w.cards.length, await answer(w, id, { pick: 0 })], [0, false]);
  /* nothing of it is in the log */
  assert.ok(!/color|Blue|Red/.test(JSON.stringify(w.logs)));
});

test("a reviewer's question is told to its builder and the orchestrator, a git reviewer's once to the orchestrator", async () => {
  const w = world(); w.clash.b2 = ['c.txt'];
  await w.start([task('1', 'a'), task('2', 'b')]);
  await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  await w.get('r1');
  await w.call('r1', 'ask_user', { question: 'Is this right?', choices: [] });
  for (const id of ['b1', 'o']) has(texts(w, id), 'Reviewer 1 (r1) waits for the user', 'Is this right?');
  await answer(w, 'q1', { text: 'Yes' });
  for (const id of ['b1', 'o']) has(texts(w, id), 'The user answered Reviewer 1 (r1)', 'Yes');
  await w.get('b1');
  await w.call('r1', 'finish_work', { result: 'ok', problems: 0, still: 0 });
  await w.whole('b2', 'v2', ['b']);
  await w.get('o'); await w.get('g1');
  await w.call('g1', 'ask_user', { question: 'Which side?', choices: ['Left'] });
  assert.equal(w.a('o').box.filter((m) => m.text.includes('waits for the user')).length, 1);
  await answer(w, 'q2', { pick: 0 });
  assert.equal(w.a('o').box.filter((m) => m.text.includes('The user answered')).length, 1);
  assert.equal(step(w, 'g1'), 'Solving a clash');
});

test('a mockup without a question: every call waits until the user chose, and nothing is handed in', async () => {
  const w = await two();
  await w.get('b1'); w.ver.b1 = 'v1'; w.changed.b1 = ['a'];
  mock(w, 'b1', 'x.html', 'y.html');
  const checks = w.checks.length;
  assert.equal((await w.call('b1', 'finish_work', { result: 'Did it' })).text, '');
  assert.deepEqual([step(w, 'b1'), w.checks.length, w.a('b1').step], ['Waits for you', checks, 'building']);
  const c = w.cards[0];
  assert.deepEqual(c.choices, ['mockups/x.html', 'mockups/y.html', 'Something else']);
  has(texts(w, 'o'), 'Builder 1 (b1) waits for the user', '2 mockups');
  assert.deepEqual([w.copied, w.shown], [['mockups/T1/x.html', 'mockups/T1/y.html'], ['C:/p/mockups/T1/x.html']]);
  assert.deepEqual(w.E.TT.asks[0].files[0], { file: 'mockups/x.html', at: 'mockups/T1/x.html' });
  /* it gives up, and tries every other way */
  const b = w.a('b1'), h = b.t.tmHold.n; b.t.tmHold = null; w.E.ttOff(b, h);
  for (const [tool, x] of [['get_work'], ['ask_opener', { question: 'May I go on?' }], ['finish_work', { result: 'x' }]]) assert.equal((await w.call('b1', tool, x)).text, '', tool);
  assert.deepEqual([w.E.TT.asks.length, w.cards.length, w.checks.length], [1, 1, checks]);
  assert.ok(!texts(w, 'o').includes('May I go on'));
  w.clock += 1000; assert.equal(c.f(click, { pick: 1 }), true); await w.rest();
  has(b.t.said.at(-1).text, 'mockups/y.html', 'finish_work was not carried out');
  /* chosen now, so it can hand in */
  assert.equal((await w.call('b1', 'finish_work', { result: 'x' })).error, false);
  assert.equal(step(w, 'b1'), 'In review, round 1 of 3');
});

test('ask_user takes the new mockups along; what is saved after it is asked about again', async () => {
  const w = await two();
  await w.get('b1'); mock(w, 'b1', 'x.html');
  await w.call('b1', 'ask_user', { question: 'Like this?', choices: ['Yes', 'No'] });
  assert.deepEqual([w.E.TT.asks.length, w.E.TT.asks[0].files.map((f) => f.at), w.cards[0].choices], [1, ['mockups/T1/x.html'], ['Yes', 'No']]);
  has(texts(w, 'o'), 'Like this?', '1 mockup');
  await answer(w, 'q1', { pick: 1 });
  assert.notEqual((await w.call('b1', 'get_work')).text, '');
  assert.equal(w.E.TT.asks.length, 1);
  mock(w, 'b1', 'x.html');
  assert.equal((await w.call('b1', 'get_work')).text, '');
  assert.equal(TMR.asks(w.E.TT)[0].kind, 'mockups');
  await answer(w, TMR.asks(w.E.TT)[0].id, { pick: 0 });
  /* an empty question covers nothing */
  mock(w, 'b1', 'z.html');
  assert.equal((await w.call('b1', 'ask_user', { question: ' ', choices: [] })).error, true);
  assert.equal((await w.call('b1', 'finish_work', { result: 'x' })).text, '');
  has(w.cards[0].choices.join(), 'z.html');
});

test('a question that cannot be shown with its mockups is asked all the same, and a folder that cannot be read holds nobody', async () => {
  const w = await two(); w.noCopy = true;
  await w.get('b1'); mock(w, 'b1', 'x.html');
  await w.call('b1', 'get_work');
  assert.deepEqual([w.E.TT.asks[0].files, w.cards.length, w.shown], [[{ file: 'mockups/x.html', at: '' }], 1, []]);
  await w.get('b2'); w.noLook = true; mock(w, 'b2', 'y.html');
  has((await w.call('b2', 'get_work')).text, 'finish_work');
  /* the next call looks from the same moment */
  w.noLook = w.noCopy = false;
  assert.equal((await w.call('b2', 'get_work')).text, '');
});

test('the mockups of others that come with the next task are not its own', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b', ['1'])]);
  w.others = 'mockups/other.html';
  await w.whole('b1', 'v1', ['a']);
  has(await w.get('b1'), 'new one', 'Do 2');
  assert.equal(w.E.TT.asks.length, 0);
  mock(w, 'b1', 'mine.html');
  await w.call('b1', 'get_work');
  assert.deepEqual(w.E.TT.asks[0].files.map((f) => f.file), ['mockups/mine.html']);
});

test('a message that comes while Helm looks for mockups does not slip past', async () => {
  const w = await two(); await w.get('b1');
  mock(w, 'b1', 'x.html');
  const b = w.a('b1'), g = hold(w, 'teamMockups'); b.t.tmHold = { n: 800, tool: 'get_work' };
  w.E.ttCall(b, 'get_work', {}); await spin(() => g.in);
  w.E.ttSend(b, { kind: 'work', from: '', text: 'Go on' });
  assert.ok(b.t.tmHold, 'its call still waits');
  g.go(); await w.rest();
  assert.equal(step(w, 'b1'), 'Waits for you');
  w.E.ttSend(b, { kind: 'work', from: '', text: 'And on' }); await w.rest();
  assert.equal(b.t.tmHold.n, 800);
  await answer(w, 'q1', { pick: 0 });
  has(await w.get('b1'), 'Go on', 'And on');
  /* a call that was given up meanwhile asks nothing */
  mock(w, 'b1', 'y.html');
  const k = hold(w, 'teamMockups'); b.t.tmHold = { n: 801, tool: 'get_work' };
  w.E.ttCall(b, 'get_work', {}); await spin(() => k.in); b.t.tmHold = null; w.E.ttOff(b, 801); k.go(); await w.rest();
  assert.equal(TMR.asks(w.E.TT).length, 0);
});

test('a held agent is never reminded, reopened or counted as stuck, however long it takes', async () => {
  const w = await two();
  await w.get('b1'); await w.call('b1', 'ask_user', { question: 'Which?', choices: ['A'] });
  const b = w.a('b1'), t = b.t, notes = w.notes.length, opened = w.opened.length;
  /* the b2 and o of this test wait in calls */
  await w.get('o'); w.a('o').t.tmHold ??= { n: 990, tool: 'get_work' }; w.a('b2').t.tmHold = { n: 991, tool: 'x' };
  await tick(w, 500);
  /* the program gave its call up, its turn ended, and even the program itself */
  const n = t.tmHold.n; t.tmHold = null; w.E.ttOff(b, n); t.stopped = true;
  await tick(w, 500);
  t.ag = { st: 'ended' };
  await tick(w, 500);
  assert.deepEqual([w.typed.length, w.notes.length, w.opened.length, b.opens, b.told, step(w, 'b1')], [0, notes, opened, 0, 0, 'Waits for you']);
  /* its window is gone: the question stays, in the orchestrator's window, and nobody opens it before the answer */
  w.E.ttWindowGone(b); await w.rest(); await tick(w, 50);
  assert.deepEqual([w.opened.length, b.opens, b.t, step(w, 'b1'), w.cards.map((c) => c.t === w.a('o').t)], [opened, 0, null, 'Waits for you', [true]]);
  await answer(w, 'q1', { pick: 0 });
  assert.deepEqual([w.opened.length, b.opens, w.cards.length], [opened + 1, 0, 0]);
  has(await w.get('b1'), 'opened again', 'Do 1', 'The user answers', 'A');
});

test('an answer to a call that was given up waits in the box, and the agent is told to fetch it', async () => {
  const w = await two();
  await w.get('b1'); await w.call('b1', 'ask_user', { question: 'Which?', choices: ['A'] });
  const b = w.a('b1'), n = b.t.tmHold.n; b.t.tmHold = null; w.E.ttOff(b, n); b.t.stopped = true;
  await tick(w, 40);
  await answer(w, 'q1', { pick: 0 });
  has(texts(w, 'b1'), 'A');
  await tick(w, 14); assert.equal(w.typed.length, 0);
  await tick(w, 2); has(w.typed[0][1], 'get_work');
});

test("the orchestrator asks before its plan; a builder's question to it waits until the user answered", async () => {
  const w = await world().start(null);
  await w.call('o', 'ask_user', { question: 'Paid or free?', choices: ['Free'] });
  assert.equal(step(w, 'o'), 'Waits for you');
  await tick(w, 200);
  assert.deepEqual([w.typed.length, w.notes.length, w.E.TT.agents.length], [0, 1, 1]);
  await answer(w, 'q1', { pick: 0 });
  await w.call('o', 'set_plan', { tasks: [task('1', 'a'), task('2', 'b')] });
  await w.call('o', 'ask_user', { question: 'Which name?', choices: [] });
  await w.get('b1'); await w.call('b1', 'ask_opener', { question: 'Tabs?' });
  assert.equal(w.a('o').t.tmHold.tool, 'ask_user');
  await answer(w, TMR.asks(w.E.TT)[0].id, { text: 'Helm' });
  has(w.a('o').t.said.at(-1).text, 'Helm');
  has(await w.get('o'), 'Tabs?');
});

test("a question of an agent's own program counts the same: told, listed, answered through the cockpit", async () => {
  const w = await two(); await w.get('b1'); await w.get('o');
  const t = w.a('b1').t, menu = (key, q) => { t.ag = { st: 'waiting', askKey: key, ask: { kind: 'permission', menu: true, q, opts: [{ k: '1', label: 'Yes' }, { k: '2', label: 'No' }] } }; };
  menu('k1', 'Run npm test?'); await tick(w, 1);
  assert.equal(step(w, 'b1'), 'Waits for you');
  const [q] = TMR.asks(w.E.TT);
  assert.deepEqual([q.kind, q.text, q.choices, q.own], ['program', 'Run npm test?', ['Yes', 'No'], false]);
  /* it is in its own window already. The orchestrator waited in its call, and hears of it at once, and only once */
  assert.equal(w.cards.length, 0);
  assert.equal(w.a('o').t.tmHold, null);
  has(w.a('o').t.said.at(-1).text, 'Builder 1 (b1) waits for the user', 'Run npm test?');
  await w.get('o'); await tick(w, 3); assert.equal(w.a('o').t.tmHold.tool, 'get_work');
  assert.equal(await answer(w, q.id, { pick: 1 }, { isTrusted: false }), false);
  assert.equal(await answer(w, q.id, { pick: 1 }), true);
  assert.deepEqual([w.typed, step(w, 'b1')], [[['maker', '2']], 'Building']);
  has(w.a('o').t.said.at(-1).text, 'Builder 1 (b1)', 'The user answered', 'No');
  await w.get('o');
  /* another question right after it, answered in the window itself */
  menu('k2', 'Run rm?'); await tick(w, 1); menu('k3', 'Run ls?'); await tick(w, 1);
  assert.deepEqual(TMR.asks(w.E.TT).map((x) => x.text), ['Run ls?']);
  assert.equal(await answer(w, q.id, { pick: 0 }), false);
  t.ag = { st: 'working' }; await tick(w, 1);
  assert.deepEqual([TMR.asks(w.E.TT).length, step(w, 'b1')], [0, 'Building']);
  has(w.a('o').t.said.at(-1).text + texts(w, 'o'), 'goes on');
  /* a program Helm cannot read (Codex): only that it waits. Its calls are not held by it */
  t.ag = null; t.aiSt = 'waiting'; await tick(w, 1);
  assert.deepEqual([TMR.asks(w.E.TT)[0].choices, TMR.asks(w.E.TT)[0].own, step(w, 'b1')], [[], false, 'Waits for you']);
  assert.equal(await answer(w, TMR.asks(w.E.TT)[0].id, { text: 'yes' }), false);
  t.aiSt = 'working';
  assert.equal((await w.call('b1', 'finish_work', { result: 'x' })).error, false);
  assert.equal(TMR.asks(w.E.TT).length, 0);
  assert.ok(!/npm test|Run rm/.test(JSON.stringify(w.logs)));
});

test('stop, close and a window the user closed take the questions along', async () => {
  const ask = async () => { const w = await two(); await w.get('b1'); await w.call('b1', 'ask_user', { question: 'Which?', choices: ['A'] }); await w.get('o'); await w.get('o'); return w; };
  { const w = await ask(); w.E.ttStop(w.a('b1')); await w.rest();
    assert.deepEqual([TMR.asks(w.E.TT).length, w.cards.length, step(w, 'b1')], [0, 0, 'Stopped']); has(w.a('o').t.said.at(-1).text, 'is gone');
    assert.equal(await answer(w, 'q1', { pick: 0 }), false); }
  { const w = await ask(); w.E.ttStop(); await w.rest();
    assert.deepEqual([TMR.asks(w.E.TT).length, w.cards.length], [0, 0]); assert.equal(await answer(w, 'q1', { pick: 0 }), false); }
  { const w = await ask(); await w.E.ttClose(); assert.equal(w.cards.length, 0); }
  /* the orchestrator knew of a reviewer's question, and hears that it is over */
  { const w = await two(); await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
    await w.call('r1', 'ask_user', { question: 'Right?', choices: [] }); w.E.ttStop(w.a('r1')); await w.rest();
    has(texts(w, 'o'), 'Reviewer 1 (r1) does not wait for the user any more'); }
  /* the goal is met */
  { const w = await world().start([task('1', 'a')]); await w.whole('b1', 'v1', ['a']); await w.get('o');
    w.a('o').t.aiSt = 'waiting'; await tick(w, 1); assert.equal(TMR.asks(w.E.TT).length, 1);
    await w.call('o', 'goal_met', { summary: 'x' }); assert.deepEqual([w.E.TT.st, TMR.asks(w.E.TT).length], ['met', 0]); }
});

test('when every agent waits for the user the team knows, and the questions are plain data', async () => {
  const w = await two();
  await w.get('b1'); await w.get('b2'); await w.get('o');
  await w.call('b1', 'ask_user', { question: 'A?', choices: ['x'] }); await w.get('o'); await tick(w, 1);
  assert.equal(w.E.TT.allWait, false);
  mock(w, 'b2', 'x.html'); await w.call('b2', 'get_work'); await w.get('o'); await tick(w, 1);
  assert.equal(w.a('o').t.tmHold.tool, 'get_work');
  assert.equal(w.E.TT.allWait, true);
  assert.deepEqual(TMR.asks(w.E.TT).map((q) => q.agent), ['b1', 'b2']);
  assert.deepEqual(JSON.parse(JSON.stringify(w.E.TT.asks)), w.E.TT.asks);
  await answer(w, 'q1', { pick: 0 }); await tick(w, 1);
  assert.equal(w.E.TT.allWait, false);
  /* everyone waits, but Helm checks a merge */
  const v = await two(), exec = v.P.shipGit.exec, g = {}, p = new Promise((r) => (g.go = r));
  v.P.shipGit.exec = async (dir, cmd) => { if (dir.endsWith('/m')) { g.in = true; await p; } return exec(dir, cmd); };
  await v.hand('b1', 'v1', ['a']); v.review('b1'); await spin(() => g.in);
  await v.get('b1'); await v.get('o'); await v.get('o'); await v.get('b2'); await v.call('b2', 'ask_user', { question: 'A?', choices: [] }); await v.get('o');
  assert.equal(v.a('o').t.tmHold.tool, 'get_work'); assert.ok(v.a('b1').t.tmHold);
  await tick(v, 1); assert.equal(v.E.TT.allWait, false); g.go(); await v.rest();
});

test('the same call once more, while the first one seems to wait for the user, takes its place; another one does not', async () => {
  const w = await two(); await w.get('b1'); await w.get('b2');
  await w.call('b1', 'ask_user', { question: 'Which?', choices: [] });
  const b = w.a('b1');
  assert.equal(w.E.ttAgain(b, 'ask_user', { question: ' Which? ' }), true);
  for (const [tool, x] of [['ask_user', { question: 'What?' }], ['ask_opener', { question: 'Which?' }], ['finish_work', {}]]) assert.equal(w.E.ttAgain(b, tool, x), false, tool);
  mock(w, 'b2', 'x.html'); await w.call('b2', 'finish_work', { result: 'x' });
  assert.equal(w.E.ttAgain(w.a('b2'), 'finish_work', {}), true);
  assert.equal(w.E.ttAgain(w.a('b2'), 'open_reviewers', {}), false);
  await answer(w, TMR.asks(w.E.TT)[1].id, { pick: 0 });
  w.a('b2').t.tmHold = { n: 999, tool: 'finish_work' };
  assert.equal(w.E.ttAgain(w.a('b2'), 'finish_work', {}), false);
});

test('a second round of mockups with the same question: the user is asked again, and so is one who asks without mockups', async () => {
  const w = await two(); await w.get('b1'); mock(w, 'b1', 'x.html');
  const q = { question: 'Which one?', choices: ['The first'] };
  await w.call('b1', 'ask_user', q); await answer(w, 'q1', { text: 'none, make it rounder' });
  mock(w, 'b1', 'y.html');
  assert.equal((await w.call('b1', 'ask_user', q)).text, '');
  assert.deepEqual(TMR.asks(w.E.TT).map((a) => [a.id, a.files.map((f) => f.file)]), [['q2', [['mockups/y.html']].flat()]]);
  assert.equal(w.cards.length, 1);
  await answer(w, 'q2', { pick: 0 });
  await w.get('o'); await w.call('o', 'ask_user', { question: 'Shall I go on?', choices: ['Yes'] }); await answer(w, 'q3', { pick: 0 });
  assert.equal((await w.call('o', 'ask_user', { question: 'Shall I go on?', choices: ['Yes'] })).text, '');
  assert.deepEqual(TMR.asks(w.E.TT).map((a) => a.agent), ['o']);
});

test('the answer of a call that was given up, told late, goes to the call that asks again, and the card goes', async () => {
  const w = await two(); await w.get('b1');
  await w.call('b1', 'ask_user', { question: 'Which?', choices: ['A'] });
  const b = w.a('b1'), n = b.t.tmHold.n; await answer(w, 'q1', { pick: 0 });
  await w.call('b1', 'ask_user', { question: 'Which?', choices: ['A'] });
  assert.deepEqual([w.cards.length, step(w, 'b1')], [1, 'Waits for you']);
  await w.get('o'); await w.get('o');
  w.E.ttOff(b, n); await w.rest();
  assert.equal(b.t.tmHold, null); has(b.t.said.at(-1).text, 'The answer:\nA');
  assert.deepEqual([w.cards.length, step(w, 'b1')], [0, 'Building']);
  has(w.a('o').t.said.at(-1).text, 'Builder 1 (b1) does not wait for the user any more');
});

test('a builder whose work is being merged stays until that is done', async () => {
  const w = await two(); await w.hand('b1', 'v1', ['a']);
  const real = w.P.desktop.helm.teamMerge, g = {}, p = new Promise((r) => (g.go = r)); let n = 0;
  w.P.desktop.helm.teamMerge = async (...a) => { const r = await real(...a); if (++n === 2) { g.in = true; await p; } return r; };
  w.review('b1'); await spin(() => g.in); w.E.ttTick();
  assert.deepEqual([w.a('b1').step, !!w.a('b1').gone], ['merged', false]);
  g.go(); await w.rest(); assert.equal(w.a('b1').gone, true);
});

/* b1's work is in review, b1 asked the user, and the reviewer approves */
const asked = async (tasks = [task('1', 'a'), task('2', 'b')], o) => {
  const w = await world().start(tasks, o);
  await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  await w.call('b1', 'ask_user', { question: 'Blue or red?', choices: ['Blue', 'Red'] });
  await w.review('b1');
  return w;
};
const merges = (w, id) => w.calls.filter((c) => c.startsWith('merge ') && c.endsWith(id)).length;

test('approved work of a builder that waits for the user is not merged before the answer, and others are', async () => {
  const w = await asked();
  assert.deepEqual([w.st('1'), merges(w, 'b1'), step(w, 'b1')], ['now', 0, 'Waits for you']);
  await w.whole('b2', 'v2', ['b']); await tick(w, 5);
  assert.deepEqual([w.st('2'), w.st('1'), merges(w, 'b1'), TMR.asks(w.E.TT).length], ['done', 'now', 0, 1]);
  /* the answer changes nothing: its next call after it read that says so */
  await answer(w, 'q1', { pick: 0 }); await tick(w, 5);
  assert.equal(merges(w, 'b1'), 0);
  has(await w.get('b1'), 'approved', 'finish_work', 'get_work');
  await tick(w, 5); assert.equal(w.st('1'), 'now');
  await w.get('b1');
  assert.equal(w.st('1'), 'done');
});

test('a second question while the work is approved: the builder hears of the approval once, after the answer', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  await w.call('b1', 'ask_user', { question: 'Blue?', choices: ['Yes'] }); await answer(w, 'q1', { pick: 0 });
  await w.call('b1', 'ask_user', { question: 'Red?', choices: ['Yes'] });
  await w.review('b1');
  assert.ok(!texts(w, 'b1').includes('approved'));
  await answer(w, 'q2', { pick: 0 });
  assert.equal(texts(w, 'b1').split('approved').length, 2);
  await w.get('b1'); await w.get('b1'); assert.equal(w.st('1'), 'done');
});

test('the answer changes approved work: it is handed in, checked and reviewed again', async () => {
  const w = await asked();
  await answer(w, 'q1', { pick: 1 }); await w.get('b1');
  const r = await w.hand('b1', 'v2', ['a']); assert.equal(r.error, false, r.text);
  assert.deepEqual([w.a('b1').step, w.E.TT.queue.length, merges(w, 'b1')], ['review', 0, 0]);
  await w.review('b1');
  assert.deepEqual([w.st('1'), merges(w, 'b1') > 0], ['done', true]);
});

test('answered while the review still runs: the builder is asked before its work is merged, and reminded when it is silent', async () => {
  const w = await world().start([task('1', 'a'), task('2', 'b')]);
  await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  await w.call('b1', 'ask_user', { question: 'Blue or red?', choices: ['Blue', 'Red'] });
  await answer(w, 'q1', { pick: 1 }); await w.get('b1');
  await w.review('b1');
  has(w.a('b1').t.said.at(-1).text, 'approved', 'finish_work');
  assert.equal(merges(w, 'b1'), 0);
  w.a('b1').t.stopped = true; await tick(w, 17);
  has(w.typed.at(-1)[1], 'get_work');
  await w.get('b1'); assert.equal(w.st('1'), 'done');
  /* a round without a question is merged at once */
  await w.whole('b2', 'v2', ['b']); assert.equal(w.st('2'), 'done');
});

test('a question that comes when the merge is at the door waits outside, one that comes later keeps its builder', async () => {
  { const w = await two(); await w.hand('b1', 'v1', ['a']); const g = hold(w, 'teamSnapshot'); w.review('b1'); await spin(() => g.in);
    w.a('b1').t.tmHold = null; w.a('b1').mocks = 0; w.call('b1', 'ask_user', { question: 'A?', choices: ['x'] }); await spin(() => TMR.asks(w.E.TT).length);
    g.go(); await w.rest();
    assert.deepEqual([merges(w, 'b1'), w.st('1'), w.E.TT.job, w.E.TT.queue.length], [0, 'now', null, 1]);
    await answer(w, 'q1', { pick: 0 }); await w.get('b1'); await w.get('b1'); assert.equal(w.st('1'), 'done'); }
  /* merged with its question open: it gets no other task, and it stays until the answer */
  const w = await world().start([task('1', 'a'), task('2', 'b', ['1'])]);
  await w.hand('b1', 'v1', ['a']); const g = hold(w, 'teamMerge'); w.review('b1'); await spin(() => g.in);
  w.a('b1').t.tmHold = null; w.a('b1').mocks = 0; w.call('b1', 'ask_user', { question: 'A?', choices: ['x'] }); await spin(() => TMR.asks(w.E.TT).length);
  g.go(); await w.rest(); await tick(w, 5);
  assert.deepEqual([w.st('1'), w.st('2'), w.a('b1').task, w.E.TT.tasks[1].by], ['done', 'now', '1', 'b2']);
  assert.deepEqual([TMR.asks(w.E.TT).length, w.cards.length, step(w, 'b1')], [1, 1, 'Waits for you']);
  await w.whole('b2', 'v2', ['b']);
  assert.equal(TMR.asks(w.E.TT).length, 1);
  if (w.a('o').box.length) await w.get('o');
  has((await w.call('o', 'goal_met', { summary: 'x' })).text, 'Builder 1 (b1)', 'user');
  assert.equal(w.E.TT.st, 'run');
  await tick(w, 1); await w.get('o'); await tick(w, 1); assert.equal(w.E.TT.allWait, true);
  await answer(w, 'q1', { pick: 0 });
  assert.equal(w.a('b1').gone, true);
  if (w.a('o').box.length) await w.get('o');
  await w.call('o', 'goal_met', { summary: 'x' }); assert.equal(w.E.TT.st, 'met');
});

test('while its own program asks, approved work waits too, and goes on by itself', async () => {
  const w = await two(); await w.hand('b1', 'v1', ['a']); await w.get('b1'); await w.call('b1', 'open_reviewers', { looks_at: ['x'] });
  w.a('b1').t.aiSt = 'waiting'; await tick(w, 1); await w.review('b1');
  assert.equal(w.st('1'), 'now');
  w.a('b1').t.aiSt = 'working'; await tick(w, 1);
  assert.equal(w.st('1'), 'done');
});

test('own words never go to a menu, where Enter would take the marked choice', async () => {
  const w = await two(); await w.get('b1');
  const t = w.a('b1').t, opts = [{ k: '1', label: 'Yes' }, { k: '2', label: 'No' }], ask = (more) => { t.ag = { st: 'waiting', askKey: 'k', ask: { kind: 'permission', q: 'Run it?', opts, ...more } }; };
  ask({ menu: true }); await tick(w, 1);
  const id = TMR.asks(w.E.TT)[0].id;
  for (const x of [{ text: 'do not run it' }, { pick: 1, text: 'do not run it' }, { text: '2' }, { pick: 'length' }, { pick: 2 }, {}]) assert.equal(await answer(w, id, x), false, JSON.stringify(x));
  assert.deepEqual([w.typed, t.ag.st], [[], 'waiting']);
  w.scan = (t) => { t.ag.ask.menu = false; };
  assert.equal(await answer(w, id, { text: 'do not run it' }), false);
  w.scan = null; t.ag.ask.menu = true;
  assert.equal(await answer(w, id, { pick: 1, text: ' ' }), true);
  assert.deepEqual(w.typed, [['maker', '2']]);
  /* a question in words takes words, unless it is a menu by the time Helm reads the screen again */
  w.typed.length = 0; await tick(w, 1); ask({ kind: 'question', menu: false, opts: [] }); await tick(w, 1);
  const q = TMR.asks(w.E.TT)[0]; assert.equal(q.own, true);
  w.scan = (t) => { t.ag.ask.menu = true; t.ag.ask.opts = opts; };
  assert.equal(await answer(w, q.id, { text: 'Tabs' }), false); assert.deepEqual(w.typed, []);
  w.scan = null; t.ag.ask.menu = false;
  await w.call('o', 'ask_user', { question: 'And?', choices: ['A'] });
  assert.equal(await answer(w, q.id, { text: 'Tabs' }), true);
  /* a click right after it is for that one */
  assert.equal(w.E.ttAnswer(click, TMR.asks(w.E.TT)[0].id, { pick: 0 }), false);
  assert.deepEqual(w.typed.map((x) => x[1]), ['Tabs', '\r']);
});

test('a double click answers one question, also when the next one is drawn in its place', async () => {
  const w = await two(); await w.get('b1'); await w.get('b2');
  for (const id of ['b1', 'b2']) { await w.call(id, 'ask_user', { question: 'Which, ' + id + '?', choices: ['A', 'B'] }); w.E.ttWindowGone(w.a(id)); await w.rest(); }
  assert.deepEqual(w.cards.map((c) => c.agent), ['b1']);
  w.clock += 1000; assert.equal(w.cards[0].f({ isTrusted: true, detail: 1 }, { pick: 0 }), true);
  assert.deepEqual(w.cards.map((c) => c.agent), ['b2']);
  /* the second half of the click lands on the new card */
  assert.equal(w.cards[0].f({ isTrusted: true, detail: 1 }, { pick: 0 }), false);
  assert.equal(w.E.ttAnswer({ isTrusted: true, detail: 1 }, 'q2', { pick: 0 }), false);
  w.clock += 1000; assert.equal(w.cards[0].f({ isTrusted: true, detail: 2 }, { pick: 0 }), false);
  assert.equal(w.E.ttAnswer({ isTrusted: true, detail: 2 }, 'q2', { pick: 0 }), false);
  assert.equal(w.cards[0].f({ isTrusted: true, detail: 1 }, { pick: 1 }), true); await w.rest();
  assert.equal(w.cards.length, 0);
  /* a card that took the place of one that went without an answer */
  const v = await two(); await v.get('b1'); await v.get('b2');
  for (const id of ['b1', 'b2']) { await v.call(id, 'ask_user', { question: 'Which, ' + id + '?', choices: ['A'] }); v.E.ttWindowGone(v.a(id)); await v.rest(); }
  v.clock += 1000; v.E.ttStop(v.a('b1')); await v.rest();
  assert.equal(v.cards[0].agent, 'b2');
  assert.equal(v.cards[0].f(click, { pick: 0 }), false);
  v.clock += 1000; assert.equal(v.cards[0].f(click, { pick: 0 }), true);
});

/* every task is merged, b1 asked the user while its merge ran, and the orchestrator, refused with goal_met, waits */
const blocked = async (tasks = [task('1', 'a')]) => {
  const w = await world().start(tasks);
  await w.hand('b1', 'v1', ['a']); const g = hold(w, 'teamMerge'); w.review('b1'); await spin(() => g.in);
  w.a('b1').t.tmHold = null; w.a('b1').mocks = 0; w.call('b1', 'ask_user', { question: 'A?', choices: ['x', 'y'] }); await spin(() => TMR.asks(w.E.TT).length);
  g.go(); await w.rest();
  if (tasks.length > 1) return w;
  await w.get('o'); has((await w.call('o', 'goal_met', { summary: 'x' })).text, 'still waits for an answer');
  assert.equal(await w.get('o'), ''); await tick(w, 20); assert.ok(w.a('o').t.tmHold);
  return w;
};
/* the orchestrator was woken, is told what it owes, and the goal can be met */
const goes = async (w, word) => {
  assert.equal(w.a('o').t.tmHold, null, 'its call still waits'); has(w.a('o').t.said.at(-1).text, word);
  has(await w.get('o'), 'goal_met');
  assert.equal((await w.call('o', 'goal_met', { summary: 'x' })).error, false); assert.equal(w.E.TT.st, 'met');
};

test('however a question that holds up the goal goes away, the orchestrator is woken', async () => {
  { const w = await blocked(); await answer(w, 'q1', { pick: 0 }); await goes(w, 'The user answered Builder 1 (b1)'); }
  { const w = await blocked(); w.E.ttStop(w.a('b1')); await w.rest(); await goes(w, 'does not wait for the user any more'); }
  /* the user closed its window */
  { const w = await blocked(), b = w.a('b1'); b.t.el.classList.contains = (c) => c === 'closing'; w.E.ttWindowGone(b); await w.rest(); await goes(w, 'does not wait for the user any more'); }
  /* another question took its place: that one holds it up now, and is told */
  { const w = await blocked(), b = w.a('b1'), n = b.t.tmHold.n; b.t.tmHold = null; w.E.ttOff(b, n);
    await w.call('b1', 'ask_user', { question: 'B?', choices: ['x'] }); has(w.a('o').t.said.at(-1).text, 'B?');
    has((await w.call('o', 'goal_met', { summary: 'x' })).text, 'still waits for an answer'); await w.get('o');
    w.E.ttStop(b); await w.rest(); await goes(w, 'does not wait for the user any more'); }
  /* the whole team is stopped */
  { const w = await blocked(); w.E.ttStop(); await w.rest(); assert.equal(w.a('o').t.tmHold, null); has(w.a('o').t.said.at(-1).text, 'stopped the team'); }
});

test('the question of a merged builder outlives its program, and its answer lets the goal be met', async () => {
  const w = await blocked(), opened = w.opened.length;
  w.E.ttWindowGone(w.a('b1')); await w.rest(); await tick(w, 5);
  assert.deepEqual([TMR.asks(w.E.TT).map((q) => q.id), w.cards.map((c) => c.t === w.a('o').t), step(w, 'b1')], [['q1'], [true], 'Waits for you']);
  assert.ok(w.a('o').t.tmHold);
  await answer(w, 'q1', { pick: 1 });
  /* it has nothing left to do, so no window opens for it */
  assert.deepEqual([w.a('b1').gone, w.opened.length], [true, opened]);
  await goes(w, 'The user answered Builder 1 (b1)');
  /* the same while another task still waits for one at work */
  const v = await blocked([task('1', 'a'), task('2', 'b'), task('3', 'c', ['2'])]);
  v.E.ttWindowGone(v.a('b1')); await v.rest(); const n = v.opened.length;
  await answer(v, 'q1', { pick: 0 }); await tick(v, 3);
  assert.deepEqual([v.st('3'), v.a('b1').gone, v.opened.length], ['next', true, n]);
  /* stopped after its program ended */
  const u = await blocked(); u.E.ttWindowGone(u.a('b1')); await u.rest(); u.E.ttStop(u.a('b1')); await u.rest(); await goes(u, 'does not wait for the user any more');
});
