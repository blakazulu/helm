import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Claude Code, Codex and OpenCode (round 87 A and D): the first-launch choice, Settings > Agents, and their windows.
 * In sandbox mode only the fake programs in `<sandbox>\ai` count. Never installs anything.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const menuNames = (page: Page) => page.locator('.menu.on .mi .nm').allTextContents();

test.describe('AI agents (app)', { tag: ['@app', '@agents'] }, () => {
  test('finds each agent, starts Codex by its path, and returns to its session', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    const ai = path.join(sandbox, 'ai');
    fs.mkdirSync(ai, { recursive: true });
    fs.writeFileSync(path.join(ai, 'claude.cmd'), '@echo {"loggedIn":false}\r\n');
    fs.writeFileSync(path.join(ai, 'codex.cmd'), '@if "%1"=="login" exit /b 0\r\n@echo fake-codex %*\r\n');
    await js(page, 'aiLook(true)');
    expect(await js(page, "AIS.map(a=>[!!AIC.info[a.id].path,AIC.info[a.id].signed])")).toEqual([[true, false], [true, true], [false, null]]);

    // off until turned on; an agent that is not here opens nothing
    expect(await js(page, 'AIC.on.join()')).toBe('claude');
    expect(await js(page, "aiOpen('open',rootPath)")).toBeNull();
    const text = "(t=>{let s='';const b=t.term.buffer.active;for(let i=0;i<b.length;i++)s+=b.getLine(i).translateToString(true)+'\\n';return s;})";
    await js(page, "(aiSet('codex',true),aiOpen('codex',rootPath).then(t=>{window.__t=t;return 1}))");
    await expect.poll(() => js<string>(page, text + '(__t)'), { timeout: 20_000 }).toMatch(/^fake-codex/m);
    expect(await js(page, '[__t.kind,__t.ai,__t.label.split(" ")[0],__t.color].join()')).toBe('term,codex,Codex,#7AA2FF');

    // its session, from the file Codex writes; the layout keeps it
    const id = '01999999-1111-7222-8333-444444444444', cwd = await js<string>(page, '__t.cwd'), ts = new Date().toISOString();
    const dir = path.join(sandbox, '.codex', 'sessions', '2026', '12', '24');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `rollout-${id}.jsonl`), JSON.stringify({ timestamp: ts, type: 'session_meta', payload: { id, cwd, timestamp: ts, source: 'cli' } }) + '\n');
    await js(page, '(__t.aiAsk=0,aiSession(__t))');
    expect(await js(page, '__t.sid')).toBe(id);
    await expect.poll(() => js<string>(page, "JSON.stringify((store.get('canvas-terminal-layout')||[]).filter(s=>s.ai).map(s=>[s.ai,s.sid]))")).toBe(JSON.stringify([['codex', id]]));
    await js(page, "aiOpen('codex',rootPath,{sid:__t.sid}).then(t=>{window.__r=t;return 1})");
    await expect.poll(() => js<string>(page, text + '(__r)'), { timeout: 20_000 }).toMatch(new RegExp('^fake-codex [\\s\\S]*resume ' + id, 'm'));

    // Nova types no command into it
    expect((await js<{ error?: string }>(page, 'cmTarget({window:__t.wid},{})')).error).toContain('Codex window');
  });
});

for (const w of ['app', 'demo'] as const)
  test.describe(`AI agents: the menus and cards (${w})`, { tag: [`@${w}`, '@agents', '@sidebar'] }, () => {
    const flow = async (page: Page) => {
      await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&tiles.length>0'), { timeout: 30_000 }).toBe(true);
      await js(page, "(aiLook=async()=>{},AIC.info={claude:{path:'x',onPath:true,signed:true},codex:{path:'x',onPath:true,signed:true},open:{path:'',onPath:false,signed:null}},aiSet('codex',true),1)");
      await page.locator('#new-btn').click();
      await expect(page.locator('.menu.on')).toBeVisible();
      expect((await menuNames(page)).slice(0, 2)).toEqual(['Claude Code', 'Codex']);
      await page.keyboard.press('Escape');
      await expect(page.locator('.pcard').first().locator('.qa-btn.ai')).toHaveCount(2);
      // off again: gone from the cards
      await js(page, "aiSet('codex',false)");
      await expect(page.locator('.pcard').first().locator('.qa-btn.ai')).toHaveCount(1);
      // Settings > Agents: an agent's own settings, and Claude's models, only while it is on
      await js(page, "(AM.all??=amChoice({models:['opus']}),PF.last='agents',openPrefs(),1)");
      const titles = () => page.locator('.pf-body .pf-card-t').allTextContents();
      const sw = (id: string) => page.locator(`.pf-body .ai-ln[data-id="${id}"] [data-ai=on]`);
      // Claude's models show too where the auto-model mod is
      expect((await titles()).filter((t) => /Claude/.test(t))).not.toHaveLength(0);
      await sw('codex').click();
      expect((await titles()).includes('Codex')).toBe(w === 'app');
      await sw('claude').click();
      expect(await titles()).toEqual(w === 'app' ? ['Your agents', 'Codex'] : ['Your agents']);
      await expect(sw('claude')).toBeFocused();
      await sw('claude').click();
      // Claude's models show too where the auto-model mod is
      expect((await titles()).filter((t) => /Claude/.test(t))).not.toHaveLength(0);
    };
    if (w === 'app') test('the + menu and the cards', async ({ app }) => flow(app.page));
    else test('the + menu and the cards', async ({ preview }) => flow(preview.page));
  });
