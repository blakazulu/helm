// Run from the repo root: node --test e2e/team-rules.test.mjs
// The pure rules for a team with several builders (TMR in page/script/323-team-rules.js), cut out between its markers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../page/script/323-team-rules.js', import.meta.url), 'utf8');
const from = src.indexOf('/* @tmr-start');
const to = src.indexOf('/* @tmr-end */');
if (from < 0 || to < from) throw new Error('TMR markers not found in the part');
const TMR = new Function(src.slice(from, to) + ';return TMR;')();

const task = (id, files, needs = [], more = {}) => ({ id, title: 'T' + id, task: 'do ' + id, files, needs, ...more });
const refused = (tasks, ...words) => {
  const r = TMR.plan(tasks);
  assert.equal(r.ok, false);
  for (const w of words) assert.ok(r.why.includes(w), `"${r.why}" does not name ${w}`);
};

test('a path is compared as Windows does', () => {
  assert.equal(TMR.path('Src\\Login\\A.ts'), 'src/login/a.ts');
  assert.equal(TMR.path('./src/login/'), 'src/login');
  assert.equal(TMR.path('.\\src//login\\.\\a.ts'), 'src/login/a.ts');
  assert.equal(TMR.path('מסמכים\\דוח.md'), 'מסמכים/דוח.md');
  assert.equal(TMR.path('.env'), '.env');
  assert.equal(TMR.path('src/a..b'), 'src/a..b');
  assert.equal(TMR.path('src/~a'), 'src/~a');
});
test('a name Windows would change, or a home folder, is no path', () => {
  for (const p of ['src./a.ts', 'src/a.', 'src /a.ts', 'src/a /', 'src/...', '~', '~/x', '~\\x', '~me/x', ' ~/x']) assert.equal(TMR.path(p), null, p);
});
test('a path outside the project is no path', () => {
  for (const p of ['/x', '\\x', '\\\\pc\\share', 'C:/x', 'c:x', '..', '../x', 'src/../../x', 'src\\..\\lib', 'src/..', '', '  ', null, undefined]) assert.equal(TMR.path(p), null, String(p));
});
test('the project folder itself is the empty path', () => {
  assert.equal(TMR.path('.'), '');
  assert.equal(TMR.path('./'), '');
});

test('overlap is by folder, without case', () => {
  assert.deepEqual(TMR.overlap(['Src\\Login'], ['src/login/a.ts']), ['src/login/a.ts']);
  assert.deepEqual(TMR.overlap(['src/log'], ['src/login']), []);
});
test('overlap works both ways, names each entry once and as it was written', () => {
  assert.deepEqual(TMR.overlap(['src/Login/a.ts'], ['SRC/']), ['src/Login/a.ts']);
  assert.deepEqual(TMR.overlap(['Src/A.ts'], ['src\\a.ts']), ['Src/A.ts']);
  assert.deepEqual(TMR.overlap(['src', 'src/a.ts'], ['src/a.ts', 'src/b.ts', 'lib']), ['src/a.ts', 'src/b.ts']);
  assert.deepEqual(TMR.overlap(['תיקייה'], ['תיקייה/קובץ.txt']), ['תיקייה/קובץ.txt']);
  assert.deepEqual(TMR.overlap(['.'], ['src/a.ts']), ['src/a.ts']);
  assert.deepEqual(TMR.overlap([], ['src']), []);
  assert.deepEqual(TMR.overlap(['../x', ''], ['../x', '']), []);
});

test('a plan is refused for shared files unless one waits for the other', () => {
  const a = { id: '1', title: 'A', task: 'a', files: ['src/a'], needs: [] };
  assert.equal(TMR.plan([a, { ...a, id: '2' }]).ok, false);
  assert.equal(TMR.plan([a, { ...a, id: '2', needs: ['1'] }]).ok, true);
});
test('waiting through other tasks counts, waiting for the same task does not', () => {
  assert.equal(TMR.plan([task('1', ['src']), task('2', ['lib'], ['1']), task('3', ['src/a.ts'], ['2'])]).ok, true);
  assert.equal(TMR.plan([task('3', ['src/a.ts'], ['2']), task('2', ['lib'], ['1']), task('1', ['src'])]).ok, true);
  refused([task('1', ['lib']), task('2', ['src'], ['1']), task('3', ['Src\\A.ts'], ['1'])], 'T2', 'T3', 'Src\\A.ts');
});
test('a circle, an unknown task and a path outside are refused', () => {
  refused([task('1', ['a'], ['2']), task('2', ['b'], ['1']), task('3', ['c'], ['1'])], 'T1', 'T2');
  assert.ok(!TMR.plan([task('1', ['a'], ['2']), task('2', ['b'], ['1']), task('3', ['c'], ['1'])]).why.includes('T3'));
  refused([task('1', ['a'], ['1'])], 'T1');
  refused([task('1', ['a'], ['9'])], 'T1', '9');
  for (const p of ['../x', 'C:/x', 'src/../x', '']) refused([task('1', ['a', p])], 'T1', `"${p}"`);
});
test('a pattern is refused, a name with square brackets is not', () => {
  refused([task('1', ['lib', 'src/**', 'a?.ts'])], 'T1', '"src/**"', '"a?.ts"', 'folder');
  assert.ok(!TMR.plan([task('1', ['lib', 'src/**'])]).why.includes('"lib"'));
  refused([task('1', ['*'])], 'T1', '"*"');
  assert.equal(TMR.plan([task('1', ['pages/[id].ts', 'pages/[...slug]'])]).ok, true);
});
test('files that are not a list of texts are refused', () => {
  for (const files of ['src', { 0: 'src' }, 7, ['src', 7], ['src', null], [['src']], [{ path: 'src' }]]) refused([task('1', files)], 'T1', 'files', 'list');
});
test('a changed plan: what is done stands in the way of nothing, and st stays', () => {
  const a = task('1', ['src'], [], { st: 'done' }), b = task('2', ['src/a.ts'], [], { st: 'next' });
  assert.deepEqual(TMR.plan([a, b]).tasks.map((t) => t.st), ['done', 'next']);
  assert.equal(TMR.plan([b, a]).ok, true);
  refused([{ ...a, st: 'now' }, b], 'T1', 'T2');
  refused([{ ...a, st: undefined }, b], 'T1', 'T2');
  refused([{ ...a, st: 'over' }, b], 'T1', 'T2');
  assert.equal('st' in TMR.plan([task('1', ['a'])]).tasks[0], false);
  assert.equal('st' in TMR.plan([task('1', ['a'], [], { st: 'over' })]).tasks[0], false);
});
test('give: what the engine keeps on a task stays', () => {
  const l = [{ id: '1', title: 'A', task: 'x', files: ['a'], needs: [], st: 'now', agent: 'b1', tries: 2 }, { id: '2', title: 'B', task: 'y', files: ['b'], needs: ['1'], st: 'next', note: 'n' }];
  const r = TMR.give(l, '1', ['c']);
  assert.deepEqual(r.tasks, [{ ...l[0], files: ['a', 'c'] }, l[1]]);
  assert.deepEqual(l[0].files, ['a']);
});
test('give: a task gets more files, by the rules of the plan', () => {
  const l = [task('1', ['src/a'], [], { st: 'now' }), task('2', ['src/b'], [], { st: 'now' }), task('3', ['lib'], [], { st: 'done' })];
  const no = (id, files, ...words) => { const r = TMR.give(l, id, files); assert.equal(r.ok, false); for (const w of words) assert.ok(r.why.includes(w), `"${r.why}" does not name ${w}`); };
  assert.deepEqual(TMR.give(l, '1', ['package.json', 'src/a/x.ts']).tasks[0].files, ['src/a', 'package.json']);
  assert.deepEqual(TMR.give(l, '1', ['lib/x.ts']).tasks.map((t) => t.st), ['now', 'now', 'done']);
  assert.deepEqual(l[0].files, ['src/a']);
  no('1', ['src/*.ts'], 'src/*.ts', 'folder');
  no('1', ['a?.ts'], 'a?.ts');
  no('1', ['../x'], '../x');
  no('1', 'package.json', 'list');
  no('1', [], 'files');
  no('1', ['SRC\\b\\x.ts'], 'T1', 'T2');
  no('9', ['x'], '9');
  no('3', ['x'], 'T3', 'done');
});
test('a plan that is not complete is refused', () => {
  for (const none of [[], null, undefined, 'x']) refused(none);
  const many = (n) => Array.from({ length: n }, (_, i) => task(String(i + 1), ['f' + i]));
  assert.equal(TMR.plan(many(30)).ok, true);
  refused(many(31), '30', '31');
  refused([task('1', ['a'], [], { title: ' ' })], '1', 'title');
  refused([task('1', ['a'], [], { task: '' })], 'T1');
  refused([task('1', [])], 'T1', 'files');
  refused([task('1', undefined)], 'T1', 'files');
  refused([task('1', ['a']), task('1', ['b'], [], { title: 'Other' })], 'T1', 'Other');
  refused([task('', ['a'])], 'id');
  refused([null], 'id');
});
test('a good plan comes back clean, with only the fields of a task', () => {
  const r = TMR.plan([{ id: 1, title: ' A ', task: ' a ', files: [' Src\\A.ts '], more: 1 }, task(2, ['b'], [1])]);
  assert.deepEqual(r, { ok: true, tasks: [{ id: '1', title: 'A', task: 'a', files: ['Src\\A.ts'], needs: [] }, { id: '2', title: 'T2', task: 'do 2', files: ['b'], needs: ['1'] }] });
});
test('one task may own the whole project, and then nothing runs beside it', () => {
  assert.equal(TMR.plan([task('1', ['.'])]).ok, true);
  assert.equal(TMR.plan([task('1', ['src']), task('2', ['.'], ['1'])]).ok, true);
  refused([task('1', ['src']), task('2', ['.'])], 'T1', 'T2', 'src');
});

test('ready: what waits for nothing that is not done, in the order of the plan', () => {
  const t = (id, st, needs = []) => ({ id, st, needs });
  assert.deepEqual(TMR.ready([t('3', 'next'), t('1', 'next'), t('2', 'next', ['1'])]), ['3', '1']);
  assert.deepEqual(TMR.ready([t('1', 'now'), t('2', 'next', ['1']), t('3', 'next')]), ['3']);
  assert.deepEqual(TMR.ready([t('1', 'done'), t('2', 'next', ['1']), t('3', 'next', ['1', '2'])]), ['2']);
  assert.deepEqual(TMR.ready([t('1', 'done')]), []);
  assert.deepEqual(TMR.ready([]), []);
});

test('mockPick: what was never asked about, and what the question of a builder names', () => {
  const pages = ['mocks/n.htm', 'mockups/a.html', 'mockups/data.html', 'mockups/r/b.html', 'mockups/x-a.html'], all = pages.slice(1), pick = (text, ...choices) => TMR.mockPick(all, pages, { text, choices });
  assert.deepEqual(TMR.mockPick([], pages, null), pages); assert.deepEqual(TMR.mockPick(all, pages, null), ['mocks/n.htm']); assert.deepEqual(TMR.mockPick(pages, pages, null), []);
  assert.deepEqual(TMR.mockPick(['mockups/gone.html'], [], { text: 'gone.html', choices: [] }), []);
  assert.deepEqual(pick('Which font?', 'Serif'), ['mocks/n.htm']);
  assert.deepEqual(pick('Is A.html right?'), ['mocks/n.htm', 'mockups/a.html']); assert.deepEqual(pick('Which?', 'mockups/r/b.html', 'data.html.'), ['mocks/n.htm', 'mockups/data.html', 'mockups/r/b.html']);
  /* a name inside a longer one is another file; a Hebrew letter before it is only the word for "in" */
  assert.deepEqual(pick('x-a.html'), ['mocks/n.htm', 'mockups/x-a.html']); assert.deepEqual(pick('option.a.html'), ['mocks/n.htm']); assert.deepEqual(pick('Look...a.html'), ['mocks/n.htm', 'mockups/a.html']); assert.deepEqual(pick('\u05d1-a.html'), ['mocks/n.htm', 'mockups/a.html']);
  assert.deepEqual(TMR.mockPick(pages, pages, { text: 'n.html', choices: [] }), []);
  /* the letters and digits of every language, on both sides, also with a sign between; one or two letters that only mean "and in" are no name */
  for (const x of ['\u05e2a.html', '\u00e9a.html', 'e\u0301a.html', '\u0663a.html', '\u05e2\u05de\u05d5\u05d3-a.html', '\u05e2\u05de\u05d5\u05d3.a.html', '\u00e9-a.html', '\u05e2-a.html', 'a.html\u05e2', 'a.html\u00e9']) assert.deepEqual(pick('Is ' + x + ' right?'), ['mocks/n.htm'], x);
  for (const x of ['\u05d5\u05d1-a.html', '(a.html)', '\u05d4\u05d0\u05dd a.html?', '\u201ca.html\u201d']) assert.deepEqual(pick(x), ['mocks/n.htm', 'mockups/a.html'], x);
  assert.deepEqual(TMR.mockPick(['mockups/\u05e2a.html', 'mockups/a.html'], ['mockups/\u05e2a.html', 'mockups/a.html'], { text: '\u05e2a.html?', choices: [] }), ['mockups/\u05e2a.html']);
  /* signs in a name are only signs */
  assert.deepEqual(TMR.mockPick(['mockups/a(1)+.html'], ['mockups/a(1)+.html'], { text: 'See a(1)+.html', choices: [] }), ['mockups/a(1)+.html']);
});
test('outside: every changed file that nobody gave the builder, but no mockups', () => {
  assert.deepEqual(TMR.outside(['Src/Login/A.ts', 'src/log.ts', 'package.json'], ['src\\login\\']), ['src/log.ts', 'package.json']);
  assert.deepEqual(TMR.outside(['mockups/r1/a.html', 'Mocks/b.html', 'src/mockups/c.html', 'mockups.md'], ['lib']), ['src/mockups/c.html', 'mockups.md']);
  assert.deepEqual(TMR.outside(['דוחות/א.md', 'דוחות2/ב.md'], ['דוחות']), ['דוחות2/ב.md']);
  assert.deepEqual(TMR.outside(['a', 'b/c'], ['.']), []);
  assert.deepEqual(TMR.outside(['a'], ['']), ['a']);
  assert.deepEqual(TMR.outside(['a', '../b'], []), ['a', '../b']);
  assert.deepEqual(TMR.outside([], ['a']), []);
});

const team = (...rows) => [{ id: 'o', role: 'orchestrator' }, ...rows.map(([id, opener]) => ({ id, role: id[0] === 'b' ? 'builder' : id[0] === 'r' ? 'reviewer' : 'git', opener: opener || 'o' }))];
test('the last place is kept for a reviewer', () => {
  const lim = { builders: 4, reviewers: 1, all: 6 };
  const four = [{ role: 'orchestrator' }, ...['b1', 'b2', 'b3', 'b4'].map((id) => ({ id, role: 'builder' }))];
  assert.equal(TMR.place(four, lim, 'builder', 'o'), 'wait');
  assert.equal(TMR.place(four, lim, 'reviewer', 'b1'), 'ok');
});
test('a builder leaves the last place to a builder that has no reviewer yet', () => {
  const lim = { builders: 4, reviewers: 1, all: 6 };
  assert.equal(TMR.place(team(['b1'], ['r1', 'b1'], ['b2'], ['b3']), lim, 'builder', 'o'), 'wait');
  assert.equal(TMR.place(team(['b1'], ['r1', 'b1'], ['b2'], ['r2', 'b2']), lim, 'builder', 'o'), 'ok');
  assert.equal(TMR.place(team(['b1'], ['b2'], ['b3']), lim, 'builder', 'o'), 'ok');
});
test('a second reviewer leaves the last place to a builder that has none', () => {
  const lim = { builders: 2, reviewers: 2, all: 5 };
  assert.equal(TMR.place(team(['b1'], ['b2'], ['r1', 'b1']), lim, 'reviewer', 'b1'), 'wait');
  assert.equal(TMR.place(team(['b1'], ['b2'], ['r1', 'b1']), lim, 'reviewer', 'b2'), 'ok');
  assert.equal(TMR.place(team(['b1'], ['b2'], ['r1', 'b1']), { ...lim, all: 6 }, 'reviewer', 'b1'), 'ok');
  assert.equal(TMR.place(team(['b1'], ['r1', 'b1']), { ...lim, all: 4 }, 'reviewer', 'b1'), 'ok');
  assert.equal(TMR.place(team(['b1'], ['b2'], ['r1', 'b1'], ['r2', 'b2']), { ...lim, all: 6 }, 'reviewer', 'b1'), 'ok');
});
test('places: each number, and the whole', () => {
  const lim = { builders: 2, reviewers: 2, all: 6 };
  assert.equal(TMR.place(team(), lim, 'builder', 'o'), 'ok');
  assert.equal(TMR.place(team(['b1'], ['b2']), lim, 'builder', 'o'), 'wait');
  assert.equal(TMR.place(team(['b1'], ['b2'], ['r1', 'b1'], ['r2', 'b1']), lim, 'reviewer', 'b1'), 'wait');
  assert.equal(TMR.place(team(['b1'], ['b2'], ['r1', 'b1'], ['r2', 'b1']), lim, 'reviewer', 'b2'), 'ok');
  const full = team(['b1'], ['b2'], ['r1', 'b1'], ['r2', 'b1'], ['r3', 'b2']);
  assert.equal(TMR.place(full, lim, 'reviewer', 'b2'), 'wait');
  assert.equal(TMR.place(full, lim, 'git'), 'wait');
  assert.equal(TMR.place(full.slice(0, -1), lim, 'git'), 'ok');
});
test('for every size the start window offers, builders alone never fill the team', () => {
  for (const builders of [2, 3, 4, 5]) for (const reviewers of [1, 2, 3]) for (const all of [6, 8, 12]) {
    if (all < builders + 2) continue;
    const lim = { builders, reviewers, all }, open = team();
    while (TMR.place(open, lim, 'builder', 'o') === 'ok') open.push({ id: 'b' + open.length, role: 'builder', opener: 'o' });
    assert.equal(open.length, builders + 1);
    assert.equal(TMR.place(open, lim, 'reviewer', 'b1'), 'ok');
  }
});

