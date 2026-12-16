import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * The Fleet Deck sidebar (the user's own mock, sidebar-mock/fleet-deck.html; spec
 * docs/superpowers/specs/2026-12-13-fleet-deck-nova-hub-design.md, part 1): the head (collapse, root pill, follow,
 * find, new terminal), one card per project (grouping folders as section headers, loose files under the cards),
 * the card's parts (color, monogram, branch, change and server pills, remote marks, windows on the board), the
 * hover ping on the board's windows (Q4: the project's windows ring, the others dim), the card's quick actions and
 * selection, and the Claude dock footer. Every test turns the deck on first (SET.deck), so this spec does not
 * depend on the flag's default.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const card = (page: Page, name: string) => page.locator(`#deck-list .pcard[data-name="${name}"]`);

async function deckReady(page: Page) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  await js(page, 'closeMenu(true),closePrefs?.(true),SET.deck=true,applySettings()');
  await expect.poll(() => js<boolean>(page, 'DECK.on&&!!document.querySelector("#side-full.deck #deck-list .pcard")'), { timeout: 20_000 }).toBe(true);
  await js(page, "SIDE.collapsed&&setCollapsed(false),SIDE.hidden&&setHidden(false),selectRow(null)");
}
const topOf = (page: Page, rel: string) => js<string>(page, `rootPath+FS.sep+${JSON.stringify(rel)}.split('/').join(FS.sep)`);
/* the windows of the board that are open now, by kind, in one project */
const termIn = (page: Page, top: string) =>
  js<number>(page, `(createTerm({cwd:${JSON.stringify(top)},x:40+tiles.length*28,y:56+tiles.length*28,type:REAL?null:'ls'}),tiles.length)`);

type Body = (page: Page, errors: string[]) => Promise<void>;

