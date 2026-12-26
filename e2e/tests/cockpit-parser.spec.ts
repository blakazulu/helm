import { expect, test } from '@playwright/test';
import { pageSource } from '../fixtures/page';
import * as S from '../fixtures/tui-samples';

/**
 * Unit tests for the cockpit's screen reader (AGP in page/script), on captured
 * Claude Code screens (e2e/fixtures/tui-samples.ts). AGP is pure (no DOM, no
 * globals), so it runs here in Node, cut from the stitched page between its markers.
 * Tagged @demo so it runs with the demo project (no app or page needed).
 */
type Parsed = {
  st: string;
  box: boolean;
  ask: null | { kind: string; q: string; menu?: boolean; cmd?: string; head?: string; sel?: number | null; opts: { k: string; label: string }[]; items?: string[]; yesno?: boolean };
  task: string;
  todo: null | { done: number; total: number; cur: string };
  last: string;
  ctx: number | null;
  error: string;
  interrupted: boolean;
  subs: { name: string; desc: string }[];
  gone: boolean;
};
const AGP = (() => {
  const src = pageSource();
  const a = src.indexOf('/* @agp-start');
  const b = src.indexOf('/* @agp-end */');
  if (a < 0 || b < a) throw new Error('AGP markers not found in the page');
  return new Function(src.slice(a, b) + ';return AGP;')() as {
    screen: (lines: string[]) => Parsed;
    term: (lines: string[]) => { url: string; prompt: boolean };
    trust: (lines: string[]) => null | { no: boolean };
  };
})();
const read = (s: string) => AGP.screen(S.lines(s));