const GB = { claude: 0.9, codex: 0.35, open: 1 };
test('memory of the default team', () => {
  const m = TMR.memory({ orchestrator: 'claude', builder: 'claude', reviewer: 'codex' }, { builders: 3, reviewers: 1, all: 8 }, { claude: .9, codex: .35, open: 1 }, 21);
  assert.equal(m.use.toFixed(1), '5.0'); assert.equal(m.fits, true);
  assert.equal(m.free, 21);
});
test('memory keeps 2 GB for the rest of the PC', () => {
  const at = (free) => TMR.memory({ orchestrator: 'claude', builder: 'claude', reviewer: 'codex' }, { builders: 3, reviewers: 1, all: 8 }, GB, free).fits;
  assert.equal(at(7), true);
  assert.equal(at(6.9), false);
});
test('memory counts no more agents than there are places', () => {
  const use = (builders, reviewers, all, who) => TMR.memory({ orchestrator: 'claude', builder: 'claude', reviewer: 'codex', ...who }, { builders, reviewers, all }, GB, 21).use.toFixed(2);
  /* the team of today: no place for a git reviewer */
  assert.equal(use(1, 1, 3), '2.15');
  assert.equal(use(4, 1, 6), '4.85');
  /* reviewers that take more than builders: 3 builders and 4 reviewers use more than 5 and 2 */
  assert.equal(use(5, 1, 8, { builder: 'codex', reviewer: 'open' }), '5.95');
});

test("every step in the design's words", () => {
  const all = {
    orchestrator: { reading: 'Reading the project', planning: 'Planning', watching: 'Watching', deciding: 'Deciding', finishing: 'Finishing' },
    builder: { preparing: 'Getting ready', building: 'Building', checking: 'Checking', fixing: 'Fixing', merging: 'Merging', merged: 'Merged' },
    reviewer: { reading: 'Reading', reported: 'Reported' },
    git: { solving: 'Solving a clash', checking: 'Checking the result', done: 'Done' },
  };
  for (const [role, steps] of Object.entries(all)) for (const [step, words] of Object.entries(steps)) assert.equal(TMR.step({ role, step }), words);
  assert.equal(TMR.step({ role: 'builder', step: 'review', round: 1 }), 'In review, round 1 of 3');
  assert.equal(TMR.step({ role: 'builder', step: 'review', round: 3 }), 'In review, round 3 of 3');
  assert.equal(TMR.ROUNDS, 3);
});
test('waiting comes before the step, and stopped before both', () => {
  const b = { role: 'builder', step: 'building' };
  assert.equal(TMR.step({ ...b, waits: 'place' }), 'Waiting for a place');
  assert.equal(TMR.step({ ...b, waits: 'memory' }), 'Waiting for memory');
  assert.equal(TMR.step({ ...b, waits: 'user' }), 'Waits for you');
  assert.equal(TMR.step({ ...b, waits: 'answer' }), 'Waits for an answer');
  assert.equal(TMR.step({ ...b, waits: '' }), 'Building');
  assert.equal(TMR.step({ ...b, waits: '', low: true }), 'Waiting for memory');
  assert.equal(TMR.step({ ...b, step: 'stopped', low: true }), 'Stopped');
  for (const role of ['orchestrator', 'builder', 'reviewer', 'git']) assert.equal(TMR.step({ role, step: 'stopped', waits: 'user' }), 'Stopped');
});

/* ---- the start window and the memory ---- */
test('memory counts the git reviewer by its own program', () => {
  const use = (git, lim = { builders: 3, reviewers: 1, all: 8 }) => TMR.memory({ orchestrator: 'claude', builder: 'claude', reviewer: 'codex', git }, lim, GB, 21).use.toFixed(2);
  assert.equal(use(undefined), '5.00');
  assert.equal(use('codex'), '5.00');
  assert.equal(use('open'), '5.65');
  /* one place left: it goes to whichever takes more */
  assert.equal(use('open', { builders: 1, reviewers: 1, all: 3 }), '2.80');
});
test('what an agent takes: typical numbers until one was measured, then the highest of the last five', () => {
  assert.deepEqual(TMR.takes(null), GB);
  assert.deepEqual(TMR.takes({ claude: 1.4, codex: 'x', open: 0, other: 3 }), { ...GB, claude: 1.4 });
  let l = [];
  for (const gb of [2, 1.1, 1.2, 1.3, 1.25]) l = TMR.peak(l, gb).last;
  assert.deepEqual(TMR.peak(l, 1), { last: [1.1, 1.2, 1.3, 1.25, 1], gb: 1.3 });
  assert.deepEqual(TMR.peak([2, 1.1], 1.5), { last: [2, 1.1, 1.5], gb: 2 });
  assert.deepEqual(TMR.peak('broken', 1), { last: [1], gb: 1 });
  assert.equal(TMR.peak([], 0.123456).gb, 0.12);
});
test('sizes in GB have one digit', () => {
  assert.deepEqual([0.35, 0.9, 1, 5.05, 21, 21.34].map(TMR.gbs), ['0.4 GB', '0.9 GB', '1 GB', '5.1 GB', '21 GB', '21.3 GB']);
});
test('one more agent opens when 2 GB stay free, also with what the newest ones will still take', () => {
  assert.equal(TMR.room(2.9, 0.9, []), true);
  assert.equal(TMR.room(2.8, 0.9, []), false);
  assert.equal(TMR.room(3.5, 0.9, [{ gb: 0.9, used: 0.3 }]), true);
  assert.equal(TMR.room(3.4, 0.9, [{ gb: 0.9, used: 0.3 }]), false);
  /* one that takes more than expected gives nothing back */
  assert.equal(TMR.room(2.9, 0.9, [{ gb: 0.9, used: 3 }]), true);
  /* it could not be read: a warning at most, never a block */
  assert.equal(TMR.room(0, 0.9, []), true);
});
test('team size: Default is 3, 1 and 8, Custom keeps what was picked and says when some wait', () => {
  const d = TMR.sizes(false, { builders: 5, reviewers: 3, all: 12 });
  assert.deepEqual(d.lim, { builders: 3, reviewers: 1, all: 8 });
  assert.equal(d.text, 'Up to 3 builders, 1 reviewer for each, 8 agents in all.');
  const c = TMR.sizes(true, { builders: 4, reviewers: 2, all: 8 });
  assert.deepEqual(c.lim, { builders: 4, reviewers: 2, all: 8 });
  assert.equal(c.text, 'Up to 4 builders, 2 reviewers for each, 8 agents in all. All at once is 13, so some wait.');
  assert.deepEqual(c.all, [{ n: 6, ok: true }, { n: 8, ok: true }, { n: 12, ok: true }]);
  /* a reviewer can always open: 5 builders and 6 agents do not go together */
  const f = TMR.sizes(true, { builders: 5, reviewers: 1, all: 6 });
  assert.deepEqual([f.lim, f.all[0]], [{ builders: 5, reviewers: 1, all: 8 }, { n: 6, ok: false }]);
  assert.deepEqual(TMR.limits(f.lim), f.lim);
  /* numbers the window does not offer */
  assert.deepEqual(TMR.sizes(true, { builders: 1, reviewers: 9, all: 7 }).lim, { builders: 3, reviewers: 1, all: 8 });
  assert.deepEqual(TMR.sizes(true, null).lim, { builders: 3, reviewers: 1, all: 8 });
});
test('the memory line: fits, too little for several builders, too little for the team of today, not known', () => {
  const m = (use, free) => ({ use, free, fits: use <= free - 2 });
  assert.deepEqual(TMR.memLine(m(5, 21), true), { low: false, part: 5 / 21, text: 'The whole team can use about 5 GB. 21 GB is free, so it fits.' });
  assert.deepEqual(TMR.memLine(m(5, 5.5), true), { low: true, part: 5 / 5.5, text: 'The whole team can use about 5 GB, and 5.5 GB is free. Nova keeps 2 GB for your PC, so some wait.' });
  /* that team does not wait for memory */
  const old = TMR.memLine(m(2.15, 3), false);
  assert.equal(old.low, true);
  assert.equal(old.text, 'The whole team can use about 2.2 GB, and 3 GB is free. Your PC may get slow.');
  assert.deepEqual(TMR.memLine(m(5, 0), true), { low: false, part: 0, text: 'The whole team can use about 5 GB.' });
  assert.equal(TMR.memLine(m(9, 3), true).part, 1);
});
const PICK = { manager: 'claude', builder: 'claude', reviewer: 'codex' };
test('the switch: off without a wish, refused with the reason, and the wish is no yes', () => {
  const s = (x) => TMR.start({ pick: PICK, on: ['claude', 'codex'], several: true, can: { inner: 0 }, codex: 'on', ...x });
  assert.deepEqual([s({ several: false }).several, s({}).several, s({ can: null }).several], [false, true, true]);
  const r = s({ can: { why: 'This project has submodules.' } });
  assert.deepEqual([r.several, r.why], [false, 'This project has submodules.']);
  /* the reason also shows while it is off */
  assert.equal(s({ several: false, can: { why: 'No.' } }).why, 'No.');
});
test('Codex is no builder while its own sandbox is off, and only with the switch on', () => {
  const s = (x) => TMR.start({ pick: { ...PICK, builder: 'codex' }, on: ['codex', 'open', 'claude'], several: true, can: { inner: 0 }, codex: 'off', ...x });
  const r = s({});
  assert.deepEqual([r.several, r.who.builder, r.no], [true, 'open', ['codex']]);
  assert.match(r.warn, /Codex cannot be a builder/);
  /* the team of today: as ever, with the user's own pick */
  const o = s({ several: false });
  assert.deepEqual([o.who, o.no, o.warn], [{ manager: 'claude', builder: 'codex', reviewer: 'codex' }, [], '']);
  /* with it on it may, and when Nova cannot tell it may, with a word about it */
  assert.deepEqual([s({ codex: 'on' }).who.builder, s({ codex: 'on' }).no, s({ codex: 'on' }).warn], ['codex', [], '']);
  assert.deepEqual([s({ codex: 'unknown' }).who.builder, s({ codex: 'unknown' }).no], ['codex', []]);
  assert.match(s({ codex: 'unknown' }).warn, /could not see/);
  assert.equal(s({ codex: 'unknown', pick: PICK }).warn, '');
  /* nobody else is on */
  const a = s({ on: ['codex'] });
  assert.equal(a.several, false);
  assert.match(a.why, /Only Codex is on/);
  /* it is not on at all: no word about it */
  assert.deepEqual([s({ on: ['claude'], pick: { manager: 'claude', builder: 'claude', reviewer: 'claude' } }).warn], ['']);
});
test('the git reviewer writes files too: not Codex, unless its sandbox is on', () => {
  const g = (codex, builder = 'claude', reviewer = 'codex') => TMR.joiner({ builder, reviewer }, codex);
  assert.deepEqual([g('on'), g('off'), g('unknown'), g('off', 'open', 'claude')], ['codex', 'claude', 'claude', 'claude']);
  assert.equal(TMR.start({ pick: PICK, on: ['claude', 'codex'], several: true, can: null, codex: 'off' }).who.git, 'claude');
});
test('flags: what each program starts with in each role, with the permission switch on and off', () => {
  const F = TMR.flags;
  assert.match(F('claude', 'builder', true), /--dangerously-skip-permissions/);
  assert.match(F('claude', 'git', true), /--dangerously-skip-permissions/);
  assert.doesNotMatch(F('claude', 'reviewer', true), /dangerously/);
  assert.doesNotMatch(F('claude', 'git', false), /dangerously/);
  assert.match(F('codex', 'builder', true), / -a never\b.* -s workspace-write\b/);
  assert.match(F('codex', 'git', true), / -a never\b.* -s workspace-write\b/);
  assert.match(F('codex', 'orchestrator', true), / -a never\b/);
  assert.match(F('codex', 'reviewer', true), /--dangerously-bypass-approvals-and-sandbox/);
  assert.doesNotMatch(F('codex', 'reviewer', true), /-s read-only/);
  assert.doesNotMatch(F('codex', 'reviewer', false), /never|bypass/);
  assert.match(F('open', 'reviewer', true), / --auto\b/);
  /* the whole table, where the lines above leave something open. A Codex that may do all has no other word about it: it refuses both */
  const W = ' -s workspace-write -c "sandbox_workspace_write.network_access=false" -c "sandbox_workspace_write.writable_roots=[]"', all = (id, free) => ['orchestrator', 'builder', 'reviewer', 'git'].map((r) => F(id, r, free));
  assert.deepEqual(all('claude', true), ['', ' --dangerously-skip-permissions', '', ' --dangerously-skip-permissions']);
  assert.deepEqual(all('codex', true), [' -a never -s read-only', ' -a never' + W, ' --dangerously-bypass-approvals-and-sandbox', ' -a never' + W]);
  assert.deepEqual(all('open', true), Array(4).fill(' --auto'));
  assert.deepEqual([all('claude', false), all('codex', false), all('open', false)], [Array(4).fill(''), [' -s read-only', W, ' -s read-only', W], Array(4).fill('')]);
  /* the team of three and a helper have no such role */
  for (const id of ['claude', 'codex', 'open']) for (const env of ['manager', 'builder', 'reviewer', 'helper', '']) assert.equal(F(id, TMR.roleOf(env), true), '', id + env);
});
test('the line under the permission switch: every agent, and what it means for the programs that are picked', () => {
  const lead = 'For every agent: orchestrator, builders and reviewers. You are asked only for decisions, and before a push.', run = 'Builders and the git reviewer run commands and change files without asking. A command could reach outside their copy.';
  const who = (builder, reviewer = 'open', git = reviewer, manager = 'open') => ({ manager, builder, reviewer, git }), L = TMR.freeLine;
  /* off: what it would do, never as if it did */
  const off = 'This is off, so whether an agent asks is up to its own settings. When it is on, no agent asks: orchestrator, builders and reviewers. You are then asked only for decisions, and before a push.';
  assert.equal(L(false, who('claude'), ''), off + ' A command could then reach outside their copy.');
  assert.equal(L(true, who('open'), 'bypassPermissions'), lead + ' ' + run);
  /* a Claude that does not ask keeps the user's own MCP servers, whichever way it came to that; and it shows a warning once */
  const tools = 'Claude can also use the tools you connected to it (MCP servers) without asking, and Nova does not hold those back.';
  for (const w of [who('claude'), who('open', 'claude')]) {
    for (const mode of ['', 'acceptEdits', 'bypassPermissions']) { has(L(true, w, mode), lead, tools); assert.ok(!L(false, w, mode).includes(tools), mode); }
    assert.match(L(true, w, 'acceptEdits'), /The first time, Claude shows a warning in its window, and you have to accept it there\./); assert.ok(!L(true, w, 'bypassPermissions').includes('warning'));
  }
  /* a Claude that only reads asks nothing anyway */
  assert.ok(!/MCP|warning/.test(L(true, who('open', 'claude', 'open', 'claude'), '')));
  const own = ' Claude already works without asking: its own settings say so. A command could reach outside their copy.'; has(L(true, who('claude'), 'bypassPermissions'), lead + own); assert.equal(L(false, who('claude'), 'bypassPermissions'), off + own);
  /* that says nothing about a git reviewer of another program */
  const git = 'The git reviewer runs commands and changes files without asking too.';
  for (const g of ['codex', 'open']) has(L(true, who('claude', g), 'bypassPermissions'), own + ' ' + git); assert.ok(!L(true, who('claude', 'codex', 'claude'), 'bypassPermissions').includes(git));
  /* in auto it checks by itself what it does, and the switch takes that away too: so the switch is not said to change nothing */
  has(L(false, who('claude'), 'auto'), 'Claude already works without asking: its own settings say so.');
  assert.equal(L(true, who('claude'), 'auto'), L(true, who('claude'), 'acceptEdits'));
  /* a Codex reviewer, and only a reviewer */
  const box = "Codex reviewers run without Codex's sandbox, so they can run the project's tests, and could reach anything on this PC.";
  const mcp = 'They can also use the tools you connected to Codex (MCP servers) without asking, and Nova does not hold those back.';
  has(L(true, who('claude', 'codex'), ''), box + ' ' + mcp); for (const w of [who('codex'), who('open', 'open', 'codex'), who('open', 'open', 'open', 'codex')]) assert.ok(!L(true, w, '').includes('MCP')); assert.ok(!L(false, who('claude', 'codex'), '').includes('sandbox')); assert.ok(!L(true, who('codex', 'claude'), '').includes('sandbox'));
  /* the websites, while agents have the browser */
  const web = "Agents may open any website in Nova's browser, also where you are signed in.";
  has(L(true, who('open'), '', { web: true }), web); assert.ok(!L(true, who('open'), '', { web: false }).includes('website')); assert.ok(!L(false, who('open'), '', { web: true }).includes('website'));
  /* Git, for a Codex: held back by Nova's hook in any role; without it a reviewer by nothing, and the others by Codex's sandbox. Not a word before Nova knows which */
  const held = "Codex agents are held back from Git by Nova's guard. If Codex asks to review Nova's hooks, open a Codex window and accept it before you start.", loose = "Nothing but their instructions keeps a Codex reviewer from Git. Settings > Agents installs Nova's guard for Codex.";
  for (const w of [who('codex'), who('open', 'codex', 'open'), who('open', 'open', 'codex'), who('open', 'open', 'open', 'codex')]) {
    has(L(true, w, '', { guard: true }), held); assert.equal(L(true, w, '', { guard: false }).includes(loose), w.reviewer === 'codex'); if (w.reviewer !== 'codex') assert.ok(!/from Git/.test(L(true, w, '', { guard: false })));
    for (const x of [L(true, w, '', { guard: null }), L(true, w, ''), L(false, w, '', { guard: false })]) assert.ok(!/Git\b/.test(x), x);
  }
  assert.ok(!/Git\b/.test(L(true, who('claude'), '', { guard: false })));
  for (const w of [who('claude', 'codex'), who('codex', 'claude')]) for (const guard of [true, false]) assert.doesNotMatch(L(true, w, '', { web: true, guard }), /[\u2013\u2014]|  |undefined/);
});
test('the note: what the copies have and what they do not', () => {
  const end = 'Nova asks before it commits or pushes.';
  assert.equal(TMR.noteLine(2, 0), 'The builders also see your 2 uncommitted files. ' + end);
  assert.equal(TMR.noteLine(1, 1), 'The builders also see your 1 uncommitted file. 1 git project inside this one is left out of their copies. ' + end);
  assert.equal(TMR.noteLine(0, 3), '3 git projects inside this one are left out of their copies. ' + end);
  assert.equal(TMR.noteLine(0, 0), end);
});
test('the choices of last time, whatever is stored', () => {
  const first = { who: { manager: 'claude', builder: 'codex', reviewer: 'claude' }, rounds: 0, several: false, free: true, custom: false, lim: { builders: 3, reviewers: 1, all: 8 } };
  for (const s of [null, undefined, 'x', { manager: 'gone', rounds: 4, several: 'yes', free: 1, lim: 'x' }]) assert.deepEqual(TMR.lastTime(s, ['claude', 'codex']), first);
  /* as today's team stored them */
  assert.deepEqual(TMR.lastTime({ manager: 'codex', builder: 'claude', reviewer: 'claude', rounds: 5 }, ['claude', 'codex']), { ...first, who: { manager: 'codex', builder: 'claude', reviewer: 'claude' }, rounds: 5 });
  const all = { manager: 'codex', builder: 'claude', reviewer: 'codex', rounds: 3, several: true, free: true, custom: true, lim: { builders: 5, reviewers: 2, all: 12 } };
  const { manager, builder, reviewer, ...rest } = all, who = { manager, builder, reviewer };
  /* working without asking is on until the user turns it off, and then stays as they left it */
  for (const free of [true, false]) {
    assert.deepEqual(TMR.lastTime({ ...all, free }, ['claude', 'codex']), { who, ...rest, free });
    assert.deepEqual(TMR.toKeep({ who, ...rest, free, can: null, mem: 3 }), { ...all, free });
  }
  const { free, ...before } = all; assert.equal(TMR.lastTime(before, ['claude', 'codex']).free, true, 'an older Nova did not keep it');
});
test('Start waits for a goal, and with several builders until the project was looked at', () => {
  for (const [goal, several, can, is] of [['x', false, null, true], ['  ', false, null, false], ['x', true, null, false], ['x', true, { inner: 0 }, true], ['x', true, { why: 'No.' }, true], ['', true, { inner: 0 }, false]])
    assert.equal(TMR.mayStart(goal, several, can), is, JSON.stringify([goal, several, can]));
});
test('a command whose suggestion is still on its way is not kept as empty', () => {
  assert.deepEqual([TMR.keeps('', true), TMR.keeps('npm ci', true), TMR.keeps('', false)], [false, true, true]);
});
test('the tip of a program names what stays free for the PC', () => {
  assert.equal(TMR.tip(0.9, 21), 'One takes about 0.9 GB. 21 GB is free.');
  assert.equal(TMR.tip(0.9, 2.5), 'One takes about 0.9 GB, and 2.5 GB is free. That leaves less than the 2 GB that should stay free for your PC.');
  assert.equal(TMR.tip(0.9, 0), 'One takes about 0.9 GB.');
});
test('the command that gets a copy ready, by the lock file', () => {
  const g = (...files) => TMR.setupOf((f) => files.includes(f));
  assert.equal(g('package.json', 'package-lock.json'), 'npm ci');
  assert.equal(g('package.json', 'pnpm-lock.yaml'), 'pnpm install --frozen-lockfile');
  assert.equal(g('package.json', 'yarn.lock'), 'yarn install');
  assert.equal(g('package.json', 'bun.lock'), 'bun install --frozen-lockfile');
  /* npm install would add a lock file that nobody owns */
  assert.equal(g('package.json'), 'npm install --no-package-lock');
  assert.equal(g('Cargo.toml', 'package-lock.json'), '');
});

