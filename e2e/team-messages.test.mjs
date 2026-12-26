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

test('one table maps the roles to the words of HELM_TEAM_ROLE', () => {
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
  const r2 = TMR.answer(S, o, 'q2', 'helm'), r1 = TMR.answer(S, o, 'q1', '5517');
  assert.deepEqual([r2.to.id, r2.n, r1.to.id, r1.n], ['b2', 22, 'b1', 11]);
  has(r2.say, 'helm', 'Which name?');
  has(r1.say, '5517', 'Which port?');
  assert.ok(!r1.say.includes('helm'));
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

/* part 3241 with windows that only have a call that waits */
const page = () => {
  const said = [];
  const tmSay = (t, text, error = false) => { if (!t.tmHold) return; said.push([t.id, t.tmHold.n, text, error]); t.tmHold = null; };
  const P = new Function('TMR', 'tmSay', part('3241-a-team-with-several-builders.js') + ';return{set:x=>{TT=x;},ttOf,ttSend,ttTake,ttOpen,ttTalk,ttOff,ttGone,ttCall};')(TMR, tmSay);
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
  const desktop = { helm: { teamReply: (id, n, text, error) => { said.push([id, n, text, error]); return Promise.resolve(); } } };
  const P = new Function('TMR', 'tiles', 'desktop', 'log', 'IN_TAURI', part('136-agents-ask.js') + part('3241-a-team-with-several-builders.js') + ';return{tmCall,ttSend,set:x=>{TT=x;}};')(TMR, tiles, desktop, { debug() {}, info() {}, warn() {} }, true);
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

/* part 136: what starts the agents */
const start = () => new Function('TMR', 'SET', 'AIC', 'IN_TAURI', 'brTools', 'SL_SHELLS', 'shellBase', part('136-agents-ask.js') + ";TM.cfg={config:'C:/h/helm-tool.mcp',exe:'C:/h/helm.exe'};return{TM,TM_FIRST,tmArgs,tmEnv,tmCall,set:f=>f};")(TMR, {}, { on: ['claude'] }, true, () => false, new Set(['pwsh']), (x) => x);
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
  for (const r of NEW) {
    const c = tmArgs('claude', r, sh);
    assert.match(c, /^ "You are [^"]+" --mcp-config "[^"]+"/);
    assert.match(c, / --disallowedTools "Agent,Task,[^"]*Workflow[^"]*"/);
    assert.match(c, / --allowedTools mcp__helm$/);
    assert.match(tmArgs('codex', r, sh), / -c "agents\.enabled=false" -c "features\.multi_agent_v2=false"/);
    const p = JSON.parse(tmEnv({}, 'open', r).OPENCODE_CONFIG_CONTENT).permission;
    assert.deepEqual([p.task, p.subagent], ['deny', 'deny']);
    assert.equal(p.edit, r === 'lead' || r === 'checker' ? 'deny' : undefined);
    assert.equal(/--tools "Read,Grep,Glob"/.test(c), r === 'lead' || r === 'checker');
    assert.equal(/ -s read-only/.test(tmArgs('codex', r, sh)), r === 'lead' || r === 'checker');
    assert.equal(tmEnv({}, 'claude', r).HELM_TEAM_ROLE, r);
  }
});
test('only builders work without asking, and only with the switch on', () => {
  const { TM, tmArgs } = start();
  const free = / --dangerously-skip-permissions| -a never| --auto/;
  for (const id of ['claude', 'codex', 'open']) for (const r of [...NEW, 'manager', 'builder', 'reviewer', 'helper']) {
    assert.doesNotMatch(tmArgs(id, r, sh), free, id + r);
    TM.free = true;
    assert.equal(free.test(tmArgs(id, r, sh)), r === 'maker', id + r);
    TM.free = false;
  }
  assert.match(tmArgs('codex', 'maker', sh, false, true), / -a never -s workspace-write "You are/);
  assert.match(tmArgs('open', 'maker', sh, false, true), /^ --standalone --auto --prompt "You are/);
});
test('the team of today starts as it did', () => {
  const { tmArgs, tmEnv, TM_FIRST } = start();
  assert.equal(tmArgs('claude', 'builder', sh), ` "${TM_FIRST.builder}" --mcp-config "C:/h/helm-tool.mcp" --allowedTools mcp__helm`);
  assert.equal(tmArgs('claude', 'reviewer', sh), ` "${TM_FIRST.reviewer}" --mcp-config "C:/h/helm-tool.mcp" --tools "Read,Grep,Glob" --allowedTools mcp__helm`);
  assert.match(tmArgs('codex', 'manager', sh), /'approve'}" -s read-only "You are/);
  assert.equal(tmArgs('open', 'builder', sh), ` --standalone --prompt "${TM_FIRST.builder}"`);
  assert.equal(JSON.parse(tmEnv({}, 'open', 'builder').OPENCODE_CONFIG_CONTENT).permission, undefined);
  assert.deepEqual(JSON.parse(tmEnv({}, 'open', 'reviewer').OPENCODE_CONFIG_CONTENT).permission, { edit: 'deny', bash: 'deny', task: 'deny', subagent: 'deny', execute: 'deny' });
});
