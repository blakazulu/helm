import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Replace in files (round 60 C, side by side; docs/DECISIONS.md "Replace in files look"). Search in files gets a
 * Replace field; Review reads the search's files again (the app: replace.rs; the demo: rpDemo over FILES) and shows
 * the files on the left with a tick and a count each, Before and After on the right with a tick per changed line, the
 * files that cannot change in a locked "Cannot change" group, and one Apply that counts what is ticked. Apply writes
 * only the ticked lines of files still as reviewed (a file changed on disk since is named and left alone); the result
 * shows Undo, which puts the exact bytes back. Esc goes back to the matches first. Nova's helm_tool replace_in_files
 * opens the review, asks the spoken approval and then answers counts; undo:true is Undo.
 *
 * Each test writes its own files with a word nothing else has, in a folder of its own, and searches only there (the
 * bar's folder scope): the app's in the sandbox's notes folder, the demo's in the sample files (nebula-app).
 */

type World = 'app' | 'demo';
type Files = {
  /** The folder searched (a path the page uses). */
  dir: string;
  read: (rel: string) => Promise<string>;
  write: (rel: string, text: string) => Promise<void>;
  /** A file's path as the page knows it. */
  full: (rel: string) => string;
};
type Body = (page: Page, errors: string[], w: World, f: Files, sandbox: string) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
let n = 0;

/** A fresh folder of files for one test (the app's on disk from outside Helm; the demo's in FILES). */
async function files(page: Page, w: World, sandbox: string, init: Record<string, string>): Promise<Files> {
  const name = 'rp-' + ++n + '-' + Date.now().toString(36);
  if (w === 'app') {
    await expect.poll(() => js<boolean>(page, 'REAL_READY===true'), { timeout: 30_000 }).toBe(true);
    const dir = path.join(sandbox, 'notes', name);
    const full = (rel: string) => path.join(dir, ...rel.split('/'));
    const f: Files = {
      dir,
      full,
      read: async (rel) => fs.readFileSync(full(rel), 'utf8'),
      write: async (rel, text) => {
        fs.mkdirSync(path.dirname(full(rel)), { recursive: true });
        fs.writeFileSync(full(rel), text);
      },
    };
    for (const [rel, text] of Object.entries(init)) await f.write(rel, text);
    return f;
  }
  await expect(page.locator('section.tile').first()).toBeVisible();
  const key = (rel: string) => 'nebula-app/' + name + '/' + rel;
  const f: Files = {
    dir: '~/Code/nebula-app/' + name,
    full: (rel) => '~/Code/' + key(rel),
    read: (rel) => js<string>(page, `FILES[${JSON.stringify(key(rel))}]`),
    write: (rel, text) => page.evaluate(([k, t]) => void ((globalThis as any).eval('FILES')[k] = t), [key(rel), text]),
  };
  for (const [rel, text] of Object.entries(init)) await f.write(rel, text);
  return f;
}

/** Search in files for q in the folder only, the replacement typed, then Review: waits for the review. */
async function review(page: Page, f: Files, q: string, rep: string) {
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);true');
  await page.evaluate((dir) => (globalThis as any).eval('spOpen')('content', { now: true, scope: { type: 'folder', path: dir } }), f.dir);
  const inp = page.locator('.spot .sp-in');
  await inp.fill('');
  await typeText(page, q);
  await page.locator('.spot [data-r]').fill(rep);
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'type');
  const go = page.locator('.spot .sp-fbar [data-rv=go]');
  await expect(go).toBeEnabled({ timeout: 15_000 });
  await go.click();
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'review', { timeout: 15_000 });
}
const apply = (page: Page) => page.locator('.spot .sp-fbar [data-rv=go]');
const navRow = (page: Page, name: string) => page.locator('.spot .sp-rr').filter({ has: page.locator('.tx b', { hasText: new RegExp('^' + name.replace('.', '\\.') + '$') }) });