/* ---- what the engine decides ---- */
const T = (id, files, more = {}) => ({ id, title: 'T' + id, task: 'do ' + id, files: [].concat(files), needs: [], ...more });
const A = (id, role, more = {}) => ({ id, role, opener: role === 'reviewer' ? 'b1' : 'o', step: 'building', box: [], waits: '', ...more });
test('replan: only Nova says how far a task is', () => {
  const old = [T('1', 'a', { st: 'done', by: 'b1' }), T('2', 'b', { st: 'now', by: 'b2' }), T('3', 'c', { st: 'next' })];
  /* 1 is left out and stays, 2 has another text and says it is done, 3 is out, 4 is new */
  const r = TMR.replan(old, [T('2', 'b', { task: 'other', st: 'done' }), T('4', 'a', { st: 'done' })]);
  assert.deepEqual(r.tasks.map((t) => [t.id, t.st, t.by]), [['1', 'done', 'b1'], ['2', 'now', 'b2'], ['4', 'next', undefined]]);
  assert.deepEqual([r.gone, r.changed, r.files, r.stays], [['3'], ['2'], [], []]);
  const s = TMR.replan(old, [T('1', 'z', { task: 'again' }), T('2', ['b', 'd']), T('3', 'c')]);
  assert.deepEqual([s.tasks[0].task, s.tasks[0].files, s.stays, s.files], ['do 1', ['a'], ['1'], ['2']]);
  assert.equal(TMR.replan(old, []).ok, false);
  assert.equal(TMR.replan(old, 'x').ok, false);
  assert.equal(TMR.replan([], [null]).ok, false);
});
test('owner: the open task that has a file, never the one that asks', () => {
  const l = [T('1', 'a', { st: 'now' }), T('2', 'B', { st: 'next' }), T('3', 'c', { st: 'done' })];
  assert.equal(TMR.owner(l, 'b/x.js', '1').id, '2');
  assert.equal(TMR.owner(l, 'a/x.js', '1'), undefined);
  assert.equal(TMR.owner(l, 'c', '1'), undefined);
});
test('fill: the git reviewer, a reviewer, then the builders in the order of the plan', () => {
  const lim = { builders: 3, reviewers: 1, all: 8 }, tasks = [T('1', 'a'), T('2', 'b')];
  const o = A('o', 'orchestrator'), b1 = A('b1', 'builder', { task: '9' }), p = (id, role, task) => A(id, role, { task, waits: 'place' });
  const S = { tasks, agents: [o, b1, p('b3', 'builder', '2'), p('b2', 'builder', '1'), p('r1', 'reviewer'), p('g1', 'git')] };
  const seen = [];
  for (let r; (r = TMR.fill(S, lim)); r.a.waits = '') seen.push(r.a.id);
  assert.deepEqual(seen, ['g1', 'r1', 'b2', 'b3']);
});
test('fill: a builder with nothing to do gets the next task, or makes way', () => {
  const lim = { builders: 2, reviewers: 1, all: 4 }, o = A('o', 'orchestrator'), free = A('b1', 'builder', { step: 'merged' }), b2 = A('b2', 'builder');
  const next = A('b3', 'builder', { waits: 'place', task: '1' }), r = TMR.fill({ tasks: [T('1', 'a')], agents: [o, free, b2, next] }, lim);
  assert.deepEqual([r.a.id, r.use.id, r.drop], ['b3', 'b1', null]);
  const rev = A('r1', 'reviewer', { waits: 'place', opener: 'b2' }), git = A('g1', 'git');
  const q = TMR.fill({ tasks: [], agents: [o, free, b2, git, rev] }, lim);
  assert.deepEqual([q.a.id, q.use, q.drop.id], ['r1', null, 'b1']);
  /* one that waits for the user gets no task and does not make way */
  const held = { ...free, waits: 'user' };
  assert.equal(TMR.fill({ tasks: [T('1', 'a')], agents: [o, held, next] }, lim).use, null);
  assert.equal(TMR.fill({ tasks: [T('1', 'a')], agents: [o, held, b2, next] }, lim), null);
  assert.equal(TMR.fill({ tasks: [], agents: [o, held, b2, git, rev] }, { ...lim, all: 9 }).drop, null);
  /* closed windows and stopped agents take no place */
  assert.equal(TMR.fill({ tasks: [], agents: [o, { ...free, gone: true }, b2, { ...git, step: 'stopped' }, rev] }, lim).drop, null);
  assert.equal(TMR.fill({ tasks: [], agents: [o, b2] }, lim), null);
});
test('limits: a reviewer can always open', () => {
  assert.deepEqual(TMR.limits(), { builders: 3, reviewers: 1, all: 8 });
  assert.deepEqual(TMR.limits({ builders: 5, reviewers: 9, all: 6 }), { builders: 5, reviewers: 3, all: 7 });
  assert.deepEqual(TMR.limits({ builders: 'x', reviewers: 0, all: 99 }), { builders: 3, reviewers: 1, all: 12 });
});
test('verdict: out of rounds is never an approval', () => {
  assert.deepEqual([[[0, 0], 3], [[0, 1], 2], [[0, 1], 3], [[2], 1]].map(([l, r]) => TMR.verdict(l, r).next), ['merge', 'fix', 'decide', 'fix']);
});
test('unsaid: a reason or a repair for every file that is missing', () => {
  assert.deepEqual(TMR.unsaid(['a', 'b/C', 'd'], [{ file: 'B\\c', reason: 'x' }, { file: 'a', reason: ' ' }], ['d']), ['a']);
});
test('back: the first commit from before a result that wrote something', () => {
  const put = (files, before) => ({ t: 'put', files, before });
  assert.equal(TMR.back(null, put([], 'x')), null);
  assert.equal(TMR.back(null, put(['a'], 'x')), 'x');
  assert.equal(TMR.back('x', put(['b'], 'y')), 'x');
  assert.equal(TMR.back(null, { t: 'clash', files: ['a'], before: null }), null);
});
test('owes: what an agent has still to do', () => {
  const o = A('o', 'orchestrator'), b = A('b1', 'builder'), S = { agents: [o, b], asks: [], tasks: [] };
  assert.equal(TMR.owes(S, o), 'plan');
  S.tasks = [T('1', 'a', { st: 'now' })];
  assert.deepEqual([TMR.owes(S, o), TMR.owes(S, b)], ['', 'finish']);
  S.tasks[0].decide = 'rounds'; assert.equal(TMR.owes(S, o), 'decide');
  S.tasks = [T('1', 'a', { st: 'done' })]; assert.equal(TMR.owes(S, o), 'goal');
  assert.equal(TMR.owes({ ...S, asks: [{ id: 'q9', from: 'b1', to: 'user', kind: 'ask', st: 'open' }] }, o), '');
  assert.equal(TMR.owes({ ...S, finish: true }, o), '');
  b.step = 'review'; assert.equal(TMR.owes(S, b), '');
  b.ask = true; assert.equal(TMR.owes(S, b), 'reviewers');
  b.box = [{ kind: 'note' }]; assert.equal(TMR.owes(S, b), 'reviewers');
  b.box.push({ kind: 'work' }); assert.equal(TMR.owes(S, b), 'get');
  TMR.ask({ ...S, agents: [o, b] }, b, 1, 'x'); assert.equal(TMR.owes(S, o), 'get');
  o.box = []; assert.equal(TMR.owes(S, o), 'answer');
});
test('stuck: nothing is typed unless the agent itself said that its turn ended', () => {
  const x = { secs: 20, met: true, owes: 'finish', stop: true, keys: false, told: 0, user: false, ended: false };
  const is = (m) => TMR.stuck({ ...x, ...m });
  assert.equal(is({}), 'remind');
  assert.equal(is({ told: 1 }), 'reopen');
  for (const m of [{ secs: 14 }, { slow: true }, { owes: '' }, { keys: true }, { user: true }, { user: true, ended: true }, { stop: false }]) assert.equal(is(m), '');
  assert.equal(is({ stop: false, secs: 120 }), 'look');
  assert.equal(is({ met: false, secs: 60 }), 'look');
  assert.equal(is({ ended: true, owes: '' }), 'reopen');
});
test('dropped: work that came in or was there before, and is not in the result', () => {
  const x = { came: ['a', 'B'], had: ['c', 'a'], now: ['b', 'other'], all: ['b', 'C'] };
  assert.deepEqual(TMR.dropped(x.came, x.had, x.now, x.all), ['a']);
  assert.deepEqual(TMR.dropped(['a'], ['c'], ['a'], ['a']), ['c']);
  assert.deepEqual(TMR.dropped([], [], ['x'], ['x']), []);
});
test('owes: a held task is a decision, and a merge that is not over is no goal yet', () => {
  const o = A('o', 'orchestrator'), S = { agents: [o], asks: [], tasks: [T('1', 'a', { st: 'next', held: true }), T('2', 'b', { st: 'now' })] };
  assert.equal(TMR.owes(S, o), 'decide');
  S.tasks = [T('1', 'a', { st: 'done' })];
  assert.deepEqual([TMR.owes(S, o), TMR.owes({ ...S, job: {} }, o), TMR.owes({ ...S, short: true }, o)], ['goal', '', '']);
});
test('folder: a task title as one folder name that Windows takes', () => {
  const is = (title, want) => assert.equal(TMR.folder({ id: '7', title }), want, title);
  is('Login page', 'Login-page');
  is('דף כניסה', 'דף-כניסה');
  is('../../up', 'up'); is('a/b\\c:d', 'a-b-c-d'); is('C:\\x', 'C-x'); is('..', 'task-7'); is('', 'task-7'); is('???', 'task-7');
  is('end. ', 'end'); is('.git', 'git'); is('a..b', 'a..b'); is('~home', 'home'); is('100% "new" <b>', '100-new-b');
  for (const d of ['con', 'NUL', 'Com1', 'lpt9', 'aux.html', 'com\u00b9']) is(d, 'task-' + d);
  is('node_modules', 'task-node_modules');
  const long = TMR.folder({ id: '7', title: 'x'.repeat(39) + ' \u{20000}'.repeat(30) });
  assert.ok(long.isWellFormed() && [...long].length <= 40);
  assert.equal(TMR.folder({ id: '../x', title: '' }), 'task-x');
  for (const t of ['a', '..', 'x. .', '\u0000', '\u202e/', 'mockups/../..']) { const f = TMR.folder({ id: '', title: t }); assert.ok(f && TMR.path(f) !== null && !/[\\/:]/.test(f), t + ' ' + f); }
});

