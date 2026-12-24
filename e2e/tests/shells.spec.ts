import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, test, typeText } from '../fixtures';
import { sideRow } from '../fixtures/deck';

/*
 * The menus list the shells found on this computer. The app looks for PowerShell 7, Windows PowerShell, Command Prompt,
 * Git Bash, MSYS2, Cygwin, Nushell, every WSL distro (each its own entry, not Docker Desktop's) and the Developer
 * PowerShell and Developer Command Prompt of Visual Studio: at every start, when Settings > Terminals opens, and from its
 * Detect again button. The + menu, the right-click menus and Settings > Terminals show that one list. The last list is
 * kept (canvas-terminal-shells) so the menus are right at once on the next start, and a saved default that is no longer
 * installed falls back to the first shell found, with a note in Settings. The demo keeps its sample list.
 *
 * The app tests share one app and one sandbox and run in order. "Found" is checked against what this computer has, and
 * a shell that comes and goes is played by answering Helm's own "where nu" question (the page's desktop.childProcess).
 */

const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const row = (page: Page, p: string) => page.locator(sideRow(p));
const ids = (page: Page) => read<string[]>(page, 'SHELLS.map(s=>s.id)');
const names = (page: Page) => read<string[]>(page, 'SHELLS.map(s=>s.name)');
/** The names of a menu's shell entries (the ones with a glyph in the shell column and no sub-text), in order. */
const menuNames = (page: Page) => page.locator('.menu.on .mi .nm').allTextContents();

