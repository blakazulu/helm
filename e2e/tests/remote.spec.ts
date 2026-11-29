import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Remote status (round 13, mockups/round13-remote.html variant 1 "Row marks"): CI, the live Netlify site, PRs and the
 * changelog per project. The demo uses fixed sample data: pixel-notes has a failed CI run, nebula-app's Netlify site is
 * building, orbit-api's changelog has not kept up.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const rm = (page: Page, name: string, field: string) => js(page, `(rmOf(REPOS.get(FS.norm(dfull('${name}'))))||{})${field}`);

test.describe('remote status in the demo', { tag: ['@demo', '@remote', '@sidebar'] }, () => {
  test('the sample data is there for the three demo projects', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(3);
    await expect.poll(() => rm(page, 'pixel-notes', '.ci?.state'), { timeout: 10_000 }).toBe('fail');
    expect(await rm(page, 'nebula-app', '.deploy?.state')).toBe('running');
    expect(await rm(page, 'orbit-api', '.release?.problem')).toBe('stale');
  });
});