const has = (s, ...words) => { for (const w of words) assert.ok(String(s).includes(w), `"${s}" does not name ${w}`); };
/* a team at work, as the engine has it */
const crew = (more = {}) => ({
  id: 't1abc234', cwd: 'C:/p', goal: 'g', who: { orchestrator: 'claude', builder: 'claude', reviewer: 'codex', git: 'claude' }, lim: TMR.limits({}), free: false, setup: '', check: '', facts: '', st: 'run', m: 'C:/w/m', start: 'c0', head: 'c1', n: {},
  tasks: [T('1', 'a', { st: 'done' }), T('2', 'b', { st: 'now' })], asks: [], work: ['a'], put: [], before: null, kept: [], modes: [], sum: '', finish: false, refused: false, trees: new Set(['m', 'b2']), job: null, queue: [],
  agents: [A('o', 'orchestrator', { t: { sid: 's1' }, box: [] }), A('b1', 'builder', { step: 'merged', gone: true, last: 'long', box: [{ kind: 'work', text: 'x' }] }), A('b2', 'builder', { opener: 'o', t: { sid: 's2' }, box: [], mark: 3, quiet: 9 })], ...more });
test('keep: the team as plain data, without what a window or a moment is', () => {
  const S = crew(), b2 = S.agents[2]; S.queue = [b2]; S.job = { kind: 'merge', a: b2, g: null, undo: Promise.resolve(), text: 'x' };
  const k = TMR.keep(S, (a) => a.t.sid), r = JSON.parse(JSON.stringify(k));
  assert.deepEqual([k.v, k.trees, k.queue, k.job, k.agents.map((a) => a.sid)], [2, ['m', 'b2'], ['b2'], { kind: 'merge', a: 'b2', g: '' }, ['s1', undefined, 's2']]);
  assert.ok(!('t' in k.agents[2]) && !('mark' in k.agents[2]) && !('quiet' in k.agents[2]) && k.agents[1].box.length === 0 && !('last' in k.agents[1]));
  assert.ok(TMR.kept(r));
  for (const bad of [null, {}, { ...r, v: 1 }, { ...r, id: '..' }, { ...r, cwd: '' }, { ...r, tasks: null }, { ...r, agents: r.agents.slice(1) }, { ...r, agents: [{ ...r.agents[0], step: 'stopped' }] }]) assert.equal(!!TMR.kept(bad), false);
});
test('offer: says how far it was, what waits, and that its agents do not ask', () => {
  const k = TMR.keep(crew(), () => ''); has(TMR.offer(k, 'shop'), 'in shop', '1 of 2 tasks merged'); assert.ok(!/without asking|waits/.test(TMR.offer(k, 'shop')));
  /* also a team of the version before, whose switch was for its builders only: the same kept form, with free and nothing new */
  const free = TMR.offer({ ...k, free: true }, 'shop', '', { web: true });
  has(free, '"Work without asking me for permission" is on for this team. It covers every agent now: orchestrator, builders and reviewers work without asking.', "Codex reviewers run without Codex's sandbox", 'They can also use the tools you connected to Codex (MCP servers) without asking', "any website in Nova's browser"); assert.ok(!free.includes('Builders do not ask'));
  const less = TMR.offer({ ...k, free: true, who: { ...k.who, reviewer: 'claude' } }, 'shop'); has(less, 'It covers every agent now'); assert.ok(!/sandbox|MCP|website/.test(less));
  assert.ok(!/sandbox|website|every agent/.test(TMR.offer(k, 'shop', '', { web: true })));
  has(TMR.offer({ ...k, asks: [{ id: 'q1', from: 'b2', to: 'user', kind: 'ask', st: 'open', at: 1 }] }, 'shop'), '1 question waits for you');
  has(TMR.offer(k, 'shop', 'In use.'), 'could not go on. In use.');
  const run = { ...k, setup: 'npm ci', check: 'npm test' }; has(TMR.offer(run, 'shop'), 'Nova runs "npm ci" in each copy and "npm test" to check the work'); assert.ok(!/Nova runs/.test(TMR.offer({ ...k, setup: '', check: '' }, 'shop')));
  /* git has more than the settings: no number of theirs */
  const old = TMR.offer(run, 'shop', '', { old: true }); has(old, 'Some of its work is merged'); assert.ok(!/\d of|\d task/.test(old));
  has(TMR.offer(k, 'shop', '', { fresh: true }), 'only one team', 'before you start another'); const gone = TMR.offer(run, 'shop', '', { gone: true }); has(gone, 'not there now', 'stays in its own folders'); assert.ok(!/Nova runs/.test(gone));
  assert.ok(!/without asking/.test(TMR.offer({ ...k, free: 'yes' }, 'shop')));
  /* it was paused: Go on ends that too, where it can go on */
  const held = TMR.keep(crew({ paused: true }), () => ''); assert.equal(held.paused, true); has(TMR.offer(held, 'shop'), ' It was paused, and "Go on" ends the pause too.');
  for (const [r, x] of [[k, {}], [{ ...k, paused: 'yes' }, {}], [held, { gone: true }]]) assert.ok(!/paused/.test(TMR.offer(r, 'shop', '', x)));
});
test('endAsk: how many tasks and files go, and only what the project does not have', () => {
  const S = crew({ work: ['a', 'b', 'c'], put: ['A'] }), x = TMR.endAsk(S, true); has(x.title, 'Stop'); has(x.text, '1 task ', '2 changed files', '1 file is in your project already', 'this task in 2 files for good');
  const y = TMR.endAsk(crew({ st: 'stopped' }), false); has(y.title, 'Close'); assert.equal(y.buttons[0][1], 'Not now'); assert.ok(!/not merged stays/.test(y.text));
  const z = TMR.endAsk(crew({ work: ['a', 'b'], put: [], old: true }), false); has(z.text, "The team's work is merged", '2 changed files', 'this work in 2 files for good'); assert.ok(!/task/.test(z.text));
  has(TMR.endAsk(crew({ work: ['a'], put: [], cut: true }), false).text, 'not all of it is in your project yet: 1 changed file', 'may be in your project already');
  for (const q of [x, y, z]) { assert.equal(q.buttons.find((b) => b[3])[0], 'cancel'); assert.ok(!/[\u2013\u2014]/.test(q.text)); }
});
test('ended and putLine: each folder and version once, and nothing to say is no text', () => {
  assert.equal(TMR.ended({}), ''); has(TMR.ended({ stay: ['C:/w/b2'], kept: [{ at: 'a.nova' }], before: ['0123456789abcdef'], shown: ['mockups/x'] }), 'C:/w/b2.', 'a.nova', '0123456789ab.', 'mockups/x');
  has(TMR.putLine(1, '', 'D'), '1 file, not committed'); has(TMR.putLine(0, 'In use.', 'D'), 'is not in your project', 'In use.', 'still in D'); has(TMR.putLine(2, 'In use.', 'D'), 'Only a part', '2 files');
});

/* ---- the tree: who works for whom, for the map and for Nova AI ---- */
const say = (id, role, step, more = {}) => ({ id, role, opener: id === 'o' ? '' : role === 'reviewer' ? 'b1' : 'o', step, waits: '', task: '', round: 0, t: { w: id }, ...more });
/* the picked mockup's team: builder 1 in review with two reviewers, builder 2 waits for the user, builder 3 builds, task 4 waits */
const drawn = (more = {}) => ({ id: 't1', st: 'run', lim: { builders: 3, reviewers: 2, all: 8 }, asks: [], work: [], put: [], kept: [], modes: [], shown: [],
  tasks: [task('1', ['src/auth'], [], { title: 'Limit login', st: 'now', round: 1 }), task('2', ['src/pages/history'], [], { title: 'Login history page', st: 'now' }), task('3', ['src/mail'], [], { title: 'Mail', st: 'now' }), task('4', ['docs'], ['1', '2', '3'], { title: 'Docs', st: 'next' })],
  agents: [say('o', 'orchestrator', 'watching'), say('b1', 'builder', 'review', { task: '1', round: 1 }), say('b2', 'builder', 'building', { task: '2', waits: 'user' }), say('b3', 'builder', 'building', { task: '3' }),
    say('r1', 'reviewer', 'reading', { task: '1', look: 'does it do what the task says' }), say('r2', 'reviewer', 'reported', { task: '1', look: 'can it be got around', report: { n: 1 } })], ...more });
const row = (S, id) => TMR.flat(TMR.tree(S)).find((r) => r.id === id);
const ask = (id, from, more = {}) => ({ id, from, to: 'user', st: 'open', kind: 'ask', text: 'Which one?', choices: ['A', 'B'], files: [], at: +id.slice(1), own: true, told: [], ...more });

test('tree: a row for each task in the plan\'s order, with the reviewers under their builder', () => {
  const S = drawn(), l = TMR.tree(S);
  assert.deepEqual(l.map((r) => [r.id, r.name, r.step, r.small, r.at]), [['t:1', 'Builder 1', 'In review, round 1 of 3', 'Limit login', 3], ['t:2', 'Builder 2', 'Waits for you', 'Login history page', 1], ['t:3', 'Builder 3', 'Building', 'Mail', 1], ['t:4', 'Task 4', 'Waits for tasks 1 to 3', 'Docs', null]]);
  assert.deepEqual(l[0].kids.map((r) => [r.id, r.name, r.step, r.small, r.at]), [['a:r1', 'Reviewer 1', 'Reading', 'Looks at: does it do what the task says', null], ['a:r2', 'Reviewer 2', 'Reported, 1 problem', 'Looks at: can it be got around', null]]);
  assert.deepEqual(TMR.flat(l).map((r) => [r.id, r.busy, r.user, r.dim]), [['t:1', true, false, false], ['a:r1', true, false, false], ['a:r2', false, false, false], ['t:2', false, true, false], ['t:3', true, false, false], ['t:4', false, false, true]]);
  /* the narrow group has no place for the orchestrator's window beside the tree */
  assert.deepEqual(TMR.tree(S, true).map((r) => r.id), ['o', 't:1', 't:2', 't:3', 't:4']);
});
test('tree: a task keeps its row whoever has it, and says why nobody does', () => {
  const S = drawn();
  const waits = (needs, ...done) => { S.tasks[3].needs = needs; for (const t of S.tasks.slice(0, 3)) t.st = done.includes(t.id) ? 'done' : 'now'; return row(S, 't:4').step; };
  assert.deepEqual([waits(['2']), waits(['1', '2']), waits(['1', '3']), waits(['1', '2', '3'], '2'), waits(['1'], '1')], ['Waits for task 2', 'Waits for tasks 1 and 2', 'Waits for tasks 1 and 3', 'Waits for tasks 1 and 3', 'Waiting for a place']);
  S.agents.push(say('b4', 'builder', 'preparing', { task: '4', waits: 'memory', t: null }));
  assert.deepEqual([row(S, 't:4').name, row(S, 't:4').step, row(S, 't:4').dim, row(S, 't:4').open, row(S, 't:4').at], ['Builder 4', 'Waiting for memory', true, false, 0]);
  /* stopped: its task waits for the orchestrator, and another builder takes the row over */
  Object.assign(S.agents.at(-1), { step: 'stopped', waits: '' }); S.tasks[3].held = true;
  assert.deepEqual([row(S, 't:4').name, row(S, 't:4').step, row(S, 't:4').dim], ['Builder 4', 'Stopped', true]);
  S.agents.push(say('b5', 'builder', 'building', { task: '4' })); assert.equal(row(S, 't:4').name, 'Builder 5');
  S.agents = S.agents.filter((a) => a.task !== '4'); assert.equal(row(S, 't:4').step, 'Waits for the orchestrator');
  /* merged, its window is gone, and later its builder has another task */
  const b1 = S.agents[1]; Object.assign(b1, { step: 'merged', gone: true, t: null }); S.tasks[0].st = 'done';
  assert.deepEqual([row(S, 't:1').name, row(S, 't:1').step, row(S, 't:1').at, row(S, 't:1').dim, row(S, 't:1').open], ['Builder 1', 'Merged', 5, false, false]);
  b1.task = '9'; assert.deepEqual([row(S, 't:1').name, row(S, 't:1').step, row(S, 't:1').at], ['Task 1', 'Merged', 5]);
});
test('tree: a git reviewer is under the builder it works for, or alone for what the user changed', () => {
  const S = drawn(); S.agents.push(say('g1', 'git', 'solving', { task: '2' }), say('g2', 'git', 'solving', { task: '' }));
  assert.deepEqual([TMR.tree(S)[1].kids.map((r) => r.name), TMR.tree(S).at(-1).id], [['Git reviewer'], 'a:g2']);
  for (const id of ['a:g1', 'a:g2']) assert.ok(row(S, id).small && !row(S, id).small.includes('undefined'));
});

