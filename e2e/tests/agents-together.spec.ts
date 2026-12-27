import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Agents together (round 89, parts 136 and 324): one agent asks another for help, and a team of an orchestrator, a builder
 * and a reviewer. The app's tests write the request files nova.exe --team-tool writes and read its replies.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const ready = (page: Page) => expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);

test.describe('Agents ask each other (app)', { tag: ['@app', '@agents'] }, () => {
  test('a request shows the card, the click starts the helper, and its answer goes back', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const ai = path.join(sandbox, 'ai');
    fs.mkdirSync(ai, { recursive: true });
    for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(ai, n + '.cmd'), `@echo fake-${n} %*\r\n`);
    await js(page, "aiLook().then(()=>{aiSet('codex',true);return 1})");
    expect(await js(page, '!!TM.cfg')).toBe(true);
    const dir = await js<string>(page, 'CK.dir');
    await js(page, "aiOpen('claude',rootPath).then(t=>{window.__a=t;return 1})");
    const ask = (id: string, key: string, n: number, tool: string, args: object) => {
      const f = path.join(dir, `${id}.${n}.ask`);
      fs.writeFileSync(f + '.tmp', JSON.stringify({ id, key, n, tool, args }));
      fs.renameSync(f + '.tmp', f);
    };
    const answer = (id: string, n: number) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.${n}.ans`), 'utf8')) as { text: string };
    const id = await js<string>(page, '__a.aid'), key = await js<string>(page, '__a.tmKey');

    // a call without the window's own word is dropped
    ask(id, 'wrong', 1, 'ask_agent', { agent: 'codex', task: 'no' });
    await expect.poll(() => fs.existsSync(path.join(dir, `${id}.1.ask`))).toBe(false);
    await expect(page.locator('.tm-ask')).toHaveCount(0);

    ask(id, key, 2, 'ask_agent', { agent: 'codex', task: 'Check the login' });
    const card = page.locator('.tm-ask');
    await expect(card).toContainText('Claude wants help from Codex');
    await expect(card.locator('button')).toHaveText(['Start Codex', 'Start a team...', 'Not now']);
    // a script's click starts nothing
    await js(page, "document.querySelector('.tm-ask button').click()");
    expect(await js(page, 'TM.pairs[0].st')).toBe('ask');
    await card.getByText('Start Codex').click();
    await expect.poll(() => js(page, '!!TM.pairs[0]?.helper')).toBe(true);
    const h = await js<string>(page, 'TM.pairs[0].helper.aid'), hk = await js<string>(page, 'TM.pairs[0].helper.tmKey');
    ask(h, hk, 1, 'get_work', {});
    await expect.poll(() => fs.existsSync(path.join(dir, `${h}.1.ans`))).toBe(true);
    expect(answer(h, 1).text).toContain('Check the login');
    ask(h, hk, 2, 'finish_work', { result: 'It resets on a restart', problems: 1 });
    await expect.poll(() => fs.existsSync(path.join(dir, `${id}.2.ans`))).toBe(true);
    expect(answer(id, 2).text).toContain('It resets on a restart');
    await expect(page.locator('.tm-msg')).toContainText('1 problem');
  });

  test("the team's push: Nova commits and pushes for real after the click, and a failed push goes back to the orchestrator", async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' });
    const dir = path.join(sandbox, 'teampush'), bare = path.join(sandbox, '.remotes', 'teampush.git');
    for (const d of [dir, bare]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
    git(bare, 'init', '--quiet', '--bare', '--initial-branch=main');
    git(dir, 'init', '--quiet', '--initial-branch=main');
    for (const [k, v] of [['user.name', 'Nova E2E'], ['user.email', 'e2e@nova.invalid'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v);
    git(dir, 'add', '-A');
    git(dir, 'commit', '--quiet', '--no-verify', '-m', 'first');
    git(dir, 'remote', 'add', 'origin', bare);
    git(dir, 'push', '--quiet', '-u', 'origin', 'main');
    await js(page, "(globalThis.__k=[aiLook,AIC.info,aiCmd,tmSay],aiLook=async()=>{},AIC.info={claude:{path:'claude',onPath:true},codex:{path:'codex',onPath:true},open:{path:''}},aiCmd=()=>'echo x',globalThis.__said=[],tmSay=(t,x)=>{t.tmHold=null;__said.push(x);},1)");
    await js(page, `(addRepo(${JSON.stringify(dir)}),teamStart(${JSON.stringify(dir)},'Push it',{manager:'codex',builder:'codex',reviewer:'codex'},0).then(()=>1))`);
    const call = (k: string, tool: string, x: object = {}) => js(page, `(t=>{t.tmHold={n:1,tool:'${tool}'};tmMember(t,'${tool}',${JSON.stringify(x)})})(TEAM.t.${k})`);
    const said = () => js<string>(page, '__said.at(-1)||""');
    await call('manager', 'ship', { message: 'nothing yet' });
    expect(await said()).toContain('Nothing was built');
    await call('manager', 'give_task', { title: 'B', task: 'Add b', number: 1, same_problem: 0 });
    await expect.poll(() => js(page, '!!TEAM.t.builder')).toBe(true);
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
    await call('builder', 'finish_work', { result: 'Done' });
    await expect.poll(() => js(page, '!!TEAM.t.reviewer')).toBe(true);
    await call('reviewer', 'finish_work', { result: 'Good', problems: 0 });
    // the remote is gone: the step that failed goes back to the orchestrator
    git(dir, 'remote', 'set-url', 'origin', path.join(sandbox, '.remotes', 'gone.git'));
    await call('manager', 'ship', { message: 'Add b' });
    const pane = page.locator('.tm-read');
    await expect(pane).toContainText('b.txt');
    expect(git(dir, 'log', '--format=%s').trim()).toBe('first');
    await pane.locator('[data-g=push]').click();
    await expect.poll(said, { timeout: 30_000 }).toContain('It was not pushed. This step failed');
    git(dir, 'remote', 'set-url', 'origin', bare);
    await call('manager', 'ship', { message: 'Add b' });
    await pane.locator('[data-g=push]').click();
    await expect.poll(said, { timeout: 30_000 }).toContain('Committed and pushed');
    expect(git(bare, 'log', '--format=%s', 'main').trim().split('\n')).toEqual(['Add b', 'first']);
    await js(page, '(teamClose(),[aiLook,AIC.info,aiCmd,tmSay]=__k,1)');
  });
});

test.describe('A team that holds up on its own (app)', { tag: ['@app', '@agents'] }, () => {
  test('the builder asks the orchestrator about its task, and goes on with the answer', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const dir = path.join(sandbox, 'teamask');
    fs.mkdirSync(dir, { recursive: true });
    await js(page, "(globalThis.__k=[aiLook,AIC.info,aiCmd,tmSay,tmType],aiLook=async()=>{},AIC.info={claude:{path:'claude',onPath:true},codex:{path:'codex',onPath:true},open:{path:''}},aiCmd=()=>'echo x',aiSet('codex',true),globalThis.__said=[],globalThis.__typed=[],tmSay=(t,x,e)=>{if(!t.tmHold)return;t.tmHold=null;__said.push(t.tm+(e?' ERR: ':': ')+x);},tmType=(t,x)=>__typed.push(t.tm+': '+x),1)");
    const call = (k: string, tool: string, x: object = {}) => js(page, `(t=>{t.tmMet=true;t.tmHold={n:1,tool:'${tool}'};tmMember(t,'${tool}',${JSON.stringify(x)})})(TEAM.t.${k})`);
    const turn = () => js<string>(page, 'TEAM.st+" "+TEAM.turn');
    const said = () => js<string>(page, '__said.at(-1)||""');
    const start = (kept = 'null') => js(page, `teamStart(${JSON.stringify(dir)},'Ask first',{manager:'codex',builder:'codex',reviewer:'codex'},0,'',${kept}).then(()=>1)`);
    const read = page.locator('.tm-read');
    await start();
    await call('manager', 'set_plan', { tasks: ['A'] });
    await call('manager', 'answer_builder', { answer: 'early' });
    expect(await said()).toContain('manager ERR: The builder asked nothing');
    await call('manager', 'give_task', { title: 'A', task: 'Do A', number: 1, same_problem: 0 });
    await expect.poll(() => js(page, '!!TEAM.t.builder'), { timeout: 20_000 }).toBe(true);
    await call('builder', 'get_work');

    // the question comes back from the orchestrator's waiting call, and the user can read it
    await call('builder', 'ask_orchestrator', { question: 'Red or blue?' });
    expect(await turn()).toBe('run manager');
    expect(await said()).toMatch(/^manager: [^]*Red or blue\?[^]*answer_builder/);
    expect(await js(page, 'TEAM.t.builder.tmHold.tool')).toBe('ask_orchestrator');
    await expect(read).toContainText('The builder asks');
    await expect(read).toContainText('Red or blue?');
    await expect(page.locator('.tm-now')).toHaveText('Builder to orchestrator: a question about A');
    expect(((await js(page, "novaRunTool('nova_tool',{tool:'team',args:'{}'})")) as { said: string }).said).toContain('asked the orchestrator a question');
    // nothing is pushed or ended over it, and asking for work gives it again
    for (const [tool, x] of [['ship', { message: 'x' }], ['goal_met', { summary: 'x' }]] as const) {
      await call('manager', tool, x);
      expect(await said()).toContain('manager ERR: The builder waits');
    }
    await call('manager', 'get_work');
    expect(await said()).toContain('Red or blue?');
    const kept = await (async () => {
      await expect.poll(() => js(page, '!!teamKept()?.q')).toBe(true);
      return js<string>(page, 'JSON.stringify(teamKept())');
    })();
    await call('manager', 'answer_builder', { answer: 'Blue' });
    expect(await turn()).toBe('run builder');
    expect(await said()).toMatch(/^builder: The orchestrator answers:\n\nBlue/);
    expect(await js(page, 'TEAM.rd+","+!!TEAM.q+","+TEAM.t.manager.tmHold.tool')).toBe('1,false,answer_builder');

    // three for one task; a new task in place of an answer reaches the builder too, and starts the count again
    for (const a of ['b', 'c']) {
      await call('builder', 'ask_orchestrator', { question: a + '?' });
      await call('manager', 'answer_builder', { answer: a });
    }
    await call('builder', 'ask_orchestrator', { question: 'd?' });
    expect(await said()).toContain('builder ERR: You asked 3 times');
    expect(await turn()).toBe('run builder');
    await js(page, 'TEAM.asks=2;1');
    await call('builder', 'ask_orchestrator', { question: 'e?' });
    await call('manager', 'give_task', { title: 'A', task: 'Do A in green', number: 1, same_problem: 0 });
    expect(await said()).toContain('builder: A\n\nDo A in green');
    expect(await js(page, '!TEAM.q&&TEAM.asks===0')).toBe(true);
    // the work goes on as always: the review ends the orchestrator's wait
    await call('builder', 'finish_work', { result: 'Done' });
    await expect.poll(() => js(page, '!!TEAM.t.reviewer'), { timeout: 20_000 }).toBe(true);

    // Nova closed with the question open: the orchestrator answers after the restart, and a new builder gets the whole task
    await js(page, '(teamStop(),teamClose(),1)');
    await start(kept.replace(/"sids":\{[^}]*\}/, '"sids":{}'));
    await call('manager', 'get_work');
    expect(await said()).toContain('Red or blue?');
    await call('manager', 'answer_builder', { answer: 'Blue' });
    await expect.poll(() => js(page, '!!TEAM.t.builder'), { timeout: 20_000 }).toBe(true);
    await call('builder', 'get_work');
    expect(await said()).toMatch(/Do A[^]*Red or blue\?[^]*Blue/);
    await js(page, '(teamStop(),teamClose(),[aiLook,AIC.info,aiCmd,tmSay,tmType]=__k,1)');
  });

  test('the check before a review, a loop Nova sees itself, the reminder, and a team that goes on after a restart', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const dir = path.join(sandbox, 'teamhold');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), '{"scripts":{"test":"vitest"}}');
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
    await js(page, "(globalThis.__k=[aiLook,AIC.info,aiCmd,tmSay,tmType],aiLook=async()=>{},AIC.info={claude:{path:'claude',onPath:true},codex:{path:'codex',onPath:true},open:{path:''}},aiCmd=(id,sh,sid)=>'echo x'+(sid||''),aiSet('codex',true),globalThis.__said=[],globalThis.__typed=[],tmSay=(t,x)=>{t.tmHold=null;__said.push(t.tm+': '+x);},tmType=(t,x)=>__typed.push(t.tm+': '+x),1)");
    const d = JSON.stringify(dir);
    const call = (k: string, tool: string, x: object = {}) => js(page, `(t=>{t.tmMet=true;t.tmHold={n:1,tool:'${tool}'};tmMember(t,'${tool}',${JSON.stringify(x)})})(TEAM.t.${k})`);
    const has = (k: string) => expect.poll(() => js(page, `!!TEAM.t.${k}`), { timeout: 20_000 }).toBe(true);
    const turn = () => js<string>(page, 'TEAM.st+" "+TEAM.turn');
    const said = () => js<string>(page, '__said.at(-1)||""');
    const task = (title: string, number: number) => call('manager', 'give_task', { title, task: 'Do ' + title, number, same_problem: 0 });

    // the setup suggests the project's own check; what the user writes is kept for the project
    await js(page, `(addRepo(${d}),teamSheet(${d},'Hold up'),1)`);
    const chk = page.locator('.tm-chk');
    await expect(chk).toHaveValue('npm test');
    await chk.fill('type ok.txt');
    for (const k of ['manager', 'builder', 'reviewer']) await page.locator(`.tm-sheet [data-k=${k}][data-v=codex]`).click();
    await page.locator('.tm-sheet [data-a=go]').click();
    await expect.poll(() => js(page, '!!TEAM?.t.manager'), { timeout: 20_000 }).toBe(true);
    expect(await js(page, `teamCheckOf(${d})`)).toBe('type ok.txt');

    // it fails: back to the builder, no reviewer; the third time the user is asked
    await call('manager', 'set_plan', { tasks: ['A', 'B'] });
    await task('A', 1);
    await has('builder');
    await call('builder', 'get_work');
    for (const n of [1, 2]) {
      await call('builder', 'finish_work', { result: 'Done' });
      await expect.poll(() => js(page, 'TEAM.fails+","+TEAM.handing')).toBe(n + ',false');
      expect(await said()).toContain('it failed');
      expect(await turn()).toBe('run builder');
    }
    await call('builder', 'finish_work', { result: 'Done' });
    await expect.poll(turn).toBe('check builder');
    expect(await js(page, '!TEAM.t.reviewer')).toBe(true);
    await expect(page.locator('.tm-now')).toContainText('The check failed 3 times');
    await page.locator('.tmg [data-g=go]').click();
    expect(await turn()).toBe('run builder');
    // it passes: the reviewer is told
    fs.writeFileSync(path.join(dir, 'ok.txt'), 'fine');
    await call('builder', 'finish_work', { result: 'Done' });
    await has('reviewer');
    expect(await js(page, 'TEAM.next.reviewer')).toContain('it passed');

    // the problem is still there twice, and once the fix changed nothing: the user is asked, whatever the orchestrator counts
    await js(page, '(globalThis.__r=TEAM.t.reviewer,1)');
    await call('reviewer', 'finish_work', { result: 'Bad', problems: 1, still: 0 });
    expect(await js(page, 'TEAM.again')).toBe(0);
    for (const [n, still] of [[1, 1], [2, 1], [3, 0]] as const) {
      await task('A', 1);
      if (still) fs.writeFileSync(path.join(dir, 'fix.txt'), 'x'.repeat(n));
      await call('builder', 'finish_work', { result: 'Fixed' });
      await expect.poll(turn).toBe('run reviewer');
      await call('reviewer', 'finish_work', { result: 'Bad', problems: 1, still });
      expect(await js(page, 'TEAM.again'), 'round ' + n).toBe(n);
    }
    expect(await js(page, 'TEAM.t.reviewer===__r')).toBe(true);
    await task('A', 1);
    expect(await turn()).toBe('stuck manager');
    await page.locator('.tmg [data-g=go]').click();
    expect(await turn()).toBe('run builder');

    // the reminder: only after the agent's own hook said the turn ended, not while the user types there, twice at most
    await call('builder', 'get_work');
    const rest = (ev: string, more = '') => js(page, `(t=>{t.tmHold=null;t.state='idle';t.aiSt='done';t.aiEv='${ev}';t.aiTs=Date.now()+5;t.tmKeyAt=0;${more};TEAM.gaveAt=Math.min(TEAM.gaveAt,Date.now());TEAM.quiet=99;teamTick();})(TEAM.t.builder)`);
    await js(page, 'clearInterval(TEAM.timer)');
    await rest('Interrupt');
    await rest('Stop', 't.tmKeyAt=Date.now()');
    await rest('Stop', "t.aiSt='waiting'");
    expect(await js(page, '__typed.length')).toBe(0);
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(20);
      await rest('Stop');
    }
    expect(await js(page, '__typed.length')).toBe(2);
    expect(await js(page, '__typed[0]')).toContain('finish_work');
    await js(page, 'TEAM.quiet=99;teamPaint();1');
    await expect(page.locator('.tm-now')).toContainText('stopped before it finished');

    // Nova closes: the team is kept, with the sessions, and goes on only after a yes
    const sid = '11111111-2222-4333-8444-555555555555';
    await js(page, `(TEAM.t.manager.sid='${sid}',teamPaint(),1)`);
    await expect.poll(() => js(page, 'teamKept()?.sids.manager')).toBe(sid);
    await js(page, "(teamUngroup(true),[...tiles].filter(t=>t.ai).forEach(t=>closeTile(t)),1)");
    const kept = await js<string>(page, 'JSON.stringify(teamKept())');
    expect(((await js(page, "novaRunTool('nova_tool',{tool:'team',args:'{}'})")) as { said: string }).said).toContain('was at work in teamhold');
    await js(page, '(teamOffer(),1)');
    await expect(page.locator('.dlg')).toContainText('0 of 2 tasks done');
    expect(await js(page, '!TEAM')).toBe(true);
    await page.locator('.dlg button', { hasText: 'Go on' }).click();
    await expect.poll(() => js(page, '!!TEAM?.t.manager&&!!TEAM.t.builder'), { timeout: 20_000 }).toBe(true);
    expect(await turn()).toBe('run builder');
    expect(await js(page, 'TEAM.plan.map(p=>p.title+p.st).join()+TEAM.check+TEAM.goal')).toBe('Anow,Bnexttype ok.txtHold up');
    await call('builder', 'get_work');
    expect(await said()).toContain('builder: A\n\nDo A');
    // the orchestrator came back in its session, so it gets no summary; a new one does
    expect(await js(page, 'TEAM.brief.manager||false')).toBe(false);
    // stopped by the user: nothing is kept
    await js(page, '(teamStop(),teamClose(),1)');
    expect(await js(page, 'teamKept()')).toBeNull();
    await js(page, `(store.set(TM_KEPT,{...${kept},sids:{},work:{k:'manager',text:'The review'}}),teamResume().then(()=>1))`);
    await call('manager', 'get_work');
    expect(await said()).toMatch(/Hold up[^]*1\. A \(at work\)[^]*The review/);
    await js(page, '(teamClose(),[aiLook,AIC.info,aiCmd,tmSay,tmType]=__k,1)');
    expect(await js(page, "tmArgs('claude','builder',defaultShell(),true)+aiCmd('codex',defaultShell(),'SID',' -c x')")).toMatch(/Nova was restarted[^]* resume SID -c x$/);
  });
});

for (const w of ['app', 'demo'] as const)
  test.describe(`A team of agents (${w})`, { tag: [`@${w}`, '@agents', '@board'] }, () => {
    const flow = async (page: Page) => {
      await ready(page);
      // the windows start no real program here, and nothing answers by itself
      await js(page, "(aiLook=async()=>{},AIC.info={claude:{path:'claude',onPath:true},codex:{path:'codex',onPath:true},open:{path:''}},aiCmd=()=>'echo x',teamDemo=()=>{},aiSet('codex',true),teamSheet(rootPath),1)");
      // nothing of an earlier test, nor the demo's banner, over the group
      await js(page, "(document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),1)");
      const sheet = page.locator('.tm-sheet');
      await expect(sheet.locator('[data-a=go]')).toBeDisabled();
      await sheet.locator('textarea').fill('All tests pass');
      await sheet.locator('[data-k=builder][data-v=codex]').click();
      await sheet.locator('[data-k=rounds][data-v="3"]').click();
      await sheet.locator('[data-a=go]').click();
      await expect.poll(() => js(page, "Object.keys(TEAM?.t||{}).join()"), { timeout: 20_000 }).toBe('manager');
      expect(await js(page, 'TEAM.who.builder')).toBe('codex');
      const has = (k: string) => expect.poll(() => js(page, `!!TEAM.t.${k}`), { timeout: 20_000 }).toBe(true);
      // the member that shows beside the orchestrator, '' when none does
      const shows = (k: string) => expect.poll(() => js(page, "['builder','reviewer'].filter(k=>TEAM.t[k]&&!TEAM.t[k].mz).join()"), { timeout: 10_000 }).toBe(k);
      const tasks = () => js<string>(page, "[...TEAM.el.querySelectorAll('.tm-plan li')].map(l=>l.className+':'+l.querySelector('span').textContent+':'+l.querySelector('small').textContent).join('|')");
      // only the orchestrator, over the whole group; the other two do nothing yet
      await expect(page.locator('.tile.tm')).toHaveCount(1);
      expect(await js(page, 'TEAM.t.manager.w>TEAM.rect.w-20')).toBe(true);
      await expect(page.locator('.tm-plan')).toBeHidden();
      await expect(page.locator('.tm-who .off')).toHaveCount(2);
      const call = (k: string, tool: string, x: object = {}) => js(page, `(t=>{t.tmHold={n:1,tool:'${tool}'};tmMember(t,'${tool}',${JSON.stringify(x)})})(TEAM.t.${k})`);
      const turn = () => js<string>(page, 'TEAM.st+" "+TEAM.turn');
      const task = (n = 0) => call('manager', 'give_task', { title: 'One', task: 'Do it', number: 1, same_problem: n });
      const round = async () => { await has('builder'); await call('builder', 'finish_work', { result: 'Done' }); await expect.poll(turn).toBe('run reviewer'); await has('reviewer'); await shows('reviewer'); await call('reviewer', 'finish_work', { result: 'Bad', problems: 2 }); };

      // never called: the user looks at its window, and no Continue types into it
      expect(await js(page, "(TEAM.quiet=99,teamPaint(),TEAM.el.querySelector('.tm-now').textContent)")).toContain('has not started yet');
      await expect(page.locator('.tmg [data-g=go]')).toHaveCount(0);
      await js(page, 'TEAM.quiet=0');
      await call('manager', 'get_work');
      // the plan: the orchestrator moves aside, the tasks show
      await call('manager', 'set_plan', { tasks: ['One', 'Two', ' ', 'Three'] });
      await expect(page.locator('.tm-read')).toContainText('The plan is ready');
      expect(await js(page, 'TEAM.t.manager.w<TEAM.rect.w/2')).toBe(true);
      expect(await tasks()).toBe('next:One:Next|next:Two:Next|next:Three:Next');
      await task();
      expect(await turn()).toBe('run builder');
      await has('builder');
      await shows('builder');
      expect(await js(page, '!TEAM.t.reviewer')).toBe(true);
      expect(await tasks()).toContain('now:One:Builder works on it');
      await expect(page.locator('.tile.tm-act')).toHaveCount(1);
      // out of turn: refused, nothing moves
      await call('builder', 'give_task', { title: 'x', task: 'early' });
      await call('manager', 'goal_met', { summary: 'early' });
      expect(await turn()).toBe('run builder');
      await js(page, '(globalThis.__b=TEAM.t.builder,1)');
      await round();
      expect(await turn()).toBe('run manager');
      // both hidden, the review as text; nothing is pushed over a problem
      await shows('');
      await expect(page.locator('.tm-read')).toContainText('2 problems');
      expect(await tasks()).toContain('now bad:One:2 problems found');
      await call('manager', 'ship', { message: 'Too early' });
      expect(await js(page, 'TEAM.ship')).toBeNull();
      // a look back at a hidden window, and back again; the next handover ends one too
      const who = (k: string) => page.locator(`.tm-who [data-k=${k}]`);
      await who('builder').click();
      await shows('builder');
      await who('builder').click();
      await shows('');
      await who('reviewer').click();
      await shows('reviewer');
      await page.locator('.tmg [data-g=pause]').focus();
      // a new plan in the middle keeps how far each task is
      await call('manager', 'set_plan', { tasks: ['One', 'Two and more', 'Three', 'Four'] });
      expect(await js(page, "TEAM.plan.map(p=>p.title+p.st).join()+TEAM.cur")).toBe('Onenow,Two and morenext,Threenext,Fournext0');
      await task();
      await shows('builder');
      expect(await js(page, 'TEAM.t.builder===__b')).toBe(true);
      expect(await tasks()).toContain('now:One:Builder fixes it, try 2');
      // a hidden member that asks the user shows itself
      await js(page, "(TEAM.t.reviewer.aiSt='waiting',teamPaint(),1)");
      await shows('reviewer');
      await js(page, "(TEAM.t.reviewer.aiSt='',teamPaint(),1)");
      await shows('builder');
      await round();
      // the same problem three times: the user decides
      await task(3);
      expect(await turn()).toBe('stuck manager');
      await page.locator('.tmg [data-g=go]').click();
      expect(await turn()).toBe('run builder');
      await round();
      // the rounds are over: asked once, then until done
      await task();
      expect(await turn()).toBe('limit manager');
      // work handed in out of turn is refused
      await call('builder', 'finish_work', { result: 'early' });
      expect(await turn()).toBe('limit manager');
      await page.locator('.tmg [data-g=go]').click();
      expect(await turn()).toBe('run builder');

      // sized from every edge and corner; the opposite edges stay put
      await js(page, '(layEnd(),TEAM.rect={x:60,y:40,w:700,h:570},teamFit(),1)');
      const box = () => js<number[]>(page, '(r=>[r.x,r.y,r.x+r.w,r.y+r.h])(TEAM.rect)');
      for (const [d, dx, dy] of [['e', 30, 0], ['w', 20, 0], ['s', 0, 24], ['n', 0, 12], ['nw', -10, -8], ['ne', 10, -8], ['sw', -10, 10], ['se', 10, 10]] as const) {
        const a = await box(), h = (await page.locator(`.tmg .wrz[data-d=${d}]`).boundingBox())!, x = h.x + h.width / 2, y = h.y + h.height / 2;
        // a terminal keeps its old width for a frame after the group is sized: the edge must be on top first
        await expect.poll(() => js(page, `document.elementFromPoint(${x},${y})?.dataset.d`)).toBe(d);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y + dy, { steps: 4 });
        await page.mouse.up();
        expect(await box(), d).toEqual([a[0] + (d.includes('w') ? dx : 0), a[1] + (d[0] === 'n' ? dy : 0), a[2] + (d.includes('e') ? dx : 0), a[3] + (d[0] === 's' ? dy : 0)]);
      }
      // at its lowest its windows still fit in it
      const g = (await page.locator('.tmg .wrz[data-d=s]').boundingBox())!;
      await page.mouse.move(g.x + 40, g.y + 4);
      await page.mouse.down();
      await page.mouse.move(g.x + 40, g.y - 300, { steps: 4 });
      await page.mouse.up();
      expect(await js(page, 'TEAM.rect.h')).toBe(320);
      expect(await js(page, 'Object.values(TEAM.t).filter(t=>!t.mz).every(t=>t.el.getBoundingClientRect().bottom<TEAM.el.getBoundingClientRect().bottom)')).toBe(true);
      expect(await js(page, 'TEAM.t.manager.w>270&&TEAM.el.offsetWidth===TEAM.rect.w')).toBe(true);
      // narrow: the tasks are dots with their words as a tip
      expect(await js(page, "TEAM.el.querySelector('.tm-plan li').dataset.tip")).toContain('One. ');
      await expect(page.locator('.tm-plan h4')).toBeHidden();

      // the group: fold, open, minimize to one button, back
      await page.locator('.tmg [data-g=fold]').click();
      expect(await js(page, 'Object.values(TEAM.t).every(t=>t.mz)&&TEAM.el.offsetHeight')).toBe(74);
      await page.locator('.tmg [data-g=fold]').click();
      await page.locator('.tmg .l-min').click();
      await expect(page.locator('.tmg')).toBeHidden();
      await page.locator('.tm-sb').click();
      await expect(page.locator('.tmg')).toBeVisible();
      expect(await js(page, 'TEAM.t.manager.mz||false')).toBe(false);
      await shows('builder');
      // a team does not come back after a restart
      await js(page, 'saveLayout()');
      expect(await js(page, "!IN_TAURI||store.get('canvas-terminal-layout').length===tiles.filter(t=>(t.kind==='term'||t.kind==='agent')&&!t.tm).length")).toBe(true);

      // Nova AI: says how it goes, pauses, and presses no Start
      expect(((await js(page, "novaRunTool('nova_tool',{tool:'team',args:'{\"action\":\"pause\"}'})")) as { said: string }).said).toBe('Paused the team.');
      expect(await js(page, "NOVA_PRESS_NEVER.some(p=>p.sel&&TEAM.el.querySelector('[data-g=go]').matches(p.sel))")).toBe(true);
      await page.locator('.tmg [data-g=go]').click();
      await has('reviewer');
      await call('builder', 'finish_work', { result: 'Done' });
      await expect.poll(turn).toBe('run reviewer');
      await has('reviewer');
      await call('reviewer', 'finish_work', { result: 'Good', problems: 0 });
      // the push: the user's click only, Nova does it, and the orchestrator hears how it went
      await js(page, "(globalThis.__was=[tmSay,shipRun,refreshFor],globalThis.__said=[],globalThis.__ran=0,tmSay=(t,x)=>{t.tmHold=null;__said.push(x);},shipRun=async()=>{__ran++;return true;},1)");
      const top = await js<string | null>(page, "(REPOS.size||REPOS.set(FS.norm(rootPath),{top:rootPath,branch:'main',chg:new Map(),ahead:1}),r=>r.ahead=r.ahead||1)([...REPOS.values()][0]),TEAM.cwd=[...REPOS.values()][0].top");
      expect(top).toBeTruthy();
      await call('manager', 'ship', { message: 'Add the first one' });
      const ask = page.locator('.tm-read');
      await expect(ask).toContainText('Commit and push?');
      await expect(ask).toContainText('Add the first one');
      expect(await js(page, "['push','nopush'].every(g=>NOVA_PRESS_NEVER.some(p=>p.sel&&TEAM.el.querySelector('[data-g='+g+']').matches(p.sel)))")).toBe(true);
      if (w === 'app') {
        await js(page, "TEAM.el.querySelector('[data-g=push]').click()");
        expect(await js(page, '__ran')).toBe(0);
      }
      await ask.locator('[data-g=nopush]').click();
      expect(await js(page, "__ran+__said.at(-1)")).toContain('0The user said not now');
      await call('manager', 'ship', { message: 'Add the first one' });
      await ask.locator('[data-g=push]').click();
      await expect.poll(() => js(page, "__ran+__said.at(-1)")).toContain('1Committed and pushed');
      await js(page, "([tmSay,shipRun]=__was,1)");

      await call('manager', 'goal_met', { summary: 'All green' });
      await expect(page.locator('.tm-now')).toContainText('Goal reached. All green');
      await expect(ask).toContainText('All green');
      expect(await tasks()).toBe('done:One:Done and checked|left:Two and more:Left out|left:Three:Left out|left:Four:Left out');
      // the user asks the orchestrator for more: the same team goes on, and the resting builder is called once
      await js(page, 'globalThis.__sent=[];for(const k of TM_KEYS)TEAM.t[k].sess={...TEAM.t[k].sess,write:x=>__sent.push(k+":"+x)};1');
      await call('builder', 'get_work');
      expect(await turn()).toContain('met');
      await call('manager', 'give_task', { title: 'More', task: 'Add candy', goal: 'Guests throw candy', number: 1, same_problem: 0 });
      expect(await turn()).toBe('run builder');
      expect(await js(page, 'TEAM.goal+TEAM.rd')).toBe('Guests throw candy1');
      expect(await tasks()).toContain('now:More:');
      await expect.poll(() => js<string>(page, '__sent.join("|")')).toMatch(/^builder:There is new work.*\|builder:\r$/);
      await js(page, '(globalThis.__r=TEAM.t.reviewer,1)');
      await call('builder', 'get_work');
      expect(await js(page, 'TEAM.next.builder')).toBeNull();
      await round();
      // a new task: a reviewer that starts new, and the one before is closed
      expect(await js(page, "TEAM.t.reviewer!==__r&&(!tiles.includes(__r)||__r.el.classList.contains('closing'))")).toBe(true);
      await call('manager', 'goal_met', { summary: 'Candy flies' });
      await expect(page.locator('.tm-now')).toContainText('Goal reached. Candy flies');
      const n = await js<number>(page, 'tiles.length');
      await page.locator('.tmg .l-close').click();
      await expect.poll(() => js(page, 'tiles.length')).toBe(n - 3);
      expect(await js(page, 'TEAM')).toBeNull();

      // a member that cannot start: the team waits, its work is kept, and Continue tries again
      await js(page, "(globalThis.__open=aiOpen,aiOpen=async(id,cwd,o)=>o.role==='builder'?null:__open(id,cwd,o),teamStart(rootPath,'Two',{manager:'claude',builder:'codex',reviewer:'claude'},0).then(()=>1))");
      await call('manager', 'give_task', { title: 'Solo', task: 'Do it', number: 1, same_problem: 0 });
      await expect.poll(turn).toBe('cant builder');
      await expect(page.locator('.tm-now')).toContainText('could not be started');
      await js(page, '(aiOpen=__open,1)');
      await page.locator('.tmg [data-g=go]').click();
      await has('builder');
      expect(await js(page, 'TEAM.next.builder')).toContain('Do it');
      // closing one window leaves the others on the board, none hidden
      await call('builder', 'finish_work', { result: 'Done' });
      await has('reviewer');
      await shows('reviewer');
      await js(page, "(teamStop(),closeTile(TEAM.t.reviewer),1)");
      await expect.poll(() => js(page, '!TEAM&&tiles.every(t=>!t.mz&&!t.tm)')).toBe(true);
      await js(page, '([...tiles].forEach(t=>closeTile(t)),1)');
    };
    if (w === 'app') test('the loop, the group and Nova AI', async ({ app }) => flow(app.page));
    else test('the loop, the group and Nova AI', async ({ preview }) => flow(preview.page));
  });
