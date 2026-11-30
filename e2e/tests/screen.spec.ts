import fs from 'node:fs';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';
import { bigEnough, pickScreen, windowsScreens, type Rect, type Screen } from '../fixtures/screen';

/**
 * In sandbox mode the app's window opens on the test screen: HELM_E2E_SCREEN,
 * or else the largest non-primary screen of at least 1280 x 800, or else the
 * primary screen (rule in e2e/fixtures/screen.ts and src-tauri/src/e2e.rs). It
 * is centered there and never touches a small screen such as a status display.
 * The expectation is worked out from this machine's screens, so the test also
 * passes with a single screen.
 */

type Seen = { screens: Screen[]; current: string | null; visible: boolean; window: Rect };

test.describe('test screen', { tag: ['@app', '@frame'] }, () => {
  test('the app window opens centered on the test screen', async ({ app, sandbox }) => {
    const seen: Seen = await app.page.evaluate(async () => {
      const W = (window as any).__TAURI__.window;
      const win = W.getCurrentWindow();
      const rect = (p: any, s: any) => ({ x: p.x, y: p.y, width: s.width, height: s.height });
      const primary = (await W.primaryMonitor())?.name ?? null;
      const screens = ((await W.availableMonitors()) as any[]).map((m) => ({
        name: m.name ?? '',
        primary: m.name === primary,
        bounds: rect(m.position, m.size),
        work: rect(m.workArea.position, m.workArea.size),
      }));
      return {
        screens,
        current: (await W.currentMonitor())?.name ?? null,
        visible: await win.isVisible(),
        window: rect(await win.outerPosition(), await win.outerSize()),
      };
    });

    const expected = pickScreen(seen.screens)!;
    expect(expected, 'Tauri reports at least one screen').toBeTruthy();
    expect(seen.visible).toBe(true);
    expect(seen.current).toBe(expected.name);

    // The whole window lies inside the test screen's work area, centered (1 px rounding).
    const w = seen.window;
    const work = expected.work;
    expect(w.x).toBeGreaterThanOrEqual(work.x);
    expect(w.y).toBeGreaterThanOrEqual(work.y);
    expect(w.x + w.width).toBeLessThanOrEqual(work.x + work.width);
    expect(w.y + w.height).toBeLessThanOrEqual(work.y + work.height);
    expect(Math.abs(w.x - work.x - (work.x + work.width - (w.x + w.width)))).toBeLessThanOrEqual(1);
    expect(Math.abs(w.y - work.y - (work.y + work.height - (w.y + w.height)))).toBeLessThanOrEqual(1);

    // Never on a small screen, unless the machine has nothing else.
    if (seen.screens.some(bigEnough)) expect(bigEnough(expected)).toBe(true);

    // Windows' own list (what a headed demo browser is placed by) picks the same screen.
    expect(pickScreen(windowsScreens())?.name).toBe(expected.name);

    // The app logged where it put the window.
    const log = () => logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('');
    await expect.poll(log).toContain('test window placed');
    expect(log()).toContain(`screen="${expected.name}"`);
    expect(app.consoleErrors).toEqual([]);
  });

  test('the app window never takes the keyboard focus, not even when it is restored', async ({ app, sandbox }) => {
    const log = () => logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('');
    await expect.poll(log).toContain('test window takes no focus');
    const win = (call: string) => app.page.evaluate((c) => (window as any).__TAURI__.window.getCurrentWindow()[c](), call);
    expect(await win('isVisible')).toBe(true);
    expect(await win('isFocused')).toBe(false);
    await win('minimize');
    await expect.poll(() => win('isMinimized')).toBe(true);
    await win('unminimize');
    await expect.poll(() => win('isMinimized')).toBe(false);
    expect(await win('isFocused')).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});
