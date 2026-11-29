import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { logFiles, sandboxLogs } from '../fixtures/paths';

/*
 * Remote status in the Helm app. In sandbox mode Rust answers from <sandbox>/remote.json instead of running gh and
 * netlify-cli, so the marks and the popover are checked on the real command path without touching GitHub or Netlify.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

test.describe('remote status in the app', { tag: ['@app', '@remote', '@sidebar'] }, () => {
  test('the command answers for active projects; rows get marks; the popover shows Remote; the log has counts only', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    const beta = path.join(sandbox, 'beta');
    const url = 'https://github.com/demo/alpha/actions/runs/7';
    fs.writeFileSync(
      path.join(sandbox, 'remote.json'),
      JSON.stringify([
        { top: alpha, ci: { state: 'fail', summary: 'e2e failed', detail: 'test › Run e2e', note: 'expected 200, got 401', url, at: Date.now() }, deploy: null, prs: [], release: null, at: 0 },
        { top: beta, ci: null, deploy: { state: 'ok', summary: 'Live on Netlify', url: 'https://app.netlify.com/sites/beta/deploys', at: Date.now() }, prs: [], release: null, at: 0 },
      ]),
    );
    const row = (p: string) => page.locator(`#tree .row[data-path="${p.replace(/\\/g, '\\\\')}"]`);
    await expect(row(alpha)).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
    await js(page, `rmPoll(true)`);
    await expect(row(alpha).locator('.rmk i.fail')).toHaveCount(1, { timeout: 10_000 });
    await expect(row(beta).locator('.rmk i.ok')).toHaveCount(1);
    await js(page, `showGit(document.querySelector('#tree .row[data-path="'+${JSON.stringify(alpha)}.replace(/\\\\/g,'\\\\\\\\')+'"]'))`);
    await expect(page.locator('#gpop .rm-why')).toContainText('expected 200, got 401');
    // Open logs goes through open_web (GitHub and Netlify only; sandbox mode logs and does not open a browser)
    await page.locator('#gpop').getByRole('button', { name: 'Open logs' }).click();
    const allLogs = () => logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join(String.fromCharCode(10));
    await expect.poll(allLogs, { timeout: 10_000 }).toMatch(/remote\s+open in browser done.*host="?github\.com/);
    await expect(page.locator('#toast')).not.toContainText('Could not open');
    await expect.poll(() => logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('\n'), { timeout: 10_000 }).toMatch(/remote\s+status done.*projects=\d/);
    const log = logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(log).not.toContain('github.com/demo');
    expect(log).not.toContain('expected 200');
    expect(app.consoleErrors).toEqual([]);
  });
});
