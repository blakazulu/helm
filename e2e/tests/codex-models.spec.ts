import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Settings > Agents (round 92 C): Claude Code and Codex fold, and the model and effort new Codex sessions start with.
 * The app writes only the sandbox's own .codex\\config.toml; the demo changes only itself.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const map = (page: Page, args: object) =>
  js<{ ok?: boolean; said?: string; error?: string; choices?: string[] }>(page, `novaRunTool('nova_tool',{tool:'codex_model',args:${JSON.stringify(JSON.stringify(args))}})`);
const L = ['low', 'medium', 'high', 'xhigh', 'max'];
const model = (slug: string, name: string, efforts: string[]) => ({ slug, display_name: name, description: 'Older.', visibility: 'list', default_reasoning_level: 'medium', supported_reasoning_levels: efforts.map((effort) => ({ effort })) });
const LIST = { models: [model('gpt-6.3-astra', 'GPT-6.3-Astra', [...L, 'ultra', 'persistent']), model('gpt-6.2-astra', 'GPT-6.2-Astra', L), model('gpt-6.2-sol', 'GPT-6.2-Sol', [...L, 'ultra']), model('gpt-6-luna', 'GPT-6-Luna', L)] };
const CONFIG = '# mine\nmodel = "gpt-6.3-astra" # big\nmodel_reasoning_effort = "medium"\n\n[projects.x]\ntrust_level = "trusted"\n';

async function open(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(page, "(globalThis.__look??=aiLook,aiLook=async()=>{},AIC.info={claude:{path:'x',onPath:true,signed:true},codex:{path:'x',onPath:true,signed:true},open:{path:'',onPath:false,signed:null}},aiSet('codex',true),store.set(PF_FOLD,{}),PF.last='agents',openPrefs(),1)");
  await expect(page.locator('[data-cxm]').first()).toBeVisible();
}

