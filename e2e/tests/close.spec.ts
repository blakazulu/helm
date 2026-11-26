import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { launchApp, type HelmApp } from '../fixtures/app';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';
import { expect, logFiles, sandboxLogs, test } from '../fixtures';

/**
 * Closing Helm in the app. Every close request (the strip's close button,
 * Alt+F4, the taskbar's Close window, which all reach the window as the same
 * request) first asks about unsaved files, exactly like closing a file window;
 * Cancel keeps Helm open. After Don't save Helm exits, and the kill-on-close
 * job leaves none of the processes Helm started (shells and what they run).
 *
 * The tests share one app, run in order, and the last one closes it.
 */

type Proc = { pid: number; ppid: number; name: string; created: string };

/** Every process on the machine: id, parent, name and start time (to tell a reused id apart). */
function processes(): Proc[] {
  const out = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)|$($_.CreationDate.ToFileTimeUtc())" }',
    ],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
  );
  return out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [pid, ppid, name, created] = l.split('|');
      return { pid: +pid, ppid: +ppid, name, created };
    });
}

/**
 * The processes Helm started, by parent ids from the app's own pid down (only
 * these: never anything of the user's). WebView2 is left out: it is the page
 * itself, and its processes end on their own once the app has gone.
 */
function helmChildren(appPid: number): Proc[] {
  const all = processes();
  const found: Proc[] = [];
  const walk = (pid: number) => {
    for (const p of all)
      if (p.ppid === pid && p.pid !== pid && !found.some((f) => f.pid === p.pid)) {
        if (/^msedgewebview2\.exe$/i.test(p.name)) continue;
        found.push(p);
        walk(p.pid);
      }
  };
  walk(appPid);
  return found;
}

/** Which of `procs` still run (same id and the same start time). */
function stillRunning(procs: Proc[]): Proc[] {
  const now = processes();
  return procs.filter((p) => now.some((n) => n.pid === p.pid && n.created === p.created));
}

/**
 * `times` close requests `gapMs` apart (one PowerShell, so they can come quickly).
 * A close request from Windows, the way Alt+F4 and the taskbar's Close window
 * send it: WM_SYSCOMMAND / SC_CLOSE to Helm's window, posted from outside the app.
 */
function windowsClose(appPid: number, times = 1, gapMs = 0) {
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Add-Type -Namespace HelmE2E -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);'; ` +
        `$h = (Get-Process -Id ${appPid}).MainWindowHandle; if ($h -eq 0) { throw 'no Helm window' }; ` +
        `for ($i = 0; $i -lt ${times}; $i++) { if ($i -gt 0) { Start-Sleep -Milliseconds ${gapMs} }; ` +
        `if (-not [HelmE2E.W]::PostMessageW($h, 0x0112, [IntPtr]0xF060, [IntPtr]0)) { throw 'PostMessage failed' } }`,
    ],
    { stdio: 'pipe', windowsHide: true },
  );
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const logText = (root: string) =>
  logFiles(sandboxLogs(root))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('');

const dirty = (page: Page) =>
  page.evaluate(() => (globalThis as any).eval('tiles').some((t: any) => t.kind === 'file' && t.view?.dirty));

/** Text of the i-th terminal window (xterm buffer). */
const termText = (page: Page, i: number) =>
  page.evaluate((i) => {
    const t = (globalThis as any).eval('tiles').filter((t: any) => t.term)[i];
    if (!t) return '';
    const b = t.term.buffer.active;
    const out: string[] = [];
    for (let y = 0; y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? '');
    return out.join('\n');
  }, i);

test.describe.configure({ mode: 'serial' });