bodies.push(['the review shows every changed line side by side; unticking changes the count; Apply writes only the ticked lines and Undo puts the bytes back', async (page, errors, w, f0) => {
  const f = f0;
  const a = 'let zqUser = 1;\r\nconst b = zqUser + zqUser;\r\n// keep\r\nreturn zqUser;\r\n';
  const b = '# zqUser\n\nCall zqUser(id).\n';
  await f.write('src/a.ts', a);
  await f.write('docs/b.md', b);
  await review(page, f, 'zqUser', 'fetchProfile');
  // two files, all ticked: a.ts has 3 changed lines (4 matches), b.md 2
  await expect(page.locator('.spot .sp-rr:not(.blk)')).toHaveCount(2);
  await expect(apply(page)).toHaveText('Apply 5 changes in 2 files');
  await navRow(page, 'a.ts').click();
  await expect(page.locator('.spot .sp-rph b')).toHaveText('a.ts');
  await expect(page.locator('.spot .sp-rw.ch')).toHaveCount(3);
  // Before strikes the match, After shows what it becomes, the unchanged line between them is context
  const row2 = page.locator('.spot .sp-rw.ch[data-n="2"]');
  await expect(row2.locator('.l del')).toHaveCount(2);
  await expect(row2.locator('.r .c')).toHaveText('const b = fetchProfile + fetchProfile;', { useInnerText: true });
  await expect(page.locator('.spot .sp-rw:not(.ch)').filter({ hasText: '// keep' })).toHaveCount(1);
  // untick line 2: one change less, the file's tick goes mixed, the row says it stays
  await row2.locator('.sp-cb').click();
  await expect(apply(page)).toHaveText('Apply 4 changes in 2 files');
  await expect(navRow(page, 'a.ts').locator('.sp-cb')).toHaveAttribute('aria-checked', 'mixed');
  await expect(page.locator('.spot .sp-rw.off[data-n="2"] .r .kp')).toHaveCount(2);
  // a whole file off and on again from its tick on the left
  await navRow(page, 'b.md').locator('.sp-cb').click();
  await expect(apply(page)).toHaveText('Apply 2 changes in 1 file');
  await navRow(page, 'b.md').locator('.sp-cb').click();
  await expect(apply(page)).toHaveText('Apply 4 changes in 2 files');
  await apply(page).click();
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'done', { timeout: 15_000 });
  // a.ts lines 1 and 4, b.md both: 4 matches
  await expect(page.locator('.spot .sp-rdone b')).toHaveText('Replaced 4 matches in 2 files');
  expect(await f.read('src/a.ts')).toBe('let fetchProfile = 1;\r\nconst b = zqUser + zqUser;\r\n// keep\r\nreturn fetchProfile;\r\n');
  expect(await f.read('docs/b.md')).toBe('# fetchProfile\n\nCall fetchProfile(id).\n');
  // Undo: both back byte for byte, then the matches again
  await page.locator('.spot .sp-rdone [data-undo]').click();
  await expect(page.locator('.spot')).not.toHaveAttribute('data-rv', 'done');
  await expect(page.locator('#toast')).toContainText('Undone: 2 files are back as they were.');
  expect(await f.read('src/a.ts')).toBe(a);
  expect(await f.read('docs/b.md')).toBe(b);
  // nothing left to undo
  expect((await js<{ written: number }>(page, 'rpUndo()')).written).toBe(0);
  await js(page, 'spClose(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['files that cannot change are listed in their own group and never written; Esc goes back to the matches first', async (page, errors, w, f) => {
  await f.write('ok.txt', 'zqLock here\n');
  await f.write('open.txt', 'zqLock in an open file\n');
  // a file with unsaved edits in Helm
  const t = await page.evaluate((p) => {
    const t = (globalThis as any).eval('openFileTile')(p);
    return t.view.ready.then(() => { t.view.insertText('// mine\n'); return !!t.view.dirty; });
  }, f.full('open.txt'));
  expect(t).toBe(true);
  await review(page, f, 'zqLock', 'zqDone');
  await expect(page.locator('.spot .sp-rh')).toHaveText('Cannot change');
  await expect(page.locator('.spot .sp-rr.blk')).toHaveCount(1);
  await page.locator('.spot .sp-rr.blk').click();
  await expect(page.locator('.spot .sp-rmsg')).toContainText('Unsaved edits in Helm');
  await expect(apply(page)).toHaveText('Apply 1 change in 1 file');
  // Esc: back to the matches, the bar stays; a second Esc closes it
  await page.keyboard.press('Escape');
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', /^(type|)$/);
  await expect(page.locator('.spot')).toHaveClass(/\bon\b/);
  await page.locator('.spot .sp-fbar [data-rv=go]').click();
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'review');
  await apply(page).click();
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'done');
  expect(await f.read('ok.txt')).toBe('zqDone here\n');
  expect(await f.read('open.txt')).toBe('zqLock in an open file\n');
  await page.keyboard.press('Escape');
  await expect(page.locator('.spot')).not.toHaveAttribute('data-rv', 'done');
  await page.keyboard.press('Escape');
  await expect(page.locator('.spot')).not.toHaveClass(/\bon\b/);
  await js(page, "for(const t of [...tiles])if(t.kind==='file'){t.view.dirty=false;closeTile(t);}true");
  expect(errors).toEqual([]);
}]);

