import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova reads Claude's own limits by voice (plan docs/superpowers/plans/2026-12-11-nova-usage-and-model.md, Task 2): the
 * helm_tool entry claude_usage answers the 5-hour and 7-day limits from SL.lim (what Helm's status rows read from
 * Claude Code), in fixed words and numbers only, and says what Helm knows when there is no reading, one window, an old
 * reading or a reset that passed. Every test runs in the app and the demo unless it says one.
 */

type Body = (page: Page, errors: string[]) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string };

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof cluSay==="function"'), { timeout: 30_000 }).toBe(true);
}
async function reset(page: Page) {
  await js(page, `(()=>{SL.lim=null;if(globalThis.__li0){log.info=__li0;delete globalThis.__li0;}if(globalThis.__cr0!==undefined){SET.claudeRow=__cr0;delete globalThis.__cr0;}return true;})()`);
}
/** The account's limits as a status row reported them: five and seven are [pct, seconds from now] or null. */
const lim = (page: Page, five: [number, number] | null, seven: [number, number] | null, ageSec = 0) =>
  js(page, `(()=>{const n=Math.floor(Date.now()/1000),w=a=>a?{pct:a[0],at:n+a[1]}:undefined;SL.lim=null;
    slTake([{id:'x',ts:Date.now()-${ageSec * 1000},model:'Opus 5.5',used:0,size:1,pct:0,five:w(${JSON.stringify(five)}),seven:w(${JSON.stringify(seven)})}]);return !!SL.lim;})()`);
const usage = (page: Page) => js<Answer>(page, "novaRunTool('helm_tool',{tool:'claude_usage'})");

bodies.push(['the 5-hour and 7-day limits: used, left and when they start over', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await lim(page, [42, 130 * 60 + 30], [17, 3 * 86400]);
    const r = await usage(page);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.said).toContain('Your Claude 5-hour limit: 42% used, 58% left, starts over at ');
    expect(r.said).toContain('in 2 hours 10 minutes');
    expect(r.said).toContain('Your Claude 7-day limit: 17% used, 83% left');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a passed reset says it started over', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    // a window whose reset time passed is dropped by slTake's reader in the app, so the reading is set as it stays in memory
    await js(page, "(()=>{const n=Math.floor(Date.now()/1000);SL.lim={ts:Date.now(),five:{pct:42,at:n-60},seven:{pct:17,at:n+86400}};return true;})()");
    const r = await usage(page);
    expect(r.said).toMatch(/^Your Claude 5-hour limit started over at [\w: ]+; there is no reading since\. Your Claude 7-day limit: 17% used/);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['one window known says only that one', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await lim(page, [42, 3600], null);
    const r = await usage(page);
    expect(r.said).toContain('5-hour limit: 42% used');
    expect(r.said).not.toContain('7-day');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['an old reading says how old', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await lim(page, [42, 3600], [17, 86400], 25 * 60);
    const r = await usage(page);
    expect(r.said).toContain(" Read 25 minutes ago, at Claude's last reply in a Helm window; use since then is not in it.");
    await lim(page, [42, 3600], [17, 86400], 60);
    expect((await usage(page)).said).not.toContain('Read ');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the answer is fixed words and numbers', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await lim(page, [42, 7500], [17, 2 * 86400], 20 * 60);
    const r = await usage(page);
    expect(r.said).toMatch(/^[\w\s%.,:;()'-]+$/);
    await reset(page);
    expect((await usage(page)).said).toMatch(/^[\w\s%.,:;()'>-]+$/);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['nova_usage points to claude_usage', async (page, errors) => {
  await ready(page);
  const d = await js<string>(page, "NOVA_TOOLS.nova_usage.decl.description");
  expect(d.endsWith(" Claude's own limits: helm_tool claude_usage.")).toBe(true);
  expect(await js<string>(page, 'NOVA_MAP.claude_usage.line')).toBe("Claude's 5-hour and 7-day limits: % used and when each resets");
  expect(errors).toEqual([]);
}]);

bodies.push(['the log has counts only', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await js(page, "globalThis.__cl=[];globalThis.__li0=log.info;log.info=(a,m,d)=>{if(a==='nova'&&m==='claude limits')__cl.push(d);return __li0(a,m,d);};true");
    await lim(page, [42, 3600], [17, 86400]);
    await usage(page);
    await lim(page, [42, 3600], null);
    await usage(page);
    expect(await js(page, 'JSON.stringify(__cl)')).toBe('[{"known":2},{"known":1}]');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe("Nova's Claude limits (app)", { tag: ['@app', '@nova', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors));

  test('no reading says why', async ({ app }) => {
    const { page } = app;
    await ready(page);
    await reset(page);
    try {
      expect((await usage(page)).said).toBe('Helm has no reading of your Claude limits yet. Claude Code sends them to a Claude window Helm opened after its first reply, on Pro, Max and Ultra plans.');
      await js(page, 'globalThis.__cr0=SET.claudeRow;SET.claudeRow=false;true');
      expect((await usage(page)).said).toBe("Claude's status row is off (Settings > Agents), so Helm does not read your Claude limits.");
      // a reading wins over the row being off
      await lim(page, [42, 3600], null);
      expect((await usage(page)).said).toContain('42% used');
    } finally {
      await reset(page);
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe("Nova's Claude limits (demo)", { tag: ['@demo', '@nova', '@cockpit'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));

  test('no reading says why', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    await reset(page);
    try {
      // no Claude window yet: the demo answers its sample limits
      const r = await usage(page);
      expect(r.said).toContain('5-hour limit: 2% used, 98% left');
      expect(r.said).toContain('7-day limit: 17% used, 83% left');
      expect(r.said).not.toContain('Read ');
    } finally {
      await reset(page);
    }
    expect(preview.consoleErrors).toEqual([]);
  });
});
