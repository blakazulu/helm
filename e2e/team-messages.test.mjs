// Run from the repo root: node --test e2e/team-messages.test.mjs
// The messages between a team's agents: the pure box logic (TMR in page/script/323-team-rules.js), the part that hands
// them over (3241) and the lines that start the agents (136), each part run here with stand-ins for the rest of the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const part = (f) => readFileSync(new URL('../page/script/' + f, import.meta.url), 'utf8');
const TMR = new Function(part('323-team-rules.js') + ';return TMR;')();

/* o opened b1 and b2; b1 opened r1 and r2, b2 opened r3 */
const team = () => {
  const a = (id, role, opener, step) => ({ id, role, opener, step, box: [], waits: '' });
  const l = [a('o', 'orchestrator', '', 'watching'), a('b1', 'builder', 'o', 'building'), a('b2', 'builder', 'o', 'building'), a('r1', 'reviewer', 'b1', 'reading'), a('r2', 'reviewer', 'b1', 'reading'), a('r3', 'reviewer', 'b2', 'reading'), a('g1', 'git', 'o', 'solving')];
  return { S: { agents: l, asks: [] }, ...Object.fromEntries(l.map((x) => [x.id, x])) };
};
const has = (s, ...words) => { for (const w of words) assert.ok(String(s).includes(w), `"${s}" does not name ${w}`); };

test('one table maps the roles to the words of NOVA_TEAM_ROLE', () => {
  assert.deepEqual(Object.entries(TMR.ROLES).map(([k, r]) => [k, r.env]), [['orchestrator', 'lead'], ['builder', 'maker'], ['reviewer', 'checker'], ['git', 'joiner']]);
  assert.equal(TMR.roleOf('maker'), 'builder');
  /* the team of today, and a window without a role */
  for (const r of ['manager', 'builder', 'reviewer', 'helper', '', undefined]) assert.equal(TMR.roleOf(r), '');
});

test('two questions at once get their own answers', () => {
  const { S, o, b1, b2 } = team();
  assert.equal(TMR.ask(S, b1, 11, 'Which port?').to, o);
  assert.equal(TMR.ask(S, b2, 22, 'Which name?').to, o);
  assert.deepEqual([b1.waits, b2.waits], ['answer', 'answer']);
  const got = TMR.take(o, 1);
  has(got, '2 messages', 'q1', 'Builder 1 (b1)', 'Which port?', 'q2', 'Builder 2 (b2)', 'Which name?');
  const r2 = TMR.answer(S, o, 'q2', 'nova'), r1 = TMR.answer(S, o, 'q1', '5517');
  assert.deepEqual([r2.to.id, r2.n, r1.to.id, r1.n], ['b2', 22, 'b1', 11]);
  has(r2.say, 'nova', 'Which name?');
  has(r1.say, '5517', 'Which port?');
  assert.ok(!r1.say.includes('nova'));
  assert.deepEqual([b1.waits, b2.waits, b1.box.length, b2.box.length], ['', '', 0, 0]);
});
test('a question goes to the one who opened the agent', () => {
  const { S, o, b2, r3, g1 } = team();
  assert.equal(TMR.ask(S, r3, 1, 'x').to, b2);
  assert.equal(TMR.ask(S, g1, 1, 'x').to, o);
  assert.equal(TMR.ask(S, r3, 2, '').ok, false);
  assert.equal(TMR.ask(S, o, 1, 'x').ok, false);
  b2.step = 'stopped';
  assert.equal(TMR.ask(S, r3, 3, 'y').ok, false);
});
test('only the one who was asked answers, and once', () => {
  const { S, o, b1, b2 } = team();
  TMR.ask(S, b1, 1, 'x');
  assert.equal(TMR.answer(S, b2, 'q1', 'a').ok, false);
  assert.equal(TMR.answer(S, o, 'q7', 'a').ok, false);
  assert.equal(TMR.answer(S, o, 'q1', '').ok, false);
  assert.equal(TMR.answer(S, o, 'q1', 'a').ok, true);
  const again = TMR.answer(S, o, 'q1', 'b');
  assert.equal(again.ok, false);
  has(again.why, 'answered');
  assert.equal(b1.box.length, 0);
  /* a new question never gets the id of an old one */
  TMR.ask(S, b1, 2, 'y');
  assert.equal(TMR.answer(S, o, 'q2', 'c').n, 2);
});
test('an answer to a call that was given up waits in the box', () => {
  const { S, o, b1 } = team();
  TMR.ask(S, b1, 5, 'x');
  TMR.off(S, b1, 5);
  assert.equal(b1.waits, '');
  const r = TMR.answer(S, o, 'q1', 'yes');
  assert.deepEqual([r.ok, r.n], [true, null]);
  has(TMR.take(b1, 6), 'yes', 'q1');
});
test('a question that is asked again after its call was given up is the same one', () => {
  const { S, o, b1 } = team();
  TMR.ask(S, b1, 5, 'x');
  TMR.off(S, b1, 5);
  assert.equal(TMR.ask(S, b1, 6, 'x').ok, true);
  assert.equal(S.asks.length, 1);
  assert.equal(o.box.length, 1);
  assert.equal(TMR.answer(S, o, 'q1', 'yes').n, 6);
});
test('a later call of the same agent gives up the one before', () => {
  const { S, o, b1 } = team();
  TMR.ask(S, b1, 5, 'x');
  TMR.called(S, b1, 6);
  assert.equal(TMR.answer(S, o, 'q1', 'yes').n, null);
});

test('a call given up keeps the message, and it is never delivered twice', () => {
  const { S, b1 } = team();
  TMR.send(S, b1, { kind: 'work', from: '', text: 'one' });
  assert.equal(b1.box[0].st, 'waiting');
  has(TMR.take(b1, 1), 'one');
  assert.equal(TMR.take(b1, 2, true), null);
  /* the program had given up on call 1 before it got the answer */
  TMR.send(S, b1, { kind: 'work', from: '', text: 'two' });
  TMR.off(S, b1, 1);
  assert.deepEqual(b1.box.map((m) => [m.text, m.st]), [['one', 'waiting'], ['two', 'waiting']]);
  const got = TMR.take(b1, 2);
  assert.ok(got.indexOf('one') < got.indexOf('two'));
  TMR.off(S, b1, 1);
  assert.equal(b1.box.length, 0);
  assert.equal(TMR.take(b1, 3, true), null);
});
test('a call given up is told after the next call came: the message still comes back', () => {
  const { S, b1 } = team();
  TMR.send(S, b1, { kind: 'work', from: '', text: 'one' });
  TMR.take(b1, 1);
  const m = b1.out[0].l[0];
  assert.equal(m.st, 'delivered');
  TMR.called(S, b1, 2);
  assert.equal(m.st, 'read');
  TMR.off(S, b1, 1);
  has(TMR.take(b1, 2), 'one');
});
test('a direct answer that did not arrive comes back too', () => {
  const { S, o, b1 } = team();
  TMR.ask(S, b1, 5, 'x');
  assert.equal(TMR.answer(S, o, 'q1', 'yes').n, 5);
  TMR.off(S, b1, 5);
  has(TMR.take(b1, 6), 'yes');
});

test('a note wakes nobody, and comes with the next call or the next message', () => {
  const { S, o, b1 } = team();
  assert.equal(TMR.tell(S, o, 'b1', 'Use tabs').to, b1);
  assert.equal(TMR.take(b1, 1), null);
  has(TMR.take(b1, 1, true), 'Use tabs', 'Orchestrator');
  TMR.tell(S, o, 'b1', 'And no colors');
  TMR.send(S, b1, { kind: 'review', from: 'r1', text: '1 problem' });
  has(TMR.take(b1, 2), 'And no colors', '1 problem', 'Reviewer 1 (r1)');
});
test('who may tell whom', () => {
  const { S, o, b1, b2, r1, r3, g1 } = team();
  const ok = (a, id) => TMR.tell(S, a, id, 'x').ok;
  assert.deepEqual([ok(o, 'b1'), ok(o, 'g1'), ok(o, 'r3'), ok(b1, 'r1'), ok(r1, 'o'), ok(r1, '')], [true, true, true, true, true, true]);
  /* a reviewer cannot tell another reviewer, not even one of the same builder */
  assert.deepEqual([ok(r1, 'r2'), ok(r1, 'r3'), ok(r1, 'r1'), ok(b1, 'r3'), ok(b1, 'b2'), ok(r1, 'b1'), ok(g1, 'b1'), ok(o, 'zz'), ok(b1, '')], Array(9).fill(false));
  assert.equal(TMR.tell(S, o, 'b1', '').ok, false);
  has(TMR.tell(S, b1, 'r3', 'x').why, 'r1', 'r2');
  r3.step = 'stopped';
  assert.equal(ok(o, 'r3'), false);
  assert.equal(b2.box.length, 0);
});

