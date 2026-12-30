import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, smallWindows, test } from '../fixtures';
import { csvFixture, FIXTURE_FILES, htmlProbe, minimalPdf, PDF_PAGES, wideCsv, writePreviewFiles, zipBomb } from '../fixtures/files';

/**
 * File previews with the Inspector (mockups/round5-previews.html, variant 2): PDF (pages, zoom, thumbnails,
 * search), Word (read-only, outline), HTML (sandboxed frame, scripts only on request), CSV and Excel (table,
 * sort, resize, load more, sheets). Ctrl+I shows and hides the Inspector and is remembered. Files over the
 * limit keep "Open in its app". Both worlds run the same checks on the same files; in the demo they are put
 * into its sample file system. No console errors and no CSP violations anywhere.
 */

type Kind = 'pdf' | 'docx' | 'xlsx' | 'html' | 'csv' | 'bombDocx' | 'bombXlsx' | 'wide';
type World = { page: Page; errors: string[]; files: Record<Kind, string>; big: string; bigText: RegExp; pwned?: string; app?: boolean };

const g = (page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr);

/** Collects CSP violations from now on (the page's own; the preview frame's show up as console errors). */
async function watchCsp(page: Page) {
  await page.evaluate(() => {
    const w = globalThis as any;
    if (w.__csp) return;
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`), true);
  });
}
/* WebView2 runs Tauri's start-up scripts in every frame; in the HTML preview without allow-scripts it refuses
   them and says so in the console: the sandbox at work, not an error of Nova's (app only) */
const SANDBOX_NOTE = /^Blocked script execution in 'http:\/\/novapreview\.localhost\/\w+(?:\/[^']+)?' because the document's frame is sandboxed and the 'allow-scripts' permission is not set\.$/;
async function clean(w: World) {
  expect(w.errors.filter((e) => !(w.app && SANDBOX_NOTE.test(e)))).toEqual([]);
  expect(await w.page.evaluate(() => (globalThis as any).__csp)).toEqual([]);
}

/** Opens a file in the peek and waits for its preview (not the loading message) to show. */
async function open(w: World, file: string) {
  await w.page.evaluate(() => (globalThis as any).eval('closePeek')(true));
  await expect(w.page.locator('.peek')).toHaveCount(0);
  await w.page.evaluate((p) => (globalThis as any).eval('openPeek')(p), file);
  const peek = w.page.locator('.peek');
  await expect(peek.locator('.split .main > :not(.msg):not(.mm):not(.qsb)')).toBeVisible({ timeout: 30_000 });
  return peek;
}

/** The demo has no such files: they go into its sample file system (binary ones as bytes). */
async function demoFiles(page: Page): Promise<Record<Kind, string>> {
  const bin = (n: string) => [...fs.readFileSync(path.join(FIXTURE_FILES, n))];
  const files = {
    'report.pdf': { bytes: [...minimalPdf(PDF_PAGES)] },
    'contract.docx': { bytes: bin('contract.docx') },
    'two-sheets.xlsx': { bytes: bin('two-sheets.xlsx') },
    'probe.html': { text: htmlProbe('C:/nowhere/pwned.txt') },
    'people.csv': { text: csvFixture() },
    'bomb.docx': { bytes: [...zipBomb('docx')] },
    'bomb.xlsx': { bytes: [...zipBomb('xlsx')] },
    'wide.csv': { text: wideCsv() },
  };
  const paths: Record<string, string> = await page.evaluate((files) => {
    const g = globalThis as any;
    const FILES = g.eval('FILES'), ORIG = g.eval('ORIG'), BIN = g.eval('DEMO_BIN'), NP = g.eval('NP'), dfull = g.eval('dfull');
    const out: Record<string, string> = {};
    for (const [name, f] of Object.entries(files) as [string, any][]) {
      const rel = NP + 'e2e/' + name;
      if (f.text != null) FILES[rel] = f.text;
      else {
        FILES[rel] = '';
        const u = new Uint8Array(f.bytes);
        BIN[rel] = () => u;
      }
      // unchanged against the "last commit", so the demo's change check never reloads the view mid-test
      ORIG[rel] = FILES[rel];
      out[name] = dfull(rel);
    }
    return out;
  }, files);
  return { pdf: paths['report.pdf'], docx: paths['contract.docx'], xlsx: paths['two-sheets.xlsx'], html: paths['probe.html'], csv: paths['people.csv'], bombDocx: paths['bomb.docx'], bombXlsx: paths['bomb.xlsx'], wide: paths['wide.csv'] };
}

/* ---------------- the checks, the same in both worlds ---------------- */

async function checkPdf(w: World) {
  const { page } = w;
  const peek = await open(w, w.files.pdf);
  await expect(peek.locator('.fv-stat')).toHaveText(/^3 pages  ·  \d+ KB$/);
  await expect(peek.locator('.fv-bar .seg button')).toHaveText(['Preview']);
  await expect(peek.locator('.pgno span')).toHaveText('/ 3');
  await expect(peek.locator('.pg')).toHaveCount(3);
  await expect(peek.locator('.pg canvas').first()).toBeVisible();
  // the text layer is there (selectable, searchable)
  await expect(peek.locator('.pg').first().locator('.textLayer')).toContainText('Alpha report');
  // thumbnails in the Inspector; a click jumps to that page
  await expect(peek.locator('.th')).toHaveCount(3);
  await expect(peek.locator('.th').first().locator('canvas')).toBeVisible();
  // The view has settled (same width and zoom on two looks in a row): while the fit-to-width zoom
  // spring still runs it sets the scroll every frame, which cuts the thumbnail's smooth scroll short.
  let last = '';
  await expect
    .poll(
      async () => {
        const now = await peek.locator('.pdfv').evaluate((e: HTMLElement) => `${e.clientWidth} ${e.style.getPropertyValue('--z')}`);
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [150] },
    )
    .toBe(true);
  await peek.locator('.th[data-p="2"]').click();
  await expect(peek.locator('.pgno input')).toHaveValue('3');
  await expect(peek.locator('.th[data-p="2"]')).toHaveAttribute('aria-current', 'true');
  // zoom
  const zl = peek.locator('.zl');
  await zl.click();
  await expect(zl).toHaveAttribute('data-tip', 'Actual size');
  await zl.click();
  await expect(zl).toHaveText('100%');
  await peek.locator('[aria-label="Zoom in"]').click();
  await expect(peek.locator('.zl')).toHaveText('110%');
  // Ctrl+F opens the search in the Inspector
  await peek.locator('.pdfv').click();
  await page.keyboard.press('Control+f');
  const find = peek.locator('.insp-in input.is-in');
  await expect(find).toBeFocused();
  await find.fill('revenue');
  const sum = peek.locator('.insp-in .is-sum').first();
  await expect(sum).toHaveText('3 matches on 2 pages');
  await expect(peek.locator('.res')).toHaveCount(3);
  await expect(peek.locator('.res-pg')).toHaveText(['Page 1', 'Page 2']);
  await expect(peek.locator('.res b').first()).toHaveText('Revenue');
  await expect(peek.locator('.textLayer mark.hit.cur')).not.toHaveCount(0);
  await find.press('Enter');
  await expect(sum).toHaveText('2 of 3 matches');
  await expect(peek.locator('.res[aria-current="true"]')).toHaveAttribute('data-i', '1');
  await expect(peek.locator('.textLayer mark.hit.cur')).toHaveText('Revenue');
  await expect(peek.locator('.textLayer mark.hit.cur')).toBeInViewport();
  // per-page counts on the thumbnails
  await peek.locator('.insp-in .seg button', { hasText: 'Pages' }).click();
  await expect(peek.locator('.th .hc')).toHaveText(['1', '2', '']);
  // Escape in the field clears it (the peek stays)
  await peek.locator('.insp-in .seg button', { hasText: 'Search' }).click();
  await find.press('Escape');
  await expect(find).toHaveValue('');
  await expect(peek).toBeVisible();
  // the log has types, sizes and times only
  const logged = JSON.stringify(await page.evaluate(() => (globalThis as any).eval('log').entries().filter((e: any) => e.area === 'preview')));
  expect(logged).toContain('"type":"pdf"');
  expect(logged).not.toMatch(/report|revenue/i);
  // the app parses PDFs in a worker (started from a blob its CSP allows), not on the page
  if (w.app) expect(logged).not.toContain('worker unavailable');
  await clean(w);
}

async function checkDocx(w: World) {
  const peek = await open(w, w.files.docx);
  await expect(peek.locator('.fv-stat')).toHaveText(/^Read-only  ·  Word  ·  \d+ words$/);
  const outline = peek.locator('.insp-in .is-item');
  await expect(outline).toHaveText(['1. Definitions', '2. Payment', '2.1 Late payment', '3. Signatures']);
  await expect(peek.locator('.insp-in .is-item.l2')).toHaveText(['2.1 Late payment']);
  await expect(peek.locator('.insp-in .kv')).toContainText('Helm E2E') /* the author in the sample file, made before the rename */;
  await outline.filter({ hasText: '3. Signatures' }).click();
  await expect(outline.filter({ hasText: '3. Signatures' })).toHaveAttribute('aria-current', 'true');
  await expect(peek.locator('.dpage h1', { hasText: '3. Signatures' })).toBeInViewport();
  await expect(peek.locator('.dpage table td').first()).toHaveText('Party');
  // nothing active made it into the page
  expect(await peek.locator('.dpage script, .dpage style, .dpage iframe, .dpage [onclick], .dpage [style]').count()).toBe(0);
  await clean(w);
}

async function checkHtml(w: World) {
  const peek = await open(w, w.files.html);
  await expect(peek.locator('.fv-bar .seg button')).toHaveText(['Preview', 'Edit']);
  await expect(peek.locator('.fv-stat')).toHaveText('Sandboxed: scripts and network off');
  const frame = peek.locator('iframe');
  await expect(frame).toHaveAttribute('sandbox', '');
  // the app loads the page from its own origin (a srcdoc frame would inherit the app's script hashes)
  // at /<id>/<file name>, so its relative links resolve to files of its own folder
  if (w.app) await expect(frame).toHaveAttribute('src', /^http:\/\/novapreview\.localhost\/[0-9a-f]{32}\/probe\.html$/);
  const inner = peek.frameLocator('iframe');
  const out = inner.locator('#out');
  await expect(out).toHaveText('scripts did not run');
  // scripts and handlers were taken out; the page carries a CSP that blocks the network
  await expect(inner.locator('script')).toHaveCount(0);
  await expect(inner.locator('[onclick]')).toHaveCount(0);
  await expect(inner.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /default-src 'none'/);
  await peek.frameLocator('iframe').locator('#b').click();
  await expect(out).toHaveText('scripts did not run');
  // Run scripts: they run, sandboxed, with nothing of Nova in reach
  await peek.locator('.insp-in [data-sw]').click();
  await expect(peek.locator('.insp-in [data-sw]')).toHaveAttribute('aria-checked', 'true');
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(out).toHaveText(/"ran":true/);
  // a git status change for the file (its text the same) leaves the preview as it is: Run scripts stays on
  await w.page.evaluate(
    (p) => (globalThis as any).eval(`(async p=>{const k=FS.norm(p);await Promise.all([...views].filter(v=>FS.norm(v.path)===k).map(v=>v.refresh()));})`)(p),
    w.files.html,
  );
  await expect(peek.locator('.insp-in [data-sw]')).toHaveAttribute('aria-checked', 'true');
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(out).toHaveText(/"ran":true/);
  // in the app Tauri's internals are in every frame (WebView2), but inert: the frame's CSP blocks the IPC
  await expect(out).not.toHaveText(/pending/, { timeout: 5000 });
  const r = JSON.parse((await out.textContent()) ?? '{}');
  expect(r).toEqual({ ran: true, tauri: 'undefined', parent: 'blocked', storage: 'blocked', invoke: w.app ? 'no answer' : 'none', ...(w.app ? { channel: 'no answer' } : {}) });
  if (w.pwned) expect(fs.existsSync(w.pwned)).toBe(false);
  // Ctrl+I from inside the page (scripts on): the frame's one fixed message toggles the Inspector
  await inner.locator('h1').click();
  await w.page.keyboard.press('Control+i');
  await expect(peek.locator('.insp-tog')).toHaveAttribute('aria-pressed', 'false');
  await w.page.keyboard.press('Control+i');
  await expect(peek.locator('.insp-tog')).toHaveAttribute('aria-pressed', 'true');
  if (w.app) {
    // the page tries to leave (location.href after 4 s, a meta refresh after 6 s): the app CSP's frame-src
    // refuses both before anything loads, so the frame shows the browser's blocked page at worst and never a
    // remote one (the Rust frame guard would cancel it too)
    const fh = await frame.elementHandle();
    const url = async () => (await fh!.contentFrame())!.url();
    expect(await url()).toMatch(/^http:\/\/novapreview\.localhost\/[0-9a-f]{32}\/probe\.html$/);
    await w.page.waitForTimeout(7000);
    expect(await url()).toMatch(/^(http:\/\/novapreview\.localhost\/[0-9a-f]{32}\/probe\.html|chrome-error:\/\/chromewebdata\/)$/);
    w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/example\.invalid/.test(e)));
    const csp: string[] = await w.page.evaluate(() => (globalThis as any).__csp.splice(0));
    expect(csp.length > 0 && csp.every((c) => c === 'frame-src https://example.invalid')).toBe(true);
  }
  // the probe's own blocked attempt is the only error
  const blocked = w.errors.filter((e) => /ipc\.localhost/.test(e));
  expect(blocked.length > 0).toBe(!!w.app);
  w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/ipc\.localhost/.test(e)));
  await expect(peek.locator('.fv-stat')).toHaveText('Sandboxed: scripts on, network off');
  // device widths
  await peek.locator('.dev[data-w="375"]').click();
  await expect(peek.locator('.dev[data-w="375"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(peek.locator('.fv-stat')).toContainText('375 px');
  await expect.poll(async () => Math.round((await peek.locator('.hdev').evaluate((e) => (e as HTMLElement).offsetWidth)) ?? 0)).toBe(375);
  // the source is still one click away
  await peek.locator('.fv-bar .seg button', { hasText: 'Edit' }).click();
  await expect(peek.locator('textarea')).toHaveValue(/Probe page/);
  await clean(w);
}

async function checkCsv(w: World) {
  const { page } = w;
  const peek = await open(w, w.files.csv);
  await expect(peek.locator('.fv-bar .seg button')).toHaveText(['Preview', 'Edit']);
  await expect(peek.locator('.fv-stat')).toHaveText('Showing 1,000 of 1,500 rows');
  await expect(peek.locator('.sheet thead th[data-c]')).toHaveText(['Customer', 'Company', 'Seats', 'Notes']);
  const rows = peek.locator('.sheet tbody tr');
  await expect(rows).toHaveCount(1000);
  await expect(rows.nth(0).locator('td').nth(2)).toHaveText('Harbor, Inc.');
  await expect(rows.nth(1).locator('td').nth(4)).toHaveText('line one\nline two');
  await expect(rows.nth(2).locator('td').nth(4)).toHaveText('said "hi"');
  await expect(peek.locator('.insp-in .is-item[data-c="2"] .tt')).toHaveText('123');
  // load more
  await expect(peek.locator('.shv .more')).toContainText('Showing 1,000 of 1,500 rows');
  await peek.locator('[data-more]').click();
  await expect(rows).toHaveCount(1500);
  await expect(peek.locator('.fv-stat')).toHaveText('1,500 rows');
  // sort by a number column: high to low first, then low to high
  const seats = peek.locator('.sheet thead th[data-c="2"]');
  await seats.click();
  await expect(seats).toHaveAttribute('aria-sort', 'descending');
  await expect(rows.nth(0).locator('td').nth(3)).toHaveText('1,500');
  await expect(peek.locator('.fv-stat')).toHaveText('Showing 1,000 of 1,500 rows  ·  by Seats, high to low');
  await seats.click();
  await expect(seats).toHaveAttribute('aria-sort', 'ascending');
  await expect(rows.nth(0).locator('td').nth(3)).toHaveText('1');
  // the Inspector shows the column's numbers
  await expect(peek.locator('.insp-in .kv')).toContainText('Sum');
  await expect(peek.locator('.insp-in .kv')).toContainText('1,125,750');
  // resize a column by dragging its edge
  const company = peek.locator('.sheet thead th[data-c="1"]');
  const before = (await company.boundingBox())!.width;
  const rz = (await company.locator('.rz').boundingBox())!;
  await page.mouse.move(rz.x + rz.width / 2, rz.y + rz.height / 2);
  await page.mouse.down();
  await page.mouse.move(rz.x + rz.width / 2 + 40, rz.y + rz.height / 2, { steps: 4 });
  await page.mouse.move(rz.x + rz.width / 2 + 80, rz.y + rz.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await company.boundingBox())!.width - before)).toBe(80);
  // filter from the Inspector
  await peek.locator('.insp-in .is-item[data-c="1"]').click();
  await peek.locator('.insp-in [data-filter]').fill('harbor');
  await expect(rows).toHaveCount(1);
  await expect(peek.locator('.insp-in .is-sum').last()).toHaveText('1 of 1,500 rows match');
  await clean(w);
}

async function checkXlsx(w: World) {
  const { page } = w;
  const peek = await open(w, w.files.xlsx);
  await expect(peek.locator('.insp-in [data-s]')).toHaveCount(2);
  await expect(peek.locator('.insp-in [data-s] .t')).toHaveText(['Orders', 'Regions']);
  await expect(peek.locator('.sheet thead th[data-c]')).toHaveText(['Order', 'Date', 'Region', 'Units', 'Amount']);
  await expect(peek.locator('.sheet tbody tr').first().locator('td').nth(2)).toHaveText('2026-07-01');
  await expect(peek.locator('.insp-in .is-item[data-c="1"] .tt')).toHaveText('DATE');
  await expect(peek.locator('.fv-stat')).toHaveText('30 rows');
  await peek.locator('.insp-in [data-s="1"]').click();
  await expect(peek.locator('.sheet thead th[data-c]')).toHaveText(['Region', 'Orders']);
  await expect(peek.locator('.fv-stat')).toHaveText('3 rows');
  // with the Inspector hidden, the sheets are tabs under the table
  await expect(peek.locator('.stabs')).toBeHidden();
  await peek.locator('.grid').click();
  await page.keyboard.press('Control+i');
  await expect(peek.locator('.stabs')).toBeVisible();
  await expect(peek.locator('.stabs [data-s]')).toHaveText(['Orders', 'Regions']);
  await peek.locator('.stabs [data-s="0"]').click();
  await expect(peek.locator('.sheet thead th[data-c]').first()).toHaveText('Order');
  await page.keyboard.press('Control+i');
  await expect(peek.locator('.stabs')).toBeHidden();
  await clean(w);
}

async function checkToggle(w: World) {
  const { page } = w;
  await smallWindows(page);
  const stored = () => page.evaluate(() => localStorage.getItem('canvas-terminal-inspector'));
  let peek = await open(w, w.files.csv);
  const btn = peek.locator('.insp-tog');
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await peek.locator('.grid').click();
  await page.keyboard.press('Control+i');
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect(peek.locator('.split')).toHaveClass(/insp-off/);
  expect(await stored()).toBe('{"open":false}');
  // remembered: the next file opens without it
  peek = await open(w, w.files.html);
  await expect(peek.locator('.insp-tog')).toHaveAttribute('aria-pressed', 'false');
  await expect(peek.locator('.split')).toHaveClass(/insp-off/);
  // the button springs it back
  await peek.locator('.insp-tog').click();
  await expect(peek.locator('.insp-tog')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => peek.locator('.insp').evaluate((e) => Math.round((e as HTMLElement).offsetWidth))).toBeGreaterThan(250);
  expect(await stored()).toBe('{"open":true}');
  // never from a terminal: Ctrl+I there is the shell's
  await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
  await expect(page.locator('.peek')).toHaveCount(0);
  await page.evaluate((p) => (globalThis as any).eval('openFileTile')(p), w.files.csv);
  await page.evaluate(() => (globalThis as any).eval('tiles').find((t: any) => t.term).term.focus());
  await expect(page.locator('.xterm textarea:focus')).toHaveCount(1);
  await page.keyboard.press('Control+i');
  await page.waitForTimeout(300);
  expect(await stored()).toBe('{"open":true}');
  // in the pinned window it works
  const tile = page.locator('section.tile.k-file', { has: page.locator('.sheet') });
  await tile.locator('.grid').click();
  await page.keyboard.press('Control+i');
  await expect(tile.locator('.insp-tog')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+i');
  await expect(tile.locator('.insp-tog')).toHaveAttribute('aria-pressed', 'true');
  await tile.locator('.l-close').click();
  await expect(tile).toHaveCount(0);
  await clean(w);
}

/* one hostile file cannot take the board down: zip bombs are refused before unpacking, wide sheets are cut */
async function checkLimits(w: World) {
  const { page } = w;
  for (const f of [w.files.bombDocx, w.files.bombXlsx]) {
    const t0 = Date.now();
    await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
    await expect(page.locator('.peek')).toHaveCount(0);
    await page.evaluate((p) => (globalThis as any).eval('openPeek')(p), f);
    const peek = page.locator('.peek');
    await expect(peek.locator('.big b')).toHaveText('This file unpacks to 210 MB, more than Nova previews.');
    await expect(peek.locator('.big button')).toHaveText('Open in its app');
    expect(Date.now() - t0).toBeLessThan(5000);
  }
  const peek = await open(w, w.files.wide);
  await expect(peek.locator('.sheet thead th[data-c]')).toHaveCount(500);
  await expect(peek.locator('.sheet thead th[data-c]').last()).toHaveText('c499');
  await expect(peek.locator('.shv .more')).toContainText('the first 500 of 200,000 columns');
  await expect(peek.locator('.insp-in .is-item[data-c]')).toHaveCount(500);
  await expect(peek.locator('.insp-in .is-h', { hasText: 'Columns' })).toContainText('500 of 200,000');
  await expect(peek.locator('.fv-stat')).toHaveText('1 row  ·  500 of 200,000 columns');
  await clean(w);
}

async function checkBig(w: World) {
  const { page } = w;
  await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
  await expect(page.locator('.peek')).toHaveCount(0);
  await page.evaluate((p) => (globalThis as any).eval('openPeek')(p), w.big);
  const peek = page.locator('.peek');
  await expect(peek.locator('.big b')).toHaveText(w.bigText);
  await expect(peek.locator('.big button')).toHaveText('Open in its app');
  await expect(peek.locator('.split')).toHaveCount(0);
  await clean(w);
}

const CHECKS: [string, (w: World) => Promise<void>][] = [
  ['a PDF shows its pages, thumbnails, zoom and search', checkPdf],
  ['a Word document shows read-only with its outline', checkDocx],
  ['an HTML file runs sandboxed, scripts only on request', checkHtml],
  ['a CSV shows as a table: quotes, sort, resize, load more, filter', checkCsv],
  ['an Excel workbook shows its sheets', checkXlsx],
  ['Ctrl+I toggles the Inspector in file windows only, and is remembered', checkToggle],
  ['a file over the limit keeps Open in its app', checkBig],
  ['zip bombs are refused and very wide sheets are cut to 500 columns', checkLimits],
];

test.describe.configure({ mode: 'serial' });

test.describe('file previews', { tag: ['@app', '@previews'] }, () => {
  let files: Record<Kind, string> | undefined;
  let big = '';
  for (const [name, check] of CHECKS)
    test(name, async ({ app, sandbox }) => {
      test.setTimeout(120_000);
      if (!files) {
        files = writePreviewFiles(path.join(sandbox, 'notes', 'docs'));
        big = path.join(sandbox, 'notes', 'docs', 'huge.pdf');
        fs.writeFileSync(big, Buffer.alloc(65 * 1048576));
      }
      // Polled from here: a waitForFunction predicate keeps polling inside the page, where its CSP forbids eval.
      await expect.poll(() => app.page.evaluate(() => !!(globalThis as any).eval('REAL')), { timeout: 30_000 }).toBe(true);
      await watchCsp(app.page);
      await check({ page: app.page, errors: app.consoleErrors, files, big, bigText: /^This file is too large to preview \(65 MB\)\.$/, pwned: path.join(sandbox, 'notes', 'docs', 'pwned.txt'), app: true });
    });

  test("an HTML page loads its own folder's CSS and images, and nothing outside it", async ({ app, sandbox }) => {
    const { page } = app;
    // notes/site/page.html with css/site.css and img/dot.png; notes/outside.css and notes/dot.png sit next to the folder
    const site = path.join(sandbox, 'notes', 'site');
    fs.mkdirSync(path.join(site, 'css'), { recursive: true });
    fs.mkdirSync(path.join(site, 'img'), { recursive: true });
    const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(path.join(site, 'img', 'dot.png'), dot);
    fs.writeFileSync(path.join(sandbox, 'notes', 'dot.png'), dot);
    fs.writeFileSync(path.join(site, 'css', 'site.css'), '#t{color:rgb(255, 0, 0)}');
    fs.writeFileSync(path.join(sandbox, 'notes', 'outside.css'), '#o{color:rgb(0, 128, 0)}');
    fs.writeFileSync(
      path.join(site, 'page.html'),
      '<!doctype html><html><head><link rel="stylesheet" href="css/site.css"><link rel="stylesheet" href="../outside.css"></head>' +
        '<body><h1 id="t">Styled</h1><p id="o">Outside</p><img id="i" src="img/dot.png"><img id="x" src="../dot.png"></body></html>',
    );
    await expect.poll(() => page.evaluate(() => !!(globalThis as any).eval('REAL')), { timeout: 30_000 }).toBe(true);
    await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
    await page.evaluate((p) => (globalThis as any).eval('openPeek')(p), path.join(site, 'page.html'));
    const peek = page.locator('.peek');
    await expect(peek.locator('iframe')).toHaveAttribute('src', /^http:\/\/novapreview\.localhost\/[0-9a-f]{32}\/page\.html$/);
    const inner = peek.frameLocator('iframe');
    await expect(inner.locator('#t')).toHaveCSS('color', 'rgb(255, 0, 0)');
    await expect.poll(() => inner.locator('#i').evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(1);
    // outside its folder: not served
    await expect(inner.locator('#o')).not.toHaveCSS('color', 'rgb(0, 128, 0)');
    expect(await inner.locator('#x').evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(0);
    await expect(peek.locator('.insp-in')).toContainText('Files in its folder (CSS, images, fonts, media) load.');
    // the two refused files are the only errors (404s; the stylesheet's reads as a MIME refusal), besides the
    // sandbox's note about Tauri's scripts
    const refused = (e: string) => /404|Not Found/i.test(e) || /^Refused to apply style from 'http:\/\/novapreview\.localhost\/outside\.css'/.test(e);
    const left = app.consoleErrors.filter((e) => !SANDBOX_NOTE.test(e) && !refused(e));
    expect(left).toEqual([]);
    app.consoleErrors.length = 0;
    await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
  });

  test('an HTML page up to 10 MB previews; over 2 MB it is not opened for editing', async ({ app, sandbox }) => {
    const { page } = app;
    const write = (name: string, mb: number) => {
      const file = path.join(sandbox, 'notes', name);
      fs.writeFileSync(file, '<!doctype html><html><body><h1 id="t">Big page</h1><!--' + 'x'.repeat(mb * 1048576) + '--></body></html>');
      return file;
    };
    const open = async (file: string) => {
      await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
      await page.evaluate((p) => (globalThis as any).eval('openPeek')(p), file);
    };
    await expect.poll(() => page.evaluate(() => !!(globalThis as any).eval('REAL')), { timeout: 30_000 }).toBe(true);
    const peek = page.locator('.peek');
    await open(write('three.html', 3));
    await expect(peek.frameLocator('iframe').locator('#t')).toHaveText('Big page');
    await expect(peek.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await open(write('eleven.html', 11));
    await expect(peek).toContainText('This file is too large to preview (11 MB).');
    await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
  });

  test('the bytes command reads at most what is asked, and says when a file is missing', async ({ app, sandbox }) => {
    const { page } = app;
    const read = (p: string, max: number) =>
      page.evaluate(
        async ({ p, max }) => {
          try {
            const b = await (globalThis as any).eval('desktop').nova.readBytes(p, max);
            return { len: b.byteLength, first: new Uint8Array(b).slice(0, 5).join(',') };
          } catch (e: any) {
            return { err: String(e.message) };
          }
        },
        { p, max },
      );
    const pdf = path.join(sandbox, 'notes', 'docs', 'report.pdf');
    const size = fs.statSync(pdf).size;
    expect(await read(pdf, 1 << 20)).toEqual({ len: size, first: '37,80,68,70,45' });
    expect(await read(pdf, 100)).toEqual({ len: 100, first: '37,80,68,70,45' });
    expect((await read(path.join(sandbox, 'gone.pdf'), 100)).err).toMatch(/^ENOENT: /);
  });
});

test.describe('file previews (demo)', { tag: ['@demo', '@previews'] }, () => {
  for (const [name, check] of CHECKS)
    test(name, async ({ preview }) => {
      test.setTimeout(120_000);
      const { page, consoleErrors } = preview;
      await page.evaluate(() => localStorage.removeItem('canvas-terminal-inspector'));
      await watchCsp(page);
      const files = await demoFiles(page);
      const big = await g(page, `dfull(NP+'docs/launch-film.mov')`);
      await check({ page, errors: consoleErrors, files, big, bigText: /^This file is too large to preview \(1\.43 GB\)\.$/ });
    });

  test('the demo has a sample of every preview', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    for (const [name, sel] of [
      ['Q3-report.pdf', '.pg canvas'],
      ['contract.docx', '.dpage h1'],
      ['sales.xlsx', '.sheet tbody tr'],
      ['customers.csv', '.sheet tbody tr'],
      ['landing.html', 'iframe'],
    ]) {
      await page.evaluate(() => (globalThis as any).eval('closePeek')(true));
      await expect(page.locator('.peek')).toHaveCount(0);
      await page.evaluate((n) => (globalThis as any).eval(`openPeek(dfull(NP+'docs/${n}'))`), name);
      await expect(page.locator('.peek ' + sel).first()).toBeVisible({ timeout: 30_000 });
    }
    expect(consoleErrors).toEqual([]);
  });
});