/* ---- the plan as a map, and the one popup for what needs the user ---- */
/* a team with this plan and nobody at work; st of a task: next unless said */
const planned = (...tasks) => drawn({ tasks: tasks.map(([id, needs = [], more = {}]) => task(id, ['f' + id], needs, { st: 'next', ...more })), agents: [say('o', 'orchestrator', 'watching')] });
const card = (S, id) => TMR.map(S).cols.flat().find((c) => c.task === id);
const lineOf = (S, from, to) => TMR.map(S).lines.find((l) => l.from === 't:' + from && l.to === 't:' + to)?.st;
test('the map: columns by the longest chain of needs, in the plan\'s order', () => {
  const m = TMR.map(planned(['1'], ['2', ['1']], ['3', ['1']], ['4', ['1']], ['5', ['2', '3']], ['6', ['4', '5']]));
  assert.deepEqual(m.cols.map((c) => c.map((x) => x.task)), [['1'], ['2', '3', '4'], ['5'], ['6']]);
  assert.equal(m.lines.length, 7);
  assert.equal(m.lines.find((l) => l.to === 't:6' && l.from === 't:4').st, 'wait');
  /* a task may stand in the plan before the one it needs */
  assert.deepEqual(TMR.map(planned(['3', ['2']], ['2', ['1']], ['1'])).cols.map((c) => c.map((x) => x.task)), [['1'], ['2'], ['3']]);
  assert.deepEqual(TMR.map(planned()), { cols: [], lines: [], loose: [] });
});
test('the map: a card has the words of the task\'s row in the tree', () => {
  const S = drawn(), l = TMR.map(S).cols.flat();
  assert.deepEqual(l.map((c) => [c.id, c.task, c.title, c.st, c.agent, c.tip]), [['t:1', '1', 'Limit login', 'run', 'b1', 'do 1'], ['t:2', '2', 'Login history page', 'need', 'b2', 'do 2'], ['t:3', '3', 'Mail', 'run', 'b3', 'do 3'], ['t:4', '4', 'Docs', 'wait', '', 'do 4']]);
  assert.deepEqual(l.map((c) => [c.word, c.at]), TMR.tree(S).map((r) => [r.step, r.at]));
  assert.deepEqual(Object.keys(l[0]).sort(), ['agent', 'at', 'by', 'id', 'now', 'said', 'st', 'task', 'tip', 'title', 'word']);
});
test('the map: an agent that waits for a place or for memory is not at work on its task', () => {
  for (const no of [{ waits: 'place' }, { waits: 'memory' }, { low: true }]) {
    const S = drawn(), now = () => card(S, '1').now, [, b1, , , r1, r2] = S.agents, word = no.waits === 'place' ? 'Waiting for a place' : 'Waiting for memory'; r2.step = 'reading'; assert.equal(now(), '2 reviewers look at it');
    Object.assign(r2, no); assert.deepEqual([now(), card(S, '1').by], ['Reviewer 1 looks at: does it do what the task says', 'r1']);
    Object.assign(r1, no); assert.deepEqual([now(), card(S, '1').by, card(S, '1').st], ['Builder 1: In review, round 1 of 3', 'b1', 'run']);
    r1.gone = r2.gone = true; b1.step = 'merging'; S.agents.push(say('g1', 'git', 'solving', { task: '1', ...no })); assert.equal(now(), 'Builder 1: Merging');
    /* nobody else is there: it says what it waits for, and the task waits */
    b1.gone = true; assert.deepEqual([now(), card(S, '1').by, card(S, '1').st], ['Git reviewer: ' + word, 'g1', 'wait']);
    S.agents.push(say('g2', 'git', 'solving', no)); assert.deepEqual(TMR.map(S).loose, []);
  }
});
test('the map: a task waits only when nobody of it is at work', () => {
  const S = drawn(), [, b1, , , r1] = S.agents; b1.low = true; assert.deepEqual([card(S, '1').st, lineOf(S, '1', '4')], ['run', 'wait']);
  r1.step = 'reported'; assert.equal(card(S, '1').st, 'wait'); r1.step = 'reading'; r1.waits = 'place'; assert.equal(card(S, '1').st, 'wait');
  S.agents.push(say('g1', 'git', 'solving', { task: '1' })); assert.equal(card(S, '1').st, 'run');
});
test('the map: what a reviewer looks at is one line on a card, and as it was written in the tree', () => {
  const S = drawn(); S.agents[4].look = 'the limit\nthe page'; assert.equal(card(S, '1').now, 'Reviewer 1 looks at: the limit the page'); assert.equal(row(S, 'a:r1').small, 'Looks at: the limit\nthe page');
  S.agents[4].look = ''; assert.deepEqual([card(S, '1').now, row(S, 'a:r1').small], ['Reviewer 1', '']);
});
test('the map: a card says what the user answered, until its task is done, and nothing else ever has it', () => {
  const S = drawn(), [o, b1, b2, , r1] = S.agents; assert.deepEqual(TMR.map(S).cols.flat().map((c) => c.said), ['', '', '', '']);
  const was = TMR.sigCard(card(S, '1')); b1.said = 'In the header'; assert.equal(card(S, '1').said, 'You said: In the header'); assert.notEqual(TMR.sigCard(card(S, '1')), was);
  r1.said = 'By IP'; assert.equal(card(S, '1').said, 'You said: By IP'); r1.gone = true; assert.equal(card(S, '1').said, 'You said: In the header');
  /* one that asks again shows its question; the orchestrator has no card */
  b2.said = o.said = 'Before'; assert.equal(card(S, '2').said, ''); b2.waits = ''; assert.equal(card(S, '2').said, 'You said: Before'); S.tasks[1].st = 'done'; assert.equal(card(S, '2').said, '');
  b1.said = o.said = 'zebra'; assert.ok(!JSON.stringify(TMR.spoken(S)).includes('zebra')); assert.ok(!JSON.stringify(TMR.keep({ ...S, trees: new Set(), queue: [], job: null }, () => '')).includes('zebra'));
});
test('the map: a line flows from a done task to one at work, and is done between two done ones', () => {
  const S = planned(['1', [], { st: 'done' }], ['2', ['1'], { st: 'done' }], ['3', ['1'], { st: 'now' }], ['4', ['1']], ['5', ['3']]);
  S.agents.push(say('b3', 'builder', 'building', { task: '3' }));
  assert.deepEqual([lineOf(S, '1', '2'), lineOf(S, '1', '3'), lineOf(S, '1', '4'), lineOf(S, '3', '5')], ['done', 'flow', 'done', 'wait']);
  S.agents.at(-1).waits = 'user'; assert.equal(lineOf(S, '1', '3'), 'flow');
  /* a builder without a place yet is not at work */
  S.agents.at(-1).waits = 'place'; assert.deepEqual([card(S, '3').st, lineOf(S, '1', '3')], ['wait', 'done']);
});
test('the map: a task whose builder waits for the user needs you; a merged one is done with at 5', () => {
  const S = drawn(), [, b1, b2, , r1] = S.agents; assert.deepEqual([card(S, '2').st, card(S, '2').word], ['need', 'Waits for you']);
  b2.waits = 'answer'; assert.equal(card(S, '2').st, 'run');
  /* any agent of the task, not one that is gone */
  r1.waits = 'user'; assert.equal(card(S, '1').st, 'need'); r1.gone = true; assert.equal(card(S, '1').st, 'run');
  Object.assign(b1, { step: 'merged', gone: true, t: null }); S.tasks[0].st = 'done'; S.agents = S.agents.filter((a) => a.role !== 'reviewer');
  assert.deepEqual([card(S, '1').st, card(S, '1').at, card(S, '1').word, card(S, '1').now, lineOf(S, '1', '4')], ['done', 5, 'Merged', '', 'done']);
  /* stopped: nobody is on it until the orchestrator decides */
  Object.assign(b2, { step: 'stopped', waits: '' }); S.tasks[1].held = true;
  assert.deepEqual([card(S, '2').st, card(S, '2').word, card(S, '2').now], ['wait', 'Stopped', '']);
});
test('the map: one line says who is on a task', () => {
  const S = drawn(), now = (id) => card(S, id).now;
  assert.deepEqual([now('1'), now('2'), now('3'), now('4')], ['Reviewer 1 looks at: does it do what the task says', 'Builder 2 waits for you', 'Builder 3: Building', '']);
  const [, b1, , , r1, r2] = S.agents; r2.step = 'reading'; assert.equal(now('1'), '2 reviewers look at it');
  /* both have reported, and keep their windows for the next round */
  r1.step = r2.step = 'reported'; b1.step = 'fixing'; assert.equal(now('1'), 'Builder 1: Fixing');
  b1.step = 'review'; r1.step = 'reading'; r1.look = 'the limit\nthe page'; assert.equal(now('1'), 'Reviewer 1 looks at: the limit the page');
  r1.look = undefined; assert.equal(now('1'), 'Reviewer 1');
  r1.gone = true; assert.equal(now('1'), 'Builder 1: In review, round 1 of 3');
  S.agents.push(say('g1', 'git', 'solving', { task: '1' })); assert.equal(now('1'), 'The git reviewer brings it together');
});
test('the map: the one that waits for the user is named before anyone else, and the word stays the row\'s', () => {
  const S = drawn(), [, b1, , , r1, r2] = S.agents, is = (now) => { const c = card(S, '1'); assert.deepEqual([c.st, c.now, c.word], ['need', now, row(S, 't:1').step]); };
  r2.waits = 'user'; is('Reviewer 2 waits for you'); assert.equal(card(S, '1').word, 'In review, round 1 of 3');
  r1.waits = 'user'; is('Reviewer 1 waits for you');
  r1.waits = r2.waits = ''; b1.step = 'merging'; S.agents.push(say('g1', 'git', 'solving', { task: '1', waits: 'user' })); is('Git reviewer waits for you');
  b1.waits = 'user'; is('Builder 1 waits for you');
});
test('the map: a card names the one agent its line is about, for its program and its word; none when they are several', () => {
  const S = drawn(), by = (id) => card(S, id).by, [, b1, , , r1, r2] = S.agents;
  assert.deepEqual([by('1'), by('2'), by('3'), by('4')], ['r1', 'b2', 'b3', '']); r2.step = 'reading'; assert.equal(by('1'), '');
  r2.waits = 'user'; assert.equal(by('1'), 'r2'); r1.gone = r2.gone = true; assert.equal(by('1'), 'b1');
  S.agents.push(say('g1', 'git', 'solving', { task: '1' })); assert.equal(by('1'), 'g1'); assert.equal(b1.id, 'b1');
});
test('part: how far a task at work is, in words', () => {
  assert.deepEqual([null, 0, 1, 2, 3, 4, 5].map((n) => TMR.part(n)), ['', '', 'Step 1 of 4: build', 'Step 2 of 4: check', 'Step 3 of 4: review', 'Step 4 of 4: merge', '']);
});
test('the map: a chain of six and a need three columns back keep every card in the column after its last need', () => {
  const S = planned(['1'], ['2', ['1']], ['3', ['2']], ['4', ['3']], ['5', ['4']], ['6', ['5']], ['7'], ['8', ['7']], ['9', ['1', '7']], ['10', ['3', '9']], ['11', ['4', '1']], ['12', ['8']]), m = TMR.map(S);
  assert.deepEqual(m.cols.map((c) => c.map((x) => x.task)), [['1', '7'], ['2', '8', '9'], ['3', '12'], ['4', '10'], ['5', '11'], ['6']]);
  const col = (id) => m.cols.findIndex((c) => c.some((x) => x.id === id));
  for (const t of S.tasks) assert.equal(col('t:' + t.id), t.needs.length ? Math.max(...t.needs.map((n) => col('t:' + n))) + 1 : 0, t.id);
  assert.deepEqual(m.lines.map((l) => [l.from, l.to]), S.tasks.flatMap((t) => t.needs.map((n) => ['t:' + n, 't:' + t.id])));
});
test('the map: a task that left the plan is gone with its lines, also when another one still names it', () => {
  const S = planned(['1'], ['2', ['1']], ['3', ['2', '1']]); S.tasks.splice(1, 1); const m = TMR.map(S);
  assert.deepEqual([m.cols.map((c) => c.map((x) => x.task)), m.lines.map((l) => [l.from, l.to])], [[['1'], ['3']], [['t:1', 't:3']]]);
});
test('the map: a git reviewer without a task is a loose line, and none when there is none', () => {
  const S = drawn(); assert.deepEqual(TMR.map(S).loose, []);
  S.agents.push(say('g1', 'git', 'solving', { task: '2' })); assert.deepEqual(TMR.map(S).loose, []);
  S.agents.push(say('g2', 'git', 'solving')); assert.deepEqual(TMR.map(S).loose, ['The git reviewer brings your own changes together with the work.']);
  assert.equal(TMR.map(S).cols.flat().length, 4);
  S.agents.at(-1).gone = true; assert.deepEqual(TMR.map(S).loose, []);
});
test('a card\'s signature changes with what it shows, and with nothing else', () => {
  const S = drawn(), at = () => TMR.sigCard(card(S, '1')), was = at();
  Object.assign(S.agents[1], { quiet: 9, box: [1], told: 1, t: { other: 1 } }); S.tasks[1].title = 'Other'; assert.equal(at(), was);
  const c = card(S, '1'); for (const k of ['title', 'st', 'word', 'at', 'agent', 'now', 'by', 'said', 'tip']) assert.notEqual(TMR.sigCard({ ...c, [k]: 'x' }), was, k);
});
test('need: the oldest call, how many more, and the word of its button', () => {
  const S = drawn({ asks: [ask('q2', 'b3'), ask('q1', 'b2')] }), n = () => { const { c, more, go } = TMR.need(S); return [c.id, more, go]; };
  assert.deepEqual(TMR.need(S).c, TMR.calls(S)[0]); assert.deepEqual(n(), ['q1', 1, 'Answer']);
  S.asks[1].kind = 'program'; assert.deepEqual(n(), ['q1', 1, 'Answer']);
  S.asks[1].st = 'done'; assert.deepEqual(n(), ['q2', 0, 'Answer']);
  /* mockups: also when the agent asks about them itself, and when none could be copied */
  S.asks[0].files = [{ file: 'mockups/a.html', at: 'mockups/x/a.html' }]; assert.deepEqual(n(), ['q2', 0, 'Look at them']);
  Object.assign(S.asks[0], { kind: 'mockups', files: [{ file: 'mockups/a.html', at: '' }] }); assert.deepEqual(n(), ['q2', 0, 'Look at them']);
  S.ship = { st: 'ask' }; assert.deepEqual(n(), ['push', 1, 'Look at it']);
  S.ship = null; S.asks = []; S.agents[1].looked = true; assert.deepEqual(n(), ['look:b1', 0, 'Look at it']);
});
test('need: its first line, and how many more wait, in words', () => {
  const S = drawn({ asks: [ask('q1', 'b2', { text: 'Which one?\n\nA is small.\nB is fast.' })] }), n = () => { const { line, after } = TMR.need(S); return [line, after]; };
  assert.deepEqual(n(), ['Which one?', '']); assert.deepEqual(TMR.parted(TMR.need(S).c), ['Which one?', 'A is small.\nB is fast.']); assert.deepEqual(TMR.parted({ text: 'One' }), ['One', '']);
  S.asks.push(ask('q2', 'b3')); assert.equal(n()[1], '1 more waits after this'); S.asks.push(ask('q3', 'o')); assert.equal(n()[1], '2 more wait after this');
  /* a push has no text of its own */
  S.ship = { st: 'ask' }; assert.deepEqual(n(), ['Look at the files and the message first.', '3 more wait after this']);
});
test('need: null when nothing waits, and at the end of the team', () => {
  const S = drawn(); assert.equal(TMR.need(S), null);
  S.agents[1].looked = true; assert.ok(TMR.need(S)); for (const st of ['met', 'stopped']) assert.equal(TMR.need({ ...S, st }), null);
  /* the orchestrator can ask for a push after the goal is met too, and only the user can say yes */
  assert.equal(TMR.need({ ...S, st: 'met', ship: { st: 'ask' } }).c.kind, 'push');
});

test('calls: one list, the oldest first, with who asks, what, and who goes on meanwhile', () => {
  const S = drawn({ asks: [ask('q3', 'o'), ask('q1', 'b2', { kind: 'mockups', choices: ['mockups/h/a.html', 'mockups/h/b.html', 'mockups/i/b.html', 'Something else'], files: [{ file: 'mockups/h/a.html', at: 'mockups/x/a.html' }, { file: 'mockups/h/b.html', at: '' }] }), ask('q2', 'b3', { kind: 'program', own: false, choices: [] })] });
  S.agents[3].waits = 'user';
  const l = TMR.calls(S); assert.deepEqual(l.map((c) => [c.id, c.agent, c.title]), [['q1', 'b2', 'Builder 2 waits for you.'], ['q2', 'b3', 'Builder 3 waits for you.'], ['q3', 'o', 'The orchestrator waits for you.']]);
  assert.deepEqual(l[0].choices, ['a.html', 'mockups/h/b.html', 'mockups/i/b.html', 'Something else']);
  assert.deepEqual([l[0].open, l[0].own, l[1].own, l[1].go, l[0].go], ['mockups/x/a.html', true, false, true, false]);
  has(l[0].small, 'Builder 1 goes on.', 'The orchestrator knows that builder 2 waits.'); assert.ok(!l[2].small.includes('knows'));
  S.asks[1].choices = ['mockups/h/a-table.html', 'mockups/h/b.html', 'Something else']; assert.deepEqual(TMR.calls(S)[0].choices, ['A', 'B', 'Something else']);
  /* a copy that is not whole is said */
  has(l[0].miss, '1 of 2 mockups', 'mockups/h/b.html'); assert.equal(l[1].miss, '');
  S.agents[3].waits = ''; has(TMR.calls(S)[0].small, 'Builders 1 and 3 go on.');
  S.allWait = true; has(TMR.calls(S)[0].small, 'Nobody can go on');
});
test("word: the state of an agent's window is the tree's, and its look goes with it", () => {
  const S = drawn(), [o, b] = S.agents, is = (a, w, st) => assert.deepEqual(TMR.word(S, a), { w, st }); o.waits = b.waits = '';
  o.step = 'watching'; is(o, 'Watching', 'working'); b.step = 'building'; is(b, 'Building', 'working'); b.waits = 'user'; is(b, 'Waits for you', 'waiting'); b.waits = 'answer'; is(b, 'Waits for an answer', 'idle');
  b.waits = ''; b.step = 'merged'; is(b, 'Merged', 'done'); b.step = 'stopped'; is(b, 'Stopped', 'idle');
  o.step = 'finishing'; is(o, 'Finishing', 'working'); S.st = 'met'; is(o, 'Waiting for your next goal', 'done'); assert.equal(TMR.flat(TMR.tree(S, true)).find((r) => r.id === 'o').step, 'Waiting for your next goal');
  /* a git reviewer that is done says so; a team that was stopped and then put in waits for no goal */
  is(say('g1', 'git', 'done'), 'Done', 'done'); S.halted = true; is(o, 'Done', 'done'); assert.equal(TMR.about(S, o), 'Done'); assert.equal(TMR.flat(TMR.tree(S, true)).find((r) => r.id === 'o').step, 'Done');
});
test("first: whose program asks, and where No is marked that Enter alone means No; the count of its ticks is not kept", () => {
  assert.equal(TMR.first('Codex', false), 'Codex asks whether to trust this folder. Answer in its window.');
  has(TMR.first('Claude', true), 'Claude asks', '"No" is marked', 'choose Yes before you press Enter');
  const S = { ...drawn(), trees: new Set(), queue: [], job: null }; Object.assign(S.agents[1], { busy: 2, off: 1 }); const k = TMR.keep(S, () => ''); assert.ok(!('busy' in k.agents[1]) && !('off' in k.agents[1]));
});
test('calls: a push, and an agent whose window only the user can read', () => {
  const S = drawn({ ship: { st: 'ask' } }); S.agents[3].looked = true; S.agents[1].stalled = true;
  assert.deepEqual(TMR.calls(S).map((c) => [c.id, c.kind, c.go]), [['push', 'push', true], ['look:b1', 'look', true], ['look:b3', 'look', true]]);
  S.ship.st = 'run'; S.agents[1].stalled = S.agents[3].looked = false; assert.deepEqual(TMR.calls(S), []);
  /* a question of an agent that also was looked at shows once */
  S.asks = [ask('q1', 'b2')]; S.agents[2].looked = true; assert.equal(TMR.calls(S).length, 1);
  assert.deepEqual(TMR.calls({ ...S, st: 'stopped' }).filter((c) => c.kind === 'look'), []);
});
test('fresh: a question that just came, moved or changed takes no answer, nor do those after it; one that stayed as it is does', () => {
  let p = TMR.fresh(null, [['q1', 'a']], 1000); assert.equal(p.q1.at, 1000);
  p = TMR.fresh(p, [['q1', 'a'], ['q2', 'b'], ['q3', 'c']], 5000); assert.deepEqual([p.q1.at, p.q2.at, p.q3.at], [1000, 5000, 5000]);
  p = TMR.fresh(p, [['q1', 'a'], ['q2', 'b, now with choices'], ['q3', 'c']], 7000); assert.deepEqual([p.q1.at, p.q2.at, p.q3.at], [1000, 7000, 7000]);
  assert.deepEqual(TMR.fresh(p, [['q1', 'a'], ['q2', 'b, now with choices'], ['q3', 'c']], 8000), p);
  p = TMR.fresh(p, [['q2', 'b, now with choices'], ['q3', 'c']], 9000); assert.deepEqual([p.q1, p.q2.at, p.q3.at], [undefined, 9000, 9000]);
});

