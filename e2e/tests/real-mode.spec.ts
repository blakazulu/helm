import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { cardBranch, cardChg, sideCards, sideOpen, sideRow } from '../fixtures/deck';

/**
 * Helm's real mode inside the Tauri app (the tauriDesktop() shim over the Rust
 * commands), on the sandbox folder: sidebar, terminals, files, git, scripts.
 * The tests share one app and run in order.
 */

/** Text of the i-th terminal window (xterm buffer; WebGL draws on a canvas, so the DOM has no text). */
const termText = (page: Page, i: number) =>
  page.evaluate((i) => {
    const t = (globalThis as any).eval('tiles').filter((t: any) => t.term)[i];
    if (!t) return '';
    const b = t.term.buffer.active;
    const out: string[] = [];
    for (let y = 0; y < b.length; y++) {
      const line = b.getLine(y);
      if (!line) continue;
      // A wrapped line continues the one above it: join them so long paths read whole.
      if (line.isWrapped && out.length) out[out.length - 1] += line.translateToString(true);
      else out.push(line.translateToString(true));
    }
    return out.join('\n');
  }, i);

const termCount = (page: Page) =>
  page.evaluate(() => (globalThis as any).eval('tiles').filter((t: any) => t.term).length as number);

/** The sidebar row for a path under the sandbox. */
const row = (page: Page, p: string) => page.locator(sideRow(p));

test.describe.configure({ mode: 'serial' });

