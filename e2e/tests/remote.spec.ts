import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Remote status (round 13, mockups/round13-remote.html variant 1 "Row marks"): CI, the live Netlify site, PRs and the
 * changelog per project. The demo uses fixed sample data: pixel-notes has a failed CI run, nebula-app's Netlify site is
 * building, orbit-api's changelog has not kept up.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const rm = (page: Page, name: string, field: string) => js(page, `(rmOf(REPOS.get(FS.norm(dfull('${name}'))))||{})${field}`);

test.describe('remote status in the demo', { tag: ['@demo', '@remote', '@sidebar'] }, () => {
  test('the sample data is there for the three demo projects', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await expect.poll(() => rm(page, 'pixel-notes', '.ci?.state'), { timeout: 10_000 }).toBe('fail');
    expect(await rm(page, 'nebula-app', '.deploy?.state')).toBe('running');
    expect(await rm(page, 'orbit-api', '.release?.problem')).toBe('stale');
  });
  test('marks on project rows and rail chips: failed CI, a building site, a changelog behind', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    const row = (name: string) => page.locator(`#tree .row[data-path="${name}"]`);
    const pixel = await js<string>(page, `dfull('pixel-notes')`);
    const nebula = await js<string>(page, `dfull('nebula-app')`);
    const orbit = await js<string>(page, `dfull('orbit-api')`);
    await expect(row(pixel).locator('.rmk i.fail')).toHaveCount(1, { timeout: 10_000 });
    await expect(row(pixel).locator('.rmk i.fail')).toHaveAttribute('title', 'CI failed: e2e (webkit) failed');
    await expect(row(pixel).locator('.rmk i')).toHaveCount(3); // CI, live, the winget PR
    await expect(row(nebula).locator('.rmk i.run')).toHaveCount(1);
    await expect(row(orbit).locator('.rmk i.warn')).toHaveAttribute('title', 'Changelog not updated');
    // the branch pills end at the same place, whatever each row has after them (1 to 3 marks, a change count, then none)
    const ends = () =>
      js<number[]>(page, `[...new Set([...document.querySelectorAll('#tree .row.repo .br')].filter(b=>b.offsetWidth).map(b=>Math.round(b.getBoundingClientRect().right)))]`);
    await expect.poll(async () => (await ends()).length).toBe(1);
    await js(page, `(()=>{const k=FS.norm(${JSON.stringify(orbit)});window.__rm=REM.by.get(k);REM.by.delete(k);rmPaint()})()`);
    await expect(row(orbit).locator('.rmk')).toHaveCount(0);
    expect((await ends()).length).toBe(1);
    await js(page, `REM.by.set(FS.norm(${JSON.stringify(orbit)}),window.__rm);rmPaint()`);
    // a folder that is not a project has none
    expect(await page.locator(`#tree .row[data-path="${await js<string>(page, `dfull('scripts')`)}"] .rmk`).count()).toBe(0);
    // the rail chip of a project in use carries the same marks
    await js(page, `createTerm({cwd:${JSON.stringify(pixel)},x:60,y:70,link:front,type:'ls'})`);
    await expect(page.locator(`#rail-chips .chip[data-top="${pixel}"] .rmk i.fail`)).toHaveCount(1, { timeout: 10_000 });
    // painting again changes nothing when the data did not change (no row rebuilds)
    const before = await js<number>(page, `(()=>{const m=document.querySelector('#tree .row .rmk');m.dataset.keep='1';rmPaint();return document.querySelectorAll('#tree .rmk[data-keep]').length})()`);
    expect(before).toBe(1);
  });
  test('the changes popover has a Remote section; Ask Claude why types into the Claude window of the project', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    const pixel = await js<string>(page, `dfull('pixel-notes')`);
    const orbit = await js<string>(page, `dfull('orbit-api')`);
    await expect.poll(() => rm(page, 'pixel-notes', '.ci?.state'), { timeout: 10_000 }).toBe('fail');
    await js(page, `openAgent(${JSON.stringify(pixel)},{cmd:'claude'})`);
    await js(page, `showGit(document.querySelector('#tree .row[data-path="${pixel}"]'))`);
    const pop = page.locator('#gpop');
    await expect(pop.locator('.rm-h')).toContainText('Remote');
    await expect(pop.locator('.rm-row', { hasText: 'CI failed' })).toBeVisible();
    await expect(pop.locator('.rm-why')).toContainText('Locator not found');
    await expect(pop.locator('.rm-row', { hasText: 'winget PR #2841' })).toBeVisible();
    await expect(pop.getByRole('button', { name: 'Open logs' })).toBeVisible();
    const agentOf = `tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(pixel)})`;
    const screen = () => js<string>(page, `ckLines(${agentOf},60).join(' ')`);
    // a Claude window waiting on a question is never typed into (digits would pick a menu option)
    await js(page, `ckOf(${agentOf}).st='waiting'`);
    await pop.getByRole('button', { name: 'Ask Claude why' }).click();
    await expect(page.locator('#toast')).toContainText('busy');
    await page.waitForTimeout(800);
    expect(await screen()).not.toContain('CI failed on pixel-notes');
    // a ready one gets the question once
    await js(page, `ckOf(${agentOf}).st='idle'`);
    await js(page, `showGit(document.querySelector('#tree .row[data-path="${pixel}"]'))`);
    await pop.getByRole('button', { name: 'Ask Claude why' }).click();
    await expect.poll(screen, { timeout: 10_000 }).toContain('CI failed on pixel-notes');
    expect((await screen()).split('CI failed on pixel-notes').length - 1).toBe(1);
    // a project whose changelog is behind
    await js(page, `showGit(document.querySelector('#tree .row[data-path="${orbit}"]'))`);
    await expect(pop.locator('.rm-row', { hasText: 'Changelog not updated' })).toBeVisible();
    await expect(pop.getByRole('button', { name: 'Ask Claude why' })).toHaveCount(0);
  });
  test('a push is noticed only on the same branch; the Netlify row says what is live; Refresh during a check runs after it', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    const pixel = await js<string>(page, `dfull('pixel-notes')`);
    const r = `REPOS.get(FS.norm(${JSON.stringify(pixel)}))`;
    // a branch switch that leaves nothing unpushed is not a push
    await js(page, `(()=>{const r=${r};REM.hot.clear();r.ahead=0;r.branch='other';rmPushed(r,2,'main');})()`);
    expect(await js(page, `REM.hot.size`)).toBe(0);
    await js(page, `(()=>{const r=${r};r.branch='main';rmPushed(r,2,'main');})()`);
    expect(await js(page, `REM.hot.size`)).toBe(1);
    // the deploy's own words, not a fixed "Live on Netlify"
    await expect.poll(() => rm(page, 'pixel-notes', '.deploy?.summary'), { timeout: 10_000 }).toBe('Live on Netlify (build skipped)');
    await js(page, `showGit(document.querySelector('#tree .row[data-path="${pixel}"]'))`);
    await expect(page.locator('#gpop .rm-row', { hasText: 'Live on Netlify (build skipped)' })).toBeVisible();
    // Refresh while a check runs: it says so, and runs once that check ends
    const polls = await js<number>(page, `REM.polls`);
    await js(page, `REM.busy=true`);
    await page.locator('#gpop [data-rm=refresh]').click();
    await expect(page.locator('#gpop [data-rm=refresh]')).toContainText('checking');
    await js(page, `(REM.busy=false,rmAgain())`);
    await expect.poll(() => js<number>(page, `REM.polls`)).toBeGreaterThan(polls);
  });
});