test('line: how far the team is, in a few words', () => {
  const S = drawn(); assert.equal(TMR.line(S), '0 of 4 tasks merged, 6 of 8 agents');
  S.agents[3].waits = 'place'; S.tasks[0].st = 'done'; assert.equal(TMR.line(S), '1 of 4 tasks merged, 5 of 8 agents');
  assert.equal(TMR.line({ ...S, tasks: [] }), '5 of 8 agents');
  assert.equal(TMR.line({ ...S, st: 'back' }), 'Getting the team back in order');
  assert.equal(TMR.line({ ...S, st: 'met' }), 'Goal reached, waiting for your next goal');
  assert.equal(TMR.line({ ...S, st: 'stopped' }), 'Stopped, 1 of 4 tasks merged'); assert.equal(TMR.line({ ...S, st: 'met', halted: true }), 'Stopped, 1 of 4 tasks merged');
  assert.equal(TMR.line({ ...S, finish: true }), 'Putting the work into your project');
});
test('a paused team says so, and only the agents whose call is held', () => {
  const S = drawn({ paused: true }); S.agents.find((a) => a.id === 'b3').paused = true;
  assert.equal(TMR.line(S), 'Paused, 0 of 4 tasks merged');
  assert.equal(TMR.line(drawn({ paused: true, tasks: [] })), 'Paused');
  assert.deepEqual([row(S, 't:3').step, row(S, 't:3').busy, row(S, 't:2').step, row(S, 't:1').step.startsWith('In review')], ['Paused', false, 'Waits for you', true]);
  assert.equal(TMR.word(S, S.agents.find((a) => a.id === 'b3')).st, 'idle');
  assert.equal(TMR.brief(S), 'Team: paused'); S.asks.push(ask('q1', 'b2')); assert.equal(TMR.brief(S), 'Team: needs you');
  /* nothing counts as stuck, and nobody "goes on" */
  S.agents.find((a) => a.id === 'b3').stalled = true; S.agents.find((a) => a.id === 'b3').t = {};
  assert.deepEqual(TMR.calls(S).map((c) => c.kind), ['ask']); assert.equal(TMR.calls(S)[0].small, 'The team is paused. It gets your answer when you click Resume.');
  /* the answer to a program does not wait, so nothing says that it does */
  S.asks[0].kind = 'program'; assert.equal(TMR.calls(S)[0].small, 'The team is paused.');
  /* a held call waits for the user first, and what it reported is no part of the word */
  const [, b1, b2, , , r2] = S.agents; b2.paused = r2.paused = true; assert.equal(row(S, 't:2').step, 'Waits for you'); assert.equal(TMR.word(S, b2).st, 'waiting');
  assert.deepEqual([row(S, 'a:r2').step, TMR.word(S, r2)], ['Paused', { w: 'Paused', st: 'idle' }]); b1.waits = 'answer'; b1.paused = true; assert.equal(row(S, 't:1').step, 'Paused');
  /* the calls are gone after a restart */
  const k = TMR.keep({ ...S, trees: new Set(), queue: [], job: null }, () => ''); assert.ok(k.paused === true && k.agents.every((a) => !('paused' in a)));
});
test('the same call again: its tool, and what it is about', () => {
  for (const [tool, k] of Object.entries({ answer: 'id', tell: 'agent', give_file: 'task', change_task: 'task', accept: 'task', ask_opener: 'question', ask_user: 'question' })) {
    const h = { tool, x: { [k]: 'x1', text: 'a' } };
    assert.deepEqual([TMR.same(h, tool, { [k]: ' x1', text: 'b' }), TMR.same(h, tool, { [k]: 'x2', text: 'a' }), TMR.same(h, tool, {}), TMR.same(h, 'get_work', h.x)], [true, false, false, false], tool);
  }
  for (const tool of ['finish_work', 'goal_met', 'set_plan', 'open_reviewers', 'get_work']) assert.equal(TMR.same({ tool, x: { result: 'a' } }, tool, { result: 'b' }), true, tool);
  /* a task's id may come as a number */
  assert.equal(TMR.same({ tool: 'accept', x: { task: 1 } }, 'accept', { task: '1' }), true);
});
test('about: what an agent may do, for the bar of its window', () => {
  const S = drawn(), of = (id) => TMR.about(S, S.agents.find((a) => a.id === id));
  /* the team is over: a task that nobody took waits for nothing any more */
  const E = drawn(); E.st = 'stopped'; assert.ok(TMR.flat(TMR.tree(E)).some((r) => /^Task/.test(r.name)) && TMR.flat(TMR.tree(E)).filter((r) => /^Task/.test(r.name)).every((r) => r.step === 'Not done'));
  /* the goal is met: the orchestrator is not at work any more */
  const M = drawn(); M.st = 'met'; M.agents[0].step = 'finishing'; assert.equal(TMR.about(M, M.agents[0]), 'Waiting for your next goal'); const o = TMR.tree(M, true).find((r) => r.id === 'o'); assert.deepEqual([o.step, o.busy], ['Waiting for your next goal', false]);
  assert.deepEqual([of('o'), of('b2'), of('r1')], ['Watching', 'owns src/pages/history', 'opened by builder 1, cannot change files']);
  S.agents.push(say('g1', 'git', 'solving', { task: '2' })); has(of('g1'), 'merge folder');
});

test('the end says only what Nova knows', () => {
  const S = drawn({ st: 'met', sum: 'All done', put: ['a', 'b'], work: ['a', 'b'], check: 'npm test', took: 440000, n: { b: 2 } }), g = TMR.goalMet(S);
  assert.deepEqual([g.text, g.put], ['All done', { l: ['a', 'b'], more: '', small: 'Not committed.' }]);
  assert.deepEqual(g.rest, [{ head: 'Checked', l: ['"npm test" passed on all the work together.'] }, { head: 'Time', l: ['7 min 20 s, 2 builders'] }, { head: 'Not done', l: ['Nothing is pushed.'] }]);
  assert.deepEqual(TMR.goalMet({ ...S, check: '', took: 0 }).rest.map((x) => x.head), ['Not done']);
  assert.deepEqual(TMR.goalMet({ ...S, put: [], work: [] }).put, { l: [], more: '', small: 'Nothing in your project had to change.' });
  assert.equal(TMR.goalMet({ ...S, put: [...'abcdefghijkl'] }).put.more, 'and 4 more'); assert.equal(TMR.goalMet({ ...S, put: [...'abcdefghijkl'] }).put.l.length, 8);
  /* a check that had nothing to run on proves nothing */
  assert.deepEqual(TMR.goalMet({ ...S, put: [], work: [] }).rest.map((x) => x.head), ['Time', 'Not done']);
  const last = (x) => TMR.goalMet({ ...S, ...x }).rest.at(-1);
  assert.deepEqual([last({ pushed: { ok: true, to: 'main' } }), last({ pushed: { ok: false } }).l, last({ ship: { st: 'run' } }).l], [{ head: 'Pushed', l: ['Committed and pushed (main).'] }, ['The push did not go through.'], ['Pushing now.']]);
  /* what was pushed is committed, and after a push that failed Nova does not know */
  assert.deepEqual([{ pushed: { ok: true, to: 'main' } }, { pushed: { ok: false } }, { ship: { st: 'run' } }, { ship: { st: 'ask' } }].map((x) => TMR.goalMet({ ...S, ...x }).put.small), ['', '', '', 'Not committed.']);
  S.tasks[0].left = { why: 'Fine for now' }; has(last({}).l[1], '1 task was accepted with problems');
  /* it is said after a push too */
  const p = TMR.goalMet({ ...S, pushed: { ok: true, to: 'main' } }).rest; assert.deepEqual(p.slice(-2).map((x) => x.head), ['Pushed', 'Not done']); assert.equal(p.at(-1).l.length, 1);
  /* the made-up run of the demo counts no letters */
  has(TMR.goalMet({ ...S, n: {} }).rest[1].l[0], '3 builders'); assert.equal(TMR.goalMet({ ...S, n: { b: 1 } }).rest[1].l[0], '7 min 20 s, 1 builder');
});
test('lasted: a time in words', () => {
  assert.deepEqual([45000, 440000, 3900000, 60000, 3600000, 300, 59700].map(TMR.lasted), ['45 s', '7 min 20 s', '1 h 5 min', '1 min', '1 h', '1 s', '1 min']);
});
test('unasking: before the next goal, whether its agents ask, in the words of the start window', () => {
  const none = { head: '', more: '' }, own = TMR.unasking(false, { builder: 'claude' }, 'auto');
  assert.deepEqual(TMR.unasking(false, { builder: 'claude' }, ''), none); assert.deepEqual(TMR.unasking(false, { builder: 'codex', reviewer: 'codex' }, 'bypassPermissions', { web: true, guard: false }), none);
  has(own.head, 'already works without asking'); assert.equal(own.more, ''); has(TMR.freeLine(false, { builder: 'claude' }, 'auto'), own.head);
  /* the switch is on: one line, and all that the start window says for the same team */
  for (const who of [{ builder: 'claude' }, { builder: 'codex' }, { orchestrator: 'claude', builder: 'claude', reviewer: 'codex', git: 'claude' }]) for (const mode of ['', 'auto', 'bypassPermissions']) for (const o of [{}, { web: true, guard: true }, { web: false, guard: false }])
    assert.deepEqual(TMR.unasking(true, who, mode, o), { head: '"Work without asking me for permission" is on for this team.', more: TMR.freeLine(true, who, mode, o) });
});

test('finished: the result, what was accepted or left out, other versions, and the way back', () => {
  const S = drawn({ st: 'met', sum: 'Login is limited.', put: ['a', 'b'], work: ['a', 'b'], before: '0123456789abcdef', kept: [{ file: 'a', at: 'a.nova' }], modes: ['run.sh'], shown: ['mockups/History'], out: [{ file: 'c', reason: 'The user changed it' }] });
  Object.assign(S.tasks[0], { left: { why: 'Rare', text: 'The limit starts again' }, out: [{ file: 'd', reason: 'Not needed' }] });
  const f = TMR.finished(S), all = JSON.stringify(f);
  assert.deepEqual([f.title, f.text], ['Goal reached', 'Login is limited.']);
  has(all, '2 files, not committed', 'Rare', 'The limit starts again', 'c: The user changed it', 'd: Not needed', 'a.nova', 'run.sh', 'mockups/History', '0123456789ab', 'two weeks'); assert.ok(!all.includes('0123456789abc'));
  assert.ok(!/[\u2013\u2014]/.test(all));
  /* nothing was written: no way back is named */
  assert.ok(!JSON.stringify(TMR.finished({ ...S, put: [] })).includes('0123456789ab')); has(JSON.stringify(TMR.finished({ ...S, put: [], work: [] })), 'Nothing in your project had to change');
});
test('finished: a stopped team never says that the goal is reached', () => {
  const S = drawn({ st: 'stopped', work: ['a'] }); S.tasks[0].st = 'done';
  assert.equal(TMR.finished(S).title, 'Stopped'); has(JSON.stringify(TMR.finished(S)), "the team's own folder", 'not merged stays');
  has(JSON.stringify(TMR.finished({ ...S, how: 'put' })), 'puts the merged work into your project');
  const pushed = JSON.stringify(TMR.finished({ ...S, st: 'met', put: ['a', 'b'], pushed: { ok: true, to: 'main' } })); has(pushed, "The team's work is in your project: 2 files. Committed and pushed (main)."); assert.ok(!pushed.includes('not committed'));
  const f = TMR.finished({ ...S, st: 'met', halted: true, put: ['a'] }); assert.equal(f.title, 'Stopped'); has(JSON.stringify(f), '1 file, not committed');
  assert.ok(!JSON.stringify(TMR.finished({ ...S, how: 'drop' })).includes('own folder'));
});
test('finished: work the user chose to keep stays, where it is said, and no question is promised', () => {
  const S = drawn({ st: 'stopped', work: ['a'], m: 'C:/w/t1/m' }), ask = 'Nova asks what to do with it'; has(JSON.stringify(TMR.finished(S)), ask);
  const f = JSON.stringify(TMR.finished({ ...S, how: 'keep' })); has(f, 'C:/w/t1/m', 'stays there when you close the team', 'until you close'); assert.ok(!f.includes(ask));
});
test('stopAsk: the question before one agent is stopped is true for each of them', () => {
  const S = drawn(), text = (id, x) => { const a = S.agents.find((a) => a.id === id); Object.assign(a, x); const r = TMR.stopAsk(S, a); assert.ok(!/[\u2013\u2014]/.test(r.title + r.text)); return r.text; };
  assert.equal(TMR.stopAsk(S, S.agents[1]).title, 'Stop builder 1?');
  has(text('b1', { step: 'review' }), 'stays in its folder', 'orchestrator decides', 'reviewer');
  const m = text('b1', { step: 'merged', waits: '' }); has(m, 'merged', 'Nothing is lost'); assert.ok(!/orchestrator|folder/.test(m));
  has(text('b1', { waits: 'user' }), 'question');
  const r = text('r1', { step: 'reported', waits: '' }); has(r, 'handed in'); assert.ok(!/told/.test(r));
  text('b1', { step: 'review', waits: '' }); S.agents.filter((a) => a.role === 'reviewer' && a.id !== 'r1').forEach((a) => (a.gone = true));
  has(text('r1', { step: 'reading' }), 'Builder 1 is told', 'another');
  S.agents.push(say('r9', 'reviewer', 'reading', { opener: 'b1' })); has(text('r1', {}), 'other');
  S.agents.push(say('g1', 'git', 'solving', { task: '2' })); has(text('g1', {}), 'merge', 'orchestrator');
});
test('detail: a row without a window says what its task is and how it ended', () => {
  const S = drawn(); let d = TMR.detail(S, 't:4'); assert.deepEqual([d.title, d.step, d.text], ['Task 4: Docs', 'Waits for tasks 1 to 3', 'do 4']); has(JSON.stringify(d.parts), 'docs');
  Object.assign(S.tasks[0], { review: { n: 1, text: 'One problem', round: 3 }, left: { why: 'Rare', text: 'x' } }); has(JSON.stringify(TMR.detail(S, 't:1').parts), 'One problem', 'Rare');
  assert.equal(TMR.detail(S, 't:9'), null); assert.equal(TMR.detail(S, 'a:r1').title, 'Reviewer 1');
});
test('startNote: while the project is looked at, the start window says why Start is off', () => {
  has(TMR.startNote(true, null, 2), 'looks at the project', 'Start'); assert.equal(TMR.startNote(true, { inner: 1 }, 2), TMR.noteLine(2, 1));
});
test('brief: the team in the bar of windows', () => {
  const S = drawn(); assert.equal(TMR.brief(S), 'Team: 0 of 4 merged'); assert.equal(TMR.brief({ ...S, tasks: [] }), 'Team: planning');
  S.asks = [ask('q1', 'b2')]; assert.equal(TMR.brief(S), 'Team: needs you'); assert.equal(TMR.brief({ ...S, asks: [], st: 'met' }), 'Team: goal reached'); assert.equal(TMR.brief({ ...S, asks: [], st: 'met', halted: true }), 'Team: stopped');
});

