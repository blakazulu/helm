import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { REPO } from '../fixtures/paths';

/*
 * Mockups open themselves: an HTML file written in a "mockups" folder while a terminal or Claude window in that
 * project is working shows in the preview window's Mockups strip. Nothing happens while the project is idle (a git
 * pull, an editor). The watcher feeds `mockWritten`; here it is called directly on the demo's fake files.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const FAKE = path.join(REPO, 'e2e', 'fixtures', 'fake-claude.mjs');

test.describe('mockups open themselves', { tag: ['@demo', '@devservers'] }, () => {
  test('a mockup an agent writes opens the preview on it; nothing opens while the project is idle', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    await expect.poll(() => js(page, `tiles.some(t=>t.kind==='agent')`)).toBe(true);

    // idle project: a new mockup changes nothing
    const idle = `${top}${await js<string>(page, 'FS.sep')}mockups${await js<string>(page, 'FS.sep')}v9-idle.html`;
    await js(page, `FS.write(${JSON.stringify(idle)},'<!doctype html><h1>idle</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(idle)})`);
    await page.waitForTimeout(1200);
    expect(await js(page, `svPreviews().length`)).toBe(0);

    // the agent is working: the same kind of write opens the window on that file
    await js(page, `tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}).state='busy'`);
    const made = idle.replace('v9-idle', 'v4-made');
    await js(page, `FS.write(${JSON.stringify(made)},'<!doctype html><h1>made</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(made)})`);
    await expect.poll(() => js(page, `svPreviews().length`), { timeout: 5000 }).toBe(1);
    await expect.poll(() => js(page, `svPreviews()[0].pv.mock`), { timeout: 5000 }).toBe(made);
    const win = page.locator('section.tile.k-preview');
    await expect(win.locator('.wv-mh code')).toHaveText('mockups');
    await expect(win.locator('.sv-mk.cur')).toContainText('v4-made');

    // a second mockup reuses the window and shows the newer file
    const next = made.replace('v4-made', 'v5-next');
    await js(page, `FS.write(${JSON.stringify(next)},'<!doctype html><h1>next</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(next)})`);
    await expect.poll(() => js(page, `svPreviews()[0].pv.mock`), { timeout: 5000 }).toBe(next);
    expect(await js(page, `svPreviews().length`)).toBe(1);
  });

  test('mockups in a subfolder open the whole folder of mockups in one window, on their round', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    const sep = await js<string>(page, 'FS.sep');
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    await expect.poll(() => js(page, `tiles.some(t=>t.kind==='agent')`)).toBe(true);
    await js(page, `tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}).state='busy'`);
    // the root mockups folder has files too, so it is what a new window picks by default
    await js(page, `FS.write(${JSON.stringify(`${top}${sep}mockups${sep}v1-root.html`)},'<!doctype html><h1>root</h1>')`);
    const dir = `${top}${sep}mockups${sep}round14`;
    for (const name of ['1-chip', '2-strip', '3-card']) {
      const p = `${dir}${sep}${name}.html`;
      await js(page, `FS.write(${JSON.stringify(p)},'<!doctype html><h1>${name}</h1>')`);
      await js(page, `mockWritten(${JSON.stringify(p)})`);
      await expect.poll(() => js(page, `svPreviews()[0]?.pv.mock`), { timeout: 5000 }).toBe(p);
      await page.waitForTimeout(400);
    }
    expect(await js(page, `svPreviews().length`)).toBe(1);
    // the folder of mockups, as the title bar's button opens it, not the round's own folder
    expect(await js(page, `svPreviews()[0].pv.mockDir`)).toBe(`${top}${sep}mockups`);
    const win = page.locator('section.tile.k-preview');
    await expect(win.locator('.wv-mh code')).toHaveText('mockups');
    await expect(win.locator('.wv-rc')).toHaveText(/^Round 14, latest/);
    await expect(win.locator('.sv-mk:visible .lab b')).toHaveText(['round14/1-chip', 'round14/2-strip', 'round14/3-card']);
  });
});

/*
 * The window Helm opens by itself for an agent's mockup is the same window the title bar's mockup button opens: the
 * whole folder of mockups with the round chooser (round 59 A), the new round shown, Send pinned, the strip on the
 * Mockups tab, covering the board (2026-11-30). It used to open on the round's own folder: no chooser, one round, and a
 * second window for the next round. Saved strip settings (another tab, the strip hidden) change neither.
 */