bodies.push(['a file changed on disk after the review is named and left alone; the others are written', async (page, errors, w, f) => {
  await f.write('a.txt', 'one zqStale\n');
  await f.write('b.txt', 'two zqStale\n');
  await review(page, f, 'zqStale', 'zqNew');
  await f.write('a.txt', 'one zqStale, edited elsewhere\n');
  await apply(page).click();
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'done');
  await expect(page.locator('.spot .sp-rdone b')).toHaveText('Replaced 1 match in 1 file');
  await expect(page.locator('.spot .sp-rsum')).toContainText('1 file left as it was');
  expect(await f.read('a.txt')).toBe('one zqStale, edited elsewhere\n');
  expect(await f.read('b.txt')).toBe('two zqNew\n');
  await navRow(page, 'a.txt').click();
  await expect(page.locator('.spot .sp-rmsg')).toContainText('Changed on disk since the review');
  await js(page, 'spClose(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['Nova: replace_in_files opens the review and asks first; approved, it replaces what is ticked and answers counts; undo puts it back', async (page, errors, w, f) => {
  const text = 'zqNova one\nzqNova two\n';
  await f.write('n.txt', text);
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);NAP.apr=null;true');
  const folder = w === 'app' ? path.relative(await js<string>(page, 'spRoot()'), f.dir) : f.dir.replace('~/Code/', '');
  const args = JSON.stringify({ find: 'zqNova', replace: 'zqDone', folder });
  const call = () => js<any>(page, `novaRunTool('helm_tool',${JSON.stringify({ tool: 'replace_in_files', args })})`);
  const asked = await call();
  expect(asked.needs_approval, JSON.stringify(asked)).toBe(true);
  expect(asked.phrase).toBe('I approve replacing in 1 file');
  expect(asked.said).toContain('2 changes in 1 file');
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'review');
  // nothing written before the approval
  expect(await f.read('n.txt')).toBe(text);
  // the user unticks line 2 in the review, then approves by voice
  await page.locator('.spot .sp-rw.ch[data-n="2"] .sp-cb').click();
  await js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=(a?a.at+500:now-1000);NAP.cap=null;novaHeard('I approve replacing',true);return true})()`);
  const done = await call();
  expect(done, JSON.stringify(done)).toMatchObject({ ok: true, count: 1 });
  expect(done.said).toContain('Replaced 1 match in 1 file');
  expect(await f.read('n.txt')).toBe('zqDone one\nzqNova two\n');
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'done');
  const undo = await js<any>(page, `novaRunTool('helm_tool',${JSON.stringify({ tool: 'replace_in_files', args: '{"undo":true}' })})`);
  expect(undo.said).toBe('Put back 1 file.');
  expect(await f.read('n.txt')).toBe(text);
  // nothing found: no review, no approval asked
  const none = await js<any>(page, `novaRunTool('helm_tool',${JSON.stringify({ tool: 'replace_in_files', args: JSON.stringify({ find: 'zqNeverThere', replace: 'x', folder }) })})`);
  expect(none.said).toContain('nothing to replace');
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  await js(page, 'spClose(true);true');
  expect(errors).toEqual([]);
}]);

test.describe('replace in files (app)', { tag: ['@app', '@replace', '@search'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies)
    test(name, async ({ app, sandbox }) => {
      const f = await files(app.page, 'app', sandbox, {});
      await body(app.page, app.consoleErrors, 'app', f, sandbox);
    });

  test('read-only and not-UTF-8 files are locked with their reason and never written', async ({ app, sandbox }) => {
    const { page } = app;
    const f = await files(page, 'app', sandbox, { 'ok.txt': 'zqKind\n', 'ro.txt': 'zqKind\n', 'l.txt': 'zqKind\n' });
    fs.writeFileSync(f.full('l.txt'), Buffer.from('zqKind caf\xe9\n', 'latin1'));
    fs.chmodSync(f.full('ro.txt'), 0o444);
    try {
      await review(page, f, 'zqKind', 'zqOut');
      await expect(page.locator('.spot .sp-rr.blk')).toHaveCount(2);
      const why = await js<string[]>(page, 'RP.plan.blk.map(f=>f.lock).sort()');
      expect(why).toEqual(['encoding', 'readonly']);
      await apply(page).click();
      await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'done');
      expect(await f.read('ok.txt')).toBe('zqOut\n');
      expect(fs.readFileSync(f.full('ro.txt'), 'utf8')).toBe('zqKind\n');
      expect(fs.readFileSync(f.full('l.txt')).equals(Buffer.from('zqKind caf\xe9\n', 'latin1'))).toBe(true);
      // no temporary file is left beside them
      expect(fs.readdirSync(f.dir).sort()).toEqual(['l.txt', 'ok.txt', 'ro.txt']);
    } finally {
      fs.chmodSync(f.full('ro.txt'), 0o666);
      await js(page, 'spClose(true);true');
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('replace in files (demo)', { tag: ['@demo', '@replace', '@search'] }, () => {
  for (const [name, body] of bodies)
    test(name, async ({ preview }) => {
      const f = await files(preview.page, 'demo', '', {});
      await body(preview.page, preview.consoleErrors, 'demo', f, '');
    });
});
