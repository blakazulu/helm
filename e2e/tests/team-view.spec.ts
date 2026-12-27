import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The tree of a team with several builders (round 95 A, part 3244) in the demo, which plays a made-up run (ttDemo): its rows, the
 * question over it, the one window beside it, the narrow and the folded group, and the end with its popup (part 3245). What the rows and questions say is
 * decided in TMR (e2e/team-rules.test.mjs). The same view with the real engine: team-tree.spec.ts.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const row = (page: Page, name: string) => page.locator('.tt-tree .ag').filter({ has: page.locator('b', { hasText: name }) });

/** the run up to builder 2's question; answered, it goes on to the end */
async function toQuestion(page: Page) {
  await js(page, `(TT_DEMO_MS=150,document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),
    teamStart(DEMO_TOP+'/pixel-notes','A login that holds',{manager:'claude',builder:'claude',reviewer:'claude'},0,'',null,{lim:{builders:2,reviewers:1,all:6}}).then(()=>1))`);
  await expect(page.locator('.tt-ask')).toHaveCount(1, { timeout: 20_000 });
  await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
}
const over = async (page: Page) => {
  await js(page, 'Promise.resolve(TT&&ttClose()).then(()=>(TT_DEMO_MS=3200,1))');
  await expect(page.locator('.tmg')).toHaveCount(0);
};

/** f with Nova's clock standing still: a click in it is in the first moment of what was drawn in it */
async function still(page: Page, f: () => Promise<void>) {
  await js(page, '(globalThis.__now=Date.now,(t=>{Date.now=()=>t;})(Date.now()),1)');
  try {
    await f();
  } finally {
    await js(page, '(Date.now=__now,1)');
  }
}
const drawn = (page: Page) => js(page, 'new Promise(r=>{ttPaint();requestAnimationFrame(()=>requestAnimationFrame(()=>r(1)));})');
const settle = async (page: Page) => page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
/** the run to its end, where the popup comes */
async function toEnd(page: Page) {
  await page.locator('.tt-ask').getByRole('button', { name: 'A table' }).click();
  await expect(page.locator('.tmg.ttg')).toHaveClass(/\bmet\b/, { timeout: 20_000 });
  await expect(page.locator('.tt-pop')).toBeVisible();
  await settle(page);
}
const stay = async (page: Page) => {
  await page.locator('.tt-pop').getByRole('button', { name: 'Stay, I will say later' }).click();
  await expect(page.locator('.tt-pop')).toBeHidden();
};

