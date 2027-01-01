import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The plan of a team with several builders as a map (round 103 C, part 3244) in the demo, which plays a made-up run (ttDemo): its cards
 * and lines, the popup for what needs the user and the agent that it opens, the window of the orchestrator, the narrow and the folded group, and the end with its card (part 3245). What the cards and questions say is
 * decided in TMR (e2e/team-rules.test.mjs). The same view with the real engine: team-tree.spec.ts.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const card = (page: Page, title: string) => page.locator('.tt-task').filter({ has: page.locator('b', { hasText: title }) });
/** the windows of the team that show */
const shown = (page: Page) => js<string>(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).map(a=>a.id).join()');
/** a longer plan in place of the made-up one: six tasks in four columns, with one line that passes a column. The run waits for its question meanwhile */
const PLAN = `((a,b)=>{const mk=(id,title,needs,st)=>({by:'',round:0,fails:0,twice:0,id,title,task:'The text of '+title,files:['f'+id],needs,st});
  TT.tasks=[mk('0','Choose the look',[],'done'),Object.assign(a,{needs:['0']}),Object.assign(b,{needs:['0']}),mk('3','Build the page',['0'],'done'),mk('4','Edit the film',['1','2'],'next'),mk('5','Check it all',['3','4'],'next')];return 1;})(...TT.tasks)`;
/** the cards by column, the lines with their looks, and what TMR.map says of both */
const MAP = `[...TT.el.querySelectorAll('.tt-col')].map(c=>[...c.children].map(e=>e.dataset.id).join()).join('|')+' '+[...TT.el.querySelectorAll('.tt-lines path')].map(p=>p.getAttribute('class')).sort().join()`;
const WANT = `(m=>m.cols.map(c=>c.map(x=>x.id).join()).join('|')+' '+m.lines.map(l=>l.st).sort().join())(TMR.map(TT))`;

