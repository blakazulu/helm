import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';
import { claudePrint } from '../fixtures/claude-print';

/**
 * Status of a team with several builders (round 107 A, part 3247): the button in the team's bar and the panel beside the plan. In the demo
 * with its made-up run, facts and summary; in the app with a session file and a stand-in for Claude Code. What the panel says is decided in
 * TMR (e2e/team-rules.test.mjs), and that one summary runs at a time is tested in e2e/team-engine.test.mjs too.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const settle = async (page: Page) => page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
/** the run up to builder 2's question, where it stands still */
async function toQuestion(page: Page) {
  await js(page, `(TT_DEMO_MS=150,document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),
    teamStart(DEMO_TOP+'/pixel-notes','A login that holds',{manager:'claude',builder:'claude',reviewer:'claude'},0,'',null,{lim:{builders:2,reviewers:1,all:6}}).then(()=>1))`);
  await expect(page.locator('.tt-need')).toBeVisible({ timeout: 20_000 });
  await settle(page);
}
const over = async (page: Page) => {
  await js(page, 'Promise.resolve(TT&&ttClose()).then(()=>(TT_DEMO_MS=3200,TT_STA_MS=1500,1))');
  await expect(page.locator('.tmg')).toHaveCount(0);
};
const button = (page: Page) => page.locator('.tm-acts [data-g=status]');
const panel = (page: Page) => page.locator('.st-wrap');
const open = async (page: Page) => {
  await button(page).click();
  await expect(panel(page)).toBeVisible();
};
/** `ttStaSum` replaced by `f`, until `back` */
const summaries = (page: Page, f: string) => js(page, `(globalThis.__sum??=ttStaSum,globalThis.__n=0,ttStaSum=${f},1)`);
const back = (page: Page) => js(page, '(globalThis.__sum&&(ttStaSum=__sum,__sum=undefined),1)');
const SAY = "(x=>({done:x+' done',now:x+' now',left:x+' left',finish:x+' finish'}))";
/** two rectangles of the page, from `f` */
const place = (page: Page, f: string) => js<boolean>(page, `(${f})(s=>document.querySelector(s).getBoundingClientRect())`);

