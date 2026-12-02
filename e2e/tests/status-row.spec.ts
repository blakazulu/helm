import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { APP_EXE, sandboxData } from '../fixtures/paths';

/**
 * Claude Code's status line as Helm's own row (round 16 variant 1): the last row of a Claude window. In the app, a
 * Claude that Helm starts gets a settings file whose status line is `helm.exe --status-line`: it keeps the row's
 * numbers, runs the user's own status line unseen, and prints nothing.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('the status row of a Claude window (demo)', { tag: ['@demo', '@cockpit'] }, () => {
  test('model, context, git and limits; problems show in full; it goes when Claude ends', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await js(page, `(openAgent(dfull('pixel-notes'),{cmd:'claude',w:900,h:500}).el.classList.add('e2e-row'),1)`);
    const A = `tiles.find(t=>t.el.classList.contains('e2e-row'))`;
    const row = page.locator('.e2e-row .ck-row');
    await expect(row).toContainText('Opus 5.5');
    await expect(row).toContainText('12%');
    await expect(row.locator('.tok')).toHaveText('120k / 1.0M');
    await expect(row.locator('.lim')).toHaveText([/^5h2%/, /^7d17%/]);
    // it is the last row, and the terminal ends above it; the ring moved here from the strip
    expect(await js(page, `${A}.slEl.nextElementSibling===null||!${A}.slEl.nextElementSibling.matches('.term,.pic-ps')`)).toBe(true);
    expect(await js(page, `${A}.term.element.closest('.term').getBoundingClientRect().bottom<=${A}.slEl.getBoundingClientRect().top`)).toBe(true);
    await expect(page.locator('.e2e-row .ck-st .ck-ring')).toHaveCount(0);
    // git: a check mark, or every problem, never cut off
    const git = (r: string) => js<string>(page, `slGit(${r})`);
    expect(await git(`{top:'x',branch:'main',upstream:'origin/main',ahead:0,behind:0}`)).toBe('main ✓');
    expect(await git(`{top:'x',branch:'main',upstream:'',ahead:0,behind:0}`)).toContain('no upstream');
    const bad = await git(`{top:'x',branch:'main',upstream:'origin/main',ahead:2,behind:1}`);
    expect(bad).toContain('↑2 unpushed');
    expect(bad).toContain('↓1 behind');
    expect(await git(`{top:'x',branch:'main'}`)).toBe(''); // not checked yet: nothing, not "no upstream"
    // a narrow window leaves out the token count and the reset times, and cuts nothing off
    await js(page, `(t=>{t.w=430;t.el.style.width='430px';t.onFit();slTake([{...t.sl,ts:Date.now()+1,pct:88,five:{pct:91,at:Math.floor(Date.now()/1000)+600},seven:null}]);})(${A})`);
    await expect(row.locator('.lim')).toHaveCount(1);
    await expect(row.locator('.lim.hot b')).toHaveText('91%');
    await expect(row.locator('.tok')).toBeHidden();
    await expect(row.locator('.rs')).toBeHidden();
    // measured once it settles: the work chip slides to its new place (wkFlip) when the demo's agents change
    await expect
      .poll(() => row.evaluate((e) => [...e.querySelectorAll('*')].every((x) => x.getBoundingClientRect().right <= e.getBoundingClientRect().right + 1)), { timeout: 5000 })
      .toBe(true);
    // a limit that started over is not known until Claude reports again
    await js(page, `slTake([{...${A}.sl,ts:Date.now()+2,five:{pct:91,at:Math.floor(Date.now()/1000)-5},seven:null}])`);
    await expect(row.locator('.lim')).toHaveCount(0);
    // an older reading changes nothing
    await js(page, `slTake([{...${A}.sl,ts:5,model:'Old'}])`);
    await expect(row).not.toContainText('Old');
    // Claude ended: no row, and a late reading does not bring it back
    await js(page, `(t=>{const s=t.sl;slEnd(t);slTake([{...s,ts:t.slFrom}]);})(${A})`);
    await expect(row).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('how Claude is started: only a plain claude, in a shell that takes the path, with the switch on', async ({ preview }) => {
    const { page } = preview;
    const cmd = (c: string, sh = 'pwsh') => js<string>(page, `slCmd(${JSON.stringify(c)},{id:'${sh}'})`);
    expect(await cmd('claude')).toBe('claude'); // no settings file: as before
    await js(page, String.raw`SL.path='C:\\Users\\Some One\\Helm\\window.json'`);
    const S = '--settings "C:/Users/Some One/Helm/window.json"';
    expect(await cmd('claude')).toBe(`claude ${S}`);
    expect(await cmd('claude --resume abc', 'cmd')).toBe(`claude ${S} --resume abc`);
    expect(await cmd('claude push', 'gitbash')).toBe(`claude ${S} push`);
    for (const c of ['claude-dev', 'node claude.mjs', 'claude --settings mine.json']) expect(await cmd(c)).toBe(c);
    expect(await cmd('claude', 'wsl')).toBe('claude');
    await js(page, "SL.path='C:/a$b/window.json'");
    expect(await cmd('claude')).toBe('claude');
    // the switch in Settings > Agents: on by default
    await js(page, "SL.path='C:/Helm/window.json'");
    await js(page, 'openPrefs()');
    await page.locator('.prefs .pf-it[data-sec=agents]').click();
    const sw = page.locator('.prefs [data-sw=claudeRow]');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(await cmd('claude')).toBe('claude');
  });
});

test.describe('the status row of a Claude window (app)', { tag: ['@app', '@cockpit'] }, () => {
  test("helm.exe --status-line feeds the row, runs the user's own status line and prints nothing", async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js(page, `REAL&&!!SL.path&&tiles.some(t=>t.term)`), { timeout: 30_000 }).toBe(true);
    // the settings file Claude windows start with: this Helm's status line, nothing else
    const file = await js<string>(page, 'SL.path');
    expect(file.toLowerCase().startsWith(sandboxData(sandbox).toLowerCase())).toBe(true);
    const own = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(Object.keys(own)).toEqual(['statusLine', 'voice']);
    expect(own.voice).toMatchObject({ enabled: true, mode: 'tap' });
    expect(own.statusLine.command).toBe(`"${APP_EXE.replace(/\\/g, '/')}" --status-line`);
    // the user's own status line: it prints, and saves something for another program
    const claude = path.join(sandbox, '.claude');
    fs.mkdirSync(claude, { recursive: true });
    const saved = path.join(claude, 'saved.json');
    const script = path.join(claude, 'line.js');
    fs.writeFileSync(script, `let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{require('fs').writeFileSync(${JSON.stringify(saved)},s);console.log('MY LINE');});`);
    const settings = path.join(claude, 'settings.json');
    const mine = JSON.stringify({ statusLine: { type: 'command', command: `node "${script.replace(/\\/g, '/')}"` } });
    fs.writeFileSync(settings, mine);

    const alpha = path.join(sandbox, 'alpha');
    await js(page, `(openAgent(${JSON.stringify(alpha)},{cmd:'echo hi'}).el.classList.add('e2e-row'),1)`);
    const A = `tiles.find(t=>t.el.classList.contains('e2e-row'))`;
    const aid = await js<string>(page, `${A}.aid`);
    const input = JSON.stringify({
      cwd: alpha,
      transcript_path: 'C:/secret.jsonl',
      model: { display_name: 'Sonnet 5.5' },
      context_window: { total_input_tokens: 82000, context_window_size: 200000, used_percentage: 41 },
      rate_limits: { five_hour: { used_percentage: 3, resets_at: Math.floor(Date.now() / 1000) + 3600 } },
    });
    const out = execFileSync(APP_EXE, ['--status-line'], {
      input,
      encoding: 'utf8',
      env: { ...process.env, HELM_E2E: '1', HELM_E2E_ROOT: sandbox, HELM_AGENT_ID: aid, HELM_AGENT_DIR: await js<string>(page, 'CK.dir') },
    });
    expect(out).toBe('');
    expect(fs.readFileSync(saved, 'utf8')).toBe(input);
    expect(fs.readFileSync(settings, 'utf8')).toBe(mine);
    const row = page.locator('.e2e-row .ck-row');
    await expect(row).toContainText('Sonnet 5.5', { timeout: 10_000 });
    await expect(row).toContainText('41%');
    await expect(row.locator('.lim')).toHaveText([/^5h3%/]);
    const status = path.join(sandboxData(sandbox), 'agents', aid + '.status');
    expect(fs.readFileSync(status, 'utf8')).not.toContain('secret');
    // closing the window takes its file away
    await js(page, `(${A}.el.querySelector('.bar [aria-label=Close]').click(),1)`);
    await expect.poll(() => fs.existsSync(status), { timeout: 10_000 }).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});
