import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test, typeText } from '../fixtures';

/*
 * The menus list the shells found on this computer. The app looks for PowerShell 7, Windows PowerShell, Command Prompt,
 * Git Bash, MSYS2, Cygwin, Nushell, every WSL distro (each its own entry, not Docker Desktop's) and the Developer
 * PowerShell and Developer Command Prompt of Visual Studio: at every start, when Settings > Shells opens, and from its
 * Detect again button. The + menu, the right-click menus and Settings > Shells show that one list. The last list is
 * kept (canvas-terminal-shells) so the menus are right at once on the next start, and a saved default that is no longer
 * installed falls back to the first shell found, with a note in Settings. The demo keeps its sample list.
 *
 * The app tests share one app and one sandbox and run in order. "Found" is checked against what this computer has, and
 * a shell that comes and goes is played by answering Helm's own "where nu" question (the page's desktop.childProcess).
 */

const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const row = (page: Page, p: string) => page.locator(`#tree .row[data-path="${p.replace(/\\/g, '\\\\')}"]`);
const ids = (page: Page) => read<string[]>(page, 'SHELLS.map(s=>s.id)');
const names = (page: Page) => read<string[]>(page, 'SHELLS.map(s=>s.name)');
/** The names of a menu's shell entries (the ones with a glyph in the shell column and no sub-text), in order. */
const menuNames = (page: Page) => page.locator('.menu.on .mi .nm').allTextContents();

async function ready(page: Page) {
  await expect.poll(() => read<string>(page, 'typeof SHELLS[0]?.file'), { timeout: 30_000 }).toBe('string');
  // the look at start has finished (it runs behind the start when a kept list was there)
  await expect.poll(() => read<boolean>(page, 'shellsBusy===null&&Array.isArray(store.get(SHELLS_KEY))'), { timeout: 30_000 }).toBe(true);
}
async function openShells(page: Page) {
  await page.locator('#tb-set').click();
  await expect(page.locator('.prefs')).toHaveClass(/\bon\b/);
  await page.locator('.prefs .pf-it[data-sec="shells"]').click();
  await expect(page.locator('.prefs .pf-it[data-sec="shells"]')).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => read<boolean>(page, 'shellsBusy===null')).toBe(true);
}
async function closeSheet(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.locator('.prefs')).toHaveCount(0);
}
async function detectAgain(page: Page) {
  const b = page.locator('.prefs [data-act="shells-detect"]');
  await b.click();
  await expect(b).toHaveText('Detect again');
  await expect(b).toBeEnabled();
}
/** Helm's "where nu" answers with a path (Nushell is installed), with nothing (it is not), or as this computer does. */
const nushell = (page: Page, how: 'there' | 'gone' | 'real') =>
  page.evaluate((how) => {
    const g = globalThis as any;
    const cp = g.eval('desktop').childProcess;
    cp.__real ??= cp.exec;
    cp.exec =
      how === 'real'
        ? cp.__real
        : (c: string, o: unknown) =>
            c === 'where nu' ? Promise.resolve(how === 'there' ? { code: 0, stdout: 'C:\\e2e-not-here\\nu.exe\r\n', stderr: '' } : { code: 1, stdout: '', stderr: '' }) : cp.__real(c, o);
  }, how);

/** The whole text of the i-th terminal. */
const termText = (page: Page, i: number) =>
  page.evaluate((i) => {
    const t = (globalThis as any).eval('tiles').filter((t: any) => t.term)[i];
    if (!t) return '';
    const b = t.term.buffer.active;
    const out: string[] = [];
    for (let y = 0; y < b.length; y++) {
      const line = b.getLine(y);
      if (!line) continue;
      if (line.isWrapped && out.length) out[out.length - 1] += line.translateToString(true);
      else out.push(line.translateToString(true));
    }
    return out.join('\n');
  }, i);

/** What this computer has, asked from Node the way Helm asks. */
function onThisComputer() {
  const run = (file: string, args: string[], enc: BufferEncoding = 'utf8') => {
    try {
      return execFileSync(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 }).toString(enc);
    } catch {
      return '';
    }
  };
  const where = (n: string) => run('where.exe', [n]).split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  const distros = run('wsl.exe', ['--list', '--quiet'], 'utf16le')
    .replace(/\u0000/g, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[\w.-]{1,80}$/.test(l) && !/^docker-desktop/i.test(l));
  return {
    pwsh: !!where('pwsh'),
    nu: !!where('nu'),
    gitbash: ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'].some((p) => fs.existsSync(p)),
    msys2: fs.existsSync('C:\\msys64\\usr\\bin\\bash.exe'),
    cygwin: ['C:\\cygwin64\\bin\\bash.exe', 'C:\\cygwin\\bin\\bash.exe'].some((p) => fs.existsSync(p)),
    distros,
  };
}

test.describe.configure({ mode: 'serial' });