test('demo: two builders, one question that holds only its own task, a merge meanwhile, and the end', () => {
  const S = { ...drawn({ tasks: [], agents: [say('o', 'orchestrator', 'reading')] }), said: [], ship: null }, steps = TMR.demo(), seen = [];
  const go = () => { while (steps.length && !(steps[0].hold && TMR.asks(S).length)) { const s = steps.shift(); for (const id of s.f(S) || []) S.agents.find((a) => a.id === id).t = { w: id }; for (const id of s.leave || []) Object.assign(S.agents.find((a) => a.id === id), { gone: true, t: null }); seen.push(TMR.line(S)); assert.ok(s.say.every(([id, x]) => S.agents.some((a) => a.id === id) && x && !/[\u2013\u2014]/.test(x))); for (const r of TMR.flat(TMR.tree(S))) assert.ok(r.name && r.step, r.id); } };
  go(); assert.ok(steps.length > 3); assert.equal(TMR.asks(S).length, 1); assert.equal(S.agents.filter((a) => a.role === 'builder').length, 2);
  assert.deepEqual(S.tasks.map((t) => t.st), ['done', 'now']); assert.equal(row(S, 't:2').step, 'Waits for you');
  assert.ok(TMR.settle(S, TMR.asks(S)[0].id, { pick: 1 }).ok); go();
  assert.deepEqual([steps.length, S.st, S.tasks.every((t) => t.st === 'done'), TMR.finished(S).title], [0, 'met', true, 'Goal reached']);
  assert.ok(seen.some((x) => x.startsWith('1 of 2 tasks merged'))); assert.equal(TMR.asks(S).length, 0);
});
test('demo: with an agent stopped the other builder goes on, nothing unreviewed is merged, and the end says why it ends', () => {
  for (const [who, after, done] of [['b1', 3, ['2']], ['b2', 3, ['1']], ['r1', 5, ['2']], ['b2', 9, ['1']]]) {
    const S = { ...drawn({ tasks: [], agents: [say('o', 'orchestrator', 'reading')] }), said: [], ship: null }, steps = TMR.demo(), at = (id) => S.agents.find((a) => a.id === id); let last, n = 0;
    for (let s; (s = TMR.demoNext(S, steps)); n++) {
      if (s.hold && TMR.asks(S).length) TMR.settle(S, TMR.asks(S)[0].id, { pick: 0 });
      for (const [id] of s.say) assert.ok(TMR.live(at(id) || { step: '' }), who + ' ' + id); steps.shift(); last = s.say;
      for (const id of s.f(S) || []) at(id).t = {}; for (const id of s.leave || []) Object.assign(at(id), { gone: true, t: null });
      if (n === after - 1) { at(who).step = 'stopped'; for (const q of TMR.asks(S)) if (q.agent === who) TMR.end(S, S.asks.find((x) => x.id === q.id)); }
    }
    assert.deepEqual([S.st, S.tasks.filter((t) => t.st === 'done').map((t) => t.id)], ['run', done], who + after); assert.equal(last[0][0], 'o'); has(last[0][1], 'You stopped', 'ends here');
  }
});