test('finishing with an open question is refused', () => {
  const { S, o, b1, r1, r2 } = team();
  r1.step = r2.step = 'reported';
  assert.deepEqual(TMR.open(S, b1), []);
  TMR.ask(S, r1, 1, 'Is a tab fine?');
  has(TMR.open(S, b1).join(), 'q1', 'Reviewer 1 (r1)', 'Is a tab fine?');
  /* also once it was read */
  TMR.take(b1, 1);
  has(TMR.open(S, b1).join(), 'q1');
  has(TMR.open(S, r1).join(), 'q1');
  TMR.answer(S, b1, 'q1', 'yes');
  assert.deepEqual([TMR.open(S, b1), TMR.open(S, r1)], [[], []]);
  assert.equal(TMR.open(S, o).length, 3);
});
test('an agent it opened is open while it works, and so is what it did not read', () => {
  const { S, o, b1, b2, r1, r2, g1 } = team();
  assert.equal(TMR.open(S, b1).length, 2);
  r1.step = 'reported';
  r2.step = 'stopped';
  assert.deepEqual(TMR.open(S, b1), []);
  has(TMR.open(S, o).join(), 'Builder 1 (b1)', 'Builder 2 (b2)', 'Git reviewer (g1)');
  b1.step = b2.step = 'merged';
  g1.step = 'done';
  assert.deepEqual(TMR.open(S, o), []);
  TMR.tell(S, r1, '', 'The plan is wrong');
  has(TMR.open(S, o).join(), 'get_work');
  TMR.take(o, 1, true);
  assert.deepEqual(TMR.open(S, o), []);
  has(TMR.still(['a', 'b']), 'a', 'b');
});
test('an agent that is gone holds nobody up', () => {
  const { S, o, b1, r1, r2 } = team();
  TMR.ask(S, b1, 1, 'to o');
  TMR.ask(S, r1, 2, 'to b1');
  TMR.ask(S, r2, 3, 'to b1 too');
  TMR.off(S, r2, 3);
  b1.step = 'stopped';
  const back = TMR.gone(S, b1);
  /* its own question goes, those who asked it are told */
  assert.deepEqual([o.box.length, S.asks.filter((q) => q.st === 'open').length], [0, 0]);
  assert.deepEqual(back.map((r) => [r.to.id, r.n]), [['r1', 2], ['r2', null]]);
  has(back[0].say, 'Builder 1');
  has(TMR.take(r2, 4), 'Builder 1');
});

test('a program that is gone: what it never read for sure comes again, and its question stays open', () => {
  const { S, o, b1 } = team();
  TMR.send(S, b1, { kind: 'work', from: '', text: 'old' }); TMR.take(b1, 1);
  TMR.called(S, b1, 2); TMR.send(S, b1, { kind: 'work', from: '', text: 'new' }); TMR.take(b1, 2);
  TMR.called(S, b1, 3); TMR.send(S, b1, { kind: 'work', from: '', text: 'last' }); TMR.take(b1, 3);
  TMR.ask(S, b1, 4, 'x');
  TMR.lost(S, b1);
  assert.deepEqual([b1.box.map((m) => m.text), b1.out, b1.waits], [['last'], [], '']);
  assert.equal(TMR.answer(S, o, 'q1', 'yes').n, null);
  /* a closed window: nobody can tell it anything */
  b1.gone = true;
  assert.equal(TMR.tell(S, o, 'b1', 'x').ok, false);
});

test('an agent that is gone is not at work, whatever its last step was', () => {
  const { S, b1 } = team(), r = { id: 'r9', role: 'reviewer', opener: b1.id, step: 'reading', box: [], waits: '' }; S.agents.push(r);
  const named = () => TMR.open(S, b1).filter((l) => l.includes('(r9)')).length;
  assert.equal(named(), 1);
  r.gone = true;
  assert.equal(named(), 0);
});

/* part 3241 with windows that only have a call that waits */
const page = () => {
  const said = [];
  const tmSay = (t, text, error = false) => { if (!t.tmHold) return; said.push([t.id, t.tmHold.n, text, error]); t.tmHold = null; };
  const P = new Function('TMR', 'tmSay', part('3241-a-team-with-several-builders.js') + ';function ttSave(){}return{set:x=>{TT=x;},ttOf,ttSend,ttTake,ttOpen:ttStill,ttTalk,ttOff,ttGone,ttCall};')(TMR, tmSay);
  const x = team();
  for (const a of x.S.agents) a.t = { id: a.id, tmHold: null };
  P.set(x.S);
  let n = 100;
  const call = (a, tool, args = {}) => { a.t.tmHold = { n: ++n, tool }; P.ttCall(a, tool, args); return n; };
  return { ...P, ...x, said, call, last: () => said.at(-1) };
};
test('a message reaches a get_work that waits, and no other call', () => {
  const p = page();
  p.call(p.b1, 'get_work');
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'Do it' });
  assert.deepEqual(p.said, [['b1', 101, 'Do it', false]]);
  p.b1.t.tmHold = { n: 200, tool: 'finish_work' };
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'More' });
  assert.equal(p.said.length, 1);
  p.b1.t.tmHold = null;
  p.call(p.b1, 'get_work');
  assert.equal(p.last()[2], 'More');
  assert.equal(p.ttOf(p.b2.t), p.b2);
});
test('a question and its answer through the calls', () => {
  const p = page();
  p.call(p.o, 'get_work');
  const n = p.call(p.b1, 'ask_opener', { question: ' Which port? ' });
  has(p.last()[2], 'q1', 'Which port?');
  assert.equal(p.last()[0], 'o');
  p.call(p.o, 'answer', { id: 'q1', text: '5517' });
  const [mine, theirs] = p.said.slice(-2);
  assert.deepEqual([mine[0], mine[3], theirs[0], theirs[1], theirs[3]], ['o', false, 'b1', n, false]);
  has(theirs[2], '5517');
  p.call(p.o, 'answer', { id: 'q1', text: 'again' });
  assert.equal(p.last()[3], true);
});
test('an answer waits for the next get_work when the call is gone', () => {
  const p = page();
  const n = p.call(p.b1, 'ask_opener', { question: 'x' });
  p.b1.t.tmHold = null;
  p.ttOff(p.b1, n);
  p.call(p.o, 'answer', { id: 'q1', text: 'yes' });
  assert.ok(!p.said.some((s) => s[0] === 'b1'));
  p.call(p.b1, 'get_work');
  has(p.last()[2], 'yes');
  /* and when the window lost its call without a word */
  p.call(p.b1, 'ask_opener', { question: 'y' });
  p.b1.t.tmHold = null;
  p.call(p.o, 'answer', { id: 'q2', text: 'no' });
  p.call(p.b1, 'get_work');
  has(p.last()[2], 'no');
});
test('what a call given up did not get goes to the call that waits now', () => {
  const p = page();
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'Do it' });
  const n = p.call(p.b1, 'get_work');
  p.call(p.b1, 'get_work');
  assert.equal(p.said.length, 1);
  p.ttOff(p.b1, n);
  assert.deepEqual(p.last().slice(0, 3), ['b1', n + 1, 'Do it']);
});
test('finish_work and goal_met are refused with the list, else they are the engine\'s', () => {
  const p = page();
  p.b1.t.tmHold = { n: 1, tool: 'finish_work' };
  assert.equal(p.ttTalk(p.b1, 'finish_work', {}), true);
  assert.equal(p.last()[3], true);
  has(p.last()[2], 'Reviewer 1 (r1)', 'Reviewer 2 (r2)');
  p.r1.step = p.r2.step = 'reported';
  p.b1.t.tmHold = { n: 2, tool: 'finish_work' };
  assert.equal(p.ttTalk(p.b1, 'finish_work', {}), false);
  p.o.t.tmHold = { n: 3, tool: 'goal_met' };
  assert.equal(p.ttTalk(p.o, 'goal_met', {}), true);
  p.o.t.tmHold = { n: 4, tool: 'set_plan' };
  assert.equal(p.ttTalk(p.o, 'set_plan', {}), false);
});
test('a note and a stopped agent through the calls', () => {
  const p = page();
  p.call(p.o, 'get_work');
  p.call(p.r1, 'tell', { text: 'The plan is wrong' });
  assert.deepEqual([p.last()[0], p.last()[3], p.said.length], ['r1', false, 1]);
  p.call(p.r1, 'tell', { agent: 'r2', text: 'x' });
  assert.equal(p.last()[3], true);
  const n = p.call(p.r1, 'ask_opener', { question: 'x' });
  p.b1.step = 'stopped';
  p.ttGone(p.b1);
  assert.deepEqual(p.last().slice(0, 2), ['r1', n]);
});

