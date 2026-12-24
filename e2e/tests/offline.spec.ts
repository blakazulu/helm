import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { REPO } from '../fixtures/paths';
import { pageSource } from '../fixtures/page';

/**
 * Helm starts and opens terminals without the internet: the terminal library (xterm) is part of Helm (`lib/xterm`),
 * never downloaded. Every test here blocks all outside addresses.
 */

const js = <T>(page: Page, code: string) => page.evaluate((c) => (globalThis as any).eval(c), code) as Promise<T>;

/** The published files (npm, the same bytes jsdelivr serves): their sha384. */
const FILES: Record<string, string> = {
  'xterm.js': 'f/1U6Z9wM4D71a5eRXEZnyOTMOvjqxr2XLwh+Go1OvIl3L3tOcvUrzudnhbECwl4',
  'addon-fit.js': 'txoiwu4RR2GD3qySbaj+BbzibkLbSJRcfqGYMu6z1EqHil4A2dyBiBW5dlacG6OR',
  'addon-webgl.js': '8/2DNT7OeuMQVc7wBPoMHAQ+NmEoYSx27k7IdbsItiomGC5D9+LTrbo8jtY6YZv8',
  'addon-search.js': 'dj0JnorfKQCQPwELv9I4mHsG6e1V3oaf+DLu0hmYSx6DJ+meQBPtk42UbmpNKOAg',
};

/** Loaded on first use (tfLib), not at start: not among the page's script tags. */
const LAZY = ['addon-search.js'];
const AT_START = Object.keys(FILES).filter((n) => !LAZY.includes(n));

/** Blocks every request that leaves this PC; returns the hosts that were asked for. */
async function offline(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route(
    (url) => /^https?:$/.test(url.protocol) && !/^(127\.0\.0\.1|localhost|.+\.localhost)$/.test(url.hostname),
    (route) => {
      asked.push(new URL(route.request().url()).hostname);
      return route.abort('internetdisconnected');
    },
  );
  return asked;
}

test.describe('offline (files)', { tag: ['@demo', '@boot'] }, () => {
  test('the terminal library is the published one, byte for byte, with its licenses', () => {
    for (const [name, sha] of Object.entries(FILES)) {
      const bytes = fs.readFileSync(path.join(REPO, 'lib', 'xterm', name));
      expect(createHash('sha384').update(bytes).digest('base64'), name).toBe(sha);
    }
    expect(fs.readFileSync(path.join(REPO, 'lib', 'xterm', 'LICENSE'), 'utf8')).toContain('xterm.js authors');
    // the Markdown library: loaded on first use (mdLib)
    const md = fs.readFileSync(path.join(REPO, 'lib', 'markdown-it', 'markdown-it.umd.min.js'));
    expect(createHash('sha384').update(md).digest('base64')).toBe('Hlgz7R2Lk01L9TD3h52pc/FbF9dJ6vsMPQS5LX0wQVbWFrlwL/rgbylThVQ7lKO1');
    expect(fs.readFileSync(path.join(REPO, 'lib', 'markdown-it', 'LICENSE'), 'utf8')).toContain('Permission is hereby granted');
    // the page loads nothing from elsewhere at the start
    const html = pageSource();
    expect([...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1])).toEqual(AT_START.map((n) => 'lib/xterm/' + n));
  });
});

test.describe('offline (demo)', { tag: ['@demo', '@boot', '@terminal'] }, () => {
  test('the demo starts and its terminals work', { tag: '@smoke' }, async ({ page, previewServer }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const asked = await offline(page);
    await page.goto(previewServer + '/_preview.html', { waitUntil: 'load' });
    await expect(page.locator('section.tile')).toHaveCount(3);
    await expect.poll(() => js(page, `tiles.filter(t=>t.term).length`)).toBeGreaterThan(0);
    expect(await js(page, `typeof WebglAddon.WebglAddon+typeof FitAddon.FitAddon`)).toBe('functionfunction');
    expect(asked.filter((h) => h.includes('jsdelivr'))).toEqual([]);
    expect(errors).toEqual([]);
  });
});

test.describe('offline (find add-on)', { tag: ['@demo', '@boot', '@terminal'] }, () => {
  test('the search add-on loads from Helm\'s own files on first use, without the network', async ({ page, previewServer }) => {
    const asked = await offline(page);
    await page.goto(previewServer + '/_preview.html', { waitUntil: 'load' });
    expect(await js(page, `typeof window.SearchAddon`)).toBe('undefined');
    await js(page, `tfLib()`);
    expect(await js(page, `typeof SearchAddon.SearchAddon`)).toBe('function');
    expect(asked).toEqual([]);
  });
});

test.describe('offline (app)', { tag: ['@app', '@boot', '@terminal'] }, () => {
  test('the app starts and opens a terminal', async ({ app }) => {
    const { page } = app;
    const asked = await offline(page);
    // a fresh start with nothing cached
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.clearBrowserCache');
    await page.reload({ waitUntil: 'load' });
    await expect.poll(() => js(page, `typeof REAL!=='undefined'&&REAL`), { timeout: 30_000 }).toBe(true);
    const src = await page.locator('script[src]').evaluateAll((l) => l.map((s) => new URL((s as HTMLScriptElement).src)).map((u) => u.origin === location.origin && u.pathname));
    expect(src).toEqual(AT_START.map((n) => '/lib/xterm/' + n));
    await expect.poll(() => js(page, `tiles.filter(t=>t.term).length`), { timeout: 30_000 }).toBeGreaterThan(0);
    // a real shell draws its prompt in it
    await expect
      .poll(() => js(page, `(()=>{const b=tiles.find(t=>t.term).term.buffer.active;let s='';for(let i=0;i<b.length;i++)s+=b.getLine(i).translateToString(true);return s.includes('>');})()`), { timeout: 30_000 })
      .toBe(true);
    expect(asked.filter((h) => h.includes('jsdelivr'))).toEqual([]);
  });
});
