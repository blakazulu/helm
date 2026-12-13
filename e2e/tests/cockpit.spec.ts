import * as S from '../fixtures/tui-samples';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { APP_EXE, REPO, sandboxData } from '../fixtures/paths';
import { launchApp } from '../fixtures/app';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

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

test.describe('agent cockpit in the app', { tag: ['@app', '@cockpit'] }, () => {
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
    // option 2 in the tray: Claude Code picks a menu option on its number key, so only "2" is typed
    const before = records(logA).length;
    // a double-click sends one answer: the buttons turn off after the first click
    await tray.locator('.ck-opt', { hasText: "Yes, and don't ask again" }).dblclick();
    await expect.poll(() => records(logA).find((r) => r.ev === 'pick')?.option, { timeout: 10_000 }).toBe(2);
    expect(records(logA).slice(before).filter((r) => r.ev === 'key').map((r) => r.data)).toEqual(['2']);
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
    // by default only the project and its state, never the screen's text
    expect(await js(page, `CK.sent.every(s=>s.body==='')`)).toBe(true);
    // with Settings > Agents > Show the message, the text goes with it
    await js(page, `SET.notifyText=true;ckNotify(${agent(a)},'done','the last line')`);
    expect(await js(page, `CK.sent.at(-1).body`)).toBe('the last line');
    await js(page, `SET.notifyText=false`);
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
    const ctrlB = path.join(sandbox, '.helm-e2e', 'fake-b.ctrl');
    await useFake(page, logB, { FAKE_CLAUDE_CTRL: ctrlB, FAKE_CLAUDE_FIRST_CMD: 'rm -rf dist' });
    const b = await openFake(page, path.join(sandbox, 'beta'));
    await expect.poll(() => st(page, b), { timeout: 30_000 }).toBe('idle');
    await js(page, `${agent(b)}.term.input('go\\r')`);
    await expect.poll(() => st(page, b), { timeout: 25_000 }).toBe('waiting');
    // alpha still waits from the last test: two now
    await expect(page.locator('#ck-need [data-ckn=need]')).toHaveText('2');
    // the same question and options about another command: a click on the tray drawn for the first sends nothing
    expect(await js(page, `${agent(b)}.ag.ask.cmd`)).toBe('rm -rf dist');
    const keysB0 = records(logB).filter((r) => r.ev === 'key').length;
    const stale = await page.locator('section.tile.k-agent .ck-tray.on .ck-opt', { hasText: 'Yes' }).last().elementHandle();
    // the handle's own evaluate runs in a world the page's CSP can refuse eval in: mark the tray and work in the page
    await stale!.evaluate((el: HTMLElement) => el.setAttribute('data-stale-tray', '1'));
    // The click is armed in the page before the fake is told to swap, and runs in the very write that puts the new
    // command on Helm's terminal: Helm's own next read of the screen (a timer after that write) replaces the old tray,
    // and waiting out here for the fake's record first let that read win under load.
    await page.evaluate(
      ([term, lines]) => {
        // (the page's CSP refuses eval once this call has returned: the terminal and the reader are made now)
        const ev = (globalThis as any).eval;
        const xterm = ev(term);
        const shown = ev(`()=>${lines}`) as () => string;
        const el = document.querySelector('[data-stale-tray]') as HTMLElement | null;
        (globalThis as any).__staleClick = new Promise<string>((done) => {
          if (!el) return done('no tray');
          const end = (how: string) => (sub.dispose(), clearTimeout(late), done(how));
          const sub = xterm.onWriteParsed(() => {
            if (!el.isConnected) end('gone');
            else if (shown().includes('rm -rf node_modules')) el.click(), end('clicked');
          });
          const late = setTimeout(() => end(el.isConnected ? 'never shown' : 'gone'), 15_000);
        });
      },
      [`${agent(b)}.term`, `ckLines(${agent(b)},40).join(' ')`],
    );
    fs.writeFileSync(ctrlB, 'swapcmd');
    expect(await page.evaluate(() => (globalThis as any).__staleClick)).toBe('clicked');
    expect(records(logB).some((r) => r.ev === 'swapped-cmd')).toBe(true);
    await expect(page.locator('#toast')).toContainText('The question changed');
    await page.waitForTimeout(600);
    expect(records(logB).filter((r) => r.ev === 'key').length).toBe(keysB0);
    await expect.poll(() => js(page, `${agent(b)}.ag.ask?.cmd`)).toBe('rm -rf node_modules');
    // a tray drawn for one question never answers the next: the menu changes on screen, the old answer is refused
    const key = await js<string>(page, `${agent(b)}.ag.askKey`);
    const keysB = () => records(logB).filter((r) => r.ev === 'key').length;
    const k0 = keysB();
    fs.writeFileSync(ctrlB, 'swap');
    await expect.poll(() => records(logB).some((r) => r.ev === 'swapped'), { timeout: 10_000 }).toBe(true);
    await expect.poll(() => js(page, `ckLines(${agent(b)},40).join(' ')`), { timeout: 10_000 }).toContain('deploy script');
    expect(await js(page, `ckTryAnswer(${agent(b)},${JSON.stringify(key)},{opt:'1'})`)).toBe(false);
    await expect(page.locator('#toast')).toContainText('The question changed');
    await page.waitForTimeout(600);
    expect(keysB()).toBe(k0);
    await expect.poll(() => js(page, `${agent(b)}.ag.ask?.q`)).toBe('Do you want to run the deploy script?');
    await js(page, 'document.activeElement?.blur()');
    await page.keyboard.press('Control+j');
    const first = await js<string>(page, 'front.aid');
    await expect(page.locator('#ck-need .of')).toHaveText('1 of 2');
    await page.keyboard.press('Control+j');
    const second = await js<string>(page, 'front.aid');
    expect(second).not.toBe(first);
    await expect(page.locator('#ck-need .of')).toHaveText('2 of 2');
    // Ctrl+J puts the focus on the tray, not on an answer: Enter right after it answers nothing
    const logA = path.join(sandbox, '.helm-e2e', 'fake-a.jsonl');
    const ka = records(logA).length, kb = records(logB).length;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
    expect([records(logA).length, records(logB).length]).toEqual([ka, kb]);
    // inside a terminal Ctrl+J stays the terminal's; Ctrl+Shift+J still cycles (the terminal brought up first:
    // the 800 x 600 Claude windows cover it)
    await js(page, "bringToFront(tiles.find(t=>t.kind==='term'))");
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
    // a keep-alive window (it only ever gets "hi") stays out of the counts and notifications
    const logK = path.join(sandbox, '.helm-e2e', 'fake-k.jsonl');
    await useFake(page, logK);
    const k = await openFake(page, path.join(sandbox, 'notes'));
    await expect.poll(() => st(page, k), { timeout: 30_000 }).toBe('idle');
    const need0 = await page.locator('#ck-need [data-ckn=need]').textContent();
    await js(page, `CK.sent.length=0;${agent(k)}.el.querySelector('.l-min').click()`);
    await js(page, `${agent(k)}.term.input('hi\\r')`);
    await expect.poll(() => st(page, k), { timeout: 20_000 }).toBe('waiting');
    await page.waitForTimeout(500);
    await expect(page.locator('#ck-need [data-ckn=need]')).toHaveText(need0!);
    expect(await js(page, `CK.sent.filter(s=>s.id===${agent(k)}.aid).length`)).toBe(0);
    expect(app.consoleErrors).toEqual([]);
  });

  test('hooks: installed into the sandbox Claude settings only (backup, merge), their state wins, uninstall restores', async ({ app, sandbox }) => {
    test.setTimeout(120_000);
    const { page } = app;
    const settings = path.join(sandbox, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    const original = JSON.stringify({ model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }, null, 2);
    fs.writeFileSync(settings, original);
    // a key pressed in the first moments after the page loads never reaches it: wait for the first terminal
    await expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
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
    // the backup goes with Helm's own data (the sandbox's), never next to Claude Code's settings
    const backups = path.join(sandboxData(sandbox), 'backups');
    await expect.poll(() => fs.existsSync(backups) && fs.readdirSync(backups).some((f) => f.startsWith('claude-settings-'))).toBe(true);
    const backup = fs.readdirSync(backups).find((f) => f.startsWith('claude-settings-'))!;
    // (read again while Windows may still hold the new file for a moment)
    await expect.poll(() => { try { return fs.readFileSync(path.join(backups, backup), 'utf8'); } catch { return ''; } }).toBe(original);
    expect(fs.readdirSync(path.dirname(settings)).filter((f) => f !== 'settings.json')).toEqual([]);
    const merged = JSON.parse(fs.readFileSync(settings, 'utf8'));
    expect(merged.model).toBe('opus');
    expect(merged.hooks.Stop).toHaveLength(2);
    expect(merged.hooks.Stop[0].hooks[0].command).toBe('echo mine');
    for (const ev of ['Notification', 'Stop', 'UserPromptSubmit', 'SessionStart', 'SubagentStart', 'SubagentStop']) expect(JSON.stringify(merged.hooks[ev])).toContain('--agent-hook');
    // the hook's own program: a Claude that starts in a Helm window is told where mockups go, one elsewhere is not
    const run = (event: string, env: Record<string, string>) =>
      execFileSync(APP_EXE, ['--agent-hook'], { input: JSON.stringify({ hook_event_name: event, session_id: 's' }), env: { ...process.env, HELM_AGENT_ID: '', HELM_AGENT_DIR: '', ...env }, encoding: 'utf8' });
    const inHelm = { HELM_AGENT_ID: 'e2e-note', HELM_AGENT_DIR: path.join(sandboxData(sandbox), 'note') };
    for (const ev of ['SessionStart', 'SubagentStart']) {
      const out = JSON.parse(run(ev, inHelm)).hookSpecificOutput;
      expect(out.hookEventName).toBe(ev);
      expect(out.additionalContext).toContain('mockups/ at the project root');
      expect(run(ev, {})).toBe('');
    }
    expect(fs.existsSync(inHelm.HELM_AGENT_DIR)).toBe(false); // no agent id in these: nothing to keep
    // the others would reach Claude too, so they print nothing
    expect(run('UserPromptSubmit', inHelm)).toBe('');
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
    // a nested claude (claude -p inside this one, same HELM_AGENT_ID) writes another session: ignored while it works
    fs.writeFileSync(stateFile, JSON.stringify({ id: aid, event: 'Stop', kind: '', session: 'nested-run', ts: Date.now() + 2000 }));
    await page.waitForTimeout(1200);
    expect(await js(page, `[CK.sess.get(${JSON.stringify(aid)}),CK.hooks.get(${JSON.stringify(aid)}).session,${agent(h)}.ag.st]`)).toEqual(['fake-session-1', 'fake-session-1', 'working']);
    // its own Stop, then a new session (after /clear) while it is not working: that one takes the window over
    fs.writeFileSync(stateFile, JSON.stringify({ id: aid, event: 'Stop', kind: '', session: 'fake-session-1', ts: Date.now() + 3000 }));
    await expect.poll(() => js(page, `${agent(h)}.ag.st`), { timeout: 10_000 }).not.toBe('working');
    fs.writeFileSync(stateFile, JSON.stringify({ id: aid, event: 'UserPromptSubmit', kind: '', session: 'after-clear', ts: Date.now() + 4000 }));
    await expect.poll(() => js(page, `CK.sess.get(${JSON.stringify(aid)})`), { timeout: 10_000 }).toBe('after-clear');
    // a wait known only from the hooks (nothing to answer on screen): the tray offers only Show
    const logH2 = path.join(sandbox, '.helm-e2e', 'fake-h2.jsonl');
    await useFake(page, logH2);
    const h2 = await openFake(page, path.join(sandbox, 'beta'));
    await expect.poll(() => st(page, h2), { timeout: 30_000 }).toBe('idle');
    const aid2 = await js<string>(page, `${agent(h2)}.aid`);
    fs.writeFileSync(path.join(sandboxData(sandbox), 'agents', aid2 + '.json'), JSON.stringify({ id: aid2, event: 'Notification', kind: 'permission', session: 's2', ts: Date.now() + 1000 }));
    await expect.poll(() => js(page, `${agent(h2)}.ag.ask?.kind`), { timeout: 10_000 }).toBe('hook');
    const t2 = page.locator(`section.tile.k-agent .ck-tray.on`).filter({ hasText: 'Claude needs you in this window' });
    await expect(t2.locator('button')).toHaveText(['Show']);
    await expect(t2.locator('.ck-opt')).toHaveCount(0);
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

  test('Ship: the two-branch convention, a stop and Retry, rev-list 0 0 for both branches; Hand to Claude asks to pull, commit all and push', async ({ app, sandbox }) => {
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
    // the order: commit all, then pull, then push (the pull is a no-op here: origin has nothing new)
    await expect(sheet.locator('.ck-step b')).toHaveText(['Changelog has an [Unreleased] entry', 'Fetch origin', 'On main', 'Commit', 'Pull main', 'Push main', 'Merge main into staging', 'Push staging', 'Verify 0 0']);
    await expect(sheet.locator('.ck-step', { hasText: 'Pull main' })).toHaveClass(/\bok\b/);
    expect(git(bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('feat: shipped from Helm');
    expect(git(bare, 'log', '-1', '--format=%s', 'staging').trim()).toMatch(/feat: shipped from Helm|Merge branch/);
    expect(git(bare, 'merge-base', '--is-ancestor', 'main', 'staging') === '').toBe(true);
    expect(git(alpha, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main');
    expect(git(alpha, 'status', '--porcelain').trim()).toBe('');
    // shipped and clean: nothing more to ship until something changes
    await expect(sheet.locator('[data-sh=ship]')).toHaveText('Shipped');
    await expect(sheet.locator('[data-sh=ship]')).toBeDisabled();
    // a new change: Ship starts over (ready, a fresh checklist) and ships it too
    fs.writeFileSync(path.join(alpha, 'more.txt'), 'more\n');
    await js(page, `refreshFor(${JSON.stringify(alpha)})`);
    await expect(sheet.locator('[data-sh=ship]')).toHaveText('Ship', { timeout: 15_000 });
    await expect(sheet.locator('.ck-step.ok')).toHaveCount(0);
    await sheet.locator('[data-sh-msg]').fill('feat: second ship');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-zz')).toHaveText(['main 0 0', 'staging 0 0'], { timeout: 40_000 });
    expect(git(bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('feat: second ship');
    // the merge step on its own refuses to switch branches over uncommitted work
    fs.writeFileSync(path.join(alpha, 'again.txt'), 'again\n');
    const merge = await js<{ st: string; out: string }>(page, `shipSteps(${JSON.stringify(alpha)}).find(x=>x.id==='merge').run()`);
    expect(merge.st).toBe('fail');
    expect(merge.out).toContain('uncommitted changes');
    expect(git(alpha, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main');
    // Hand to Claude: an agent window in the project gets the request to pull, commit all and push
    await js(page, `refreshFor(${JSON.stringify(alpha)})`);
    await expect(sheet.locator('[data-sh=ship]')).toHaveText('Ship', { timeout: 15_000 });
    const logP = path.join(sandbox, '.helm-e2e', 'fake-p.jsonl');
    await useFake(page, logP);
    await sheet.locator('[data-sh=mode][data-v=agent]').click();
    await sheet.locator('[data-sh=ship]').click();
    await expect.poll(() => records(logP).find((r) => r.ev === 'start')?.args, { timeout: 30_000 }).toEqual(['pull the latest changes, commit all changes, then push']);
    expect(await js(page, `tiles.filter(t=>t.kind==='agent').at(-1).cwd`)).toBe(alpha);
    // the log: commands and exit codes, never the commit message
    const logs = fs.readdirSync(path.join(sandboxData(sandbox), 'logs')).map((f) => fs.readFileSync(path.join(sandboxData(sandbox), 'logs', f), 'utf8')).join('');
    expect(logs).toContain('command="git push"');
    expect(logs).not.toContain('shipped from Helm');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Claude Code hooks on a first start', { tag: ['@app', '@cockpit'] }, () => {
  test('a first start puts the hooks in, once; an uninstall stays uninstalled', async () => {
    test.setTimeout(150_000);
    const root = makeSandbox();
    const settings = path.join(root, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }));
    const hooked = () => {
      const v = JSON.parse(fs.readFileSync(settings, 'utf8'));
      return ['Notification', 'Stop', 'UserPromptSubmit', 'SessionStart', 'SubagentStart', 'SubagentStop'].every((ev) => JSON.stringify(v.hooks?.[ev] ?? []).includes('--agent-hook'));
    };
    const env = { HELM_E2E_HOOKS_AUTO: '1' };
    // a key pressed in the first moments after the page loads never reaches it: wait for the first terminal
    const started = (page: Page) => expect.poll(() => js<number>(page, 'tiles.filter(t=>t.term).length'), { timeout: 20_000 }).toBeGreaterThan(0);
    try {
      let run = await launchApp(root, env);
      try {
        await expect.poll(hooked, { timeout: 10_000 }).toBe(true);
        expect(fs.readFileSync(settings, 'utf8')).toContain('echo mine');
        expect(JSON.parse(fs.readFileSync(path.join(sandboxData(root), 'settings.json'), 'utf8')).hooks_auto).toBe(true);
        const { page } = run.app;
        await started(page);
        await page.keyboard.press('Control+Comma');
        await page.locator('.prefs .pf-it[data-sec=agents]').click();
        await expect(page.locator('.prefs [data-out=hooks]')).toContainText('Installed');
        await page.locator('.prefs [data-act=hooks-uninstall]').click();
        await page.locator('.dlg').getByRole('button', { name: 'Remove' }).click();
        await expect.poll(hooked).toBe(false);
      } finally {
        await run.stop();
      }
      // the next start leaves the user's choice alone
      run = await launchApp(root, env);
      try {
        // the startup check runs before the window opens, so by now it has decided
        await started(run.app.page);
        await run.app.page.keyboard.press('Control+Comma');
        await run.app.page.locator('.prefs .pf-it[data-sec=agents]').click();
        await expect(run.app.page.locator('.prefs [data-out=hooks]')).toContainText('Not installed');
        expect(hooked()).toBe(false);
      } finally {
        await run.stop();
      }
    } finally {
      await removeSandbox(root);
    }
  });

  test('the installer puts them in, also after its own uninstall step; a removal in Settings stays', async () => {
    const root = makeSandbox();
    const claude = path.join(root, '.claude', 'settings.json');
    const own = path.join(sandboxData(root), 'settings.json');
    const helm = (arg: string) => execFileSync(APP_EXE, [arg], { env: { ...process.env, HELM_E2E: '1', HELM_E2E_ROOT: root, HELM_E2E_HOOKS_AUTO: '1' } });
    const count = () => (fs.readFileSync(claude, 'utf8').match(/--agent-hook/g) ?? []).length;
    try {
      // no Claude Code yet: nothing is made
      fs.rmSync(path.dirname(claude), { recursive: true, force: true });
      helm('--install-hooks');
      expect(fs.existsSync(claude)).toBe(false);
      fs.mkdirSync(path.dirname(claude), { recursive: true });
      fs.writeFileSync(claude, JSON.stringify({ model: 'opus' }));
      helm('--install-hooks');
      expect(count()).toBe(6);
      expect(JSON.parse(fs.readFileSync(own, 'utf8'))).toMatchObject({ hooks_auto: true, hooks_set: 2 });
      // "Uninstall before installing", then the new version
      helm('--remove-hooks');
      expect(count()).toBe(0);
      helm('--install-hooks');
      expect(count()).toBe(6);
      // an update from 0.10.3, whose hooks are the first three
      const v = JSON.parse(fs.readFileSync(claude, 'utf8'));
      delete v.hooks.SessionStart;
      delete v.hooks.SubagentStart;
      delete v.hooks.SubagentStop;
      fs.writeFileSync(claude, JSON.stringify(v));
      fs.writeFileSync(own, JSON.stringify({ start_admin: true, hooks_auto: true }));
      helm('--install-hooks');
      expect(count()).toBe(6);
      // removed in Settings (its state: chosen, none there): stays out
      fs.writeFileSync(claude, JSON.stringify({ model: 'opus' }));
      helm('--install-hooks');
      expect(count()).toBe(0);
    } finally {
      await removeSandbox(root);
    }
  });
});

test.describe('Ship conventions in the app', { tag: ['@app', '@ship'] }, () => {
  test.describe.configure({ mode: 'serial' });
  /** A sandbox repo with a bare remote, `files` committed on main and pushed. */
  function repoWithRemote(sandbox: string, name: string, files: Record<string, string>) {
    const dir = path.join(sandbox, name);
    const bare = path.join(sandbox, '.remotes', name + '.git');
    fs.mkdirSync(bare, { recursive: true });
    for (const [f, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), text);
    }
    git(bare, 'init', '--quiet', '--bare', '--initial-branch=main');
    git(dir, 'init', '--quiet', '--initial-branch=main');
    for (const [k, v] of [['user.name', 'Helm E2E'], ['user.email', 'e2e@helm.invalid'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v);
    git(dir, 'add', '-A');
    git(dir, 'commit', '--quiet', '--no-verify', '-m', 'first');
    git(dir, 'remote', 'add', 'origin', bare);
    git(dir, 'push', '--quiet', '-u', 'origin', 'main');
    return { dir, bare };
  }
  const sheetFor = async (page: Page, dir: string) => {
    await js(page, `(async(d)=>{SHIP_MODE.v='direct';addRepo(d);await refreshFor(d);closeShip(true);openShip(d);})(${JSON.stringify(dir)})`);
    return page.locator('.prefs.ck-ship');
  };

  test('push twice: the hook stops the first push by design; a hook that always refuses stops Ship', async ({ app, sandbox }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await expect.poll(() => js(page, `REAL`), { timeout: 30_000 }).toBe(true);
    const { dir, bare } = repoWithRemote(sandbox, 'gamma', { 'a.txt': 'a\n' });
    // the convention row names the project by its full path (a path match wins over a folder name)
    await js(page, `SHIPCONV.push({p:'gamma',br:'main, staging',before:'',twice:false},{p:${JSON.stringify(dir)},br:'main',before:'',twice:true})`);
    expect(await js(page, `convFor(${JSON.stringify(dir)})`)).toMatchObject({ br: ['main'], twice: true });
    const hook = path.join(dir, '.git', 'hooks', 'pre-push');
    fs.writeFileSync(hook, '#!/bin/sh\nif [ -f .git/pushed-once ]; then rm .git/pushed-once; exit 0; fi\ntouch .git/pushed-once\necho "version bumped, push again" >&2\nexit 1\n');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
    let sheet = await sheetFor(page, dir);
    await sheet.locator('[data-sh-msg]').fill('feat: twice');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-zz')).toHaveText(['main 0 0'], { timeout: 40_000 });
    await expect(sheet.locator('.ck-step.warn', { hasText: 'Push main' })).toContainText('stopped this push (expected)');
    await expect(sheet.locator('.ck-step', { hasText: 'Push main again' })).toHaveClass(/\bok\b/);
    expect(git(bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('feat: twice');
    // a hook that always refuses: the second push fails and Ship stops there
    fs.writeFileSync(hook, '#!/bin/sh\necho "refused by the hook" >&2\nexit 1\n');
    fs.writeFileSync(path.join(dir, 'c.txt'), 'c\n');
    await js(page, `refreshFor(${JSON.stringify(dir)})`);
    sheet = await sheetFor(page, dir);
    await sheet.locator('[data-sh-msg]').fill('feat: refused');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-step.fail')).toContainText('refused by the hook', { timeout: 40_000 });
    await expect(sheet.locator('.ck-step.fail b')).toHaveText('Push main again');
    expect(git(bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('feat: twice');
    await js(page, 'closeShip(true)');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a version bump runs only when origin has the same version, and moves [Unreleased] into the release', async ({ app, sandbox }) => {
    test.setTimeout(120_000);
    const { page } = app;
    const bump = "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json','utf8'));const v=p.version.split('.');v[2]=+v[2]+1;p.version=v.join('.');fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\\n');";
    const changelog = '# Changelog\n\n## [Unreleased]\n\n### Added\n- A thing\n\n## [1.0.0] - 2026-01-01\n\n- First\n\n[Unreleased]: https://github.com/x/delta/compare/v1.0.0...HEAD\n[1.0.0]: https://github.com/x/delta/releases/tag/v1.0.0\n';
    const { dir, bare } = repoWithRemote(sandbox, 'delta', { 'package.json': JSON.stringify({ name: 'delta', version: '1.0.0' }, null, 2) + '\n', 'CHANGELOG.md': changelog, 'bump-version.js': bump });
    await js(page, `SHIPCONV.push({p:${JSON.stringify(dir)},br:'main',before:'node bump-version.js',twice:false})`);
    fs.writeFileSync(path.join(dir, 'feature.txt'), 'new\n');
    let sheet = await sheetFor(page, dir);
    await sheet.locator('[data-sh-msg]').fill('feat: delta feature');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-zz')).toHaveText(['main 0 0'], { timeout: 40_000 });
    await expect(sheet.locator('.ck-step', { hasText: 'Bump the version' })).toContainText('1.0.0 -> 1.0.1');
    const today = await js<string>(page, 'ymd()');
    const shipped = git(bare, 'show', 'main:CHANGELOG.md');
    expect(shipped).toContain(`## [Unreleased]\n\n## [1.0.1] - ${today}\n\n### Added\n- A thing`);
    expect(shipped).toContain('[Unreleased]: https://github.com/x/delta/compare/v1.0.1...HEAD');
    expect(shipped).toContain('[1.0.1]: https://github.com/x/delta/compare/v1.0.0...v1.0.1');
    expect(JSON.parse(git(bare, 'show', 'main:package.json')).version).toBe('1.0.1');
    // one commit holds the bump, the changelog and the change
    expect(git(bare, 'show', '--name-only', '--format=', 'main').trim().split(/\r?\n/).sort()).toEqual(['CHANGELOG.md', 'feature.txt', 'package.json']);
    // already bumped here (and not pushed yet): the bump is skipped
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'delta', version: '1.0.5' }, null, 2) + '\n');
    git(dir, 'commit', '--quiet', '--no-verify', '-am', 'chore: 1.0.5');
    await js(page, `refreshFor(${JSON.stringify(dir)})`);
    sheet = await sheetFor(page, dir);
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-zz')).toHaveText(['main 0 0'], { timeout: 40_000 });
    await expect(sheet.locator('.ck-step', { hasText: 'Bump the version' })).toContainText('Already bumped: 1.0.5');
    expect(JSON.parse(git(bare, 'show', 'main:package.json')).version).toBe('1.0.5');
    await js(page, 'closeShip(true)');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a branch that tracks another remote keeps its upstream after Ship', async ({ app, sandbox }) => {
    const { page } = app;
    const { dir, bare } = repoWithRemote(sandbox, 'theta', { 't.txt': 't\n' });
    const other = path.join(sandbox, '.remotes', 'theta-other.git');
    fs.mkdirSync(other, { recursive: true });
    git(other, 'init', '--quiet', '--bare', '--initial-branch=main');
    git(dir, 'remote', 'add', 'other', other);
    git(dir, 'push', '--quiet', '-u', 'other', 'main');
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'main@{upstream}').trim()).toBe('other/main');
    await js(page, `SHIPCONV.push({p:${JSON.stringify(dir)},br:'main',before:'',twice:false})`);
    fs.writeFileSync(path.join(dir, 't2.txt'), 't2\n');
    const sheet = await sheetFor(page, dir);
    await sheet.locator('[data-sh-msg]').fill('feat: theta');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-zz')).toHaveText(['main 0 0'], { timeout: 40_000 });
    expect(git(bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('feat: theta');
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'main@{upstream}').trim()).toBe('other/main');
    await js(page, 'closeShip(true)');
  });

  /** Someone else's clone of `bare`, with one commit pushed to main that changes `file`. */
  function pushFromElsewhere(sandbox: string, name: string, bare: string, file: string, text: string, subject: string) {
    const other = path.join(sandbox, '.remotes', name + '-other');
    git(sandbox, 'clone', '--quiet', bare, other);
    fs.writeFileSync(path.join(other, file), text);
    git(other, 'add', '-A');
    git(other, '-c', 'user.name=Else', '-c', 'user.email=else@helm.invalid', 'commit', '--quiet', '--no-verify', '-m', subject);
    git(other, 'push', '--quiet', 'origin', 'main');
  }

  test('Ship pulls after the commit: what origin has is rebased under it; no remote branch skips the pull; a dirty tree stops it', async ({ app, sandbox }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await expect.poll(() => js(page, `REAL`), { timeout: 30_000 }).toBe(true);
    // pulled: origin got a commit while we worked; the push stays a plain fast-forward
    const iota = repoWithRemote(sandbox, 'iota', { 'a.txt': 'a\n' });
    await js(page, `SHIPCONV.push({p:${JSON.stringify(iota.dir)},br:'main',before:'',twice:false})`);
    pushFromElsewhere(sandbox, 'iota', iota.bare, 'from-other.txt', 'other\n', 'from other');
    fs.writeFileSync(path.join(iota.dir, 'mine.txt'), 'mine\n');
    let sheet = await sheetFor(page, iota.dir);
    await sheet.locator('[data-sh-msg]').fill('feat: iota');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-zz')).toHaveText(['main 0 0'], { timeout: 40_000 });
    await expect(sheet.locator('.ck-step b')).toHaveText(['Changelog has an [Unreleased] entry', 'Fetch origin', 'On main', 'Commit', 'Pull main', 'Push main', 'Verify 0 0']);
    await expect(sheet.locator('.ck-step', { hasText: 'Pull main' })).toHaveClass(/\bok\b/);
    expect(git(iota.bare, 'log', '--format=%s', 'main').trim().split(/\r?\n/)).toEqual(['feat: iota', 'from other', 'first']);
    expect(fs.existsSync(path.join(iota.dir, 'from-other.txt'))).toBe(true);
    // a tree that is not clean: the pull step on its own refuses and offers Hand to Claude, and pulls nothing
    fs.writeFileSync(path.join(iota.dir, 'loose.txt'), 'loose\n');
    const dirty = await js<{ st: string; out: string; hand?: boolean }>(page, `shipSteps(${JSON.stringify(iota.dir)}).find(x=>x.id==='pull').run()`);
    expect(dirty).toMatchObject({ st: 'fail', hand: true });
    expect(dirty.out).toContain('uncommitted changes');
    expect(fs.existsSync(path.join(iota.dir, '.git', 'rebase-merge'))).toBe(false);
    await js(page, 'closeShip(true)');
    // skipped: a branch origin does not have yet has nothing to pull; the push creates it
    const lambda = repoWithRemote(sandbox, 'lambda', { 'l.txt': 'l\n' });
    git(lambda.dir, 'checkout', '--quiet', '-b', 'feature');
    await js(page, `SHIPCONV.push({p:${JSON.stringify(lambda.dir)},br:'feature',before:'',twice:false})`);
    fs.writeFileSync(path.join(lambda.dir, 'l2.txt'), 'l2\n');
    sheet = await sheetFor(page, lambda.dir);
    await sheet.locator('[data-sh-msg]').fill('feat: lambda');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-zz')).toHaveText(['feature 0 0'], { timeout: 40_000 });
    await expect(sheet.locator('.ck-step', { hasText: 'Pull feature' })).toHaveClass(/\bskip\b/);
    await expect(sheet.locator('.ck-step', { hasText: 'Pull feature' })).toContainText('origin has no feature yet');
    expect(git(lambda.bare, 'log', '-1', '--format=%s', 'feature').trim()).toBe('feat: lambda');
    await js(page, 'closeShip(true)');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a pull that conflicts is undone, the commit stays, and the failed step offers Hand to Claude', async ({ app, sandbox }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await expect.poll(() => js(page, `REAL`), { timeout: 30_000 }).toBe(true);
    const kappa = repoWithRemote(sandbox, 'kappa', { 'index.html': '<h1>one</h1>\n' });
    await js(page, `SHIPCONV.push({p:${JSON.stringify(kappa.dir)},br:'main',before:'',twice:false})`);
    // origin changed the same line
    pushFromElsewhere(sandbox, 'kappa', kappa.bare, 'index.html', '<h1>theirs</h1>\n', 'from other');
    fs.writeFileSync(path.join(kappa.dir, 'index.html'), '<h1>mine</h1>\n');
    const sheet = await sheetFor(page, kappa.dir);
    await sheet.locator('[data-sh-msg]').fill('feat: kappa');
    await sheet.locator('[data-sh=ship]').click();
    const failed = sheet.locator('.ck-step.fail');
    await expect(failed).toContainText('was undone', { timeout: 40_000 });
    await expect(failed.locator('b')).toHaveText('Pull main');
    await expect(failed.locator('[data-sh=retry]')).toBeVisible();
    await expect(failed.locator('[data-sh=hand]')).toBeVisible();
    // nothing half done: no rebase going, a clean tree, the commit kept, origin untouched, nothing pushed
    expect(fs.existsSync(path.join(kappa.dir, '.git', 'rebase-merge'))).toBe(false);
    expect(fs.existsSync(path.join(kappa.dir, '.git', 'rebase-apply'))).toBe(false);
    expect(git(kappa.dir, 'status', '--porcelain').trim()).toBe('');
    expect(git(kappa.dir, 'log', '-1', '--format=%s').trim()).toBe('feat: kappa');
    expect(git(kappa.bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('from other');
    // other steps do not offer it
    await expect(sheet.locator('.ck-step [data-sh=hand]')).toHaveCount(1);
    // Hand to Claude from the failed step: a new Claude window gets the request, and the sheet closes
    // a log of its own: fake-k.jsonl is an earlier test's in this file's sandbox, with a start of its own
    const logK = path.join(sandbox, '.helm-e2e', 'fake-kpull.jsonl');
    await useFake(page, logK);
    await failed.locator('[data-sh=hand]').click();
    await expect.poll(() => records(logK).find((r) => r.ev === 'start')?.args, { timeout: 30_000 }).toEqual(['pull the latest changes, commit all changes, then push']);
    expect(await js(page, `tiles.filter(t=>t.kind==='agent').at(-1).cwd`)).toBe(kappa.dir);
    await expect(page.locator('.prefs.ck-ship')).toHaveCount(0);
    // the log: step ids and results, never git output or the commit message
    const logs = fs.readdirSync(path.join(sandboxData(sandbox), 'logs')).map((f) => fs.readFileSync(path.join(sandboxData(sandbox), 'logs', f), 'utf8')).join('');
    expect(logs).not.toContain('feat: kappa');
    expect(logs).not.toContain('<h1>theirs</h1>');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a merge that conflicts is undone and the first branch checked out again; Push all skips a busy project', async ({ app, sandbox }) => {
    test.setTimeout(150_000);
    const { page } = app;
    const { dir, bare } = repoWithRemote(sandbox, 'epsilon', { 'index.html': '<h1>one</h1>\n' });
    // staging on the remote changed the same line
    git(dir, 'checkout', '--quiet', '-b', 'staging');
    fs.writeFileSync(path.join(dir, 'index.html'), '<h1>staging</h1>\n');
    git(dir, 'commit', '--quiet', '--no-verify', '-am', 'staging change');
    git(dir, 'push', '--quiet', 'origin', 'staging');
    git(dir, 'checkout', '--quiet', 'main');
    git(dir, 'branch', '--quiet', '-D', 'staging');
    await js(page, `SHIPCONV.push({p:${JSON.stringify(dir)},br:'main, staging',before:'',twice:false})`);
    fs.writeFileSync(path.join(dir, 'index.html'), '<h1>main</h1>\n');
    const sheet = await sheetFor(page, dir);
    await sheet.locator('[data-sh-msg]').fill('feat: main change');
    await sheet.locator('[data-sh=ship]').click();
    await expect(sheet.locator('.ck-step.fail')).toContainText('was undone', { timeout: 40_000 });
    await expect(sheet.locator('.ck-step.fail')).toContainText('main is checked out again');
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main');
    expect(git(dir, 'status', '--porcelain').trim()).toBe('');
    expect(fs.existsSync(path.join(dir, '.git', 'MERGE_HEAD'))).toBe(false);
    expect(git(bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('feat: main change');
    await js(page, 'closeShip(true)');
    // Push all: zeta has a working Claude, so it is skipped; eta ships; epsilon fails again; the run goes on
    const zeta = repoWithRemote(sandbox, 'zeta', { 'z.txt': 'z\n' });
    const eta = repoWithRemote(sandbox, 'eta', { 'e.txt': 'e\n' });
    fs.writeFileSync(path.join(zeta.dir, 'z2.txt'), 'z2\n');
    fs.writeFileSync(path.join(eta.dir, 'e2.txt'), 'e2\n');
    const logZ = path.join(sandbox, '.helm-e2e', 'fake-z.jsonl');
    await useFake(page, logZ, { FAKE_CLAUDE_SCENARIO: 'stubborn' });
    const z = await openFake(page, zeta.dir);
    await expect.poll(() => st(page, z), { timeout: 30_000 }).toBe('idle');
    await js(page, `${agent(z)}.term.input('work\\r')`);
    await expect.poll(() => st(page, z), { timeout: 15_000 }).toBe('working');
    for (const d of [zeta.dir, eta.dir]) await js(page, `addRepo(${JSON.stringify(d)});refreshFor(${JSON.stringify(d)})`);
    await js(page, `shipOf(${JSON.stringify(zeta.dir)}).msg='feat: zeta';shipOf(${JSON.stringify(eta.dir)}).msg='feat: eta'`);
    await expect.poll(() => js<string[]>(page, 'shipList().map(baseName)'), { timeout: 15_000 }).toEqual(expect.arrayContaining(['eta', 'zeta']));
    await js(page, "SHIP_MODE.v='direct';CK.pushAll=null;shipAll()");
    await expect.poll(() => js(page, 'CK.pushAll'), { timeout: 90_000 }).not.toBeNull();
    const res = await js<{ done: string[]; busy: string[]; failed: string[] }>(page, 'CK.pushAll');
    expect(res.busy).toContain('zeta');
    expect(res.done).toContain('eta');
    expect(res.failed).not.toContain('eta');
    expect(git(eta.bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('feat: eta');
    expect(git(zeta.bare, 'log', '-1', '--format=%s', 'main').trim()).toBe('first');
    expect(app.consoleErrors).toEqual([]);
  });
});
test.describe('agent cockpit in the demo', { tag: ['@demo', '@cockpit', '@ship'] }, () => {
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

  test('the Stop hook does not finish a turn that waits for its background agents', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `tiles.filter(t=>t.kind==='agent').length`), { timeout: 15_000 }).toBe(1);
    const got = await js(
      page,
      `(()=>{const t=ckAgents()[0],aid=t.aid,lines=${JSON.stringify(S.lines(S.backgroundWait))},stop=()=>CK.hooks.set('bg',{event:'Stop',ts:Date.now()+1000,session:'s'});
        t.aid='bg';stop();ckApply(t,AGP.screen(lines));const waits=[t.ag.st,t.ag.src];
        ckApply(t,AGP.screen(lines.map(l=>l.replace('Waiting for 2 background agents to finish','Both agents are done'))));const after=t.ag.st;
        CK.hooks.delete('bg');t.aid=aid;return{waits,after}})()`,
    );
    expect(got).toEqual({ waits: ['working', 'screen'], after: 'done' });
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
    // commit all, then pull, then push (the demo's fake git answers the pull)
    await expect(sheet.locator('.ck-step b')).toHaveText(['Changelog has an [Unreleased] entry', 'Fetch origin', 'On main', 'Commit', 'Pull main', 'Push main', 'Merge main into staging', 'Push staging', 'Verify 0 0']);
    await expect(sheet.locator('.ck-step', { hasText: 'Pull main' })).toHaveClass(/\bok\b/);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Ship in the demo: a pull that stops is undone and the failed step hands the job to Claude', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBeGreaterThan(0);
    // the demo's git answers a pull that conflicts, and the rebase --abort that undoes it
    await js(page, `(()=>{const o=shipGit.run;shipGit.run=function(t,a,ms){return a[0]==='pull'?Promise.resolve({code:1,out:'CONFLICT (content): Merge conflict in a.txt'}):a[0]==='rebase'?Promise.resolve({code:0,out:''}):o.call(this,t,a,ms);};})()`);
    await page.locator('[data-ck=open-ship]').click();
    const sheet = page.locator('.prefs.ck-ship');
    await sheet.locator('.pf-it', { hasText: 'nebula-app' }).click();
    await sheet.locator('[data-sh-msg]').fill('feat: demo pull');
    await sheet.locator('[data-sh=ship]').click();
    const failed = sheet.locator('.ck-step.fail');
    await expect(failed).toContainText('was undone', { timeout: 20_000 });
    await expect(failed.locator('b')).toHaveText('Pull main');
    await expect(failed.locator('[data-sh=hand]')).toHaveText('Hand to Claude');
    // later steps never ran
    await expect(sheet.locator('.ck-step.ok')).toHaveCount(4);
    const agents = await js<number>(page, `tiles.filter(t=>t.kind==='agent').length`);
    await failed.locator('[data-sh=hand]').click();
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => js(page, `tiles.filter(t=>t.kind==='agent').length`)).toBe(agents + 1);
    expect(await js(page, `tiles.filter(t=>t.kind==='agent').at(-1).agentCmd`)).toContain('"pull the latest changes, commit all changes, then push"');
    expect(preview.consoleErrors).toEqual([]);
  });
});
