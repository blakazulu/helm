import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Paths typed into a shell (a sidebar item dropped on a terminal, files pasted
 * with Ctrl+V, a file's Run command) are quoted for that window's shell, so no
 * file name can run as a command, even in an admin shell: PowerShell single
 * quotes, cmd double quotes with % kept from expanding, bash single quotes.
 */

/** Names Windows allows that a shell would read as commands, variables or several words. */
const NAMES = [
  'sp ace.txt',
  'semi;colon & amp.txt',
  'dollar $(echo PWN-E2E) $HOME.txt',
  "tick `echo PWN-E2E` q'uote.txt",
  'pct %OS% %PATH% 100%.txt',
  'caret ^ bang! (paren) @at.txt',
];

const quoteFor = (page: Page, kind: string, p: string) =>
  page.evaluate(([kind, p]) => (globalThis as any).eval('quoteFor')(kind, p) as string | null, [kind, p] as const);

test.describe('quoting paths for a shell (demo)', { tag: ['@demo', '@terminal'] }, () => {
  test('each shell kind gets its own quoting', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    const cases: [string, string, string | null][] = [
      // plain paths stay as they are
      ['ps', 'C:\\Code\\a-b_c.txt', 'C:\\Code\\a-b_c.txt'],
      ['cmd', 'C:\\Code\\a-b_c.txt', 'C:\\Code\\a-b_c.txt'],
      ['sh', '/home/me/a.txt', '/home/me/a.txt'],
      // PowerShell: single quotes, quotes doubled (the curly ones too); $ and ` stay literal
      ['ps', "C:\\it's $(x) `y` ; & %z%", "'C:\\it''s $(x) `y` ; & %z%'"],
      ['ps', 'C:\\a\u2019b', "'C:\\a\u2019\u2019b'"],
      // cmd: double quotes; every % outside them, behind ^
      ['cmd', 'C:\\a b & c;d $e', '"C:\\a b & c;d $e"'],
      ['cmd', 'C:\\x %PATH% y', '"C:\\x "^%"PATH"^%" y"'],
      ['cmd', 'C:\\say "hi"', null],
      // bash, zsh, WSL: single quotes, ' as '\''
      ['sh', "/tmp/it's $(x) `y`;&", "'/tmp/it'\\''s $(x) `y`;&'"],
      // fish: also \ escaped inside single quotes
      ['fish', "/tmp/a\\b'c", "'/tmp/a\\\\b\\'c'"],
      // a newline would press Enter: refused everywhere
      ['ps', 'C:\\a\nb', null],
      ['sh', '/a\rb', null],
    ];
    for (const [kind, p, want] of cases) expect(await quoteFor(page, kind, p), `${kind} ${JSON.stringify(p)}`).toBe(want);
    // The shell kind comes from the window's shell.
    expect(
      await page.evaluate(() =>
        ['pwsh', 'powershell', 'cmd', 'gitbash', 'wsl', 'zsh', 'bash', 'fish', 'login'].map((id) => (globalThis as any).eval('shellKind')(id)),
      ),
    ).toEqual(['ps', 'ps', 'cmd', 'sh', 'sh', 'sh', 'sh', 'fish', 'sh']);
    expect(consoleErrors).toEqual([]);
  });

  test('a sidebar file dropped on a demo terminal types its path', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const typed = await page.evaluate(() => {
      const g = globalThis as any;
      const t = g.eval('tiles').find((t: any) => t.kind === 'term');
      let sent = '';
      const write = t.sess.write.bind(t.sess);
      t.sess.write = (d: string) => {
        sent += d;
        return write(d);
      };
      const dt = new DataTransfer();
      dt.setData('application/x-canvas-path', g.eval('DEMO_ROOT') + '/my notes.md');
      t.el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      return { sent, shell: t.shellId };
    });
    expect(typed.shell).toBe('pwsh');
    expect(typed.sent).toBe("'~/Code/nebula-app/my notes.md' ");
    expect(consoleErrors).toEqual([]);
  });
});

/** Text of a terminal window, wrapped lines joined. */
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

const count = (text: string, re: RegExp) => (text.match(re) || []).length;