const SNAP = `(t=>t&&({n:svPreviews().length,mockDir:t.pv.mockDir,mock:t.pv.mock,rd:t.pv.rd,tab:t.pv.tab,strip:t.pv.strip,
  nostrip:t.body.classList.contains('nostrip'),filled:!!t.saved&&t.w===board.clientWidth-16&&t.h===board.clientHeight-16,front:front===t,
  head:t.body.querySelector('.wv-mh code')?.textContent??null,chooser:t.body.querySelector('.wv-rc')?.textContent??null,
  tabs:[...t.body.querySelectorAll('.wv-tabs [aria-pressed=true]')].map(b=>b.dataset.wvt),
  shown:[...t.body.querySelectorAll('.sv-mk')].filter(m=>!m.closest('[hidden]')).map(m=>m.dataset.tip),
  cur:t.body.querySelector('.sv-mk.cur')?.dataset.tip??null,send:!!t.body.querySelector('.wv-send [data-wv=send]'),
  url:t.body.querySelector('.wv-url input').value,title:t.el.querySelector('.bar b').textContent,color:t.color}))(svPreviews()[0])`;
type Snap = { mock: string; rd: string; cur: string | null; chooser: string | null; front: boolean; mockDir: string; head: string | null };
const STALE = `SVP.tab='server';SVP.strip=false;svSave();1`;

test.describe('an agent\'s mockup opens the same window as the mockup button', { tag: ['@demo', '@devservers', '@cockpit'] }, () => {
  test('same folder, round chooser, round, strip, size and Send', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(
      page,
      `(async()=>{const top=${JSON.stringify(top)},now=Date.now();let i=0;
        for(const [r,names] of [['round56',['a-scan','b-ripple']],['round57',['a-shake']]]){i++;
          for(const n of names){const p=[top,'mockups',r,n+'.html'].join(FS.sep);await FS.write(p,'<!doctype html><h1>'+n+'</h1>');DEMO_AT[drel(p)]=now-(10-i)*60000;}}})()`,
    );
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    await expect.poll(() => js(page, `tiles.some(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)})`)).toBe(true);
    const me = `tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)})`;
    const made = await js<string>(page, `[${JSON.stringify(top)},'mockups','round58','a-new.html'].join(FS.sep)`);

    // Helm opens it by itself
    await js(page, STALE);
    await js(page, `${me}.state='busy'`);
    await js(page, `FS.write(${JSON.stringify(made)},'<!doctype html><h1>58</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(made)})`);
    await expect.poll(() => js<Snap>(page, SNAP).then((s) => s && s.mock === made && !!s.cur && s.front), { timeout: 5000 }).toBe(true);
    const auto = await js<Snap>(page, SNAP);
    expect(auto.mockDir).toBe(`${top}${await js<string>(page, 'FS.sep')}mockups`);
    expect(auto.chooser).toMatch(/^Round 58, latest/);

    // the mockup button
    await js(page, `closeTile(svPreviews()[0])`);
    await expect.poll(() => js(page, `svPreviews().length`)).toBe(0);
    await js(page, STALE);
    await js(page, `bringToFront(${me})`);
    await page.locator('section.tile', { has: page.locator('.ck-bell') }).filter({ hasText: 'pixel-notes' }).locator('.ck-mock').click();
    await expect.poll(() => js<Snap>(page, SNAP).then((s) => s && s.mock === made && !!s.cur && s.front), { timeout: 5000 }).toBe(true);
    expect(await js<Snap>(page, SNAP)).toEqual(auto);

    // the next round joins that window
    const next = made.replace('round58', 'round59');
    await js(page, `FS.write(${JSON.stringify(next)},'<!doctype html><h1>59</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(next)})`);
    await expect.poll(() => js<Snap>(page, SNAP).then((s) => s.mock), { timeout: 5000 }).toBe(next);
    expect(await js(page, `svPreviews().length`)).toBe(1);
    expect((await js<Snap>(page, SNAP)).chooser).toMatch(/^Round 59, latest/);
    expect(preview.consoleErrors).toEqual([]);
  });
});