const both: [string, Body][] = [
  [
    'the collapse button sits at the head\'s left end and folds to the rail',
    async (page) => {
      await deckReady(page);
      const first = await js<string>(page, "(document.querySelector('.deck-head .deck-brand')||document.querySelector('.deck-head')).querySelector('button').id");
      expect(first).toBe('side-btn');
      await page.locator('#side-btn').click();
      await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(true);
      await js(page, 'setCollapsed(false)');
      await expect.poll(() => js<boolean>(page, 'SIDE.collapsed')).toBe(false);
    },
  ],
  [
    'the head holds the root pill, follow, find and new terminal; the meta row counts the projects',
    async (page) => {
      await deckReady(page);
      const ids = await js<string[]>(page, "[...document.querySelectorAll('.deck-head > *')].map(e=>e.id||e.className)");
      const at = (s: string) => ids.findIndex((x) => x.includes(s));
      expect(at('root-pill')).toBeGreaterThanOrEqual(0);
      expect(at('follow-btn')).toBeGreaterThan(at('root-pill'));
      expect(at('tsearch-btn')).toBeGreaterThan(at('follow-btn'));
      expect(at('new-btn')).toBeGreaterThan(at('tsearch-btn'));
      await expect(page.locator('.deck-head .root-pill')).toContainText(await js<string>(page, 'rootPath'));
      const n = await js<number>(page, 'deckProjects().groups.reduce((s,g)=>s+g.items.length,0)');
      await expect(page.locator('#view-deck .deck-meta')).toContainText(new RegExp(`Projects · ${n}`, 'i'));
    },
  ],
  [
    'resting 150 ms on a card rings that project\'s windows, dims the others; leaving takes both off',
    async (page) => {
      await deckReady(page);
      const a = await js<string>(page, 'deckProjects().groups[0].items[0].top');
      const b = await js<string>(page, 'deckProjects().groups[0].items[1].top');
      await termIn(page, a);
      await termIn(page, b);
      const name = await js<string>(page, `baseName(${JSON.stringify(a)})`);
      await card(page, name).hover();
      await expect.poll(() => js<number>(page, "document.querySelectorAll('.tile.deck-hl').length")).toBeGreaterThan(0);
      const ok = await js<boolean>(
        page,
        `tiles.filter(t=>!t.mz).every(t=>t.el.classList.contains('deck-hl')===!!(t.cwd&&within(t.cwd,${JSON.stringify(a)}))&&t.el.classList.contains('deck-dim')===!(t.cwd&&within(t.cwd,${JSON.stringify(a)})))`,
      );
      expect(ok).toBe(true);
      await page.mouse.move(900, 400);
      await expect.poll(() => js<number>(page, "document.querySelectorAll('.tile.deck-hl,.tile.deck-dim').length")).toBe(0);
    },
  ],
  [
    'resting on a card of a project with no window open dims nothing and rings nothing (only open projects do it)',
    async (page) => {
      await deckReady(page);
      const items = await js<string[]>(page, 'deckProjects().groups.flatMap(g=>g.items.map(i=>i.top))');
      const a = items[0];
      await termIn(page, a);
      // a project none of the board's windows belongs to
      const idle = await js<string | null>(page, `${JSON.stringify(items)}.find(p=>!tiles.some(t=>{const q=t.cwd||t.path||t.pvTop||'';return q&&within(q,p);}))||null`);
      test.skip(!idle, 'every project has a window open');
      await card(page, await js<string>(page, `baseName(${JSON.stringify(idle)})`)).hover();
      // past the 150 ms rest: still nothing ringed or dimmed, every window at full opacity
      await page.waitForTimeout(400);
      expect(await js<number>(page, "document.querySelectorAll('.tile.deck-hl,.tile.deck-dim').length")).toBe(0);
      await expect.poll(() => js<boolean>(page, "tiles.filter(t=>!t.mz).every(t=>getComputedStyle(t.el).opacity==='1')")).toBe(true);
      // an open project's card still does it
      await card(page, await js<string>(page, `baseName(${JSON.stringify(a)})`)).hover();
      await expect.poll(() => js<number>(page, "document.querySelectorAll('.tile.deck-hl').length")).toBeGreaterThan(0);
      await page.mouse.move(900, 400);
      await expect.poll(() => js<number>(page, "document.querySelectorAll('.tile.deck-hl,.tile.deck-dim').length")).toBe(0);
    },
  ],
  [
    'the card\'s Claude and terminal buttons open a window in the project',
    async (page) => {
      await deckReady(page);
      const top = await js<string>(page, 'deckProjects().groups[0].items[0].top');
      const name = await js<string>(page, `baseName(${JSON.stringify(top)})`);
      const n0 = await js<number>(page, 'tiles.length');
      await card(page, name).hover();
      await card(page, name).locator('.qa-btn.sh').click();
      await expect.poll(() => js<number>(page, 'tiles.length')).toBe(n0 + 1);
      expect(await js<string[]>(page, '[tiles.at(-1).kind,tiles.at(-1).cwd]')).toEqual(['term', top]);
      await card(page, name).hover();
      await card(page, name).locator('.qa-btn.cl').click();
      await expect.poll(() => js<number>(page, 'tiles.length')).toBe(n0 + 2);
      expect(await js<string[]>(page, '[tiles.at(-1).kind,tiles.at(-1).cwd]')).toEqual(['agent', top]);
    },
  ],
  [
    '.has-win and the foot follow the board: Needs you while a Claude window waits, "N shell" and "N Claude"',
    async (page) => {
      await deckReady(page);
      const top = await js<string>(page, 'deckProjects().groups[0].items.at(-1).top');
      const name = await js<string>(page, `baseName(${JSON.stringify(top)})`);
      await js(page, `for(const t of tiles.filter(t=>t.cwd&&within(t.cwd,${JSON.stringify(top)})))closeTile(t)`);
      await expect(card(page, name)).not.toHaveClass(/has-win/);
      await expect(card(page, name).locator('.pcard-idle')).toHaveText('Idle on board');
      await termIn(page, top);
      await expect(card(page, name)).toHaveClass(/has-win/);
      await expect(card(page, name).locator('.mini-stat.sh')).toHaveText(/1 shell/);
      await js(page, `openAgent(${JSON.stringify(top)})`);
      await expect(card(page, name).locator('.mini-stat.cl')).toHaveText(/1 Claude/);
      await js(page, `(()=>{const t=tiles.filter(t=>t.kind==='agent'&&within(t.cwd,${JSON.stringify(top)})).at(-1);ckOf(t).st='waiting';deckPaint();})()`);
      await expect(card(page, name).locator('.mini-stat.wait')).toHaveText(/Needs you/);
      await expect(card(page, name).locator('.mini-stat.cl')).toHaveCount(0);
    },
  ],
  [
    'resting on the change pill opens the changes popover of that project',
    async (page) => {
      await deckReady(page);
      const top = await js<string>(page, "deckProjects().groups.flatMap(g=>g.items).find(x=>REPOS.get(FS.norm(x.top))&&repoChanges(REPOS.get(FS.norm(x.top))).length).top");
      const name = await js<string>(page, `baseName(${JSON.stringify(top)})`);
      const n = await js<number>(page, `repoChanges(REPOS.get(FS.norm(${JSON.stringify(top)}))).length`);
      await expect(card(page, name).locator('.chg-pill')).toHaveText(`${n} chg`);
      await card(page, name).locator('.chg-pill').hover();
      await expect(page.locator('#gpop')).toHaveClass(/\bon\b/);
      expect(await js<string>(page, 'gpEl.dataset.top')).toBe(top);
      await page.mouse.move(900, 400);
      await expect(page.locator('#gpop')).not.toHaveClass(/\bon\b/);
    },
  ],
  [
    'the Claude dock footer: a click opens the Claude list, a folder dropped starts Claude there, the subtitle names the list\'s key',
    async (page) => {
      await deckReady(page);
      const dock = page.locator('#side-full .side-foot #claude-drop');
      await expect(dock).toContainText('Drop a folder for Claude');
      await expect(dock.locator('.cd-sub')).toContainText(await js<string>(page, "hkSub('claude.list')"));
      await dock.click();
      await expect(page.locator('#cpop')).toHaveClass(/\bon\b/);
      await js(page, 'closeCPop()');
      const top = await js<string>(page, 'deckProjects().groups[0].items[0].top');
      const n0 = await js<number>(page, 'tiles.length');
      await js(
        page,
        `(()=>{const dt=new DataTransfer();dt.setData('application/x-canvas-path',${JSON.stringify(top)});dt.setData('application/x-canvas-dir','1');
          document.querySelector('#claude-drop').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));})()`,
      );
      await expect.poll(() => js<number>(page, 'tiles.length')).toBe(n0 + 1);
      expect(await js<string[]>(page, '[tiles.at(-1).kind,tiles.at(-1).cwd]')).toEqual(['agent', top]);
    },
  ],
  [
    'Ctrl+click and Shift+click select cards',
    async (page) => {
      await deckReady(page);
      const items = await js<string[]>(page, 'deckProjects().groups[0].items.map(x=>baseName(x.top))');
      await card(page, items[0]).click({ modifiers: ['Control'] });
      await card(page, items[2]).click({ modifiers: ['Shift'] });
      await expect.poll(() => js<number>(page, 'SEL.size')).toBe(3);
      await expect(page.locator('#deck-list .pcard.sel')).toHaveCount(3);
      expect(await js<string>(page, 'DECK.view')).toBe('deck');
      await card(page, items[1]).click({ modifiers: ['Control'] });
      await expect(page.locator('#deck-list .pcard.sel')).toHaveCount(2);
      await js(page, 'selectRow(null)');
    },
  ],
  [
    'the root pill turns into the root input on a click; Esc cancels',
    async (page) => {
      await deckReady(page);
      const root = await js<string>(page, 'rootPath');
      await page.locator('.deck-head .root-pill').click();
      await expect(page.locator('#root-in')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('.deck-head .root-pill')).not.toHaveClass(/editing/);
      expect(await js<string>(page, 'rootPath')).toBe(root);
    },
  ],
];