/** How each shell prints a file, typed before the dropped path, and the shell's id. */
const SHELLS: { id: string; before: string; after: string }[] = [
  { id: 'pwsh', before: 'Get-Content -LiteralPath ', after: '' },
  { id: 'powershell', before: 'Get-Content -LiteralPath ', after: '' },
  { id: 'cmd', before: 'type ', after: '' },
  { id: 'gitbash', before: 'cat ', after: '' },
];

test.describe.configure({ mode: 'serial' });

test.describe('quoting paths for a real shell', { tag: ['@app', '@terminal'] }, () => {
  for (const sh of SHELLS) {
    test(`${sh.id}: dropped paths with spaces, ; $ \` ' % & arrive whole and run nothing`, async ({ app, sandbox }) => {
      test.setTimeout(120_000);
      const { page } = app;
      // the real world is in (startReal swapped in the real shell maker); the shells list alone comes earlier
      await expect.poll(() => page.evaluate(() => (globalThis as any).eval('REAL_READY&&typeof SHELLS[0]?.file')), { timeout: 20_000 }).toBe('string');
      const ids: string[] = await page.evaluate(() => (globalThis as any).eval('SHELLS').map((s: any) => s.id));
      test.skip(!ids.includes(sh.id), `${sh.id} is not installed`);
      // Every file holds one line, so a path that arrives whole prints it once.
      const dir = path.join(sandbox, 'quoting');
      fs.mkdirSync(dir, { recursive: true });
      for (const n of NAMES) fs.writeFileSync(path.join(dir, n), 'FOUND-E2E\n');
      const i: number = await page.evaluate(
        ([id, cwd]) => {
          const g = globalThis as any;
          g.eval('createTerm')({ cwd, x: 20, y: 40, w: 1100, h: 420, shell: g.eval('shellById')(id) });
          return g.eval('tiles').filter((t: any) => t.term).length - 1;
        },
        [sh.id, dir] as const,
      );
      await page.evaluate((i) => (globalThis as any).eval('tiles').filter((t: any) => t.term)[i].term.focus(), i);
      await typeText(page, 'echo READY-E2E');
      await page.keyboard.press('Enter');
      await expect.poll(() => termText(page, i), { timeout: 45_000 }).toMatch(/^READY-E2E\s*$/m);

      // One command at a time, each step waiting for the shell instead of a fixed pause: a
      // command typed while the previous one still runs can be lost (Git Bash under load).
      const lastLine = async () => (await termText(page, i)).split('\n').map((l) => l.trimEnd()).filter(Boolean).at(-1) ?? '';
      for (const [k, n] of NAMES.entries()) {
        await typeText(page, sh.before);
        await expect.poll(lastLine, { message: `${sh.before.trim()} echoed` }).toContain(sh.before.trim());
        await page.evaluate(
          ([i, p]) => {
            const t = (globalThis as any).eval('tiles').filter((t: any) => t.term)[i];
            const dt = new DataTransfer();
            dt.setData('application/x-canvas-path', p);
            t.el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
          },
          [i, path.join(dir, n)] as const,
        );
        // the path's start echoed (the rest may wrap or be quoted differently per shell)
        await expect.poll(lastLine, { message: `the path of ${n} echoed` }).toContain(n.slice(0, 4));
        if (sh.after) await typeText(page, sh.after);
        await page.keyboard.press('Enter');
        // It printed its line, and the prompt is back (PowerShell and cmd end it with >, bash with $).
        await expect
          .poll(
            async () => {
              const text = await termText(page, i);
              const found = count(text, /^FOUND-E2E\s*$/gm);
              const after = text.slice(text.lastIndexOf('FOUND-E2E')).split('\n').slice(1).map((l) => l.trimEnd()).filter(Boolean);
              return found === k + 1 && /[>$]$/.test(after.at(-1) ?? '') ? 'done' : `${found} printed`;
            },
            { timeout: 30_000, message: `${n} printed once, then the prompt` },
          )
          .toBe('done');
      }
      const text = await termText(page, i);
      // Nothing in a name ran: no PWN line, and the files are all there is.
      expect(count(text, /^PWN-E2E\s*$/gm), text).toBe(0);
      expect(fs.readdirSync(dir).sort()).toEqual([...NAMES].sort());
      expect(app.consoleErrors).toEqual([]);
    });
  }
});
