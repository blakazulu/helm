import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, smallWindows, test, typeText } from '../fixtures';
import { sideOpen } from '../fixtures/deck';

/**
 * Project colors: every git project in the sidebar gets its own color, kept across reloads: its rail chip, a dot on
 * its row (folders inside take the color), and the border and scrollbar thumbs of every terminal or Claude window
 * inside it. And the Claude popover's two lists fold on their headers (remembered); a search counts the matches in a
 * folded list.
 */

const g = (page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr);
type Where = { a: string; b: string; sub: string; outside: string };

async function colors(page: Page, w: Where) {
  return page.evaluate((w) => {
    const ev = (globalThis as any).eval;
    const pc = ev('projColor'), rowFor = ev('rowFor'), chips = ev('railChips'), norm = ev('FS').norm;
    const row = (p: string) => rowFor(p);
    // the Fleet Deck: a project's card wears its color (--pc), whichever view shows
    const card = (p: string) => [...document.querySelectorAll('#deck-list .pcard')].find((r) => norm((r as HTMLElement).dataset.path) === norm(p)) as HTMLElement | undefined;
    return {
      a: pc(w.a),
      b: pc(w.b),
      dotA: card(w.a)?.style.getPropertyValue('--pc'),
      dotB: card(w.b)?.style.getPropertyValue('--pc'),
      chipA: chips.get(norm(w.a))?.style.getPropertyValue('--c'),
      sub: row(w.sub) ? getComputedStyle(row(w.sub)).getPropertyValue('--fc').trim() : null,
    };
  }, w);
}

