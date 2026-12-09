import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { minimalPdf, PDF_PAGES } from '../fixtures/files';

/**
 * Nova's moves (docs/superpowers/specs/2026-12-09-nova-uses-all-of-helm-design.md, piece 1): use_helm learns to
 * scroll, and see_helm reads the files of a folder in the sidebar. seeScan lists every scroll area that can scroll as
 * a control of kind scroll (named by what it holds, its state the place it is at: "Rows 40 to 62 of 180", "Page 4 of
 * 12"); use_helm {action:'scroll'} moves it and says where it is now, or "Already at the bottom." when nothing moves.
 * A terminal is scrolled by helm_action term.scroll, never by use_helm. The tests call novaRunTool directly, as Rust's
 * 'tool' event does, in the app and in the demo.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox: string) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string; choices?: string[]; outline?: string; count?: number };
const run = (page: Page, name: string, args: unknown) => js<Answer>(page, `novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)})`);
const see = async (page: Page, where?: string, extra: Record<string, unknown> = {}) => {
  const r = await run(page, 'see_helm', { ...(where ? { where } : {}), ...extra });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.outline!;
};
const use = (page: Page, args: Record<string, unknown>) => run(page, 'use_helm', args);

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);closePeek(true);treeSearch(false);setHidden(false);setCollapsed(false);true');
}
/** A board with only n new terminals. */
async function terms(page: Page, n: number) {
  await js(page, 'for(const t of [...tiles])closeTile(t);true');
  await expect.poll(() => js<number>(page, 'tiles.length')).toBe(0);
  await js(page, `for(let i=0;i<${n};i++)newTerm();true`);
  await expect.poll(() => js<number>(page, 'hkOrder().filter(t=>t.term).length')).toBe(n);
}
/**
 * A sidebar that scrolls: the app gets 60 files in `notes`, the demo opens every folder; then the tree is held to 180 px
 * high so it scrolls at any window size. `unfill` takes the height off again.
 */
async function fill(page: Page, w: World, sandbox: string) {
  if (w === 'app') {
    const dir = path.join(sandbox, 'notes');
    for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(dir, `file-${String(i).padStart(2, '0')}.txt`), `${i}\n`);
  }
  const rows = await js<number>(
    page,
    `(async()=>{for(let k=0;k<6;k++)for(const r of [...document.querySelectorAll('#tree .row.dir')])await r._open?.();
      const t=$('#tree');t.style.flex='none';t.style.height='180px';return visRows().length})()`,
  );
  expect(rows).toBeGreaterThan(w === 'app' ? 60 : 12);
  await expect.poll(() => js<boolean>(page, "$('#tree').scrollHeight>$('#tree').clientHeight+1")).toBe(true);
  await js(page, "$('#tree').scrollTop=0;true");
}
const unfill = (page: Page) => js(page, "$('#tree').style.flex='';$('#tree').style.height='';true");

