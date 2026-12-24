import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The models the auto-model mod may use and the highest effort of each (rounds 18 variant 1 and 83 variant C): the gear in a Claude window's row changes that session
 * only, Settings > Agents changes every session, and the newer choice counts. Without the mod there is neither.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const win = (n: string) => `tiles.find(t=>t.el.classList.contains('e2e-${n}'))`;

test.describe('the models auto-model may use (demo)', { tag: ['@demo', '@cockpit', '@settings'] }, () => {
  test.beforeEach(async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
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
    expect(await js(page, `AM.all.models.join()`)).toBe('haiku,sonnet,opus');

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
    expect(await js(page, `amToggle(['opus'],'opus',AM_FOUR).join()`)).toBe('opus');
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
    // a model that came later stands in only when nothing else is on; names and versions are checked before they are drawn
    expect(await js(page, `[amFor('fable',['haiku','lyra']),amFor('opus',['lyra']),amFor('lyra',['sonnet','opus'])]`)).toEqual(['Haiku', 'Lyra', 'Opus']);
    expect(await js(page, `amChoice({models:['opus','<b>'],efforts:{opus:'max',haiku:'huge'},list:[{line:'opus',version:'<i>'},{line:'<b>'},{line:'opus'},null,{line:'haiku',version:'5.5'}]})`)).toEqual({
      models: ['opus'],
      efforts: { opus: 'max', haiku: 'high' },
      list: [{ line: 'opus', version: '' }, { line: 'haiku', version: '5.5' }],
    });
  });

  test('a slider is the highest effort of its model: one session in the gear, every session in Settings', async ({ preview }) => {
    const { page } = preview;
    const panel = page.locator('.am-p');
    const range = (m: string) => panel.locator(`[data-am-e=${m}]`);
    const both = () => js(page, `[${win('a')},${win('b')}].map(t=>t.wk.auto.efforts.opus+' '+t.wk.auto.own)`);
    await page.locator('.e2e-a .bar > b').click();
    await page.locator('.e2e-a .wk-gear').click();
    await expect(panel.locator('.am-m').nth(2)).toContainText('Opus 5.6');
    expect(await js(page, `[...AM.p.querySelectorAll('[data-am-e]')].map(r=>r.getAttribute('aria-valuetext')+r.disabled)`)).toEqual(['Highfalse', 'Highfalse', 'Highfalse', 'Hightrue']);

    // three quick moves are one save, with the last level
    await js(page, `(globalThis.__sent=[],globalThis.__set=amSet,amSet=(t,c,m)=>{__sent.push(m+':'+c?.efforts?.[m]);__set(t,c,m);})`);
    await range('opus').focus();
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft']) await page.keyboard.press(key);
    await expect(range('opus')).toHaveAttribute('aria-valuetext', 'Extra high');
    await expect(panel).toContainText('This session has its own choice');
    await expect(range('opus')).toBeEnabled();
    expect(await js(page, `__sent`)).toEqual(['opus:xhigh']);
    expect(await both()).toEqual(['xhigh true', 'high false']);
    await expect(range('opus')).toBeFocused();

    // held down: what the mod says meanwhile does not move it, and nothing is saved until it is let go
    const box = (await range('haiku').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 2, box.y + box.height / 2, { steps: 4 });
    await js(page, `(t=>wkSet(t,{...t.wk,auto:{...t.wk.auto,label:'x'}}))(${win('a')})`);
    await page.waitForTimeout(600);
    await expect(range('haiku')).toHaveAttribute('aria-valuetext', 'Low');
    expect(await js(page, `__sent.length`)).toBe(1);
    await page.mouse.up();
    // taken up again before it is saved: it waits for the hand
    const at = (await range('haiku').boundingBox())!;
    await page.mouse.move(at.x + 8, at.y + at.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(600);
    expect(await js(page, `__sent.length`)).toBe(1);
    await page.mouse.up();
    await expect.poll(() => js(page, `${win('a')}.wk.auto.efforts.haiku`)).toBe('low');

    // turning a model on frees its slider
    await expect(range('opus')).toBeEnabled();
    await panel.locator('[data-am-m=fable]').click();
    await expect(range('fable')).toBeEnabled();

    // Settings: every session, and closing it saves a level at once
    await js(page, `(PF.last='agents',openPrefs())`);
    const all = page.locator('.prefs [data-am=all]');
    await all.locator('[data-am-e=opus]').focus();
    await page.keyboard.press('End');
    expect(await js(page, `(closePrefs(true),AM.all.efforts.opus)`)).toBe('max');
    await expect.poll(both).toEqual(['max false', 'max false']);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('an older mod says no limits: switches and no sliders', async ({ preview }) => {
    const { page } = preview;
    await js(page, `(t=>wkSet(t,{...t.wk,auto:{...t.wk.auto,...amChoice({models:['haiku','opus']})}}))(${win('a')})`);
    await page.locator('.e2e-a .bar > b').click();
    await page.locator('.e2e-a .wk-gear').click();
    await expect(page.locator('.am-p [data-am-m]')).toHaveCount(4);
    await expect(page.locator('.am-p [data-am-e]')).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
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
    // a level is saved with the models; the mod's list gives the versions, and a model Helm does not know, off
    // locked while the click before is being saved
    await expect(all.locator('[data-am-e=opus]')).toBeEnabled();
    await expect.poll(() => js(page, 'AM.busy')).toBe(false);
    await all.locator('[data-am-e=opus]').focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => JSON.parse(fs.readFileSync(file, 'utf8')).efforts.opus).toBe('xhigh');
    await js(page, `closePrefs(true)`);
    fs.writeFileSync(path.join(dir, 'models.json'), JSON.stringify({ at: Date.now(), models: [...['haiku', 'sonnet', 'opus', 'fable'].map((line) => ({ line, version: '5.9' })), { line: 'lyra', version: '1' }] }));
    await open();
    await expect(all.locator('.am-m').nth(2)).toContainText('Opus 5.9');
    await expect(all.locator('.am-m').nth(4)).toContainText('New, no guidance yet');
    await expect(all.locator('[data-am-m=lyra]')).toHaveAttribute('aria-checked', 'false');
    await js(page, `closePrefs(true)`);
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
    // Rust takes models and levels only, and at least one model
    expect(await js(page, `desktop.helm.setAutoModels(['opus'],{opus:'huge'}).then(()=>'saved',()=>'refused')`)).toBe('refused');
    for (const bad of [[], ['opus', 'gpt']]) expect(await js(page, `desktop.helm.setAutoModels(${JSON.stringify(bad)},{}).then(()=>'saved',()=>'refused')`)).toBe('refused');

    // a window with a mod: its gear writes a click for that session, and nothing for the others
    await js(page, `(t=>{t.el.classList.add('e2e-a');t.wkOn=true;})(openAgent(${JSON.stringify(path.join(sandbox, 'alpha'))},{cmd:'echo hi',w:800,h:560}))`);
    const aid = await js<string>(page, `${win('a')}.aid`);
    const agents = await js<string>(page, 'CK.dir');
    const work = (models: string[], own: boolean) =>
      fs.writeFileSync(
        path.join(agents, `${aid}.e2e-s1.work`),
        JSON.stringify({ v: 1, id: aid, session: 'e2e-s1', ts: Date.now(), cache: {}, auto: { enabled: true, label: 'Opus·med', reason: 'x', models, own, efforts: { haiku: 'medium', opus: 'max' }, list: [{ line: 'haiku', version: '5.5' }, { line: 'opus', version: '5.6' }] }, agents: [], items: [], waiting: [], busy: {}, ended: [] }),
      );
    work(['opus'], false);
    await page.locator('.e2e-a .wk-gear').click({ timeout: 10_000 });
    await page.locator('.am-p [data-am-m=haiku]').click();
    const clicks = path.join(agents, `${aid}.e2e-s1.do`);
    await expect.poll(() => fs.existsSync(clicks), { timeout: 10_000 }).toBe(true);
    expect(JSON.parse(fs.readFileSync(clicks, 'utf8')).list).toMatchObject([{ act: 'models', models: ['haiku', 'opus'], efforts: { haiku: 'medium', opus: 'max' } }]);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(kept);
    work(['haiku', 'opus'], true);
    await expect(page.locator('.am-p')).toContainText('This session has its own choice', { timeout: 10_000 });
    expect(app.consoleErrors).toEqual([]);
  });
});
