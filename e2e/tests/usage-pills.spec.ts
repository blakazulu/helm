import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Usage at the top of the app (round 85 A2): one pill for each AI before the window buttons, with its 5-hour and 7-day
 * limits. Codex's come from its own session files, in sandbox mode `<sandbox>\.codex`. The demo has no top bar and
 * keeps Claude's limits in the status row (status-row.spec.ts).
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const sec = (add: number) => Math.floor(Date.now() / 1000) + add;
const claude = (page: Page, five: [number, number], seven: [number, number]) =>
  js(page, `(SL.lim=null,slTake([{id:'x',ts:Date.now(),model:'m',used:0,size:1,pct:0,five:{pct:${five[0]},at:${five[1]}},seven:{pct:${seven[0]},at:${seven[1]}}}]),1)`);
const codexFile = (sandbox: string, name: string, ts: string, five: [number, number], seven: [number, number]) => {
  const dir = path.join(sandbox, '.codex', 'sessions', '2026', '12', '23');
  fs.mkdirSync(dir, { recursive: true });
  const w = (l: [number, number], min: number) => ({ used_percent: l[0], window_minutes: min, resets_at: l[1] });
  const line = { timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: { limit_id: 'codex', primary: w(five, 300), secondary: w(seven, 10080) } } };
  fs.writeFileSync(path.join(dir, `rollout-${name}.jsonl`), JSON.stringify(line) + '\n');
};

test.describe('usage pills in the top bar (app)', { tag: ['@app', '@cockpit'] }, () => {
  test('a pill for each AI with a reading; its card; nearly out; a limit that started over; Nova AI', async ({ app, sandbox }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
    const pills = page.locator('#tb-use .u');
    await js(page, '(SL.lim=null,CXL.lim=null,cxRead())');
    await expect(pills).toHaveCount(0);

    await claude(page, [24, sec(8000)], [17, sec(4 * 86400)]);
    await expect(pills).toHaveCount(1);
    codexFile(sandbox, 'a', new Date().toISOString(), [38, sec(8000)], [12, sec(3 * 86400)]);
    await js(page, 'cxRead()');
    await expect(pills).toHaveCount(2);
    await expect(pills.nth(0).locator('.ul')).toHaveText(['5h24%', '7d17%']);
    await expect(pills.nth(1).locator('.ul')).toHaveText(['5h38%', '7d12%']);
    // before the window buttons, clear of NOVA AI
    expect(await js(page, `(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),u=r('#tb-use'),n=r('#nova-ai');return u.right<=r('#tb-web').left&&(!n.width||n.right<=u.left&&n.left>=r('#ck-pills').right);})()`)).toBe(true);

    // however little room there is, the pill says which AI it is
    for (const fit of [0, 1, 2, 3]) {
      await js(page, `(UG.host.dataset.fit=${fit},1)`);
      expect(await pills.locator('.n').evaluateAll((l) => l.map((e) => [(e as HTMLElement).innerText, getComputedStyle(e).fontSize !== '0px']))).toEqual([['Claude', true], ['Codex', true]]);
    }
    await js(page, '(ugFit(),1)');

    // each pill opens its own card; a click on it again, Escape and a click elsewhere close it
    const card = page.locator('.upcard');
    await pills.nth(1).click();
    await expect(card).toHaveAttribute('aria-label', 'Codex usage');
    await expect(card).toContainText('38%');
    await pills.nth(0).click();
    await expect(card).toHaveCount(1);
    await expect(card).toHaveAttribute('aria-label', 'Claude usage');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);

    // only the AI that is nearly out turns red
    await claude(page, [94, sec(8000)], [63, sec(86400)]);
    await expect(pills.nth(0)).toHaveClass(/hot/);
    await expect(pills.nth(1)).not.toHaveClass(/hot/);

    // a limit that started over shows a dash, and the pill stays
    codexFile(sandbox, 'b', new Date(Date.now() + 1000).toISOString(), [90, sec(-5)], [12, sec(86400)]);
    await js(page, 'cxRead()');
    await expect(pills.nth(1).locator('.ul')).toHaveText(['5h-', '7d12%']);

    const r = await js<{ ok: boolean; said: string }>(page, "novaRunTool('nova_tool',{tool:'codex_usage'})");
    expect(r.said).toContain('Your Codex 5-hour limit started over at ');
    expect(r.said).toContain('Your Codex 7-day limit: 12% used, 88% left');

    // the status row's switch takes Claude's pill with it
    await js(page, '(SET.claudeRow=false,ugPaint(),1)');
    await expect(pills).toHaveCount(1);
    await js(page, '(SET.claudeRow=true,SL.lim=null,CXL.lim=null,ugPaint(),1)');
    expect(app.consoleErrors).toEqual([]);
  });
});