test.describe('the shells found on this computer (app)', { tag: ['@app', '@terminal', '@settings'] }, () => {
  test('the + menu, a folder menu and Settings > Shells list exactly the shells this computer has', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const have = onThisComputer();
    const found = await ids(page);
    // Windows always has these two; the others are there only when installed
    expect(found).toEqual(expect.arrayContaining(['powershell', 'cmd']));
    for (const k of ['pwsh', 'nu', 'gitbash', 'msys2', 'cygwin'] as const) expect(found.includes(k), k).toBe(have[k]);
    // every WSL distro is its own entry, and Docker Desktop's are not listed
    expect(found.filter((id) => id.startsWith('wsl'))).toEqual(have.distros.map((d) => 'wsl:' + d));
    expect(found.some((id) => /docker-desktop/i.test(id))).toBe(false);
    expect(new Set(found).size).toBe(found.length);
    // each one can be started: a file, and arguments for a folder
    expect(await read<boolean>(page, "SHELLS.every(s=>typeof s.file==='string'&&s.file&&Array.isArray(s.args('C:\\\\x'))&&s.name&&s.g)")).toBe(true);
    expect(await read<string[]>(page, "SHELLS.filter(s=>s.id.startsWith('wsl:')).map(s=>s.args('C:\\\\x').join(' '))")).toEqual(
      have.distros.map((d) => `-d ${d} --cd C:\\x`),
    );
    const all = await names(page);

    // the + menu: exactly these, the default marked once
    await page.locator('#new-btn').click();
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await menuNames(page)).toEqual(all);
    await expect(page.locator('.menu.on .def.on')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu')).toHaveCount(0);

    // a folder's right-click menu ends with the same list
    await row(page, path.join(sandbox, 'notes')).click({ button: 'right' });
    await expect(page.locator('.menu.on')).toBeVisible();
    const inMenu = await menuNames(page);
    for (const n of all) expect(inMenu).toContain(n);
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu')).toHaveCount(0);

    // Settings > Shells: the same rows, a Detect again button and its plain note
    await openShells(page);
    await expect(page.locator('.prefs .pf-shell .nm')).toHaveText(all);
    await expect(page.locator('.prefs [data-act="shells-detect"]')).toHaveText('Detect again');
    await expect(page.locator('.prefs [data-out="shellNote"]')).toHaveText('Helm looks for shells when it starts and when this page opens.');
    await expect(page.locator('.prefs [data-out="shellNote"]')).not.toHaveClass(/\bwarn\b/);
    await closeSheet(page);

    // the list is kept for the next start, as plain data
    expect(await read<string[]>(page, 'store.get(SHELLS_KEY).map(s=>s.id)')).toEqual(found);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a shell installed later appears after Detect again; one that is gone leaves, and a default that is gone falls back', async ({ app }) => {
    const { page } = app;
    await ready(page);
    const first = (await ids(page))[0];
    const firstName = (await names(page))[0];
    try {
      await openShells(page);
      // Nushell gets installed
      await nushell(page, 'there');
      await detectAgain(page);
      const nu = page.locator('.prefs [data-shell="nu"]');
      await expect(nu).toHaveText('Set default');
      await expect(page.locator('.prefs .toast.on')).toHaveText(/^\d+ shells? found$/);
      expect(await ids(page)).toContain('nu');
      expect(await read<string[]>(page, "shellById('nu').args('C:\\\\x')")).toEqual([]);
      // it becomes the default
      await nu.click();
      await expect(nu).toHaveText('Default');
      expect(await read<string>(page, 'defaultShell().id')).toBe('nu');
      await closeSheet(page);
      await page.locator('#new-btn').click();
      await expect(page.locator('.menu.on .mi', { hasText: 'Nushell' }).locator('.def.on')).toHaveText('Default');
      await page.keyboard.press('Escape');
      await expect(page.locator('.menu')).toHaveCount(0);

      // Nushell is removed: opening Settings > Shells looks again by itself
      await nushell(page, 'gone');
      await openShells(page);
      await expect(page.locator('.prefs [data-shell="nu"]')).toHaveCount(0);
      expect(await ids(page)).not.toContain('nu');
      // the saved choice stays, new terminals use the first shell found, and Settings says so quietly
      expect(await read<string>(page, "store.get('canvas-terminal-shell')")).toBe('nu');
      expect(await read<string>(page, 'defaultShell().id')).toBe(first);
      const note = page.locator('.prefs [data-out="shellNote"]');
      await expect(note).toHaveText(`Nushell is no longer installed, so new terminals use ${firstName}.`);
      await expect(note).toHaveClass(/\bwarn\b/);
      await expect(page.locator(`.prefs [data-shell="${first}"]`)).toHaveText('Default');
      await closeSheet(page);
      await page.locator('#new-btn').click();
      await expect(page.locator('.menu.on')).toBeVisible();
      expect(await menuNames(page)).not.toContain('Nushell');
      await expect(page.locator('.menu.on .mi').first().locator('.def.on')).toHaveText('Default');
      await page.keyboard.press('Escape');
      await expect(page.locator('.menu')).toHaveCount(0);

      // picking a shell again clears the note
      await openShells(page);
      await page.locator(`.prefs [data-shell="cmd"]`).click();
      await expect(note).toHaveText('Helm looks for shells when it starts and when this page opens.');
      await expect(note).not.toHaveClass(/\bwarn\b/);
      await page.locator(`.prefs [data-shell="${first}"]`).click();
      await closeSheet(page);
    } finally {
      await nushell(page, 'real');
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('the kept list is the menu at once on the next start, and the look behind the start corrects it', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    const real = await ids(page);
    test.skip(real.includes('nu'), 'Nushell is installed here, so a kept Nushell entry would be right');
    // the list kept from "last time" names a shell that is no longer there, an entry Helm does not know and a broken one
    await read(
      page,
      "store.set(SHELLS_KEY,[...store.get(SHELLS_KEY),{id:'nu',file:'C:\\\\e2e-not-here\\\\nu.exe'},{id:'zzz',file:'C:\\\\x.exe'},{id:'wsl:a b',file:'wsl.exe',distro:'a b'}])",
    );
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    // the look at start put the list right and kept it
    await expect.poll(() => ids(page), { timeout: 30_000 }).toEqual(real);
    expect(await read<string[]>(page, 'store.get(SHELLS_KEY).map(s=>s.id)')).toEqual(real);
    // the page logged the look: counts and timing, never a path or a name
    const lines = () =>
      logFiles(sandboxLogs(sandbox))
        .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
        .filter((l) => l.includes('shells detected'));
    await expect.poll(() => lines().length, { timeout: 10_000 }).toBeGreaterThan(1);
    for (const l of lines()) expect(l).not.toMatch(/\.exe|Ubuntu|Program Files|e2e-not-here/i);
    expect(app.consoleErrors).toEqual([]);
  });

  test('the Developer shells of Visual Studio open with its tools, in the folder asked for', async ({ app, sandbox }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await ready(page);
    const found = await ids(page);
    const dev = ['vscmd', 'vsps'].filter((id) => found.includes(id));
    test.skip(!dev.length, 'Visual Studio is not installed');
    const dir = path.join(sandbox, 'notes');
    for (const id of dev) {
      const i: number = await page.evaluate(
        ([id, cwd]) => {
          const g = globalThis as any;
          g.eval('createTerm')({ cwd, x: 20, y: 40, w: 1100, h: 420, shell: g.eval('shellById')(id) });
          return g.eval('tiles').filter((t: any) => t.term).length - 1;
        },
        [id, dir] as const,
      );
      await page.evaluate((i) => (globalThis as any).eval('tiles').filter((t: any) => t.term)[i].term.focus(), i);
      // Visual Studio's variables are set (its version prints as digits), and the shell stands in the folder
      await typeText(page, id === 'vscmd' ? 'echo VS-E2E-%VSCMD_VER%- & cd' : "Write-Output ('VS-E2E-'+$env:VSCMD_VER+'-'); (Get-Location).Path");
      await page.keyboard.press('Enter');
      await expect.poll(() => termText(page, i), { timeout: 90_000, message: id }).toMatch(/^VS-E2E-\d[\w.+-]*-\s*$/m);
      await expect.poll(() => termText(page, i), { timeout: 20_000, message: id + ' folder' }).toContain(dir);
      expect(await read<string>(page, `tiles.filter(t=>t.term)[${i}].el.querySelector('.bar .sh').textContent`)).toBe(
        id === 'vscmd' ? 'Developer Command Prompt' : 'Developer PowerShell',
      );
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('the shells in the demo', { tag: ['@demo', '@terminal', '@settings'] }, () => {
  test('the demo keeps its sample list, with no Detect again', async ({ preview }) => {
    const page = preview.page;
    await expect.poll(() => read<boolean>(page, "tiles.some(t=>t.kind==='term')"), { timeout: 30_000 }).toBe(true);
    const sample = ['PowerShell 7', 'Windows PowerShell', 'Command Prompt', 'Git Bash'];
    expect(await names(page)).toEqual(sample);
    await page.locator('#new-btn').click();
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await menuNames(page)).toEqual(sample);
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu')).toHaveCount(0);
    await page.locator('#set-btn').click();
    await expect(page.locator('.prefs')).toHaveClass(/\bon\b/);
    await page.locator('.prefs .pf-it[data-sec="shells"]').click();
    await expect(page.locator('.prefs .pf-shell .nm')).toHaveText(sample);
    await expect(page.locator('.prefs [data-act="shells-detect"]')).toHaveCount(0);
    await expect(page.locator('.prefs .pf-card-t')).toHaveText('Shells');
    // nothing is kept or looked for in the demo
    expect(await read<unknown>(page, 'store.get(SHELLS_KEY)??null')).toBeNull();
    await page.keyboard.press('Escape');
    expect(preview.consoleErrors).toEqual([]);
  });
});
