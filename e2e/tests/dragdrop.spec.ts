import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { REPO } from '../fixtures/paths';
import { expect, smallWindows, test } from '../fixtures';
import { sideRow } from '../fixtures/deck';
import { onTop, osDrag, screenPoint, screenPointOf } from '../fixtures/mouse';

/**
 * Drag and drop inside the Tauri app.
 *
 * Tauri puts its own OLE drop target on the webview unless the window sets
 * "dragDropEnabled": false, and then no HTML5 drop ever fires (sidebar to board,
 * onto a terminal, text between windows, "Drop a folder for Claude").
 * Playwright's drags are synthesized inside Chromium and never go through OLE,
 * so they cannot catch that: the real-mouse tests below move the actual pointer
 * with Windows SendInput (for about a second, then it goes back). When Windows
 * refuses synthetic input in the session (another program holds the input, or
 * no interactive desktop), they are skipped with the reason, and the manual
 * manual check by the user covers it.
 */

const row = (page: Page, p: string) => page.locator(rowSel(p));
/** A card (a root folder) or drawer row in the Fleet Deck's showing view. */
const rowSel = (p: string) => sideRow(p);
const terms = (page: Page) =>
  page.evaluate(() =>
    (globalThis as any)
      .eval('tiles')
      .filter((t: any) => t.term)
      .map((t: any) => ({ cwd: t.cwd as string, kind: t.kind as string })),
  );

/** A real drag; skips the test when Windows will not take synthetic mouse input here. */
async function realDrag(page: Page, pid: number, from: { x: number; y: number }, to: { x: number; y: number }) {
  const r = await onTop(page, async () => osDrag(pid, from, to));
  test.skip(r.startsWith('blocked'), r);
  expect(r).toBe('ok');
}

test.describe.configure({ mode: 'serial' });

test.describe('drag and drop in the app', { tag: ['@app', '@sidebar', '@board'] }, () => {
  test('the window keeps the page as its drop target (dragDropEnabled is off)', async () => {
    const read = (f: string) => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8')).app.windows;
    for (const f of [path.join('src-tauri', 'tauri.conf.json'), path.join('e2e', 'tauri.e2e.json')])
      for (const w of read(f)) expect(w.dragDropEnabled, `${f}, window ${w.label}`).toBe(false);
  });

  test('files dragged in from Explorer onto a spot that does not take them never replace the page', async ({ app }) => {
    const { page } = app;
    const url = page.url();
    const r = await page.evaluate(() => {
      // What Explorer's drag looks like to the page: a Files drag.
      const ev = (type: string, el: Element) => {
        const dt = new DataTransfer();
        dt.items.add(new File(['x'], 'report.txt', { type: 'text/plain' }));
        const e = new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true });
        el.dispatchEvent(e);
        return e.defaultPrevented;
      };
      const side = document.querySelector('#deck-list')!;
      const strip = document.querySelector('#topbar')!;
      return { sideOver: ev('dragover', side), sideDrop: ev('drop', side), stripDrop: ev('drop', strip) };
    });
    expect(r).toEqual({ sideOver: true, sideDrop: true, stripDrop: true });
    expect(page.url()).toBe(url);
    // A drag from inside the page (a sidebar row) is left to Helm's own drop spots.
    const inner = await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('application/x-canvas-path', 'C:\\x');
      const e = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true });
      document.querySelector('#deck-list')!.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(inner).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });

  test('real mouse: a sidebar folder dragged onto the board opens a terminal there', async ({ app, sandbox }) => {
    const { page } = app;
    await smallWindows(page);
    const notes = path.join(sandbox, 'notes');
    await expect(row(page, notes)).toBeVisible();
    await expect.poll(async () => (await terms(page)).length, { timeout: 20_000 }).toBe(1);
    // An empty spot on the board, away from the first terminal (top left, 800 x 600) and the bar: right of it.
    const board = (await page.locator('#board').boundingBox())!;
    const first = (await page.locator('section.tile').first().boundingBox())!;
    expect(board.x + board.width - (first.x + first.width), 'room right of the first terminal').toBeGreaterThan(80);
    const from = await screenPointOf(page, rowSel(notes));
    const to = await screenPoint(page, (first.x + first.width + board.x + board.width) / 2, board.y + board.height * 0.62);
    await realDrag(page, app.pid, from, to);
    await expect.poll(async () => (await terms(page)).map((t) => t.cwd)).toContain(notes);
    // The drag ended cleanly: no ghost or armed state left behind.
    await expect(page.locator('#ghost')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#app')).not.toHaveClass(/\barmed\b/);
    expect(app.consoleErrors).toEqual([]);
  });

  test('real mouse: a sidebar folder dropped on "Drop a folder for Claude" opens a Claude window', async ({ app, sandbox }) => {
    const { page } = app;
    const beta = path.join(sandbox, 'beta');
    const from = await screenPointOf(page, rowSel(beta));
    const to = await screenPointOf(page, '#claude-drop');
    await realDrag(page, app.pid, from, to);
    await expect
      .poll(async () => (await terms(page)).filter((t) => t.kind === 'agent').map((t) => t.cwd))
      .toContain(beta);
    expect(app.consoleErrors).toEqual([]);
  });
});