test.describe('real mode', { tag: ['@app', '@boot', '@terminal', '@files', '@git'] }, () => {
  // Any test may run alone (-g) on a freshly started app. Wait until real mode has started and its first terminal
  // shows its prompt, so no test races the switch from the demo (its windows, layout and terminal resizes).
  test.beforeEach(async ({ app, sandbox }) => {
    const { page } = app;
    await expect(page.locator('#root-in')).toHaveValue(sandbox, { timeout: 30_000 });
    await expect.poll(() => termText(page, 0), { timeout: 30_000 }).toContain(sandbox);
  });

  test('the sidebar shows the sandbox folder and its projects', async ({ app, sandbox }) => {
    const { page } = app;
    await expect(page.locator('html')).toHaveClass(/\btauri\b/);
    await expect(page.locator('#root-in')).toHaveValue(sandbox);
    for (const name of ['alpha', 'beta', 'notes']) await expect(row(page, path.join(sandbox, name))).toBeVisible();
    // No demo banner or access gate in the app.
    await expect(page.locator('.banner')).toHaveCount(0);
    await expect(page.locator('.gate')).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a PowerShell terminal runs a command', async ({ app, sandbox }) => {
    const { page } = app;
    // startReal opens one terminal on the root with the default shell.
    await expect.poll(() => termCount(page)).toBe(1);
    const tile = page.locator('section.tile').first();
    await expect(tile.locator('.sh')).toHaveText(/PowerShell/);
    // The shell is ready once it has printed its prompt (ConPTY waits for xterm to answer its cursor query).
    await expect.poll(() => termText(page, 0), { timeout: 20_000 }).toContain(sandbox);
    await tile.locator('.term').click();
    await typeText(page, 'echo hello-e2e');
    await page.keyboard.press('Enter');
    await expect.poll(() => termText(page, 0), { timeout: 15_000 }).toMatch(/^hello-e2e\s*$/m);
    expect(app.consoleErrors).toEqual([]);
  });

  test('alpha shows its changes, and the diff of the modified file', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    // The project's card counts its two changes: README.md modified, notes.txt untracked.
    await expect(page.locator(cardChg(alpha))).toHaveText('2 chg', { timeout: 20_000 });
    await expect(page.locator(cardBranch(alpha))).toHaveText('⎇ main');
    await row(page, alpha).click();
    await expect.poll(() => page.evaluate(() => (globalThis as any).eval('!deckGuarded()'))).toBe(true);
    await expect(row(page, path.join(alpha, 'README.md')).locator('.badge')).toHaveText('M');
    await expect(row(page, path.join(alpha, 'notes.txt')).locator('.badge')).toHaveText('U');
    await expect(row(page, path.join(alpha, 'src')).locator('.badge')).toHaveText(''); // nothing changed in src

    await row(page, path.join(alpha, 'README.md')).click();
    const peek = page.locator('.peek');
    await expect(peek).toBeVisible();
    await peek.locator('.seg button', { hasText: 'Diff' }).click();
    const diff = peek.locator('.sbs');
    await expect(diff.locator('.sbs-h')).toContainText('Last commit');
    await expect(diff).toContainText('A test project.');
    await expect(diff).toContainText('A test project, changed.');
    await page.keyboard.press('Escape');
    await expect(peek).toHaveCount(0);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a file opens, and an edit saves to disk', async ({ app, sandbox }) => {
    const { page } = app;
    const file = path.join(sandbox, 'alpha', 'notes.txt');
    await sideOpen(page, path.join(sandbox, 'alpha'));
    await row(page, file).click();
    const peek = page.locator('.peek');
    const ta = peek.locator('textarea');
    await expect(ta).toHaveValue('not tracked yet\n');
    await ta.fill('saved by the e2e test\n');
    await ta.press('Control+s');
    await expect(page.locator('#toast')).toHaveText('Saved notes.txt');
    expect(fs.readFileSync(file, 'utf8')).toBe('saved by the e2e test\n');
    await page.keyboard.press('Escape');
    await expect(peek).toHaveCount(0);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a package.json script runs in a new terminal', async ({ app, sandbox }) => {
    const { page } = app;
    const beta = path.join(sandbox, 'beta');
    await sideOpen(page, beta);
    const before = await termCount(page);
    await row(page, path.join(beta, 'package.json')).click({ button: 'right' });
    const menu = page.locator('.menu');
    await expect(menu).toContainText('Scripts (npm)');
    await menu.locator('.mi', { has: page.locator('.nm', { hasText: /^hi$/ }) }).click();
    await expect.poll(() => termCount(page)).toBe(before + 1);
    await expect.poll(() => termText(page, before), { timeout: 30_000 }).toMatch(/^hi-e2e\s*$/m);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('the desktop shim keeps early keys and early events, and goes quiet after exit', async ({ app, sandbox }) => {
    const { page } = app;
    const r = await page.evaluate(async (cwd) => {
      const d = (globalThis as any).eval('desktop');
      const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
      const p = d.pty.spawn('cmd.exe', ['/q', '/k'], { cwd, cols: 80, rows: 24 });
      // Typed before pty_spawn has answered: must be kept and sent, not dropped.
      const pidAtFirst = p.pid;
      p.write('echo early^-e2e\r');
      // Events arriving before any handler is attached must wait for one.
      await sleep(1000);
      let out = '';
      let exit: any = null;
      // output arrives as raw bytes (a Uint8Array) and is decoded as xterm does
      const dec = new TextDecoder();
      p.onData((c: Uint8Array) => {
        const t = dec.decode(c, { stream: true });
        out += t;
        // what xterm would do: answer ConPTY's cursor position query
        if (t.includes('\x1b[6n')) p.write('\x1b[1;1R');
      });
      p.onExit((e: any) => (exit = e));
      p.onError((e: any) => (out += '[error ' + e.message + ']'));
      for (let i = 0; i < 100 && !/^early-e2e/m.test(out); i++) await sleep(100);
      const sawEarly = /^early-e2e/m.test(out);
      await p.write('exit 5\r');
      for (let i = 0; i < 100 && !exit; i++) await sleep(100);
      // after the exit: these do nothing and do not fail
      await p.write('ignored\r');
      await p.resize(100, 30);
      await p.kill();
      return { pidAtFirst, pid: p.pid, sawEarly, exit, tail: out.slice(-200) };
    }, sandbox);
    expect(r.pidAtFirst).toBeNull();
    expect(typeof r.pid).toBe('number');
    expect(r.sawEarly, r.tail).toBe(true);
    expect(r.exit).toEqual({ exitCode: 5 });
    expect(app.consoleErrors).toEqual([]);
  });

  test('a terminal in a folder that is gone shows an error', async ({ app, sandbox }) => {
    const { page } = app;
    const gone = path.join(sandbox, 'vanishing');
    fs.mkdirSync(gone);
    // Show it in the sidebar (re-open the root from the deck's root pill), then delete it on disk.
    await page.locator('.deck-head .root-pill').click();
    await page.locator('#root-in').fill(sandbox);
    await page.locator('#root-in').press('Enter');
    await expect(row(page, gone)).toBeVisible();
    fs.rmSync(gone, { recursive: true });

    const before = await termCount(page);
    await row(page, gone).click({ button: 'right' });
    const menu = page.locator('.menu');
    await expect(menu).toContainText('Open in vanishing');
    await menu.locator('.mi', { hasText: 'PowerShell' }).first().click();
    await expect.poll(() => termCount(page)).toBe(before + 1);
    await expect
      .poll(() => termText(page, before), { timeout: 15_000 })
      .toContain(`Could not start a shell here: the folder ${gone} does not exist`);
    await expect(page.locator('section.tile').last().locator('.state')).toHaveClass(/\bdead\b/);
    expect(app.consoleErrors).toEqual([]);
  });

  test('a problem while a terminal runs is noted, and the window keeps working', async ({ app }) => {
    const { page } = app;
    const before = await termCount(page);
    // Catch the event handler of the next terminal's channel, so the test can play a runtime error event from Rust.
    await page.evaluate(() => {
      const w = window as any;
      const proto = w.__TAURI__.core.Channel.prototype;
      const d = Object.getOwnPropertyDescriptor(proto, 'onmessage')!;
      w.__handlers = [];
      Object.defineProperty(proto, 'onmessage', {
        configurable: true,
        get: d.get,
        set(h: any) {
          w.__handlers.push(h);
          d.set!.call(this, h);
        },
      });
      try {
        w.eval('newTerm()');
      } finally {
        Object.defineProperty(proto, 'onmessage', d);
      }
    });
    await expect.poll(() => termCount(page)).toBe(before + 1);
    await expect.poll(() => termText(page, before), { timeout: 20_000 }).toMatch(/PS .+>/);
    await page.evaluate(() => (window as any).__handlers[0]({ event: 'error', data: { message: 'e2e resize problem' } }));
    // Shown as the window's Problem badge, never written into the terminal (ConPTY's next repaint would erase it).
    const tile = page.locator('section.tile').nth(before);
    const badge = tile.locator('.bar .tp-badge');
    await expect(badge).toHaveText('Problem');
    await badge.click();
    const pop = tile.locator('.tp-pop');
    await expect(pop.locator('h4')).toHaveText('A problem in this terminal');
    await expect(pop.locator('code')).toHaveText('e2e resize problem');
    // a second problem counts up and shows the latest; a real resize failure reads as one
    await page.evaluate(() => (window as any).__handlers[0]({ event: 'error', data: { message: 'could not resize the terminal: e2e handle' } }));
    await expect(badge).toHaveText('2 problems');
    await expect(pop.locator('h4')).toHaveText('Helm could not resize this terminal');
    await expect(pop.locator('.tp-more')).toHaveText('1 earlier in this window.');
    await pop.getByRole('button', { name: 'Dismiss' }).click();
    await expect(tile.locator('.tprob')).toHaveCount(0);
    expect(await termText(page, before)).not.toContain('e2e resize problem');
    await expect(tile.locator('.state')).not.toHaveClass(/\bdead\b/);
    expect(await termText(page, before)).not.toContain('Could not start a shell here');
    const logged = await page.evaluate(() =>
      (window as any).eval('log').entries().filter((e: any) => e.area === 'pty' && e.msg === 'terminal error').length,
    );
    // two problems, one line: the log's flood guard counts a repeat within 2 s instead of writing it again
    expect(logged).toBe(1);
    // still a working shell
    await tile.locator('.term').click();
    await typeText(page, 'echo still-e2e');
    await page.keyboard.press('Enter');
    await expect.poll(() => termText(page, before), { timeout: 15_000 }).toMatch(/^still-e2e\s*$/m);
    expect(app.consoleErrors).toEqual([]);
  });

  test('if real mode cannot start, Helm says why, and Try again starts it', async ({ app, sandbox }) => {
    const { page } = app;
    await page.evaluate(() => (window as any).eval('realFailed')(new Error('e2e startup problem')));
    const gate = page.locator('.gate');
    await expect(gate).toContainText('Helm could not start');
    await expect(gate).toContainText('e2e startup problem');
    await gate.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.gate')).toHaveCount(0);
    await expect(page.locator('#root-in')).toHaveValue(sandbox);
    await expect.poll(() => termCount(page)).toBe(1);
  });
});
