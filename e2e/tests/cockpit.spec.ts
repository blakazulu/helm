import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { REPO, sandboxData } from '../fixtures/paths';

/**
 * The agent cockpit (round 7: the bar, the panel and the windows combined).
 *
 * App: agent windows run a fake Claude Code (e2e/fixtures/fake-claude.mjs) that
 * draws Claude Code's screens and logs every key it receives, so the tests check
 * what Helm read from the screen and exactly what it typed: states, the amber
 * bar button, the hover card, focus and highlight, the answer tray, the Needs
 * you pill and Ctrl+J, the panel and Stop, notifications and mute, the hooks
 * (installed into the sandbox's own Claude settings, never the user's), and
 * Ship on the sandbox repos with a local bare remote.
 * Demo: the scripted demo agent goes through the same states.
 */

const FAKE = path.join(REPO, 'e2e', 'fixtures', 'fake-claude.mjs');
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, env: GIT_ENV, stdio: 'pipe' });

type Rec = { ev: string; data?: string; text?: string; option?: number; args?: string[]; event?: string };
const records = (file: string): Rec[] =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];

/** The agent command for the next windows: the fake Claude, logging to `log` (pwsh is the sandbox's shell). */
async function useFake(page: Page, log: string, extra: Record<string, string> = {}) {
  const env = Object.entries({ FAKE_CLAUDE_LOG: log, ...extra })
    .map(([k, v]) => `$env:${k}='${v.replace(/'/g, "''")}'`)
    .join('; ');
  await js(page, `store.set('canvas-terminal-agent-cmd',${JSON.stringify(`${env}; node '${FAKE}'`)})`);
}
/** Opens an agent window in `dir`; returns its index among agent windows. */
async function openFake(page: Page, dir: string): Promise<number> {
  return js<number>(page, `(openAgent(${JSON.stringify(dir)},{cmd:CK.agentCmd()}),tiles.filter(t=>t.kind==='agent').length-1)`);
}
const agent = (i: number) => `tiles.filter(t=>t.kind==='agent')[${i}]`;
const st = (page: Page, i: number) => js<string>(page, `${agent(i)}.ag?.st`);

test.describe.configure({ mode: 'serial' });

