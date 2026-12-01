import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { APP_EXE } from '../fixtures/paths';

/**
 * What runs under a Claude window (round 17: 2-drawer, moving as 2a and 2b together): the cells in its status row, the
 * drawer with one card per agent and background job, and the questions a Claude Code mod found.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const A = `tiles.find(t=>t.el.classList.contains('e2e-wk'))`;

test.describe('what runs under a Claude window (demo)', { tag: ['@demo', '@cockpit'] }, () => {
  test.beforeEach(async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await js(page, `(openAgent(dfull('pixel-notes'),{cmd:'claude',w:800,h:560}).el.classList.add('e2e-wk'),clearTimeout(${A}.wkT),1)`);
  });

  test('the drawer opens from the row, its crabs stand where their work is, and it follows what runs', async ({ preview }) => {
    const { page } = preview;
    const win = page.locator('.e2e-wk');
    const chip = win.locator('.wk-chip');
    await expect(chip).toHaveText('3 agents, 2 in the background');
    await expect(chip.locator('.mi>span')).toHaveCount(3);
    const drawer = win.locator('.wk-d');
    await expect(drawer).toBeHidden();
    await chip.click();
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.wk-a')).toHaveCount(5);
    // once they have landed and walked: each stands at its share of the steps, and nothing is left in the air
    await expect.poll(() => js(page, `${A}.wkX?.children.length??0`), { timeout: 8000 }).toBe(0);
    await expect
      .poll(() => js(page, `${A}.wkList.filter(x=>x.est).every(x=>{const l=x.el.querySelector('.wk-l').getBoundingClientRect(),w=x.walk.getBoundingClientRect();return Math.abs((w.left-l.left)/(l.width-w.width-14)-x.n/x.est)<.03;})`), { timeout: 8000 })
      .toBe(true);
    // it sits above the row, over the terminal
    expect(await js(page, `${A}.wkD.el.getBoundingClientRect().bottom<=${A}.slEl.getBoundingClientRect().top+1`)).toBe(true);
    // a step; a new agent of a type of its own, whose title is text, never markup
    await js(page, `wkSet(${A},{...${A}.wk,agents:[...${A}.wk.agents.map((a,i)=>i?a:{...a,n:a.n+1}),{...${A}.wk.agents[0],k:'an',id:'n',type:'my:own',title:'A <b>new</b> one',n:0,est:5}]})`);
    await expect(drawer.locator('.wk-a .n').first()).toHaveText('5');
    await expect(drawer).toContainText('A <b>new</b> one');
    await expect(chip.locator('.mi>span')).toHaveCount(4);
    // one that finished leaves, in the drawer and in the row
    await js(page, `wkSet(${A},{...${A}.wk,agents:${A}.wk.agents.slice(1),ended:[{id:'1',ok:true}]})`);
    await expect(drawer.locator('.wk-a')).toHaveCount(5, { timeout: 8000 });
    await expect(chip).toHaveText('3 agents, 2 in the background');
    // Stop says it is stopping, then it goes
    await drawer.locator('.wk-s').first().click();
    await expect(drawer.locator('.wk-s').first()).toHaveText('Stopping');
    await expect(drawer.locator('.wk-a')).toHaveCount(4, { timeout: 8000 });
    // Escape closes it at once; the focus goes back to what opened it
    await drawer.locator('.wk-hd').focus();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    expect(await js(page, `document.activeElement===${A}.wkChip`)).toBe(true);
    // nothing runs: no cell
    await js(page, `wkSet(${A},{...${A}.wk,agents:[],items:[]})`);
    await expect(chip).toBeHidden();
    expect(preview.consoleErrors).toEqual([]);
  });

  test('clicked over and over it ends where the last click says; a key and reduced motion play nothing', async ({ preview }) => {
    const { page } = preview;
    const win = page.locator('.e2e-wk');
    for (let i = 0; i < 7; i++) await win.locator('.wk-chip').click();
    await expect(win.locator('.wk-d')).toBeVisible();
    await expect.poll(() => js(page, `[${A}.wkX?.children.length??0,${A}.wkList.filter(x=>x.ic.style.opacity==='0').length].join()`), { timeout: 8000 }).toBe('0,0');
    await win.locator('.wk-chip').focus();
    await page.keyboard.press('Enter');
    expect(await js(page, `getComputedStyle(${A}.wkD.el).visibility`)).toBe('hidden');
    await page.keyboard.press('Enter');
    expect(await js(page, `getComputedStyle(${A}.wkD.el).opacity`)).toBe('1');
    await page.keyboard.press('Enter');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await win.locator('.wk-chip').click();
    expect(await js(page, `${A}.wkX?.children.length??0`)).toBe(0);
    await expect(win.locator('.wk-d')).toBeVisible();
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the cache and auto-model cells', async ({ preview }) => {
    const { page } = preview;
    const win = page.locator('.e2e-wk');
    const hold = win.locator('.wk-hold');
    const auto = win.locator('.wk-auto');
    await expect(hold).toHaveText(/^cache 4[12]m 120k$/);
    await hold.click();
    // a ring turns until Claude has answered; a second click cannot come in between
    expect(await js(page, `(e=>[e.getAttribute('aria-busy'),e.disabled,getComputedStyle(e,'::before').animationName].join())(${A}.slEl.querySelector('.wk-hold'))`)).toBe('true,true,ck-spin');
    await expect(hold).toHaveText('cache kept warm');
    await expect(hold).toHaveAttribute('aria-busy', 'false');
    await expect(hold).toHaveAttribute('aria-pressed', 'true');
    await hold.click();
    await expect(hold).toHaveText(/^cache 4[12]m/);
    await expect(auto).toHaveText('auto Opus, medium');
    await auto.click();
    await expect(auto).toHaveText('auto off');
    // no time left: cold, and nothing to keep
    await js(page, `(${A}.sl.cache=1,${A}.wk.cache.at=1,wkCells(${A}))`);
    await expect(hold).toHaveText('cache cold');
    await expect(hold).toBeDisabled();
    expect(preview.consoleErrors).toEqual([]);
  });

  test('answer buttons that say nothing (a bare letter or number) become a typed answer', async ({ preview }) => {
    const { page } = preview;
    const keys = (options: unknown) =>
      js<string[]>(page, `wkFromMod(${JSON.stringify({ waiting: [{ kind: 'question', text: 'Run the tests now?', options }] })}).waiting[0].opts.map(o=>o.k)`);
    expect(await keys([{ key: 'a', label: '' }, { key: 'b', label: '' }])).toEqual([]);
    expect(await keys([{ key: '1' }, { key: '2)' }])).toEqual([]);
    expect(await keys([{ key: 'a', label: 'Drawer' }, { key: 'b', label: '' }])).toEqual([]);
    expect(await keys([{ key: 'yes', label: '' }, { key: 'no', label: '' }])).toEqual(['yes', 'no']);
    expect(await keys([{ key: 'a', label: 'Drawer' }, { key: 'b', label: 'Panel' }])).toEqual(['a', 'b']);
  });

  test('what waits on you: nothing is sent before Send, then one message, and it does not come back', async ({ preview }) => {
    const { page } = preview;
    await js(page, `(t=>{window.__sent=[];t.sess.write=d=>{window.__sent.push(d)};t.state='idle';t.ag.seen=true;t.wk.ts=Date.now();
      AGP.screen=()=>({st:'idle',box:true,ask:null,task:'',todo:null,last:'',ctx:null,error:'',subs:[],gone:false,n:1,below:1});
      wkSet(t,{...t.wk,waiting:[{t:'Release it?',step:false,opts:[{k:'yes',label:''},{k:'no',label:''}]},{t:'Which one?',step:false,opts:[{k:'a',label:'Drawer'},{k:'b',label:'Panel'}]},{t:'Restart Helm',step:true,opts:[]}]});})(${A})`);
    const tray = page.locator('.e2e-wk .ck-tray.on');
    await expect(tray).toContainText('2 questions, 1 step for you');
    await expect(tray.locator('[data-ck=wk-send]')).toBeDisabled();
    await tray.getByRole('button', { name: 'b Panel' }).click();
    await tray.getByRole('button', { name: 'Done' }).click();
    expect(await js(page, `window.__sent`)).toEqual([]);
    await tray.locator('[data-ck=wk-send]').click();
    await expect.poll(() => js(page, `window.__sent`)).toEqual(['2: b (Panel), 3: done', '\r']);
    await js(page, `(${A}.ag.quietUntil=0,ckScan(${A}))`);
    expect(await js(page, `${A}.ag.ask`)).toBeNull();
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the note box: a note goes with the pick, alone it is the answer, Enter sends, and it keeps its text over a redraw', async ({ preview }) => {
    const { page } = preview;
    const ask = (items: string) =>
      js(page, `(t=>{window.__sent=[];t.sess.write=d=>{window.__sent.push(d)};t.state='idle';t.ag.seen=true;t.wk.ts=Date.now();t.wkDone='';t.ag.quietUntil=0;
        AGP.screen=()=>({st:'idle',box:true,ask:null,task:'',todo:null,last:'',ctx:null,error:'',subs:[],gone:false,n:1,below:1});
        wkSet(t,{...t.wk,waiting:${items}});})(${A})`);
    const tray = page.locator('.e2e-wk .ck-tray.on');
    const note = tray.locator('[data-ck-note]');
    const send = tray.locator('[data-ck=wk-send]');
    // options: nothing to send until a pick or a note; the note is kept when a pick redraws the tray
    await ask(`[{t:'Which style?',step:false,opts:[{k:'A',label:'Glass card'},{k:'B',label:'Welcome sheet'}]}]`);
    await expect(note).toHaveAttribute('placeholder', 'Add a note (optional)');
    await expect(send).toBeDisabled();
    await note.fill('make it smaller');
    await expect(send).toBeEnabled();
    await tray.getByRole('button', { name: 'A Glass card' }).click();
    await expect(note).toHaveValue('make it smaller');
    expect(await js(page, `window.__sent`)).toEqual([]);
    await note.press('Enter');
    await expect.poll(() => js(page, `window.__sent`)).toEqual(['A (Glass card) - make it smaller', '\r']);

    // a question without options: the note is the answer, and an empty box sends nothing
    await js(page, `(${A}.ag.quietUntil=0,${A}.wkDone='',${A}.ag.askKey='',wkSet(${A},{...${A}.wk,waiting:[]}))`);
    await ask(`[{t:'What should it be called?',step:false,opts:[]}]`);
    await expect(note).toHaveAttribute('placeholder', 'Type your answer');
    await expect(note).toHaveValue('');
    await expect(send).toBeDisabled();
    await note.press('Enter');
    expect(await js(page, `window.__sent`)).toEqual([]);
    await note.fill('  Helm   Pro ');
    await send.click();
    await expect.poll(() => js(page, `window.__sent`)).toEqual(['Helm Pro', '\r']);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a row with no options has its own answer box; it goes out with the picks and survives a redraw', async ({ preview }) => {
    const { page } = preview;
    await js(page, `(t=>{window.__sent=[];t.sess.write=d=>{window.__sent.push(d)};t.state='idle';t.ag.seen=true;t.wk.ts=Date.now();t.wkDone='';t.ag.quietUntil=0;t.ag.askKey='';t.ag.picks=[];t.ag.note='';
      AGP.screen=()=>({st:'idle',box:true,ask:null,task:'',todo:null,last:'',ctx:null,error:'',subs:[],gone:false,n:1,below:1});
      wkSet(t,{...t.wk,waiting:[{t:'Does the plan cover it?',step:false,opts:[{k:'yes',label:''},{k:'no',label:''}]},{t:'Native or subagent-driven?',step:false,opts:[]},{t:'Pick the moments',step:true,opts:[]}]});})(${A})`);
    const tray = page.locator('.e2e-wk .ck-tray.on');
    const ans = tray.locator('[data-ck-ans]');
    await expect(ans).toHaveCount(1);
    await expect(tray.locator('[data-ck-note]')).toHaveAttribute('placeholder', 'Add a note (optional)');
    await expect(tray.locator('[data-ck=wk-send]')).toBeDisabled();
    await ans.fill('subagent-driven');
    await expect(tray.locator('[data-ck=wk-send]')).toBeEnabled();
    // a pick redraws the tray; the typed answer stays
    await tray.getByRole('button', { name: 'yes' }).click();
    await expect(ans).toHaveValue('subagent-driven');
    expect(await js(page, `window.__sent`)).toEqual([]);
    await ans.press('Enter');
    await expect.poll(() => js(page, `window.__sent`)).toEqual(['1: yes, 2: subagent-driven', '\r']);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a hidden question comes back from the title bar tag, the status label and the Needs you pill', async ({ preview }) => {
    const { page } = preview;
    await js(page, `(t=>{t.state='idle';t.ag.seen=true;t.wk.ts=Date.now();
      AGP.screen=()=>({st:'idle',box:true,ask:null,task:'',todo:null,last:'',ctx:null,error:'',subs:[],gone:false,n:1,below:1});
      wkSet(t,{...t.wk,waiting:[{t:'Which style?',step:false,opts:[{k:'A',label:'Glass card'},{k:'B',label:'Welcome sheet'}]}]});})(${A})`);
    const win = page.locator('.e2e-wk');
    const tray = win.locator('.ck-tray');
    const hide = async () => {
      await tray.locator('[data-ck=tray-off]').click();
      await expect(tray).not.toHaveClass(/\bon\b/);
      await expect(win).toHaveClass(/tray-off/);
    };
    await expect(tray).toHaveClass(/\bon\b/);
    await hide();
    await win.locator('.bar .ck-tag').click();
    await expect(tray).toHaveClass(/\bon\b/);
    await hide();
    await win.locator('.ck-st .ck-lb.btn').click();
    await expect(tray).toHaveClass(/\bon\b/);
    await hide();
    await page.locator('#ck-need').click();
    await expect(tray).toHaveClass(/\bon\b/);
    expect(preview.consoleErrors).toEqual([]);
  });
});

test.describe('what runs under a Claude window (app)', { tag: ['@app', '@cockpit'] }, () => {
  test("a mod's file and Helm's own hooks fill the drawer, a click goes back, and closing takes the files along", async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js(page, `REAL&&!!SL.path&&tiles.some(t=>t.term)`), { timeout: 30_000 }).toBe(true);
    const dir = await js<string>(page, 'CK.dir');
    const alpha = path.join(sandbox, 'alpha');
    // not a Claude command, so no row of its own: this window is made one that has it
    await js(page, `(t=>{t.el.classList.add('e2e-wk');t.wkOn=true;})(openAgent(${JSON.stringify(alpha)},{cmd:'echo hi',w:800,h:560}))`);
    const aid = await js<string>(page, `${A}.aid`);
    const chip = page.locator('.e2e-wk .wk-chip');

    // without a mod: the hooks say which subagents run, and what is in the background after a reply
    const hook = (v: object) =>
      execFileSync(APP_EXE, ['--agent-hook'], { input: JSON.stringify({ session_id: 'e2e-s1', ...v }), env: { ...process.env, HELM_AGENT_ID: aid, HELM_AGENT_DIR: dir }, encoding: 'utf8' });
    hook({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' });
    await expect(chip).toHaveText('1 agent', { timeout: 10_000 });
    expect(hook({ hook_event_name: 'SubagentStop', agent_id: 'a1' })).toBe('');
    hook({ hook_event_name: 'Stop', background_tasks: [{ id: 'b1', type: 'shell', description: 'Build', command: 'npm run build' }], session_crons: [{ id: 'c1', schedule: '*/5 * * * *', prompt: 'my secret' }] });
    await expect(chip).toHaveText('2 in the background', { timeout: 10_000 });
    expect(fs.readFileSync(path.join(dir, `${aid}.e2e-s1.jobs`), 'utf8')).not.toContain('secret');
    await chip.click();
    await expect(page.locator('.e2e-wk .wk-d')).toContainText('npm run build');
    await expect(page.locator('.e2e-wk .wk-s')).toHaveCount(0);

    // a mod says more, and takes over
    const work = (agents: object[]) =>
      fs.writeFileSync(
        path.join(dir, `${aid}.e2e-s1.work`),
        JSON.stringify({ v: 1, id: aid, session: 'e2e-s1', ts: Date.now(), cache: { at: Date.now() - 60_000, tokens: 5000, held: 0, ping: 0 }, auto: { enabled: true, label: 'Opus·med', reason: 'x' }, agents, items: [], waiting: [], busy: {}, ended: [] }),
      );
    work([{ id: 'a9', type: 'Plan', title: 'Plan it', model: 'Opus 5.5', effort: 'high', steps: 2, est: 8, tokens: 1000, pct: 1, since: Date.now() }]);
    await expect(page.locator('.e2e-wk .wk-d')).toContainText('Plan it', { timeout: 10_000 });
    await expect(page.locator('.e2e-wk .wk-auto')).toContainText('Opus·med');
    await page.locator('.e2e-wk .wk-s').click();
    const clicks = path.join(dir, `${aid}.e2e-s1.do`);
    await expect.poll(() => fs.existsSync(clicks), { timeout: 10_000 }).toBe(true);
    expect(JSON.parse(fs.readFileSync(clicks, 'utf8')).list).toMatchObject([{ act: 'stop', id: 'a9' }]);
    work([]);
    await expect(chip).toBeHidden({ timeout: 10_000 });

    await js(page, `(closeTile(${A}),1)`);
    await expect.poll(() => fs.readdirSync(dir).filter((f) => f.startsWith(aid + '.')), { timeout: 10_000 }).toEqual([]);
    expect(app.consoleErrors).toEqual([]);
  });
});