test.describe('the screen reader', { tag: ['@demo', '@cockpit'] }, () => {
  test('real Claude Code: the idle input box and the status line context', () => {
    const p = read(S.realIdle);
    expect(p.st).toBe('idle');
    expect(p.box).toBe(true);
    expect(p.ask).toBeNull();
    expect(p.ctx).toBe(0);
    expect(read(S.realAfterEsc).st).toBe('idle');
  });

  test('real Claude Code: a select menu, its options and the highlighted one, also scrolled', () => {
    const p = read(S.realModelMenu);
    expect(p.st).toBe('waiting');
    expect(p.ask?.menu).toBe(true);
    expect(p.ask?.kind).toBe('choice');
    expect(p.ask?.opts).toEqual([
      { k: '2', label: 'Opus 5.5' },
      { k: '3', label: 'Fable 5.2' },
    ]);
    expect(p.ask?.sel).toBe(3);
    expect(p.ask?.q).toContain('Select model');
    const m = read(S.realModelMenuMoved);
    expect(m.ask?.sel).toBe(4);
    expect(m.ask?.opts.map((o) => o.k)).toEqual(['3', '4']);
  });

  test('a permission dialog: command, question and options', () => {
    const p = read(S.permission);
    expect(p.st).toBe('waiting');
    expect(p.ask).toMatchObject({ kind: 'permission', menu: true, q: 'Do you want to proceed?', cmd: 'git push origin main', sel: 1 });
    expect(p.ask?.opts.map((o) => o.label)).toEqual([
      'Yes',
      "Yes, and don't ask again for git push commands in C:\\Code\\Work\\poc",
      'No, and tell Claude what to do differently (esc)',
    ]);
    const e = read(S.editPermission);
    expect(e.ask).toMatchObject({ kind: 'permission', q: 'Do you want to make this edit to auth.ts?', sel: 2, head: 'Edit file' });
    expect(e.ask?.opts).toHaveLength(3);
  });

  test('the hint Claude Code shows at the right edge (● high · /effort) is no message', () => {
    const rule = '─'.repeat(109);
    const hint = ' '.repeat(92) + '● high · /effort';
    const foot = [hint, rule, '❯ ', rule, '  auto mode on (shift+tab to cycle)'];
    // it sits between the spinner and the input box: Claude is still working
    const busy = AGP.screen(['● I will run the tests.', '', '✻ Running the tests… (12s · esc to interrupt)', '', ...foot]);
    expect(busy).toMatchObject({ st: 'working', box: true, task: 'Running the tests', last: 'I will run the tests.' });
    // idle: Claude's last message is the real one, so its question counts
    const idle = AGP.screen(['● Done.', '', '● Should I push it?', '', ...foot]);
    expect(idle).toMatchObject({ st: 'waiting', box: true, last: 'Should I push it?' });
    expect(AGP.screen(['Claude Code v2.1.332', '', ...foot])).toMatchObject({ st: 'idle', last: '' });
  });

  test('working: the spinner task, the todo list, the last tool line, context and a subagent', () => {
    const p = read(S.working);
    expect(p.st).toBe('working');
    expect(p.task).toBe('Adding the waiting state to the bar');
    expect(p.todo).toEqual({ done: 2, total: 4, cur: 'Add the waiting state to the bar' });
    expect(p.last).toBe('Bash(npx playwright test e2e/tests/inbox.spec.ts)');
    expect(p.ctx).toBe(41);
    expect(p.subs).toEqual([{ name: 'Explore', desc: 'Find every caller of createCoupon' }]);
    // for the log when a window turns to waiting: how many lines sit under the input box, and how many were read
    expect(p.box).toBe(true);
    expect(p.below).toBeGreaterThanOrEqual(0);
    expect(p.n).toBe(S.lines(S.working).length);
    // the older boxed input
    const o = read(S.oldBox);
    expect(o.st).toBe('working');
    expect(o.task).toBe('Pondering');
  });

  test('a question at the end of a reply: yes or no, numbered options, several questions', () => {
    const q = read(S.question);
    expect(q.st).toBe('waiting');
    expect(q.ask).toMatchObject({ kind: 'ask', yesno: true, opts: [] });
    expect(q.ask?.q).toContain('poster images');
    const c = read(S.choices);
    expect(c.st).toBe('waiting');
    expect(c.ask?.opts).toEqual([
      { k: '1', label: 'Recreate both on the new prices' },
      { k: '2', label: 'Archive them and show a migration notice' },
      { k: '3', label: 'Leave them on the legacy price for now' },
    ]);
    expect(c.ask?.q).toContain('How should I');
    const m = read(S.multi);
    expect(m.ask).toMatchObject({ kind: 'multi', q: 'Two things before I wire it in:' });
    expect(m.ask?.items).toEqual(['Keep the old OCR path behind a LEGACY_OCR flag?', 'Bump the version to 2.4.0 in this change?']);
    /* questions that end a sentence in the middle of a line, with more text after them */
    const mm = read(S.multiMidLine);
    expect(mm.ask).toMatchObject({ kind: 'multi' });
    expect(mm.ask?.items).toEqual(['Review the plan. Does it capture what you want?', 'Commits. Your rules say only commit when asked. May I commit per task?']);
  });

  test('finished, failed, a numbered summary is no question, and a shell after Claude exits', () => {
    const f = read(S.finished);
    expect(f.st).toBe('idle');
    expect(f.last).toBe('Both coupons now use the new prices; old links keep working.');
    const e = read(S.apiError);
    expect(e.st).toBe('idle');
    expect(e.error).toContain('API Error: 529');
    expect(read(S.summaryNoQuestion).st).toBe('idle');
    const g = read(S.shellAfterExit);
    expect(g.st).toBe('unknown');
    expect(g.gone).toBe(true);
  });

  test('a spinner from an older frame above a newer message is history, not work', () => {
    const p = read(S.staleSpinner);
    expect(p.st).toBe('waiting');
    expect(p.task).toBe('');
    expect(p.todo).toBeNull();
    expect(p.ask).toMatchObject({ kind: 'ask', yesno: true });
    expect(p.ask?.q).toContain('Should I also add the same limit');
    // the spinner right above the box (with its todos) still counts
    expect(read(S.working).st).toBe('working');
  });

  test('waiting for background agents is work, not finished', () => {
    const p = read(S.backgroundWait);
    expect(p).toMatchObject({ st: 'working', box: true, bg: true, task: 'Waiting for 2 background agents to finish' });
    expect(p.ask).toBeNull();
    expect(read(S.backgroundWait.replace('2 background agents', '1 background agent')).st).toBe('working');
    // above a newer message it is history
    expect(read(S.backgroundWait.replace('\n✻ Waiting for 2 background agents to finish\n', '\n✻ Waiting for 2 background agents to finish\n\n● Both agents are done.\n')).st).toBe('idle');
  });

  test('a turn past a minute is still work, not a failure from an older error', () => {
    for (const time of ['2m 19s', '1h 2m 3s', '59s', '3m 0s']) {
      const p = read(S.longTurn.replace('2m 19s', time));
      expect(p).toMatchObject({ st: 'working', task: 'Ideating' });
    }
  });

  test("a program's own first prompt, and what only names one", () => {
    // more of it: e2e/team-engine.test.mjs
    expect(AGP.trust(S.lines(S.claudeTrust))).toEqual({ no: true });
    expect(AGP.trust(S.lines(S.claudeTrustYes))).toEqual({ no: false });
    expect(AGP.trust(S.lines(S.codexTrust))).toEqual({ no: false });
    for (const s of [S.trustProse, S.trustPermission, S.realIdle, S.realModelMenu, S.working, S.shellAfterExit]) expect(AGP.trust(S.lines(s))).toBeNull();
    // it is over, and a shell with a prompt of its own stands under it
    for (const s of ['\n\n❯ ', '\n❯ ', '\n\nWorking']) expect(AGP.trust(S.lines(S.claudeTrust + s))).toBeNull();
    // the reader of an ordinary Claude window says what it said before
    expect(read(S.claudeTrust).st).toBe('unknown');
  });

  test('a terminal: a dev server while it runs, gone once the prompt is back', () => {
    expect(AGP.term(S.lines(S.devServer))).toEqual({ url: 'http://localhost:5173/', prompt: false, fw: 'Vite 7.2.0', local: true, net: '', nets: [], cmd: 'npm run dev' });
    expect(AGP.term(S.lines(S.devServerStopped)).url).toBe('');
    expect(AGP.term(['PS C:\\x> ']).url).toBe('');
  });
});
