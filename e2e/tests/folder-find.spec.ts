import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards } from '../fixtures/deck';

/**
 * The head's search button in the Fleet Deck sidebar (Q5, 2026-12-13): it finds a project or a folder by name. In the
 * deck view it filters the cards and the group sections (a group that matches shows all its cards), then lists folders
 * deeper inside the projects (3 levels, listed from disk when it opens) as rows that step the drawer there. In the
 * drawer it filters the level's rows. Escape closes it and shows everything again.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
/** The names of the cards a person can see. */
const cards = (page: Page) => page.locator('#deck-list .pcard:visible').evaluateAll((rs) => rs.map((r) => (r as HTMLElement).dataset.name!));
/** The group sections a person can see. */
const groups = (page: Page) => page.locator('#deck-list>li.deck-grp:not(.deck-tf):visible').allTextContents();
/** The deeper folders the filter lists ("project/path"). */
const deeper = (page: Page) => page.locator('#deck-list .tf-row:visible .nm').allTextContents();

async function nested(page: Page) {
  await sideCards(page);
  await expect.poll(() => groups(page)).toContain('group · 2');
  await page.click('#tsearch-btn');
  const box = page.locator('#tsearch-in');
  // a project inside a group folder: its card and its section show
  await box.fill('INNER');
  await expect.poll(() => cards(page)).toEqual(['inner-proj']);
  expect(await groups(page)).toEqual(['group · 2']);
  // keys and Select all only reach cards that are shown
  expect(await js(page, `visRows().map(r=>baseName(r.dataset.path))`)).toEqual(['inner-proj']);
  // a project one level deeper is the card of the group's folder that holds it (sub), its name a deeper folder
  await box.fill('deepest');
  await expect.poll(() => deeper(page)).toEqual(['sub/deepest-proj']);
  await box.fill('sub');
  await expect.poll(() => cards(page)).toEqual(['sub']);
  // the group's name shows all its cards (in the order the group's folders were listed)
  await box.fill('group');
  await expect.poll(async () => (await cards(page)).sort()).toEqual(['inner-proj', 'sub']);
  // a folder inside a project is listed as a row that opens it
  await box.fill('hidden-src');
  await expect.poll(() => deeper(page)).toEqual(['inner-proj/hidden-src']);
  expect(await cards(page)).toEqual([]);
  // nothing found says so
  await box.fill('zzzz-no-such-folder');
  await expect(page.locator('#deck-list .tf-none')).toHaveText('No project or folder with that name');
  // Escape: everything is back
  await page.keyboard.press('Escape');
  await expect(page.locator('#tsearch')).toBeHidden();
  await expect(page.locator('#deck-list>li.tf-off')).toHaveCount(0);
  expect(await cards(page)).toContain('inner-proj');
  // a deeper folder picked: its project's drawer opens it and the filter closes
  await page.click('#tsearch-btn');
  await box.fill('hidden-src');
  await page.locator('#deck-list .tf-row', { hasText: 'inner-proj/hidden-src' }).click();
  await expect.poll(() => js<string>(page, 'DECK.view+":"+baseName(DECK.top||"")+":"+baseName(document.querySelector("#tree .row.dir.open")?.dataset.path||"")')).toBe('drawer:inner-proj:hidden-src');
  await expect(page.locator('#tsearch')).toBeHidden();
  await sideCards(page);
}

test.describe('@demo @sidebar folder find', () => {
  test('finds projects inside group folders and folders inside projects', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect.poll(() => js(page, 'DECK.on&&REPOS.size>=3'), { timeout: 15_000 }).toBe(true);
    await js(page, `(()=>{for(const f of ['group/inner-proj/hidden-src/a.txt','group/sub/deepest-proj/a.txt'])FILES[f]=ORIG[f]='x';for(const p of ['group/inner-proj','group/sub/deepest-proj'])addRepo(dfull(p),'main');DECK.ents=null;return deckLoad();})()`);
    await nested(page);
    expect(consoleErrors).toEqual([]);
  });

  test('narrows the cards by name, in the drawer the level, and Escape restores them', async ({ preview }) => {
    const page = preview.page;
    await expect.poll(() => js(page, 'DECK.on&&document.querySelectorAll("#deck-list .pcard").length>0'), { timeout: 15_000 }).toBe(true);
    await sideCards(page);
    const all = (await cards(page)).length;
    await page.click('#tsearch-btn');
    await expect(page.locator('#tsearch-in')).toBeFocused();
    await page.locator('#tsearch-in').fill('zzzz-no-such-folder');
    await expect.poll(() => cards(page)).toEqual([]);
    await page.locator('#tsearch-in').fill('ORB');
    await expect.poll(() => cards(page)).toEqual(['orbit-api']);
    // loose files of the root hide while the filter is on, unless their name matches
    expect(await page.locator('#deck-list>li:not(.tf-off)>.row.file').count()).toBe(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#tsearch')).toBeHidden();
    await expect.poll(async () => (await cards(page)).length).toBe(all);
    // in the drawer: its rows, and those of open folders with the folders above them
    await js(page, "deckStep(DEMO_ROOT,'','click')");
    await expect.poll(() => js<number>(page, 'document.querySelectorAll("#tree .row").length')).toBeGreaterThan(0);
    await page.click('#tsearch-btn');
    await page.locator('#tsearch-in').fill('sty');
    await expect.poll(() => page.locator('#tree .row:visible .nm').allTextContents()).toEqual(['styles']);
    await js(page, "deckStep(DEMO_ROOT,'src','click')");
    await page.locator('#tsearch-in').fill('index');
    await expect.poll(() => page.locator('#tree .row:visible .nm').allTextContents()).toEqual(['src', 'index.ts']);
    await page.keyboard.press('Escape');
    await expect(page.locator('#tree li.tf-off')).toHaveCount(0);
    await sideCards(page);
  });
});

test.describe('@app @sidebar folder find in the app', () => {
  test('finds projects inside group folders and folders inside projects', async ({ app, sandbox }) => {
    const { page } = app;
    for (const d of ['group/inner-proj/.git', 'group/inner-proj/hidden-src', 'group/sub/deepest-proj/.git'])
      fs.mkdirSync(path.join(sandbox, d), { recursive: true });
    await expect.poll(() => js(page, 'REAL_READY&&DECK.on&&!!DECK.ents'), { timeout: 30_000 }).toBe(true);
    await js(page, 'DECK.ents=null;deckLoad()');
    await nested(page);
    expect(app.consoleErrors).toEqual([]);
  });
});
