import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { codexTrust, lines } from '../fixtures/tui-samples';

/**
 * A team with several builders (parts 323, 3241 and 3242, team_git.rs) on a real git project: the tests are the agents. They write
 * the request files nova.exe --team-tool writes, change files in the builders' worktrees, and read the replies.
 */
/** a task's card on the map */
const onMap = (page: Page, title: string) => page.locator('.tt-task').filter({ has: page.locator('b', { hasText: title }) });
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const task = (id: string, files: string[], needs: string[] = []) => ({ id, title: 'Task ' + id, task: 'Do part ' + id, files, needs });

/* WebView2 runs Tauri's start-up scripts in every frame; the mockup preview's frames (without allow-scripts) refuse them and say
   so in the console: the sandbox at work, not an error of Nova's (as in previews.spec.ts) */
const SANDBOX_NOTE = /^Blocked script execution in 'http:\/\/novapreview\.localhost\/\w+(?:\/[^']+)?' because the document's frame is sandboxed and the 'allow-scripts' permission is not set\.$/;

async function team(page: Page, sandbox: string, name: string, lim: object, manager = 'codex') {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  const dir = path.join(sandbox, name);
  fs.mkdirSync(dir, { recursive: true });
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  for (const f of ['a', 'b', 'c', 'd', 'e']) fs.writeFileSync(path.join(dir, f + '.txt'), `${f} one\n`);
  git('init', '--quiet', '--initial-branch=main');
  for (const [k, v] of [['user.name', 'Nova E2E'], ['user.email', 'e2e@nova.invalid'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) git('config', k, v);
  git('add', '-A');
  git('commit', '--quiet', '--no-verify', '-m', 'first');
  // Codex is a builder only with its own Windows sandbox on, and Nova reads that from its settings
  const own = path.join(sandbox, '.codex', 'config.toml'), had = fs.existsSync(own) ? fs.readFileSync(own) : null;
  fs.mkdirSync(path.dirname(own), { recursive: true });
  fs.writeFileSync(own, '[windows]\nsandbox = "unelevated"\n');
  // the windows start no real program, and what the PC has free decides nothing
  await js(page, "(globalThis.__k=[aiLook,AIC.info,aiCmd,desktop.nova.teamMem],desktop.nova.teamMem=async l=>({free:21*2**30,used:l.map(()=>0)}),aiLook=async()=>{},AIC.info={claude:{path:'claude',onPath:true},codex:{path:'codex',onPath:true},open:{path:''}},aiCmd=()=>'echo x',aiSet('codex',true),1)");
  const calls = await js<string>(page, 'CK.dir');
  await js(page, `(addRepo(${JSON.stringify(dir)}),teamStart(${JSON.stringify(dir)},'All parts are done',{manager:'${manager}',builder:'codex',reviewer:'codex'},0,'type a.txt',null,{lim:${JSON.stringify(lim)}}).then(()=>1))`);
  const agent = <T = unknown>(id: string, what: string) => js<T>(page, `(a=>a&&(${what}))(TT.agents.find(a=>a.id==='${id}'))`);
  const n: Record<string, number> = {};
  /** a call of an agent; its number is needed only for the answer */
  const ask = async (id: string, tool: string, args: object = {}) => {
    await expect.poll(() => agent(id, '!!a.t'), { timeout: 60_000 }).toBe(true);
    const [w, key] = await agent<[string, string]>(id, '[a.t.aid,a.t.tmKey]');
    n[w] = (n[w] ?? 0) + 1;
    const f = path.join(calls, `${w}.${n[w]}.ask`), out = path.join(calls, `${w}.${n[w]}.ans`);
    fs.writeFileSync(f + '.tmp', JSON.stringify({ id: w, key, n: n[w], tool, args }));
    fs.renameSync(f + '.tmp', f);
    return out;
  };
  /** the same, with its answer: an error starts with "ERR " */
  const call = async (id: string, tool: string, args: object = {}) => {
    const out = await ask(id, tool, args);
    await expect.poll(() => fs.existsSync(out), { timeout: 60_000, message: `${id} ${tool}` }).toBe(true);
    const a = JSON.parse(fs.readFileSync(out, 'utf8')) as { text: string; error?: boolean };
    fs.rmSync(out);
    return (a.error ? 'ERR ' : '') + a.text;
  };
  const step = (id: string) => agent<string>(id, 'TMR.step(a)');
  const at = (id: string, s: string | RegExp) => expect.poll(() => step(id), { timeout: 60_000 }).toMatch(s);
  const st = (id: string) => js<string>(page, `TT.tasks.find(t=>t.id==='${id}').st`);
  /** the task is done, and so is all that Nova does after the merge */
  const merged = (id: string) => expect.poll(() => js<string>(page, `TT.tasks.find(t=>t.id==='${id}').st+!!TT.job`), { timeout: 60_000 }).toBe('donefalse');
  /** the message is there: a get_work before that gives only the notes */
  const told = (id: string, text: string) => expect.poll(() => agent(id, `a.box.some(m=>m.text.includes(${JSON.stringify(text)}))`), { timeout: 60_000 }).toBe(true);
  const write = async (id: string, file: string, text: string) => {
    const f = path.join(await agent<string>(id, 'a.dir'), file);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  };
  /** the one reviewer of a builder finds nothing */
  const approve = async (id: string) => {
    expect(await call(id, 'get_work')).toContain('open_reviewers');
    expect(await call(id, 'open_reviewers', { looks_at: ['All of it'] })).not.toMatch(/^ERR/);
    const r = await js<string>(page, `TT.agents.findLast(a=>a.opener==='${id}').id`);
    expect(await call(r, 'get_work')).toContain('Do part');
    // its window may close before the answer can be read
    await ask(r, 'finish_work', { result: 'Good', problems: 0, still: 0 });
  };
  /** an agent's question, opened by a click on the popup under the map (it has the oldest one only); its buttons take real clicks only, and none in its first moment */
  const card = async (id: string) => {
    const q = () => js<string>(page, `TMR.calls(TT).find(c=>c.agent==='${id}')?.id??''`);
    await expect.poll(q, { timeout: 60_000 }).not.toBe('');
    const n = await q(), c = page.locator(`.tt-over .tt-ask[data-q="${n}"]`), wait = async () => page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
    if ((await js(page, 'TT.ui.open')) !== n) {
      // a preview that opened can lie over the group
      await js(page, '(ttFront(),1)');
      await expect(page.locator('.tt-need')).toBeVisible();
      await wait();
      if ((await js(page, 'TT.ui.call')) === n) await page.locator('.tt-need').click();
      else await js(page, `(ttOpen('${n}'),1)`);
    }
    await expect(c).toBeVisible();
    await wait();
    return c;
  };
  /** the last answer a waiting call got */
  const reply = async (out: string) => {
    await expect.poll(() => fs.existsSync(out), { timeout: 60_000 }).toBe(true);
    const a = JSON.parse(fs.readFileSync(out, 'utf8')) as { text: string };
    fs.rmSync(out);
    return a.text;
  };
  /** Nova closes and starts again: the windows and all that was at work are gone, the settings and the folders stay */
  const restart = async () => {
    await js(page, "(ttSave(true),clearInterval(TT.timer),ttUndraw(TT),TT=null,[...tiles].filter(t=>t.ai).forEach(t=>closeTile(t)),1)");
    await expect.poll(() => js(page, 'tiles.filter(t=>t.ai).length')).toBe(0);
    await js(page, '(teamOffer(),1)');
    return page.locator('.dlg.on');
  };
  let ended = false;
  const end = async () => {
    if (ended) return;
    ended = true;
    if (had) fs.writeFileSync(own, had);
    else fs.rmSync(own, { force: true });
    await js(page, 'Promise.resolve(TT&&ttClose()).then(()=>1)');
    await js(page, '([aiLook,AIC.info,aiCmd,desktop.nova.teamMem]=__k,1)');
  };
  return { dir, git, agent, ask, call, step, at, st, merged, told, write, approve, card, reply, restart, end };
}
/** the team and the replaced start line never outlive the test, also when it fails (then the first error counts) */
async function withTeam(page: Page, sandbox: string, name: string, lim: object, run: (t: Awaited<ReturnType<typeof team>>) => Promise<void>, manager?: string) {
  const t = await team(page, sandbox, name, lim, manager);
  try {
    await run(t);
  } catch (e) {
    await t.end().catch(() => {});
    throw e;
  }
  await t.end();
}

test.describe('A team with several builders (app)', { tag: ['@app', '@agents'] }, () => {
  test.setTimeout(240_000);
  // the map is drawn beside the engine: what throws there shows only as an error of the page
  test.beforeEach(({ app }) => { app.consoleErrors.length = 0; });
  test.afterEach(({ app }) => { expect(app.consoleErrors.filter((e) => !SANDBOX_NOTE.test(e))).toEqual([]); });

  test('two builders to the goal: a refused plan, a file outside, and the work in the project at the end', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-goal', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      expect(await t.call('o', 'get_work')).toContain('All parts are done');
      const no = await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['a.txt'])] });
      expect(no).toMatch(/^ERR/);
      expect(await js(page, 'TT.agents.length')).toBe(1);
      expect(await t.call('o', 'set_plan', { goal_facts: 'Keep it short', tasks: [task('1', ['a.txt']), task('2', ['b.txt'])] })).not.toMatch(/^ERR/);
      for (const id of ['1', '2']) expect(await t.call('b' + id, 'get_work')).toMatch(new RegExp(`Do part ${id}[^]*Keep it short`));
      // one team at a time
      expect(await js(page, "teamStart(rootPath,'x',{manager:'codex',builder:'codex',reviewer:'codex'},0)")).toBeNull();

      // b.txt is the other builder's
      await t.write('b1', 'a.txt', 'a two\n');
      await t.write('b1', 'b.txt', 'mine\n');
      await t.call('b1', 'finish_work', { result: 'Done' });
      expect(await t.call('b1', 'get_work')).toMatch(/b\.txt: it belongs to task 2[^]*Builder 2/);
      await t.write('b1', 'b.txt', 'b one\n');
      await t.call('b1', 'finish_work', { result: 'Done' });
      await t.at('b1', 'In review');
      await t.approve('b1');
      await t.merged('1');
      expect(await t.call('o', 'goal_met', { summary: 'x' })).toMatch(/^ERR/);

      await t.write('b2', 'b.txt', 'b two\n');
      await t.call('b2', 'finish_work', { result: 'Done' });
      await t.at('b2', 'In review');
      await t.approve('b2');
      await t.merged('2');
      // nothing is in the project before the goal is met
      expect(t.git('status', '--porcelain').trim()).toBe('');
      await t.told('o', 'Every task is merged');
      expect(await t.call('o', 'get_work')).toContain('Every task is merged');
      expect(await t.call('o', 'goal_met', { summary: 'Both parts are done' })).toContain("in the user's project");
      expect(await js(page, 'TT.st')).toBe('met');
      expect(fs.readFileSync(path.join(t.dir, 'a.txt'), 'utf8')).toBe('a two\n');
      expect(fs.readFileSync(path.join(t.dir, 'b.txt'), 'utf8')).toBe('b two\n');
      expect(t.git('log', '--format=%s').trim()).toBe('first');
      expect(t.git('branch', '--format=%(refname:short)').trim()).toBe('main');
      await t.end();
      expect(await js(page, '!TT')).toBe(true);
      expect(t.git('worktree', 'list', '--porcelain').match(/^worktree /gm)).toHaveLength(1);
    });
  });

  test('a clash goes to the git reviewer, between two builders and with what the user changed', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-clash', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['b.txt'])] });
      for (const id of ['b1', 'b2']) {
        await t.call(id, 'get_work');
        // a file with the mockups belongs to nobody, so both may add the same one. A page would be a question to the user
        await t.write(id, 'mockups/x.css', `/* ${id} */\n`);
      }
      await t.write('b1', 'a.txt', 'a two\n');
      await t.call('b1', 'finish_work', { result: 'Done' });
      await t.at('b1', 'In review');
      await t.approve('b1');
      await t.merged('1');
      await t.call('b2', 'finish_work', { result: 'Done' });
      await t.at('b2', 'In review');
      await t.approve('b2');
      await t.at('b2', 'Merging');
      expect(await t.call('g1', 'get_work')).toMatch(/clash in these files[^]*mockups\/x\.css[^]*Do part 2/);
      // the marks are still there
      await t.call('g1', 'finish_work', { result: 'Done', left_out: [] });
      expect(await t.call('g1', 'get_work')).toContain('still have marks');
      await t.write('g1', 'mockups/x.css', '/* b1 */\n/* b2 */\n');
      await t.ask('g1', 'finish_work', { result: 'Done', left_out: [] });
      await t.merged('2');

      fs.writeFileSync(path.join(t.dir, 'a.txt'), 'a mine\n');
      await t.told('o', 'Every task is merged');
      await t.call('o', 'get_work');
      expect(await t.call('o', 'goal_met', { summary: 'Done' })).toContain('The user changed the same lines');
      expect(await t.call('g2', 'get_work')).toMatch(/a\.txt[^]*the user's own work/);
      await t.write('g2', 'a.txt', 'a mine\na two\n');
      await t.ask('g2', 'finish_work', { result: 'Done', left_out: [] });
      expect(await t.call('o', 'get_work')).toContain("in the user's project");
      expect(fs.readFileSync(path.join(t.dir, 'a.txt'), 'utf8')).toBe('a mine\na two\n');
      expect(fs.readFileSync(path.join(t.dir, 'mockups', 'x.css'), 'utf8')).toBe('/* b1 */\n/* b2 */\n');
    });
  });

  test('the eighth agent of seven waits, and a stopped builder takes its reviewer along', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-full', { builders: 5, reviewers: 1, all: 7 }, async (t) => {
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: ['a', 'b', 'c', 'd', 'e'].map((f, i) => task(String(i + 1), [f + '.txt'])) });
      for (const id of ['b1', 'b2']) {
        await t.call(id, 'get_work');
        await t.write(id, (id === 'b1' ? 'a' : 'b') + '.txt', 'two\n');
        await t.call(id, 'finish_work', { result: 'Done' });
        await t.at(id, 'In review');
      }
      await expect.poll(() => js(page, 'TT.agents.filter(a=>a.t).length'), { timeout: 120_000 }).toBe(6);
      for (const id of ['b1', 'b2']) {
        await t.call(id, 'get_work');
        await t.call(id, 'open_reviewers', { looks_at: ['All of it'] });
      }
      await expect.poll(() => t.agent('r1', '!!a.t'), { timeout: 60_000 }).toBe(true);
      await t.at('r2', 'Waiting for a place');
      expect(await js(page, 'TT.agents.filter(a=>a.t).length')).toBe(7);

      // both windows go, the place is free, and the task waits for the orchestrator
      await js(page, "(ttStop(TT.agents.find(a=>a.id==='b1')),1)");
      await t.at('b1', 'Stopped');
      await t.at('r1', 'Stopped');
      await t.at('r2', 'Reading');
      expect(await t.st('1')).toBe('next');
      expect(await js(page, "TT.agents.filter(a=>a.role==='builder').length")).toBe(5);
      expect(await t.call('o', 'get_work')).toMatch(/Builder 1 \(b1\) is gone[^]*change_task/);
      // its work is not merged, so its folder stays
      const dir = await t.agent<string>('b1', 'a.dir');
      await t.end();
      expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('two\n');
    });
  });

  test('an agent that asks the user is held while another one is merged, and both notices reach the orchestrator', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-ask', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['b.txt'])] });
      for (const id of ['b1', 'b2']) await t.call(id, 'get_work');
      const out = await t.ask('b1', 'ask_user', { question: 'Which color?', choices: ['Red', 'Blue'] });
      await t.at('b1', 'Waits for you');
      expect(await t.call('o', 'get_work')).toMatch(/Builder 1 \(b1\) waits for the user[^]*Which color\?/);
      await t.write('b2', 'b.txt', 'b two\n');
      await t.call('b2', 'finish_work', { result: 'Done' });
      await t.at('b2', 'In review');
      await t.approve('b2');
      await t.merged('2');
      expect(await t.step('b1')).toBe('Waits for you');
      expect(fs.existsSync(out)).toBe(false);

      // a click made by a script answers nothing
      const card = await t.card('b1');
      await card.getByRole('button', { name: 'Red' }).evaluate((b) => (b as HTMLElement).click());
      expect(await js(page, "ttAnswer(new MouseEvent('click'),TMR.asks(TT)[0].id,{pick:0})")).toBe(false);
      expect(await t.step('b1')).toBe('Waits for you');
      await card.getByRole('button', { name: 'Blue' }).click();
      expect(await t.reply(out)).toMatch(/Which color\?[^]*Blue/);
      await t.at('b1', 'Building');
      // an agent that rests for a minute gets a card of its own, which is no question of b1
      expect(await js(page, "TMR.asks(TT).filter(q=>q.agent==='b1').length")).toBe(0);
      await expect(page.locator('.tt-ask')).toHaveCount(0);
      expect(await js(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).length')).toBe(0);
      await expect(onMap(page, 'Task 1')).toContainText('You said: Blue');
      expect(await t.call('o', 'get_work')).toMatch(/The user answered Builder 1 \(b1\)[^]*Blue/);
    });
  });

  test('mockups: they are picked inside the team, the preview opens only on Open full size, and what is handed in waits', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-mockups', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      // the pages that Nova was given for a frame and not told to forget
      await js(page, "(globalThis.__pv=[desktop.nova.previewPut,desktop.nova.previewDrop,new Set()],desktop.nova.previewPut=async(...a)=>{const id=await __pv[0](...a);__pv[2].add(id);return id;},desktop.nova.previewDrop=id=>{__pv[2].delete(id);return __pv[1](id);},1)");
      const pages = () => js<number>(page, '__pv[2].size');
      fs.mkdirSync(path.join(t.dir, 'mockups', 'Task-1'), { recursive: true });
      fs.writeFileSync(path.join(t.dir, 'mockups', 'Task-1', 'one.html'), '<p>mine</p>\n');
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt'])] });
      await t.call('b1', 'get_work');
      await t.write('b1', 'mockups/one.html', '<p>one</p>\n');
      await t.write('b1', 'mockups/two.html', '<p>two</p>\n');
      const out = await t.ask('b1', 'finish_work', { result: 'Done' });
      await t.at('b1', 'Waits for you');
      // beside the user's own file, never over it
      expect(fs.readFileSync(path.join(t.dir, 'mockups', 'Task-1', 'one.html'), 'utf8')).toBe('<p>mine</p>\n');
      expect(fs.readFileSync(path.join(t.dir, 'mockups', 'Task-1', '2', 'two.html'), 'utf8')).toBe('<p>two</p>\n');

      // the question has them in place of the agent's window: the first one large, a small picture of each, and no preview beside it
      let card = await t.card('b1');
      // in the question that is open, whichever that is: one shows at a time, and each has a card of its own
      const shows = page.locator('.tt-over .tt-ask');
      const small = shows.locator('.tt-pi'), large = shows.locator('.tt-big iframe'), use = shows.locator('.tt-use'), round = shows.getByRole('button', { name: 'Ask for another round' }), full = shows.getByRole('button', { name: 'Open full size' });
      const hold = async () => page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
      await expect(small.locator('b')).toHaveText(['one.html', 'two.html']);
      await expect(use).toHaveText('Use one.html');
      expect(await js(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).length')).toBe(0);
      expect(await js(page, 'svPreviews().length')).toBe(0);
      // the frames: from Nova's own preview address, scripts in the large one only, and none with an origin of its own
      await expect(large).toHaveAttribute('src', /novapreview.*\/one\.html$/);
      await expect(large).toHaveAttribute('sandbox', 'allow-scripts');
      await expect(small.locator('iframe')).toHaveCount(2);
      expect(await js(page, "[...document.querySelectorAll('.tt-over iframe')].map(f=>f.getAttribute('sandbox')).sort().join()")).toBe(',,allow-scripts');
      await expect.poll(pages).toBe(3);

      // a mockup of the user's own that is in the project already, one of the same name too: the preview is not kept from them
      expect(await js(page, "['mockups/Task-1/one.html','mockups/one.html','mockups/Task-1/2/one.html'].map(f=>ttPickHas([TT.cwd,...f.split('/')].join(FS.sep)))")).toEqual([false, false, true]);

      // a small one: it is the large one now, and what Use answers with once its page is there
      await small.nth(1).click();
      await expect(use).toHaveText('Use two.html');
      await expect(use).toHaveAttribute('aria-disabled', 'false');
      await expect(small.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(large).toHaveAttribute('src', /\/two\.html$/);
      await expect(page.frameLocator('.tt-big iframe').locator('p')).toHaveText('two');
      // only the user answers: not Nova AI, and not a script's click
      await hold();
      expect((await js<{ error?: string }>(page, "novaRunTool('use_app',{action:'press',ref:seeRef(document.querySelector('.tt-use'))})")).error).toContain('only you do');
      await js(page, "(document.querySelector('.tt-use').click(),1)");
      await t.at('b1', 'Waits for you');

      // back to the plan: every page is given back, and it is the same one the next time
      await page.locator('.tt-over [data-g=back]').click();
      await expect.poll(pages).toBe(0);
      card = await t.card('b1');
      await expect(use).toHaveText('Use two.html');

      // the preview, only when the user wants it. Its Send answers too: not by Nova AI, and not by a script's click
      await full.click();
      const mk = (name: string) => `[...svPreviews()[0]?.el.querySelectorAll('.sv-mk')??[]].find(b=>b.dataset.mk.endsWith('${name}'))`, two = mk('two.html'), three = mk('three.html'), send = "svPreviews()[0].el.querySelector('[data-wv=send]')";
      await expect.poll(() => js(page, `!!${two}&&${two}.classList.contains('cur')`)).toBe(true);
      expect(await js(page, `${send}.disabled`)).toBe(true);
      await js(page, `(${two}.click(),1)`);
      await expect.poll(() => js(page, `${send}.disabled`)).toBe(false);
      expect((await js<{ error?: string }>(page, `novaRunTool('use_app',{action:'press',ref:seeRef(${send})})`)).error).toContain('only you choose');
      await js(page, `(${send}.click(),1)`);
      await t.at('b1', 'Waits for you');
      // it opened over the whole board: the team's button in the bar brings the team back over it
      await page.locator('.tm-sb').click();
      await hold();
      // Enter in the wish answers nothing: it goes to Use, and the next press answers
      await card.getByRole('textbox').fill('but rounder');
      await card.getByRole('textbox').press('Enter');
      await expect(use).toBeFocused();
      await t.at('b1', 'Waits for you');
      await hold();
      await page.keyboard.press('Enter');
      expect(await t.reply(out)).toMatch(/mockups\/two\.html[^]*but rounder[^]*finish_work was not carried out/);
      await expect(page.locator('.tt-over')).toBeHidden();
      await js(page, '(svPreviews().forEach((t)=>closeTile(t)),1)');
      await expect.poll(pages).toBe(0);

      // it writes them again, with two new ones: only these are asked about. The user's own click on Send answers
      await t.write('b1', 'mockups/one.html', '<p>one, rounder</p>\n');
      await t.write('b1', 'mockups/two.html', '<p>two, rounder</p>\n');
      await t.write('b1', 'mockups/three.html', '<p>three</p>\n');
      await t.write('b1', 'mockups/four.html', '<p>four</p>\n');
      const again = await t.ask('b1', 'finish_work', { result: 'Done' });
      await t.at('b1', 'Waits for you');
      card = await t.card('b1');
      await expect(small.locator('b')).toHaveText(['four.html', 'three.html']);
      expect(await js(page, 'svPreviews().length')).toBe(0);
      expect(fs.readdirSync(path.join(t.dir, 'mockups', 'Task-1')).sort()).toEqual(['2', 'four.html', 'one.html', 'three.html']);
      await small.nth(1).click();
      await full.click();
      await expect.poll(() => js(page, `!!${three}&&${three}.classList.contains('cur')`)).toBe(true);
      await js(page, `(${three}.click(),1)`);
      await expect.poll(() => js(page, `${send}.disabled`)).toBe(false);
      await hold();
      await page.locator('.k-preview [data-wv=send]').click();
      expect(await t.reply(again)).toMatch(/mockups\/three\.html[^]*finish_work was not carried out/);
      expect(await js(page, `${send}.disabled`)).toBe(true);
      await js(page, '(svPreviews().forEach((t)=>closeTile(t)),1)');

      // another round needs words, and goes with them
      await t.write('b1', 'mockups/five.html', '<p>five</p>\n');
      const more = await t.ask('b1', 'finish_work', { result: 'Done' });
      card = await t.card('b1');
      await round.click();
      await expect(card.getByRole('textbox')).toBeFocused();
      await t.at('b1', 'Waits for you');
      await hold();
      await card.getByRole('textbox').fill('All of them darker');
      await card.getByRole('textbox').press('Shift+Enter');
      expect(await t.reply(more)).toMatch(/All of them darker[^]*finish_work was not carried out/);

      // one that it changed comes back when its own question names it, as it is now. The builder's own choices are the answers there
      const named = await t.ask('b1', 'ask_user', { question: 'Is two.html round enough?', choices: ['Yes', 'No'] });
      await t.at('b1', 'Waits for you');
      expect(await js(page, "TMR.asks(TT)[0].files")).toEqual([{ file: 'mockups/two.html', at: 'mockups/Task-1/two.html' }]);
      expect(fs.readFileSync(path.join(t.dir, 'mockups', 'Task-1', 'two.html'), 'utf8')).toBe('<p>two, rounder</p>\n');
      expect(fs.readFileSync(path.join(t.dir, 'mockups', 'Task-1', '2', 'two.html'), 'utf8')).toBe('<p>two</p>\n');
      card = await t.card('b1');
      await expect(small).toHaveCount(1);
      await expect(use).toHaveCount(0);
      await expect(card.locator('[data-g=tta] span')).toHaveText(['Yes', 'No']);
      await expect(card.getByRole('button', { name: 'Send' })).toBeVisible();
      await card.getByRole('button', { name: 'Yes' }).click();
      expect(await t.reply(named)).toMatch(/Is two\.html round enough[^]*Yes/);
      await expect.poll(pages).toBe(0);
      // chosen: now it can hand in
      expect(await t.call('b1', 'finish_work', { result: 'Done' })).not.toMatch(/^ERR/);
      await t.at('b1', 'In review');
      expect(await js(page, 'svPreviews().length')).toBe(0);
    });
    // the tests after this one share the app: a preview goes too (its Tablet button is what Nova AI finds for "A table")
    await js(page, '([desktop.nova.previewPut,desktop.nova.previewDrop]=__pv,svPreviews().forEach((t)=>closeTile(t)),1)');
    await expect.poll(() => js(page, "tiles.filter(t=>t.kind==='preview').length")).toBe(0);
  });

  test('the map on the board: its cards and lines, no window of an agent, and Stop for one of them', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-view', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['b.txt']), task('3', ['c.txt'], ['1', '2'])] });
      for (const id of ['b1', 'b2']) await t.call(id, 'get_work');
      await expect(onMap(page, 'Task 1')).toContainText(/Building[^]*Builder 1: Building/);
      await expect(onMap(page, 'Task 3')).toContainText('Waits for tasks 1 and 2');
      await expect(page.locator('.tt-col')).toHaveCount(2);
      await expect(page.locator('.tt-lines path.wait')).toHaveCount(2);
      await expect(page.locator('.tm-num')).toHaveText('0 of 3 tasks merged, 3 of 6 agents');
      const shown = () => js(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).map(a=>a.id).join()');
      await expect.poll(shown).toBe('');
      await page.locator('.tm-acts [data-g=orch]').click();
      await expect.poll(shown).toBe('o');
      await page.locator('.tm-acts [data-g=orch]').click();
      await expect.poll(shown).toBe('');
      // an agent stops only after a question (its Stop is in the bar of its window, which is out of sight here)
      const stop = () => js(page, "(ttStopOne(TT.agents.find(a=>a.id==='b2')),1)");
      await stop();
      await page.locator('.dlg.on').getByRole('button', { name: 'Keep it' }).click();
      await t.at('b2', 'Building');
      await stop();
      await page.locator('.dlg.on').getByRole('button', { name: 'Stop it' }).click();
      await t.at('b2', 'Stopped');
      expect(await t.step('b1')).toBe('Building');
    });
  });

  test('Pause holds the team, and Resume goes on from there', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-pause', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      const acts = page.locator('.tm-acts button'), hold = page.locator('.tm-acts [data-g=pause], .tm-acts [data-g=go]');
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['b.txt'])] });
      for (const id of ['b1', 'b2']) await t.call(id, 'get_work');
      await t.write('b1', 'a.txt', 'a two\n');
      await expect(acts).toHaveText(['Status', 'Orchestrator', 'Pause', 'Stop', 'Fold']);
      await hold.click();
      await expect(acts).toHaveText(['Status', 'Orchestrator', 'Resume', 'Stop', 'Fold']);
      await expect(page.locator('.tm-num')).toHaveText('Paused, 0 of 2 tasks merged');

      // what b1 hands in waits, with what it says
      const work = await t.ask('b1', 'finish_work', { result: 'Done' });
      await expect(onMap(page, 'Task 1')).toContainText('Paused');
      await expect(onMap(page, 'Task 2')).toContainText('Building');
      // a question to the user still shows, and its answer waits too
      const out = await t.ask('b2', 'ask_user', { question: 'Which color?', choices: ['Red', 'Blue'] });
      const card = await t.card('b2');
      await expect(card).toContainText('The team is paused. It gets your answer when you click Resume.');
      await card.getByRole('button', { name: 'Blue' }).click();
      await t.at('b2', 'Paused');
      await expect(page.locator('.tt-ask')).toHaveCount(0);
      // a click made by a script goes on with nothing
      await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
      await hold.evaluate((b) => (b as HTMLElement).click());
      expect(await js(page, 'TT.paused')).toBe(true);
      await expect(onMap(page, 'Task 1')).toContainText('Paused');
      expect([fs.existsSync(work), fs.existsSync(out)]).toEqual([false, false]);

      await hold.click();
      await expect(acts).toHaveText(['Status', 'Orchestrator', 'Pause', 'Stop', 'Fold']);
      expect(await t.reply(work)).toContain('Nova looks at it now');
      expect(await t.reply(out)).toMatch(/Which color\?[^]*Blue/);
      await t.at('b1', 'In review');
      await t.at('b2', 'Building');
    });
  });

  test('Nova AI: she reads the team and its question, and neither answers nor stops it by herself, and starts one only after the approval', { tag: '@nova' }, async ({ app, sandbox }) => {
    const { page } = app;
    type Said = { ok?: boolean; said?: string; error?: string; items?: string[]; plan?: string; needs_approval?: boolean; phrase?: string; read?: string };
    const nova = (tool: string, args: object) => js<Said>(page, `novaRunTool('${tool}',${JSON.stringify(args)})`);
    const say = (args: object) => nova('nova_tool', { tool: 'team', args: JSON.stringify(args) });
    let dir = '';
    await withTeam(page, sandbox, 'tree-nova', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      dir = t.dir;
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['b.txt'])] });
      for (const id of ['b1', 'b2']) await t.call(id, 'get_work');
      await t.ask('b1', 'ask_user', { question: 'A table or a list?', choices: ['A table', 'A list'] });
      await t.at('b1', 'Waits for you');
      const r = await say({});
      expect(r.said).toContain('Builder 1 waits for you.');
      // Nova's words in the list; what the agents wrote is marked as data
      expect(r.items).toContain('Builder 2: Building');
      expect(r.plan).toContain('Builder 2: Task 2');
      expect(r.plan).toContain('A table or a list?');
      expect(r.plan).toContain('1. A table; 2. A list');
      // her press is refused, and one that a script makes counts for nothing
      await t.card('b1');
      await expect(page.locator('.tt-ask [data-g=tta]')).toHaveCount(2);
      expect((await nova('use_app', { action: 'press', ref: await js(page, "seeRef(document.querySelector('.tt-ask [data-g=tta]'))") })).error).toContain('only you do');
      expect((await nova('use_app', { action: 'press', name: 'A table' })).ok).toBeFalsy();
      await js(page, "(document.querySelector('.tt-ask [data-g=tta]').click(),1)");
      await t.at('b1', 'Waits for you');
      // nor does she type into an agent at work, also while it rests. The orchestrator is a Claude window here: any other is refused as one
      expect((await nova('send_to_claude', { target: await js(page, 'ttLead().t.wid'), instructions: '/exit' })).error).toContain('is an agent at work in a team');
      const dlg = page.locator('.dlg.on');
      // the keys are in the opened question: she takes them from there neither with a press nor with her tool
      expect(await js(page, "document.querySelector('.tt-over').contains(document.activeElement)")).toBe(true);
      for (const g of ['stop', 'pause', 'close'])
        expect((await nova('use_app', { action: 'press', ref: await js(page, `seeRef(document.querySelector('.ttg [data-g=${g}]'))`) })).error, g).toContain('The user is typing in a window of the team');
      expect((await say({ action: 'stop' })).error).toContain('Nothing was stopped: the user is typing');
      expect((await say({ action: 'pause' })).error).toContain('Nothing was paused: the user is typing');
      await expect(page.locator('.dlg')).toHaveCount(0);
      expect(await js(page, "[TT.st,!!TT.paused,document.querySelector('.tt-over').contains(document.activeElement)]")).toEqual(['run', false, true]);
      // the user goes back to the plan. The Stop of the bar, by her and by her tool: the user is asked, and only their own click ends it
      await page.locator('.tt-over [data-g=back]').click();
      await expect(page.locator('.tt-over')).toBeHidden();
      expect((await nova('use_app', { action: 'press', ref: await js(page, "seeRef(document.querySelector('.tm-acts [data-g=stop]'))") })).said).toContain('Stop the team?');
      expect((await nova('use_app', { action: 'press', name: 'Stop the team' })).error).toContain('Only you');
      await dlg.getByRole('button', { name: 'Keep working' }).click();
      await expect(page.locator('.dlg')).toHaveCount(0);
      // the close light of a builder that only waits asks too
      await js(page, "(NOVA.pressing=1,requestClose(TT.agents.find(a=>a.id==='b1').t),NOVA.pressing=0,1)");
      await dlg.getByRole('button', { name: 'Keep it' }).click();
      await expect(page.locator('.dlg')).toHaveCount(0);
      await t.at('b1', 'Waits for you');
      // she may pause it, and only the user goes on
      expect((await say({ action: 'pause' })).said).toContain('Paused the team.');
      expect((await say({ action: 'continue' })).error).toContain('Only the user goes on');
      await expect(page.locator('.tm-acts [data-g=go]')).toHaveText('Resume');
      expect((await nova('use_app', { action: 'press', ref: await js(page, "seeRef(document.querySelector('.tm-acts [data-g=go]'))") })).error).toContain('Only you');
      expect(await js(page, 'TT.paused')).toBe(true);
      await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
      await page.locator('.tm-acts [data-g=go]').click();
      await expect.poll(() => js(page, 'TT.paused')).toBe(false);
      expect((await say({ action: 'stop' })).said).toContain('asks the user');
      expect(await js(page, 'TT.st')).toBe('run');
      await dlg.getByRole('button', { name: 'Stop the team' }).click();
      await expect.poll(() => js(page, 'TT.st')).toBe('stopped');
      // its close asks too when she presses it, and its answer is the user's
      expect((await nova('use_app', { action: 'press', ref: await js(page, "seeRef(document.querySelector('.ttg [data-g=close]'))") })).said).toContain('Close the team?');
      expect((await nova('use_app', { action: 'press', name: 'Close team' })).error).toContain('Only you');
      await dlg.getByRole('button', { name: 'Keep it' }).click();
      await expect(page.locator('.dlg')).toHaveCount(0);
      expect(await js(page, 'TT.st')).toBe('stopped');
    }, 'claude');
    // a new one that the user wants to see first: the start window, filled in, with the keys in the goal and not on Start
    const r = await say({ action: 'start', project: path.basename(dir), goal: 'All good', builders: 4, agents: 12, show_window: true });
    expect(r.said).toContain('Nothing has started');
    const s = page.locator('.tm-sheet');
    try {
      await expect(s.locator('[data-t=several]')).toHaveAttribute('aria-checked', 'true');
      // the user reads this and starts it, so "Work without asking me for permission" is as for every new team; a start by her alone has it off (below)
      await expect(s.locator('[data-t=free]')).toHaveAttribute('aria-checked', 'true');
      for (const [k, v] of [['builders', '4'], ['reviewers', '1'], ['all', '12']]) await expect(s.locator(`[data-k=${k}][data-v="${v}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect(s.locator('textarea')).toHaveValue('All good');
      await expect(s.locator('textarea')).toBeFocused();
      await expect(s.locator('[data-a=go]')).toBeEnabled();
      expect((await nova('use_app', { action: 'press', name: 'Start in ' + path.basename(dir) })).error).toContain('Only you');
      // nothing in it changes by her once the user reads it, and no other team starts behind it
      expect((await nova('use_app', { action: 'type', name: 'Goal', text: 'Something else' })).error).toContain('Only you');
      expect((await nova('use_app', { action: 'press', ref: await js(page, "seeRef(document.querySelector('.tm-sheet [data-k=builders][data-v=\"2\"]'))") })).error).toContain('Only you');
      await expect(s.locator('textarea')).toHaveValue('All good');
      await expect(s.locator('[data-k=builders][data-v="4"]')).toHaveAttribute('aria-pressed', 'true');
      expect((await say({ action: 'start', project: path.basename(dir), goal: 'x' })).ok).toBeFalsy();
      expect(await js(page, 'TT||TEAM')).toBeNull();
    } finally {
      await s.locator('[data-a=no]').click();
      await expect(s).toHaveCount(0);
    }
    // without the window: she gets what to read out, and only the user's approval of that starts it. No real program starts
    const kept = await js(page, "localStorage.getItem('canvas-terminal-team')");
    await js(page, "(globalThis.__k=[aiLook,AIC.info,aiCmd],aiLook=async()=>{},AIC.info={claude:{path:'claude',onPath:true},codex:{path:'codex',onPath:true},open:{path:''}},aiCmd=()=>'echo x',1)");
    try {
      const ask = { action: 'start', project: path.basename(dir), goal: 'All good', multiple_builders: true, builders: 2 };
      const first = await say(ask);
      expect(first).toMatchObject({ needs_approval: true, phrase: 'I approve starting a team in ' + path.basename(dir) });
      for (const x of ['The goal: All good', `The project: "${path.basename(dir)}"`, 'Up to 2 builders', "Nova does not turn off the builders' questions for permission. Whether they ask is up to their own settings."]) expect(first.read).toContain(x);
      expect(first.said).toContain('First read out every line of read');
      // her own second call is no approval
      expect((await say(ask)).error).toContain('did not hear the approval');
      expect(await js(page, '!TT&&!TEAM')).toBe(true);
      await expect(s).toHaveCount(0);
      // the user's yes, which the test stands in for, holds for this goal only
      await js(page, '(NAP.apr.ok=true,1)');
      const other = await say({ ...ask, goal: 'All very good' });
      expect(other.read).toContain('The goal: All very good');
      expect(other.said).toContain('Something changed');
      expect(await js(page, '!TT&&!NAP.apr.ok')).toBe(true);
      await say(ask);
      await js(page, '(NAP.apr.ok=true,1)');
      const r2 = await say(ask);
      expect(r2.ok, JSON.stringify(r2)).toBe(true);
      expect(await js(page, '[TT.free,TT.goal,TT.lim.builders]')).toEqual([false, 'All good', 2]);
      await expect(s).toHaveCount(0);
      await expect.poll(() => js(page, '!!TT.agents[0]?.t&&!TT.starting'), { timeout: 60_000 }).toBe(true);
      expect(await js(page, "localStorage.getItem('canvas-terminal-team')")).toBe(kept);
    } finally {
      await js(page, 'Promise.resolve(TT&&ttClose()).then(()=>1)');
      await js(page, '([aiLook,AIC.info,aiCmd]=__k,NAP.apr=null,1)');
    }
  });

  test('a restart in the middle of a merge and with an open question: both go on', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-again', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['b.txt'])] });
      for (const id of ['b1', 'b2']) await t.call(id, 'get_work');
      await t.ask('b2', 'ask_user', { question: 'Which color?', choices: ['Red', 'Blue'] });
      await t.at('b2', 'Waits for you');
      // git merges, and Nova never hears of it
      await js(page, '(__m=desktop.nova.teamMerge,__cut=0,desktop.nova.teamMerge=async(...a)=>{await __m(...a);__cut=1;return new Promise(()=>{});},1)');
      try {
        await t.write('b1', 'a.txt', 'a two\n');
        await t.call('b1', 'finish_work', { result: 'Done' });
        await t.at('b1', 'In review');
        await t.approve('b1');
        await expect.poll(() => js(page, '__cut'), { timeout: 60_000 }).toBe(1);
      } finally {
        await js(page, '(desktop.nova.teamMerge=__m,1)');
      }
      const dlg = await t.restart();
      await expect(dlg).toContainText('Some of its work is merged');
      await expect(dlg).toContainText('1 question waits for you');
      expect(await js(page, '!TT')).toBe(true);
      await dlg.getByRole('button', { name: 'Go on' }).click();
      await expect.poll(() => js(page, 'TT?.st'), { timeout: 60_000 }).toBe('run');
      await t.merged('1');
      expect(await t.call('o', 'get_work')).toMatch(/All parts are done[^]*task 1/);
      // the question is back, also while its agent has no window
      const card = await t.card('b2');
      await card.getByRole('button', { name: 'Blue' }).click();
      expect(await t.call('b2', 'get_work')).toMatch(/Do part 2[^]*Which color\?[^]*Blue/);
      await t.write('b2', 'b.txt', 'b two\n');
      await t.call('b2', 'finish_work', { result: 'Done' });
      await t.at('b2', 'In review');
      await t.approve('b2');
      await t.merged('2');
      // and once more, now that both merges are over: the orchestrator comes back, and it goes on to the goal
      const dlg2 = await t.restart();
      await expect(dlg2).toContainText(/Some of its work is merged|2 of 2 tasks merged/);
      await dlg2.getByRole('button', { name: 'Go on' }).click();
      await expect.poll(() => js(page, 'TT?.st'), { timeout: 60_000 }).toBe('run');
      await expect(onMap(page, 'Task 1')).toContainText('Merged');
      await t.told('o', 'Every task is merged');
      await t.call('o', 'get_work');
      expect(await t.call('o', 'goal_met', { summary: 'Done' })).toContain("in the user's project");
      expect(['a.txt', 'b.txt'].map((f) => fs.readFileSync(path.join(t.dir, f), 'utf8'))).toEqual(['a two\n', 'b two\n']);
      expect(await js(page, 'store.get(TM_KEPT)')).toBeNull();
    });
  });

  test("a program's own first prompt: Nova says who asks what, and never answers it", async ({ app, sandbox }) => {
    const { page } = app;
    // the program shows the real screen, writes down every key it gets, and goes on after Enter
    const fake = path.join(sandbox, 'first-prompt.mjs'), keys = path.join(sandbox, 'first-prompt-keys');
    fs.mkdirSync(keys, { recursive: true });
    fs.writeFileSync(fake, `import fs from 'node:fs';import path from 'node:path';
const log=path.join(${JSON.stringify(keys)},path.basename(process.cwd())+'.txt');fs.writeFileSync(log,'');
process.stdout.write('\\x1b[2J\\x1b[H'+${JSON.stringify(lines(codexTrust).join('\r\n'))});
process.stdin.setRawMode(true);process.stdin.on('data',d=>{fs.appendFileSync(log,d);if(String(d).includes('\\r'))process.stdout.write('\\x1b[2J\\x1b[HWorking\\r\\n');});`);
    const got = (id: string) => fs.readFileSync(path.join(keys, id + '.txt'), 'utf8');
    await withTeam(page, sandbox, 'tree-first', { builders: 2, reviewers: 1, all: 6 }, async (t) => {
      await t.call('o', 'get_work');
      await js(page, `(aiCmd=()=>${JSON.stringify(`node '${fake}'`)},1)`);
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['b.txt'])] });
      for (const id of ['b1', 'b2']) await t.at(id, 'Waits for you');
      const card = await t.card('b1');
      // its window, with what Nova knows under it and nothing to answer here. It stays, and on a reminder or a Stop nothing goes there
      await expect(card).toContainText('Codex asks whether to trust this folder. Answer in its window.');
      await expect(card.getByRole('button')).toHaveCount(0);
      expect(await js(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).map(a=>a.id).join()')).toBe('b1');
      await js(page, "(tmType(TT.agents.find(a=>a.id==='b1').t,'Go on.'),1)");
      await page.waitForTimeout(5000);
      await expect(card).toBeVisible();
      expect([got('b1'), got('b2')]).toEqual(['', '']);
      // the user's own Enter: the question goes, the other one stays, and what waited is typed now
      await js(page, "(TT.agents.find(a=>a.id==='b1').t.term.input('\\r'),1)");
      await t.at('b1', 'Building');
      await expect(card).toHaveCount(0);
      expect(await js(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).length')).toBe(0);
      await expect.poll(() => got('b1'), { timeout: 20_000 }).toBe('\rGo on.\r');
      await t.at('b2', 'Waits for you');
      await js(page, '(ttStop(),1)');
      await page.waitForTimeout(500);
      expect(got('b2')).toBe('');
    });
  });

  test("a push is asked in the card beside the summary, and the orchestrator's window has the word of its step", async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-push', { builders: 1, reviewers: 1, all: 6 }, async (t) => {
      const word = page.locator('.tile.ttw .ck-lb').first(), row = () => js<string>(page, "TMR.flat(TMR.tree(TT,true)).find(r=>r.id==='o').step.toUpperCase()");
      await t.call('o', 'get_work');
      await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt'])] });
      await t.ask('o', 'get_work');
      await t.at('o', 'Watching');
      // Claude Code shows its turn as done while that call waits
      await js(page, "(a=>{Object.assign(ckOf(a.t),{seen:true,scr:'done',st:'done'});ckPaint();return 1;})(TT.agents[0])");
      await expect(word).toHaveText('WATCHING');
      expect(await row()).toBe('WATCHING');
      await t.call('b1', 'get_work');
      await t.write('b1', 'a.txt', 'a two\n');
      await t.call('b1', 'finish_work', { result: 'Done' });
      await t.at('b1', 'In review');
      await t.approve('b1');
      await t.merged('1');
      await t.told('o', 'Every task is merged');
      await t.call('o', 'get_work');
      expect(await t.call('o', 'goal_met', { summary: 'Part 1 is written.\n\n' + 'A line of the summary.\n'.repeat(40) + 'All 12 tests pass.' })).toContain("in the user's project");
      await expect(word).toHaveText('WAITING FOR YOUR NEXT GOAL');
      // the card at the end has the summary too, and the question comes into it: in view, and what is typed stays
      const pop = page.getByRole('region', { name: 'The goal is met' }), field = pop.getByRole('textbox', { name: 'What is next?' }), wait = async () => page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
      await expect(pop).toContainText('All 12 tests pass.');
      await field.click();
      await page.keyboard.type('Add part 2');
      const out = await t.ask('o', 'ship', { message: 'Add part 1' });
      await expect(pop.getByRole('heading', { name: 'Commit and push?' })).toBeInViewport();
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('Add part 2');
      await wait();
      await pop.getByRole('button', { name: 'Back to the orchestrator' }).click();
      await expect(pop).toBeHidden();
      // "Look at it" brings the card back, with the question in view and what was typed
      await wait();
      await page.getByRole('button', { name: 'The orchestrator asks to push the work. Look at it' }).click();
      await expect(pop).toContainText(/Part 1 is written\.[^]*All 12 tests pass\.[^]*Commit and push\?[^]*Add part 1/);
      await expect(pop.getByRole('heading', { name: 'Commit and push?' })).toBeInViewport();
      await expect(field).toHaveValue('Add part 2');
      await wait();
      await pop.getByRole('button', { name: 'Not now' }).click();
      expect(await t.reply(out)).toContain('not now');
      await expect(pop).not.toContainText('Commit and push?');
      await expect(pop).toContainText('All 12 tests pass.');
      expect(await js(page, 'TT.st')).toBe('met');
    }, 'claude');
  });

  test('after the goal: Back to the orchestrator, then a next goal with the same orchestrator', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-next', { builders: 1, reviewers: 1, all: 6 }, async (t) => {
      const pop = page.getByRole('region', { name: 'The goal is met' }), wait = async () => page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
      const round = async (file: string, text: string) => {
        expect(await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', [file])] })).not.toMatch(/^ERR/);
        await t.call('b1', 'get_work');
        const had = fs.readFileSync(path.join(await t.agent<string>('b1', 'a.dir'), 'a.txt'), 'utf8');
        await t.write('b1', file, text);
        await t.call('b1', 'finish_work', { result: 'Done' });
        await t.at('b1', 'In review');
        await t.approve('b1');
        await t.merged('1');
        await t.told('o', 'Every task is merged');
        await t.call('o', 'get_work');
        expect(await t.call('o', 'goal_met', { summary: 'Part ' + file + ' is written.' })).toContain('If the user writes you more work here, call next_goal with it');
        await expect(pop).toContainText('Part ' + file + ' is written.');
        return had;
      };
      await t.call('o', 'get_work');
      expect(await round('a.txt', 'a two\n')).toBe('a one\n');
      const orchestrator = await js<string>(page, '(globalThis.__o=TT.agents[0].t,TT.id)');
      await wait();
      await pop.getByRole('button', { name: 'Back to the orchestrator' }).click();
      await expect(pop).toBeHidden();
      expect(await js(page, 'TT.agents.filter(a=>a.t).map(a=>a.id).join()+tiles.includes(__o)')).toBe('otrue');
      // nobody but the user gives it more work
      expect(await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['b.txt'])] })).toMatch(/^ERR .*What is next\?/);
      await page.locator('.tt-off').getByRole('button', { name: 'What is next?' }).click();
      await page.keyboard.type('Part b too');
      await wait();
      await pop.getByRole('button', { name: 'Send to the team' }).click();
      await expect(page.locator('.tt-pop')).toHaveCount(0);
      await expect(page.locator('.tt-goal')).toHaveText('Part b too');
      expect(await js(page, `TT.agents[0].t===__o&&TT.id!=='${orchestrator}'`)).toBe(true);
      expect(await t.call('o', 'get_work')).toContain('Part b too');
      // the first goal's work is in the new copy, though nobody committed it
      expect(await round('b.txt', 'b two\n')).toBe('a two\n');
      expect(['a.txt', 'b.txt'].map((f) => fs.readFileSync(path.join(t.dir, f), 'utf8'))).toEqual(['a two\n', 'b two\n']);
      expect(t.git('status', '--porcelain').trim().split(/\r?\n/).map((l) => l.trim())).toEqual(['M a.txt', 'M b.txt']);
      expect(t.git('rev-list', '--count', 'HEAD').trim()).toBe('1');
    });
  });

  test('after the goal: what the user writes to the orchestrator and sends is the next goal, and nothing else is', async ({ app, sandbox }) => {
    const { page } = app;
    await withTeam(page, sandbox, 'tree-chat', { builders: 1, reviewers: 1, all: 6 }, async (t) => {
      const pop = page.getByRole('region', { name: 'The goal is met' });
      await t.call('o', 'get_work');
      // while the team works there is no next goal
      expect(await t.call('o', 'next_goal', { goal: 'Part b too' })).toMatch(/^ERR That cannot be done now/);
      expect(await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt'])] })).not.toMatch(/^ERR/);
      await t.call('b1', 'get_work');
      await t.write('b1', 'a.txt', 'a two\n');
      await t.call('b1', 'finish_work', { result: 'Done' });
      await t.at('b1', 'In review');
      await t.approve('b1');
      await t.merged('1');
      await t.told('o', 'Every task is merged');
      await t.call('o', 'get_work');
      await t.call('o', 'goal_met', { summary: 'Part a is written.' });
      await expect(pop).toContainText('Part a is written.');
      const first = await js<string>(page, '(globalThis.__o=TT.agents[0].t,TT.id)');
      await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
      await pop.getByRole('button', { name: 'Back to the orchestrator' }).click();
      await expect(pop).toBeHidden();
      await expect.poll(() => js(page, '__o.el.contains(document.activeElement)')).toBe(true);
      // the orchestrator on its own, and after keys that send nothing
      const no = async () => {
        expect(await t.call('o', 'next_goal', { goal: 'Part b too' })).toMatch(/^ERR Only the user gives this team a next goal\..*What is next\?/);
        expect(await js(page, "TT.st+(TT.id==='" + first + "')")).toBe('mettrue');
      };
      await no();
      for (const k of ['ArrowUp', 'Escape', 'Control+c', 'Enter']) await page.keyboard.press(k);
      await no();
      // the user writes it there and sends it
      await page.keyboard.type('part b too');
      await no();
      await page.keyboard.press('Enter');
      expect(await t.call('o', 'next_goal', { goal: 'Part b too' })).toMatch(/^The user has a next goal for this team:\s+Part b too/);
      await expect(page.locator('.tt-goal')).toHaveText('Part b too');
      expect(await js(page, "TT.st+(TT.agents[0].t===__o&&TT.id!=='" + first + "')")).toBe('runtrue');
      expect(await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['b.txt'])] })).not.toMatch(/^ERR/);
      await t.call('b1', 'get_work');
      expect(fs.readFileSync(path.join(await t.agent<string>('b1', 'a.dir'), 'a.txt'), 'utf8')).toBe('a two\n');
    });
  });

  const ways = { put: 'puts it in', keep: 'keeps it', drop: 'throws it away', later: 'keeps it, and then puts it in' };
  for (const [how, what] of Object.entries(ways))
    test(`stop with merged work: one question, and only a real click ${what}`, async ({ app, sandbox }) => {
      const { page } = app;
      await withTeam(page, sandbox, 'tree-stop-' + how, { builders: 2, reviewers: 1, all: 6 }, async (t) => {
        await t.call('o', 'get_work');
        await t.call('o', 'set_plan', { goal_facts: '', tasks: [task('1', ['a.txt']), task('2', ['b.txt'])] });
        for (const id of ['b1', 'b2']) await t.call(id, 'get_work');
        await t.write('b2', 'b.txt', 'not merged\n');
        await t.write('b1', 'a.txt', 'a two\n');
        await t.call('b1', 'finish_work', { result: 'Done' });
        await t.at('b1', 'In review');
        await t.approve('b1');
        await t.merged('1');
        const m = await js<string>(page, 'TT.m'), b2 = await t.agent<string>('b2', 'a.dir');

        await js(page, '(ttAskStop(),1)');
        const dlg = page.locator('.dlg.on'), pick = dlg.locator(`[data-ans=${how === 'later' ? 'keep' : how}]`);
        await expect(dlg).toContainText('1 task is merged, but not in your project yet: 1 changed file');
        await pick.evaluate((b) => (b as HTMLElement).click());
        await expect(dlg).toHaveCount(1);
        expect(await js(page, 'TT.st')).toBe('run');
        await pick.click();
        await expect.poll(() => js(page, "TT.st!=='run'")).toBe(true);
        await js(page, 'Promise.resolve(TT.ending).then(()=>1)');
        // kept: the card of the stopped team puts it in after all as long as the team is open
        await expect(page.locator('.tt-halt')).toContainText('Stopped');
        const put = page.locator('.tt-halt').getByRole('button', { name: 'Put it in the project' });
        await expect(put).toHaveCount(how === 'keep' || how === 'later' ? 1 : 0);
        if (how === 'later') {
          await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
          await put.click();
          await expect.poll(() => js(page, 'TT.st'), { timeout: 60_000 }).toBe('met');
        }
        // asked once: the close says nothing more
        await js(page, 'ttAskClose().then(r=>r.end).then(()=>1)');
        await expect(page.locator('.dlg')).toHaveCount(0);
        expect(fs.readFileSync(path.join(t.dir, 'a.txt'), 'utf8')).toBe(how === 'put' || how === 'later' ? 'a two\n' : 'a one\n');
        expect(fs.existsSync(m)).toBe(how === 'keep');
        expect(fs.readFileSync(path.join(b2, 'b.txt'), 'utf8')).toBe('not merged\n');
        // the next start of Nova takes nothing of that away
        await js(page, 'ttSweep().then(()=>1)');
        expect([fs.existsSync(m), fs.existsSync(b2)]).toEqual([how === 'keep', true]);
      });
    });
});