/* ---- for Nova AI (part 757) ---- */
test('spoken: every agent\'s step, who waits for the user, and what they ask with the choices', () => {
  const S = drawn({ asks: [ask('q1', 'b2', { choices: ['A table', 'A timeline'] })] }), r = TMR.spoken(S);
  assert.equal(r.line, TMR.line(S) + '.');
  /* Nova's words alone; what the agents wrote about their work is apart */
  assert.deepEqual(r.steps, ['Orchestrator: Watching', 'Builder 1: In review, round 1 of 3', 'Reviewer 1: Reading', 'Reviewer 2: Reported, 1 problem', 'Builder 2: Waits for you', 'Builder 3: Building', 'Task 4: Waits for tasks 1 to 3']);
  assert.deepEqual(r.work.split('\n'), ['Builder 1: Limit login', 'Reviewer 1: Looks at: does it do what the task says', 'Reviewer 2: Looks at: can it be got around', 'Builder 2: Login history page', 'Builder 3: Mail', 'Task 4: Docs']);
  assert.equal(r.waits, 'Builder 2 waits for you.');
  assert.equal(r.asks, 'Builder 2 waits for you. Which one?\nThe choices: 1. A table; 2. A timeline. Or an answer in their own words.');
  /* nobody waits: nothing to read out */
  S.asks = []; assert.deepEqual([TMR.spoken(S).waits, TMR.spoken(S).asks], ['', '']);
});
test('spoken: a push, a silent agent and many questions; a long question is cut, and says so', () => {
  const S = drawn({ ship: { st: 'ask' }, asks: ['q1', 'q2', 'q3', 'q4'].map((q, i) => ask(q, ['o', 'b1', 'b2', 'b3'][i], { choices: [], own: i > 0, text: i ? 'Short?' : 'x'.repeat(3000) })) }); S.agents[4].looked = true;
  const r = TMR.spoken(S); has(r.waits, 'asks to push the work', 'The orchestrator waits for you.', 'And 2 more.'); assert.ok(r.waits.length < 200);
  has(r.asks, 'Look at the files', 'cut here', 'Reviewer 1 needs you.'); assert.ok(r.asks.length < 2000 && !r.asks.includes('choices'));
  /* before the first window there is nobody to name */
  assert.deepEqual([TMR.spoken(drawn({ tasks: [], agents: [] })).line, TMR.spoken(drawn({ tasks: [], agents: [] })).steps], ['The team is starting.', []]);
});
test('spoken: at the end where the work is, without the folder\'s path, and the summary as the orchestrator\'s words', () => {
  const S = drawn({ st: 'met', put: ['a', 'b'], sum: 'Login is limited.' }); let r = TMR.spoken(S);
  has(r.line, 'Goal reached', '2 files, not committed'); has(r.asks, 'Login is limited.'); assert.ok(!r.steps.some((x) => x.startsWith('Result')));
  /* after a push the words of the popup, and nothing against them */
  r = TMR.spoken({ ...S, pushed: { ok: true, to: 'main' } }); has(r.line, "The team's work is in your project: 2 files. Committed and pushed (main)."); assert.ok(!/not committed/.test(r.line));
  r = TMR.spoken(drawn({ st: 'stopped', how: 'keep', work: ['a'], m: 'C:\\w\\t1\\m' })); has(r.line, 'Stopped', 'You kept the merged work', 'It stays there'); assert.ok(!JSON.stringify(r).includes('w\\\\t1'));
});
test('readBack: all that Nova AI reads out before she starts several builders, and startKey: what may not change until the yes', () => {
  const names = { claude: 'Claude Code', codex: 'Codex' }, who = { manager: 'claude', builder: 'codex', reviewer: 'claude', git: 'claude' }, lim = { builders: 3, reviewers: 1, all: 8 };
  const x = { project: 'nova', goal: 'All tests pass', who, names, lim, setup: 'npm ci', check: 'npm test', low: '' }, line = (o) => TMR.readBack({ ...x, ...o }).split('\n')[4];
  assert.equal(TMR.readBack(x), `The goal: All tests pass
The project: "nova"
The orchestrator is Claude Code, the builders are Codex, the reviewers are Claude Code, and the git reviewer is Claude Code.
Up to 3 builders, 1 reviewer for each, 8 agents in all.
Nova runs "npm ci" in each copy and "npm test" to check the work.
Nova does not turn off the builders' questions for permission. Whether they ask is up to their own settings.`);
  assert.deepEqual([line({ setup: '', check: '' }), line({ check: '' }), line({ setup: '' })], ['Nova runs no command.', 'Nova runs "npm ci" in each copy.', 'Nova runs "npm test" to check the work.']);
  assert.equal(TMR.readBack({ ...x, low: 'Too little is free.' }), TMR.readBack(x) + '\nToo little is free.');
  /* a Claude builder whose own settings let it work without asking: the words of the start window, and never the other line */
  const UP = "Nova does not turn off the builders' questions for permission. Whether they ask is up to their own settings.";
  const asks = (builder, mode) => TMR.readBack({ ...x, who: { ...who, builder }, mode }).split('\n')[5];
  for (const mode of ['bypassPermissions', 'auto']) { assert.equal(asks('claude', mode), TMR.unasking(false, { builder: 'claude' }, mode).head); assert.match(asks('claude', mode), /^Claude already works without asking: its own settings say so\./); assert.equal(asks('codex', mode), UP); }
  /* never that they ask: Nova does not read what Codex and OpenCode do, and Claude's dontAsk refuses instead */
  for (const mode of ['', 'default', 'acceptEdits', 'plan', 'dontAsk', undefined]) for (const b of ['claude', 'codex', 'open']) assert.equal(asks(b, mode), UP, b + ' ' + mode);
  /* the builder's program decides which of the two it is, whatever the others are */
  for (const r of ['manager', 'reviewer', 'git']) { assert.equal(TMR.readBack({ ...x, who: { manager: 'codex', builder: 'codex', reviewer: 'codex', git: 'codex', [r]: 'claude' }, mode: 'bypassPermissions' }).split('\n')[5], UP, r); assert.match(TMR.readBack({ ...x, who: { manager: 'claude', builder: 'claude', reviewer: 'claude', git: 'claude', [r]: 'open' }, mode: 'bypassPermissions' }).split('\n')[5], /^Claude already works without asking/, r); }
  const k = { cwd: 'C:/nova', goal: 'All tests pass', who, lim, setup: 'npm ci', check: 'npm test' }, key = TMR.startKey(k); assert.ok(key.startsWith('team:'));
  for (const o of [{ cwd: 'C:/nova2' }, { goal: 'All tests' }, ...Object.keys(who).map((r) => ({ who: { ...who, [r]: 'open' } })), ...Object.keys(lim).map((n) => ({ lim: { ...lim, [n]: 5 } })), { setup: '' }, { check: 'npm t' }, { setup: 'npm test', check: 'npm ci' }]) assert.notEqual(TMR.startKey({ ...k, ...o }), key, JSON.stringify(o));
  assert.equal(TMR.startKey({ ...k, low: 'Too little is free.' }), key);
  const own = (builder, mode) => TMR.startKey({ ...k, who: { ...who, builder }, mode });
  assert.notEqual(own('claude', 'bypassPermissions'), own('claude', '')); assert.notEqual(own('claude', 'auto'), own('claude', 'acceptEdits')); assert.equal(own('codex', 'auto'), own('codex', ''), 'it says nothing about a Codex builder');
  /* the same in another order is the same */
  assert.equal(TMR.startKey({ ...k, who: { git: 'claude', reviewer: 'claude', builder: 'codex', manager: 'claude' }, lim: { all: 8, reviewers: 1, builders: 3 } }), key);
});
test('runs: the two commands in the same words in the offer after a restart and in what Nova AI reads out', () => {
  const r = { tasks: [], asks: [], agents: [], setup: 'npm ci', check: 'npm test' };
  for (const [setup, check, is] of [['npm ci', 'npm test', '"npm ci" in each copy and "npm test" to check the work'], ['', 'npm test', '"npm test" to check the work'], ['npm ci', '', '"npm ci" in each copy'], ['', '', '']]) {
    assert.equal(TMR.runs(setup, check), is); const o = TMR.offer({ ...r, setup, check }, 'nova'); assert.equal(o.includes(`Nova runs ${is}.`), !!is); }
});
test('readAll: what Nova AI is told to do with what she gets, and that it changed', () => {
  assert.match(TMR.readAll(false), /^First read out every line of read, in the user's language.*Only then ask\.$/); assert.match(TMR.readAll(true), /^Something changed since you read it out: say so.*again.*every line of read/); assert.ok(!TMR.readAll(false).includes('changed'));
});
test('wish: numbers said in words become ones the start window has, never more agents than asked where that works', () => {
  const w = (x) => { const r = TMR.wish(x); return [r.custom, r.lim.builders, r.lim.reviewers, r.lim.all]; };
  assert.deepEqual(w({}), [false, 3, 1, 8]); assert.deepEqual(w({ builders: 4 }), [true, 4, 1, 8]); assert.deepEqual(w({ builders: 50, reviewers: 9, agents: 100 }), [true, 5, 3, 12]);
  assert.deepEqual(w({ agents: 10 }), [true, 3, 1, 8]); assert.deepEqual(w({ builders: 2, agents: 3 }), [true, 2, 1, 6]); assert.deepEqual(w({ builders: 5, agents: 6 }), [true, 5, 1, 8]); assert.deepEqual(w({ builders: 1 }), [true, 2, 1, 8]);
  assert.deepEqual(w({ builders: -3, reviewers: 0, agents: 0 }).slice(1), [2, 1, 8]);
});
/* ---- more work for a team whose goal is met ---- */
test('nextGoal: what the orchestrator hears about the next goal', () => {
  assert.equal(TMR.nextGoal('Add a search\nto the list', 2), `The user has a next goal for this team:

Add a search
to the list

Your last goal is met, and its work is in the user's project. The user may have changed or committed it since. Builders start from the project as it is now. Plan only the new goal with set_plan: the old tasks are done, and Nova does not know them any more.

At most 2 builders work at the same time. Tasks beyond that wait.`);
});
test('earlier: the goals before this one with their summaries, the newest last and always whole, at most 4,000 characters', () => {
  const one = TMR.earlier({ goal: 'Add a login', sum: 'There is a login.' }); has(one, 'Add a login', 'There is a login.');
  const two = TMR.earlier({ goal: 'Add a search', sum: '', earlier: one }); assert.ok(two.startsWith(one) && two.indexOf('Add a login') < two.indexOf('Add a search'));
  /* many goals: the oldest go */
  let l = ''; for (let i = 1; i <= 60; i++) { l = TMR.earlier({ goal: `Goal ${i}.`, sum: 'Done. '.repeat(20), earlier: l }); assert.ok(l.length <= 4000, l.length); } has(l, 'Goal 60.', 'Goal 59.'); assert.ok(!l.includes('Goal 1.') && l.indexOf('Goal 59.') < l.indexOf('Goal 60.'));
  /* a long one is cut, with its beginning kept, and never through the middle of a character */
  for (const n of [0, 1]) { const x = TMR.earlier({ goal: 'G' + 'x'.repeat(n) + '\u{1F600}'.repeat(5000), sum: 'S' + 'x'.repeat(n) + '\u{1F600}'.repeat(5000), earlier: 'o'.repeat(n) + '\u{1F600}'.repeat(1900) }); assert.ok(x.length <= 4000 && x.isWellFormed()); has(x, 'G' + 'x'.repeat(n) + '\u{1F600}', 'S' + 'x'.repeat(n) + '\u{1F600}'); }
});
test('the earlier goals are kept for a restart', () => {
  const T = { ...drawn(), earlier: 'Before', trees: new Set(), queue: [], job: null }; assert.equal(JSON.parse(JSON.stringify(TMR.keep(T, () => ''))).earlier, 'Before');
});
/* ---- the browser's question about a site ---- */
const site = (at = 5, more = {}) => ({ id: 'site1', site: 'https://shop.example', at, ...more });
test('siteMay: this PC takes no question, any other site one, unless the team works without asking', () => {
  for (const s of ['http://localhost:5173', 'https://localhost', 'http://127.0.0.1:8080', 'http://127.0.0.1']) for (const free of [false, true]) assert.equal(TMR.siteMay(s, free), 'yes', s);
  for (const s of ['https://shop.example', 'http://localhost.evil.example', 'http://localhost.', 'http://127.0.0.1.evil.example:80', 'http://my-localhost:5173', 'http://127.0.0.12', 'http://192.168.0.4:3000', 'http://[::1]:5173', '', undefined]) { assert.equal(TMR.siteMay(s, false), 'ask', s); assert.equal(TMR.siteMay(s), 'ask', s); assert.equal(TMR.siteMay(s, true), 'yes', s); }
});
test('calls: the question about a site is one of them, in its turn, with three choices and no words of the user\'s own', () => {
  const S = drawn({ asks: [ask('q9', 'b3'), ask('q1', 'o')] }), b2 = S.agents[2]; b2.waits = ''; b2.site = site(); const l = TMR.calls(S), c = l[1];
  assert.deepEqual(l.map((c) => [c.id, c.kind, c.agent]), [['q1', 'ask', 'o'], ['site1', 'site', 'b2'], ['q9', 'ask', 'b3']]);
  assert.deepEqual([c.title, c.text, c.choices, c.own, c.open, c.go, c.miss], ['Builder 2 waits for you.', "It wants to use https://shop.example in Nova's browser.", ['Yes', 'Always on this site', 'No'], false, '', false, '']);
  /* what a yes means; the orchestrator does not hear of it, so nothing says that it does */
  has(c.small, 'on this site only', 'signed in'); assert.ok(!c.small.includes('knows'));
  S.asks = []; const n = TMR.need(S); assert.deepEqual([n.c.id, n.more, n.line, n.go], ['site1', 0, c.text, 'Answer']); assert.equal(TMR.brief(S), 'Team: needs you');
  /* one agent, one card: not also as one that does nothing */
  b2.t = {}; b2.looked = true; assert.deepEqual(TMR.calls(S).map((c) => c.kind), ['site']); b2.looked = false; b2.site = null; assert.deepEqual(TMR.calls(S), []);
});
test('an agent with such a question waits for the user, everywhere it shows', () => {
  const S = drawn(), b1 = S.agents[1], b2 = S.agents[2]; b2.waits = ''; b2.step = 'building'; assert.equal(TMR.asking(b2), false); b2.site = site();
  assert.deepEqual([TMR.asking(b2), TMR.asking({ waits: 'user' }), TMR.step(b2), TMR.word(S, b2)], [true, true, 'Waits for you', { w: 'Waits for you', st: 'waiting' }]);
  assert.deepEqual([row(S, 't:2').user, row(S, 't:2').busy], [true, false]); const c = card(S, '2'); assert.deepEqual([c.st, c.now, c.by], ['need', 'Builder 2 waits for you', 'b2']); has(TMR.stopAsk(S, b2).text, 'Its question to you goes too.');
  /* it does not "go on" beside another question */
  S.asks = [ask('q1', 'b3')]; b1.waits = ''; b1.step = 'building'; assert.ok(!/Builders/.test(TMR.calls(S)[0].small)); has(TMR.calls(S)[0].small, 'Builder 1 goes on.');
});
test('the address of a site is neither told to Nova AI nor kept', () => {
  const S = drawn(); S.agents[2].site = site(); const s = TMR.spoken(S); has(s.asks, "It wants to use a website in Nova's browser.", '1. Yes; 2. Always on this site; 3. No'); has(s.waits, 'Builder 2 waits for you.');
  assert.ok(!JSON.stringify(s).includes('shop.example')); const k = TMR.keep({ ...S, trees: new Set(), queue: [], job: null }, () => ''); assert.ok(!JSON.stringify(k).includes('shop.example') && k.agents.every((a) => !('site' in a)));
});
/* ---- the Status panel: what it says, from the team and from facts about each window ---- */
const NOW = 1_800_000_000_000, MIN = 60_000;
/* builder 1 builds, builder 2 too, the orchestrator waits in get_work */
const atWork = (b1 = {}, more = {}) => drawn({ agents: [say('o', 'orchestrator', 'watching'), say('b1', 'builder', 'building', { task: '1', ...b1 }), say('b2', 'builder', 'building', { task: '2' })], ...more });
const fact = (more = {}) => ({ rests: false, held: false, bg: 0, read: true, at: NOW - 10_000, call: null, cmd: false, ...more });
const status = (S, b1 = {}, more = {}) => TMR.status(S, { o: fact({ rests: true, held: true }), b1: fact(b1), b2: fact(), ...more }, NOW);
const sign = (v, id = 'b1') => v.agents.find((a) => a.id === id);

test('status: a question comes before everything', () => {
  const S = atWork({ waits: 'user' }, { asks: [ask('q1', 'b1')], paused: true }); S.agents[2].stalled = true;
  const v = status(S, { rests: true }, { b2: fact({ rests: true, at: NOW - 30 * MIN }) });
  assert.deepEqual([v.t, v.title, sign(v).mark, sign(v).line], ['need', 'Waiting for you', 'ask', 'Asked you a question']);
  const c = TMR.calls(S)[0]; assert.equal(v.why, c.title + ' ' + c.small);
  const web = atWork({ site: site() }), w = status(web); assert.deepEqual([w.t, sign(w).mark, sign(w).line], ['need', 'ask', 'Asks to use a website']);
});
test('status: an alarm of the engine (looked) is stuck, not need', () => {
  const S = atWork({ looked: true }); assert.deepEqual(TMR.calls(S).map((c) => c.kind), ['look']);
  const v = status(S, { rests: true }); assert.deepEqual([v.t, v.title, sign(v).mark, sign(v).line], ['stuck', 'Builder 1 looks stuck', 'bad', 'Nothing is running']);
  assert.equal(v.why, 'It does nothing, and Nova cannot see why. Its window may show a sign-in or a limit.');
});
test('status: paused wins over an agent that is flagged', () => {
  const v = status(atWork({ stalled: true }, { paused: true }), { rests: true }); assert.deepEqual([v.t, v.title, v.why], ['held', 'Paused', 'Nobody goes on until you click Resume.']);
  /* its row is no alarm either: nobody goes on, so an agent that does nothing is no news */
  assert.deepEqual([sign(v).mark, sign(v).line], ['', 'Building']);
  const w = status(atWork({}, { paused: true }), { rests: true, at: NOW - 30 * MIN }); assert.deepEqual([sign(w).mark, sign(w).line], ['', 'Building']);
});
test('status: silent 5 minutes, rests, owes, nothing open is stuck', () => {
  const v = status(atWork(), { rests: true, at: NOW - TMR.STATUS_MIN * MIN });
  assert.deepEqual([TMR.STATUS_MIN, v.t, v.title, v.why, sign(v).mark, sign(v).ago], [5, 'stuck', 'Builder 1 looks stuck', 'It did nothing for 5 minutes, and none of its commands is running.', 'bad', '5 minutes ago']);
  /* who waits for something, was paused or owes nothing is not */
  for (const x of [{ waits: 'answer' }, { waits: 'memory' }, { paused: true }, { step: 'review', round: 1 }]) { const w = status(atWork(x), { rests: true, at: NOW - 30 * MIN }); assert.deepEqual([w.t, w.title, sign(w).mark], ['run', 'Working', ''], JSON.stringify(x)); }
});
test('status: 4 minutes 59 seconds is not stuck', () => {
  for (const rests of [true, false]) { const v = status(atWork(), { rests, at: NOW - 299_000 }); assert.deepEqual([v.t, v.title, v.why], ['run', 'Working', 'Nothing needs you.']); }
});
test('status: an open command is quiet, never stuck', () => {
  const v = status(atWork({ stalled: true }), { rests: true, at: NOW - 10 * MIN, call: NOW - 10 * MIN, cmd: true });
  assert.deepEqual([v.t, v.title, sign(v).mark, sign(v).line], ['run', 'Working, quiet for 10 minutes', '', 'A command has been running for 10 minutes']);
  assert.equal(v.why, 'Builder 1 waits for a command that is still running. Long commands look like this.');
  assert.equal(sign(status(atWork(), { call: NOW - 5000, cmd: true })).line, 'A command has been running for 1 minute');
  /* a call that runs no command holds it back from stuck too, and the row has its step */
  const w = status(atWork(), { rests: true, at: NOW - 10 * MIN, call: NOW - 10 * MIN }); assert.deepEqual([w.t, w.title, sign(w).line], ['run', 'Working, quiet for 10 minutes', 'Building']);
  assert.equal(w.why, 'Builder 1 started something that has not come back yet.');
  has(status(atWork(), { at: NOW - 10 * MIN, call: NOW - 10 * MIN, bg: 1 }).why, 'a command that is still running');
});
test('status: background work wins over the alarm', () => {
  const v = status(atWork({ looked: true }), { rests: true, bg: 1 }); assert.deepEqual([v.t, v.title, sign(v).mark, sign(v).line], ['run', 'Working', '', 'Something still runs in the background']);
});
test('status: a window that shows work with a silent file is quiet with its own why', () => {
  const v = status(atWork(), { at: NOW - 12 * MIN }, { b2: fact({ at: NOW - 7 * MIN }) });
  assert.deepEqual([v.t, v.title, v.why], ['run', 'Working, quiet for 12 minutes', 'Builder 1 wrote nothing for 12 minutes, but its window still shows work.']);
  assert.equal(status(atWork(), { at: NOW - 5 * MIN }).title, 'Working, quiet for 5 minutes');
  /* the longest silence counts, not the first */
  has(status(atWork(), { at: NOW - 7 * MIN }, { b2: fact({ at: NOW - 12 * MIN }) }).why, 'Builder 2');
});
test('status: an agent whose work is over is not quiet', () => {
  const S = atWork({ step: 'merged' }); S.agents.push(say('r1', 'reviewer', 'reported'), say('g1', 'git', 'done')); const old = fact({ at: NOW - 30 * MIN, bg: 1 });
  assert.equal(status(S, old, { r1: old, g1: old }).title, 'Working');
});
test('status: an orchestrator that waits in get_work is neither quiet nor stuck', () => {
  const v = status(atWork(), {}, { o: fact({ rests: true, held: true, at: NOW - 60 * MIN }) }); assert.deepEqual([v.t, v.title, sign(v, 'o').mark, sign(v, 'o').ago], ['run', 'Working', '', '1 h ago']);
  assert.equal(status(atWork(), {}, { o: fact({ held: true, at: NOW - 60 * MIN }) }).title, 'Working');
});
test('status: an agent that waits inside a call to Nova is never stuck by silence, only by the alarm', () => {
  const S = atWork(); S.tasks[0].decide = 'rounds'; assert.equal(TMR.owes(S, S.agents[0]), 'decide'); const o = { o: fact({ rests: true, held: true, at: NOW - 60 * MIN }) };
  const v = status(S, {}, o); assert.deepEqual([v.t, v.title, sign(v, 'o').mark], ['run', 'Working', '']);
  S.agents[0].looked = true; assert.equal(status(S, {}, o).title, 'Orchestrator looks stuck');
});
test('status: the open call of an agent that waits inside a call to Nova is that wait, no open work', () => {
  const x = { rests: true, held: true, at: NOW - 40 * MIN, call: NOW - 40 * MIN, cmd: true }, v = status(atWork(), x); assert.deepEqual([v.t, v.title, sign(v).mark, sign(v).line], ['run', 'Working', '', 'Building']);
  /* what runs in the background still is, also against the alarm */
  const w = status(atWork({ looked: true }), { ...x, bg: 1 }); assert.deepEqual([w.t, w.title, sign(w).line], ['run', 'Working, quiet for 40 minutes', 'Something still runs in the background']); has(w.why, 'a command that is still running');
  assert.equal(status(atWork({ looked: true }), x).t, 'stuck');
});
test('status: an agent whose file cannot be read is never stuck by silence', () => {
  const v = status(atWork(), { rests: true, read: false, at: null }); assert.deepEqual([v.t, v.title, sign(v).ago, sign(v).line], ['run', 'Working', '', 'Building. Nova cannot read its notes']);
  /* the engine's alarm still counts */
  assert.equal(status(atWork({ stalled: true }), { rests: true, read: false, at: null }).t, 'stuck');
});
test('status: an agent without a window has no row', () => {
  const S = atWork(); S.agents.push(say('b3', 'builder', 'stopped')); const v = TMR.status(S, { b2: fact(), o: fact(), b3: fact() }, NOW);
  assert.deepEqual(v.agents.map((a) => [a.id, a.role, a.name]), [['o', 'orchestrator', 'Orchestrator'], ['b2', 'builder', 'Builder 2']]);
});
test('ago says just now, minutes and hours', () => {
  assert.deepEqual([0, 59_000, 60_000, 14 * MIN, 65 * MIN, null, undefined].map(TMR.ago), ['just now', 'just now', '1 minute ago', '14 minutes ago', '1 h 5 min ago', '', '']);
});
test('the total names time, tasks and files', () => {
  const S = atWork({}, { work: Array.from({ length: 9 }, (_, i) => i + '.ts') }); S.tasks[0].st = 'done';
  assert.equal(TMR.status(S, {}, NOW, 47 * MIN).total, '47 min so far. 1 of 4 tasks merged, 9 files in the merged work.');
  for (const took of [0, undefined]) assert.equal(TMR.status(S, {}, NOW, took).total, '1 of 4 tasks merged, 9 files in the merged work.');
});
test('sumPlan: each task with the word of its card, then what Nova says', () => {
  const S = atWork(); S.tasks[2].st = 'done';
  assert.equal(TMR.sumPlan(S, status(S)), "1. Limit login: Building\n2. Login history page: Building\n3. Mail: Merged\n4. Docs: Waits for tasks 1 and 2\nNova's own reading: Working. Nothing needs you.");
});
test('sumPlan: long titles and many tasks are cut, what Nova says is not', () => {
  const S = atWork(), v = status(S), end = "\nNova's own reading: Working. Nothing needs you."; S.tasks[0].title = 'x'.repeat(5000);
  assert.equal(TMR.sumPlan(S, v).split('\n')[0], '1. ' + 'x'.repeat(100) + '...: Building');
  S.tasks = Array.from({ length: 60 }, (_, i) => ({ ...S.tasks[1], id: String(i + 1), title: 'y'.repeat(200) })); const all = TMR.sumPlan(S, v); assert.ok(all.endsWith('...' + end)); assert.equal(all.length, 3003 + end.length);
});
test('statusDemo gives a fact for every live agent with a window and four sentences', () => {
  const S = { ...drawn({ tasks: [], agents: [say('o', 'orchestrator', 'reading')] }), said: [], ship: null }, sums = new Set(), ran = new Set();
  for (const s of [null, ...TMR.demo()]) {
    if (s?.hold) TMR.settle(S, TMR.asks(S)[0].id, { pick: 0 });
    for (const id of s?.f(S) || []) S.agents.find((a) => a.id === id).t = { w: id };
    for (const id of s?.leave || []) Object.assign(S.agents.find((a) => a.id === id), { gone: true, t: null });
    const { facts, sum } = TMR.statusDemo(S, NOW), v = TMR.status(S, facts, NOW);
    assert.deepEqual(Object.keys(facts), S.agents.filter((a) => TMR.live(a) && a.t).map((a) => a.id)); assert.notEqual(v.t, 'stuck');
    const b1 = S.agents.find((a) => a.id === 'b1'), runs = ['building', 'checking'].includes(b1?.step);
    /* the long command is there only while it builds and checks, and the summary says so only then */
    if (facts.b1) { ran.add(b1.step); assert.deepEqual([facts.b1.call, facts.b1.cmd], runs ? [NOW - 7 * MIN, true] : [null, false], b1.step); assert.equal(sum.now.includes('tests are running'), runs, b1.step); }
    for (const [id, f] of Object.entries(facts)) if (id !== 'b1' || !runs) assert.ok(NOW - f.at < MIN && f.at <= NOW);
    assert.deepEqual(Object.keys(sum), ['done', 'now', 'left', 'finish']); for (const x of Object.values(sum)) assert.match(x, /^[A-Z][^\u2013\u2014]+\.$/);
    sums.add(sum.done);
  }
  /* what it says is done follows the run */
  assert.deepEqual([...ran], ['building', 'checking', 'review', 'merging']); assert.equal(sums.size, 3);
});
test('STATUS: a sentence for every reason, and no long dash', () => {
  assert.deepEqual(Object.keys(TMR.STATUS.why), ['none', 'signin', 'limit', 'time', 'bad', 'empty']); for (const x of Object.values(TMR.STATUS.why)) assert.match(x, /^[A-Z].+\.$/);
  const all = Object.values(TMR.STATUS).flatMap((x) => typeof x === 'function' ? x('11:05') : typeof x === 'object' ? Object.values(x) : x);
  assert.ok(all.includes('Checked at 11:05.') && all.every((x) => typeof x === 'string' && x && !/[\u2013\u2014]/.test(x))); assert.ok(Object.isFrozen(TMR.STATUS));
});
test('STAY: the two names of the button of the card at the end', () => {
  assert.deepEqual(TMR.STAY, { chat: 'Back to the orchestrator', fold: 'Stay, I will say later' }); assert.ok(Object.isFrozen(TMR.STAY));
});
/* ---- a next goal that the user wrote to the orchestrator ---- */
const may = (x) => TMR.nextMay({ won: true, nexting: false, began: true, sent: 50, met: 10, stop: 20, used: 30, ...x });
test('nextMay: a sent message after the goal, the last turn end and the last try opens it', () => {
  assert.equal(may(), ''); assert.equal(may({ stop: 0, used: 0 }), ''); assert.equal(may({ sent: 31 }), '');
});
test('nextMay: no message, one from before the goal, before the last Stop, or used up is refused', () => {
  const l = [{ sent: 0, met: 0, stop: 0, used: 0 }, { sent: 0 }, { met: 60 }, { stop: 60 }, { used: 60 }, /* no turn is known to have begun with it */ { began: false }, { began: undefined }, /* the same moment is a doubt */ { met: 50 }, { stop: 50 }, { used: 50 }].map(may);
  for (const why of l) assert.equal(why, 'Only the user gives this team a next goal. Nothing was started. If the user asked for more work, tell them to write it to you here and send it, or to click "What is next?" in the team.');
});
test('nextMay: not won, and already looking, each say so', () => {
  assert.equal(may({ won: false }), 'The goal is not met yet.'); assert.equal(may({ won: false, nexting: true }), 'The goal is not met yet.');
  assert.equal(may({ nexting: true }), 'Nova already looks at a next goal. Call get_work and wait.');
  /* what is missing is no word of the user */
  assert.notEqual(TMR.nextMay({ won: true }), '');
});
test('Nova AI is told both ways to a next goal, and that neither is hers', () => { for (const x of ['What is next?', TMR.STAY.chat, 'never write or send']) assert.ok(TMR.NEXT.includes(x), x); });
test('the orchestrator is told how more work begins', () => {
  assert.equal(TMR.MORE, 'If the user writes you more work here, call next_goal with it and do nothing of it yourself. A question is no new work: answer it.');
});