/* parts 136 and 3241 together: the calls as team.rs hands them over */
test('tmCall: an off that comes late, and a get_work beside a question', () => {
  const said = [], x = team(), tiles = [];
  for (const a of x.S.agents) tiles.push((a.t = { aid: a.id, tmKey: 'k', tmRole: 'x', tmHold: null, el: { classList: { contains: () => false } } }));
  const desktop = { nova: { teamReply: (id, n, text, error) => { said.push([id, n, text, error]); return Promise.resolve(); } } };
  const P = new Function('TMR', 'tiles', 'desktop', 'log', 'IN_TAURI', part('136-agents-ask.js') + part('3241-a-team-with-several-builders.js') + ';function ttSave(){}return{tmCall,ttSend,set:x=>{TT=x;}};')(TMR, tiles, desktop, { debug() {}, info() {}, warn() {} }, true);
  P.set(x.S);
  const call = (id, n, tool, args, key = 'k') => P.tmCall({ id, n, key, tool, args });
  P.ttSend(x.b1, { kind: 'work', from: '', text: 'Do it' });
  call('b1', 1, 'get_work', {}, 'other');
  assert.equal(said.length, 0);
  call('b1', 1, 'get_work');
  call('b1', 2, 'get_work');
  assert.equal(said.length, 1);
  call('b1', 1, 'off');
  assert.deepEqual(said[1], ['b1', 2, 'Do it', false]);
  call('b1', 3, 'ask_opener', { question: 'x' });
  call('b1', 4, 'get_work');
  assert.deepEqual([said[2][1], said[2][3]], [3, true]);
  call('o', 5, 'answer', { id: 'q1', text: 'yes' });
  assert.deepEqual(said.at(-1).slice(0, 2), ['b1', 4]);
  has(said.at(-1)[2], 'yes');
  call('b1', 6, 'ask_opener', { question: 'z' });
  call('b1', 6, 'off');
  assert.equal(x.b1.t.tmHold, null);
  call('o', 7, 'answer', { id: 'q2', text: 'no' });
  assert.equal(x.b1.box.length, 1);
});

/* the team of three (part 324) has the same way in: what its calls ask for is done at once, but for a push and a step in the browser */
test('tmCall in a team of three: a get_work beside a push or a browser step is refused, and any other call it takes the place of hears that', async () => {
  const three = part('324-teams.js'), cut = (from, to) => three.slice(three.indexOf(from), three.indexOf(to));
  const said = [], seen = [], t = { aid: 'm', tmKey: 'k', tm: 'manager', tmRole: 'manager', tmHold: null, el: { classList: { contains: () => false } } }, desktop = { nova: { teamReply: async (id, n, text, error) => { said.push([n, text, error]); } } };
  const P = new Function('TMR', 'tiles', 'desktop', 'log', 'IN_TAURI', 'TEAM', 'seen', 'clamp', 'teamOver', 'shipOf', 'shipRun', part('136-agents-ask.js') + part('3241-a-team-with-several-builders.js') + cut('function tmMember(', '/* the builder asks the orchestrator about') + cut('async function teamPushOf(', '/* the team waits for th')
    + 'const teamPaint=()=>{};function teamShip(t,msg){TEAM.ship={st:"ask",n:t.tmHold.n,msg,top:"C:/p",branch:"main"};}function brCall(t,tool){seen.push(tool);}function teamGive(){}function tmList(l){return l||[];}return{tmCall,push:y=>teamPushOf(TEAM,t(),y,teamPaint)};function t(){return tiles[0];}')(
    TMR, [t], desktop, { debug() {}, info() {}, warn() {} }, true, { st: 'met', t: { manager: t }, plan: [], next: {} }, seen, (a, b, c) => Math.min(c, Math.max(a, b)), () => true, () => ({ steps: [], i: 0 }), async () => true);
  const call = (n, tool, args = {}) => P.tmCall({ id: 'm', n, key: 'k', tool, args }), of = (n) => said.filter((s) => s[0] === n);
  call(1, 'ship', { message: 'Add it' }); call(2, 'get_work'); assert.deepEqual(of(2), [[2, TMR.busy, true]]); await P.push(true); assert.deepEqual(of(1), [[1, 'Committed and pushed (main).', false]]);
  call(3, 'browser_open', { url: 'http://localhost:1' }); call(4, 'get_work'); assert.deepEqual([of(3), of(4), t.tmHold.n, seen], [[], [[4, TMR.busy, true]], 3, ['browser_open']]);
  /* a call whose work is done, and that waits for what comes: it ends, or a program that waits for both would stand still for a day */
  t.tmHold = { n: 5, tool: 'give_task' }; call(6, 'get_work'); assert.deepEqual([of(5).length, of(6).length], [1, 1]); has(of(5)[0][1], 'What it waited for comes there.'); has(of(6)[0][1], 'The goal is met');
  /* a get_work that waits gives way */
  t.tmHold = { n: 9, tool: 'get_work' }; call(10, 'browser_open', { url: 'http://localhost:1' }); assert.deepEqual([of(9).length, of(10), seen.length], [1, [], 2]); has(of(9)[0][1], 'get_work again'); t.tmHold = null;
  /* an answer that could not be handed over (any) waits for any message, whatever its tool was */
  t.tmHold = { n: 7, tool: 'ship', any: true }; call(8, 'get_work'); assert.notEqual(of(8)[0][1], TMR.busy);
});

test('a page the user took over in the browser and closed: the step that waited for it ends, so the agent can go on', async () => {
  const src = part('327-agents-in-the-browser.js'), said = [], t = { tmHold: { n: 1, tool: 'browser_read' } }, tab = { id: 7, url: 'http://localhost:1' }; t.brTab = tab; let go;
  const u = { tab, mine: { p: new Promise((r) => { go = r; }) } }; t.br = u;
  const brCall = new Function('t', 'said', 'tab', 'u', `const BR_ACTS=['read'],BR={tabs:[tab],wait:[]},tmLive=()=>true,tmSay=(t,s,bad)=>{said.push([t.tmHold.n,s,bad]);t.tmHold=null;},brRest=()=>{},brTools=()=>true,brSite=()=>'http://localhost:1',brMay=()=>true,brBegin=()=>u,brStepEnd=()=>{},brWhy=e=>e.message;` + src.slice(src.indexOf('async function brCall('), src.indexOf('/* may this agent use this site?')) + ';return brCall;')(t, said, tab, u);
  const done = brCall(t, 'browser_read', {}); await new Promise((r) => setImmediate(r)); assert.equal(said.length, 0); t.br = null; go(); await done;
  assert.deepEqual([said.length, said[0][2], t.tmHold], [1, true, null]); has(said[0][1], 'The user closed the page');
});

