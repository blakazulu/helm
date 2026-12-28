import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * "Finished" is only shown when it is: the Stop hook says so at once; the screen alone (which can read idle for a
 * moment in the middle of a turn) waits, and nothing is shown while the hooks say a turn is still open.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('the finished notification (demo)', { tag: ['@demo', '@cockpit'] }, () => {
  test('Stop shows it at once; the screen alone waits and gives way to more work; an open turn shows nothing', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    await js(page, `document.querySelector('.banner')?.remove()`);
    // a window out of sight is the one that notifies
    await js(page, `(t=>{t.el.classList.add('e2e-a');ckOf(t);minimize(t,true);CK.sent.length=0;SET.notify=true;})(openAgent(dfull('nebula-app'),{cmd:'claude',x:20,y:30,w:600,h:500}))`);
    const sent = () => js<string[]>(page, `CK.sent.filter(s=>s.kind==='done').map(s=>s.title)`);
    const t = `tiles.find(t=>t.el.classList.contains('e2e-a'))`;

    await js(page, `(t=>{t.ag.st='done';t.ag.src='hooks';ckDoneNote(t,{event:'Stop'});})(${t})`);
    expect((await sent()).length).toBe(1);

    // the turn is open according to the hooks: no timer, no ping
    await js(page, `(t=>{CK.sent.length=0;t.ag.st='done';t.ag.src='screen';ckDoneNote(t,{event:'UserPromptSubmit'});})(${t})`);
    expect(await js(page, `!${t}.ag.doneT`)).toBe(true);

    // the screen alone, then more work: nothing
    await js(page, `(t=>{t.ag.st='done';ckDoneNote(t,undefined);t.ag.st='working';})(${t})`);
    // and the screen alone that stays done: shown after a while, not at once
    await js(page, `(t=>{t.ag.st='done';ckDoneNote(t,undefined);})(${t})`);
    expect(await sent()).toEqual([]);
    await expect.poll(sent, { timeout: 15_000 }).toHaveLength(1);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('agents that still run hold it until the Stop after them; commands are named in it', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const got = await js<Record<string, string[]>>(
      page,
      `(()=>{const t=openAgent(dfull('nebula-app'),{cmd:'claude',x:20,y:30,w:600,h:500});ckOf(t);minimize(t,true);SET.notify=true;
        const aid=t.aid,out={};let at=Date.now()+1000;t.aid='fin';
        const scr=st=>({st,box:true,ask:null,todo:null,subs:[],n:5}),work=()=>{CK.hooks.delete('fin');ckApply(t,scr('working'));CK.sent.length=0;};
        const stop=(agents,jobs,session='s')=>{CK.hooks.set('fin',{event:'Stop',kind:'',session,ts:at+=1000,agents,jobs});ckApply(t,scr('idle'));};
        const sent=()=>CK.sent.filter(s=>s.kind==='done').map(s=>s.title.replace(/^.*?(?= finished| replied)/,''));
        work();stop(0,0);out.plain=sent();
        work();stop(2,1);out.held=sent();stop(1,0);out.oneLeft=sent();stop(0,0,'nested');out.nested=sent();stop(0,0);out.after=sent();stop(0,0);out.once=sent();
        work();stop(0,1);out.command=sent();
        work();stop(1,2);stop(0,2);out.commands=sent();
        /* the screen is read as done just before the Stop comes in */
        work();CK.hooks.set('fin',{event:'UserPromptSubmit',kind:'',session:'s',ts:1});ckApply(t,scr('idle'));out.early=sent();stop(0,0);out.late=sent();
        /* the note after more work belongs to that work */
        work();stop(1,0);ckApply(t,scr('working'));CK.hooks.set('fin',{event:'Notification',kind:'idle',session:'s',ts:at+=1000});ckApply(t,scr('idle'));clearTimeout(t.ag.doneT);ckDoneSay(t);out.quiet=sent();
        CK.hooks.delete('fin');t.aid=aid;return out;})()`,
    );
    expect(got).toEqual({
      plain: [' finished'], held: [], oneLeft: [], nested: [], after: [' finished'], once: [' finished'],
      command: [' replied, 1 command still running'], commands: [' replied, 2 commands still running'],
      early: [], late: [' finished'], quiet: [],
    });
    expect(preview.consoleErrors).toEqual([]);
  });
});