async function ready(page: Page) {
  // the real world is in (startReal swapped in the real shell maker), not only the kept list
  await expect.poll(() => read<string>(page, 'REAL_READY&&typeof SHELLS[0]?.file'), { timeout: 30_000 }).toBe('string');
  // the look at start has finished (it runs behind the start when a kept list was there)
  await expect.poll(() => read<boolean>(page, 'shellsBusy===null&&Array.isArray(store.get(SHELLS_KEY))'), { timeout: 30_000 }).toBe(true);
}
async function openShells(page: Page) {
  await page.locator('#tb-set').click();
  await expect(page.locator('.prefs')).toHaveClass(/\bon\b/);
  await page.locator('.prefs .pf-it[data-sec="terminal"]').click();
  await expect(page.locator('.prefs .pf-it[data-sec="terminal"]')).toHaveAttribute('aria-current', 'true');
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
/**
 * Helm's "where nu" answers with a path (Nushell is installed), with nothing (it is not), runs out of time, cannot
 * start, or answers as this computer does.
 */
const nushell = (page: Page, how: 'there' | 'gone' | 'timeout' | 'fails' | 'real') =>
  page.evaluate((how) => {
    const g = globalThis as any;
    const cp = g.eval('desktop').childProcess;
    cp.__real ??= cp.exec;
    cp.exec =
      how === 'real'
        ? cp.__real
        : (c: string, o: unknown) =>
            c !== 'where nu'
              ? cp.__real(c, o)
              : how === 'fails'
                ? Promise.reject(new Error('the command could not start'))
                : Promise.resolve(
                    how === 'there'
                      ? { code: 0, stdout: 'C:\\e2e-not-here\\nu.exe\r\n', stderr: '' }
                      : how === 'timeout'
                        ? { code: null, signal: 'SIGTERM', stdout: '', stderr: '' }
                        : { code: 1, stdout: '', stderr: '' },
                  );
  }, how);

/**
 * Folder names that would run something if a shell ever read them as part of a command: cmd's "&", PowerShell's quote
 * and its curly forms, "%", "^", ";", "$(" and a backtick. (Windows allows no double quote in a name.)
 */
const HOSTILE = [
  'a&mkdir pwned&b',
  "q' ; mkdir pwned ; '",
  'c\u2019 ; mkdir pwned ; \u2018d',
  '%ComSpec% ^e ;f $(mkdir pwned) `mkdir pwned`',
  'plain folder',
];
/** Every kind of shell Helm knows, with sample data, and what its start line and variables are for a folder. */
const startLines = (page: Page, cwd: string) =>
  page.evaluate((cwd) => {
    const g = globalThis as any;
    const inst = 'C:\\Program Files (x86)\\Microsoft Visual Studio\\18\\BuildTools';
    return Object.keys(g.eval('SHELL_KINDS')).map((kind: string) => {
      const sh = g.eval('shellMake')({ id: kind === 'wsl' ? 'wsl:Ubuntu-24.04' : kind, file: 'C:\\x\\shell.exe', distro: kind === 'wsl' ? 'Ubuntu-24.04' : undefined, inst: /^vs/.test(kind) ? inst : undefined });
      return { kind, args: sh.args(cwd) as string[], env: (sh.env(cwd) || {}) as Record<string, string> };
    });
  }, cwd);
/** No start line holds the folder as part of a command: it is absent, or an argument of its own that a program takes as a value. */
function checkStartLines(lines: Awaited<ReturnType<typeof startLines>>, cwd: string, name: string) {
  expect(lines.map((l) => l.kind).sort()).toEqual(['cmd', 'cygwin', 'gitbash', 'msys2', 'nu', 'powershell', 'pwsh', 'vscmd', 'vsps', 'wsl']);
  for (const { kind, args, env } of lines) {
    const why = `${kind} in ${JSON.stringify(name)}`;
    args.forEach((a, i) => {
      if (a === cwd) expect(['-WorkingDirectory', '--cd'], why).toContain(args[i - 1]);
      else {
        expect(a, why).not.toContain(name);
        expect(a, why).not.toContain('pwned');
      }
    });
    // the only variables: bash is told to stay, and Visual Studio's script is told the folder, as a value
    for (const [k, v] of Object.entries(env)) {
      expect(['CHERE_INVOKING', 'VSCMD_START_DIR'], why).toContain(k);
      expect(v, why).toBe(k === 'CHERE_INVOKING' ? '1' : cwd);
    }
    expect(Object.keys(env), why).toEqual(kind === 'vscmd' ? ['VSCMD_START_DIR'] : ['gitbash', 'msys2', 'cygwin'].includes(kind) ? ['CHERE_INVOKING'] : []);
  }
  const of = (k: string) => lines.find((l) => l.kind === k)!.args;
  // the two that used to hold a "cd" or a Set-Location with the folder in it
  expect(of('cmd')).toEqual([]);
  expect(of('powershell')).toEqual(['-NoLogo']);
  expect(of('gitbash')).toEqual(['-l', '-i']);
  expect(of('pwsh')).toEqual(['-NoLogo', '-WorkingDirectory', cwd]);
  expect(of('wsl')).toEqual(['-d', 'Ubuntu-24.04', '--cd', cwd]);
  expect(of('vsps').join(' ')).not.toMatch(/Set-Location/);
  expect(of('vscmd').join(' ')).not.toMatch(/\bcd\b/);
}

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
  test('the + menu, a folder menu and Settings > Terminals list exactly the shells this computer has', async ({ app, sandbox }) => {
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
    expect(await menuNames(page)).toEqual(['Claude Code', 'Start a team...', ...all]);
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

    // Settings > Terminals: the same rows, a Detect again button and its plain note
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

      // Nushell is removed: opening Settings > Terminals looks again by itself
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
      await expect(page.locator('.menu.on .mi').nth(2).locator('.def.on')).toHaveText('Default');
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
      // the shell has started (its prompt stands last; Visual Studio's start script takes seconds): a line typed
      // before that goes to whatever reads the console during the start
      await expect.poll(async () => (await termText(page, i)).trimEnd(), { timeout: 90_000, message: id + ' prompt' }).toMatch(/>$/);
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

  test('a terminal opened before Helm finished starting gets the real shell in the real folder, never a demo shell', async ({ app, sandbox }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await ready(page);
    // the moment right after the page's script ran, before startReal has the real makers (the user's + or a key then)
    // (the page's CSP forbids eval in the page's own world, so the init script names the page's globals directly)
    await page.addInitScript(() =>
      addEventListener('DOMContentLoaded', () => {
        const g = globalThis as any;
        // @ts-expect-error the page's own top-level bindings
        g.__earlyReady = REAL_READY;
        // @ts-expect-error the page's own top-level bindings
        g.__early = createTerm({ cwd: rootPath, x: 60, y: 90, w: 760, h: 320, shell: SHELLS[0] });
      }),
    );
    await page.reload({ waitUntil: 'load' });
    expect(await read<boolean>(page, 'window.__earlyReady')).toBe(false);
    await expect.poll(() => read<boolean>(page, 'REAL_READY'), { timeout: 30_000 }).toBe(true);
    // the real pty (it has a pid) in the sandbox root, not the demo's fake shell
    await expect.poll(() => read<number | undefined>(page, 'window.__early.sess.pid'), { timeout: 30_000 }).toBeGreaterThan(0);
    const text = () => read<string>(page, "(()=>{const b=window.__early.term.buffer.active,o=[];for(let y=0;y<b.length;y++)o.push(b.getLine(y)?.translateToString(true)??'');return o.join('\\n')})()");
    await read(page, "window.__early.sess.write('echo EARLY-REAL\\r');true");
    await expect.poll(text, { timeout: 30_000 }).toMatch(/^EARLY-REAL\s*$/m);
    expect(await text()).not.toMatch(/Demo|not in the demo/);
    // its prompt stands in the sandbox folder (the real root), not the demo's ~/Code
    expect(await text()).toContain(path.basename(sandbox));
    expect(await read<boolean>(page, "log.text().includes('opened before start, started now')")).toBe(true);
    // gone from tiles (closeTile removes it on a timer) before the next test counts terminals
    await read(page, 'closeTile(window.__early);true');
    await expect.poll(() => read<boolean>(page, 'tiles.includes(window.__early)')).toBe(false);
    await read(page, 'delete window.__early;true');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('a folder name never runs a command (app)', { tag: ['@app', '@terminal'] }, () => {
  test('no kind of shell has the folder in a command, whatever the folder is called', async ({ app, sandbox }) => {
    await ready(app.page);
    for (const name of HOSTILE) checkStartLines(await startLines(app.page, path.join(sandbox, name)), path.join(sandbox, name), name);
  });

  test('terminals opened in folders with hostile names start there and run nothing', async ({ app, sandbox }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await ready(page);
    const found = await ids(page);
    // the shells that start without a distro or Visual Studio; each opens in each folder
    const kinds = ['cmd', 'powershell', 'pwsh', 'gitbash'].filter((k) => found.includes(k));
    expect(kinds).toContain('cmd');
    for (const [n, name] of HOSTILE.entries()) {
      const dir = path.join(sandbox, `HELMDIR${n} ${name}`);
      fs.mkdirSync(dir);
      for (const id of kinds) {
        const i: number = await page.evaluate(
          ([id, cwd]) => {
            const g = globalThis as any;
            g.eval('createTerm')({ cwd, x: 20, y: 40, w: 1100, h: 420, shell: g.eval('shellById')(id) });
            return g.eval('tiles').filter((t: any) => t.term).length - 1;
          },
          [id, dir] as const,
        );
        // the prompt names the folder: the shell stands in it
        await expect.poll(() => termText(page, i), { timeout: 60_000, message: `${id} in ${name}` }).toContain(`HELMDIR${n}`);
        expect(await read<string>(page, `tiles.filter(t=>t.term)[${i}].state`), `${id} in ${name}`).not.toBe('dead');
        // closed and gone before the next one opens, so the index of the next is its own
        await read(page, `void closeTile(tiles.filter(t=>t.term)[${i}])`);
        await expect.poll(() => read<number>(page, 'tiles.filter(t=>t.term).length')).toBe(i);
      }
      // nothing in the name ran: no "pwned" folder anywhere a shell could have made one
      for (const where of [dir, sandbox, path.dirname(sandbox)]) expect(fs.existsSync(path.join(where, 'pwned')), `${name}: ${where}`).toBe(false);
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test('a look that got no answer keeps a shell; only a clean "not found" removes it', async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    test.skip((await ids(page)).includes('nu'), 'Nushell is installed here');
    const detect = () => read<boolean>(page, '(async()=>{await shellsDetect();return true})()');
    try {
      await nushell(page, 'there');
      await detect();
      expect(await ids(page)).toContain('nu');
      const before = await ids(page);
      // the command ran out of time, then could not start at all: nothing changes
      for (const how of ['timeout', 'fails'] as const) {
        await nushell(page, how);
        await detect();
        expect(await ids(page), how).toEqual(before);
        expect(await read<string[]>(page, 'store.get(SHELLS_KEY).map(s=>s.id)'), how).toEqual(before);
      }
      // a file check that nobody can answer keeps Git Bash (or leaves it out as it was)
      await read(page, "(()=>{window.__st=desktop.fs.state;desktop.fs.state=p=>/bash\\.exe$/i.test(p)?Promise.resolve({state:'unknown',fixed:false}):window.__st(p);return 1})()");
      await detect();
      expect(await ids(page)).toEqual(before);
      await read(page, 'void(desktop.fs.state=window.__st)');
      // the look counts the kinds it kept (Nushell's question still cannot start), and that count is what goes into
      // the log. The count is read from the look itself: the looks above ran within two seconds of each other, and
      // the log writes the same message again that soon only as "(repeated N times)"
      expect(await read<number>(page, '(async()=>(await detectShells(SHELLS.map(s=>s.data))).kept)()')).toBe(1);
      // the log has counts only, and names nothing
      const lines = () =>
        logFiles(sandboxLogs(sandbox))
          .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
          .filter((l) => l.includes('shells detected'));
      await expect.poll(() => lines().length, { timeout: 10_000 }).toBeGreaterThan(0);
      for (const l of lines()) expect(l).toMatch(/ INFO {2}shell {2}shells detected( {2}count=\d+ changed=(true|false) kept=\d+ ms=\d+| \(repeated \d+ times\))\s*$/);
      // a clean "not found": it leaves
      await nushell(page, 'gone');
      await detect();
      expect(await ids(page)).not.toContain('nu');
    } finally {
      await nushell(page, 'real');
      await read(page, 'void(window.__st&&(desktop.fs.state=window.__st))');
      await detect();
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('the shells in the demo', { tag: ['@demo', '@terminal', '@settings'] }, () => {
  test('no kind of shell has the folder in a command, whatever the folder is called', async ({ preview }) => {
    for (const name of HOSTILE) checkStartLines(await startLines(preview.page, 'C:\\Code\\' + name), 'C:\\Code\\' + name, name);
  });

  test('the demo keeps its sample list, with no Detect again', async ({ preview }) => {
    const page = preview.page;
    await expect.poll(() => read<boolean>(page, "tiles.some(t=>t.kind==='term')"), { timeout: 30_000 }).toBe(true);
    const sample = ['PowerShell 7', 'Windows PowerShell', 'Command Prompt', 'Git Bash'];
    expect(await names(page)).toEqual(sample);
    await page.locator('#new-btn').click();
    await expect(page.locator('.menu.on')).toBeVisible();
    expect(await menuNames(page)).toEqual(['Claude Code', 'Start a team...', ...sample]);
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu')).toHaveCount(0);
    await page.locator('#set-btn').click();
    await expect(page.locator('.prefs')).toHaveClass(/\bon\b/);
    await page.locator('.prefs .pf-it[data-sec="terminal"]').click();
    await expect(page.locator('.prefs .pf-shell .nm')).toHaveText(sample);
    await expect(page.locator('.prefs [data-act="shells-detect"]')).toHaveCount(0);
    await expect(page.locator('.prefs .pf-card-t', { hasText: /^Shells$/ })).toHaveCount(1);
    // nothing is kept or looked for in the demo
    expect(await read<unknown>(page, 'store.get(SHELLS_KEY)??null')).toBeNull();
    await page.keyboard.press('Escape');
    expect(preview.consoleErrors).toEqual([]);
  });
});
