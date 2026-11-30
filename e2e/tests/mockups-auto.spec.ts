import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Mockups open themselves: an HTML file written in a "mockups" folder while a terminal or Claude window in that
 * project is working shows in the preview window's Mockups strip. Nothing happens while the project is idle (a git
 * pull, an editor). The watcher feeds `mockWritten`; here it is called directly on the demo's fake files.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('mockups open themselves', { tag: ['@demo', '@devservers'] }, () => {
  test('a mockup an agent writes opens the preview on it; nothing opens while the project is idle', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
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

  test('mockups in a subfolder stay in one window on that folder (the default folder does not replace it)', async ({ preview }) => {
    test.setTimeout(60_000);
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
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
    expect(await js(page, `svPreviews()[0].pv.mockDir`)).toBe(dir);
    const win = page.locator('section.tile.k-preview');
    await expect(win.locator('.wv-mh code')).toHaveText('mockups/round14');
    await expect(win.locator('.sv-mk')).toHaveCount(3);
  });
});

test.describe('the mockup button on a Claude window', { tag: ['@demo', '@cockpit', '@devservers'] }, () => {
  test("one click opens the project's mockups, subfolders too, and types nothing; the button is on Claude windows only", async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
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
    // the newest round first, and a line that says which one is the latest
    await expect(win.locator('.sv-mk .lab b')).toHaveText(['round10/a', 'round2/b', 'v1-classic', 'v2-compact', 'v3-floating']);
    await expect(win.locator('.sv-rd')).toHaveText([/^Latest\s*round10, \d\d:\d\d, 1 mockup$/, /^round2, \d\d:\d\d, 1 mockup$/, /^3 mockups$/]);
    await expect(win.locator('.sv-mk.cur')).toContainText('round10/a');
    // a window opened for mockups covers the board
    expect(await js(page, `(t=>!!t.saved&&t.w===board.clientWidth-16&&t.h===board.clientHeight-16)(svPreviews()[0])`)).toBe(true);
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
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    await js(page, `openPreview({top:${JSON.stringify(top)},url:'http://localhost:5173/'});1`);
    await js(page, `ckMockups(tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}))`);
    await expect(page.locator('section.tile.k-preview')).toHaveCount(2);
    expect(await js(page, `svPreviews().map(t=>!!t.pv.mock+' '+t.pv.url)`)).toEqual(['false http://localhost:5173/', 'true ']);
  });

  test('a project with no mockups says so, and its first one shows up; a mocks folder works too', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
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
