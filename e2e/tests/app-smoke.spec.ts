import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';

const invoke = (cmd: string, args?: Record<string, unknown>) =>
  (window as any).__TAURI__.core.invoke(cmd, args) as Promise<any>;

test.describe('app smoke', { tag: ['@app', '@boot'] }, () => {
  test('opens in sandbox mode on the sandbox folder', { tag: '@smoke' }, async ({ app, sandbox }) => {
    const { page } = app;
    await expect(page).toHaveTitle('Helm');
    expect(await page.evaluate(() => typeof (window as any).__TAURI__?.core?.invoke)).toBe('function');

    // The Rust side reports sandbox mode and its root.
    expect(await page.evaluate(invoke, 'helm_e2e')).toEqual({ root: sandbox });
    // The page picked it up as the root to use, and the sidebar shows it.
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('E2E_ROOT'))).toBe(sandbox);
    await expect(page.locator('#root-in')).toHaveValue(sandbox);

    // Real Rust file access sees the fixture projects.
    const names = (await page.evaluate(
      ([cmd, path]) => (window as any).__TAURI__.core.invoke(cmd, { path }),
      ['helm_readdir', sandbox] as const,
    )) as { name: string }[];
    expect(names.map((e) => e.name)).toEqual(expect.arrayContaining(['alpha', 'beta', 'notes']));
    expect(app.consoleErrors).toEqual([]);
  });

  test('a focus while Helm still starts never looks for the demo folder on the real disk', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('REAL&&tiles.some(t=>t.term)')), { timeout: 30_000 }).toBe(true);
    // the moment between real mode and the real folder: what was asked of the disk then, and once there is a folder
    const asked = await page.evaluate(() =>
      (globalThis as any).eval(`(async()=>{const root=rootPath,list=FS.list,got=[];FS.list=d=>{got.push(d);return list(d);};
        while(syncing)await new Promise(r=>setTimeout(r,20));
        try{rootPath=DEMO_TOP;await syncListings();const early=got.length;rootPath=root;await syncListings();return [early,got.includes(root)];}finally{rootPath=root;FS.list=list;}})()`),
    );
    expect(asked).toEqual([0, true]);
  });

  test('logs into the sandbox, not into the user log folder', async ({ app, sandbox }) => {
    await expect.poll(() => logFiles(sandboxLogs(sandbox)).length).toBeGreaterThan(0);
    const text = () => logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('');
    await expect.poll(text).toContain('app ready');
    expect(text()).toContain('sandbox mode');
    expect(text()).not.toMatch(/ ERROR /);

    // The user's own log folder never hears about this sandbox.
    const userLogs = path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'Helm', 'logs');
    for (const f of logFiles(userLogs)) expect(fs.readFileSync(f, 'utf8')).not.toContain(sandbox);

    // WebView2 keeps its profile (localStorage, cache) in the sandbox too.
    expect(fs.existsSync(path.join(sandbox, '.helm-e2e', 'webview', 'EBWebView'))).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });
});