/* part 136: what starts the agents */
const start = (web = false) => new Function('TMR', 'SET', 'AIC', 'IN_TAURI', 'brTools', 'SL_SHELLS', 'shellBase', part('136-agents-ask.js') + ";TM.cfg={config:'C:/h/nova-tool.mcp',exe:'C:/h/nova.exe'};return{TM,TM_FIRST,TM_WEB,tmArgs,tmEnv,tmCall,set:f=>f};")(TMR, {}, { on: ['claude'] }, true, () => web, new Set(['pwsh']), (x) => x);
const sh = { id: 'pwsh' }, NEW = ['lead', 'maker', 'checker', 'joiner'];
test('the first texts: plain enough for every shell, with what each agent must know', () => {
  const { TM_FIRST } = start();
  for (const r of NEW) {
    const s = TM_FIRST[r];
    assert.ok(!/["$`%\r\n\u2013\u2014]/.test(s), r);
    assert.ok(s.length < 2000, r + ' ' + s.length);
    has(s, 'get_work', 'ask_user', 'after you saved mockups call ask_user', '1. ', '2. ', '3. ');
  }
  for (const r of ['maker', 'checker', 'joiner']) has(TM_FIRST[r], 'ask_opener', 'finish_work', 'stash', 'branch', 'commit', 'git status');
  has(TM_FIRST.maker, 'open_reviewers', 'own');
  has(TM_FIRST.joiner, 'left_out');
  has(TM_FIRST.lead, 'set_plan', 'answer', 'give_file', 'change_task', 'accept', 'goal_met', 'ship');
});
test('the new roles start without helper agents of their own', () => {
  const { tmArgs, tmEnv } = start();
  /* Claude Code would let a call that waits go on in the background after 2 minutes, and work on without the answer */
  for (const [r, ms] of [['maker', '0'], ['lead', '0'], ['checker', '0'], ['joiner', '0'], ['builder', undefined], ['helper', undefined]]) assert.equal(tmEnv({}, 'claude', r).CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS, ms, r);
  assert.equal(tmEnv({}, 'codex', 'maker').CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS, undefined);
  for (const r of NEW) {
    const c = tmArgs('claude', r, sh);
    assert.match(c, /^ "You are [^"]+" --mcp-config "[^"]+"/);
    assert.match(c, / --disallowedTools "Agent,Task,[^"]*Workflow[^"]*"/);
    assert.match(c, / --allowedTools mcp__nova$/);
    assert.match(tmArgs('codex', r, sh), / -c "agents\.enabled=false" -c "features\.multi_agent_v2=false"/);
    const p = JSON.parse(tmEnv({}, 'open', r).OPENCODE_CONFIG_CONTENT).permission;
    assert.deepEqual([p.task, p.subagent], ['deny', 'deny']);
    assert.equal(p.edit, r === 'lead' || r === 'checker' ? 'deny' : undefined);
    assert.equal(/--tools "Read,Grep,Glob"/.test(c), r === 'lead' || r === 'checker');
    assert.equal(/ -s read-only/.test(tmArgs('codex', r, sh)), r === 'lead' || r === 'checker');
    assert.equal(tmEnv({}, 'claude', r).NOVA_TEAM_ROLE, r);
  }
});
test('every agent of a team with several builders works without asking, and only with the switch on', () => {
  const { TM, tmArgs } = start();
  const free = / --dangerously-[a-z-]+| -a never| --auto/;
  for (const id of ['claude', 'codex', 'open']) for (const r of [...NEW, 'manager', 'builder', 'reviewer', 'helper']) for (const again of [false, true]) {
    const off = tmArgs(id, r, sh, again); assert.doesNotMatch(off, free, id + r);
    TM.free = true; const on = tmArgs(id, r, sh, again); TM.free = false;
    /* a Claude that only reads has nothing to ask about; the team of three and a helper start as ever */
    const same = !NEW.includes(r) || id === 'claude' && (r === 'lead' || r === 'checker'); assert.equal(free.test(on), !same, id + r); if (same) assert.equal(on, off);
  }
  assert.match(tmArgs('claude', 'joiner', sh, false, true), / --disallowedTools "[^"]+" --dangerously-skip-permissions --allowedTools mcp__nova$/);
  assert.match(tmArgs('codex', 'maker', sh, false, true), / -a never -s workspace-write -c "[^"]+" -c "[^"]+" "You are/);
  assert.match(tmArgs('codex', 'lead', sh, false, true), /'approve'}" -a never -s read-only -c "[^"]+" -c "[^"]+" "You are/);
  /* Codex refuses the last of these beside one of the others */
  const c = tmArgs('codex', 'checker', sh, false, true); assert.match(c, /'approve'}" --dangerously-bypass-approvals-and-sandbox -c "agents\.enabled=false" -c "features\.multi_agent_v2=false" "You are/); assert.doesNotMatch(c, / -s | -a /);
  for (const r of NEW) assert.match(tmArgs('open', r, sh, false, true), /^ --standalone --auto --prompt "You are/);
});
test('with the switch off an agent starts with the line it always had', () => {
  const { tmArgs, TM_FIRST } = start(), nova = ` -c "mcp_servers.nova={command='C:/h/nova.exe',args=['--team-tool'],env_vars=['NOVA_AGENT_ID','NOVA_AGENT_DIR','NOVA_TEAM_KEY','NOVA_TEAM_ROLE','NOVA_AGENT_TOOLS'],tool_timeout_sec=86400,default_tools_approval_mode='approve'}"`;
  assert.equal(tmArgs('claude', 'maker', sh), ` "${TM_FIRST.maker}" --mcp-config "C:/h/nova-tool.mcp" --disallowedTools "Agent,Task,Workflow,EnterWorktree,Monitor" --allowedTools mcp__nova`);
  assert.equal(tmArgs('codex', 'maker', sh), `${nova} -c "agents.enabled=false" -c "features.multi_agent_v2=false" -s workspace-write -c "sandbox_workspace_write.network_access=false" -c "sandbox_workspace_write.writable_roots=[]" "${TM_FIRST.maker}"`);
  assert.equal(tmArgs('codex', 'checker', sh), `${nova} -s read-only -c "agents.enabled=false" -c "features.multi_agent_v2=false" "${TM_FIRST.checker}"`);
});
test('while agents have the browser, the builders and reviewers of such a team are told to use it and no other one', () => {
  const on = start(true), off = start(), { TM_WEB, TM_FIRST } = on; assert.ok(!/["$`%\r\n\u2013\u2014]/.test(TM_WEB)); has(TM_WEB, 'nova browser tools', 'open no other browser');
  for (const id of ['claude', 'codex', 'open']) for (const r of [...NEW, 'manager', 'builder', 'reviewer', 'helper']) {
    const told = ['maker', 'checker', 'joiner'].includes(r); assert.equal(on.tmArgs(id, r, sh).includes(`"${TM_FIRST[r]}${told ? ' ' + TM_WEB : ''}"`), true, id + r);
    /* with the tools off, and for a session that is opened again, nothing about it */
    assert.ok(!off.tmArgs(id, r, sh).includes(TM_WEB)); assert.ok(!on.tmArgs(id, r, sh, true).includes(TM_WEB)); }
});
test('the team of today starts as it did', () => {
  const { tmArgs, tmEnv, TM_FIRST } = start();
  assert.equal(tmArgs('claude', 'builder', sh), ` "${TM_FIRST.builder}" --mcp-config "C:/h/nova-tool.mcp" --allowedTools mcp__nova`);
  assert.equal(tmArgs('claude', 'reviewer', sh), ` "${TM_FIRST.reviewer}" --mcp-config "C:/h/nova-tool.mcp" --tools "Read,Grep,Glob" --allowedTools mcp__nova`);
  assert.match(tmArgs('codex', 'manager', sh), /'approve'}" -s read-only "You are/);
  assert.equal(tmArgs('open', 'builder', sh), ` --standalone --prompt "${TM_FIRST.builder}"`);
  assert.equal(JSON.parse(tmEnv({}, 'open', 'builder').OPENCODE_CONFIG_CONTENT).permission, undefined);
  assert.deepEqual(JSON.parse(tmEnv({}, 'open', 'reviewer').OPENCODE_CONFIG_CONTENT).permission, { edit: 'deny', bash: 'deny', task: 'deny', subagent: 'deny', execute: 'deny' });
});

/* the second review of the messages */
test('a reply that is too long hands over what fits, and the rest comes with the next call', () => {
  const { S, b1, o } = team(), size = (s) => Buffer.byteLength(s), CUT = 128 * 1024;
  for (const c of ['a', 'b', 'c']) TMR.send(S, b1, { kind: 'work', from: '', text: c.repeat(60000) });
  const one = TMR.take(b1, 1);
  assert.ok(size(one) < CUT);
  has(one, 'aaaa', 'bbbb', 'get_work');
  assert.ok(!one.includes('cccc'));
  assert.deepEqual(b1.box.map((m) => [m.text[0], m.st]), [['c', 'waiting']]);
  /* given up: all of it comes back, in order */
  TMR.off(S, b1, 1);
  assert.equal(b1.box.map((m) => m.text[0]).join(''), 'abc');
  /* one message that alone is too long, in letters of three bytes, comes in parts */
  b1.box = [];
  const long = '\u05d0\u20ac'.repeat(50000);
  TMR.send(S, b1, { kind: 'work', from: '', text: long });
  let got = '', n = 1;
  while (b1.box.length) { const s = TMR.take(b1, ++n, true); assert.ok(size(s) < CUT); got += s.replace(/[^\u05d0\u20ac]/g, ''); assert.ok(n < 9); }
  assert.equal(got, long);
  /* an answer that goes straight to its call too */
  TMR.ask(S, b1, 20, 'x');
  const r = TMR.answer(S, o, 'q1', 'z'.repeat(200000));
  assert.ok(size(r.say) < CUT);
  assert.equal(b1.box.length, 1);
});
test('a part never cuts a character in two', () => {
  const { S, b1 } = team();
  TMR.send(S, b1, { kind: 'work', from: '', text: 'x' + '\u{1f600}'.repeat(60000) });
  let n = 0;
  while (b1.box.length) assert.ok(TMR.take(b1, ++n, true).isWellFormed());
  assert.ok(n > 1);
});
test('a question that is asked again after its answer came to the box gets that answer', () => {
  const { S, o, b1 } = team();
  TMR.ask(S, b1, 5, 'Which port?');
  TMR.off(S, b1, 5);
  TMR.send(S, b1, { kind: 'work', from: '', text: 'other' });
  TMR.answer(S, o, 'q1', '5517');
  o.box = [];
  const r = TMR.ask(S, b1, 6, 'Which port?');
  assert.equal(r.ok, true);
  has(r.say, '5517');
  assert.deepEqual([S.asks.length, o.box.length, b1.waits, b1.box.map((m) => m.text).join()], [1, 0, '', 'other']);
  /* that call can be given up too */
  TMR.off(S, b1, 6);
  has(TMR.take(b1, 7), '5517');
  /* read (another call came between), so asked again it is a new question */
  TMR.called(S, b1, 8);
  TMR.called(S, b1, 9);
  assert.equal(TMR.ask(S, b1, 9, 'Which port?').say, undefined);
  assert.equal(S.asks.length, 2);
  const p = page();
  const n = p.call(p.b1, 'ask_opener', { question: 'x' });
  p.b1.t.tmHold = null;
  p.ttOff(p.b1, n);
  p.call(p.o, 'answer', { id: 'q1', text: 'yes' });
  const m = p.call(p.b1, 'ask_opener', { question: 'x' });
  assert.deepEqual([p.last()[0], p.last()[1], p.last()[3]], ['b1', m, false]);
  has(p.last()[2], 'yes');
});
test('a reply that could not be handed over is tried again, and then its message goes back', async () => {
  const wait = () => new Promise((r) => setTimeout(r, 20));
  let fails = 1;
  const p = wire((id) => id === 'b1' && fails-- > 0);
  p.TM.retry = 1;
  p.call('b1', 1, 'get_work');
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'Do it' });
  await wait();
  assert.deepEqual([p.said.length, p.b1.box.length, p.b1.t.tmHold], [1, 0, null]);
  /* it fails for good. Its program still waits in that call: the next message brings both */
  fails = 3;
  p.call('b1', 2, 'get_work');
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'More' });
  await wait();
  assert.deepEqual(p.b1.box.map((m) => [m.text, m.st]), [['More', 'waiting']]);
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'And this' });
  await wait();
  has(p.of(2)[0][2], 'More', 'And this');
  /* the same in a call that is no get_work */
  p.call('b1', 3, 'ask_opener', { question: 'x' });
  fails = 3;
  p.call('o', 4, 'answer', { id: 'q1', text: 'yes' });
  await wait();
  assert.equal(p.of(3).length, 0);
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'Go on' });
  await wait();
  has(p.of(3)[0][2], 'yes', 'Go on');
});
test('a call whose off has come is never waited in again', async () => {
  const wait = () => new Promise((r) => setTimeout(r, 40));
  let broken = true;
  const p = wire(() => broken);
  p.TM.retry = 5;
  p.call('b1', 1, 'get_work');
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'Do it' });
  p.call('b1', 1, 'off');
  await wait();
  assert.equal(p.b1.t.tmHold, null);
  broken = false;
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'More' });
  assert.deepEqual([p.said.length, p.b1.box.map((m) => m.text).join()], [0, 'Do it,More']);
  /* its next call comes while the answer to the one before still fails */
  broken = true;
  p.call('b1', 2, 'get_work');
  p.call('b1', 3, 'get_work');
  broken = false;
  await wait();
  const got = p.said.filter((x) => /Do it/.test(x[2]));
  assert.equal(got.length, 1);
  assert.equal(p.b1.box.length, 0);
});
test('offs of calls before the last one bring nothing old', () => {
  const p = wire();
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'The task' });
  p.call('b1', 1, 'get_work');
  p.call('b1', 2, 'ask_opener', { question: 'x' });
  p.call('o', 3, 'answer', { id: 'q1', text: 'yes' });
  p.call('b1', 4, 'tell', {});
  p.call('b1', 5, 'get_work');
  for (const n of [1, 2]) p.call('b1', n, 'off');
  assert.deepEqual([p.of(5).length, p.b1.box.length, p.b1.t.tmHold.n], [0, 0, 5]);
  p.ttSend(p.b1, { kind: 'work', from: '', text: 'New' });
  assert.equal(p.of(5)[0][2], 'New');
});

