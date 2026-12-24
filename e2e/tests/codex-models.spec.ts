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
  js<{ ok?: boolean; said?: string; error?: string; choices?: string[] }>(page, `novaRunTool('helm_tool',{tool:'codex_model',args:${JSON.stringify(JSON.stringify(args))}})`);
const L = ['low', 'medium', 'high', 'xhigh', 'max'];
const model = (slug: string, name: string, efforts: string[]) => ({ slug, display_name: name, description: 'Older.', visibility: 'list', default_reasoning_level: 'medium', supported_reasoning_levels: efforts.map((effort) => ({ effort })) });
const LIST = { models: [model('gpt-6.3-astra', 'GPT-6.3-Astra', [...L, 'ultra', 'persistent']), model('gpt-6.2-astra', 'GPT-6.2-Astra', L), model('gpt-6.2-sol', 'GPT-6.2-Sol', [...L, 'ultra']), model('gpt-6-luna', 'GPT-6-Luna', L)] };
const CONFIG = '# mine\nmodel = "gpt-6.3-astra" # big\nmodel_reasoning_effort = "medium"\n\n[projects.x]\ntrust_level = "trusted"\n';

async function open(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
  await js(page, "(aiLook=async()=>{},AIC.info={claude:{path:'x',onPath:true,signed:true},codex:{path:'x',onPath:true,signed:true},open:{path:'',onPath:false,signed:null}},aiSet('codex',true),store.set(PF_FOLD,{}),PF.last='agents',openPrefs(),1)");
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

        // Nova: reads it, a kind alone is its newest, and what a model does not have is refused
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
