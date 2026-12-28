import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { APP_EXE, sandboxData } from '../fixtures/paths';

/** The first run's setup (round 88 A, part 597), and what it adds to Claude Code and Codex. Never opens by itself here. */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const el = (page: Page, s: string) => page.locator(`.nwz.su ${s}`);
const next = (page: Page) => el(page, '[data-go=next]').click();
const title = (page: Page) => el(page, '[data-nwz=t]');
const open = async (page: Page) => {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&tiles.length>0'), { timeout: 30_000 }).toBe(true);
  expect(await js(page, 'suOpen()')).toBe(true);
  await expect(title(page)).toHaveText('Where are your projects?');
};

for (const w of ['app', 'demo'] as const)
  test.describe(`First-run setup (${w})`, { tag: [`@${w}`, '@onboarding', '@agents'] }, () => {
    const flow = async (page: Page, errors: string[]) => {
      await js(page, "(aiLook=async()=>{AIC.info={claude:{path:'x',onPath:true,signed:true},codex:{path:'x',onPath:true,signed:true},open:{path:'',onPath:false,signed:null}};aiPaint();},1)");
      await open(page);
      expect(await js(page, 'store.get(SU_KEY)')).toBe('open');
      await next(page);
      await expect(el(page, '.ai-ln[data-id=open]').getByRole('button', { name: 'Install' })).toBeVisible();
      // read before the first agent window opens
      await expect(el(page, '.note').filter({ hasText: 'Agents work without asking for permission' })).toContainText('They run commands and change files without asking. You can turn this off in Settings > Agents.');
      // extras follow the agents that are on
      await el(page, '.ai-ln[data-id=codex] [role=switch]').click();
      await next(page);
      await expect(el(page, '[data-su=hooks]')).toBeVisible();
      await expect(el(page, '[data-su=codex]')).toHaveCount(0);
      // Nova AI off: her voice step is passed over
      await el(page, '[data-step="3"]').click();
      await el(page, '[data-su=nova]').click();
      await next(page);
      await expect(title(page)).toHaveText('Make Nova yours');
      await el(page, '[data-su=size][data-v="19"]').click();
      expect(await js(page, 'SET.size')).toBe(19);
      // the last page says what is really in: the extras step was left without Continue
      await el(page, '[data-go=later]').click();
      await expect(el(page, '.sum .r').filter({ hasText: 'Agent extras' })).toContainText('None');
      await js(page, 'aiOpenFirst=async()=>null');
      await next(page);
      await expect(page.locator('.nwz')).toHaveCount(0);
      expect(await js(page, '[store.get(SU_KEY),AIC.on.join(),dialogOpen,NWZ.su].join()')).toBe('1,claude,false,false');
      await js(page, "(SET.nova=true,SET.size=16,applySettings(true),1)");
      expect(errors).toEqual([]);
    };
    if (w === 'app') test('steps, what they save and the end', async ({ app }) => flow(app.page, app.consoleErrors));
    else test('steps, what they save and the end', async ({ preview }) => flow(preview.page, preview.consoleErrors));
  });

test.describe('First-run setup: agent extras (app)', { tag: ['@app', '@onboarding', '@agents', '@settings'] }, () => {
  test('Continue adds the hooks and mods, Settings takes them out, and Codex events mark the window', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const { page } = app;
    const claude = path.join(sandbox, '.claude', 'settings.json'), codex = path.join(sandbox, '.codex', 'hooks.json');
    for (const f of [claude, codex]) fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(claude, '{"model":"opus"}');
    fs.writeFileSync(codex, '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"echo mine"}]}]}}');
    fs.mkdirSync(path.join(sandbox, 'ai'), { recursive: true });
    fs.writeFileSync(path.join(sandbox, 'ai', 'claude.cmd'), '@echo {"loggedIn":false}\r\n');
    fs.writeFileSync(path.join(sandbox, 'ai', 'codex.cmd'), '@if "%1"=="login" exit /b 0\r\n@echo fake-codex\r\n');
    // what an earlier test chose is forgotten: a first run again
    await js(page, "(store.set(AI_ASKED,null),AIC.on=['claude'],1)");
    await open(page);
    await expect.poll(() => js(page, 'AIC.on.join()'), { timeout: 20_000 }).toBe('claude,codex');
    await next(page);
    await next(page);
    await expect(el(page, '[data-su=codex]')).toBeVisible();
    // nothing is written before Continue
    expect(fs.readFileSync(claude, 'utf8')).toBe('{"model":"opus"}');
    await next(page);
    await expect.poll(() => fs.readFileSync(codex, 'utf8'), { timeout: 15_000 }).toContain('--codex-hook');
    const c = JSON.parse(fs.readFileSync(claude, 'utf8'));
    expect(c.model).toBe('opus');
    expect(JSON.stringify(c.hooks)).toContain('--agent-hook');
    expect(c.env.CLAUDE_CODE_PLUGIN_DIRS.split(';')).toHaveLength(2);
    expect(fs.existsSync(path.join(sandbox, '.claude', 'mods', 'watch', 'hooks', 'register.tsx'))).toBe(true);
    expect(fs.readFileSync(codex, 'utf8')).toContain('echo mine');
    await js(page, "(aiOpenFirst=async()=>null,nwzEnd('done'),1)");

    // a Codex window follows Codex's own events; the same hook under another agent says nothing
    await js(page, "aiOpen('codex',rootPath).then(t=>{window.__t=t;return 1})");
    const [aid, dir] = await js<string[]>(page, '[__t.aid,CK.dir]');
    const hook = (event: string, ai: string) =>
      execFileSync(APP_EXE, ['--codex-hook'], { input: JSON.stringify({ hook_event_name: event, session_id: '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000' }), env: { ...process.env, NOVA_AGENT_ID: aid, NOVA_AGENT_DIR: dir, NOVA_AI: ai } });
    const state = () => js(page, "__t.aiSt||''");
    hook('UserPromptSubmit', '');
    await page.waitForTimeout(500);
    expect(await state()).toBe('');
    hook('UserPromptSubmit', 'codex');
    await expect.poll(state).toBe('working');
    hook('PermissionRequest', 'codex');
    await expect.poll(state).toBe('waiting');
    expect(await js(page, "__t.el.classList.contains('need')&&novaWinInfo(__t).state")).toBe('waiting');
    hook('Stop', 'codex');
    await expect.poll(state).toBe('done');
    expect(await js(page, '__t.sid')).toBe('0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000');

    // Settings > Agents takes them out again
    await js(page, "PF.last='agents';openPrefs();1");
    await page.locator('.prefs [data-act=codex-hooks]').click();
    await expect(page.locator('.prefs [data-out=codexhooks]')).toHaveText('Not installed');
    await page.locator('.prefs [data-act=mods-remove]').click();
    await page.locator('.dlg').getByRole('button', { name: 'Remove' }).click();
    // the question closed Settings: open again, it says so
    await expect.poll(() => js(page, "desktop.nova.modsLook().then(l=>l.some(m=>m.state==='on'))")).toBe(false);
    await js(page, "PF.last='agents';openPrefs();1");
    await expect(page.locator('.prefs [data-out=mods]')).toHaveText('Not installed');
    expect(JSON.parse(fs.readFileSync(codex, 'utf8'))).toEqual({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } });
    expect(JSON.parse(fs.readFileSync(claude, 'utf8')).env).toBeUndefined();
    expect(fs.readdirSync(path.join(sandboxData(sandbox), 'backups')).some((f) => f.startsWith('codex-hooks-'))).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });
});
