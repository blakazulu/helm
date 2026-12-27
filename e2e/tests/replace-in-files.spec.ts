import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';

/**
 * Replace in files (round 60 C, side by side; docs/DECISIONS.md "Replace in files look"). Search in files gets a
 * Replace field; Review reads the search's files again (the app: replace.rs; the demo: rpDemo over FILES) and shows
 * the files on the left with a tick and a count each, Before and After on the right with a tick per changed line, the
 * files that cannot change in a locked "Cannot change" group, and one Apply that counts the matches ticked (every
 * match of a long line is shown; a line with more than one says how many). Apply writes
 * only the ticked lines of files still as reviewed (a file changed on disk since is named and left alone); the result
 * shows Undo, which puts the exact bytes back. Esc goes back to the matches first. Nova AI's nova_tool replace_in_files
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

/** A fresh folder of files for one test (the app's on disk from outside Nova; the demo's in FILES). */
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
/** Opens `full` in a file window and marks it as having unsaved edits (as nova-acts.spec.ts does). */
async function dirtyWindow(page: Page, full: string) {
  await js(page, `(()=>{window.__rpf=openFileTile(${JSON.stringify(full)});return true})()`);
  await expect.poll(() => js<boolean>(page, '!!window.__rpf.view')).toBe(true);
  await js(page, 'window.__rpf.view.dirty=true;true');
}
const closeDirty = (page: Page) => js(page, 'if(window.__rpf){window.__rpf.view.dirty=false;closeTile(window.__rpf);delete window.__rpf;}true');
/** The user's words as Rust's 'heard' event brings them, once Nova AI asked for them (as in nova-see-use.spec.ts). */
const heard = (page: Page, text: string) =>
  js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=a?a.at+500:now-1000;NAP.cap=null;novaHeard(${JSON.stringify(text)},true);return true})()`);
const navRow = (page: Page, name: string) => page.locator('.spot .sp-rr').filter({ has: page.locator('.tx b', { hasText: new RegExp('^' + name.replace('.', '\\.') + '$') }) });

bodies.push(['the review shows every changed line side by side; unticking changes the count; Apply writes only the ticked lines and Undo puts the bytes back', async (page, errors, w, f0) => {
  const f = f0;
  const a = 'let zqUser = 1;\r\nconst b = zqUser + zqUser;\r\n// keep\r\nreturn zqUser;\r\n';
  const b = '# zqUser\n\nCall zqUser(id).\n';
  await f.write('src/a.ts', a);
  await f.write('docs/b.md', b);
  await review(page, f, 'zqUser', 'fetchProfile');
  // two files, all ticked; the count is matches: a.ts 4 on 3 lines, b.md 2
  await expect(page.locator('.spot .sp-rr:not(.blk)')).toHaveCount(2);
  await expect(apply(page)).toHaveText('Apply 6 changes in 2 files');
  await expect(navRow(page, 'a.ts').locator('.sp-pill')).toHaveText('4/4');
  await navRow(page, 'a.ts').click();
  await expect(page.locator('.spot .sp-rph b')).toHaveText('a.ts');
  await expect(page.locator('.spot .sp-rw.ch')).toHaveCount(3);
  // Before strikes the match, After shows what it becomes, the unchanged line between them is context
  const row2 = page.locator('.spot .sp-rw.ch[data-n="2"]');
  await expect(row2.locator('.l del')).toHaveCount(2);
  // a line with two matches says so beside its tick
  await expect(row2.locator('.g .mc')).toHaveText('×2');
  await expect(page.locator('.spot .sp-rw.ch[data-n="1"] .g .mc')).toHaveCount(0);
  await expect(row2.locator('.r .c')).toHaveText('const b = fetchProfile + fetchProfile;', { useInnerText: true });
  await expect(page.locator('.spot .sp-rw:not(.ch)').filter({ hasText: '// keep' })).toHaveCount(1);
  // untick line 2: its two matches less, the file's tick goes mixed, the row says it stays
  await row2.locator('.sp-cb').click();
  await expect(apply(page)).toHaveText('Apply 4 changes in 2 files');
  await expect(navRow(page, 'a.ts').locator('.sp-pill')).toHaveText('2/4');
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
  // a file with unsaved edits in Nova
  await dirtyWindow(page, f.full('open.txt'));
  await review(page, f, 'zqLock', 'zqDone');
  await expect(page.locator('.spot .sp-rh')).toHaveText('Cannot change');
  await expect(page.locator('.spot .sp-rr.blk')).toHaveCount(1);
  await page.locator('.spot .sp-rr.blk').click();
  await expect(page.locator('.spot .sp-rmsg')).toContainText('Unsaved edits in Nova');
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
  // the result's hint says what Esc does there
  await expect(page.locator('.spot .sp-hints')).toContainText('Back to the matches');
  await page.keyboard.press('Escape');
  await expect(page.locator('.spot')).not.toHaveAttribute('data-rv', 'done');
  await page.keyboard.press('Escape');
  await expect(page.locator('.spot')).not.toHaveClass(/\bon\b/);
  await closeDirty(page);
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

bodies.push(['a long line shows every match in the review, and the counts are matches', async (page, errors, w, f) => {
  // three matches on one line of over 1,000 characters, two of them far past the first 400
  const line = 'zqLong ' + 'a'.repeat(600) + ' zqLong ' + 'b'.repeat(600) + ' zqLong end';
  await f.write('one.json', line + '\nnext\n');
  await review(page, f, 'zqLong', 'zqShort');
  await expect(apply(page)).toHaveText('Apply 3 changes in 1 file');
  const row = page.locator('.spot .sp-rw.ch[data-n="1"]');
  await expect(row.locator('.l del')).toHaveCount(3);
  await expect(row.locator('.r ins')).toHaveCount(3);
  await expect(row.locator('.g .mc')).toHaveText('×3');
  // the text left out between them is "…", never a match
  await expect(row.locator('.l .c')).toContainText('…');
  await apply(page).click();
  await expect(page.locator('.spot .sp-rdone b')).toHaveText('Replaced 3 matches in 1 file');
  expect(await f.read('one.json')).toBe(line.replaceAll('zqLong', 'zqShort') + '\nnext\n');
  await js(page, 'spClose(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['Undo leaves a file with unsaved edits in Nova, names it, and puts it back on a later Undo', async (page, errors, w, f) => {
  await f.write('u1.txt', 'zqUndo one\n');
  await f.write('u2.txt', 'zqUndo two\n');
  await review(page, f, 'zqUndo', 'zqBack');
  await apply(page).click();
  await expect(page.locator('.spot .sp-rdone b')).toHaveText('Replaced 2 matches in 2 files');
  await dirtyWindow(page, f.full('u1.txt'));
  await page.locator('.spot .sp-rdone [data-undo]').click();
  await expect(page.locator('#toast')).toContainText('Unsaved edits in Nova, not undone yet: u1.txt');
  expect(await f.read('u1.txt')).toBe('zqBack one\n');
  expect(await f.read('u2.txt')).toBe('zqUndo two\n');
  // the result stays, with Undo for the file left
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'done');
  await expect(page.locator('.spot .sp-rdone [data-undo]')).toContainText('Undo 1 file left');
  // Nova AI's undo answers the counts with it
  const u = await js<any>(page, `novaRunTool('nova_tool',${JSON.stringify({ tool: 'replace_in_files', args: '{"undo":true}' })})`);
  expect(u.said).toContain('1 file has unsaved edits in Nova');
  expect(await f.read('u1.txt')).toBe('zqBack one\n');
  // once it is saved or closed, Undo puts it back
  await closeDirty(page);
  await page.locator('.spot .sp-rdone [data-undo]').click();
  await expect(page.locator('#toast')).toContainText('Undone: 1 file is back as it was.');
  expect(await f.read('u1.txt')).toBe('zqUndo one\n');
  await js(page, 'spClose(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['with a replacement typed, a search that fails shows its error in the bar; Enter in the Replace field is Review', async (page, errors, w, f) => {
  await f.write('e.txt', 'zqErr here\n');
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);true');
  await page.evaluate((dir) => (globalThis as any).eval('spOpen')('content', { now: true, scope: { type: 'folder', path: dir } }), f.dir);
  await page.locator('.spot [data-r]').fill('zqOk');
  // a regex that does not compile
  await js(page, "SP.st.rx=true;spSyncFilters();true");
  await page.locator('.spot .sp-in').fill('');
  await typeText(page, 'zqErr(');
  await expect(page.locator('.spot .sp-fbar .sum b')).toHaveText('The search failed', { timeout: 15_000 });
  await expect(page.locator('.spot .sp-fbar .sum')).toHaveClass(/\berr\b/);
  await expect(page.locator('.spot .sp-fbar .sum small')).not.toHaveText('');
  await expect(apply(page)).toBeDisabled();
  // fixed: Enter in the Replace field opens the review, the bar stays
  await js(page, "SP.st.rx=false;spSyncFilters();true");
  await page.locator('.spot .sp-in').fill('');
  await typeText(page, 'zqErr');
  await expect(apply(page)).toBeEnabled({ timeout: 15_000 });
  await page.locator('.spot [data-r]').press('Enter');
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'review', { timeout: 15_000 });
  await expect(page.locator('.spot')).toHaveClass(/\bon\b/);
  expect(await f.read('e.txt')).toBe('zqErr here\n');
  await js(page, 'spClose(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['Nova AI: replace_in_files opens the review and asks first; approved, it replaces what is ticked and answers counts; undo puts it back', async (page, errors, w, f) => {
  const text = 'zqNova one\nzqNova two\n';
  await f.write('n.txt', text);
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);NAP.apr=null;true');
  const folder = w === 'app' ? path.relative(await js<string>(page, 'spRoot()'), f.dir) : f.dir.replace('~/Code/', '');
  const args = JSON.stringify({ find: 'zqNova', replace: 'zqDone', folder });
  const call = () => js<any>(page, `novaRunTool('nova_tool',${JSON.stringify({ tool: 'replace_in_files', args })})`);
  const asked = await call();
  expect(asked.needs_approval, JSON.stringify(asked)).toBe(true);
  expect(asked.phrase).toBe('I approve replacing in 1 file');
  expect(asked.said).toContain('2 changes in 1 file');
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'review');
  // nothing written before the approval
  expect(await f.read('n.txt')).toBe(text);
  // the user unticks line 2 in the review: the ask was for two changes, so it is dropped and Nova AI asks again for
  // the one that is ticked (an approval is good for exactly the ticked set it was spoken for); then approved by voice
  await page.locator('.spot .sp-rw.ch[data-n="2"] .sp-cb').click();
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  const again = await call();
  expect(again.needs_approval, JSON.stringify(again)).toBe(true);
  expect(again.said).toContain('1 change in 1 file');
  expect(await f.read('n.txt')).toBe(text);
  await js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=(a?a.at+500:now-1000);NAP.cap=null;novaHeard('I approve replacing',true);return true})()`);
  const done = await call();
  expect(done, JSON.stringify(done)).toMatchObject({ ok: true, count: 1 });
  expect(done.said).toContain('Replaced 1 match in 1 file');
  expect(await f.read('n.txt')).toBe('zqDone one\nzqNova two\n');
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'done');
  const undo = await js<any>(page, `novaRunTool('nova_tool',${JSON.stringify({ tool: 'replace_in_files', args: '{"undo":true}' })})`);
  expect(undo.said).toBe('Put back 1 file.');
  expect(await f.read('n.txt')).toBe(text);
  // the user types in the bar while Nova AI's search runs: the review is theirs, nothing is asked or replaced
  await js(page, 'spClose(true);NAP.apr=null;true');
  await f.write('n.txt', text);
  // (the typing lands just before the review reads the bar: rpOpen wrapped for this call only)
  const typed = await js<any>(page, `(async()=>{const o=rpOpen;rpOpen=async function(){SP.rpIn.value='zqUserTyped';
    SP.rpIn.dispatchEvent(new Event('input',{bubbles:true}));return o();};
    try{return await novaRunTool('nova_tool',${JSON.stringify({ tool: 'replace_in_files', args })});}finally{rpOpen=o;}})()`);
  expect(typed.error, JSON.stringify(typed)).toContain('changed while the review opened');
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  expect(await f.read('n.txt')).toBe(text);
  // nothing found: no review, no approval asked
  const none = await js<any>(page, `novaRunTool('nova_tool',${JSON.stringify({ tool: 'replace_in_files', args: JSON.stringify({ find: 'zqNeverThere', replace: 'x', folder }) })})`);
  expect(none.said).toContain('nothing to replace');
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  await js(page, 'spClose(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(["Nova AI: use_app's press on the review's Apply asks first and writes nothing; approved, it applies that review only", async (page, errors, w, f) => {
  const text = 'zqPress one\nzqPress two\n';
  await f.write('p.txt', text);
  await js(page, 'NAP.apr=null;true');
  const press = () => js<any>(page, `novaRunTool('use_app',${JSON.stringify({ action: 'press', name: 'Apply 2 changes in 1 file' })})`);
  // in type mode the same button is Review... and is no Apply: it is not marked
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);true');
  await page.evaluate((dir) => (globalThis as any).eval('spOpen')('content', { now: true, scope: { type: 'folder', path: dir } }), f.dir);
  await page.locator('.spot .sp-in').fill('');
  await typeText(page, 'zqPress');
  await page.locator('.spot [data-r]').fill('zqPressed');
  await expect(apply(page)).toBeEnabled({ timeout: 15_000 });
  await expect(apply(page)).not.toHaveAttribute('data-ap');
  await apply(page).click();
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'review', { timeout: 15_000 });
  await expect(apply(page)).toHaveText('Apply 2 changes in 1 file');
  await expect(apply(page)).toHaveAttribute('data-ap', '1');
  const asked = await press();
  expect(asked.needs_approval, JSON.stringify(asked)).toBe(true);
  // the phrase names the counts and the folder, never text from the files
  expect(asked.phrase).toBe('I approve replacing 2 matches in 1 file in ' + f.dir.split(/[\\/]/).pop());
  expect(asked.phrase).not.toContain('zqPress');
  const key = await js<string>(page, 'NAP.apr.key');
  expect(key.startsWith('replace|use|')).toBe(true);
  // nothing written, the review stays
  expect(await f.read('p.txt')).toBe(text);
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'review');
  // not heard: the same press again writes nothing
  expect((await press()).error).toContain('I did not hear the approval');
  expect(await f.read('p.txt')).toBe(text);
  // the approval is for this review: a new review (the replacement changed) has another key, so it is not spent there
  await page.locator('.spot [data-r]').fill('zqOther');
  await expect(apply(page)).toHaveText('Apply 2 changes in 1 file', { timeout: 15_000 });
  await expect.poll(() => js<string>(page, 'RP.rep')).toBe('zqOther');
  expect(await js<string>(page, 'rpPressAsk().key')).not.toBe(key);
  // the old approval can no longer match: the re-plan dropped it, so the next ask is not "one approval at a time"
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  expect((await press()).needs_approval).toBe(true);
  expect(await f.read('p.txt')).toBe(text);
  await heard(page, 'I approve replacing');
  const done = await press();
  expect(done.ok, JSON.stringify(done)).toBe(true);
  await expect(page.locator('.spot')).toHaveAttribute('data-rv', 'done', { timeout: 15_000 });
  expect(await f.read('p.txt')).toBe('zqOther one\nzqOther two\n');
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  await js(page, 'spClose(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['Nova AI: an approval is good for exactly the ticked set that was spoken (use_app press and replace_in_files)', async (page, errors, w, f) => {
  const text = 'zqTick one\nzqTick two\nzqTick three\n';
  await f.write('t.txt', text);
  await js(page, 'NAP.apr=null;true');
  await review(page, f, 'zqTick', 'zqTicked');
  await expect(apply(page)).toHaveText('Apply 3 changes in 1 file');
  const pressAs = (name: string) => js<any>(page, `novaRunTool('use_app',${JSON.stringify({ action: 'press', name })})`);
  const asked3 = await pressAs('Apply 3 changes in 1 file');
  expect(asked3.needs_approval, JSON.stringify(asked3)).toBe(true);
  const k3 = await js<string>(page, 'NAP.apr.key');
  await heard(page, 'I approve replacing');
  // a tick changes through the review after the approval: the pending one is dropped, the key is another, nothing is written
  await page.locator('.spot .sp-rw.ch[data-n="3"] .sp-cb').click();
  await expect(apply(page)).toHaveText('Apply 2 changes in 1 file');
  expect(await js<string>(page, 'rpPressAsk().key')).not.toBe(k3);
  expect(await js<boolean>(page, '!NAP.apr')).toBe(true);
  const again = await pressAs('Apply 2 changes in 1 file');
  expect(again.needs_approval, JSON.stringify(again)).toBe(true);
  expect(await f.read('t.txt')).toBe(text);
  // approved, then a tick changed behind the page's back (no drop): the pending approval is not this set's, nothing is written
  await heard(page, 'I approve replacing');
  await js(page, 'RP.plan.ok[0].on.delete(1);rpDraw();rpBar();true');
  const behind = await pressAs('Apply 1 change in 1 file');
  expect(behind.error, JSON.stringify(behind)).toContain('One approval at a time');
  expect(await f.read('t.txt')).toBe(text);
  // approved, then the set changes while the press waits (after the gate): refused, nothing written
  await js(page, 'RP.plan.ok[0].on=new Set([1,2]);rpDraw();rpBar();NAP.apr=null;true');
  expect((await pressAs('Apply 2 changes in 1 file')).needs_approval).toBe(true);
  await heard(page, 'I approve replacing');
  const late = await js<any>(page, `(async()=>{const o=novaApprove;novaApprove=async(c,a)=>{const g=await o(c,a);RP.plan.ok[0].on.delete(2);return g;};
    try{return await novaRunTool('use_app',${JSON.stringify({ action: 'press', name: 'Apply 2 changes in 1 file' })});}finally{novaApprove=o;}})()`);
  expect(late.error, JSON.stringify(late)).toContain('changed while it waited');
  expect(await f.read('t.txt')).toBe(text);
  // replace_in_files: approve, then a tick changes, then the same call: it asks again and writes nothing
  await js(page, 'spClose(true);NAP.apr=null;true');
  const folder = w === 'app' ? path.relative(await js<string>(page, 'spRoot()'), f.dir) : f.dir.replace('~/Code/', '');
  const args = JSON.stringify({ find: 'zqTick', replace: 'zqNova', folder });
  const call = () => js<any>(page, `novaRunTool('nova_tool',${JSON.stringify({ tool: 'replace_in_files', args })})`);
  expect((await call()).needs_approval).toBe(true);
  await heard(page, 'I approve replacing');
  await page.locator('.spot .sp-rw.ch[data-n="1"] .sp-cb').click();
  const re = await call();
  expect(re.needs_approval, JSON.stringify(re)).toBe(true);
  expect(re.said).toContain('2 changes in 1 file');
  expect(await f.read('t.txt')).toBe(text);
  // approved for that set it writes exactly the spoken two lines
  await heard(page, 'I approve replacing');
  const ok = await call();
  expect(ok, JSON.stringify(ok)).toMatchObject({ ok: true, count: 2 });
  expect(await f.read('t.txt')).toBe('zqTick one\nzqNova two\nzqNova three\n');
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
