import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * Nova AI's usage meter: Settings > Nova AI keys and usage, "Today's Gemini use", and Nova AI's read-only tool nova_usage ("how much Gemini have
 * I used today?"). Google has no API for what is left, so the meter shows what Nova counted since midnight Pacific
 * time (Google's day): talks, minutes, the tokens Gemini reported and the free limits hit, per key (label and place,
 * never the key) and model rung, next to the free limits kept in code (approximate, "unknown" where not known), a bar
 * for Google's day and a "Check in AI Studio" link. The app's Rust counts (nova_usage.rs) and keeps the counts in
 * <data>\nova-usage.json; sandbox mode's scripted talk reports 229 tokens per reply. The demo shows a made-up day.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; items?: string[]; error?: string };
const usageTool = (page: Page) => js<Answer>(page, "novaRunTool('nova_usage',{})");
const meter = (page: Page) => page.locator('.prefs [data-out=novaUsage]');

async function openNova(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  await js(page, "NOVA.edit={};closePrefs(true);novaApiOpen('usage');true");
  await expect(page.locator('.prefs .pf-head h2')).toHaveText('Nova AI keys and usage');
}

/** The free limits row: the numbers kept in code, approximate, unknown where not known. */
async function limitsShow(page: Page) {
  const lim = meter(page).locator('.pf-row', { hasText: 'Free limits, approximate' });
  await expect(lim).toContainText('Gemini 4 Live: no daily cap, about 65K tokens a minute');
  await expect(lim).toContainText('Gemini 2.5 native audio: no daily cap, about 1M tokens a minute');
  await expect(lim).toContainText('Gemini 3.5 Flash Lite: about 500 requests a day, tokens a minute unknown');
  await expect(lim).toContainText('Google has no way to ask how much free use is left');
}

const noKeys = (page: Page) => js(page, 'desktop.nova.novaKeys().then(l=>Promise.all(l.map(k=>desktop.nova.novaKeyRemove(k.id)))).then(()=>true)');
const addKey = (page: Page, label: string, key: string) =>
  js(page, `desktop.nova.novaKeyAdd(${JSON.stringify(label)},${JSON.stringify(key)}).then(()=>true)`);
/** One sandbox talk (hidden Nova AI talks too), to its end; the reason it ended. */
async function talk(page: Page) {
  await js(page, "window.__end=null;if(!window.__ne){window.__ne=novaEvent;novaEvent=(id,m)=>{if(m&&m.t==='ended')window.__end=m.reason;return __ne(id,m)};}novaOnTalk();true");
  await expect.poll(() => js<string | null>(page, 'window.__end'), { timeout: 30_000 }).not.toBeNull();
  const r = await js<string>(page, 'window.__end');
  await js(page, 'if(window.__ne){novaEvent=window.__ne;delete window.__ne;}true');
  return r;
}