async function checkColors(page: Page, w: Where, reload: () => Promise<void>) {
  await expect.poll(() => g(page, `REPOS.size`), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  // the subfolder's row is listed (its project's drawer open in the sidebar)
  if (!(await g(page, `!!rowFor(${JSON.stringify(w.sub)})`))) await sideOpen(page, w.a);
  await expect.poll(() => g(page, `!!rowFor(${JSON.stringify(w.sub)})`)).toBe(true);
  await expect.poll(async () => (await colors(page, w)).dotA).toBeTruthy();
  const c = await colors(page, w);
  expect(c.a).not.toBe(c.b);
  expect([c.dotA, c.dotB, c.chipA, c.sub]).toEqual([c.a, c.b, c.a, c.a]);
  await expect(page.locator(`#deck-list .pcard[data-path="${w.a.replace(/\\/g, '\\\\')}"] .pchip`)).toBeAttached();
  // a terminal in a subfolder of the project wears its color; one outside any project does not
  await g(page, `createTerm({cwd:${JSON.stringify(w.sub)},x:60,y:60,w:480,h:260})`);
  await g(page, `createTerm({cwd:${JSON.stringify(w.outside)},x:120,y:120,w:480,h:260})`);
  const tiles = () => page.evaluate((w) => {
    const ts = (globalThis as any).eval('tiles').filter((t: any) => t.kind === 'term');
    const f = (cwd: string) => ts.filter((t: any) => t.cwd === cwd).at(-1);
    const one = (t: any) => t && { proj: t.el.classList.contains('proj'), pc: t.el.style.getPropertyValue('--pc'), shadow: getComputedStyle(t.el).boxShadow };
    return { sub: one(f(w.sub)), out: one(f(w.outside)) };
  }, w);
  await expect.poll(async () => (await tiles()).sub?.pc).toBe(c.a);
  const t = await tiles();
  // the terminal's own accent (title, links, ping) is the project's color too; outside it keeps its own
  expect(await g(page, `tiles.filter(t=>t.kind==='term'&&t.cwd===${JSON.stringify(w.sub)}).at(-1).el.style.getPropertyValue('--c')`)).toBe(c.a);
  expect(await g(page, `(t=>t.color)(tiles.filter(t=>t.kind==='term'&&t.cwd===${JSON.stringify(w.sub)}).at(-1))`)).toBe(c.a);
  // the border ring is a contrast-safe form of the color
  expect(await g(page, `tiles.filter(t=>t.kind==='term'&&t.cwd===${JSON.stringify(w.sub)}).at(-1).el.style.getPropertyValue('--pb')`)).toMatch(/color-mix/);
  // the Claude popover's chip for a session in the project wears the same color
  await page.locator('#claude-drop').click();
  // the popover's own list first (the app reads the Claude folder), then this one
  await page.evaluate(() => (globalThis as any).eval('claudeRecent')());
  await page.evaluate((cwd) => (globalThis as any).eval('cpRender')({ sessions: [{ id: '0f1e2d3c-4b5a-4968-8776-a1b2c3d4e5f6', cwd, prompt: 'p', messages: 1, more: false, modifiedMs: Date.now() }], folders: [{ path: cwd, modifiedMs: Date.now() }] }), w.sub);
  expect(await page.locator('#cpop .cp-row[data-k=s] .chip').evaluate((e) => (e as HTMLElement).style.getPropertyValue('--c'))).toBe(c.a);
  expect(await page.locator('#cpop .cp-row[data-k=f] .ic').evaluate((e) => (e as HTMLElement).style.getPropertyValue('--fc'))).toBe(c.a);
  await page.keyboard.press('Escape');
  expect(t.sub!.proj).toBe(true);
  expect(t.out!.proj).toBe(false);
  // the border ring is the project's (after the window's short shadow transition)
  await expect.poll(async () => { const x = await tiles(); return x.sub!.shadow !== x.out!.shadow; }).toBe(true);
  // the terminal's scrollbar thumb takes the color too
  const slider = await page.evaluate((w) => {
    const t = (globalThis as any).eval('tiles').filter((t: any) => t.kind === 'term' && t.cwd === w.sub).at(-1);
    const s = t.el.querySelector('.scrollbar.vertical > .slider');
    return s ? getComputedStyle(s).backgroundColor : null;
  }, w);
  if (slider) expect(slider).not.toBe('rgba(255, 255, 255, 0.34)');
  // the same colors after a reload
  await reload();
  await expect.poll(() => g(page, `REPOS.size`), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(async () => { const d = await colors(page, w); return [d.a, d.b]; }).toEqual([c.a, c.b]);
}

const FAKE = {
  sessions: [
    { id: '0f1e2d3c-4b5a-4968-8776-a1b2c3d4e5f6', cwd: 'C:/work/alpha', prompt: 'alpha readme fix', messages: 3, more: false, modifiedMs: Date.now() - 60_000 },
    { id: '1f1e2d3c-4b5a-4968-8776-a1b2c3d4e5f6', cwd: 'C:/work/alpine', prompt: 'alpine build', messages: 2, more: false, modifiedMs: Date.now() - 120_000 },
    { id: '2f1e2d3c-4b5a-4968-8776-a1b2c3d4e5f6', cwd: 'C:/work/beta', prompt: 'beta tests', messages: 5, more: false, modifiedMs: Date.now() - 180_000 },
  ],
  folders: [
    { path: 'C:/work/alpha', modifiedMs: Date.now() - 60_000 },
    { path: 'C:/work/beta', modifiedMs: Date.now() - 180_000 },
  ],
};

async function checkFold(page: Page, reload: () => Promise<void>) {
  await page.evaluate(() => localStorage.removeItem('canvas-terminal-claude-fold'));
  await g(page, `Object.assign(CPF,{s:false,f:false})`);
  const cp = page.locator('#cpop');
  const open = async () => {
    await page.locator('#claude-drop').click();
    await expect(cp).toHaveClass(/\bon\b/);
    // the lists' contents are fixed here, the same in both worlds
    await page.evaluate(() => (globalThis as any).eval('claudeRecent')());
    await page.evaluate((d) => { const ev = (globalThis as any).eval; ev('cpRender')(d); }, FAKE);
  };
  await open();
  const hs = cp.locator('.cp-h[data-k=s]'), hf = cp.locator('.cp-h[data-k=f]');
  await expect(hs).toHaveAttribute('aria-expanded', 'true');
  await expect(cp.locator('.cp-row[data-k=s]:not([hidden])')).toHaveCount(3);
  // a click folds the sessions; the chevron turns
  // each list is its own listbox named by its header, which sits outside it
  await expect(cp.locator('.cp-lb[role=listbox]')).toHaveCount(2);
  await expect(cp.locator('[role=listbox] .cp-h')).toHaveCount(0);
  await expect(cp.locator('#cp-l-s')).toHaveAttribute('aria-labelledby', 'cp-h-s');
  // a folder row is active; folding the sessions keeps the focus in the search field
  await cp.locator('input').focus();
  for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowDown');
  await expect(cp.locator('.cp-row.act')).toHaveAttribute('data-k', 'f');
  await hs.click();
  await expect(cp.locator('input')).toBeFocused();
  await expect(hs).toHaveAttribute('aria-expanded', 'false');
  // the same row stays active after the fold
  await expect(cp.locator('.cp-row.act')).toHaveAttribute('data-k', 'f');
  await expect(cp.locator('.cp-row.act')).toHaveAttribute('data-i', '0');
  await expect(cp.locator('.cp-row[data-k=s]:not([hidden])')).toHaveCount(0);
  // the project headers are part of the sessions: they fold away with them
  await expect(cp.locator('.cp-g:not([hidden])')).toHaveCount(0);
  await expect(cp.locator('.cp-row[data-k=f]:not([hidden])')).toHaveCount(2);
  await expect.poll(() => hs.locator('svg').evaluate((e) => getComputedStyle(e).transform)).not.toBe('none');
  // a search filters the open list and counts the matches in the folded one
  await cp.locator('input').focus();
  await typeText(page, 'alp');
  await expect(hs.locator('.cp-n')).toHaveText('2 matches');
  await expect(cp.locator('.cp-row[data-k=s]:not([hidden])')).toHaveCount(0);
  await expect(cp.locator('.cp-row[data-k=f]:not([hidden])')).toHaveCount(1);
  await expect(cp.locator('.cp-g:not([hidden])')).toHaveCount(0);
  await typeText(page, 'zzz');
  await expect(hs).toBeHidden();
  await cp.locator('input').fill('');
  await expect(hs.locator('.cp-n')).toHaveText('');
  // keyboard: Enter and Space on a header fold and unfold it (and never open a row)
  const before = await page.locator('section.tile').count();
  await hf.focus();
  await page.keyboard.press('Enter');
  await expect(hf).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press(' ');
  await expect(hf).toHaveAttribute('aria-expanded', 'true');
  await expect(cp.locator('.cp-row[data-k=f]:not([hidden])')).toHaveCount(2);
  expect(await page.locator('section.tile').count()).toBe(before);
  await page.keyboard.press('Escape');
  // remembered
  expect(await page.evaluate(() => localStorage.getItem('canvas-terminal-claude-fold'))).toBe('{"t":false,"s":true,"f":false}');
  await reload();
  await open();
  await expect(cp.locator('.cp-h[data-k=s]')).toHaveAttribute('aria-expanded', 'false');
  await expect(cp.locator('.cp-h[data-k=f]')).toHaveAttribute('aria-expanded', 'true');
  await expect(cp.locator('.cp-g:not([hidden])')).toHaveCount(0);
  await cp.locator('.cp-h[data-k=s]').click();
  await expect(cp.locator('.cp-row[data-k=s]:not([hidden])')).toHaveCount(3);
  await expect(cp.locator('.cp-g:not([hidden])')).not.toHaveCount(0);
  await page.keyboard.press('Escape');
}

test.describe('project colors and the Claude lists', { tag: ['@app', '@rail'] }, () => {
  test('each project has its own color on its row, chip and the windows inside it, kept after a reload', async ({ app, sandbox }) => {
    const { page } = app;
    await smallWindows(page);
    await expect.poll(() => g(page, 'REAL'), { timeout: 30_000 }).toBe(true);
    const sub = path.join(sandbox, 'alpha', 'sub');
    fs.mkdirSync(sub, { recursive: true });
    await g(page, `reloadDir(${JSON.stringify(path.join(sandbox, 'alpha'))})`);
    const w = { a: path.join(sandbox, 'alpha'), b: path.join(sandbox, 'beta'), sub, outside: path.join(sandbox, 'notes') };
    await checkColors(page, w, async () => {
      await page.reload({ waitUntil: 'load' });
      await expect.poll(() => g(page, 'REAL'), { timeout: 30_000 }).toBe(true);
    });
    expect(app.consoleErrors).toEqual([]);
  });

  test('the Claude lists fold on their headers, remembered, with match counts while searching', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => g(page, 'REAL'), { timeout: 30_000 }).toBe(true);
    await checkFold(page, async () => {
      await page.reload({ waitUntil: 'load' });
      await expect.poll(() => g(page, 'REAL'), { timeout: 30_000 }).toBe(true);
    });
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('project colors and the Claude lists (demo)', { tag: ['@demo', '@rail'] }, () => {
  test('each project has its own color on its row, chip and the windows inside it, kept after a reload', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    const root = await g(page, 'DEMO_TOP');
    const w = { a: root + '/nebula-app', b: root + '/orbit-api', sub: root + '/nebula-app/src', outside: root };
    await checkColors(page, w, async () => { await page.reload({ waitUntil: 'load' }); });
    expect(consoleErrors).toEqual([]);
  });

  test('resting on a project card shows its status card: CI, the live site, PRs and the changelog as tiles, then the changes', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const card = page.locator('#deck-list .pcard', { hasText: 'pixel-notes' });
    await card.hover();
    const gp = page.locator('#gpop');
    await expect(gp).toHaveClass(/\bon\b/);
    await expect(gp.locator('.g-head b')).toHaveText('pixel-notes');
    await expect(gp.locator('.rm-tile')).toContainText([/CI.*Failed/s, /SITE.*Live.*Live on Netlify \(build skipped\)/s, /PR #2841.*Running.*winget/s, /RELEASE.*v1\.3\.0/s]);
    // moving to the next card slides it there; leaving the sidebar closes it
    await page.locator('#deck-list .pcard', { hasText: 'orbit-api' }).hover();
    await expect(gp.locator('.g-head b')).toHaveText('orbit-api');
    await page.mouse.move(700, 300);
    await expect(gp).not.toHaveClass(/\bon\b/);
    expect(consoleErrors).toEqual([]);
  });

  test('the Claude list groups sessions by project, newest group first, newest session first inside', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await page.locator('#claude-drop').click();
    const cp = page.locator('#cpop');
    await expect(cp).toHaveClass(/\bon\b/);
    await expect(cp.locator('.cp-g')).toHaveCount(3);
    // the demo's sessions: nebula-app (12 min, 48 min in src, yesterday), orbit-api (2 h, and one of Codex's), pixel-notes (3 h)
    expect(await cp.locator('.cp-g b').allTextContents()).toEqual(['nebula-app', 'orbit-api', 'pixel-notes']);
    expect(await cp.locator('.cp-g .cp-gn').allTextContents()).toEqual(['3', '2', '1']);
    const order = await cp.locator('#cp-l-s > *').evaluateAll((els) => els.map((e) => (e.classList.contains('cp-g') ? 'g' : 'r') + (e as HTMLElement).dataset.g));
    expect(order).toEqual(['g0', 'r0', 'r0', 'r0', 'g1', 'r1', 'r1', 'g2', 'r2']);
    // a search that matches one project hides the other headers
    await cp.locator('input').fill('flicker');
    await expect(cp.locator('.cp-g:not([hidden])')).toHaveCount(1);
    expect(consoleErrors).toEqual([]);
  });

  test('a project group in the Claude list folds on its header, remembered; a search counts the matches in a folded one', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await page.evaluate(() => localStorage.removeItem('canvas-terminal-claude-gfold'));
    await page.locator('#claude-drop').click();
    const cp = page.locator('#cpop');
    await expect(cp).toHaveClass(/\bon\b/);
    const nebula = cp.locator('.cp-g', { hasText: 'nebula-app' });
    await expect(cp.locator('.cp-row[data-k=s]:not([hidden])')).toHaveCount(6);
    await nebula.click();
    await expect(nebula).toHaveAttribute('aria-expanded', 'false');
    await expect(cp.locator('.cp-row[data-k=s]:not([hidden])')).toHaveCount(3);
    // a search matching a folded group's session shows the count, not the rows
    await cp.locator('input').fill('paste');
    await expect(nebula.locator('.cp-gn')).toHaveText('2');
    await expect(cp.locator('.cp-row[data-k=s]:not([hidden])')).toHaveCount(0);
    await cp.locator('input').fill('');
    await expect(nebula.locator('.cp-gn')).toHaveText('3');
    // Enter on the header folds it back; the fold is remembered over a reload
    await nebula.focus();
    await page.keyboard.press('Enter');
    await expect(nebula).toHaveAttribute('aria-expanded', 'true');
    await nebula.click();
    await page.reload({ waitUntil: 'load' });
    await expect(page.locator('section.tile')).toHaveCount(3);
    await page.locator('#claude-drop').click();
    await expect(cp.locator('.cp-g', { hasText: 'nebula-app' })).toHaveAttribute('aria-expanded', 'false');
    expect(consoleErrors).toEqual([]);
  });

  test('the Claude lists fold on their headers, remembered, with match counts while searching', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await checkFold(page, async () => { await page.reload({ waitUntil: 'load' }); await expect(page.locator('section.tile')).toHaveCount(3); });
    expect(consoleErrors).toEqual([]);
  });
});