test.describe('Fleet Deck (app)', { tag: ['@app', '@sidebar', '@rail'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of both) test(name, async ({ app }) => body(app.page, app.consoleErrors));

  test('a card per project: alpha, beta and notes in name order, notes as a folder, no groups', async ({ app }) => {
    const page = app.page;
    await deckReady(page);
    const shape = await js<{ groups: { name: string | null; items: { name: string; git: boolean }[] }[]; loose: string[] }>(page, 'deckProjects()');
    expect(shape.groups.map((g) => g.name)).toEqual([null]);
    expect(shape.groups[0].items.map((x) => [x.name, x.git])).toEqual([['alpha', true], ['beta', true], ['notes', false]]);
    await expect(page.locator('#deck-list .pcard')).toHaveCount(3);
    await expect(card(page, 'notes').locator('.pcard-sub')).toHaveText('folder');
    await expect(card(page, 'alpha').locator('.pcard-sub')).toContainText('main');
    await expect(card(page, 'alpha').locator('.chg-pill')).toHaveText('2 chg');
    await expect(card(page, 'beta').locator('.chg-pill')).toHaveCount(0);
  });

  test('Delete asks about the selected cards', async ({ app }) => {
    const page = app.page;
    await deckReady(page);
    await card(page, 'alpha').click({ modifiers: ['Control'] });
    await card(page, 'notes').click({ modifiers: ['Control'] });
    await page.keyboard.press('Delete');
    await expect(page.locator('.dlg')).toContainText('2 items');
    await page.keyboard.press('Escape');
    await expect(page.locator('.dlg')).toHaveCount(0);
    expect(await js<number>(page, 'document.querySelectorAll("#deck-list .pcard").length')).toBe(3);
    await js(page, 'selectRow(null)');
  });

  test('Enter in the root input sets the root', async ({ app }) => {
    const page = app.page;
    await deckReady(page);
    const root = await js<string>(page, 'rootPath');
    await page.locator('.deck-head .root-pill').click();
    await page.locator('#root-in').fill(root + '\\notes');
    await page.keyboard.press('Enter');
    await expect.poll(() => js<string>(page, 'rootPath')).toBe(root + '\\notes');
    await expect(page.locator('.deck-head .root-pill')).toContainText('notes');
    await js(page, `setRoot(${JSON.stringify(root)})`);
    await expect(card(page, 'alpha')).toBeVisible();
  });
});

