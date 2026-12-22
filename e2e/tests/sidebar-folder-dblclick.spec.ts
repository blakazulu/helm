import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards } from '../fixtures/deck';

/*
 * A double-click on a folder in the sidebar no longer opens Claude there (the user, 2026-12-13; it was added
 * 2026-12-05). In the Fleet Deck a double-click on a card or on a folder row of the drawer opens it once and opens no
 * window. Claude in a folder stays in the folder's right-click menu, the Claude dock and Ctrl+Shift+A. The shortcuts
 * table no longer lists the double-click (the id side.term is gone). Both worlds.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  await expect(page.locator('#deck-list .pcard').first()).toBeVisible();
  await sideCards(page);
}
const wins = (page: Page) => js<{ n: number; agents: number }>(page, "({n:tiles.length,agents:tiles.filter(t=>t.kind==='agent').length})");

type Body = (page: Page, errors: string[]) => Promise<void>;
const bodies: [string, Body][] = [
  [
    'a double-click on a folder opens no window',
    async (page, errors) => {
      await ready(page);
      const before = await wins(page);
      // a card: steps into its drawer once
      await page.locator('#deck-list .pcard.repo').first().dblclick();
      await page.waitForTimeout(600);
      expect(await wins(page)).toEqual(before);
      expect(await js<[string, boolean]>(page, '[DECK.view,$("#tree").dataset.dir===FS.norm(DECK.top)]')).toEqual(['drawer', true]);
      // a folder row of the drawer: opens once and stays open
      await js(page, "document.querySelector('#tree .row.dir')._close()");
      await page.locator('#tree .row.dir').first().dblclick();
      await page.waitForTimeout(600);
      expect(await wins(page)).toEqual(before);
      await expect(page.locator('#tree .row.dir').first()).toHaveClass(/\bopen\b/);
      await sideCards(page);
      expect(errors).toEqual([]);
    },
  ],
  [
    'the shortcuts table no longer lists side.term',
    async (page) => {
      await ready(page);
      expect(await js<boolean>(page, "KEYS.flatMap(a=>a.items).some(i=>i.id==='side.term')")).toBe(false);
    },
  ],
];

test.describe('Folder double-click (app)', { tag: ['@app', '@sidebar'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});
test.describe('Folder double-click (demo)', { tag: ['@demo', '@sidebar'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
