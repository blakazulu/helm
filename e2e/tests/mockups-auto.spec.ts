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
  test('one click asks the Claude in that window for mockups; the button is on Claude windows only', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    const top = await js<string>(page, `dfull('pixel-notes')`);
    await js(page, `openAgent(${JSON.stringify(top)},{cmd:'claude'})`);
    const agent = page.locator('section.tile', { has: page.locator('.ck-bell') }).filter({ hasText: 'pixel-notes' });
    await expect(agent.locator('.ck-mock')).toHaveCount(1);
    expect(await page.locator('section.tile .ck-mock').count()).toBe(await page.locator('section.tile .ck-bell').count());
    await agent.locator('.ck-mock').click();
    await expect.poll(() => js(page, `ckLines(tiles.find(t=>t.kind==='agent'&&t.cwd===${JSON.stringify(top)}),60).join(' ')`), { timeout: 10_000 }).toContain('Make 3 genuinely different HTML mockups');
  });
});