test.describe('Fleet Deck (demo)', { tag: ['@demo', '@sidebar', '@rail'] }, () => {
  for (const [name, body] of both) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));

  test('a card per project, grouped: Work is a header with its two projects, the loose file is a row under the cards', async ({ preview }) => {
    const page = preview.page;
    await deckReady(page);
    // no window in a card's project, so no card stands under Open (fleet-deck-order.spec.ts covers that)
    await js(page, 'for(const t of tiles.filter(t=>(t.cwd||t.path)&&deckTopOf(t.cwd||t.path)))closeTile(t)');
    await expect.poll(() => js<boolean>(page, "!document.querySelector('#deck-list>li.deck-grp')?.textContent.startsWith('Open')")).toBe(true);
    const shape = await js<{ groups: { name: string | null; items: { top: string; name: string; git: boolean }[] }[]; loose: string[] }>(page, 'deckProjects()');
    expect(shape.groups.map((g) => g.name)).toEqual([null, 'Work']);
    expect(shape.groups[0].items.map((x) => x.name)).toEqual(['nebula-app', 'orbit-api', 'pixel-notes', 'scripts']);
    expect(shape.groups[1].items.map((x) => [x.name, x.git])).toEqual([['atlas-web', true], ['ledger-cli', true]]);
    expect(shape.loose).toEqual(['~/Code/TODO.md']);
    const order = await js<string[]>(page, "[...document.querySelectorAll('#deck-list>li')].map(li=>li.classList.contains('deck-grp')?'#'+li.textContent:li.querySelector('.row').dataset.name)");
    expect(order).toEqual(['nebula-app', 'orbit-api', 'pixel-notes', 'scripts', '#Work · 2', 'atlas-web', 'ledger-cli', '#Files · 1', 'TODO.md']);
    await expect(page.locator('#deck-list .row.file[data-name="TODO.md"]')).toBeVisible();
  });

  test('a card shows the project color, monogram, branch, the change pill, the server pill and the remote marks', async ({ preview }) => {
    const page = preview.page;
    await deckReady(page);
    const neb = card(page, 'nebula-app');
    expect(await neb.evaluate((el) => el.style.getPropertyValue('--pc'))).toBe(await js<string>(page, 'projColor(DEMO_ROOT)'));
    await expect(neb.locator('.pchip')).toHaveText('NA');
    await expect(neb.locator('.pcard-sub')).toContainText('main');
    await expect(neb.locator('.chg-pill')).toHaveText('3 chg');
    await js(page, 'rmPoll(true)');
    await expect(neb.locator('.pcard-name .rmk i').first()).toBeAttached();
    await expect(card(page, 'scripts').locator('.pcard-sub')).toHaveText('folder');
    await card(page, 'pixel-notes').click({ button: 'right' });
    await page.locator('.menu .mi', { hasText: 'Start npm run dev' }).click();
    const sv = card(page, 'pixel-notes').locator('.sv-badge');
    await expect(sv).toContainText('5173', { timeout: 15_000 });
    await sv.hover();
    await expect(page.locator('#svcard')).toHaveClass(/\bon\b/);
  });

  test('the head has Helm, Settings, Keyboard shortcuts and Control center; three clicks on Helm start the easter egg; the machine strip sits above the Claude dock', async ({ preview }) => {
    const page = preview.page;
    await deckReady(page);
    for (const id of ['set-btn', 'keys-btn', 'cc-btn']) await expect(page.locator(`.deck-head #${id}`)).toBeVisible();
    const brand = page.locator('.deck-head .deck-brand b');
    await expect(brand).toHaveText('Helm');
    await brand.click({ clickCount: 3 });
    await expect(page.locator('.cap-win')).toBeVisible();
    await js(page, 'capClose()');
    await expect
      .poll(() => js<boolean>(page, "(()=>{const f=document.querySelector('#side-full .side-foot'),ms=f&&f.querySelector('#ms');return !!ms&&!!(ms.compareDocumentPosition(document.querySelector('#claude-drop'))&Node.DOCUMENT_POSITION_FOLLOWING);})()"))
      .toBe(true);
  });
});