test.describe('Status of a team (demo)', { tag: ['@demo', '@agents', '@board'] }, () => {
  test.beforeEach(async ({ preview }) => { await preview.page.setViewportSize({ width: 1440, height: 900 }); });
  // a draw that throws shows only as an error of the page
  test.afterEach(({ preview }) => { expect(preview.consoleErrors).toEqual([]); });

  test('Status is in the bar while the team works and opens the panel beside the plan', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await expect(page.locator('.tm-acts button').first()).toHaveText('Status');
      await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
      await open(page);
      await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
      // measured once it stands: it grows out of the button
      await expect.poll(() => place(page, "r=>r('.tt-map').right<=r('.st-wrap').left")).toBe(true);
      await button(page).click();
      await expect(panel(page)).toHaveCount(0);
      await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
      expect(await place(page, "r=>r('.tmg').right-r('.tt-map').right<8")).toBe(true);
    } finally {
      await over(page);
    }
  });

  test('the button grows into the panel; a key and Reduce effects bring it without that', async ({ preview }) => {
    const { page } = preview;
    // the panel at the very start of its way: the animations of the page stand still there
    const start = () => js<{ grow: boolean; face: number; at: boolean; cut: string }>(page, `(()=>{const el=document.querySelector('.st-wrap'),a=el.getAnimations().find(a=>a.effect.getKeyframes().some(k=>k.clipPath));
      if(!a)return {grow:el.classList.contains('grow'),face:el.querySelectorAll('.st-face').length,at:false,cut:''};
      a.pause();a.currentTime=0;const p=el.getBoundingClientRect(),b=document.querySelector('.tm-acts [data-g=status]').getBoundingClientRect(),cut=getComputedStyle(el).clipPath;a.play();
      return {grow:el.classList.contains('grow'),face:el.querySelectorAll('.st-face').length,at:Math.abs(p.left-b.left)<1.5&&Math.abs(p.top-b.top)<1.5,cut};})()`);
    try {
      await toQuestion(page);
      await open(page);
      const s = await start();
      expect(s).toMatchObject({ grow: true, face: 1, at: true });
      expect(s.cut).toContain('inset(');
      // its parts come in the order they are read
      const when = await js<number[]>(page, "['.st-top','.st-mid>section','.st-last','.st-ft'].map(q=>parseFloat(getComputedStyle(document.querySelector('.st-wrap '+q)).animationDelay))");
      expect(when).toEqual([...when].sort((a, b) => a - b));
      expect(new Set(when).size).toBe(4);
      // all of it is over soon, and nothing of it stays
      await expect(page.locator('.st-face')).toHaveCount(0);
      await expect(panel(page)).not.toHaveClass(/grow/);
      expect(await js(page, "(e=>[getComputedStyle(e).transform,getComputedStyle(e).clipPath,getComputedStyle(e.querySelector('.st-top')).opacity])(document.querySelector('.st-wrap'))")).toEqual(['none', 'none', '1']);
      // closed on its way: nothing is left, and the next one grows again
      await button(page).click();
      await open(page);
      await button(page).click();
      await expect(panel(page)).toHaveCount(0);
      await button(page).focus();
      await page.keyboard.press('Enter');
      await expect(panel(page)).toBeVisible();
      expect(await start()).toMatchObject({ grow: false, face: 0 });
      await button(page).click();
      await js(page, "(document.documentElement.classList.add('lite'),1)");
      await open(page);
      expect(await start()).toMatchObject({ grow: false, face: 0 });
    } finally {
      await js(page, "(document.documentElement.classList.remove('lite'),1)");
      await over(page);
    }
  });

  test('the facts are there at once and the summary comes later', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      // long enough for all that is read before the summary comes
      await js(page, '(TT_STA_MS=8000,1)');
      await open(page);
      await expect(panel(page).locator('.st-read')).toBeVisible();
      await expect(panel(page).locator('.st-ttl')).not.toBeEmpty();
      expect(await panel(page).locator('.st-ag li').count()).toBe(await js<number>(page, 'TT.agents.filter(a=>TMR.live(a)&&a.t).length'));
      await expect(panel(page).locator('.st-by')).toHaveText(/^Checked at \d\d:\d\d\.$/);
      await expect(panel(page).locator('dl.st-sum dt')).toHaveText(['Done', 'Now', 'Left', 'Finish'], { timeout: 20_000 });
      await expect(panel(page).locator('dl.st-sum dd')).toHaveCount(4);
      await expect(panel(page).locator('.st-by')).toContainText('so it can be wrong.');
    } finally {
      await over(page);
    }
  });

  test('a row is amber for the agent that waits for you and the headline says so', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await open(page);
      await expect(panel(page)).toHaveAttribute('data-t', 'need');
      await expect(panel(page).locator('.st-ttl')).toHaveText('Waiting for you');
      await expect(panel(page).locator('li.ask')).toHaveCount(1);
      await expect(panel(page).locator('li.ask')).toContainText(/Builder 2[^]*Asked you a question/);
      const color = (s: string) => panel(page).locator(s).evaluate((e) => getComputedStyle(e).color);
      expect(await color('li.ask time')).not.toBe(await color('li:not(.ask) time >> nth=0'));
    } finally {
      await over(page);
    }
  });

  test('Refresh reads again and an older answer does not win', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      // the first answer comes when the test says so
      await summaries(page, `()=>++__n===1?new Promise(r=>{globalThis.__old=()=>r(${SAY}('OLD'));}):Promise.resolve(${SAY}('NEW'))`);
      await open(page);
      await expect.poll(() => js(page, '__n')).toBe(1);
      const refresh = panel(page).getByRole('button', { name: 'Refresh' });
      await refresh.click();
      // no second summary while one is being written, also in a panel that was closed and opened again
      await panel(page).getByRole('button', { name: 'Close the status' }).click();
      await expect(panel(page)).toHaveCount(0);
      await open(page);
      expect(await js(page, '__n')).toBe(1);
      await expect(panel(page).locator('.st-read')).toBeVisible();
      await js(page, "(globalThis.__saw=[],new MutationObserver(()=>__saw.push(document.querySelector('.st-box')?.textContent)).observe(document.querySelector('.st-box'),{childList:true,subtree:true}),__old(),1)");
      await expect(panel(page).locator('.st-sum')).toContainText('NEW done');
      expect(await js(page, "__n+' '+__saw.some(x=>x.includes('OLD'))")).toBe('2 false');
    } finally {
      await back(page);
      await over(page);
    }
  });

  test('a summary that fails says why and Try again works', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await summaries(page, "(...a)=>++__n===1?Promise.reject(new Error('limit')):__sum(...a)");
      await js(page, '(TT_STA_MS=50,1)');
      await open(page);
      await expect(panel(page).locator('.st-miss')).toContainText('Claude has reached its limit. What Nova sees itself is still right.');
      await panel(page).getByRole('button', { name: 'Try again' }).click();
      await expect(panel(page).locator('dl.st-sum')).toBeVisible();
      await expect(panel(page).locator('.st-miss')).toHaveCount(0);
    } finally {
      await back(page);
      await over(page);
    }
  });

  test('opening leaves the keys where the user types, and Esc in the panel closes it and gives them to Status', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await js(page, "(globalThis.__k=createTerm({cwd:DEMO_TOP+'/pixel-notes',x:0,y:0}),__k.term.focus(),ttFront(),1)");
      const typing = () => js(page, '__k.el.contains(document.activeElement)');
      await expect.poll(typing).toBe(true);
      await open(page);
      expect(await typing()).toBe(true);
      // one in the terminal is meant for the program there
      await page.keyboard.press('Escape');
      await expect(panel(page)).toBeVisible();
      await panel(page).getByRole('button', { name: 'Refresh' }).focus();
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);
      await expect(button(page)).toBeFocused();
    } finally {
      await over(page);
    }
  });

  test('opening an agent over the map closes the panel, and Status brings the plan back', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await js(page, '(TT_DEMO_MS=600000,1)');
      await open(page);
      await page.locator('.tt-need').click();
      await expect(page.locator('.tt-over .tt-ask')).toBeVisible();
      await expect(panel(page)).toHaveCount(0);
      await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
      await open(page);
      await expect(page.locator('.tt-over')).toBeHidden();
      // folded, there is no place for it
      await page.locator('.tm-acts [data-g=fold]').click();
      await expect(panel(page)).toHaveCount(0);
      await expect(button(page)).toHaveCount(0);
    } finally {
      await over(page);
    }
  });

  test('the panel sits above the popup', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await open(page);
      await expect.poll(() => place(page, "r=>r('.st-wrap').bottom<=r('.tt-need').top&&r('.st-wrap').top>=r('.tm-bar').bottom")).toBe(true);
    } finally {
      await over(page);
    }
  });

  test('in a narrow group the panel lies over the map', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await js(page, '(TT.rect.w=800,teamFit(),1)');
      const width = () => js<number>(page, "document.querySelector('.tt-map').offsetWidth");
      await expect.poll(width).toBe(796);
      await open(page);
      expect(await width()).toBe(796);
      // the panel slides in from the right: measured once it stands
      await expect.poll(() => place(page, "r=>r('.st-wrap').left>r('.tmg').left&&r('.st-wrap').right<r('.tmg').right")).toBe(true);
      expect(await js(page, "(r=>!!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2).closest('.st-wrap'))(document.querySelector('.st-wrap').getBoundingClientRect())")).toBe(true);
    } finally {
      await over(page);
    }
  });

  test('Status is gone when the goal is met', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await page.locator('.tt-need').click();
      await settle(page);
      await js(page, '(TT_DEMO_MS=1000,1)');
      await page.locator('.tt-ask').getByRole('button', { name: 'A table' }).click();
      await open(page);
      await expect(page.locator('.tmg.ttg')).toHaveClass(/\bmet\b/, { timeout: 30_000 });
      await expect(panel(page)).toHaveCount(0);
      await expect(button(page)).toHaveCount(0);
    } finally {
      await over(page);
    }
  });

  test('nothing of it is stored or logged', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await js(page, '(TT_DEMO_MS=600000,TT_STA_MS=50,1)');
      await summaries(page, `async()=>${SAY}('SECRETWORD')`);
      const kept = () => js<string>(page, 'JSON.stringify(Object.entries(localStorage).sort())'), before = await kept();
      await open(page);
      await expect(panel(page).locator('.st-sum')).toContainText('SECRETWORD now');
      expect(await kept()).toBe(before);
      const logged = await js<{ msg: string; data: object }[]>(page, "log.entries().filter(e=>/^team (status|summary)$/.test(e.msg)).map(e=>({msg:e.msg,data:e.data}))");
      expect(logged).toEqual([
        { msg: 'team status', data: { agents: expect.any(Number), read: expect.any(Number), ms: expect.any(Number) } },
        { msg: 'team summary', data: { ok: true, why: '', ms: expect.any(Number) } },
      ]);
      expect(await js<string>(page, 'log.text()')).not.toContain('SECRETWORD');
      await button(page).click();
      expect(await js(page, 'TT.sta')).toBeNull();
    } finally {
      await back(page);
      await over(page);
    }
  });

  test("a press that is not the user's does nothing", async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const script = (s: string) => page.locator(s).evaluate((b) => (b as HTMLElement).click());
      await script('.tm-acts [data-g=status]');
      await expect(panel(page)).toHaveCount(0);
      await open(page);
      await expect(panel(page).locator('.st-sum')).toBeVisible();
      const seq = await js<number>(page, 'TT.sta.seq');
      for (const s of ['.st-ft [data-g=stagain]', '.st-x', '.tm-acts [data-g=status]']) await script(s);
      await expect(panel(page)).toBeVisible();
      expect(await js(page, 'TT.sta.seq')).toBe(seq);
      // Nova AI is told so, and reads nothing of what it says
      expect(await js<string[]>(page, "['status','stagain','stshut'].map(g=>NOVA_PRESS_NEVER.find(e=>e.sel&&TT.el.querySelector('[data-g='+g+']').matches(e.sel))?.why)")).toEqual(Array(3).fill("Only you ask for the team's status: click it yourself."));
      expect(await js(page, "!!TT.el.querySelector('.st-ft button').closest(SEE_QUIET)")).toBe(true);
    } finally {
      await over(page);
    }
  });
});

