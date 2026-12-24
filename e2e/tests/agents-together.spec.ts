import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Agents together (round 89, parts 136 and 324): one agent asks another for help, and a team of a manager, a builder
 * and a reviewer. The app's tests write the request files helm.exe --team-tool writes and read its replies.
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
      await expect.poll(() => js(page, "Object.keys(TEAM?.t||{}).join()"), { timeout: 20_000 }).toBe('manager,builder,reviewer');
      expect(await js(page, 'TEAM.who.builder')).toBe('codex');
      const call = (k: string, tool: string, x: object = {}) => js(page, `(t=>{t.tmHold={n:1,tool:'${tool}'};tmMember(t,'${tool}',${JSON.stringify(x)})})(TEAM.t.${k})`);
      const turn = () => js<string>(page, 'TEAM.st+" "+TEAM.turn');
      const task = (n = 0) => call('manager', 'give_task', { title: 'One', task: 'Do it', tasks_total: 2, same_problem: n });
      const round = async () => { await call('builder', 'finish_work', { result: 'Done' }); expect(await turn()).toBe('run reviewer'); await call('reviewer', 'finish_work', { result: 'Bad', problems: 2 }); };

      // never called: the user looks at its window, and no Continue types into it
      expect(await js(page, "(TEAM.quiet=99,teamPaint(),TEAM.el.querySelector('.tm-now').textContent)")).toContain('has not started yet');
      await expect(page.locator('.tmg [data-g=go]')).toHaveCount(0);
      await js(page, 'TEAM.quiet=0');
      await call('manager', 'get_work');
      await task();
      expect(await turn()).toBe('run builder');
      await expect(page.locator('.tile.tm-act')).toHaveCount(1);
      // out of turn: refused, nothing moves
      await call('reviewer', 'finish_work', { result: 'early' });
      expect(await turn()).toBe('run builder');
      await round();
      expect(await turn()).toBe('run manager');
      // the same problem three times: the user decides
      await task(3);
      expect(await turn()).toBe('stuck manager');
      await page.locator('.tmg [data-g=go]').click();
      expect(await turn()).toBe('run builder');
      await round(); await task(); await round();
      // the rounds are over: asked once, then until done
      await task();
      expect(await turn()).toBe('limit manager');
      await page.locator('.tmg [data-g=go]').click();
      expect(await turn()).toBe('run builder');

      // the group: fold, open, minimize to one button, back
      await page.locator('.tmg [data-g=fold]').click();
      expect(await js(page, 'Object.values(TEAM.t).every(t=>t.mz)&&TEAM.el.offsetHeight')).toBe(74);
      await page.locator('.tmg [data-g=fold]').click();
      await page.locator('.tmg .l-min').click();
      await expect(page.locator('.tmg')).toBeHidden();
      await page.locator('.tm-sb').click();
      await expect(page.locator('.tmg')).toBeVisible();
      expect(await js(page, 'Object.values(TEAM.t).some(t=>t.mz)')).toBe(false);
      // a team does not come back after a restart
      await js(page, 'saveLayout()');
      expect(await js(page, "!IN_TAURI||store.get('canvas-terminal-layout').length===tiles.filter(t=>(t.kind==='term'||t.kind==='agent')&&!t.tm).length")).toBe(true);

      // Nova: says how it goes, pauses, and presses no Start
      expect(((await js(page, "novaRunTool('helm_tool',{tool:'team',args:'{\"action\":\"pause\"}'})")) as { said: string }).said).toBe('Paused the team.');
      expect(await js(page, "NOVA_PRESS_NEVER.some(p=>p.sel&&TEAM.el.querySelector('[data-g=go]').matches(p.sel))")).toBe(true);
      await page.locator('.tmg [data-g=go]').click();
      await round();
      await call('manager', 'goal_met', { summary: 'All green' });
      await expect(page.locator('.tm-now')).toContainText('Goal reached. All green');
      const n = await js<number>(page, 'tiles.length');
      await page.locator('.tmg .l-close').click();
      await expect.poll(() => js(page, 'tiles.length')).toBe(n - 3);
      expect(await js(page, 'TEAM')).toBeNull();
    };
    if (w === 'app') test('the loop, the group and Nova', async ({ app }) => flow(app.page));
    else test('the loop, the group and Nova', async ({ preview }) => flow(preview.page));
  });