/* how OpenCode reads a rule for a command (its docs, Permissions): * is any text, ? is one character, " *" at the end also
   nothing, and the last rule that fits wins. Undefined: no rule of ours, so --auto or the user decides */
const opencode = (rules, cmd) => {
  let is;
  for (const [p, effect] of Object.entries(rules)) {
    let r = p.replaceAll('\\', '/').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    if (r.endsWith(' .*')) r = r.slice(0, -3) + '( .*)?';
    if (new RegExp('^' + r + '$', 'si').test(cmd.replaceAll('\\', '/'))) is = effect;
  }
  return is;
};
test('OpenCode refuses the git writes of a builder and a git reviewer, also when it does not ask', () => {
  const { TM, tmEnv } = start();
  for (const free of [false, true]) for (const r of ['maker', 'joiner']) {
    TM.free = free;
    const text = tmEnv({}, 'open', r).OPENCODE_CONFIG_CONTENT, c = JSON.parse(text), rules = c.permission.bash;
    /* a variable of a Windows process has 32,767 characters at most */
    assert.ok(text.length < 24000, String(text.length));
    /* the rules of an agent come after all others, so the user's own for build cannot win */
    assert.deepEqual(c.agent.build.permission, c.permission);
    for (const x of ['git push', 'git push origin main', 'git commit -m x', 'git -C ../a push', 'git -c a.b=c commit -m x', 'git --no-pager push', '"C:\\Program Files\\Git\\bin\\git.exe" push', 'git.exe push', '& "git" push', 'bash -c "git push"', "bash -c 'git stash'", 'FOO=1 git push', 'git -c alias.p=push p',
      'git stash', 'git stash -u', 'git stash pop', 'git stash drop', 'git -C x stash', 'git branch new', 'git branch -D old', 'git branch -m a b', 'git tag v1', 'git tag -d v1', 'git worktree add ../x', 'git worktree remove x', 'git config user.name x', 'git config --global a.b c', 'git remote add x y', 'git checkout main', 'git checkout -b new', 'git switch -c new', 'git merge main', 'git merge', 'git rebase main', 'git cherry-pick a', 'git revert HEAD', 'git pull', 'git fetch', 'git reflog expire --all', 'git gc', 'git update-ref a b', 'git symbolic-ref HEAD refs/heads/x', 'git notes add -m x', 'git submodule update --init', 'git sparse-checkout set x', 'git lfs install', 'git send-pack x', 'gh pr checkout 1', 'gh pr create', '$(which git) stash'])
      assert.equal(opencode(rules, x), 'deny', x);
    for (const x of ['git status', 'git diff', 'git diff src/push.ts', 'git log --oneline -5', 'git show HEAD:a.ts', 'git merge-base a b', 'git stash list', 'git stash show -p', 'git branch', 'git branch -a', 'git branch --show-current', 'git branch --list x', 'git tag', 'git tag -l v1', 'git worktree list', 'git config --get user.name', 'git config --list', 'git remote -v', 'git checkout -- a.ts', 'git checkout HEAD -- a.ts', 'git checkout .', 'git restore a.ts', 'git add a.ts', 'git blame a.ts', 'npm test', 'git submodule status', 'git reflog'])
      assert.notEqual(opencode(rules, x), 'deny', x);
    /* nothing is let through that the user's own rules would ask about, but reading git */
    for (const [p, effect] of Object.entries(rules)) assert.ok(effect === 'deny' || effect === 'allow' && /^git (?:stash|branch|tag|worktree|config|remote|notes|symbolic-ref|checkout|submodule|sparse-checkout|lfs)\b/.test(p), p);
  }
});
test('Codex keeps a builder and a git reviewer in its sandbox, whether it asks or not', () => {
  const { tmArgs } = start();
  for (const r of ['maker', 'joiner']) for (const free of [false, true]) {
    const c = tmArgs('codex', r, sh, false, free);
    assert.equal(c.split(' -s ').length, 2, c);
    assert.match(c, / -s workspace-write -c "sandbox_workspace_write\.network_access=false" -c "sandbox_workspace_write\.writable_roots=\[\]" "You are/);
    assert.equal(/ -a never/.test(c), free);
  }
  for (const r of ['builder', 'helper']) assert.doesNotMatch(tmArgs('codex', r, sh), / -s /);
});

/* part 440: the settings a Claude window starts with */
test('a team\'s window gets the guard also with the status row off, and then nothing else of it', () => {
  const s = part('440-agent-cockpit.js'), a = s.indexOf('const SL_SHELLS'), b = s.indexOf('/* ---- the mic button');
  const SET = {}, SL = { path: 'C:\\h\\settings\\window.json' };
  const slCmd = new Function('SET', 'SL', 'shellBase', 'lookTerm', s.slice(a, b) + ';return slCmd;')(SET, SL, (x) => x, () => 'dark');
  assert.equal(slCmd('claude', sh), 'claude --settings "C:/h/settings/window.json"');
  assert.equal(slCmd('claude', sh, 'builder'), 'claude --settings "C:/h/settings/window.json"');
  SET.claudeRow = false;
  for (const r of [undefined, '', 'helper']) assert.equal(slCmd('claude', sh, r), 'claude');
  for (const r of ['manager', 'builder', 'reviewer', ...NEW]) assert.equal(slCmd('claude --resume a', sh, r), 'claude --settings "C:/h/settings/window-team.json" --resume a', r);
  assert.equal(slCmd('claude --settings x', sh, 'builder'), 'claude --settings x');
  /* where the line is typed, and where the row is switched on */
  assert.match(part('570-start-of-the-app-asks-whether-to-bring-b.js'), /slCmd\(cmd\|\|'claude',sh\|\|defaultShell\(\),env\?\.NOVA_TEAM_ROLE\)/);
  assert.match(part('270-function-createterm.js'), /slCmd\(run0,sh\)!==run0/);
});

/* a call that was given up, and its off that comes late */
test('a question asked again before the off of the first call gets the one answer, once', () => {
  const { S, o, b1 } = team();
  TMR.called(S, b1, 5);
  TMR.ask(S, b1, 5, 'Which port?');
  has(TMR.answer(S, o, 'q1', '5517').say, '5517');
  o.box = [];
  /* call 5 was given up, but that is not known yet */
  TMR.called(S, b1, 6);
  const r = TMR.ask(S, b1, 6, 'Which port?');
  has(r.say, '5517');
  assert.deepEqual([S.asks.length, o.box.length, b1.waits], [1, 0, '']);
  /* the late off brings nothing back a second time */
  TMR.off(S, b1, 5);
  assert.equal(b1.box.length, 0);
  assert.equal(TMR.take(b1, 7, true), null);
  /* call 6 was given up too: it comes back, once */
  TMR.off(S, b1, 6);
  assert.equal(b1.box.length, 1);
  TMR.off(S, b1, 6);
  assert.equal(b1.box.length, 1);
});
test('asked again: other messages of the first call stay, and an answer in parts comes whole', () => {
  const { S, o, b1 } = team();
  TMR.ask(S, b1, 4, 'x');
  TMR.off(S, b1, 4);
  TMR.send(S, b1, { kind: 'work', from: '', text: 'other' });
  TMR.answer(S, o, 'q1', 'yes');
  TMR.called(S, b1, 5);
  has(TMR.take(b1, 5), 'other', 'yes');
  TMR.called(S, b1, 6);
  const r = TMR.ask(S, b1, 6, 'x');
  has(r.say, 'yes');
  assert.ok(!r.say.includes('other'));
  TMR.off(S, b1, 5);
  assert.deepEqual(b1.box.map((m) => m.text), ['other']);
  b1.box = [];
  const long = '#'.repeat(200000);
  TMR.called(S, b1, 7);
  TMR.ask(S, b1, 7, 'y');
  let got = TMR.answer(S, o, 'q2', long).say;
  TMR.called(S, b1, 8);
  got = TMR.ask(S, b1, 8, 'y').say;
  assert.ok(Buffer.byteLength(got) < 128 * 1024);
  TMR.off(S, b1, 7);
  let n = 8;
  while (b1.box.length) got += TMR.take(b1, ++n, true);
  assert.equal(got.split('#').length - 1, long.length);
  assert.equal(S.asks.length, 2);
});
/* the calls as team.rs hands them over, and what each call of a program got: [window, call, text, error] */
const wire = (fails = () => false) => {
  const said = [], x = team(), tiles = [];
  for (const a of x.S.agents) tiles.push((a.t = { aid: a.id, tmKey: 'k', tmRole: 'x', tmHold: null, el: { classList: { contains: () => false } } }));
  const desktop = { nova: { teamReply: (id, n, text, error) => { if (fails(id)) return Promise.reject(new Error('disk')); said.push([id, n, text, error]); return Promise.resolve(); } } };
  const P = new Function('TMR', 'tiles', 'desktop', 'log', 'IN_TAURI', part('136-agents-ask.js') + part('3241-a-team-with-several-builders.js') + ';function ttSave(){}function drNeed(){}return{TM,tmCall,tmSay,ttSend,set:x=>{TT=x;}};')(TMR, tiles, desktop, { debug() {}, info() {}, warn() {} }, true);
  P.set(x.S);
  return { ...P, ...x, said, call: (id, n, tool, args = {}) => P.tmCall({ id, n, key: 'k', tool, args }), of: (n) => said.filter((s) => s[1] === n) };
};
test('an answer and the off of its call in both orders: the message arrives once', () => {
  for (const offFirst of [false, true]) {
    const p = wire();
    p.call('b1', 1, 'get_work');
    if (offFirst) p.call('b1', 1, 'off');
    p.ttSend(p.b1, { kind: 'work', from: '', text: 'Do it' });
    assert.equal(p.said.length, offFirst ? 0 : 1);
    if (!offFirst) p.call('b1', 1, 'off');
    assert.deepEqual(p.b1.box.map((m) => [m.text, m.st]), [['Do it', 'waiting']], String(offFirst));
    p.call('b1', 2, 'get_work');
    assert.deepEqual(p.of(2), [['b1', 2, 'Do it', false]]);
    p.call('b1', 1, 'off');
    p.call('b1', 3, 'get_work');
    assert.deepEqual([p.of(3).length, p.b1.box.length], [0, 0]);
  }
});
test('the same question again while the first call seems to wait: one question, and the new call gets the answer', () => {
  const p = wire();
  p.call('b1', 1, 'ask_opener', { question: 'Which port?' });
  p.call('b1', 2, 'ask_opener', { question: ' Which port? ' });
  assert.deepEqual([p.S.asks.length, p.o.box.length, p.b1.t.tmHold.n], [1, 1, 2]);
  p.call('b1', 1, 'off');
  p.call('o', 3, 'answer', { id: 'q1', text: '5517' });
  assert.equal(p.of(2).length, 1);
  has(p.of(2)[0][2], '5517');
  assert.equal(p.b1.box.length, 0);
  /* answered just before: the same */
  p.call('b1', 4, 'ask_opener', { question: 'Which name?' });
  p.call('o', 5, 'answer', { id: 'q2', text: 'nova' });
  p.call('b1', 6, 'ask_opener', { question: 'Which name?' });
  p.call('b1', 4, 'off');
  has(p.of(6)[0][2], 'nova');
  assert.deepEqual([p.S.asks.length, p.b1.box.length], [2, 0]);
  /* another question beside one that waits is still refused */
  p.call('b1', 7, 'ask_opener', { question: 'a' });
  p.call('b1', 8, 'ask_opener', { question: 'b' });
  assert.equal(p.of(8)[0][3], true);
  assert.equal(p.b1.t.tmHold.n, 7);
});

/* ---- what the user is asked ---- */
const mine = (S, a, n, text, more = {}) => TMR.askUser(S, a, n, { kind: 'ask', text, choices: ['Red', 'Blue'], files: [], at: 1000 + n, tool: 'ask_user', ...more });
test('the user is asked: the step, the list oldest first, and the answer to the call that waits', () => {
  const { S, o, b1, b2 } = team();
  const q = mine(S, b2, 7, 'Which color?').q;
  mine(S, b1, 3, 'Which name?', { choices: [], at: 5 });
  assert.deepEqual([TMR.step(b1), TMR.step(b2), TMR.step(o)], ['Waits for you', 'Waits for you', 'Watching']);
  assert.deepEqual(TMR.asks(S), [
    { id: 'q2', agent: 'b1', who: 'Builder 1 (b1)', kind: 'ask', text: 'Which name?', choices: [], files: [], at: 5, own: true },
    { id: 'q1', agent: 'b2', who: 'Builder 2 (b2)', kind: 'ask', text: 'Which color?', choices: ['Red', 'Blue'], files: [], at: 1007, own: true }]);
  assert.equal(TMR.holds(S, b2), q);
  for (const pick of ['length', 2, '1']) assert.equal(TMR.settle(S, 'q1', { pick }).ok, false);
  const r = TMR.settle(S, 'q1', { pick: 1 });
  assert.deepEqual([r.ok, r.to.id, r.n, b2.waits, b2.box.length, TMR.asks(S).length], [true, 'b2', 7, '', 0, 1]);
  has(r.say, 'The user answers your question q1', 'Which color?', 'Blue'); assert.ok(!r.say.includes('Red'));
  /* only once, only what there is to choose, and nothing of it stays */
  assert.equal(TMR.settle(S, 'q1', { pick: 0 }).ok, false);
  for (const x of [{}, { pick: 0 }, { pick: -1 }, { pick: 'length' }, { text: ' ' }]) assert.equal(TMR.settle(S, 'q2', x).ok, false);
  assert.equal(TMR.settle(S, 'q9', { text: 'x' }).ok, false);
  assert.deepEqual([q.text, q.choices, q.files, q.st], ['', [], [], 'done']);
  has(TMR.settle(S, 'q2', { text: ' Nova ' }).say, 'The answer:\nNova');
  has((mine(S, b1, 4, 'And now?'), TMR.settle(S, 'q3', { pick: 0, text: 'but darker' })).say, 'Red', 'but darker');
});
test('no agent answers for the user, and the user answers for no agent', () => {
  const { S, o, b1 } = team();
  mine(S, b1, 1, 'x');
  assert.equal(TMR.answer(S, o, 'q1', 'a').ok, false);
  TMR.ask(S, b1, 2, 'y');
  assert.equal(TMR.settle(S, 'q2', { text: 'a' }).ok, false);
  assert.equal(mine(S, b1, 3, '').ok, false);
});
test('a question to the user outlives its call: the answer waits in the box, and nothing is owed meanwhile', () => {
  const { S, b1 } = team(); S.tasks = [];
  mine(S, b1, 5, 'x');
  TMR.off(S, b1, 5);
  assert.deepEqual([b1.waits, TMR.owes(S, b1), !!TMR.holds(S, b1)], ['user', '', true]);
  /* the same words again: the same question, in the new call */
  assert.equal(mine(S, b1, 6, 'x').again, true);
  assert.deepEqual([S.asks.length, S.asks[0].n], [1, 6]);
  TMR.lost(S, b1);
  assert.deepEqual([S.asks[0].n, b1.waits], [null, 'user']);
  assert.equal(TMR.settle(S, 'q1', { text: 'yes' }).n, null);
  assert.deepEqual([b1.waits, TMR.owes(S, b1)], ['', 'get']);
  /* asked once more: the answer that is there already */
  has(mine(S, b1, 7, 'x').say, 'yes');
  assert.equal(S.asks.length, 1);
});
test('another question after the first was given up takes its place, with its files', () => {
  const { S, b1 } = team(), f = { file: 'mockups/a.html', at: 'mockups/T/a.html' };
  mine(S, b1, 5, 'x', { files: [f] });
  TMR.off(S, b1, 5);
  const r = mine(S, b1, 6, 'y');
  assert.deepEqual([r.q.id, r.q.files, TMR.asks(S).map((q) => q.id), b1.waits], ['q2', [f], ['q2'], 'user']);
  /* a button that was drawn for the first one answers nothing */
  assert.equal(TMR.settle(S, 'q1', { pick: 0 }).ok, false);
});
test('the same words to the opener and to the user are two questions', () => {
  const { S, o, b1 } = team();
  TMR.ask(S, b1, 1, 'x'); TMR.off(S, b1, 1); TMR.answer(S, o, 'q1', 'from o');
  const r = mine(S, b1, 2, 'x');
  assert.deepEqual([r.say, r.q.id], [undefined, 'q2']);
  b1.box = []; TMR.ask(S, b1, 3, 'x');
  assert.equal(S.asks.length, 3);
});
test("Nova's own question about mockups: the last choice is something else, and the call that waited is not done", () => {
  const { S, b1 } = team(), files = ['a', 'b'].map((x) => ({ file: `mockups/${x}.html`, at: '' }));
  const ask = (n) => TMR.askUser(S, b1, n, { kind: 'mockups', files, at: 1, tool: 'finish_work' }).q;
  assert.deepEqual(ask(1).choices, ['mockups/a.html', 'mockups/b.html', 'Something else']);
  has(ask(1).text, '2 mockups');
  has(TMR.settle(S, 'q1', { pick: 1 }).say, 'mockups/b.html', 'finish_work was not carried out', 'did not ask');
  ask(2);
  has(TMR.settle(S, 'q2', { pick: 2 }).say, 'none of them', 'ask_user');
  /* with words of the user's own only these count */
  ask(3);
  const s = TMR.settle(S, 'q3', { pick: 2, text: 'Rounder' }).say;
  has(s, 'Rounder'); assert.ok(!s.includes('Something else'));
});
test('the answer about mockups says that each is asked about once; the same words about the same mockups are the same question', () => {
  const f = { file: 'mockups/a.html', at: 'mockups/T/a.html' }, once = 'call ask_user and name its file';
  { const { S, b1 } = team(); mine(S, b1, 1, 'x', { files: [f] }); has(TMR.settle(S, 'q1', { pick: 0 }).say, once);
    mine(S, b1, 2, 'y'); assert.ok(!TMR.settle(S, 'q2', { pick: 0 }).say.includes(once), 'a question without mockups'); }
  /* a was in the first question, which was given up before its answer came */
  const { S, b1 } = team(); mine(S, b1, 1, 'Is a.html right?', { files: [f] }); b1.mocked = [f.file]; TMR.off(S, b1, 1); TMR.settle(S, 'q1', { text: 'bluer' }); TMR.called(S, b1, 2);
  has(mine(S, b1, 2, 'Is a.html right?', { files: [f] }).say, 'bluer'); assert.equal(TMR.asks(S).length, 0);
  /* a new one beside it makes it another question */
  mine(S, b1, 3, 'z', { files: [f] }); TMR.off(S, b1, 3); TMR.settle(S, 'q2', { text: 'no' }); TMR.called(S, b1, 4);
  assert.equal(mine(S, b1, 4, 'z', { files: [f, { file: 'mockups/b.html', at: '' }] }).q?.id, 'q3');
});
test('an answer that was not read yet comes before what the builder asks next, and Nova says that it did not ask', () => {
  const { S, b1 } = team(); mine(S, b1, 1, 'x'); TMR.off(S, b1, 1); TMR.settle(S, 'q1', { text: 'blue' }); TMR.called(S, b1, 2);
  has(TMR.answerFirst(b1, 2), 'blue', 'did not ask', 'call ask_user again'); assert.equal(b1.box.length, 0);
  /* that answer can be lost too */
  TMR.off(S, b1, 2); assert.equal(b1.box.length, 1);
});
test('who is told that an agent waits for the user: its opener, and for a reviewer the orchestrator too', () => {
  const { S, o, b1, r1, g1 } = team(), ids = (a) => TMR.tells(S, a).map((x) => x.id);
  assert.deepEqual([ids(o), ids(b1), ids(r1), ids(g1)], [[], ['o'], ['o', 'b1'], ['o']]);
  b1.step = 'stopped';
  assert.deepEqual(ids(r1), ['o']);
});
test("a question of the agent's own program holds none of its calls, and goes with the program", () => {
  const { S, o, b1 } = team();
  TMR.ask(S, b1, 1, 'x');
  const q = TMR.askUser(S, b1, null, { kind: 'program', text: 'Run it?', choices: ['Yes'], keys: ['1'], key: 'k', at: 1 }).q;
  assert.deepEqual([b1.waits, TMR.holds(S, b1), TMR.asks(S).length, S.asks[0].n], ['user', undefined, 1, 1]);
  TMR.end(S, q);
  assert.deepEqual([b1.waits, q.st, q.text, q.key, q.keys], ['answer', 'done', '', '', []]);
  TMR.askUser(S, b1, null, { kind: 'program', text: 'Again?', choices: [], keys: [], key: 'k', at: 1 });
  TMR.lost(S, b1);
  assert.deepEqual([b1.waits, TMR.asks(S).length], ['', 0]);
  assert.equal(TMR.answer(S, o, 'q1', 'a').n, null);
});
test('an agent that is stopped takes its question to the user along', () => {
  const { S, b1 } = team();
  mine(S, b1, 1, 'x');
  b1.step = 'stopped'; b1.waits = '';
  assert.deepEqual([TMR.gone(S, b1).length, TMR.asks(S).length, S.asks[0].text], [0, 0, '']);
});
test('asked again in the same words after an answer that arrived, the user is asked again', () => {
  const { S, o, b1 } = team();
  for (const a of [b1, o]) {
    const n = S.asks.length;
    TMR.called(S, a, 1); mine(S, a, 1, 'Which one?');
    has(TMR.settle(S, 'q' + (n + 1), { text: 'none, rounder' }).say, 'rounder');
    /* its next call: that answer was read */
    TMR.called(S, a, 2);
    const r = mine(S, a, 2, 'Which one?');
    assert.deepEqual([r.say, r.q?.id, a.waits], [undefined, 'q' + (n + 2), 'user']);
    const s = TMR.settle(S, r.q.id, { text: 'this one' }).say;
    has(s, 'this one'); assert.ok(!s.includes('rounder'));
  }
});
test('an answer that never arrived ends the same question asked again, when that is told late', () => {
  const { S, b1 } = team();
  TMR.called(S, b1, 1); mine(S, b1, 1, 'Which one?'); TMR.settle(S, 'q1', { text: 'blue' });
  TMR.called(S, b1, 2); const q = mine(S, b1, 2, 'Which one?').q;
  /* call 1 was given up before its answer came */
  const r = TMR.off(S, b1, 1);
  assert.deepEqual([r.to.id, r.n, r.q, q.st, b1.waits, b1.box.length, TMR.asks(S).length], ['b1', 2, q, 'done', '', 0, 0]);
  has(r.say, 'blue');
  /* the call that asked again was given up too: into the box */
  { const { S, b1 } = team(); TMR.called(S, b1, 1); mine(S, b1, 1, 'x'); TMR.settle(S, 'q1', { text: 'blue' }); TMR.called(S, b1, 2); mine(S, b1, 2, 'x'); TMR.off(S, b1, 2);
    const r = TMR.off(S, b1, 1); assert.deepEqual([r.n, TMR.asks(S).length, b1.box.map((m) => m.id).join()], [null, 0, 'q1']); }
  /* answered again meanwhile: the older answer does not come after it */
  { const { S, b1 } = team(); TMR.called(S, b1, 1); mine(S, b1, 1, 'x'); TMR.settle(S, 'q1', { text: 'blue' }); TMR.called(S, b1, 2); mine(S, b1, 2, 'x'); TMR.settle(S, 'q2', { text: 'red' });
    assert.equal(TMR.off(S, b1, 1), null); assert.equal(b1.box.length, 0); }
  /* another question, or one with new mockups, is not the same */
  for (const [text, files] of [['y', []], ['x', [{ file: 'mockups/a.html', at: '' }]]]) {
    const { S, b1 } = team(); TMR.called(S, b1, 1); mine(S, b1, 1, 'x'); TMR.settle(S, 'q1', { text: 'blue' }); TMR.called(S, b1, 2); mine(S, b1, 2, text, { files });
    assert.equal(TMR.off(S, b1, 1), null); assert.deepEqual([TMR.asks(S).length, b1.box.length], [1, 1]); }
});
test('an answer in the box is none for new mockups, and comes before the new answer', () => {
  const { S, b1 } = team(), files = [{ file: 'mockups/y.html', at: '' }];
  mine(S, b1, 1, 'Which one?'); TMR.off(S, b1, 1); TMR.settle(S, 'q1', { text: 'rounder' });
  TMR.called(S, b1, 2);
  assert.equal(mine(S, b1, 2, 'Which one?', { files }).q?.id, 'q2');
  /* the same call once more is the open question, not the old answer */
  TMR.off(S, b1, 2); TMR.called(S, b1, 3);
  assert.equal(mine(S, b1, 3, 'Which one?').again, true);
  const s = TMR.settle(S, 'q2', { text: 'yes' }).say;
  assert.ok(s.indexOf('rounder') >= 0 && s.indexOf('rounder') < s.indexOf('yes'), s);
  assert.equal(b1.box.length, 0);
});
test("an answer of the user's that could not be handed over goes to the call that asked the same again", async () => {
  const wait = () => new Promise((r) => setTimeout(r, 30));
  for (const waits of [true, false]) {
    let fails = 3;
    const p = wire((id) => id === 'b1' && fails-- > 0), { S, b1 } = p, t = b1.t; S.tasks = []; p.TM.retry = 5;
    const ask = (n) => { t.tmHold = { n, tool: 'ask_user' }; TMR.called(S, b1, n); return mine(S, b1, n, 'Which?').q; };
    ask(1).told = []; p.tmSay(t, TMR.settle(S, 'q1', { text: 'blue' }).say);
    const q = ask(2); q.told = ['o'];
    /* that call can be given up as well, before the answer fails for good */
    if (!waits) { t.tmHold = null; TMR.off(S, b1, 2); }
    await wait();
    assert.deepEqual([q.st, TMR.holds(S, b1)], ['done', undefined]);
    has(p.o.box.map((m) => m.text).join(), 'does not wait for the user any more');
    if (waits) { assert.equal(p.of(2).length, 1); has(p.of(2)[0][2], 'blue'); assert.deepEqual([t.tmHold, b1.box.length], [null, 0]); }
    else { assert.deepEqual([b1.box.map((m) => m.id), t.tmHold?.any], [['q1'], true]); }
  }
});
test('an answer that cannot be handed over, and the window went on to a next goal meanwhile: the call that still waits gets the goal, once', async () => {
  let fails = 3; const p = wire(() => fails-- > 0), next = team().S, o = next.agents[0], t = p.S.agents[0].t; p.TM.retry = 1; o.t = t;
  p.call(t.aid, 1, 'get_work'); p.tmSay(t, 'The goal is met.');
  /* as ttNextGoal does it: the window is the new team's, and the goal waits in its box */
  p.set(next); p.ttSend(o, { kind: 'work', from: '', text: 'The next goal' }); for (let i = 0; i < 200 && !p.said.length; i++) await new Promise((r) => setTimeout(r, 1));
  assert.deepEqual([p.said, t.tmHold, o.box.length], [[[t.aid, 1, 'The next goal', false]], null, 0]);
});