for (const w of ['app', 'demo'] as const)
  test.describe(`Codex models (${w})`, { tag: [`@${w}`, '@agents', '@settings'] }, () => {
    const flow = async (page: Page, config: () => string) => {
      const sw = (id: string) => page.locator(`[data-cxm="${id}"]`), at = () => js<string>(page, "CXM.look.model+' '+CXM.look.effort");
      try {
        await open(page);
        // the newest of each kind first, the older ones behind a link; one is on
        expect(await page.locator('[data-cxm]').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label'))).then((l) => l.filter((x) => x !== 'Terra 6.1'))).toEqual(['Luna 6', 'Sol 6.2', 'Astra 6.3']);
        await expect(sw('gpt-6.3-astra')).toHaveAttribute('aria-checked', 'true');
        await page.locator('[data-act=cxm-old]').click();
        await expect(sw('gpt-6.2-astra')).toBeVisible();

        // another one on: the first goes off, and only the one that is on has a live slider
        await sw('gpt-6.2-sol').click();
        await expect(sw('gpt-6.2-sol')).toHaveAttribute('aria-checked', 'true');
        await expect(page.locator('[data-cxm][aria-checked=true]')).toHaveCount(1);
        await expect(page.locator('[data-cxm-e]:not(:disabled)')).toHaveCount(1);
        const s = page.locator('[data-cxm-e="gpt-6.2-sol"]');
        await expect.poll(at).toBe('gpt-6.2-sol medium');
        await s.focus();
        await page.keyboard.press('End');
        await expect(s).toHaveAttribute('aria-valuetext', 'Ultra');
        await expect.poll(at).toBe('gpt-6.2-sol ultra');
        if (w === 'app') await expect.poll(config).toBe(CONFIG.replace('gpt-6.3-astra', 'gpt-6.2-sol').replace('"medium"', '"ultra"'));
        // each keeps its own effort
        await sw('gpt-6-luna').click();
        await expect.poll(at).toBe('gpt-6-luna medium');
        await sw('gpt-6.2-sol').click();
        await expect.poll(at).toBe('gpt-6.2-sol ultra');

        // folded: the title says what is set, nothing in it takes the focus, and it stays folded
        const head = page.locator('[data-act=ag-fold][data-f=codex]');
        await head.click();
        await expect(head).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('[data-fsum=codex]')).toHaveText('Sol 6.2 at ultra');
        await expect(sw('gpt-6.2-sol')).toBeHidden();
        await js(page, "pfShow('agents')");
        await expect(head).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('[data-act=ag-fold][data-f=claude]')).toHaveAttribute('aria-expanded', 'true');
        await head.click();
        await expect(sw('gpt-6.2-sol')).toBeVisible();

        // Nova AI: reads it, a kind alone is its newest, and what a model does not have is refused
        expect((await map(page, {})).said).toContain('Sol 6.2 at ultra effort');
        expect((await map(page, { model: 'Astra', effort: 'persistent' })).said).toContain('Astra 6.3 at persistent effort');
        await expect(sw('gpt-6.3-astra')).toHaveAttribute('aria-checked', 'true');
        expect((await map(page, { model: 'luna', effort: 'ultra' })).error).toContain('does not have that effort');
        expect((await map(page, { model: 'opus' })).choices).toContain('Sol 6.2');
        expect(await at()).toBe('gpt-6.3-astra persistent');
      } finally {
        await js(page, "(closePrefs(true),aiSet('codex',false),store.set(PF_FOLD,{}),1)");
      }
    };
    // auto-model: several models on, the sliders are limits, and Nova AI can turn it on and off
    const auto = async (page: Page) => {
      const sw = (id: string) => page.locator(`[data-cxm="${id}"]`), cfg = () => js<{ on: boolean; picker: string; models: { id: string; efforts: string[] }[] }>(page, 'cxaCfg()');
      const own = page.locator('[data-sw=codexAuto]');
      try {
        await open(page);
        await expect(own).toHaveAttribute('aria-checked', 'false');
        await own.click();
        await expect(own).toHaveAttribute('aria-checked', 'true');
        await expect(page.locator('[data-cxm][aria-checked=true]')).toHaveCount(3);
        expect((await cfg()).models.map((m) => m.id)).toEqual(['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra']);
        expect((await cfg()).models[1].efforts).toEqual(['low', 'medium', 'high']);
        // a limit goes to max at most: ultra and persistent are not for picking
        const s = page.locator('[data-cxm-e="gpt-6.3-astra"]');
        await s.focus();
        await page.keyboard.press('End');
        await expect(s).toHaveAttribute('aria-valuetext', 'Max');
        await expect.poll(async () => (await cfg()).models[2].efforts.at(-1)).toBe('max');
        // luna off still picks; the last one stays on
        await sw('gpt-6-luna').click();
        await sw('gpt-6.2-sol').click();
        await sw('gpt-6.3-astra').click();
        await expect(sw('gpt-6.3-astra')).toHaveAttribute('aria-checked', 'true');
        expect(await cfg()).toMatchObject({ on: true, picker: 'gpt-6-luna', models: [{ id: 'gpt-6.3-astra' }] });
        await expect(page.locator('[data-fsum=codex]')).toHaveText('Auto-model, 1 model');
        expect((await map(page, {})).said).toContain('Astra 6.3 up to max');
        expect((await map(page, { model: 'sol' })).error).toContain('Auto-model is on');
        expect((await map(page, { auto: false })).said).toContain('off');
        await expect(own).toHaveAttribute('aria-checked', 'false');
        await expect(page.locator('[data-cxm][aria-checked=true]')).toHaveCount(1);
        expect((await cfg()).on).toBe(false);
      } finally {
        await js(page, "(SET.codexAuto=false,applySettings(true),store.set(CXA_KEY,null),closePrefs(true),aiSet('codex',false),1)");
      }
    };
    const files = (sandbox: string) => {
      const dir = path.join(sandbox, '.codex');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'config.toml'), CONFIG);
      fs.writeFileSync(path.join(dir, 'models_cache.json'), JSON.stringify(LIST));
    };
    if (w === 'app') {
      test('auto-model: the switches, the limits and Nova AI', async ({ app, sandbox }) => {
        files(sandbox);
        await auto(app.page);
      });
      test('auto-model: each message of a Codex window runs on the model Nova picked', async ({ app, sandbox }) => {
        const { page } = app, ai = path.join(sandbox, 'ai'), bin = path.join(ai, 'codex.cmd');
        const text = (n: string) => js<string>(page, `(b=>Array.from({length:b.length},(_,i)=>b.getLine(i).translateToString(true)).join('\\n'))(globalThis.${n}.term.buffer.active)`);
        files(sandbox);
        fs.mkdirSync(ai, { recursive: true });
        fs.writeFileSync(bin, `@echo off\r\n"${process.execPath}" "${path.resolve('fixtures', 'fake-codex.mjs')}" %*\r\n`);
        try {
          await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
          await js(page, "(aiLook=globalThis.__look||aiLook)().then(()=>{if(!aiHere('codex'))throw Error('no codex: '+JSON.stringify(AIC.info));aiSet('codex',true);SET.codexAuto=true;return aiOpen('codex',rootPath)}).then(t=>{globalThis.__c=t;return 1})");
          await expect.poll(() => text('__c'), { timeout: 30_000 }).toContain('ALL DONE');
          const ran = (await text('__c')).split('\n').filter((l) => l.startsWith('RAN')).map((l) => l.trim());
          // last on each line: what the hook for Codex's own helpers makes of a model that is off, at a level over the limit
          // the third pick is refused by Codex, so that message ran as it was sent
          expect(ran).toEqual(['RAN gpt-6-luna high id no-key tool', 'RAN gpt-6.2-sol high id no-key tool', 'RAN gpt-6.3-astra medium id no-key tool'].map((l) => l + ' gpt-6.2-sol/high'));
          // a closed window's key opens nothing any more
          const key = await js<string>(page, '__c.cxKey'), port = Number(/127\.0\.0\.1:(\d+)/.exec((await text('__c')).replace(/\n/g, ''))![1]);
          const knock = (headers: Record<string, string>) => new Promise<boolean>((ok) => { const s = new WebSocket(`ws://127.0.0.1:${port}`, { headers } as never); s.onopen = () => (s.close(), ok(true)); s.onerror = () => ok(false); });
          expect(await knock({ Authorization: 'Bearer ' + key })).toBe(true);
          expect(await knock({ Authorization: 'Bearer ' + key, Origin: 'http://localhost' })).toBe(false);
          expect(await knock({})).toBe(false);
          await js(page, '(closeTile(__c),1)');
          await expect.poll(() => knock({ Authorization: 'Bearer ' + key })).toBe(false);
          // no app server here: Codex opens as usual
          fs.writeFileSync(bin, '@echo off\r\nif "%1"=="app-server" exit /b 1\r\necho PLAIN CODEX\r\n');
          await js(page, "aiOpen('codex',rootPath).then(t=>{globalThis.__c=t;return 1})");
          await expect.poll(() => text('__c'), { timeout: 30_000 }).toContain('PLAIN CODEX');
          expect(await text('__c')).not.toContain('--remote');
        } finally {
          await js(page, "(SET.codexAuto=false,applySettings(true),aiSet('codex',false),tiles.filter(t=>t.ai==='codex').forEach(t=>closeTile(t)),1)");
        }
      });
    } else test('auto-model: the switches, the limits and Nova AI', async ({ preview }) => auto(preview.page));
    if (w === 'app')
      test('one model is on, with its own effort, and the sections fold', async ({ app, sandbox }) => {
        const dir = path.join(sandbox, '.codex'), file = path.join(dir, 'config.toml');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, CONFIG);
        fs.writeFileSync(path.join(dir, 'models_cache.json'), JSON.stringify(LIST));
        await flow(app.page, () => fs.readFileSync(file, 'utf8'));
      });
    else test('one model is on, with its own effort, and the sections fold', async ({ preview }) => flow(preview.page, () => ''));
  });
