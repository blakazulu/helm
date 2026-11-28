import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { launchApp } from '../fixtures/app';
import { sandboxData } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';

/**
 * Start as administrator in the Helm app. The UAC prompt itself is manual
 * only; sandbox mode never relaunches, so these tests check everything around
 * it: the state Rust reports, the settings file, the switch and Restart now in
 * Settings > Administrator (with its unsaved-file prompt), and the "Running
 * without admin" note, played with HELM_E2E_ADMIN_DECLINED=1. The demo page (the
 * artifact) keeps its per-window Run as administrator switch, in Settings > Shells.
 */

const invoke = (page: Page, cmd: string, args?: Record<string, unknown>) =>
  page.evaluate(([cmd, args]) => (window as any).__TAURI__.core.invoke(cmd, args), [cmd, args] as const);

const settingsFile = (root: string) => path.join(sandboxData(root), 'settings.json');
const readSettings = (root: string) => {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(root), 'utf8'));
  } catch {
    return null;
  }
};
const logText = (root: string) =>
  logFiles(sandboxLogs(root))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('');

/** Whether this test run itself is elevated (the app then inherits it). */
function runnerElevated(): boolean {
  try {
    execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

/** Opens Settings > Administrator and returns the sheet. */
async function adminSection(page: Page) {
  if (!(await page.locator('.prefs.on').count())) await page.locator('#tb-set').click();
  await page.locator('.prefs .pf-it[data-sec="admin"]').click();
  const menu = page.locator('.prefs.on');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.pf-head h2')).toHaveText('Administrator');
  return menu;
}

test.describe.configure({ mode: 'serial' });

test.describe('start as administrator', { tag: ['@app', '@admin'] }, () => {
  test('Rust reports the admin state, with the setting on by default', async ({ app, sandbox }) => {
    const { page } = app;
    // No settings file yet in the sandbox: the default is on.
    expect(fs.existsSync(settingsFile(sandbox))).toBe(false);
    expect(await invoke(page, 'admin_state')).toEqual({
      elevated: runnerElevated(),
      start_admin: true,
      launched_admin: true,
      declined: false,
      deelevate_failed: false,
    });
    // Logged once at startup, with its time; sandbox mode never relaunches.
    await expect.poll(() => logText(sandbox)).toMatch(/admin state .*start_admin=true.*sandbox=true.*ms=\d+/);
    expect(logText(sandbox)).not.toContain('started elevated copy');
    expect(app.consoleErrors).toEqual([]);
  });

  test('Settings has one Start as administrator switch, no Sudo, and Restart now while Helm does not match it', async ({
    app,
    sandbox,
  }) => {
    const { page } = app;
    // Restart now shows whenever the setting differs from how this Helm runs.
    // The sandbox never elevates, so the running state is the test run's own.
    const elevated = runnerElevated();
    // The app never warns about admin in a terminal.
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('tiles').length)).toBeGreaterThan(0);
    expect(await page.evaluate(() => (globalThis as any).eval('ADMIN.mode'))).toBe(elevated ? 'elevated' : 'none');
    const termText = () =>
      page.evaluate(() => {
        const t = (globalThis as any).eval('tiles').find((t: any) => t.term);
        const b = t.term.buffer.active;
        let s = '';
        for (let y = 0; y < b.length; y++) s += (b.getLine(y)?.translateToString(true) ?? '') + '\n';
        return s;
      });
    await expect.poll(termText, { timeout: 20_000 }).toContain(sandbox);
    expect(await termText()).not.toContain('Not running as admin');

    // The + menu no longer holds it
    await page.locator('#new-btn').click();
    await expect(page.locator('.menu.on')).not.toContainText('administrator');
    await page.keyboard.press('Escape');
    let menu = await adminSection(page);
    await expect(menu.locator('.pf-row .switch')).toHaveCount(1);
    let tg = menu.locator('.pf-row');
    await expect(tg).toContainText('Start as administrator');
    await expect(menu).not.toContainText('Run as administrator');
    await expect(menu).not.toContainText('Sudo');
    let sw = tg.locator('.switch');
    let restart = tg.locator('.restart');
    const note = tg.locator('small');
    /** The switch, Restart now and the note for setting `on`. */
    const expectState = async (on: boolean) => {
      await expect(sw).toHaveAttribute('aria-checked', String(on));
      await expect.poll(() => readSettings(sandbox)?.start_admin ?? true).toBe(on);
      if (on === elevated) {
        await expect(restart).toBeHidden();
        await expect(note).toContainText('A change applies when Helm restarts.');
      } else {
        await expect(restart).toBeVisible();
        await expect(restart).toHaveText('Restart now');
        await expect(note).toContainText(elevated ? 'Restart Helm to run without admin.' : 'Restart Helm to ask Windows for admin approval.');
      }
    };
    await expect(sw).toBeEnabled();
    await expectState(true);

    // Off: written to the settings file through set_start_admin; the launch value stays.
    await sw.click();
    await expectState(false);
    expect(await invoke(page, 'admin_state')).toMatchObject({ start_admin: false, launched_admin: true });
    // Back on.
    await sw.click();
    await expectState(true);
    // Off and on again across a page reload: the page takes the setting from the file.
    await sw.click();
    await expectState(false);
    await page.keyboard.press('Escape');
    await page.reload({ waitUntil: 'load' });
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('tiles').length)).toBeGreaterThan(0);
    menu = await adminSection(page);
    tg = menu.locator('.pf-row');
    sw = tg.locator('.switch');
    restart = tg.locator('.restart');
    await expectState(false);
    // Leave Restart now showing for the next test.
    if (!elevated) await sw.click();
    await expectState(!elevated);
    await page.keyboard.press('Escape');
    await expect(page.locator('.prefs')).toHaveCount(0);
    expect(logText(sandbox)).toMatch(/set_start_admin done .*on=false/);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Restart now asks about unsaved files first; Cancel keeps Helm open', async ({ app, sandbox }) => {
    const { page } = app;
    const file = path.join(sandbox, 'alpha', 'src', 'app.js');
    await page.evaluate((p) => (globalThis as any).eval('openFileTile')(p), file);
    const ta = page.locator('section.tile textarea[aria-label="Edit app.js"]');
    await expect(ta).toHaveValue("console.log('alpha');\n");
    await ta.fill("console.log('unsaved');\n");
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('tiles').some((t: any) => t.view?.dirty))).toBe(
      true,
    );

    // Cancel: nothing restarts, the file stays unsaved and open.
    let menu = await adminSection(page);
    await menu.locator('.pf-row .restart').click();
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('Save changes to app.js?');
    await dlg.locator('button', { hasText: 'Cancel' }).click();
    await expect(page.locator('.dlg')).toHaveCount(0);
    await expect(ta).toHaveValue("console.log('unsaved');\n");
    expect(fs.readFileSync(file, 'utf8')).toBe("console.log('alpha');\n");
    expect(await invoke(page, 'helm_e2e')).toEqual({ root: sandbox });
    expect(logText(sandbox)).not.toMatch(/area=admin.*restart|restart (done|failed)/);

    // Don't save: the page asks Rust to restart, which sandbox mode refuses (no
    // new Helm may start during tests), and says so.
    menu = await adminSection(page);
    await menu.locator('.pf-row .restart').click();
    await expect(dlg).toContainText('Save changes to app.js?');
    await dlg.locator('button', { hasText: "Don't save" }).click();
    await expect(page.locator('#toast')).toHaveText(/Could not restart: restart is off in sandbox mode/);
    await expect.poll(() => logText(sandbox)).toContain('restart failed');
    expect(await invoke(page, 'helm_e2e')).toEqual({ root: sandbox });
    expect(fs.readFileSync(file, 'utf8')).toBe("console.log('alpha');\n");
    expect(app.consoleErrors).toEqual([]);
  });

  test('the setting is read from the settings file at launch', async () => {
    const root = makeSandbox();
    fs.mkdirSync(sandboxData(root), { recursive: true });
    fs.writeFileSync(settingsFile(root), JSON.stringify({ start_admin: false }));
    const { app, stop } = await launchApp(root);
    try {
      const { page } = app;
      expect(await invoke(page, 'admin_state')).toMatchObject({ start_admin: false, launched_admin: false, declined: false });
      await expect.poll(() => page.evaluate(() => (globalThis as any).eval('tiles').length)).toBeGreaterThan(0);
      const menu = await adminSection(page);
      await expect(menu.locator('.pf-row .switch')).toHaveAttribute('aria-checked', 'false');
      // Off and not elevated: nothing to restart for (the test run itself may be elevated).
      if (!runnerElevated()) await expect(menu.locator('.pf-row .restart')).toBeHidden();
      await expect(page.locator('#toast')).not.toHaveText('Running without admin');
      expect(app.consoleErrors).toEqual([]);
    } finally {
      await stop();
      await removeSandbox(root);
    }
  });

  test('a declined admin prompt opens Helm without admin and says so', async () => {
    const root = makeSandbox();
    const { app, stop } = await launchApp(root, { HELM_E2E_ADMIN_DECLINED: '1' });
    try {
      const { page } = app;
      await expect(page.locator('#toast')).toHaveText('Running without admin');
      expect(await invoke(page, 'admin_state')).toMatchObject({ start_admin: true, declined: true });
      // Normal shells: no ADMIN tag (unless the test run itself is elevated), no Sudo.
      await expect.poll(() => page.evaluate(() => (globalThis as any).eval('tiles').filter((t: any) => t.term).length)).toBe(1);
      if (!runnerElevated()) await expect(page.locator('section.tile .adm')).toHaveCount(0);
      expect(await page.evaluate(() => (globalThis as any).eval('ADMIN.mode'))).not.toBe('sudo');
      await expect.poll(() => logText(root)).toMatch(/admin state .*declined=true/);
      // The switch is still on but Helm runs without admin: Restart now offers another try.
      if (!runnerElevated()) {
        const menu = await adminSection(page);
        await expect(menu.locator('.pf-row .switch')).toHaveAttribute('aria-checked', 'true');
        await expect(menu.locator('.pf-row .restart')).toBeVisible();
        await expect(menu.locator('.pf-row small')).toContainText('Restart Helm to ask Windows for admin approval.');
      }
      expect(app.consoleErrors).toEqual([]);
    } finally {
      await stop();
      await removeSandbox(root);
    }
  });

  test('a restart that could not drop admin says Helm is still admin', async () => {
    // What an elevated Helm passes when it cannot start the new one as the desktop user.
    const root = makeSandbox();
    const { app, stop } = await launchApp(root, {}, ['--deelevate-failed']);
    try {
      const { page } = app;
      await expect(page.locator('#toast')).toHaveText('Could not start without admin, so Helm is still running as admin');
      expect(await invoke(page, 'admin_state')).toMatchObject({ declined: false, deelevate_failed: true });
      await expect.poll(() => logText(root)).toMatch(/admin state .*deelevate_failed=true/);
      expect(app.consoleErrors).toEqual([]);
    } finally {
      await stop();
      await removeSandbox(root);
    }
  });
});

test.describe('demo admin switch', { tag: ['@demo', '@admin', '@settings'] }, () => {
  test('the artifact keeps its per-window Run as administrator switch, in Settings > Shells', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await page.locator('#new-btn').click();
    await expect(page.locator('.menu.on')).not.toContainText('administrator');
    await page.keyboard.press('Escape');
    await page.locator('#set-btn').click();
    await page.locator('.prefs .pf-it[data-sec="shells"]').click();
    await expect(page.locator('.prefs .pf-it[data-sec="admin"]')).toHaveCount(0);
    const tg = page.locator('.prefs.on .pf-row', { hasText: 'Run as administrator' });
    await expect(tg).toContainText('Run as administrator');
    await expect(tg).toContainText('Applies once installed: each new window asks Windows for admin approval.');
    await expect(tg).not.toContainText('Start as administrator');
    await expect(tg.locator('.restart')).toHaveCount(0);
    const sw = tg.locator('.switch');
    const before = await sw.getAttribute('aria-checked');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
    expect(consoleErrors).toEqual([]);
  });
});