/* The app: the file watcher feeds mockWritten from a real save in the sandbox's beta project, with a fake Claude working there */
test.describe('an agent\'s mockup opens the same window as the mockup button, in the app', { tag: ['@app', '@devservers', '@cockpit'] }, () => {
  test('same folder, round chooser, round, strip, size and Send', async ({ app, sandbox }) => {
    test.setTimeout(120_000);
    const { page } = app;
    const beta = path.join(sandbox, 'beta');
    await expect.poll(() => js<boolean>(page, '!!SV.b&&REPOS.size>=2'), { timeout: 20_000 }).toBe(true);
    for (const [r, names] of [['round56', ['a-scan', 'b-ripple']], ['round57', ['a-shake']]] as const) {
      fs.mkdirSync(path.join(beta, 'mockups', r), { recursive: true });
      for (const n of names) fs.writeFileSync(path.join(beta, 'mockups', r, `${n}.html`), `<!doctype html><h1>${n}</h1>`);
    }
    const log = path.join(sandbox, 'fake-claude-mockups.log');
    await js(page, `store.set('canvas-terminal-agent-cmd',${JSON.stringify(`$env:FAKE_CLAUDE_LOG='${log.replace(/'/g, "''")}'; node '${FAKE}'`)})`);
    await js(page, `openAgent(${JSON.stringify(beta)},{cmd:CK.agentCmd()})`);
    await expect.poll(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('"start"'), { timeout: 30_000 }).toBe(true);
    const me = `tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(beta)})`;
    // paths compared without case: the watcher and the window's folder may spell the sandbox differently
    const snap = () => js<Snap>(page, SNAP).then((s) => s && { ...s, mockDir: s.mockDir?.toLowerCase(), mock: s.mock?.toLowerCase(), rd: s.rd?.toLowerCase() });
    const ready = (s: Snap | null) => !!s && /round58[\\/]a-new\.html$/.test(s.mock || '') && !!s.cur && s.front;

    // Helm opens it by itself: Claude works in beta and saves a mockup there (saved again until the watcher has beta)
    await js(page, STALE);
    await js(page, `(t=>{t.sess.onState(()=>{});setState(t,'busy');})(${me})`);
    const made = path.join(beta, 'mockups', 'round58', 'a-new.html');
    fs.mkdirSync(path.dirname(made), { recursive: true });
    await expect
      .poll(
        async () => {
          // saved again until round 58 shows: the window can open on round 57's files (seen late) before the watcher has beta
          const s = await snap();
          if (ready(s)) return true;
          fs.writeFileSync(made, `<!doctype html><h1>58 ${Date.now()}</h1>`);
          return false;
        },
        { timeout: 30_000, intervals: [2000] },
      )
      .toBe(true);
    const auto = await snap();
    expect(auto.mockDir).toBe(path.join(beta, 'mockups').toLowerCase());
    expect(auto.chooser).toMatch(/^Round 58, latest/);

    // the mockup button
    await js(page, `closeTile(svPreviews()[0])`);
    await expect.poll(() => js(page, `svPreviews().length`)).toBe(0);
    await js(page, STALE);
    await js(page, `bringToFront(${me})`);
    await page.locator('section.tile', { has: page.locator('.ck-bell') }).filter({ hasText: 'beta' }).locator('.ck-mock').click();
    await expect.poll(async () => ready(await snap()), { timeout: 10_000 }).toBe(true);
    expect(await snap()).toEqual(auto);
  });
});

