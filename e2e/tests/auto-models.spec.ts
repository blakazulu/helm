import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The models the auto-model mod may use (round 18 variant 1): the gear in a Claude window's row changes that session
 * only, Settings > Agents changes every session, and the newer choice counts. Without the mod there is neither.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const win = (n: string) => `tiles.find(t=>t.el.classList.contains('e2e-${n}'))`;

test.describe('the models auto-model may use (demo)', { tag: ['@demo', '@cockpit', '@settings'] }, () => {
  test.beforeEach(async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await js(page, `document.querySelector('.banner')?.remove()`);
    await js(page, `[['a','nebula-app',20],['b','pixel-notes',640]].forEach(([n,p,x])=>{const t=openAgent(dfull(p),{cmd:'claude',x,y:30,w:600,h:520});t.el.classList.add('e2e-'+n);clearTimeout(t.wkT);})`);
  });

  test('the gear changes one session, Settings all of them, and after that a session can change again', async ({ preview }) => {
    const { page } = preview;
    const gear = page.locator('.e2e-a .wk-gear');
    const panel = page.locator('.am-p');
    const sw = (m: string) => panel.locator(`[data-am-m=${m}]`);
    // the window's title: the middle of its bar is its git chip, whose menu takes the focus a frame after it opens
    await page.locator('.e2e-a .bar > b').click();
    await gear.click();
    await expect(panel).toContainText('Follows Settings');
    await expect(sw('fable')).toHaveAttribute('aria-checked', 'false');
    await expect(panel.locator('.am-m').nth(3)).toContainText('Off. Opus does this work');
    // shown at once, with a ring until Claude has answered, and nothing else can be clicked in between
    await sw('fable').click();
    expect(await js(page, `[...AM.p.querySelectorAll('.pend [data-am-m],[data-am-m]:disabled')].map(b=>b.dataset.amM).join()`)).toBe('haiku,sonnet,opus,fable');
    await expect(sw('fable')).toHaveAttribute('aria-checked', 'true');
    await expect(panel).toContainText('This session has its own choice');
    expect(await js(page, `[${win('a')},${win('b')}].map(t=>t.wk.auto.models.join()+' '+t.wk.auto.own)`)).toEqual(['haiku,sonnet,opus,fable true', 'haiku,sonnet,opus false']);
    expect(await js(page, `AM.all.join()`)).toBe('haiku,sonnet,opus');

    // every session, the one with its own choice too; Settings closes the panel
    await js(page, `(PF.last='agents',openPrefs())`);
    await expect(panel).toHaveCount(0);
    const all = page.locator('.prefs [data-am=all]');
    await all.locator('[data-am-m=sonnet]').click();
    await expect(all.locator('.am-m').nth(1)).toContainText('Off. Opus does this work');
    await expect.poll(() => js(page, `[${win('a')},${win('b')}].map(t=>t.wk.auto.models.join()+' '+t.wk.auto.own)`)).toEqual(['haiku,opus false', 'haiku,opus false']);
    await js(page, `closePrefs(true)`);

    // its own again, and back to the one in Settings
    await gear.click();
    await sw('fable').click();
    await expect.poll(() => js(page, `${win('a')}.wk.auto.own`)).toBe(true);
    await panel.locator('[data-am=reset]').click();
    await expect(panel).toContainText('Follows Settings');
    expect(await js(page, `${win('a')}.wk.auto.models.join()`)).toBe('haiku,opus');
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the last model stays on; the panel follows its gear, and goes with Escape, its window or an older mod', async ({ preview }) => {
    const { page } = preview;
    const panel = page.locator('.am-p');
    const gear = page.locator('.e2e-b .wk-gear');
    await page.locator('.e2e-b .bar > b').click();
    // from the keyboard: at once, with the focus inside, and it stays there; Escape gives it back
    await gear.focus();
    await page.keyboard.press('Enter');
    const held = `AM.p?getComputedStyle(AM.p).opacity+AM.p.contains(document.activeElement):'no panel'`;
    expect(await js(page, held)).toBe('1true');
    await js(page, `new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    expect(await js(page, held)).toBe('1true');
    for (const m of ['haiku', 'sonnet']) {
      await panel.locator(`[data-am-m=${m}]`).click();
      await expect(panel.locator(`[data-am-m=${m}]`)).toHaveAttribute('aria-checked', 'false');
      await expect(panel.locator('.pend')).toHaveCount(0);
    }
    await expect(panel.locator('[data-am-m=opus]')).toBeDisabled();
    expect(await js(page, `amToggle(['opus'],'opus').join()`)).toBe('opus');
    // auto-model's label changes width: the panel stays open, above its gear
    await js(page, `(t=>wkSet(t,{...t.wk,auto:{...t.wk.auto,label:'A much longer label'}}))(${win('b')})`);
    await expect
      .poll(() => js(page, `(wkCells(${win('b')}),Math.abs(AM.p.offsetTop+AM.p.offsetHeight+8-AM.g.getBoundingClientRect().top)<2)`))
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    expect(await js(page, `document.activeElement===${win('b')}.slEl.querySelector('.wk-gear')`)).toBe(true);
    await gear.click();
    await js(page, `closeTile(${win('b')})`);
    await expect(panel).toHaveCount(0);
    // an older auto-model says no models: its button stays, the gear goes
    await js(page, `(t=>wkSet(t,{...t.wk,auto:{...t.wk.auto,models:[]}}))(${win('a')})`);
    await expect(page.locator('.e2e-a .wk-gear')).toBeHidden();
    await expect(page.locator('.e2e-a .wk-auto')).toBeVisible();
    expect(preview.consoleErrors).toEqual([]);
  });

  test('who stands in for a model that is off, and what is read from a mod', async ({ preview }) => {
    const { page } = preview;
    expect(await js(page, `[amFor('sonnet',['haiku','opus','fable']),amFor('fable',['haiku','sonnet']),amFor('opus',['haiku','fable'])]`)).toEqual(['Opus', 'Sonnet', 'Fable']);
    expect(await js(page, `[amKnown(['fable','x',3,'haiku']).join(),amKnown('opus').length,amKnown(null).length]`)).toEqual(['haiku,fable', 0, 0]);
  });
});

test.describe('the models auto-model may use (app)', { tag: ['@app', '@cockpit', '@settings'] }, () => {
  test('Settings shows them only with the mod, and saves for every session; a click in a window is for its mod', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js(page, `REAL&&!!SL.path&&tiles.some(t=>t.term)`), { timeout: 30_000 }).toBe(true);
    const all = page.locator('.prefs [data-am=all]');
    const open = () => js(page, `(PF.last='agents',openPrefs())`);
    await open();
    await expect(page.locator('.prefs [data-out=hooks]')).not.toHaveText('Checking…');
    await expect(all).toHaveCount(0);
    await js(page, `closePrefs(true)`);

    // the mod was used here: its folder exists
    const dir = path.join(sandbox, '.claude', 'auto-model');
    fs.mkdirSync(dir, { recursive: true });
    await open();
    await expect(all.locator('[aria-checked=true]')).toHaveCount(3);
    await all.locator('[data-am-m=fable]').click();
    const file = path.join(dir, 'settings.json');
    await expect.poll(() => fs.existsSync(file)).toBe(true);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(saved.models).toEqual(['haiku', 'sonnet', 'opus', 'fable']);
    expect(Math.abs(Date.now() - saved.at)).toBeLessThan(60_000);
    await js(page, `closePrefs(true)`);
    // Rust takes models only, and at least one
    for (const bad of [[], ['opus', 'gpt']]) expect(await js(page, `desktop.helm.setAutoModels(${JSON.stringify(bad)}).then(()=>'saved',()=>'refused')`)).toBe('refused');

    // a window with a mod: its gear writes a click for that session, and nothing for the others
    await js(page, `(t=>{t.el.classList.add('e2e-a');t.wkOn=true;})(openAgent(${JSON.stringify(path.join(sandbox, 'alpha'))},{cmd:'echo hi',w:800,h:560}))`);
    const aid = await js<string>(page, `${win('a')}.aid`);
    const agents = await js<string>(page, 'CK.dir');
    const work = (models: string[], own: boolean) =>
      fs.writeFileSync(
        path.join(agents, `${aid}.e2e-s1.work`),
        JSON.stringify({ v: 1, id: aid, session: 'e2e-s1', ts: Date.now(), cache: {}, auto: { enabled: true, label: 'Opus·med', reason: 'x', models, own }, agents: [], items: [], waiting: [], busy: {}, ended: [] }),
      );
    work(['opus'], false);
    await page.locator('.e2e-a .wk-gear').click({ timeout: 10_000 });
    await page.locator('.am-p [data-am-m=haiku]').click();
    const clicks = path.join(agents, `${aid}.e2e-s1.do`);
    await expect.poll(() => fs.existsSync(clicks), { timeout: 10_000 }).toBe(true);
    expect(JSON.parse(fs.readFileSync(clicks, 'utf8')).list).toMatchObject([{ act: 'models', models: ['haiku', 'opus'] }]);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(saved);
    work(['haiku', 'opus'], true);
    await expect(page.locator('.am-p')).toContainText('This session has its own choice', { timeout: 10_000 });
    expect(app.consoleErrors).toEqual([]);
  });
});