/** the run up to builder 2's question; answered, it goes on to the end */
async function toQuestion(page: Page) {
  await js(page, `(TT_DEMO_MS=150,document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),
    teamStart(DEMO_TOP+'/pixel-notes','A login that holds',{manager:'claude',builder:'claude',reviewer:'claude'},0,'',null,{lim:{builders:2,reviewers:1,all:6}}).then(()=>1))`);
  await expect(page.locator('.tt-need')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
}
/** a click on the popup: the agent with its question, whose buttons take a click now */
async function openAsk(page: Page) {
  await page.locator('.tt-need').click();
  await expect(page.locator('.tt-over .tt-ask')).toBeVisible();
  await settle(page);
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
/** the run to its end, where the card comes */
async function toEnd(page: Page) {
  await openAsk(page);
  await page.locator('.tt-ask').getByRole('button', { name: 'A table' }).click();
  await expect(page.locator('.tmg.ttg')).toHaveClass(/\bmet\b/, { timeout: 20_000 });
  await expect(page.locator('.tt-pop')).toBeVisible();
  await settle(page);
}
/** the card's button while the orchestrator's window is there: the card goes to its line, the orchestrator's chat shows over the map, and the keys are in its terminal */
const stay = async (page: Page) => {
  await page.locator('.tt-pop').getByRole('button', { name: 'Back to the orchestrator' }).click();
  await expect(page.locator('.tt-pop')).toBeHidden();
  await expect(page.locator('.tt-off')).toHaveText(/Goal reached\s*What is next\?/);
  expect(await shown(page)).toBe('o');
  await expect.poll(() => js(page, "!!document.activeElement.closest('.tile.ttw:not(.mz) .xterm')")).toBe(true);
};

test.describe('The map of a team (demo)', { tag: ['@demo', '@agents', '@board'] }, () => {
  // a draw that throws shows only as an error of the page
  test.afterEach(({ preview }) => { expect(preview.consoleErrors).toEqual([]); });

  test('a run: the map, one popup that opens the agent with its question, an answer once, and the end', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const g = page.locator('.tmg.ttg'), need = g.getByRole('button', { name: 'Builder 2 waits for you. Answer' }), ask = page.locator('.tt-over .tt-ask'), two = card(page, 'Login history page');
      await expect(g).toHaveClass(/\bneed\b/);
      await expect(need).toContainText(/Builder 2 waits for you\.\s*Should the history be a table or a timeline\?/);
      await expect(ask).toHaveCount(0);
      await expect(two).toHaveClass(/\bneed\b/);
      await expect(two.locator('.st')).toHaveText('Waits for you');
      await expect(two.locator('.now')).toHaveText('Builder 2 waits for you');
      // the strip of a window at work is the cockpit's own
      const strip = () => js<(string | null)[]>(page, "(e=>[e.className,getComputedStyle(e.firstChild).letterSpacing,e.firstChild.dataset.tip??null])(TT.agents[0].t.el.querySelector('.ck-st .r1'))");
      expect(await strip()).toEqual(['r1', expect.not.stringMatching(/^(0px|normal)$/), null]);
      // no window comes by itself, not for a question either, and a click on a card opens none
      expect(await js(page, 'tiles.filter(t=>t.tm&&!t.mz).length')).toBe(0);
      await two.click();
      expect(await shown(page)).toBe('');
      // under the map, inside the group. A click brings the one window of that agent, between its name and its question
      expect(await js(page, "(r=>r('.tt-map').bottom<=r('.tt-need').top+1&&r('.tt-need').bottom<r('.tmg').bottom)(s=>document.querySelector(s).getBoundingClientRect())")).toBe(true);
      await need.click();
      await expect(need).toBeHidden();
      expect(await shown(page)).toBe('b2');
      await expect(page.locator('.tt-oh')).toContainText(/Builder 2\s*Login history page\s*Back to the plan/);
      await expect(ask).toContainText('Should the history be a table or a timeline?');
      await expect(ask.locator('[data-g=tta] span')).toHaveText(['A table', 'A timeline']);
      await expect(ask.getByRole('textbox', { name: 'Your answer' })).toBeVisible();
      await expect(ask).toBeFocused();
      await expect.poll(() => js(page, "(r=>{const w=r('.tile.ttw:not(.mz)');return w.top>=r('.tt-oh').bottom-1&&w.bottom<=r('.tt-over .tt-ask').top;})(s=>document.querySelector(s).getBoundingClientRect())")).toBe(true);
      await settle(page);
      // a click made by a script answers nothing; a double click answers once, and all of it goes away
      await ask.getByRole('button', { name: 'A table' }).evaluate((b) => (b as HTMLElement).click());
      await expect(ask).toHaveCount(1);
      // the made-up run stands still, so what is on the card can be read
      await js(page, '(TT_DEMO_MS=4000,1)');
      await settle(page);
      await ask.getByRole('button', { name: 'A table' }).dblclick();
      await expect(ask).toHaveCount(0);
      expect(await shown(page)).toBe('');
      await expect(page.locator('.tt-map')).toBeFocused();
      await expect(two.locator('.said')).toHaveText('You said: A table');
      await js(page, '(TT_DEMO_MS=150,1)');
      await expect(g).toHaveClass(/\bmet\b/, { timeout: 20_000 });
      await expect(g.locator('.tm-num')).toHaveText('Goal reached, waiting for your next goal');
      await expect(g.locator('.tt-task.done')).toHaveCount(2);
      await expect(g.locator('.tm-acts button')).toHaveText(['Orchestrator', 'See changes', 'Fold']);
      expect(await shown(page)).toBe('');
      await expect(page.locator('.tt-pop')).toBeVisible();
      // only now the strip of its window makes place for the long word, and says all of it in a tip
      await expect.poll(strip).toEqual(['r1 tt-long', 'normal', 'Waiting for your next goal']);
    } finally {
      await over(page);
    }
  });

  test('the plan as a map: columns, lines, another plan, a narrow group, and every look', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const g = page.locator('.tmg.ttg'), cards = g.locator('.tt-task');
      await expect(cards).toHaveCount(2);
      await expect(g.locator('.tm-acts button')).toHaveText(['Status', 'Orchestrator', 'Pause', 'Stop', 'Fold']);
      await js(page, PLAN);
      await drawn(page);
      await expect(cards).toHaveCount(6);
      const map = await js<string>(page, WANT);
      expect(map).toMatch(/^t:0\|t:1,t:2,t:3\|t:4\|t:5 /);
      await expect.poll(() => js(page, MAP)).toBe(map);
      await expect(card(page, 'Edit the film').locator('.st')).toHaveText(/^Waits for task/);
      // a list without buttons or tab stops, each item in words
      await expect(g.getByRole('list', { name: 'The plan' }).getByRole('listitem')).toHaveCount(6);
      expect(await js(page, "TT.el.querySelectorAll('.tt-map :is(button,a,[tabindex])').length")).toBe(0);
      await expect(card(page, 'Login history page')).toHaveAttribute('aria-label', 'Login history page. Waits for you. Step 1 of 4: build. Builder 2 waits for you');
      // the line that passes a column runs under the cards of that column
      await expect.poll(() => js(page, "(l=>Math.max(...l.map(p=>{const b=p.getBBox();return b.y+b.height;}))>Math.max(...[...TT.cards.values()].map(x=>x.el.offsetTop+x.el.offsetHeight)))([...TT.el.querySelectorAll('.tt-lines path')])")).toBe(true);
      // another plan with one task less: its card and its lines go, and the others stay the same elements
      await js(page, "(globalThis.__c=TT.cards.get('t:4').el,TT.tasks=TT.tasks.filter(t=>t.id!=='5'),1)");
      await drawn(page);
      await expect(cards).toHaveCount(5);
      await expect(card(page, 'Check it all')).toHaveCount(0);
      await expect.poll(() => js(page, MAP)).toBe(await js<string>(page, WANT));
      expect(await js(page, "__c===TT.cards.get('t:4').el&&__c.isConnected")).toBe(true);
      // a group of 700 px: the buttons stay in it, and the map scrolls
      await js(page, '(TT.rect.w=700,TT.tasks.push({...TT.tasks[0],id:"5",title:"Check it all",needs:["4"],st:"next"}),teamFit(),1)');
      await drawn(page);
      expect(await js(page, "(r=>[...TT.el.querySelectorAll('.tm-acts button')].every(b=>{const x=b.getBoundingClientRect();return x.left>=r.left&&x.right<=r.right;}))(TT.el.getBoundingClientRect())")).toBe(true);
      expect(await js(page, "(m=>m.scrollWidth>m.clientWidth)(TT.el.querySelector('.tt-map'))")).toBe(true);
      // light: each word on its ground. With reduced effects, and with less motion, all is there and nothing moves
      const moving = () => js<number>(page, "TT.el.querySelector('.tt-map').getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===Infinity).length");
      const dark = (light: boolean) => card(page, 'Login history page').locator('b').evaluate((e, light) => getComputedStyle(e).color.match(/[\d.]+/g)!.slice(0, 3).map(Number).every((n) => (light ? n < 90 : n > 200)), light);
      expect(await dark(false)).toBe(true);
      expect(await moving()).toBeGreaterThan(0);
      await js(page, "(SET.mode='light',applySettings(),1)");
      expect(await dark(true)).toBe(true);
      await expect(cards).toHaveCount(6);
      await js(page, '(SET.lite=true,applySettings(),1)');
      expect(await moving()).toBe(0);
      await expect(cards.first()).toBeVisible();
      await js(page, '(SET.lite=false,applySettings(),1)');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await moving()).toBe(0);
    } finally {
      await page.emulateMedia({ reducedMotion: null });
      await js(page, "(SET.lite=false,SET.mode='dark',applySettings(),1)");
      await over(page);
    }
  });

  test('Orchestrator brings its window over the map, and puts it away again', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const b = page.locator('.tm-acts [data-g=orch]'), on = (what: string) => js(page, `(r=>!!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('${what}'))(TT.el.querySelector('.tt-map').getBoundingClientRect())`);
      // another window lies under the group: it does not come up when the orchestrator's goes
      await js(page, "(globalThis.__w=createTerm({cwd:DEMO_TOP+'/pixel-notes',x:0,y:0}),fillBoard(__w),bringToFront(__w),teamRaise(),1)");
      await expect(b).toHaveAttribute('aria-pressed', 'false');
      await b.click();
      await expect(b).toHaveAttribute('aria-pressed', 'true');
      expect(await shown(page)).toBe('o');
      await expect.poll(() => on('.tile.ttw')).toBe(true);
      // what needs the user stays in reach under it, and it has no question of its own
      await expect(page.locator('.tt-need')).toBeVisible();
      await expect(page.locator('.tt-ask')).toHaveCount(0);
      expect(await js(page, "(r=>r('.tile.ttw:not(.mz)').bottom<=r('.tt-need').top)(s=>document.querySelector(s).getBoundingClientRect())")).toBe(true);
      // it shrinks into its button
      await b.click();
      expect(await shown(page)).toBe('');
      await expect.poll(() => js(page, "TT.agents[0].t.el.classList.contains('mz')")).toBe(true);
      await expect.poll(() => on('.tt-map')).toBe(true);
      expect(await js(page, '!!__w.mz')).toBe(false);
      // with a key at once
      await b.focus();
      await page.keyboard.press('Enter');
      expect(await js(page, '[TT.ui.open,!!TT.agents[0].t.mzA].join()')).toBe('o,false');
    } finally {
      await over(page);
    }
  });

  test('the window keys: from a terminal to the group, on to the next window, and fold, fill and minimize for the group', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const map = page.locator('.tt-map'), g = page.locator('.tmg.ttg'), front = () => js(page, "(f=>f===__a?'a':f===__b?'b':f?f.tm||'other':'')(front)"), mode = () => js(page, 'TT.mode');
      await js(page, "(globalThis.__a=createTerm({cwd:DEMO_TOP+'/pixel-notes',x:0,y:0}),globalThis.__b=createTerm({cwd:DEMO_TOP+'/pixel-notes',x:60,y:60}),jump(__b,true),1)");
      await expect.poll(() => js(page, '__b.el.contains(document.activeElement)')).toBe(true);
      // the team is one stop, whatever number of agents it has: its group comes with the keys, and no window of an agent
      await page.keyboard.press('Control+Tab');
      await expect(map).toBeFocused();
      expect(await front()).toBe('');
      expect(await shown(page)).toBe('');
      expect(await js(page, '+TT.el.style.zIndex>+__b.el.style.zIndex')).toBe(true);
      // on to the next window, which gets the keys, and back
      await page.keyboard.press('Control+Tab');
      expect(await front()).toBe('a');
      await expect.poll(() => js(page, '__a.el.contains(document.activeElement)')).toBe(true);
      await page.keyboard.press('Control+Shift+Tab');
      await expect(map).toBeFocused();
      // fold, fill and minimize are the group's now
      await page.keyboard.press('Control+Shift+KeyH');
      expect(await mode()).toBe('fold');
      await expect(map).toBeHidden();
      await page.keyboard.press('Control+Shift+KeyH');
      expect(await mode()).toBe('open');
      await expect(map).toBeFocused();
      await page.keyboard.press('Control+Shift+Enter');
      expect(await mode()).toBe('fill');
      await page.keyboard.press('Control+Shift+Enter');
      expect(await mode()).toBe('open');
      await page.keyboard.press('Control+Shift+KeyD');
      await expect(g).toBeHidden();
      expect(await js(page, "[__a.mz,__b.mz,TT.agents.some(a=>a.t?.el.classList.contains('min'))].map(Boolean).join()")).toBe('false,false,false');
      expect(await front()).toMatch(/^[ab]$/);
      // its button in the bar brings it back, with the keys
      await page.locator('#strip .tm-sb').click();
      await expect(g).toBeVisible();
      await expect(map).toBeFocused();
      expect(await front()).toBe('');
    } finally {
      await over(page);
    }
  });

  test('with the keyboard, in the user\'s own words', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const need = page.locator('.tt-need'), ask = page.locator('.tt-over .tt-ask'), field = page.locator('.tt-own');
      await need.focus();
      await page.keyboard.press('Enter');
      // on no button: a second Enter answers nothing
      await expect(ask).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(ask).toHaveCount(1);
      // Esc is Back to the plan, also from the field, and what was typed is there again
      await field.focus();
      await page.keyboard.type('A table, ');
      await page.keyboard.press('Escape');
      await expect(ask).toHaveCount(0);
      expect(await shown(page)).toBe('');
      await expect(page.locator('.tt-map')).toBeFocused();
      await settle(page);
      await need.focus();
      await page.keyboard.press('Enter');
      await expect(field).toHaveValue('A table, ');
      await page.keyboard.press('Escape');
      await expect(ask).toHaveCount(0);
      await settle(page);
      await openAsk(page);
      // one in the terminal is for the program there
      await js(page, "(TT.agents.find(a=>a.id==='b2').t.term.focus(),1)");
      await page.keyboard.press('Escape');
      await expect(ask).toHaveCount(1);
      await field.focus();
      await page.keyboard.press('End');
      await page.keyboard.type('newest first');
      await page.keyboard.press('Enter');
      await expect(ask).toHaveCount(0);
      // the keys go to the map, which scrolls with them
      await expect(page.locator('.tt-map')).toBeFocused();
    } finally {
      await over(page);
    }
  });

  test('a question that changed takes no click at first, and what is typed stays', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const ask = page.locator('.tt-over .tt-ask');
      // nor does the popup in its first moment
      await still(page, async () => {
        await js(page, "(TT.asks.find(q=>q.st==='open').text='A table, or what?',1)");
        await drawn(page);
        await page.locator('.tt-need').click();
        await expect(ask).toHaveCount(0);
      });
      await settle(page);
      await openAsk(page);
      await page.locator('.tt-own').click();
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

  test('an agent that is stopped while it is open goes away with its question, and the keys go to the map', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await openAsk(page);
      // the made-up run stands still
      await js(page, "(TT_DEMO_MS=60000,TT.agents.find(a=>a.id==='b2').t.term.focus(),1)");
      await expect.poll(() => js(page, "TT.agents.find(a=>a.id==='b2').t.el.contains(document.activeElement)")).toBe(true);
      await js(page, "(ttAskStop(TT.agents.find(a=>a.id==='b2')),1)");
      await expect(page.locator('.tt-over')).toBeHidden();
      await expect(page.locator('.tt-ask')).toHaveCount(0);
      await expect(page.locator('.tt-need')).toBeHidden();
      expect(await shown(page)).toBe('');
      await expect(page.locator('.tt-map')).toBeFocused();
      // its window is gone, and the keys are still there after that
      await expect(page.locator('.tile.closing')).toHaveCount(0);
      await expect(page.locator('.tt-map')).toBeFocused();
    } finally {
      await over(page);
    }
  });

  test('a click on the popup opens nothing when another call came to its place while the button was down', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await js(page, '(TT_DEMO_MS=60000,1)');
      const need = page.locator('.tt-need'), at = (await need.boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await js(page, "((T,b)=>{TMR.end(T,T.asks.find(q=>q.st==='open'));TMR.askUser(T,b,null,{kind:'ask',text:'Red or blue?',choices:['Red','Blue'],at:Date.now()});return 1;})(TT,TT.agents.find(a=>a.id==='b1'))");
      await drawn(page);
      await expect(need).toContainText('Red or blue?');
      // also when the button stays down for longer than the first moment of the new one
      await settle(page);
      await page.mouse.up();
      await drawn(page);
      await expect(page.locator('.tt-over')).toBeHidden();
      expect(await shown(page)).toBe('');
      await openAsk(page);
      expect(await shown(page)).toBe('b1');
      await expect(page.locator('.tt-ask')).toContainText('Red or blue?');
    } finally {
      await over(page);
    }
  });

  test('the windows of the agents have no lights, the team keeps its three, and a team closed with one open leaves the keys to the next window', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await js(page, "(TT_DEMO_MS=60000,globalThis.__k=createTerm({cwd:DEMO_TOP+'/pixel-notes',x:0,y:0}),bringToFront(__k),ttFront(),1)");
      const lights = page.locator('.tile.ttw:not(.mz) .lights'), own = page.locator('.tmg .tm-bar .lights button'), group = () => js(page, 'TT.mode');
      await openAsk(page);
      await expect(page.locator('.tile.ttw:not(.mz)')).toHaveCount(1);
      await expect(lights).toBeHidden();
      await expect(own).toHaveCount(3);
      for (const b of await own.all()) await expect(b).toBeVisible();
      // a double-click on the window's bar fills the team, not that window, and the next one restores it
      for (const mode of ['fill', 'open']) {
        await page.locator('.tile.ttw:not(.mz) .bar').dblclick();
        expect([await group(), await js(page, 'TT.agents.filter(a=>a.t&&a.t.saved).length')]).toEqual([mode, 0]);
      }
      await page.locator('.tt-oh').getByRole('button', { name: 'Back to the plan' }).click();
      await expect(page.locator('.tt-over')).toBeHidden();
      expect([await group(), await shown(page)]).toEqual(['open', '']);
      await expect(page.locator('.tt-map')).toBeFocused();
      await page.locator('.tm-acts [data-g=orch]').click();
      expect(await shown(page)).toBe('o');
      // the builder's window may still be on its way down
      await expect(page.locator('.tile.ttw:not(.mz)')).toHaveCount(1);
      await expect(lights).toBeHidden();
      // in a terminal Esc is meant for the program: from the button over the window it is Back to the plan
      await page.locator('.tt-oh [data-g=back]').focus();
      await page.keyboard.press('Escape');
      expect([await group(), await shown(page)]).toEqual(['open', '']);
      await page.locator('.tm-acts [data-g=orch]').click();
      await js(page, 'Promise.resolve(ttClose()).then(()=>1)');
      await expect(page.locator('.tmg')).toHaveCount(0);
      await expect(page.locator('.tile.closing')).toHaveCount(0);
      expect(await js(page, 'front===__k&&__k.el.contains(document.activeElement)')).toBe(true);
    } finally {
      await over(page);
    }
  });

  test('before there is a plan the orchestrator stands alone, without lights', async ({ preview }) => {
    const { page } = preview;
    try {
      await js(page, `(TT_DEMO_MS=600000,document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),
        teamStart(DEMO_TOP+'/pixel-notes','A login that holds',{manager:'claude',builder:'claude',reviewer:'claude'},0,'',null,{lim:{builders:2,reviewers:1,all:6}}).then(()=>1))`);
      await expect(page.locator('.tile.ttw:not(.mz)')).toHaveCount(1);
      expect(await shown(page)).toBe('o');
      await expect(page.locator('.tile.ttw:not(.mz) .lights')).toBeHidden();
      await expect(page.locator('.tmg .tm-bar .lights button')).toHaveCount(3);
    } finally {
      await over(page);
    }
  });

  test('an agent that does nothing is named, and a group made lower keeps everything inside', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await js(page, '(TT_DEMO_MS=600000,1)');
      await settle(page);
      // it waits behind the question, which is older
      const need = page.locator('.tt-need');
      await js(page, '(TT.agents[0].looked=1,ttPaint(),1)');
      await expect(need.locator('small')).toHaveText('1 more waits after this');
      await js(page, "(globalThis.__q=TT.asks.splice(0),ttPaint(),1)");
      await expect(need).toContainText('The orchestrator needs you.');
      await expect(need.locator('.tt-ng')).toHaveText('Look at it');
      // only its window: there is nothing to answer here
      await settle(page);
      await need.click();
      expect(await shown(page)).toBe('o');
      await expect(page.locator('.tt-ask')).toHaveCount(0);
      await page.locator('.tt-over [data-g=back]').click();
      expect(await shown(page)).toBe('');
      await js(page, '(TT.agents[0].looked=false,TT.asks.push(...__q),ttPaint(),1)');
      await expect(need.locator('small')).toBeHidden();
      await js(page, "(TT.asks.find(q=>q.st==='open').text='A long question. '.repeat(60),1)");
      await drawn(page);
      const out = () => js<string[]>(page, `(b=>['.tt-need','.tt-map','.tt-over .tt-ask','.tile.ttw:not(.mz)'].filter(s=>[...document.querySelectorAll(s)].some(e=>e.getBoundingClientRect().bottom>b+1)))(TT.el.getBoundingClientRect().bottom)`);
      for (const h of [600, 'TM_LOW']) {
        await js(page, `(TT.rect.h=${h},teamFit(),1)`);
        expect(await out(), String(h)).toEqual([]);
        await settle(page);
        await openAsk(page);
        await expect.poll(out, String(h)).toEqual([]);
        // the window and the question do not cover each other, and the last button can be scrolled to
        expect(await js(page, "document.querySelector('.tile.ttw:not(.mz)').getBoundingClientRect().bottom<=document.querySelector('.tt-over .tt-ask').getBoundingClientRect().top"), String(h)).toBe(true);
        await page.locator('.tt-ask [data-g=ttsend]').scrollIntoViewIfNeeded();
        await expect(page.locator('.tt-ask [data-g=ttsend]')).toBeInViewport();
        await page.locator('.tt-over [data-g=back]').click();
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
      await js(page, '(globalThis.__push=ttPush,globalThis.__got=[],ttPush=y=>{__got.push(y);},1)');
      const read = page.locator('.tt-pop'), got = () => js(page, '__got.join()');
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

  test('a push that a stopped team asks for is asked over the map', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await page.locator('.tm-acts [data-g=stop]').click();
      await expect(page.locator('.tt-need')).toBeHidden();
      await js(page, "(globalThis.__push=ttPush,globalThis.__got=[],ttPush=y=>{__got.push(y);},Object.assign(TT,{st:'met',halted:true,ship:{st:'ask',n:1,msg:'Limit logins',files:[],branch:'main',top:TT.cwd}}),ttPaint(),1)");
      await expect(page.locator('.tt-need')).toContainText('The orchestrator asks to push the work.');
      await expect(page.locator('.tt-pop')).toHaveCount(0);
      const ask = page.locator('.tt-over .tt-ask'), got = () => js(page, '__got.join()');
      for (const [name, want] of [['Not now', 'false'], ['Push', 'false,true']]) {
        await settle(page);
        await openAsk(page);
        await expect(ask.getByRole('heading', { name: 'Commit and push?' })).toBeVisible();
        expect(await shown(page)).toBe('');
        await ask.getByRole('button', { name, exact: true }).evaluate((b) => (b as HTMLElement).click());
        await expect(ask).toHaveCount(1);
        await ask.getByRole('button', { name, exact: true }).click();
        await expect(ask).toHaveCount(0);
        expect(await got()).toBe(want);
      }
    } finally {
      await js(page, '(globalThis.__push&&(ttPush=__push),1)');
      await over(page);
    }
  });

  test('the goal is met: the card under the plan in dark and light, everything in reach, Back to the orchestrator, What is next, and Send', async ({ preview }) => {
    const { page } = preview;
    const size = page.viewportSize()!;
    try {
      await toQuestion(page);
      await toEnd(page);
      const pop = page.getByRole('region', { name: 'The goal is met' }), field = pop.getByRole('textbox', { name: 'What is next?' }), send = pop.getByRole('button', { name: 'Send to the team' });
      await expect(pop).toContainText(/Login stops after 5 tries[^]*In your project[^]*src\/auth\/limit\.ts[^]*Not committed\.[^]*Time[^]*2 builders[^]*Nothing is pushed\./);
      expect(await js(page, "!!document.activeElement.closest('.tt-pop')")).toBe(false);
      // in the group, at its bottom, under the map, which is neither dimmed nor covered. Pause and Stop are gone from the bar
      const under = () => js(page, "((g,p,m)=>TT.el.contains(TT.pop)&&m.bottom<=p.top+1&&m.height>=60&&p.bottom<g.bottom&&g.bottom-p.bottom<14&&p.left>g.left&&p.right<g.right)(...[TT.el,TT.pop,TT.el.querySelector('.tt-map')].map(e=>e.getBoundingClientRect()))");
      expect(await under()).toBe(true);
      expect(await js(page, "(m=>{const r=m.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+8);return m.contains(h)&&!m.inert;})(TT.el.querySelector('.tt-map'))")).toBe(true);
      await expect(page.locator('.tm-acts button')).toHaveText(['Orchestrator', 'See changes', 'Fold']);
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
      expect(await under()).toBe(true);
      expect(await js(page, 'TT.pop.scrollHeight>TT.pop.clientHeight')).toBe(true);
      await field.scrollIntoViewIfNeeded();
      await expect(field).toBeInViewport();
      await page.setViewportSize({ width: 640, height: 900 });
      await expect.poll(out).toEqual([]);
      await expect(pop).toHaveClass(/\bslim\b/);
      await page.setViewportSize(size);
      await js(page, '(TT.rect.h=600,teamFit(),1)');
      await settle(page);
      // Back to the orchestrator opens its chat; the line that is left brings back what was typed. Enter is a new line
      await field.click();
      await page.keyboard.type('Add a search');
      await page.keyboard.press('Enter');
      await page.keyboard.type('and a filter');
      const high = () => js<number>(page, "TT.el.querySelector('.tt-map').offsetHeight"), had = await high();
      await stay(page);
      const again = page.locator('.tt-off').getByRole('button', { name: 'What is next?' });
      expect(await js(page, 'TT.agents.filter(a=>a.t).map(a=>a.id).join()')).toBe('o');
      await again.click();
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('Add a search\nand a filter');
      expect(await shown(page)).toBe('');
      // without a window of the orchestrator the button has its old name, and folds the card with the keys on the line. Closing that window
      // closes a met team, so the window is only taken from the team for a moment
      await js(page, '(globalThis.__orch=TT.agents[0].t,TT.agents[0].t=null,1)');
      try {
        await drawn(page);
        await settle(page);
        await pop.getByRole('button', { name: 'Stay, I will say later' }).click();
        await expect(pop).toBeHidden();
        await expect(again).toBeFocused();
        expect(await high()).toBeGreaterThan(had + 100);
      } finally {
        await js(page, '(TT.agents[0].t=__orch,1)');
      }
      await drawn(page);
      await again.click();
      await expect(field).toBeFocused();
      // the orchestrator's window has the place of the map and most of the card's, and gives it back
      await page.locator('.tm-acts [data-g=orch]').click();
      expect(await shown(page)).toBe('o');
      await expect(pop).toBeHidden();
      await expect(again).toBeVisible();
      await page.locator('.tm-acts [data-g=orch]').click();
      await expect(pop).toBeVisible();
      await expect(field).toHaveValue('Add a search\nand a filter');
      await field.click();
      // Esc does what the button does
      await settle(page);
      await page.keyboard.press('Escape');
      await expect(pop).toBeHidden();
      expect(await shown(page)).toBe('o');
      await expect.poll(() => js(page, "!!document.activeElement.closest('.tile.ttw:not(.mz) .xterm')")).toBe(true);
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
      // Tab and Enter after typing land on Close: it asks first, and No keeps the card and the text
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
      await expect(page.locator('.tt-need')).toBeVisible({ timeout: 20_000 });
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
    const ring = () => js<string[]>(page, "[...document.querySelectorAll('.tt-pop .tt-ring *')].map(e=>getComputedStyle(e).animationName+' '+getComputedStyle(e).strokeDashoffset)");
    try {
      await toQuestion(page);
      await toEnd(page);
      await page.waitForTimeout(600);
      expect(await ring()).toEqual(['tt-ring 0px', 'tt-ring 0px']);
      await stay(page);
      await page.locator('.tt-off').getByRole('button', { name: 'What is next?' }).click();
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
      expect(await js(page, "getComputedStyle(document.querySelector('.tt-pop')).scale")).toMatch(/^(1|none)$/);
    } finally {
      await js(page, '(SET.lite=false,applySettings(),1)');
      await page.emulateMedia({ reducedMotion: null });
      await over(page);
    }
  });

  test('Stop ends the run: the map stays, and a card says that it was stopped and what became of the work', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      await page.locator('.tm-acts [data-g=stop]').click();
      await expect(page.locator('.tm-num')).toHaveText(/^Stopped, \d of 2 tasks merged$/);
      await expect(page.locator('.tt-need')).toBeHidden();
      await expect(page.locator('.tmg.ttg')).not.toHaveClass(/\b(met|need)\b/);
      await expect(page.locator('.tt-pop')).toHaveCount(0);
      await expect(page.locator('.tt-map')).toBeVisible();
      expect(await shown(page)).toBe('');
      await expect(page.locator('.tm-acts button')).toHaveText(['Orchestrator', 'Fold']);
      const card = page.getByRole('region', { name: 'Stopped' }), put = card.getByRole('button', { name: 'Put it in the project' });
      await expect(card.getByRole('heading', { name: 'Stopped' })).toBeVisible();
      await expect(card).toContainText('Work that is not merged stays in its folders.');
      await expect(put).toHaveCount(0);
      expect(await js(page, "((p,m)=>m.bottom<=p.top+1)(...['.tt-halt','.tt-map'].map(s=>document.querySelector(s).getBoundingClientRect()))")).toBe(true);
      // merged work that was kept: the button is there, for the user's own late click only
      await js(page, "(globalThis.__put=ttPutNow,globalThis.__n=0,ttPutNow=e=>{if(e.isTrusted)__n++;},Object.assign(TT,{how:'keep',head:'h',start:'s',all:'x',work:['a'],m:'C:/w/t1/m'}),1)");
      await still(page, async () => {
        await drawn(page);
        await put.click();
        expect(await js(page, '__n')).toBe(0);
      });
      await settle(page);
      await put.evaluate((b) => (b as HTMLElement).click());
      expect(await js(page, '__n')).toBe(0);
      await expect(card).toContainText("You kept the merged work in the team's own folder: C:/w/t1/m.");
      await put.click();
      expect(await js(page, '__n')).toBe(1);
      // a low group, and a longer result in a middle one: the text scrolls to its end, and never lies over the button
      const fits = () => js(page, "((t,b)=>{const r=b.getBoundingClientRect(),c=TT.el.querySelector('.tt-halt').getBoundingClientRect(),last=t.querySelector('.tt-more').lastElementChild;t.scrollTop=1e6;return[document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b,r.bottom<=c.bottom,last.getBoundingClientRect().bottom<=r.top,t.scrollHeight>t.clientHeight&&getComputedStyle(t).overflowY==='auto'].join();})(TT.el.querySelector('.tt-halt .tt-told'),TT.el.querySelector('[data-g=putin]'))");
      await js(page, "(TT.sum='What was done so far. '.repeat(20),TT.rect.h=TM_LOW,ttPaint(),1)");
      await expect.poll(fits).toBe('true,true,true,true');
      await js(page, "(TT.out=[...'abcdefgh'].map(f=>({file:f+'.ts',reason:'The user changed it'})),TT.rect.h=500,ttPaint(),1)");
      await expect.poll(fits).toBe('true,true,true,true');
      await js(page, "(TT.how='',TT.head='',ttPaint(),1)");
    } finally {
      await js(page, '(globalThis.__put&&(ttPutNow=__put),1)');
      await over(page);
    }
  });

  test('narrow, folded and light: everything stays in reach', async ({ preview }) => {
    const { page } = preview;
    const size = page.viewportSize()!;
    try {
      await toQuestion(page);
      // the opened agent goes away with the fold, and a folded group keeps the popup, which opens the group again
      await openAsk(page);
      await page.locator('.tm-acts [data-g=fold]').click();
      await expect(page.locator('.tm-acts button')).toHaveText(['Pause', 'Stop', 'Open']);
      await expect(page.locator('.tt-over')).toBeHidden();
      expect(await shown(page)).toBe('');
      await expect(page.locator('.tt-need')).toBeVisible();
      await expect(page.locator('.tt-map')).toBeHidden();
      await settle(page);
      await openAsk(page);
      expect(await js(page, 'TT.mode')).toBe('open');
      await page.locator('.tt-over [data-g=back]').click();
      await expect(page.locator('.tt-map')).toBeVisible();
      // a narrow window of Nova: nothing is outside the board
      await page.setViewportSize({ width: 640, height: 900 });
      await expect(card(page, 'Login history page')).toBeVisible();
      await expect.poll(() => js(page, '(r=>r.x>=0&&r.x+r.w<=board.clientWidth)(teamRect())')).toBe(true);
      expect(await shown(page)).toBe('');
      // each word on its ground, light too
      await js(page, "(SET.mode='light',applySettings(),1)");
      const dark = await card(page, 'Login history page').locator('b').evaluate((e) => getComputedStyle(e).color.match(/[\d.]+/g)!.slice(0, 3).map(Number).every((n) => n < 90));
      expect(dark).toBe(true);
    } finally {
      await js(page, "(SET.mode='dark',applySettings(),1)");
      await page.setViewportSize(size);
      await over(page);
    }
  });
});