test.describe('the mockup button on a Claude window', { tag: ['@demo', '@cockpit', '@devservers'] }, () => {
  test("one click opens the project's mockups, subfolders too, and types nothing; the button is on Claude windows only", async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    const agent = page.locator('section.tile', { has: page.locator('.ck-bell') }).filter({ hasText: 'pixel-notes' });
    await expect(agent.locator('.ck-mock')).toHaveCount(1);
    expect(await page.locator('section.tile .ck-mock').count()).toBe(await page.locator('section.tile .ck-bell').count());
    const sep = await js<string>(page, 'FS.sep');
    for (const rel of ['round2/b.html', 'round10/a.html']) await js(page, `FS.write(${JSON.stringify([top, 'mockups', ...rel.split('/')].join(sep))},'<!doctype html><h1>x</h1>')`);
    // nothing is typed into Claude
    await js(page, `(()=>{const t=tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}),w=t.sess.write.bind(t.sess);window.__typed=[];t.sess.write=d=>{window.__typed.push(d);return w(d);};})()`);
    await agent.locator('.ck-mock').click();
    const win = page.locator('section.tile.k-preview');
    await expect(win).toHaveCount(1);
    await expect(win.locator('[data-wvt=mockups]')).toHaveAttribute('aria-pressed', 'true');
    await expect(win.locator('.wv-mh code')).toHaveText('mockups');
    // the newest round shows, with a line that says it is the latest; the chooser lists every round, newest first
    await expect(win.locator('.sv-mk:visible .lab b')).toHaveText(['round10/a']);
    await expect(win.locator('.sv-rd:visible')).toHaveText([/^Latest\s*round10, \d\d:\d\d, 1 mockup$/]);
    await expect(win.locator('.wv-rc')).toHaveText(/^Round 10, latest/);
    await win.locator('.wv-rc').click();
    await expect(win.locator('.wv-rm button b')).toHaveText(['Round 10', 'Round 2', 'mockups']);
    await page.keyboard.press('Escape');
    await expect(win.locator('.sv-mk.cur')).toContainText('round10/a');
    // a window opened for mockups covers the board
    expect(await js(page, `(t=>!!t.saved&&t.w===board.clientWidth-16&&t.h===boardH()-16)(svPreviews()[0])`)).toBe(true);
    expect(await js(page, `front===svPreviews()[0]`)).toBe(true);
    // a second click brings the same window back, on the mockup it showed
    await win.locator('.sv-mk', { hasText: 'round10/a' }).click();
    await js(page, `bringToFront(tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}))`);
    await js(page, `ckMockups(tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}))`);
    await expect.poll(() => js(page, `front===svPreviews()[0]`)).toBe(true);
    await expect(win).toHaveCount(1);
    await expect(win.locator('.sv-mk.cur')).toContainText('round10/a');
    // a new file in a subfolder joins this window
    const made = [top, 'mockups', 'round11', 'c.html'].join(sep);
    await js(page, `tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}).state='busy'`);
    await js(page, `FS.write(${JSON.stringify(made)},'<!doctype html><h1>c</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(made)})`);
    await expect(win.locator('.sv-mk.cur')).toContainText('round11/c');
    await expect(win).toHaveCount(1);
    await expect(win.locator('.sv-mk')).toHaveCount(6);
    expect(await js(page, `window.__typed`)).toEqual([]);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('rounds: by when the files were made, two in one folder stay apart, and an edit makes nothing new', async ({ preview }) => {
    const { page } = preview;
    const names = await js<string[][]>(
      page,
      `svRounds([['r17/1',0],['r17/2',20],['r17/2a',380],['r17/10b',385],['r16/x',-9000],['old',null]].map(([n,s])=>({name:n.split('/').pop(),path:dfull('pixel-notes/mockups/'+n+'.html'),at:s==null?0:1e12+s*1000}))).map(r=>r.files.map(f=>f.name))`,
    );
    expect(names).toEqual([['2a', '10b'], ['1', '2'], ['x'], ['old']]);
    // saving a file that is there keeps its time
    expect(
      await js(page, `(async()=>{const p=dfull('pixel-notes/mockups/v1-classic.html');await FS.write(p,'<h1>again</h1>');return (await svMockFiles(dfull('pixel-notes/mockups'))).find(f=>f.path===p).at;})()`),
    ).toBe(0);
  });

  test('a preview on a dev server keeps its page; mockups open in their own window', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    await js(page, `openPreview({top:${JSON.stringify(top)},url:'http://localhost:5173/'});1`);
    await js(page, `ckMockups(tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}))`);
    await expect(page.locator('section.tile.k-preview')).toHaveCount(2);
    expect(await js(page, `svPreviews().map(t=>!!t.pv.mock+' '+t.pv.url)`)).toEqual(['false http://localhost:5173/', 'true ']);
  });

  test('a project with no mockups says so, and its first one shows up; a mocks folder works too', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const sep = await js<string>(page, 'FS.sep');
    const top = await js<string>(page, `dfull('nebula-app')`);
    // an HTML page elsewhere in the project is no mockup
    await js(page, `FS.write(${JSON.stringify(top + sep + 'page.html')},'<!doctype html><h1>page</h1>')`);
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    const me = `tiles.filter(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}).at(-1)`;
    await js(page, `ckMockups(${me})`);
    const win = page.locator('section.tile.k-preview');
    await expect(win.locator('.sv-qroff')).toContainText('No mockups yet');
    await expect(win.locator('.sv-qroff')).toContainText('mockups');
    await expect(win.locator('.wv.down')).toHaveCount(0);
    await expect(win.locator('.sv-mk')).toHaveCount(0);
    const first = [top, 'mockups', 'round1', 'first.html'].join(sep);
    await js(page, `${me}.state='busy'`);
    await js(page, `FS.write(${JSON.stringify(first)},'<!doctype html><h1>first</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(first)})`);
    await expect(win.locator('.sv-mk.cur')).toContainText('round1/first');
    await expect(win).toHaveCount(1);

    // mocks: watched, and opened by the button where there is no mockups folder
    const other = await js<string>(page, `dfull('scripts')`);
    const mock = [other, 'mocks', 'one.html'].join(sep);
    await js(page, `FS.write(${JSON.stringify(mock)},'<!doctype html><h1>one</h1>')`);
    expect(await js(page, `MOCK_RE.test(${JSON.stringify(mock)})`)).toBe(true);
    expect(await js(page, `MOCK_RE.test(${JSON.stringify([other, '__mocks__', 'one.html'].join(sep))})`)).toBe(false);
    await js(page, `openAgent(${JSON.stringify(other)},{cmd:'claude'})`);
    await js(page, `ckMockups(tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(other)}))`);
    await expect(win).toHaveCount(2);
    await expect.poll(() => js(page, `svPreviews().map(t=>t.pv.mock)`)).toContain(mock);
  });
});