test.describe('Status of a team (app)', { tag: ['@app', '@agents', '@board'] }, () => {
  test('it reads the session file, and shows the four sentences that Claude Code printed', async ({ app, sandbox }) => {
    const { page } = app, SID = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    const dir = path.join(sandbox, 'status-team'), projects = path.join(sandbox, '.claude', 'projects', 'status-team');
    const four = { done: 'The look is picked.', now: 'The film is cut.', left: 'The checks.', finish: 'Nobody gave a time.' };
    const claude = claudePrint(sandbox, four);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(projects, { recursive: true });
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a one\n');
    const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
    git('init', '--quiet', '--initial-branch=main');
    for (const [k, v] of [['user.name', 'Nova E2E'], ['user.email', 'e2e@nova.invalid'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) git('config', k, v);
    git('add', '-A');
    git('commit', '--quiet', '--no-verify', '-m', 'first');
    fs.writeFileSync(path.join(projects, SID + '.jsonl'), JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: 'WORDSOFTHEAGENT' }] } }) + '\n');
    // the orchestrator's window starts no real program, and what the PC has free decides nothing
    await js(page, "(globalThis.__k=[aiLook,AIC.info,aiCmd,desktop.nova.teamMem],desktop.nova.teamMem=async l=>({free:21*2**30,used:l.map(()=>0)}),aiLook=async()=>{},AIC.info={claude:{path:'claude',onPath:true},codex:{path:'',onPath:false},open:{path:''}},aiCmd=()=>'echo x',1)");
    try {
      await js(page, `(addRepo(${JSON.stringify(dir)}),teamStart(${JSON.stringify(dir)},'All parts are done',{manager:'claude',builder:'claude',reviewer:'claude'},0,'type a.txt',null,{lim:{builders:1,reviewers:1,all:4}}).then(()=>1))`);
      await expect.poll(() => js(page, "TT?.agents[0]?.t?.kind"), { timeout: 60_000 }).toBe('agent');
      // a plan whose one task is done, so nobody else opens, and the session that the file is of
      await js(page, `((a)=>{TT.tasks=[{by:'',round:0,fails:0,twice:0,id:'1',title:'Pick the look',task:'The text of it',files:['a.txt'],needs:[],st:'done'}];a.sid=a.t.sid='${SID}';ttPaint();return 1;})(TT.agents[0])`);
      await open(page);
      await expect(panel(page).locator('.st-sum dd')).toHaveText(Object.values(four), { timeout: 60_000 });
      await expect(panel(page).locator('.st-ag li')).toHaveCount(1);
      await expect(panel(page).locator('.st-ag li')).toContainText(/Orchestrator[^]*just now/);
      // the titles and states of the plan, and the agent's words, through its standard input
      expect(claude.given()).toMatch(/1\. Pick the look: Merged[^]*WORDSOFTHEAGENT/);
      const text = () => logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('');
      await expect.poll(text).toMatch(/team status.*agents=1.*read=1/);
      await expect.poll(text).toMatch(/team summary.*ok=true/);
      for (const no of ['WORDSOFTHEAGENT', SID, four.now]) expect(text()).not.toContain(no);
    } finally {
      await js(page, 'Promise.resolve(TT&&ttClose()).then(()=>1)');
      await js(page, "([aiLook,AIC.info,aiCmd,desktop.nova.teamMem]=__k,1)");
      claude.remove();
      fs.rmSync(projects, { recursive: true, force: true });
    }
  });
});