test.describe('The tree of a team (demo)', { tag: ['@demo', '@agents', '@board'] }, () => {
  // a draw that throws shows only as an error of the page
  test.afterEach(({ preview }) => { expect(preview.consoleErrors).toEqual([]); });

  test('a run: the tree, a question that is answered once, and the end', async ({ preview }) => {
    const { page } = preview;
    const size = page.viewportSize()!;
    try {
      // a board wide enough for the orchestrator's own window beside the tree (TT_WIDE); at 1280 it is a row of the tree
      await page.setViewportSize({ width: 1600, height: 900 });
      await toQuestion(page);
      const g = page.locator('.tmg.ttg'), ask = page.locator('.tt-ask');
      await expect(g).toHaveClass(/\bneed\b/);
      await expect(ask).toContainText('Builder 2 waits for you. Should the history be a table or a timeline?');
      await expect(ask.getByRole('button')).toHaveText(['A table', 'A timeline', 'Write an answer']);
      await expect(row(page, 'Builder 2').locator('.st')).toHaveText('Waits for you');
      // the strip of a window at work is the cockpit's own
      const strip = () => js<(string | null)[]>(page, "(e=>[e.className,getComputedStyle(e.firstChild).letterSpacing,e.firstChild.dataset.tip??null])(TT.agents[0].t.el.querySelector('.ck-st .r1'))");
      expect(await strip()).toEqual(['r1', expect.not.stringMatching(/^(0px|normal)$/), null]);
      // the one who asks is beside the tree by itself; the user picks another one, and the one window changes
      const shown = () => js<string>(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).map(a=>a.id).join()');
      await expect.poll(shown).toBe('o,b2');
      await row(page, 'Builder 1').click();
      await expect.poll(shown).not.toContain('b2');
      await expect(row(page, 'Builder 1')).toHaveAttribute('aria-pressed', 'true');
      // a click made by a script answers nothing; a double click answers once
      await ask.getByRole('button', { name: 'A table' }).evaluate((b) => (b as HTMLElement).click());
      await expect(ask).toHaveCount(1);
      await ask.getByRole('button', { name: 'A table' }).dblclick();
      await expect(ask).toHaveCount(0);
      await expect(g).toHaveClass(/\bmet\b/, { timeout: 20_000 });
      await expect(g.locator('.tm-num')).toHaveText('Goal reached, waiting for your next goal');
      await expect(row(page, 'Result')).toHaveAttribute('aria-pressed', 'true');
      await expect(g.locator('.tm-read')).toContainText('not committed');
      await expect(g.locator('.tm-acts button')).toHaveText(['See changes', 'Fold']);
      await expect(row(page, 'Orchestrator')).toHaveCount(0);
      await expect(page.locator('.tt-pop')).toBeVisible();
      // only now the strip of its window makes place for the long word, and says all of it in a tip
      expect(await strip()).toEqual(['r1 tt-long', 'normal', 'Waiting for your next goal']);
    } finally {
      await page.setViewportSize(size);
      await over(page);
    }
  });

  test('with the keyboard, in the user\'s own words', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const own = page.locator('.tt-ask [data-g=own]'), field = page.locator('.tt-own');
      await own.focus();
      await page.keyboard.press('Enter');
      await expect(field).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(field).toBeHidden();
      await expect(own).toBeFocused();
      await page.keyboard.press('Enter');
      await page.keyboard.type('A table, newest first');
      await page.keyboard.press('Enter');
      await expect(page.locator('.tt-ask')).toHaveCount(0);
      // the keys go to the chosen row, and from there into its window
      await expect(row(page, 'Builder 2')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect.poll(() => js(page, "document.activeElement.closest('.tile')===TT.agents.find(a=>a.id==='b2').t.el")).toBe(true);
    } finally {
      await over(page);
    }
  });

  test('a question that changed takes no click at first, and what is typed stays', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const ask = page.locator('.tt-ask');
      await ask.getByRole('button', { name: 'Write an answer' }).click();
      await page.keyboard.type('newest first');
      await expect(ask).toContainText('A choice above sends these words too.');
      await still(page, async () => {
        await js(page, "(TT.asks.find(q=>q.st==='open').choices=['A map','A table','A timeline'],1)");
        await drawn(page);
        await ask.getByRole('button', { name: 'A map' }).click();
        await expect(ask).toHaveCount(1);
        await expect(page.locator('.tt-own')).toHaveValue('newest first');
        await expect(page.locator('.tt-own')).toBeVisible();
      });
      await settle(page);
      await ask.getByRole('button', { name: 'A map' }).click();
      await expect(ask).toHaveCount(0);
    } finally {
      await over(page);
    }
  });

  test('an agent that does nothing is named, and a group made lower keeps everything inside', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const look = page.locator('.tt-ask').filter({ hasText: 'The orchestrator needs you.' });
      await js(page, '(TT.agents[0].looked=1,ttPaint(),1)');
      await expect(look.getByRole('button')).toHaveText(['Go to its window']);
      await js(page, '(TT.agents[0].looked=false,ttPaint(),1)');
      await expect(look).toHaveCount(0);
      await js(page, "(TT.asks.find(q=>q.st==='open').text='A long question. '.repeat(60),1)");
      await drawn(page);
      const out = () => js<string[]>(page, `(b=>['.tt-calls','.tt-tree','.tm-read','.tile.ttw:not(.mz)'].filter(s=>[...document.querySelectorAll(s)].some(e=>e.getBoundingClientRect().bottom>b+1)))(TT.el.getBoundingClientRect().bottom)`);
      for (const h of [600, 'TM_LOW']) {
        await js(page, `(TT.rect.h=${h},teamFit(),1)`);
        expect(await out(), String(h)).toEqual([]);
      }
    } finally {
      await over(page);
    }
  });

  test('Push and Not now take only a real click that was aimed at them', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await toEnd(page);
      await stay(page);
      await js(page, '(globalThis.__push=ttPush,globalThis.__got=[],ttPush=y=>{__got.push(y);},1)');
      const read = page.locator('.tm-read'), got = () => js(page, '__got.join()');
      await still(page, async () => {
        await js(page, "(TT.ship={st:'ask',n:1,msg:'Limit logins',files:[],branch:'main',top:TT.cwd},1)");
        await drawn(page);
        await read.getByRole('button', { name: 'Push' }).click();
        expect(await got()).toBe('');
      });
      await settle(page);
      await read.getByRole('button', { name: 'Push' }).evaluate((b) => (b as HTMLElement).click());
      expect(await got()).toBe('');
      await read.getByRole('button', { name: 'Not now' }).click();
      await read.getByRole('button', { name: 'Push' }).click();
      expect(await got()).toBe('false,true');
    } finally {
      await js(page, '(globalThis.__push&&(ttPush=__push),1)');
      await over(page);
    }
  });

  test('the goal is met: the popup in dark and light, everything in reach, Stay, What is next, and Send', async ({ preview }) => {
    const { page } = preview;
    const size = page.viewportSize()!;
    try {
      await toQuestion(page);
      await toEnd(page);
      const pop = page.getByRole('dialog', { name: 'The goal is met' }), field = pop.getByRole('textbox', { name: 'What is next?' }), send = pop.getByRole('button', { name: 'Send to the team' });
      await expect(pop).toContainText(/Login stops after 5 tries[^]*In your project[^]*src\/auth\/limit\.ts[^]*Not committed\.[^]*Time[^]*2 builders[^]*Nothing is pushed\./);
      expect(await js(page, "!!document.activeElement.closest('.tt-pop')")).toBe(false);
      await expect(send).toBeDisabled();
      // each word on its ground, and the ring is there
      for (const mode of ['dark', 'light']) {
        await js(page, `(SET.mode='${mode}',applySettings(),1)`);
        for (const e of [pop.locator('h3'), pop.locator('.tt-sum'), pop.locator('.tt-put li').first(), field]) {
          const n = await e.evaluate((el) => getComputedStyle(el).color.match(/[\d.]+/g)!.slice(0, 3).map(Number));
          expect(n.every((c) => (mode === 'light' ? c < 110 : c > 200)), mode + n).toBe(true);
        }
      }
      await js(page, "(SET.mode='dark',applySettings(),1)");
      // every button and the field can be reached in the group, also when it is narrow or low
      const out = () => js<string[]>(page, "(g=>[...TT.pop.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.left<g.left||r.right>g.right||r.top<g.top||r.bottom>g.bottom||h!==b&&!b.disabled}).map(b=>b.textContent))(TT.el.getBoundingClientRect())");
      expect(await out()).toEqual([]);
      await js(page, '(TT.rect.h=TM_LOW,teamFit(),1)');
      await page.waitForTimeout(400);
      expect(await out()).toEqual([]);
      await field.scrollIntoViewIfNeeded();
      await expect(field).toBeInViewport();
      await page.setViewportSize({ width: 640, height: 900 });
      await expect.poll(out).toEqual([]);
      await expect(pop).toHaveClass(/\bslim\b/);
      await page.setViewportSize(size);
      await js(page, '(TT.rect.h=600,teamFit(),1)');
      await settle(page);
      // Stay keeps the orchestrator, the tree and the result; the button there brings back what was typed. Enter is a new line
      await field.click();
      await page.keyboard.type('Add a search');
      await page.keyboard.press('Enter');
      await page.keyboard.type('and a filter');
      await stay(page);
      const again = page.locator('.tm-read').getByRole('button', { name: 'What is next?' });
      await expect(again).toBeFocused();
      expect(await js(page, 'TT.agents.filter(a=>a.t).map(a=>a.id).join()')).toBe('o');
      await again.click();
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('Add a search\nand a filter');
      // Esc is Stay
      await settle(page);
      await page.keyboard.press('Escape');
      await expect(pop).toBeHidden();
      await again.click();
      await settle(page);
      // two presses of Enter on the team in the bar of windows: the keys go to the field, and nothing is closed
      await page.locator('.strip .tm-sb').focus();
      await page.keyboard.press('Enter');
      await expect(field).toBeFocused();
      await page.waitForTimeout(200);
      await page.keyboard.press('Enter');
      await expect(pop).toBeVisible();
      await expect(field).toHaveValue(/Add a search\s+and a filter/);
      // Tab and Enter after typing land on Close: it asks first, over the popup, and No keeps the popup and the text
      await settle(page);
      await field.focus();
      await page.keyboard.press('Tab');
      await expect(pop.getByRole('button', { name: 'Close the team' })).toBeFocused();
      await page.keyboard.press('Enter');
      const sure = page.getByRole('alertdialog', { name: 'Close the team?' }), keep = sure.getByRole('button', { name: 'Keep it' });
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(sure).toHaveCount(0);
      await expect(pop).toBeVisible();
      await expect(field).toHaveValue(/Add a search\s+and a filter/);
      // in the flat look its ground is that of Nova's questions
      const look = await js<string>(page, 'SET.look');
      await js(page, "(SET.look='flat',applySettings(),1)");
      expect(await js(page, "(()=>{const d=document.createElement('div');d.className='dlg';document.body.append(d);const c=e=>getComputedStyle(e).backgroundColor,l=[c(d)===c(TT.pop.querySelector('.tt-card'))];d.remove();return l[0];})()")).toBe(true);
      await js(page, `(SET.look='${look}',applySettings(),1)`);
      // another text size moves the buttons: they wait again
      const text = await js<number>(page, 'SET.size');
      await settle(page);
      await js(page, `(setSize(${text}+1),1)`);
      await expect.poll(() => js<boolean>(page, 'Date.now()-TT.popAt<TT_TWICE')).toBe(true);
      await js(page, `(setSize(${text}),1)`);
      await settle(page);
      const o = await js<number>(page, '(globalThis.__o=TT.agents[0].t,1)');
      expect(o).toBe(1);
      await send.dblclick();
      await expect(page.locator('.tt-pop')).toHaveCount(0);
      await expect(page.locator('.tt-goal')).toHaveText(/Add a search\s+and a filter/);
      expect(await js(page, 'TT.agents[0].t===__o&&TT.st')).toBe('run');
      // the made-up run plays again
      await expect(page.locator('.tt-ask')).toHaveCount(1, { timeout: 20_000 });
      await settle(page);
      await toEnd(page);
      await expect(field).toHaveValue('');
    } finally {
      await js(page, "(SET.mode='dark',applySettings(),1)");
      await page.setViewportSize(size);
      await over(page);
    }
  });

  test('the ring at the end is drawn once, and with less motion or "Reduce effects" it is simply there', async ({ preview }) => {
    const { page } = preview;
    const ring = () => js<string[]>(page, "[...document.querySelectorAll('.tt-ring *')].map(e=>getComputedStyle(e).animationName+' '+getComputedStyle(e).strokeDashoffset)");
    try {
      await toQuestion(page);
      await toEnd(page);
      await page.waitForTimeout(600);
      expect(await ring()).toEqual(['tt-ring 0px', 'tt-ring 0px']);
      await stay(page);
      await page.locator('.tm-read').getByRole('button', { name: 'What is next?' }).click();
      expect(await ring()).toEqual(['none 0px', 'none 0px']);
      await over(page);
      await js(page, '(SET.lite=true,applySettings(),1)');
      await toQuestion(page);
      await toEnd(page);
      expect(await ring()).toEqual(['none 0px', 'none 0px']);
      await js(page, '(SET.lite=false,applySettings(),1)');
      await over(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await toQuestion(page);
      await toEnd(page);
      expect(await ring()).toEqual(['none 0px', 'none 0px']);
      expect(await js(page, "getComputedStyle(document.querySelector('.tt-card')).scale")).toMatch(/^(1|none)$/);
    } finally {
      await js(page, '(SET.lite=false,applySettings(),1)');
      await page.emulateMedia({ reducedMotion: null });
      await over(page);
    }
  });

  test('Stop ends the run, and the result says that it was stopped', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await page.locator('.tm-acts [data-g=stop]').click();
      await expect(page.locator('.tm-num')).toHaveText(/^Stopped, \d of 2 tasks merged$/);
      await expect(page.locator('.tt-ask')).toHaveCount(0);
      await expect(page.locator('.tmg.ttg')).not.toHaveClass(/\b(met|need)\b/);
      await expect(row(page, 'Result')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.tm-read')).toContainText('Stopped');
      await expect(page.locator('.tm-read')).not.toContainText('Goal reached');
      await expect(page.locator('.tm-acts button').last()).toHaveText('Fold');
    } finally {
      await over(page);
    }
  });

  test('another window on the board never covers the text that takes the place of a window', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      // narrow: no window of the group is left when the text shows
      await expect(row(page, 'Orchestrator')).toBeVisible();
      await js(page, "(globalThis.__w=createTerm({cwd:DEMO_TOP+'/pixel-notes',x:0,y:0}),fillBoard(__w),bringToFront(__w),bringToFront(TT.agents.find(a=>a.id==='b2').t),1)");
      const onTop = () => js(page, "(r=>!!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.tm-read'))(document.querySelector('.tm-read').getBoundingClientRect())");
      await page.locator('.tm-acts [data-g=stop]').click();
      await expect(page.locator('.tm-read')).toContainText('Stopped');
      expect(await js(page, '[!!__w.mz,TT.agents.some(a=>a.t&&!a.t.mz)]')).toEqual([false, false]);
      expect(await onTop()).toBe(true);
      // from there a window of the team comes back, and goes again
      await row(page, 'Orchestrator').click();
      await expect(page.locator('.tm-read')).not.toHaveClass(/\bon\b/);
      await row(page, 'Result').click();
      await expect.poll(onTop).toBe(true);
    } finally {
      await over(page);
    }
  });

  test('narrow, folded and light: everything stays in reach', async ({ preview }) => {
    const { page } = preview;
    const size = page.viewportSize()!;
    try {
      await toQuestion(page);
      // a folded group keeps its question
      await page.locator('.tm-acts [data-g=fold]').click();
      await expect(page.locator('.tm-acts button')).toHaveText(['Pause', 'Stop', 'Open']);
      await expect(page.locator('.tt-ask')).toBeVisible();
      await expect(page.locator('.tt-tree')).toBeHidden();
      await page.locator('.tm-acts [data-g=fold]').click();
      await expect(page.locator('.tt-tree')).toBeVisible();
      // too narrow for three: the orchestrator is a row, and nothing is outside the board
      await page.setViewportSize({ width: 640, height: 900 });
      await expect(row(page, 'Orchestrator')).toBeVisible();
      await expect(page.locator('.tt-goal')).toBeVisible();
      await expect.poll(() => js(page, '(r=>r.x>=0&&r.x+r.w<=board.clientWidth)(teamRect())')).toBe(true);
      await expect.poll(() => js(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).length')).toBe(1);
      // each word on its ground, light too
      await js(page, "(SET.mode='light',applySettings(),1)");
      const dark = await row(page, 'Builder 2').locator('b').evaluate((e) => getComputedStyle(e).color.match(/[\d.]+/g)!.slice(0, 3).map(Number).every((n) => n < 90));
      expect(dark).toBe(true);
    } finally {
      await js(page, "(SET.mode='dark',applySettings(),1)");
      await page.setViewportSize(size);
      await over(page);
    }
  });
});