test.describe('agent cockpit in the app', { tag: '@app' }, () => {
  test('states, the amber bar button, hover card, focus, the tray types the right keys, notifications and mute', async ({ app, sandbox }) => {
    test.setTimeout(150_000);
    const { page } = app;
    // real mode is up (agent windows run a real shell from then on)
    await expect.poll(() => js(page, `REAL&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')`), { timeout: 30_000 }).toBe(true);
    const logA = path.join(sandbox, '.helm-e2e', 'fake-a.jsonl');
    await useFake(page, logA);
    const a = await openFake(page, path.join(sandbox, 'alpha'));
    await expect.poll(() => records(logA).some((r) => r.ev === 'start'), { timeout: 30_000 }).toBe(true);
    await expect.poll(() => st(page, a), { timeout: 15_000 }).toBe('idle');
    // a prompt (the test types it; Helm never does on its own)
    await js(page, `${agent(a)}.term.input('go\\r')`);
    await expect.poll(() => st(page, a), { timeout: 15_000 }).toBe('working');
    await expect.poll(() => js(page, `${agent(a)}.ag.task`)).toBe('Reading the spec');
    await expect(page.locator('section.tile.k-agent .ck-st .ck-lb').first()).toHaveText('WORKING');
    // the permission menu: waiting, amber everywhere
    await expect.poll(() => st(page, a), { timeout: 20_000 }).toBe('waiting');
    const ask = await js<any>(page, `${agent(a)}.ag.ask`);
    expect(ask).toMatchObject({ kind: 'permission', menu: true, q: 'Do you want to proceed?', cmd: 'git push origin main', sel: 1 });
    const btn = page.locator('#strip .items button', { hasText: 'Claude · alpha' });
    await expect(btn).toHaveClass(/waiting/);
    await expect(page.locator('section.tile.k-agent').first()).toHaveClass(/need/);
    await expect(page.locator('#ck-need [data-ckn=need]')).toHaveText('1');
    const tray = page.locator('section.tile.k-agent .ck-tray.on').first();
    await expect(tray.locator('.ck-opt')).toHaveCount(3);
    // hovering the bar button shows the status card
    await btn.hover();
    await expect(page.locator('#ck-hcard.on')).toBeVisible();
    await expect(page.locator('#ck-hcard')).toContainText('NEEDS YOU');
    await expect(page.locator('#ck-hcard')).toContainText('Do you want to proceed?');
    await page.mouse.move(5, 5);
    await expect(page.locator('#ck-hcard.on')).toHaveCount(0);
    // a click brings it forward with the amber ping
    await js(page, `bringToFront(tiles.find(t=>t.kind==='term'))`);
    await btn.click();
    await expect.poll(() => js(page, `front===${agent(a)}`)).toBe(true);
    await expect(page.locator('section.tile.k-agent').first()).toHaveClass(/ping/);
    await expect(page.locator('section.tile.k-agent').first()).toHaveClass(/pa/);
    // option 2 in the tray: one arrow down from the highlighted 1, then Enter
    const before = records(logA).length;
    await tray.locator('.ck-opt', { hasText: "Yes, and don't ask again" }).click();
    await expect.poll(() => records(logA).find((r) => r.ev === 'pick')?.option, { timeout: 10_000 }).toBe(2);
    expect(records(logA).slice(before).filter((r) => r.ev === 'key').map((r) => r.data)).toEqual(['\x1b[B', '\r']);
    // then two questions: "yes to all" types the multi-part answer
    await expect.poll(() => js(page, `${agent(a)}.ag.ask?.kind`), { timeout: 20_000 }).toBe('multi');
    await page.locator('section.tile.k-agent .ck-tray.on .ck-qk', { hasText: 'yes to all' }).click();
    await expect.poll(() => records(logA).find((r) => r.ev === 'prompt' && r.text !== 'go')?.text, { timeout: 10_000 }).toBe('1: yes, 2: yes');
    await expect.poll(() => st(page, a), { timeout: 20_000 }).toBe('done');
    await expect(page.locator('section.tile.k-agent .ck-tray.on')).toHaveCount(0);
    await expect(btn).not.toHaveClass(/waiting/);

    // notifications: a window you cannot see notifies (spy: CK.sent); a muted one does not
    await js(page, `CK.sent.length=0`);
    await js(page, `${agent(a)}.el.querySelector('.l-min').click()`);
    await js(page, `${agent(a)}.term.input('again\\r')`);
    await expect.poll(() => js(page, `CK.sent.map(s=>s.kind+':'+s.title)`), { timeout: 20_000 }).toContain('waiting:alpha needs you');
    await page.locator('#strip .items button', { hasText: 'Claude · alpha' }).click();
    await js(page, `CK.sent.length=0`);
    await page.locator('section.tile.k-agent .ck-bell').first().click();
    await expect(page.locator('section.tile.k-agent .ck-bell').first()).toHaveAttribute('aria-pressed', 'true');
    await js(page, `${agent(a)}.el.querySelector('.l-min').click()`);
    // answered while folded (out of sight): muted, so no notification for what comes next
    await js(page, `ckAnswer(${agent(a)},{opt:'3'})`);
    await expect.poll(() => st(page, a), { timeout: 15_000 }).toBe('waiting');
    await page.waitForTimeout(800);
    expect(await js(page, 'CK.sent.length')).toBe(0);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Needs you pill counts every waiting window, Ctrl+J cycles through them; the panel tabs; Stop', async ({ app, sandbox }) => {
    test.setTimeout(150_000);
    const { page } = app;
    const logB = path.join(sandbox, '.helm-e2e', 'fake-b.jsonl');
    await useFake(page, logB);
    const b = await openFake(page, path.join(sandbox, 'beta'));
    await expect.poll(() => st(page, b), { timeout: 30_000 }).toBe('idle');
    await js(page, `${agent(b)}.term.input('go\\r')`);
    await expect.poll(() => st(page, b), { timeout: 25_000 }).toBe('waiting');
    // alpha still waits from the last test: two now
    await expect(page.locator('#ck-need [data-ckn=need]')).toHaveText('2');
    await js(page, 'document.activeElement?.blur()');
    await page.keyboard.press('Control+j');
    const first = await js<string>(page, 'front.aid');
    await expect(page.locator('#ck-need .of')).toHaveText('1 of 2');
    await page.keyboard.press('Control+j');
    const second = await js<string>(page, 'front.aid');
    expect(second).not.toBe(first);
    await expect(page.locator('#ck-need .of')).toHaveText('2 of 2');
    // inside a terminal Ctrl+J stays the terminal's; Ctrl+Shift+J still cycles
    await page.locator('section.tile.k-term .term').first().click();
    await page.keyboard.press('Control+j');
    expect(await js<string>(page, 'front.kind')).toBe('term');
    await page.keyboard.press('Control+Shift+J');
    expect(await js<string>(page, 'front.kind')).toBe('agent');
    // the panel: Ctrl+. toggles it (at once), with the three tabs
    await js(page, 'document.activeElement?.blur()');
    await page.keyboard.press('Control+Period');
    await expect(page.locator('#ck-panel')).toHaveClass(/\bon\b/);
    await expect(page.locator('#ck-needs .ck-card')).toHaveCount(2);
    await page.locator('#ck-panel [data-ck=tab][data-v=run]').click();
    await expect(page.locator('#ck-run [data-rg="0"] .ck-rr')).toHaveCount(2);
    await page.locator('#ck-panel [data-ck=tab][data-v=ship]').click();
    await expect(page.locator('#ck-ship .ck-sc', { hasText: 'alpha' })).toHaveCount(1);
    await page.keyboard.press('Control+Period');
    await expect(page.locator('#ck-panel')).not.toHaveClass(/\bon\b/);
    // Stop: Ctrl+C reaches the agent; one that keeps working is ended after asking
    const logS = path.join(sandbox, '.helm-e2e', 'fake-s.jsonl');
    await useFake(page, logS, { FAKE_CLAUDE_SCENARIO: 'stubborn' });
    const s = await openFake(page, path.join(sandbox, 'notes'));
    await expect.poll(() => st(page, s), { timeout: 30_000 }).toBe('idle');
    await js(page, `${agent(s)}.term.input('think\\r')`);
    await expect.poll(() => st(page, s), { timeout: 15_000 }).toBe('working');
    await page.keyboard.press('Control+Period');
    await page.locator('#ck-panel [data-ck=tab][data-v=run]').click();
    await page.locator(`#ck-run .ck-rr[data-aid="${await js(page, `${agent(s)}.aid`)}"] .ck-stop`).click();
    await expect.poll(() => records(logS).some((r) => r.ev === 'key' && r.data === '\x03'), { timeout: 10_000 }).toBe(true);
    const dlg = page.locator('.dlg');
    await expect(dlg).toContainText('still running after Ctrl+C', { timeout: 10_000 });
    await dlg.getByRole('button', { name: 'End it' }).click();
    await expect.poll(() => js(page, `${agent(s)}.state`)).toBe('dead');
    await expect.poll(() => st(page, s)).toBe('ended');
    // a dev server (a terminal showing a localhost address) is listed while it runs; Stop ends it with Ctrl+C
    const tIdx = await js<number>(page, `(createTerm({cwd:${JSON.stringify(path.join(sandbox, 'beta'))},x:40,y:40}),tiles.length-1)`);
    await expect.poll(() => js(page, `tiles[${tIdx}].state`), { timeout: 20_000 }).toBe('idle');
    await js(page, `tiles[${tIdx}].term.input("node -e \\"console.log('  Local:   http://localhost:5199/');setInterval(()=>{},1000)\\"\\r")`);
    if (!(await js(page, 'CK.panel'))) await page.keyboard.press('Control+Period');
    await page.locator('#ck-panel [data-ck=tab][data-v=run]').click();
    const dev = page.locator('#ck-run [data-rg="2"] .ck-rr', { hasText: 'localhost:5199' });
    await expect(dev).toHaveCount(1, { timeout: 20_000 });
    await dev.locator('.ck-stop').click();
    await expect(dev).toHaveCount(0, { timeout: 20_000 });
    await expect.poll(() => js(page, `tiles[${tIdx}].dev`)).toBe('');
    await page.keyboard.press('Control+Period');
    expect(app.consoleErrors).toEqual([]);
  });

  test('hooks: installed into the sandbox Claude settings only (backup, merge), their state wins, uninstall restores', async ({ app, sandbox }) => {
    test.setTimeout(120_000);
    const { page } = app;
    const settings = path.join(sandbox, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    const original = JSON.stringify({ model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }, null, 2);
    fs.writeFileSync(settings, original);
    // Settings > Agents > Install: shows what it adds first
    await page.keyboard.press('Control+Comma');
    await page.locator('.prefs .pf-it[data-sec=agents]').click();
    await expect(page.locator('.prefs [data-out=hooks]')).toContainText('Not installed');
    await expect(page.locator('.prefs [data-out=hooks]')).toContainText(settings);
    await page.locator('.prefs [data-act=hooks-install]').click();
    const dlg = page.locator('.dlg');
    await expect(dlg.locator('pre')).toContainText('--agent-hook');
    await expect(dlg.locator('pre')).toContainText('UserPromptSubmit');
    await dlg.getByRole('button', { name: 'Install' }).click();
    await expect.poll(() => fs.readdirSync(path.dirname(settings)).some((f) => f.startsWith('settings.json.helm-backup-'))).toBe(true);
    const backup = fs.readdirSync(path.dirname(settings)).find((f) => f.startsWith('settings.json.helm-backup-'))!;
    expect(fs.readFileSync(path.join(path.dirname(settings), backup), 'utf8')).toBe(original);
    const merged = JSON.parse(fs.readFileSync(settings, 'utf8'));
    expect(merged.model).toBe('opus');
    expect(merged.hooks.Stop).toHaveLength(2);
    expect(merged.hooks.Stop[0].hooks[0].command).toBe('echo mine');
    for (const ev of ['Notification', 'Stop', 'UserPromptSubmit']) expect(JSON.stringify(merged.hooks[ev])).toContain('--agent-hook');
    // a fake Claude that runs the hooks the way Claude Code does
    const logH = path.join(sandbox, '.helm-e2e', 'fake-h.jsonl');
    await useFake(page, logH, { FAKE_CLAUDE_HOOKS: settings });
    const h = await openFake(page, path.join(sandbox, 'alpha'));
    await expect.poll(() => st(page, h), { timeout: 30_000 }).toBe('idle');
    await js(page, `${agent(h)}.term.input('secret plan\\r')`);
    const aid = await js<string>(page, `${agent(h)}.aid`);
    const stateFile = path.join(sandboxData(sandbox), 'agents', aid + '.json');
    await expect.poll(() => fs.existsSync(stateFile), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => js(page, `CK.hooks.get(${JSON.stringify(aid)})?.event`), { timeout: 20_000 }).toBe('Notification');
    const saved = fs.readFileSync(stateFile, 'utf8');
    expect(saved).not.toContain('secret');
    expect(JSON.parse(saved)).toMatchObject({ id: aid, event: 'Notification', kind: 'permission', session: 'fake-session-1' });
    await expect.poll(() => st(page, h)).toBe('waiting');
    // a hook state newer than the screen wins: Claude Code says a prompt went in, so it works
    await js(page, `ckAnswer(${agent(h)},{opt:'3'})`);
    await expect.poll(() => js(page, `${agent(h)}.ag.ask?.kind`), { timeout: 15_000 }).toBe('ask');
    // (after the fake's own Stop hook has written its file)
    await expect.poll(() => fs.readFileSync(stateFile, 'utf8'), { timeout: 10_000 }).toContain('"Stop"');
    fs.writeFileSync(stateFile, JSON.stringify({ id: aid, event: 'UserPromptSubmit', kind: '', session: 'fake-session-1', ts: Date.now() + 1000 }));
    await expect.poll(() => js(page, `${agent(h)}.ag.st+'/'+${agent(h)}.ag.src`), { timeout: 15_000 }).toBe('working/hooks');
    // Uninstall: back to what the user had
    await page.keyboard.press('Control+Comma');
    await page.locator('.prefs .pf-it[data-sec=agents]').click();
    await expect(page.locator('.prefs [data-out=hooks]')).toContainText('Installed');
    await page.locator('.prefs [data-act=hooks-uninstall]').click();
    await page.locator('.dlg').getByRole('button', { name: 'Remove' }).click();
    await expect.poll(() => JSON.parse(fs.readFileSync(settings, 'utf8'))).toEqual(JSON.parse(original));
    // the user's own Claude settings were never touched (they live outside the sandbox)
    expect(settings.startsWith(sandbox)).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Ship: the two-branch convention, a stop and Retry, rev-list 0 0 for both branches; Hand to Claude says "push"', async ({ app, sandbox }) => {
    test.setTimeout(150_000);
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    const bare = path.join(sandbox, '.remotes', 'alpha.git');
    fs.mkdirSync(bare, { recursive: true });
    git(bare, 'init', '--quiet', '--bare', '--initial-branch=main');
    git(alpha, 'remote', 'add', 'origin', bare);
    git(alpha, 'push', '--quiet', 'origin', 'main');
    git(alpha, 'push', '--quiet', 'origin', 'main:staging');
    // the convention: main, then merge into staging
    await js(page, `SHIPCONV.push({p:'alpha',br:'main, staging',before:'',twice:false})`);
    // a broken remote first, to see a step stop
    git(alpha, 'remote', 'set-url', 'origin', path.join(sandbox, '.remotes', 'missing.git'));
    await js(page, `openShip(${JSON.stringify(alpha)})`);
    const sheet = page.locator('.prefs.ck-ship');
    await expect(sheet.locator('.ck-flow')).toContainText('staging');
    await expect(sheet.locator('.ck-files')).toContainText('README.md');
    await expect(sheet.locator('.ck-files')).toContainText('notes.txt');
    // no message: the commit step stops (never a commit Helm made up)
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-step.fail')).toContainText('Fetch origin', { timeout: 20_000 });
    git(alpha, 'remote', 'set-url', 'origin', bare);
    await sheet.locator('.ck-step.fail [data-sh=retry]').click();
    await expect(sheet.locator('.ck-step.fail')).toContainText('type a commit message', { timeout: 20_000 });
    await sheet.locator('[data-sh-msg]').fill('feat: shipped from Helm');
    await sheet.locator('.ck-step.fail [data-sh=retry]').click();
    await expect(sheet.locator('.ck-step').last()).toHaveClass(/\bok\b/, { timeout: 40_000 });
    await expect(sheet.locator('.ck-zz')).toHaveText(['main 0 0', 'staging 0 0']);
    expect(git(bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('feat: shipped from Helm');
    expect(git(bare, 'log', '-1', '--format=%s', 'staging').trim()).toMatch(/feat: shipped from Helm|Merge branch/);
    expect(git(bare, 'merge-base', '--is-ancestor', 'main', 'staging') === '').toBe(true);
    expect(git(alpha, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main');
    expect(git(alpha, 'status', '--porcelain').trim()).toBe('');
    // Hand to Claude: an agent window in the project gets "push"
    const logP = path.join(sandbox, '.helm-e2e', 'fake-p.jsonl');
    await useFake(page, logP);
    await sheet.locator('[data-sh=mode][data-v=agent]').click();
    await sheet.locator('[data-sh=ship]').click();
    await expect.poll(() => records(logP).find((r) => r.ev === 'start')?.args, { timeout: 30_000 }).toEqual(['push']);
    expect(await js(page, `tiles.filter(t=>t.kind==='agent').at(-1).cwd`)).toBe(alpha);
    // the log: commands and exit codes, never the commit message
    const logs = fs.readdirSync(path.join(sandboxData(sandbox), 'logs')).map((f) => fs.readFileSync(path.join(sandboxData(sandbox), 'logs', f), 'utf8')).join('');
    expect(logs).toContain('command="git push"');
    expect(logs).not.toContain('shipped from Helm');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('agent cockpit in the demo', { tag: '@demo' }, () => {
  test('the demo agent: working, a permission menu, answered from the tray, a question, finished', async ({ preview }) => {
    test.setTimeout(90_000);
    const { page } = preview;
    await expect.poll(() => js(page, `tiles.filter(t=>t.kind==='agent').length`), { timeout: 15_000 }).toBe(1);
    await expect.poll(() => st(page, 0), { timeout: 15_000 }).toBe('working');
    await expect.poll(() => st(page, 0), { timeout: 15_000 }).toBe('waiting');
    expect(await js(page, `${agent(0)}.ag.ask.kind`)).toBe('permission');
    await expect(page.locator('#strip .items button.waiting')).toHaveCount(1);
    await expect(page.locator('#ck-need [data-ckn=need]')).toHaveText('1');
    await page.locator('#strip .items button.waiting').hover();
    await expect(page.locator('#ck-hcard.on')).toContainText('NEEDS YOU');
    const tray = page.locator('section.tile.k-agent .ck-tray.on');
    await tray.locator('.ck-qk', { hasText: 'yes' }).click();
    await expect.poll(() => st(page, 0), { timeout: 10_000 }).toBe('working');
    await expect.poll(() => js(page, `${agent(0)}.ag.ask?.kind`), { timeout: 15_000 }).toBe('ask');
    expect(await js(page, `${agent(0)}.ag.ask.yesno`)).toBe(true);
    await tray.locator('.ck-qk', { hasText: /^yes$/ }).click();
    await expect.poll(() => st(page, 0), { timeout: 15_000 }).toBe('done');
    await expect(page.locator('#ck-need [data-ckn=need]')).toHaveText('0');
    // the panel
    await page.keyboard.press('Control+Period');
    await expect(page.locator('#ck-panel')).toHaveClass(/\bon\b/);
    await page.locator('#ck-panel [data-ck=tab][data-v=run]').click();
    await expect(page.locator('#ck-run [data-rg="0"] .ck-rr')).toHaveCount(1);
    await page.keyboard.press('Control+Period');
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Ship in the demo: main then staging, both 0 0', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBeGreaterThan(0);
    await page.locator('[data-ck=open-ship]').click();
    const sheet = page.locator('.prefs.ck-ship');
    await expect(sheet.locator('h2')).toHaveText('Push all');
    await sheet.locator('.pf-it', { hasText: 'nebula-app' }).click();
    await expect(sheet.locator('.ck-flow')).toContainText('staging');
    await sheet.locator('[data-sh-msg]').fill('feat: demo ship');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-zz')).toHaveText(['main 0 0', 'staging 0 0'], { timeout: 20_000 });
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
  });
});