test.describe('closing Helm', { tag: '@app' }, () => {
  test('a file with unsaved changes to close with', async ({ app, sandbox }) => {
    const { page } = app;
    // startReal has run once its PowerShell terminal is on the board.
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('tiles').filter((t: any) => t.term).length), { timeout: 20_000 }).toBe(1);
    const file = path.join(sandbox, 'alpha', 'src', 'app.js');
    await page.evaluate((p) => (globalThis as any).eval('openFileTile')(p), file);
    const ta = page.locator('section.tile textarea[aria-label="Edit app.js"]');
    await expect(ta).toHaveValue("console.log('alpha');\n");
    await ta.fill("console.log('unsaved');\n");
    await expect.poll(() => dirty(page)).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test("the strip's close button asks about the unsaved file; Cancel keeps Helm open", async ({ app, sandbox }) => {
    const { page } = app;
    await page.locator('#tb-close').click();
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('Save changes to app.js?');
    // A second request while the prompt is up does not stack another prompt.
    await page.locator('#tb-close').click();
    await page.waitForTimeout(300);
    await expect(page.locator('.dlg')).toHaveCount(1);
    await dlg.locator('button', { hasText: 'Cancel' }).click();
    await expect(page.locator('.dlg')).toHaveCount(0);
    await page.waitForTimeout(1000);
    expect(alive(app.pid)).toBe(true);
    expect(await dirty(page)).toBe(true);
    expect(fs.readFileSync(path.join(sandbox, 'alpha', 'src', 'app.js'), 'utf8')).toBe("console.log('alpha');\n");
    await expect.poll(() => logText(sandbox)).toContain('close cancelled');
    expect(app.consoleErrors).toEqual([]);
  });

  test('a close request from Windows (Alt+F4, the taskbar) asks too; Cancel keeps Helm open', async ({ app }) => {
    const { page } = app;
    windowsClose(app.pid);
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('Save changes to app.js?');
    await page.keyboard.press('Escape'); // Escape is Cancel
    await expect(page.locator('.dlg')).toHaveCount(0);
    await page.waitForTimeout(1000);
    expect(alive(app.pid)).toBe(true);
    expect(await dirty(page)).toBe(true);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a close request while another dialog is up does not stack a second prompt', async ({ app }) => {
    const { page } = app;
    // Any other dialog (a paste clash, Restart now's prompt): here a plain one.
    await page.evaluate(() => {
      (globalThis as any).eval('askChoice')('Another question', 'Something else is being asked.', [['cancel', 'Cancel'], ['ok', 'OK', true]]);
    });
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('Another question');
    windowsClose(app.pid);
    await page.waitForTimeout(800);
    await expect(page.locator('.dlg')).toHaveCount(1);
    await expect(dlg).toContainText('Another question');
    expect(alive(app.pid)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a close request during a paste says so first: Wait keeps Helm open, Close anyway goes on', async ({ app, sandbox }) => {
    const { page } = app;
    const setPasting = (on: boolean) => page.evaluate((on) => (globalThis as any).eval(`pasting=${on}`), on);
    // A paste in progress (the flag pasteInto sets while Rust copies).
    await setPasting(true);
    try {
      windowsClose(app.pid);
      const dlg = page.locator('.dlg.on');
      await expect(dlg).toContainText('A paste is in progress');
      await expect(dlg).toContainText('stops it partway');
      await dlg.locator('button', { hasText: 'Wait' }).click();
      await expect(page.locator('.dlg')).toHaveCount(0);
      await page.waitForTimeout(1000);
      expect(alive(app.pid)).toBe(true);

      // Close anyway moves on to the unsaved file; its Cancel still keeps Helm open.
      windowsClose(app.pid);
      await expect(dlg).toContainText('A paste is in progress');
      await dlg.locator('button', { hasText: 'Close anyway' }).click();
      await expect(page.locator('.dlg.on')).toContainText('Save changes to app.js?');
      await page.locator('.dlg.on button', { hasText: 'Cancel' }).click();
      await expect(page.locator('.dlg')).toHaveCount(0);
      await page.waitForTimeout(1000);
      expect(alive(app.pid)).toBe(true);
      expect(await dirty(page)).toBe(true);
      await expect.poll(() => logText(sandbox)).toContain('closing during a paste');
    } finally {
      await setPasting(false);
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test("Don't save closes Helm, and nothing Helm started is left running", async ({ app, sandbox }) => {
    test.setTimeout(120_000);
    const { page } = app;
    // More shells: Command Prompt and Git Bash (when installed) next to the PowerShell
    // one, and a long-running program inside Command Prompt (a grandchild of Helm).
    const ids: string[] = await page.evaluate(() => (globalThis as any).eval('SHELLS').map((s: any) => s.id));
    for (const id of ['cmd', 'gitbash'].filter((id) => ids.includes(id)))
      await page.evaluate(
        ([id, cwd]) => (globalThis as any).eval('createTerm')({ cwd, x: 60, y: 80, w: 500, h: 260, shell: (globalThis as any).eval('shellById')(id) }),
        [id, sandbox] as const,
      );
    const terms = 1 + ['cmd', 'gitbash'].filter((id) => ids.includes(id)).length;
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('tiles').filter((t: any) => t.term).length)).toBe(terms);
    const cmdIndex = 1;
    await expect.poll(() => termText(page, cmdIndex), { timeout: 20_000 }).toContain(sandbox);
    await page.evaluate((i) => (globalThis as any).eval('tiles').filter((t: any) => t.term)[i].term.focus(), cmdIndex);
    await page.keyboard.type('ping -n 600 127.0.0.1');
    await page.keyboard.press('Enter');

    let kids: Proc[] = [];
    await expect
      .poll(
        () => {
          kids = helmChildren(app.pid);
          return kids.map((k) => k.name.toLowerCase());
        },
        { timeout: 20_000 },
      )
      .toEqual(expect.arrayContaining(['pwsh.exe', 'cmd.exe', 'ping.exe']));

    // Shell startup runs short helpers (Git Bash especially): keep the ones that stay, so
    // the check after closing is about Helm, not about a helper that ended on its own.
    await page.waitForTimeout(2000);
    kids = stillRunning(kids);
    expect(kids.map((k) => k.name.toLowerCase())).toEqual(expect.arrayContaining(['pwsh.exe', 'cmd.exe', 'ping.exe']));
    test.info().annotations.push({ type: 'Helm children', description: kids.map((k) => k.name).join(', ') });

    windowsClose(app.pid);
    const dlg = page.locator('.dlg.on');
    await expect(dlg).toContainText('Save changes to app.js?');
    await dlg.locator('button', { hasText: "Don't save" }).click().catch(() => {}); // the page goes with the app
    await expect.poll(() => alive(app.pid), { timeout: 15_000 }).toBe(false);
    await expect.poll(() => stillRunning(kids).map((k) => `${k.name} ${k.pid}`), { timeout: 10_000 }).toEqual([]);
    // Don't save left the file as it was.
    expect(fs.readFileSync(path.join(sandbox, 'alpha', 'src', 'app.js'), 'utf8')).toBe("console.log('alpha');\n");
    expect(logText(sandbox)).toMatch(/closing .*unsaved=true/);
    expect(logText(sandbox)).toContain('Helm closing');
  });
});

/** A fresh app with one unsaved edit in alpha/src/app.js and its PowerShell terminal ready. */
async function appWithUnsavedFile(): Promise<{ app: HelmApp; root: string; file: string; stop: () => Promise<void> }> {
  const root = makeSandbox();
  const { app, stop } = await launchApp(root);
  const { page } = app;
  await expect.poll(() => termText(page, 0), { timeout: 30_000 }).toContain(root);
  const file = path.join(root, 'alpha', 'src', 'app.js');
  await page.evaluate((p) => (globalThis as any).eval('openFileTile')(p), file);
  const ta = page.locator('section.tile textarea[aria-label="Edit app.js"]');
  await expect(ta).toHaveValue("console.log('alpha');\n");
  await ta.fill("console.log('unsaved');\n");
  await expect.poll(() => dirty(page)).toBe(true);
  return { app, root, file, stop };
}

/** The processes Helm started that stay running (a shell's short startup helpers left out). */
async function lastingChildren(app: HelmApp): Promise<Proc[]> {
  let kids: Proc[] = [];
  await expect.poll(() => (kids = helmChildren(app.pid)).map((k) => k.name.toLowerCase()), { timeout: 20_000 }).toContain('pwsh.exe');
  await new Promise((r) => setTimeout(r, 1500));
  return stillRunning(kids);
}

test.describe('closing Helm when the page cannot answer', { tag: '@app' }, () => {
  test('a stuck page: the next close request after 3 s closes Helm, and its children go too', async () => {
    test.setTimeout(150_000);
    const { app, root, file, stop } = await appWithUnsavedFile();
    try {
      const { page } = app;
      // One answered request first, so Rust knows the unsaved file.
      windowsClose(app.pid);
      await expect(page.locator('.dlg.on')).toContainText('Save changes to app.js?');
      await page.keyboard.press('Escape');
      await expect(page.locator('.dlg')).toHaveCount(0);
      const kids = await lastingChildren(app);

      // The page's main thread is stuck for a minute (not awaited: it never answers).
      void page.evaluate(() => {
        const end = Date.now() + 60_000;
        while (Date.now() < end) {
          /* stuck */
        }
      }).catch(() => {});
      await new Promise((r) => setTimeout(r, 500));
      windowsClose(app.pid);
      await new Promise((r) => setTimeout(r, 3500));
      expect(alive(app.pid)).toBe(true); // the first unanswered request only starts the wait
      windowsClose(app.pid);
      await expect.poll(() => alive(app.pid), { timeout: 15_000 }).toBe(false);
      await expect.poll(() => stillRunning(kids).map((k) => `${k.name} ${k.pid}`), { timeout: 10_000 }).toEqual([]);
      const log = logText(root);
      expect(log).toMatch(/did not answer a close request within 3 s; closing anyway.*unsaved=1/);
      expect(log).toContain(file);
      expect(fs.readFileSync(file, 'utf8')).toBe("console.log('alpha');\n");
    } finally {
      await stop();
      removeSandbox(root);
    }
  });

  test('quick repeats keep the prompt; three deliberate requests close Helm while a save never finishes', async () => {
    test.setTimeout(150_000);
    const { app, root, file, stop } = await appWithUnsavedFile();
    try {
      const { page } = app;
      const kids = await lastingChildren(app);
      windowsClose(app.pid);
      const dlg = page.locator('.dlg.on');
      await expect(dlg).toContainText('Save changes to app.js?');

      // A held Alt+F4 or a quick burst: 5 requests within 1 s, and a triple click on the strip's
      // close button. The prompt stays, Helm stays open.
      windowsClose(app.pid, 5, 200);
      await page.locator('#tb-close').click({ clickCount: 3, force: true });
      await page.waitForTimeout(1000);
      expect(alive(app.pid)).toBe(true);
      await expect(page.locator('.dlg')).toHaveCount(1);
      await expect(dlg).toContainText('Save changes to app.js?');
      expect(logText(root)).not.toContain('closing without waiting');

      // Let those counts expire, then the save hangs (an unreachable drive, say).
      await page.waitForTimeout(5500);
      await page.evaluate(() => {
        for (const t of (globalThis as any).eval('tiles')) if (t.kind === 'file') t.view.save = () => new Promise(() => {});
      });
      await dlg.locator('button', { hasText: 'Save' }).last().click();
      await expect(page.locator('.dlg')).toHaveCount(0);
      // Three deliberate requests, 1.2 s apart: the first two only bring Helm to the front...
      windowsClose(app.pid);
      await page.waitForTimeout(1200);
      windowsClose(app.pid);
      await page.waitForTimeout(1200);
      expect(alive(app.pid)).toBe(true);
      // ...the third closes it.
      windowsClose(app.pid);
      await expect.poll(() => alive(app.pid), { timeout: 15_000 }).toBe(false);
      await expect.poll(() => stillRunning(kids).map((k) => `${k.name} ${k.pid}`), { timeout: 10_000 }).toEqual([]);
      const log = logText(root);
      expect(log).toMatch(/closing without waiting for the prompt.*requests=3 unsaved=1/);
      expect(log).toContain(file);
    } finally {
      await stop();
      removeSandbox(root);
    }
  });
});