bodies.push(['scroll: the sidebar scrolls and says where it is', async (page, errors, w, sandbox) => {
  await ready(page);
  await fill(page, w, sandbox);
  expect(await js<number>(page, "$('#tree').scrollTop")).toBe(0);
  const d = await use(page, { action: 'scroll', where: 'sidebar', direction: 'down' });
  expect(d.ok, JSON.stringify(d)).toBe(true);
  expect(d.said).toMatch(/^Rows \d+ to \d+ of \d+$/);
  expect(await js<number>(page, "$('#tree').scrollTop")).toBeGreaterThan(0);
  // a line is less than a page; a bad amount is refused
  await use(page, { action: 'scroll', where: 'sidebar', direction: 'top' });
  await use(page, { action: 'scroll', where: 'sidebar', direction: 'down', amount: 'line' });
  const line = await js<number>(page, "$('#tree').scrollTop");
  expect(line).toBeGreaterThan(0);
  expect(line).toBeLessThan(100);
  expect((await use(page, { action: 'scroll', where: 'sidebar', amount: 'soon' })).error).toBe('Say page, line or a number of pages.');
  expect((await use(page, { action: 'scroll', where: 'sidebar', direction: 'sideways' })).error).toBe('Say up, down, top or bottom.');
  // the bottom: the last row's number is the total
  const b = await use(page, { action: 'scroll', where: 'sidebar', direction: 'bottom' });
  const m = /^Rows \d+ to (\d+) of (\d+)$/.exec(b.said ?? '');
  expect(m, JSON.stringify(b)).toBeTruthy();
  expect(m![1]).toBe(m![2]);
  // already there: nothing moves
  const top = await js<number>(page, "$('#tree').scrollTop");
  expect(await use(page, { action: 'scroll', where: 'sidebar', direction: 'bottom' })).toEqual({ ok: true, said: 'Already at the bottom.' });
  expect(await js<number>(page, "$('#tree').scrollTop")).toBe(top);
  // back up: a page, then the top
  const up = await use(page, { action: 'scroll', where: 'sidebar', direction: 'up' });
  expect(up.said).toMatch(/^Rows \d+ to \d+ of \d+$/);
  expect(await use(page, { action: 'scroll', name: 'sidebar files', direction: 'top' })).toMatchObject({ ok: true, said: expect.stringMatching(/^Rows 1 to \d+ of \d+$/) });
  expect(await use(page, { action: 'scroll', where: 'sidebar', direction: 'up' })).toEqual({ ok: true, said: 'Already at the top.' });
  // a press on the area is no scroll
  expect((await use(page, { action: 'press', name: 'sidebar files' })).error).toBe('"sidebar files" is a scroll area; say scroll.');
  await unfill(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['scroll: a PDF scrolls by page and says the page', async (page, errors, w, sandbox) => {
  await ready(page);
  let file: string;
  if (w === 'app') {
    file = path.join(sandbox, 'notes', 'moves.pdf');
    fs.writeFileSync(file, minimalPdf(PDF_PAGES));
  } else file = await js<string>(page, "dfull('nebula-app/docs/Q3-report.pdf')");
  await js(page, `openPeek(${JSON.stringify(file)});true`);
  await expect.poll(() => js<number>(page, "document.querySelectorAll('.peek .pdfv .pg').length"), { timeout: 30_000 }).toBeGreaterThan(1);
  await expect.poll(() => js<boolean>(page, "(()=>{const e=document.querySelector('.peek .pdfv');return !!e&&e.scrollHeight>e.clientHeight+1})()")).toBe(true);
  // the outline names it, with its Inspector beside it
  expect(await see(page, 'peek')).toMatch(/\[b\d+ scroll PDF pages: Page 1 of \d+\]/);
  // where alone: the file's own area, not the Inspector's
  const d = await use(page, { action: 'scroll', where: 'peek', direction: 'down' });
  expect(d.said, JSON.stringify(d)).toMatch(/^Page \d+ of \d+$/);
  expect(await js<number>(page, "document.querySelector('.peek .pdfv').scrollTop")).toBeGreaterThan(0);
  const b = await use(page, { action: 'scroll', name: 'PDF pages', direction: 'bottom' });
  const m = /^Page (\d+) of (\d+)$/.exec(b.said ?? '');
  expect(m, JSON.stringify(b)).toBeTruthy();
  expect(m![1]).toBe(m![2]);
  expect(await use(page, { action: 'scroll', name: 'PDF pages', direction: 'bottom' })).toEqual({ ok: true, said: 'Already at the bottom.' });
  await js(page, 'closePeek(true);true');
  expect(errors).toEqual([]);
}]);

bodies.push(['the outline names scroll areas', async (page, errors, w, sandbox) => {
  await ready(page);
  await fill(page, w, sandbox);
  const o = await see(page, 'sidebar');
  expect(o).toContain('scroll sidebar files:');
  expect(o).toMatch(/\[b\d+ scroll sidebar files: Rows 1 to \d+ of \d+\]/);
  // a scroll area is never cut by the caps, even when the rows are
  if (w === 'app') expect(o).toMatch(/ and \d+ more \[b\d+ scroll sidebar files/);
  // the front of Helm lists it too; a ref scrolls it
  const ref = /\[(b\d+) scroll sidebar files/.exec(o)![1];
  expect((await use(page, { action: 'scroll', ref, direction: 'down' })).said).toMatch(/^Rows \d+ to \d+ of \d+$/);
  await unfill(page);
  expect(errors).toEqual([]);
}]);

bodies.push(['a terminal is never scrolled by use_helm', async (page, errors) => {
  await ready(page);
  await terms(page, 1);
  const wid = await js<string>(page, 'hkOrder()[0].wid');
  const a = await use(page, { action: 'scroll', where: wid, direction: 'up' });
  expect(a.error).toBe('Nova scrolls a terminal with helm_action term.scroll.');
  expect((await use(page, { action: 'scroll', name: 'terminal', direction: 'up' })).error).toContain('helm_action term.scroll');
  // nothing named, a terminal in front: refused, never another area (the sidebar) scrolled instead
  const bare = await use(page, { action: 'scroll', direction: 'up' });
  expect(bare.error, JSON.stringify(bare)).toBe('Nova scrolls a terminal with helm_action term.scroll.');
  expect((await use(page, { action: 'scroll' })).error).toContain('helm_action term.scroll');
  expect(errors).toEqual([]);
}]);

bodies.push(["files in projects: see_helm with folder opens it and lists its rows", async (page, errors, w) => {
  await ready(page);
  const name = w === 'app' ? 'alpha' : 'nebula-app/src';
  const leaf = name.split('/').pop()!;
  const rowOf = `[...document.querySelectorAll('#tree .row.dir')].find(r=>r.querySelector('.nm').textContent===${JSON.stringify(leaf)}&&r.dataset.path.includes(${JSON.stringify(w === 'app' ? '' : 'nebula-app')}))`;
  // closed first (the demo opens src by itself)
  await js(page, `(async()=>{await (${rowOf})?._open?.();await (${rowOf})?._close?.();return true})()`);
  expect(await js<boolean>(page, `!(${rowOf}).classList.contains('open')`)).toBe(true);
  const o = await see(page, 'sidebar', { folder: name });
  const side = o.split('\n').find((l) => l.startsWith('sidebar'))!;
  expect(side).toBeTruthy();
  if (w === 'app') {
    expect(side).toMatch(/\[b\d+ file README\.md\]/);
    expect(side).toMatch(/\[b\d+ file notes\.txt\]/);
    expect(side).not.toMatch(/folder beta|folder notes/);
  } else {
    expect(side).toMatch(/\[b\d+ file index\.ts\]/);
    expect(side).toMatch(/\[b\d+ file server\.ts\]/);
    expect(side).not.toMatch(/file package\.json|folder orbit-api/);
  }
  expect(side).toContain('scroll sidebar files:');
  expect(await js<boolean>(page, `(${rowOf}).classList.contains('open')`)).toBe(true);
  // by name alone
  expect(await see(page, undefined, { folder: leaf })).toMatch(/\[b\d+ file /);
  // a folder that is not there
  expect((await run(page, 'see_helm', { folder: 'no-such/folder' })).error).toContain('The sidebar has no folder "no-such/folder"');
  expect(errors).toEqual([]);
}]);

bodies.push(['files in projects: after a scroll, see_helm with folder lists the next rows', async (page, errors, w, sandbox) => {
  await ready(page);
  if (w === 'app') {
    const dir = path.join(sandbox, 'notes');
    for (let i = 0; i < 70; i++) fs.writeFileSync(path.join(dir, `many-${String(i).padStart(2, '0')}.txt`), `${i}\n`);
  }
  const folder = w === 'app' ? 'notes' : 'nebula-app/src';
  // a short tree, so the folder has more rows than the view shows
  await js(page, "const t=$('#tree');t.style.flex='none';t.style.height='110px';true");
  const first = await see(page, 'sidebar', { folder });
  const rows = (o: string) => [...o.matchAll(/\[b\d+ (?:file|folder) ([^\]:]+?)(?:: \w+)?\]/g)].map((m) => m[1]);
  const a = rows(first);
  expect(a.length).toBeGreaterThan(2);
  if (w === 'app') expect(first).toContain('Say scroll for more.');
  expect((await use(page, { action: 'scroll', where: 'sidebar', direction: 'down', amount: '2' })).ok).toBe(true);
  const second = await see(page, 'sidebar', { folder });
  const b = rows(second);
  expect(b.length).toBeGreaterThan(0);
  // the rows that scrolled out of view are not listed again; the next ones are
  expect(b).not.toContain(a[0]);
  expect(b[0]).not.toBe(a[0]);
  expect(a).toContain(b[0]);
  await js(page, "const t=$('#tree');t.style.flex='';t.style.height='';true");
  expect(errors).toEqual([]);
}]);

test.describe('Nova moves (app)', { tag: ['@app', '@nova', '@sidebar', '@previews', '@scrollbars'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app', app.sandbox));
});

test.describe('Nova moves (demo)', { tag: ['@demo', '@nova', '@sidebar', '@previews', '@scrollbars'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo', ''));
});
