import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * The user (2026-12-09): typing or dictating (Windows voice typing, Win+H) a long answer in a Claude window, a background
 * agent finished (its crab celebrates) and everything typed was gone, and the dictation stopped. Claude Code itself keeps
 * an unsent draft when a background task finishes (checked on 2.1.340 in a plain console), and Helm writes nothing to the
 * terminal then. It was the answer tray: Claude starts a turn on its own when the task finishes, the question went away
 * for that turn, and the tray hid its answer box (the focus left it, which ends voice typing) and threw away the text.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const A = `tiles.find(t=>t.el.classList.contains('e2e-tk'))`;
const SCREEN = (st: string) =>
  `AGP.screen=()=>({st:'${st}',box:true,ask:null,task:'',todo:null,last:'',ctx:null,error:'',subs:[],gone:false,n:1,below:1})`;
const QUESTION = `[{t:'What should it be called?',step:false,opts:[]}]`;
/* the question from the mod, Claude at rest */
const ask = `(t=>{t.state='idle';t.ag.seen=true;t.ag.worked=true;t.wk.ts=Date.now();${SCREEN('idle')};wkSet(t,{...t.wk,waiting:${QUESTION}});ckScan(t);})(${A})`;
/* a background agent finishes (the drawer's first agent, with its celebration), and Claude starts a turn on its own */
const agentDone = `(t=>{wkSet(t,{...t.wk,agents:t.wk.agents.slice(1),ended:[{id:'1',ok:true}]});t.state='busy';${SCREEN('working')};wkSet(t,{...t.wk,waiting:[]});ckScan(t);})(${A})`;
/* the turn ends and the same question is there again */
const turnEnds = `(t=>{t.state='idle';${SCREEN('idle')};wkSet(t,{...t.wk,waiting:${QUESTION}});ckScan(t);})(${A})`;

test.describe('what you type survives a background agent finishing (demo)', { tag: ['@demo', '@cockpit'] }, () => {
  test.beforeEach(async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await js(page, `(openAgent(dfull('pixel-notes'),{cmd:'claude',w:800,h:560}).el.classList.add('e2e-tk'),clearTimeout(${A}.wkT),1)`);
    await js(page, `(t=>{window.__sent=[];t.sess.write=d=>{window.__sent.push(d)};})(${A})`);
  });

  test('the answer box keeps its text and the focus while Claude works on its own, then sends it all', async ({ preview }) => {
    const { page } = preview;
    await js(page, ask);
    const tray = page.locator('.e2e-tk .ck-tray');
    const note = tray.locator('[data-ck-note]');
    await expect(tray).toHaveClass(/\bon\b/);
    await note.click();
    await typeText(page, 'a long answer');
    await js(page, `(document.activeElement.__mine=true,window.__out=0,${A}.ckTray.addEventListener('focusout',()=>window.__out++,true))`);

    await js(page, agentDone);
    await expect.poll(() => js(page, `${A}.ag.st`)).toBe('working');
    // two frames: the repaint has run
    await js(page, `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    expect(await js(page, `document.activeElement.__mine===true`)).toBe(true);
    expect(await js(page, `window.__out`)).toBe(0);
    await expect(tray).toHaveClass(/\bon\b/);
    await expect(note).toHaveValue('a long answer');
    // typing goes on in the same box
    await typeText(page, ' that goes on');

    await js(page, turnEnds);
    await expect.poll(() => js(page, `${A}.ag.st`)).toBe('waiting');
    await js(page, `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    expect(await js(page, `document.activeElement.__mine===true`)).toBe(true);
    expect(await js(page, `window.__out`)).toBe(0);
    await expect(note).toHaveValue('a long answer that goes on');
    expect(await js(page, `window.__sent`)).toEqual([]);

    await note.press('Enter');
    await expect.poll(() => js(page, `window.__sent`)).toEqual(['a long answer that goes on', '\r']);
    // sent: the next question starts with an empty box
    await js(page, `(t=>{t.ag.quietUntil=0;t.wkDone='';wkSet(t,{...t.wk,waiting:[]});})(${A})`);
    await js(page, ask);
    await expect(tray.locator('[data-ck-note]')).toHaveValue('');
    expect(preview.consoleErrors).toEqual([]);
  });

  test('away from the box, the tray hides for the turn and the text is still there when the question is back', async ({ preview }) => {
    const { page } = preview;
    await js(page, ask);
    const tray = page.locator('.e2e-tk .ck-tray');
    const note = tray.locator('[data-ck-note]');
    await note.fill('typed before I looked away');
    await js(page, `${A}.term.focus()`);
    await js(page, agentDone);
    await expect(tray).not.toHaveClass(/\bon\b/);
    await js(page, turnEnds);
    await expect(tray).toHaveClass(/\bon\b/);
    await expect(note).toHaveValue('typed before I looked away');
    expect(await js(page, `window.__sent`)).toEqual([]);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('typing in the terminal: the finish keeps the focus there and writes nothing to Claude', async ({ preview }) => {
    const { page } = preview;
    await js(page, `(t=>{t.state='idle';t.ag.seen=true;t.ag.worked=true;t.wk.ts=Date.now();${SCREEN('idle')};ckScan(t);t.term.focus();})(${A})`);
    await typeText(page, 'my draft');
    await expect.poll(() => js(page, `window.__sent.join('')`)).toBe('my draft');
    await js(page, `(window.__sent=[],window.__out=0,document.activeElement.__mine=true,document.addEventListener('focusout',()=>window.__out++,true))`);
    // the agent finishes with its celebration, Claude works, then the Stop hook says done (the finish note at once)
    await js(page, `(t=>{wkSet(t,{...t.wk,agents:t.wk.agents.slice(1),ended:[{id:'1',ok:true}]});t.state='busy';${SCREEN('working')};ckScan(t);})(${A})`);
    await expect.poll(() => js(page, `${A}.ag.st`)).toBe('working');
    await js(page, `(t=>{t.state='idle';${SCREEN('idle')};CK.hooks.set(t.aid,{event:'Stop',ts:Date.now()+1000});ckScan(t);})(${A})`);
    await expect.poll(() => js(page, `${A}.ag.st`)).toBe('done');
    // the celebration has played out
    await expect.poll(() => js(page, `${A}.wkX?.children.length??0`), { timeout: 8000 }).toBe(0);
    expect(await js(page, `document.activeElement.__mine===true`)).toBe(true);
    expect(await js(page, `window.__out`)).toBe(0);
    expect(await js(page, `window.__sent`)).toEqual([]);
    expect(preview.consoleErrors).toEqual([]);
  });
});