/*
 * Round 59 A: with more than one round the Mockups strip shows one round at a time, picked from a dropdown at the
 * header's right (newest first, each with its time and count); Send to Claude is pinned below the list; a new round
 * switches the strip to it with a short note; a pick in another round stays picked and the button names its round.
 */
test.describe('the round chooser (round 59 A)', { tag: ['@demo', '@devservers'] }, () => {
  /** Rounds 54 to 57 in pixel-notes/mockups (the sample files in the top folder are the oldest), and a mockups preview on them. */
  async function rounds(page: Page) {
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(
      page,
      `(async()=>{const top=${JSON.stringify(top)},now=Date.now();let i=0;
        for(const [r,names] of [['round54',['f1','f2','f3','f4','f5','f6','f7','f8']],['round55',['a-ring','b-wave']],['round56',['a-scan','b-ripple','c-lens']],['round57',['a-shake']]]){i++;
          for(const n of names){const p=[top,'mockups',r,n+'.html'].join(FS.sep);await FS.write(p,'<!doctype html><h1>'+r+' '+n+'</h1>');DEMO_AT[drel(p)]=now-(10-i)*60000;}}})()`,
    );
    await js(page, `(async()=>{const t=openPreview({top:${JSON.stringify(top)},fill:true});await svPvMocks(t,null,true);})()`);
    const win = page.locator('section.tile.k-preview');
    await expect(win.locator('.wv-rc')).toHaveText(/^Round 57, latest/);
    return { top, win };
  }

  test('the dropdown lists the rounds newest first, and a pick shows only that round; keys and a press outside', async ({ preview }) => {
    const { page } = preview;
    const { win } = await rounds(page);
    await expect(win.locator('.sv-mk:visible .lab b')).toHaveText(['round57/a-shake']);
    await expect(win.locator('.sv-rd:visible')).toHaveText([/^Latest\s*round57, ([A-Z][a-z]+ \d+ )?\d\d:\d\d, 1 mockup$/]);
    const menu = win.locator('.wv-rm');
    await win.locator('.wv-rc').click();
    await expect(menu).toHaveClass(/open/);
    await expect(win.locator('.wv-rc')).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.locator('button b')).toHaveText(['Round 57', 'Round 56', 'Round 55', 'Round 54', 'mockups']);
    await expect(menu.locator('button').first()).toHaveAttribute('aria-checked', 'true');
    await expect(menu.locator('button').first()).toContainText('Latest');
    await expect(menu.locator('button', { hasText: 'Round 56' })).toContainText(/\d\d:\d\d, 3$/);
    await menu.locator('button', { hasText: 'Round 56' }).click();
    await expect(menu).not.toHaveClass(/open/);
    await expect(win.locator('.wv-rc')).toHaveText(/^Round 56/);
    await expect(win.locator('.wv-rc')).not.toContainText('latest');
    await expect(win.locator('.sv-mk:visible .lab b')).toHaveText(['round56/a-scan', 'round56/b-ripple', 'round56/c-lens']);
    await expect(win.locator('.sv-rd:visible')).toHaveText([/^round56, ([A-Z][a-z]+ \d+ )?\d\d:\d\d, 3 mockups$/]);
    // the shown round's thumbnails load as they come into view
    await expect(win.locator('.sv-mk:visible').first().locator('iframe')).toHaveCount(1);
    // the arrow keys move through the menu, Enter picks, Esc closes it and gives the keys back to the button
    await win.locator('.wv-rc').click();
    await expect(menu.locator('button[aria-checked=true]')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.locator('button', { hasText: 'Round 55' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(win.locator('.wv-rc')).toHaveText(/^Round 55/);
    await expect(win.locator('.sv-mk:visible .lab b')).toHaveText(['round55/a-ring', 'round55/b-wave']);
    await win.locator('.wv-rc').click();
    await expect(menu).toHaveClass(/open/);
    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveClass(/open/);
    await expect(win.locator('.wv-rc')).toBeFocused();
    await win.locator('.wv-rc').click();
    await expect(menu).toHaveClass(/open/);
    await win.locator('.wv-mh code').click();
    await expect(menu).not.toHaveClass(/open/);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Send to Claude stays in view after the list scrolls', async ({ preview }) => {
    const { page } = preview;
    const { win } = await rounds(page);
    await win.locator('.wv-rc').click();
    await win.locator('.wv-rm button', { hasText: 'Round 54' }).click();
    await expect(win.locator('.sv-mk:visible')).toHaveCount(8);
    const geo = await js<{ over: boolean; listTop: number; sbTop: number; send: number[]; strip: number[] }>(
      page,
      `(()=>{const t=svPreviews()[0],l=t.body.querySelector('.wv-list');l.scrollTop=l.scrollHeight;
        const r=s=>{const b=t.body.querySelector(s).getBoundingClientRect();return [b.top,b.bottom];};
        return {over:l.scrollHeight>l.clientHeight+20,listTop:l.scrollTop,sbTop:t.body.querySelector('.wv-sb').scrollTop,send:r('.wv-send'),strip:r('.wv-strip')};})()`,
    );
    expect(geo.over).toBe(true);
    expect(geo.listTop).toBeGreaterThan(0);
    expect(geo.sbTop).toBe(0);
    expect(geo.send[0]).toBeGreaterThanOrEqual(geo.strip[0]);
    expect(geo.send[1]).toBeLessThanOrEqual(geo.strip[1] + 0.5);
    await expect(win.locator('.wv-send [data-wv=send]')).toBeInViewport();
    await expect(win.locator('.wv-send [data-wv=send]')).toHaveText('Pick one to send');
  });

  test('a new round switches the strip to it and says so', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    const { top, win } = await rounds(page);
    await win.locator('.wv-rc').click();
    await win.locator('.wv-rm button', { hasText: 'Round 55' }).click();
    await expect(win.locator('.wv-rc')).toHaveText(/^Round 55/);
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    await expect.poll(() => js(page, `tiles.some(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)})`)).toBe(true);
    await js(page, `tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}).state='busy'`);
    const made = await js<string>(page, `[${JSON.stringify(top)},'mockups','round58','a-strip.html'].join(FS.sep)`);
    await js(page, `FS.write(${JSON.stringify(made)},'<!doctype html><h1>58</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(made)})`);
    await expect(win.locator('.wv-rc')).toHaveText(/^Round 58, latest/, { timeout: 5000 });
    const note = win.locator('.wv-rnote');
    await expect(note).toHaveClass(/\bon\b/);
    await expect(note).toHaveText('Round 58 just came in. Showing it.');
    await expect(win.locator('.sv-mk:visible .lab b')).toHaveText(['round58/a-strip']);
    await expect(win.locator('.sv-mk.cur')).toContainText('round58/a-strip');
    expect(await js(page, `svPreviews()[0].pv.mock`)).toBe(made);
    // it goes after about 2.6 s
    await expect(note).not.toHaveClass(/\bon\b/, { timeout: 5000 });
    // a second file of the same round is no new round
    const more = made.replace('a-strip', 'b-sheet');
    await js(page, `FS.write(${JSON.stringify(more)},'<!doctype html><h1>58b</h1>')`);
    await js(page, `mockWritten(${JSON.stringify(more)})`);
    await expect(win.locator('.sv-mk:visible .lab b')).toHaveText(['round58/a-strip', 'round58/b-sheet']);
    await expect(note).not.toHaveClass(/\bon\b/);
    await win.locator('.wv-rc').click();
    await expect(win.locator('.wv-rm button b')).toHaveText(['Round 58', 'Round 57', 'Round 56', 'Round 55', 'Round 54', 'mockups']);
  });

  test('a pick in another round stays picked, and the send button and the menu name its round', async ({ preview }) => {
    const { page } = preview;
    const { win } = await rounds(page);
    // round57/a-shake is shown; a second click picks it
    await win.locator('.sv-mk', { hasText: 'round57/a-shake' }).click();
    await expect(win.locator('.sv-mk[aria-pressed=true]')).toHaveCount(1);
    await expect(win.locator('.wv-send [data-wv=send]')).toHaveText('Send a-shake.html');
    await win.locator('.wv-rc').click();
    await win.locator('.wv-rm button', { hasText: 'Round 56' }).click();
    await expect(win.locator('.wv-send [data-wv=send]')).toHaveText('Send a-shake.html (round 57)');
    await expect(win.locator('.sv-mk[aria-pressed=true]:visible')).toHaveCount(0);
    expect(await js(page, `baseName(svPreviews()[0].pv.pick)`)).toBe('a-shake.html');
    await win.locator('.wv-rc').click();
    await expect(win.locator('.wv-rm button', { hasText: 'Round 57' }).locator('.pk')).toHaveCount(1);
    await expect(win.locator('.wv-rm .pk')).toHaveCount(1);
    await win.locator('.wv-rm button', { hasText: 'Round 57' }).click();
    await expect(win.locator('.wv-send [data-wv=send]')).toHaveText('Send a-shake.html');
    await expect(win.locator('.sv-mk[aria-pressed=true]:visible')).toHaveCount(1);
  });

  test('one round: no dropdown, the list as before', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `(async()=>{const t=openPreview({top:${JSON.stringify(top)},fill:true});await svPvMocks(t,null,true);})()`);
    const win = page.locator('section.tile.k-preview');
    await expect(win.locator('.sv-mk:visible')).toHaveCount(3);
    await expect(win.locator('.wv-rc')).toHaveCount(0);
    await expect(win.locator('.sv-rd')).toHaveCount(0);
    await expect(win.locator('.wv-hint')).toBeVisible();
    await expect(win.locator('.wv-send [data-wv=send]')).toBeVisible();
  });
});