test.describe('Nova AI usage meter (app)', { tag: ['@nova', '@settings', '@app'] }, () => {
  test.describe.configure({ mode: 'serial' });
  test.afterEach(async ({ app }) => {
    if (app.page.isClosed()) return;
    await js(app.page, 'closePrefs(true);true');
    await noKeys(app.page);
  });

  test('a new day shows nothing used, the bar for the day, the free limits and Check in AI Studio', async ({ app }) => {
    const { page } = app;
    await openNova(page);
    await expect(page.locator('.prefs [data-nv=api] [data-na=usage]', { hasText: "Today's Gemini use" })).toHaveCount(1);
    await expect(meter(page).locator('[data-nu=sum]')).toHaveText('Nothing yet today');
    await expect(meter(page)).toContainText('Counted by Nova on this PC since midnight Pacific time');
    await expect(meter(page)).toContainText(/Resets in \d/);
    // no web search today: no Tavily line
    await expect(meter(page).locator('[data-nu=web]')).toHaveCount(0);
    // the bar: Google's day, filled up to now
    const fill = await meter(page).locator('.nu-bar > i').evaluate((e) => parseFloat((e as HTMLElement).style.width));
    expect(fill).toBeGreaterThanOrEqual(0);
    expect(fill).toBeLessThanOrEqual(100);
    await limitsShow(page);
    // the day from Rust: its midnight and the next are Pacific midnights, 23 to 25 hours apart
    const r = await js<{ day_start: number; reset_at: number; now: number }>(page, 'desktop.nova.novaUsage()');
    expect(r.now).toBeGreaterThanOrEqual(r.day_start);
    expect(r.now).toBeLessThan(r.reset_at);
    expect([23, 24, 25]).toContain((r.reset_at - r.day_start) / 3600);
    // the AI Studio usage page opens in the browser (sandbox mode only logs the host), never in a frame
    await meter(page).locator('[data-act=nova-usage-studio]').click();
    await expect(page.locator('iframe[src*="aistudio"]')).toHaveCount(0);
    expect(await js<string>(page, 'NOVA_AISTUDIO_USAGE')).toBe('https://aistudio.google.com/usage');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a talk is counted per key and model, kept on the PC without the key, and the meter shows it', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await openNova(page);
    await noKeys(page);
    await addKey(page, 'Main', 'ok-1234');
    await js(page, 'closePrefs(true);true');
    expect(await talk(page)).toBe('quiet');
    // counted in Rust: one talk on Gemini 4 Live, the scripted reply's 229 tokens
    const r = await js<any>(page, 'desktop.nova.novaUsage()');
    expect(r.talks).toBe(1);
    expect(r.tokens).toBe(229);
    expect(r.keys).toHaveLength(1);
    expect(r.keys[0]).toMatchObject({ pos: 1, label: 'Main' });
    expect(r.keys[0].rungs[0]).toMatchObject({ model: 'gemini-4-live', name: 'Gemini 4 Live', talks: 1, tokens: 229, hits: 0 });
    // the meter: the day's sum and the key by its label and place
    await openNova(page);
    // one reply, one report of its tokens (counted once, at its turnComplete)
    await expect(meter(page).locator('[data-nu=sum]')).toContainText('1 talk, 229 tokens Gemini reported');
    await expect(meter(page)).toContainText('each reply counts the talk so far');
    const key = meter(page).locator('[data-nu-key="1"]');
    await expect(key).toContainText('Main');
    await expect(key).toContainText('key 1');
    await expect(key).toContainText(/Gemini 4 Live: .*1 talk, 229 tokens/);
    // a talk that ends while the section is open shows at once
    await expect(page.locator('.prefs')).toBeVisible();
    expect(await talk(page)).toBe('quiet');
    await expect(meter(page).locator('[data-nu=sum]')).toContainText('2 talks, 458 tokens');
    // the file on the PC: written at the end of a talk (throttled), counts only: no key, nothing said
    const file = path.join(sandbox, '.nova-e2e', 'nova-usage.json');
    await expect.poll(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('"tokens": 458'), { timeout: 20_000 }).toBe(true);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toContain('ok-1234');
    expect(text).not.toContain('Good morning');
    expect(text).not.toContain('Main');
    const saved = JSON.parse(text);
    // the day, its rows and the day's web search counts (plan 2026-12-11 Task 2: counts only, never a query)
    expect(Object.keys(saved).sort()).toEqual(['day', 'rows', 'web']);
    expect(Object.keys(saved.web).sort()).toEqual(['limit_hits', 'refused', 'searches']);
    expect(Object.values(saved.web).every((n) => Number.isInteger(n))).toBe(true);
    expect(Object.keys(saved.rows[0]).sort()).toEqual(['hit_at', 'hits', 'key', 'model', 'ms', 'requests', 'talks', 'tokens']);
    // the log has counts and rung names, never a key, a label or a caption
    expect(await js<boolean>(page, "log.text().includes('ok-1234')||log.text().includes('Ready when you are')")).toBe(false);
    // a read that fails shows that, never the last numbers as if they were now
    await js(page, "window.__nuRead=desktop.nova.novaUsage;desktop.nova.novaUsage=()=>Promise.reject('EIO: test');true");
    await js(page, 'novaUsageRead().then(()=>true)');
    await expect(meter(page)).toContainText("Could not read today's use.");
    await expect(meter(page).locator('[data-nu=sum]')).toHaveCount(0);
    await js(page, 'desktop.nova.novaUsage=window.__nuRead;novaUsageRead().then(()=>true)');
    await expect(meter(page).locator('[data-nu=sum]')).toContainText('2 talks, 458 tokens');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a key out of quota: every limit it hit shows with its time, per minute on Live and daily on the text rung', async ({ app }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await openNova(page);
    await noKeys(page);
    await addKey(page, 'Spare', 'quota-1');
    await js(page, 'closePrefs(true);true');
    expect(await talk(page)).toBe('limit');
    const r = await js<any>(page, 'desktop.nova.novaUsage()');
    const spare = r.keys.find((k: any) => k.label === 'Spare');
    expect(spare.pos).toBe(1);
    const hit = (m: string) => spare.rungs.find((x: any) => x.model === m);
    for (const m of ['gemini-4-live', 'gemini-3.8-live', 'gemini-2.5-flash-native-audio-preview-12-2025', 'gemini-3.5-flash-lite']) {
      expect(hit(m)?.hits, m).toBeGreaterThanOrEqual(1);
      expect(typeof hit(m)?.hit_at, m).toBe('number');
    }
    // the text rung was asked once (its daily cap counts requests)
    expect(hit('gemini-3.5-flash-lite').requests).toBeGreaterThanOrEqual(1);
    await openNova(page);
    const key = meter(page).locator('.pf-row', { hasText: 'Spare' });
    await expect(key.locator('.nu-hit')).toHaveCount(4);
    await expect(key).toContainText(/Gemini 4 Live hit its free per-minute limit at \d/);
    await expect(key).toContainText(/Gemini 3\.5 Flash Lite hit its free daily limit at \d/);
    await expect(key).toContainText(/Gemini 3\.5 Flash Lite: .*requests? of about 500/);
    // the bar marks the hits on Google's day
    expect(await meter(page).locator('.nu-bar > b').count()).toBeGreaterThanOrEqual(4);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Nova AI answers "how much Gemini have I used today?" with nova_usage: at once, no approval, no key', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
    await noKeys(page);
    await addKey(page, 'Main', 'ok-5678');
    // the tool is in the catalog, and its log word is Nova's own
    expect(await js<string[]>(page, 'novaTools().map(t=>t.name)')).toContain('nova_usage');
    const a = await usageTool(page);
    expect(a.error).toBeUndefined();
    expect(a.ok).toBe(true);
    expect((a as any).needs_approval).toBeUndefined();
    expect(a.said).toMatch(/^Today, since midnight Pacific time: \d+ talks?, /);
    expect(a.said).toContain('Google cannot say how much is left');
    expect(a.said).toMatch(/resets in \d/);
    // the details: one item per key and model (the earlier talks of this file), then the free limits; keys by place,
    // never by the user's own label
    expect(a.items!.some((i) => /^(Key \d+|A removed key), /.test(i))).toBe(true);
    expect(JSON.stringify(a)).not.toMatch(/Main|Spare/);
    expect(a.items).toContain('Free limit, approximate: Gemini 4 Live: no daily cap, about 65K tokens a minute');
    expect(a.items).toContain('Free limit, approximate: Gemini 3.5 Flash Lite: about 500 requests a day, tokens a minute unknown');
    expect(JSON.stringify(a)).not.toContain('ok-5678');
    expect(await js<boolean>(page, "log.text().includes('ok-5678')")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI usage meter (demo)', { tag: ['@nova', '@settings', '@demo'] }, () => {
  test('a made-up day: talks on a key, a per-minute limit hit, the bar and the free limits', async ({ preview }) => {
    const { page } = preview;
    await openNova(page);
    await expect(page.locator('.prefs [data-nv=api] [data-na=usage]', { hasText: "Today's Gemini use" })).toHaveCount(1);
    await expect(meter(page).locator('[data-nu=sum]')).toContainText(/ in \d+ talks?, [\d.]+K tokens/);
    const key = meter(page).locator('[data-nu-key="1"]');
    await expect(key).toContainText('Personal');
    await expect(key).toContainText('key 1');
    await expect(key).toContainText(/Gemini 4 Live: /);
    const fill = await meter(page).locator('.nu-bar > i').evaluate((e) => parseFloat((e as HTMLElement).style.width));
    expect(fill).toBeGreaterThan(0);
    expect(fill).toBeLessThanOrEqual(100);
    await limitsShow(page);
    // the made-up day's web searches through Tavily
    await expect(meter(page).locator('[data-nu=web]')).toHaveText('Web searches today: 4 (Tavily)');
    // the demo links to AI Studio's usage page in a new tab
    await expect(meter(page).locator('a.mini', { hasText: 'Check in AI Studio' })).toHaveAttribute('href', 'https://aistudio.google.com/usage');
    await expect(meter(page).locator('a.mini', { hasText: 'Check in AI Studio' })).toHaveAttribute('target', '_blank');
    // the section is found by searching for usage
    expect(await js<string>(page, "PF_SECTIONS.find(s=>s.id==='novaapi').k")).toContain('usage');
    // no dashes but a hyphen in what it says
    expect(await meter(page).innerText()).not.toMatch(new RegExp('[\\u2013\\u2014]'));
    // while it shows, one timer reads it again once a minute; it stops when the section changes or Settings closes
    expect(await js<boolean>(page, '!!NOVA.usageT')).toBe(true);
    await js(page, "pfShow('appearance',false);true");
    expect(await js<boolean>(page, '!!NOVA.usageT')).toBe(false);
    await js(page, "pfShow('novaapi',false);true");
    await expect.poll(() => js<boolean>(page, '!!NOVA.usageT')).toBe(true);
    await js(page, 'closePrefs(true);true');
    expect(await js<boolean>(page, '!!NOVA.usageT')).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('nova_usage answers the made-up day at once', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js<boolean>(page, 'typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
    const a = await usageTool(page);
    expect(a.ok).toBe(true);
    expect(a.said).toMatch(/^Today, since midnight Pacific time: \d+ talks?, /);
    expect(a.said).toContain('tokens Gemini reported (each reply counts the talk so far)');
    expect(a.said.length).toBeLessThanOrEqual(400);
    expect(a.items!.some((i) => i.startsWith('Key 1, Gemini 4 Live: '))).toBe(true);
    expect(JSON.stringify(a)).not.toContain('Personal');
    expect(a.items).toContain('Free limit, approximate: Gemini 4 Live: no daily cap, about 65K tokens a minute');
    expect(preview.consoleErrors).toEqual([]);
  });
});
