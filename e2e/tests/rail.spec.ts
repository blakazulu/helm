import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, logFiles, sandboxLogs, smallWindows, test, typeText } from '../fixtures';
import { cardChg, sideCards } from '../fixtures/deck';
import { launchApp } from '../fixtures/app';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/** Gives the first terminal the keys with a real click on a blank spot (its bottom row, right of the middle): the middle
 *  can be a path link in the demo's output, whose menu would take the focus. */
async function clickTerm(page: Page, sel = 'section.tile .xterm') {
  const box = (await page.locator(sel).first().boundingBox())!;
  await page.locator(sel).first().click({ position: { x: Math.round(box.width * 0.62), y: Math.round(box.height - 6) } });
}

/**
 * The sidebar's rail of projects (round 4, variant 1): drag the edge to resize
 * (220 to 420 px, rubber-banded past them, double-click for 250, remembered),
 * Ctrl+B folds it to a rail of project chips and back (never from a terminal),
 * a chip click peeks the whole sidebar over the board at that project (resting
 * on the rail does not), a chip or a
 * project row shows its git changes (a file opens its diff), and the Claude zone
 * or the rail's Claude button lists recent Claude Code sessions (resume one) and
 * folders. The app reads sessions from a fake `.claude` folder in the sandbox.
 */

/** Page state read through eval (the script's top-level names are not on window). */
const read = <T>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e) as T, expr);
const sideWidth = (page: Page) => read<number>(page, "document.querySelector('#side').offsetWidth");
/** The sidebar width once its spring has come to rest. */
const settledWidth = async (page: Page) => {
  await expect.poll(() => read<boolean>(page, 'sideBusy()'), { timeout: 5_000 }).toBe(false);
  return sideWidth(page);
};

/** Drags the resize edge by dx, slowly (no fling), and lets go. */
async function dragEdge(page: Page, dx: number) {
  const e = (await page.locator('#side-edge').boundingBox())!;
  const x = e.x + e.width / 2,
    y = e.y + e.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 12 });
  await page.waitForTimeout(150); // still: the release carries no velocity
  await page.mouse.up();
}

/** A spot on the empty board (no window under it). */
async function emptyBoardSpot(page: Page) {
  return page.evaluate(() => {
    const b = document.querySelector('#board')!.getBoundingClientRect();
    for (let y = b.bottom - 20; y > b.top + 20; y -= 20)
      for (let x = b.right - 20; x > b.left + 20; x -= 20) {
        const el = document.elementFromPoint(x, y);
        if (el && (el.id === 'board' || el.id === 'links')) return { x, y };
      }
    return null;
  });
}
async function clickBoard(page: Page) {
  const p = await emptyBoardSpot(page);
  expect(p).not.toBeNull();
  await page.mouse.click(p!.x, p!.y);
}
/** The text in a terminal window (its xterm buffer). */
const termText = (page: Page, expr: string) =>
  read<string>(
    page,
    `(t=>{const b=t.term.buffer.active,o=[];for(let y=0;y<b.length;y++)o.push(b.getLine(y)?.translateToString(true)??'');return o.join('\\n');})(${expr})`,
  );
const collapsed = (page: Page) => read<boolean>(page, "document.querySelector('#app').classList.contains('collapsed')");

/** The empty middle of the rail (no chip or button under it). */
async function emptyRailSpot(page: Page) {
  const r = (await page.locator('#rail').boundingBox())!;
  return { x: r.x + r.width / 2, y: r.y + r.height * 0.62 };
}
/** Opens the rail peek the only way there is: a chip click (the first chip unless told). */
async function chipPeek(page: Page, i = 0) {
  await page.locator('#rail-chips .chip').nth(i).click();
  await expect(page.locator('#rpeek')).toHaveClass(/\bon\b/);
}
/** Resting on the empty rail never peeks (only a chip click does). */
async function restOnRail(page: Page) {
  const spot = await emptyRailSpot(page);
  await page.mouse.move(spot.x, spot.y, { steps: 3 });
  await page.waitForTimeout(600);
  await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
  await page.mouse.move(spot.x, spot.y + 12, { steps: 3 });
  await page.waitForTimeout(400);
  await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
}

async function hoverAway(page: Page) {
  const p = await emptyBoardSpot(page);
  await page.mouse.move(p!.x, p!.y, { steps: 4 });
}

// ---------------------------------------------------------------- demo

test.describe('rail of projects (demo)', { tag: ['@demo', '@rail'] }, () => {
  test('the edge resizes between 220 and 420, double-click resets, the width is remembered', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    expect(await settledWidth(page)).toBe(250);
    await dragEdge(page, 100);
    expect(await settledWidth(page)).toBe(350);
    // past the maximum: rubber-banded while held, springs back to 420
    await dragEdge(page, 300);
    expect(await settledWidth(page)).toBe(420);
    await dragEdge(page, -400);
    expect(await settledWidth(page)).toBe(220);
    await page.locator('#side-edge').dblclick();
    expect(await settledWidth(page)).toBe(250);
    await dragEdge(page, 60);
    expect(await settledWidth(page)).toBe(310);
    expect(await read(page, "store.get('canvas-terminal-side')")).toEqual({ w: 310, collapsed: false, hidden: false, deck: { view: 'deck', top: null, open: [] } });
    await page.reload({ waitUntil: 'load' });
    await expect(page.locator('section.tile')).toHaveCount(3);
    expect(await settledWidth(page)).toBe(310);
    expect(consoleErrors).toEqual([]);
  });

  test('Ctrl+B folds to the rail and back, but not from a terminal', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    // a terminal has the keys: Ctrl+B is the shell's
    await clickTerm(page, 'section.tile .xterm-screen');
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(400);
    expect(await collapsed(page)).toBe(false);
    await clickBoard(page);
    await page.keyboard.press('Control+b');
    expect(await collapsed(page)).toBe(true);
    expect(await settledWidth(page)).toBe(92);
    await expect(page.locator('#rail')).toBeVisible();
    await expect(page.locator('#side-full')).toBeHidden();
    // remembered
    expect(await read(page, "store.get('canvas-terminal-side').collapsed")).toBe(true);
    await page.keyboard.press('Control+b');
    expect(await settledWidth(page)).toBe(250);
    await expect(page.locator('#rail')).toBeHidden();
    // the header button folds too
    await page.locator('#side-btn').click();
    expect(await settledWidth(page)).toBe(92);
    await page.locator('#rail-show').click();
    expect(await settledWidth(page)).toBe(250);
    expect(consoleErrors).toEqual([]);
  });

  test('chips match the projects, one line of state each; the empty rail never peeks, a chip click does', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await page.locator('#side-btn').click();
    await settledWidth(page);
    const chips = page.locator('#rail-chips .chip');
    // only projects in use: orbit-api only trails its remote and has no window, so it gets no chip
    await expect(chips.locator('.rm')).toHaveText(['NA', 'PN']);
    const names = await read<string[]>(page, '[...REPOS.values()].map(r=>baseName(r.top)).sort()');
    // the deck lists the Work group's projects too (R43), with no window and so no chip
    expect(names).toEqual(['atlas-web', 'ledger-cli', 'nebula-app', 'orbit-api', 'pixel-notes']);
    // each card says its name and the one thing that matters most now
    await expect(chips.locator('.rn')).toHaveText(['nebula-app', 'pixel-notes']);
    await expect(chips.nth(1).locator('.rs')).toHaveText('CI failed');
    await expect(chips.nth(1)).toHaveAttribute('aria-label', 'pixel-notes, CI failed');
    // the front window's project has the ring
    await expect(chips.nth(0)).toHaveClass(/\bcur\b/);
    // the demo's Claude window works, then asks
    await expect(chips.nth(0).locator('.rs')).toHaveText('Needs you', { timeout: 15_000 });
    // the cards stand apart and nothing sticks out of the rail
    const gap = await chips.evaluateAll((c) => c[1].getBoundingClientRect().top - c[0].getBoundingClientRect().bottom);
    expect(gap).toBeCloseTo(14, 0);
    // rest on the empty rail: nothing peeks, the files stay hidden
    await restOnRail(page);
    await expect(page.locator('#side-full')).toBeHidden();
    // a chip still shows its git changes on hover, without the peek
    await chips.nth(1).hover();
    await expect(page.locator('#gpop')).toHaveClass(/\bon\b/);
    await expect(page.locator('#gpop .g-head b')).toHaveText('pixel-notes');
    await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
    // a chip click opens the peek on that project, over the board, without changing the layout
    await chips.nth(1).click();
    await expect(page.locator('#rpeek')).toHaveClass(/\bon\b/);
    await expect(page.locator('#rpeek #side-full')).toBeVisible();
    expect(await sideWidth(page)).toBe(92);
    // the Fleet Deck in the peek: that project's drawer
    await expect.poll(() => read<string>(page, "DECK.view+':'+baseName(DECK.top||'')")).toBe('drawer:pixel-notes');
    await hoverAway(page);
    await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
    await expect.poll(() => read<boolean>(page, "document.querySelector('#side-full').parentElement.id==='side'")).toBe(true);
    await chips.nth(0).click();
    await expect(page.locator('#rpeek')).toHaveClass(/\bon\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
    // and the rail's Claude button still opens its popover
    await page.locator('#rail-claude').click();
    await expect(page.locator('#cpop')).toHaveClass(/\bon\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#cpop')).not.toHaveClass(/\bon\b/);
    expect(consoleErrors).toEqual([]);
  });

  test('Ctrl+B is left to editors and fields; while peeking it opens the sidebar', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    // the file editor (in the peek) keeps Ctrl+B (a loose file of the root, under the cards)
    await page.locator('#deck-list .row.file').first().click();
    const ta = page.locator('.peek.on textarea');
    await expect(ta).toBeVisible();
    await ta.click();
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(300);
    expect(await collapsed(page)).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek')).toHaveCount(0);
    // so does a text field (the deck's root pill turns into the folder field on a click)
    await page.locator('.deck-head .root-pill').click();
    await expect(page.locator('#root-in')).toBeFocused();
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(300);
    expect(await collapsed(page)).toBe(false);
    // folded and peeking: Ctrl+B opens the sidebar for good
    await clickBoard(page);
    await page.keyboard.press('Control+b');
    expect(await settledWidth(page)).toBe(92);
    await chipPeek(page);
    await page.keyboard.press('Control+b');
    await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
    expect(await settledWidth(page)).toBe(250);
    expect(await collapsed(page)).toBe(false);
    await expect(page.locator('#side #side-full')).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('the peek keeps the drawer scroll, and stays open while a row is dragged out of it', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await clickBoard(page);
    await page.keyboard.press('Control+b');
    await settledWidth(page);
    await chipPeek(page);
    await page.waitForTimeout(400);
    // the chip's project drawer, its list made short so it scrolls: moving into the peek and back keeps its scroll
    await read(page, "(t=>{t.style.maxHeight='60px';t.scrollTop=30;})(document.querySelector('#tree'))");
    const kept = await read<number>(page, "document.querySelector('#tree').scrollTop");
    expect(kept).toBeGreaterThan(0);
    await hoverAway(page);
    await expect.poll(() => read<boolean>(page, "document.querySelector('#side-full').parentElement.id==='side'")).toBe(true);
    expect(await read<number>(page, "document.querySelector('#tree').scrollTop")).toBe(kept);
    await read(page, "document.querySelector('#tree').style.maxHeight=''");
    // a drag from the peek: it stays open after the pointer leaves, until the drag ends
    await chipPeek(page);
    await read(page, "(globalThis.__dt=new DataTransfer(),document.querySelector('#rpeek #tree .row.file').dispatchEvent(new DragEvent('dragstart',{dataTransfer:globalThis.__dt,bubbles:true,cancelable:true})))");
    expect(await read<boolean>(page, 'peekDrag')).toBe(true);
    await hoverAway(page);
    await page.waitForTimeout(600);
    await expect(page.locator('#rpeek')).toHaveClass(/\bon\b/);
    await read(page, "document.querySelector('#rpeek #tree .row.file').dispatchEvent(new DragEvent('dragend',{dataTransfer:globalThis.__dt,bubbles:true}))");
    await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
    expect(await read<boolean>(page, 'peekDrag')).toBe(false);
    expect(consoleErrors).toEqual([]);
  });

  test('a drag from the peek that never ends lets the peek close after a second, and comes back with the drag', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await clickBoard(page);
    await page.keyboard.press('Control+b');
    await settledWidth(page);
    await chipPeek(page);
    // a row drag starts in the peek and is cancelled where the page never hears of it
    await read(page, "(globalThis.__dt=new DataTransfer(),document.querySelector('#rpeek #tree .row.file').dispatchEvent(new DragEvent('dragstart',{dataTransfer:globalThis.__dt,bubbles:true,cancelable:true})))");
    expect(await read<boolean>(page, 'peekDrag')).toBe(true);
    await hoverAway(page);
    // no dragover for a second: the drag counts as over, and the peek closes
    await expect.poll(() => read<boolean>(page, 'peekDrag'), { timeout: 3_000 }).toBe(false);
    expect(await read(page, 'sideDrag')).toBe(null);
    await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
    // the same drag back over Nova: both come back
    await read(page, "document.querySelector('#board').dispatchEvent(new DragEvent('dragover',{dataTransfer:globalThis.__dt,bubbles:true,cancelable:true}))");
    expect(await read<boolean>(page, 'peekDrag')).toBe(true);
    expect(await read<boolean>(page, '!!sideDrag')).toBe(true);
    await read(page, "document.dispatchEvent(new DragEvent('dragend',{bubbles:true}))");
    expect(await read<boolean>(page, 'peekDrag')).toBe(false);
    expect(await read(page, 'sideDrag')).toBe(null);
    expect(consoleErrors).toEqual([]);
  });

  test('narrow window (under 720 px): no resize edge, and windows never take offsets', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await page.setViewportSize({ width: 700, height: 700 });
    await expect(page.locator('#side-edge')).toBeHidden();
    // watch every frame while the sidebar folds and unfolds
    const maxOff = await page.evaluate(async () => {
      const g = globalThis as any;
      let max = 0;
      const look = () => {
        for (const t of g.eval('tiles')) max = Math.max(max, Math.abs(t.off || 0), Math.abs(t.ov || 0));
      };
      g.eval('setCollapsed(true)');
      for (let i = 0; i < 40; i++) await new Promise((r) => requestAnimationFrame(() => (look(), r(null))));
      g.eval('setCollapsed(false)');
      for (let i = 0; i < 40; i++) await new Promise((r) => requestAnimationFrame(() => (look(), r(null))));
      return max;
    });
    expect(maxOff).toBe(0);
    expect(consoleErrors).toEqual([]);
  });

  test('windows follow the moving edge on their own springs and settle where they were on the board', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await page.waitForTimeout(600);
    const before = await read<number[]>(page, 'tiles.map(t=>Math.round(t.x))');
    await clickBoard(page);
    await page.keyboard.press('Control+b');
    // while the sidebar folds, the windows lag behind the board's edge
    await expect.poll(() => read<boolean>(page, 'tiles.some(t=>Math.abs(t.off||0)>1)'), { timeout: 2_000, intervals: [16, 16, 32] }).toBe(true);
    expect(await settledWidth(page)).toBe(92);
    expect(await read<boolean>(page, 'tiles.every(t=>!t.off&&!t.ov)')).toBe(true);
    // board coordinates unchanged (the board grew), and each window drawn exactly there
    expect(await read<number[]>(page, 'tiles.map(t=>Math.round(t.x))')).toEqual(before);
    const drift = await read<number>(
      page,
      "(b=>Math.max(...tiles.map(t=>Math.abs(t.el.getBoundingClientRect().left-(b.left+t.x-board.scrollLeft)))))(document.querySelector('#board').getBoundingClientRect())",
    );
    expect(drift).toBeLessThan(1);
    expect(consoleErrors).toEqual([]);
  });

  test('a chip and a project row show their git changes; a file opens its diff', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    const gp = page.locator('#gpop');
    // open sidebar: a project card's changes pill
    await page.locator('#deck-list .pcard.repo', { hasText: 'nebula-app' }).locator('.chg-pill').hover();
    await expect(gp).toHaveClass(/\bon\b/);
    await expect(gp.locator('.g-head b')).toHaveText('nebula-app');
    await expect(gp.locator('.g-sync')).toContainText('2 ahead');
    const n = await read<number>(page, "repoChanges([...REPOS.values()].find(r=>baseName(r.top)==='nebula-app')).length");
    await expect(gp.locator('.g-sec')).toHaveText(`${n} changed file${n > 1 ? 's' : ''}`);
    await hoverAway(page);
    await expect(gp).not.toHaveClass(/\bon\b/);
    // folded: a chip, then slide to the next one
    // orbit-api only trails its remote: it gets a chip once a window is open in it
    await read(page, "createTerm({cwd:rootPath+FS.sep+'orbit-api',x:80,y:80})");
    await page.locator('#side-btn').click();
    await settledWidth(page);
    await page.locator('#rail-chips .chip', { hasText: 'OA' }).hover();
    await expect(gp).toHaveClass(/\bon\b/);
    await expect(gp.locator('.g-head b')).toHaveText('orbit-api');
    await expect(gp.locator('.g-sync')).toContainText('3 behind');
    await page.locator('#rail-chips .chip', { hasText: 'NA' }).hover();
    await expect(gp.locator('.g-head b')).toHaveText('nebula-app');
    await expect(gp).toHaveClass(/\bon\b/);
    // a file: its side-by-side diff
    const file = gp.locator('.g-row').first();
    const name = (await file.locator('.nm').textContent())!;
    await file.click();
    await expect(page.locator('.peek.on')).toBeVisible();
    await expect(page.locator('.peek.on .peek-head b')).toHaveText(name);
    await expect(page.locator('.peek.on .seg button[aria-pressed=true]')).toHaveText('Diff');
    await expect(page.locator('.peek.on .sbs')).toBeVisible();
    await expect(gp).not.toHaveClass(/\bon\b/);
    expect(consoleErrors).toEqual([]);
  });

  test('the Claude zone lists teams, sessions of Claude and Codex, and folders; search, Escape, resume', async ({ preview }) => {
    const { page, consoleErrors } = preview;
    await expect(page.locator('section.tile')).toHaveCount(3);
    await smallWindows(page);
    const cp = page.locator('#cpop');
    await page.locator('#claude-drop').click();
    await expect(cp).toHaveClass(/\bon\b/);
    await expect(cp.locator('.cp-h[data-k=s]')).toHaveText('Recent sessions');
    await expect(cp.locator('.cp-row[data-k=s]')).toHaveCount(6);
    await expect(cp.locator('.cp-row[data-k=s] .cp-ai[aria-label=Codex]')).toHaveCount(1);
    // a team is one card on top, and Enter still means the newest session
    await expect(cp.locator('.cp-h').first()).toHaveText('Teams');
    await expect(cp.locator('.cp-team')).toHaveCount(1);
    await expect(cp.locator('.cp-team')).toContainText('Move the settings to their own page');
    await expect(cp.locator('.cp-team .cp-sub')).toHaveText('pixel-notes, goal met4 tasks');
    await expect(cp.locator('.cp-row.act')).toHaveAttribute('data-k', 's');
    await expect(cp.locator('input')).toBeFocused();
    await typeText(page, 'orbit');
    await expect(cp.locator('.cp-row:not([hidden])')).toHaveCount(3);
    await typeText(page, 'zzz');
    await expect(cp.locator('.cp-empty')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cp).not.toHaveClass(/\bon\b/);
    // from the rail's Claude button: the first session resumes in a new Claude window
    await page.locator('#side-btn').click();
    await settledWidth(page);
    await page.locator('#rail-claude').click();
    await expect(cp).toHaveClass(/\bon\b/);
    const id = await read<string>(page, 'cpData.sessions[0].id');
    const before = await page.locator('section.tile').count();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(page.locator('section.tile')).toHaveCount(before + 1);
    expect(await read(page, "tiles.filter(t=>t.kind==='agent').at(-1).agentCmd")).toBe(`claude --resume ${id}`);
    // the demo agent says which session it resumed
    const prompt = await read<string>(page, 'cpData.sessions[0].prompt');
    await expect.poll(() => termText(page, "tiles.filter(t=>t.kind==='agent').at(-1)")).toContain(`Resumed: ${prompt}`);
    await expect(cp).not.toHaveClass(/\bon\b/);
    // a Codex session opens in Codex, and once: the second click shows its window
    for (let i = 0; i < 2; i++) {
      await page.locator('#rail-claude').click();
      await cp.locator('.cp-row[data-k=s]', { has: page.locator('.cp-ai[aria-label=Codex]') }).click();
      await expect(cp).not.toHaveClass(/\bon\b/);
      await expect(page.locator('section.tile')).toHaveCount(before + 2);
    }
    expect(await read(page, "tiles.filter(t=>t.ai==='codex').map(t=>t.sid===cpData.sessions.find(s=>s.agent==='codex').id)")).toEqual([true]);
    // a team that is over: its orchestrator's session
    await page.locator('#rail-claude').click();
    await cp.locator('.cp-team').click();
    await expect(page.locator('section.tile')).toHaveCount(before + 3);
    expect(await read(page, "tiles.filter(t=>t.kind==='agent').at(-1).agentCmd===`claude --resume ${cpData.teams[0].id}`")).toBe(true);
    await expect(cp).not.toHaveClass(/\bon\b/);
    // a folder starts plain claude there
    await page.locator('#rail-claude').click();
    await cp.locator('.cp-row[data-k=f]').first().click();
    await expect(page.locator('section.tile')).toHaveCount(before + 4);
    expect(await read(page, "tiles.filter(t=>t.kind==='agent').at(-1).agentCmd")).toBe('claude');
    await expect(cp).not.toHaveClass(/\bon\b/);
    // outside click closes
    await page.locator('#rail-claude').click();
    await expect(cp).toHaveClass(/\bon\b/);
    await clickBoard(page);
    await expect(cp).not.toHaveClass(/\bon\b/);
    expect(consoleErrors).toEqual([]);
  });
});

// ---------------------------------------------------------------- app

const SESSION_A = '0f1e2d3c-4b5a-4968-8776-a1b2c3d4e5f6';
const SESSION_B = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

/** A fake Claude Code folder in the sandbox: two sessions (alpha, beta) and one with no folder. */
function writeClaudeFixture(sandbox: string) {
  const dir = path.join(sandbox, '.claude', 'projects', 'sandbox-project');
  fs.mkdirSync(dir, { recursive: true });
  const alpha = path.join(sandbox, 'alpha'),
    beta = path.join(sandbox, 'beta');
  const user = (cwd: string | null, content: unknown) =>
    JSON.stringify({ type: 'user', ...(cwd ? { cwd } : {}), sessionId: 'x', message: { role: 'user', content } });
  const asst = (cwd: string) => JSON.stringify({ type: 'assistant', cwd, message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } });
  const put = (id: string, lines: string[], ageS: number) => {
    const p = path.join(dir, id + '.jsonl');
    fs.writeFileSync(p, lines.join('\n') + '\n');
    const t = new Date(Date.now() - ageS * 1000);
    fs.utimesSync(p, t, t);
  };
  put(
    SESSION_A,
    [
      JSON.stringify({ type: 'summary', summary: 'old' }),
      user(alpha, '<command-name>/clear</command-name>'),
      user(alpha, [{ type: 'tool_result', tool_use_id: 't', content: 'out' }]),
      user(alpha, 'rail e2e: fix the alpha readme'),
      asst(alpha),
      user(alpha, 'and one more'),
      asst(alpha),
    ],
    60,
  );
  put(SESSION_B, [user(beta, [{ type: 'text', text: 'beta session prompt' }]), asst(beta)], 3 * 3600);
  put('11111111-2222-4333-8444-555555555555', [user(null, 'no folder here')], 10);
  return { alpha, beta };
}

const CODEX_ID = '01a2b7c4-3d5e-7f60-8a1b-2c3d4e5f6a7b';
const TEAM_ID = '01a2b7c4-3d5e-7f60-8a1b-2c3d4e5f6a7c';

/** Codex's folder in the sandbox: a session (beta), and a team (alpha) of an orchestrator and a builder. */
function writeCodexFixture(sandbox: string) {
  const dir = path.join(sandbox, '.codex', 'sessions', '2026', '12', '24');
  fs.mkdirSync(dir, { recursive: true });
  const say = (role: string, text: string) => ({ type: 'response_item', payload: { type: 'message', role, content: [{ type: 'input_text', text }] } });
  const put = (id: string, cwd: string, ageS: number, lines: object[]) => {
    const p = path.join(dir, `rollout-${id}.jsonl`);
    const meta = { type: 'session_meta', payload: { id, cwd: path.join(sandbox, cwd), source: 'cli' } };
    fs.writeFileSync(p, [meta, ...lines].map((l) => JSON.stringify(l) + '\n').join(''));
    const t = new Date(Date.now() - ageS * 1000);
    fs.utimesSync(p, t, t);
  };
  put(CODEX_ID, 'beta', 4 * 3600, [say('user', '# AGENTS.md instructions'), say('user', 'codex e2e: rate limits'), say('assistant', 'ok')]);
  put(TEAM_ID, 'alpha', 5 * 3600, [
    say('user', 'You are the orchestrator of a team of AI agents, inside Nova. You own the plan.'),
    { type: 'event_msg', payload: { item: { result: { content: [{ type: 'text', text: 'The goal, from the user:\n\nteam e2e: a new site\n\nAt most 3 builders work at the same time.' }] } } } },
  ]);
  put(TEAM_ID.replace(/c$/, 'd'), 'alpha', 5 * 3600, [say('user', 'You are a builder in a team of AI agents, inside Nova. You work in your own copy.')]);
}

test.describe.configure({ mode: 'serial' });

test.describe('rail of projects (app)', { tag: ['@app', '@rail'] }, () => {
  test('resize, reset and the remembered width', async ({ app }) => {
    const { page } = app;
    await expect(page.locator('#deck-list .pcard.repo')).toHaveCount(2, { timeout: 20_000 });
    expect(await settledWidth(page)).toBe(250);
    await dragEdge(page, 120);
    expect(await settledWidth(page)).toBe(370);
    await dragEdge(page, 200);
    expect(await settledWidth(page)).toBe(420);
    await dragEdge(page, -300);
    expect(await settledWidth(page)).toBe(220);
    await page.locator('#side-edge').dblclick();
    expect(await settledWidth(page)).toBe(250);
    await dragEdge(page, 40);
    expect(await settledWidth(page)).toBe(290);
    await page.reload({ waitUntil: 'load' });
    await expect(page.locator('#deck-list .pcard.repo')).toHaveCount(2, { timeout: 20_000 });
    expect(await settledWidth(page)).toBe(290);
    await page.locator('#side-edge').dblclick();
    expect(await settledWidth(page)).toBe(250);
    expect(app.consoleErrors).toEqual([]);
  });

  test('Ctrl+B folds only when a terminal does not have the keys', async ({ app }) => {
    const { page } = app;
    await expect(page.locator('section.tile .xterm')).toHaveCount(1, { timeout: 20_000 });
    await clickTerm(page, 'section.tile .xterm-screen');
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(400);
    expect(await collapsed(page)).toBe(false);
    // the rename field keeps it too
    const notes = page.locator('#deck-list .pcard', { hasText: 'notes' });
    await notes.focus();
    await page.keyboard.press('F2');
    await expect(page.locator('#deck-list .row .ren')).toBeFocused();
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(300);
    expect(await collapsed(page)).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.locator('#deck-list .row .ren')).toHaveCount(0);
    await clickBoard(page);
    await page.keyboard.press('Control+b');
    expect(await settledWidth(page)).toBe(92);
    await expect(page.locator('#rail')).toBeVisible();
    await page.keyboard.press('Control+b');
    expect(await settledWidth(page)).toBe(250);
    expect(app.consoleErrors).toEqual([]);
  });

  test('chips and the changes popover follow the sandbox git state', async ({ app, sandbox }) => {
    const { page } = app;
    const alpha = path.join(sandbox, 'alpha');
    await expect(page.locator(cardChg(alpha))).toHaveText('2 chg', { timeout: 20_000 });
    // open sidebar: the project card's changes pill
    const gp = page.locator('#gpop');
    await page.locator(cardChg(alpha)).hover();
    await expect(gp).toHaveClass(/\bon\b/);
    await expect(gp.locator('.g-head b')).toHaveText('alpha');
    await hoverAway(page);
    await expect(gp).not.toHaveClass(/\bon\b/);
    // folded: one card per project in use (beta is clean, so it needs a window)
    await expect(page.locator('#rail-chips .chip')).toHaveCount(1);
    await read(page, `createTerm({cwd:${JSON.stringify(path.join(sandbox, 'beta'))},x:60,y:60})`);
    await page.locator('#side-btn').click();
    await settledWidth(page);
    const chips = page.locator('#rail-chips .chip');
    await expect(chips.locator('.rm')).toHaveText(['BE', 'AL']);
    // the one with a window comes first (the user, 2027-01-02)
    await expect(chips.locator('.rn')).toHaveText(['beta', 'alpha']);
    const beta = chips.nth(0),
      changed = chips.nth(1);
    // the line: alpha's changed files (no window is in it), beta's one window
    await expect(chips.locator('.rs .rt')).toHaveText(['1 open', '2 changed']);
    await expect(changed).toHaveAttribute('aria-label', 'alpha, 2 changed');
    await expect(beta).toHaveAttribute('aria-label', 'beta, 1 open');
    // the mark for changes, the orange dot before the line, is on alpha only
    await expect(chips.locator('.rs')).toHaveClass(['rs idle', 'rs chg']);
    const orange = await page.evaluate(() => {
      const p = document.body.appendChild(document.createElement('i'));
      p.style.background = 'var(--orange)';
      const c = getComputedStyle(p).backgroundColor;
      p.remove();
      return c;
    });
    const marks = chips.locator('.rs > i');
    await expect(marks).toHaveCount(2);
    await expect(marks.nth(1)).toBeVisible();
    await expect(marks.nth(1)).toHaveCSS('background-color', orange);
    await expect(marks.nth(0)).not.toHaveCSS('background-color', orange);
    // alpha: 1 modified + 1 untracked, on main, no remote
    await changed.hover();
    await expect(gp).toHaveClass(/\bon\b/);
    await expect(gp.locator('.g-head b')).toHaveText('alpha');
    await expect(gp.locator('.g-head .br')).toHaveText('main');
    await expect(gp.locator('.g-sync')).toHaveText('No remote branch');
    await expect(gp.locator('.g-sec')).toHaveText('2 changed files');
    await expect(gp.locator('.g-row .nm')).toHaveText(['README.md', 'notes.txt']);
    await expect(gp.locator('.g-row .st')).toHaveText(['M', '?']);
    // beta: clean, with its last commit
    await beta.hover();
    await expect(gp.locator('.g-head b')).toHaveText('beta');
    await expect(gp.locator('.g-clean b')).toHaveText('No changes');
    await expect(gp.locator('.g-clean .cm')).toContainText('first commit');
    await expect(gp.locator('.g-clean .tm')).toContainText('Last commit');
    // back to alpha, open the README diff
    await changed.hover();
    await expect(gp.locator('.g-head b')).toHaveText('alpha');
    await gp.locator('.g-row', { hasText: 'README.md' }).click();
    await expect(page.locator('.peek.on .peek-head b')).toHaveText('README.md');
    await expect(page.locator('.peek.on .seg button[aria-pressed=true]')).toHaveText('Diff');
    await expect(page.locator('.peek.on .sbs')).toContainText('A test project, changed.');
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek.on')).toHaveCount(0);
    await expect(page.locator('.peek-scrim')).toHaveCount(0);
    // resting on the empty rail never peeks; a chip click does
    await restOnRail(page);
    await chipPeek(page, 0);
    await expect.poll(() => read<string>(page, "DECK.view+':'+baseName(DECK.top||'')")).toBe('drawer:beta');
    await hoverAway(page);
    await expect(page.locator('#rpeek')).not.toHaveClass(/\bon\b/);
    await page.locator('#rail-show').click();
    expect(await settledWidth(page)).toBe(250);
    await sideCards(page);
    expect(app.consoleErrors).toEqual([]);
  });

  test('the Claude popover lists teams and sessions from the Claude and Codex folders and resumes one', async ({ app, sandbox }) => {
    const { page } = app;
    const { alpha, beta } = writeClaudeFixture(sandbox);
    writeCodexFixture(sandbox);
    // the window opens with `claude --resume <id>`; recorded here instead of running claude
    await read(page, "(window.__agentCmds=[],(()=>{const real=makeAgent;makeAgent=(c,co,r,sh,cmd)=>{window.__agentCmds.push([c,cmd]);return makeSession(c,co,r,sh);};})())");
    const cp = page.locator('#cpop');
    await page.locator('#claude-drop').click();
    await expect(cp).toHaveClass(/\bon\b/);
    await expect(cp.locator('.cp-row[data-k=s]')).toHaveCount(3);
    await expect(cp.locator('.cp-row[data-k=s] .pr')).toHaveText(['rail e2e: fix the alpha readme', 'beta session prompt', 'codex e2e: rate limits']);
    await expect(cp.locator('.cp-row[data-k=s] b')).toHaveText(['alpha', 'beta', 'beta']);
    await expect(cp.locator('.cp-row[data-k=s] .n')).toHaveText(['4 messages', '2 messages', '2 messages']);
    // the team is one card with its goal, and its builder's session is not listed
    await expect(cp.locator('.cp-team b')).toHaveText(['team e2e: a new site']);
    await expect(cp.locator('.cp-row[data-k=f] b')).toHaveText(['alpha', 'beta']);
    // search
    await typeText(page, 'beta');
    await expect(cp.locator('.cp-row:not([hidden])')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(cp).not.toHaveClass(/\bon\b/);
    // resume the alpha session
    await page.locator('#claude-drop').click();
    await cp.locator('.cp-row[data-k=s]').first().click();
    await expect.poll(() => read<string[][]>(page, 'window.__agentCmds')).toEqual([[alpha, `claude --resume ${SESSION_A}`]]);
    const t = await read<{ cwd: string; cmd: string }>(page, "(t=>({cwd:t.cwd,cmd:t.agentCmd}))(tiles.filter(t=>t.kind==='agent').at(-1))");
    expect(t).toEqual({ cwd: alpha, cmd: `claude --resume ${SESSION_A}` });
    await expect(cp).not.toHaveClass(/\bon\b/);
    // a recent folder starts claude there
    await page.locator('#claude-drop').click();
    await cp.locator('.cp-row[data-k=f]', { hasText: 'beta' }).click();
    await expect.poll(() => read<string[][]>(page, 'window.__agentCmds.at(-1)')).toEqual([beta, 'claude']);
    // the log has counts, never the prompts
    const logs = () => logFiles(sandboxLogs(sandbox)).map((f) => fs.readFileSync(f, 'utf8')).join('');
    await expect.poll(logs).toContain('recent sessions');
    expect(logs()).not.toContain('fix the alpha readme');
    expect(logs()).not.toContain('beta session prompt');
    expect(logs()).not.toContain('codex e2e');
    expect(logs()).not.toContain('team e2e');
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('the Claude folder in sandbox mode', { tag: ['@app', '@rail'] }, () => {
  test('NOVA_E2E_CLAUDE_HOME points the Claude popover at another folder', async () => {
    const root = makeSandbox();
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-claude-home-'));
    const dir = path.join(home, 'projects', 'elsewhere');
    fs.mkdirSync(dir, { recursive: true });
    const id = 'abcdef01-2345-4678-89ab-cdef01234567';
    const cwd = path.join(root, 'beta');
    fs.writeFileSync(
      path.join(dir, id + '.jsonl'),
      [
        JSON.stringify({ type: 'user', cwd, message: { role: 'user', content: 'from the other claude home' } }),
        JSON.stringify({ type: 'assistant', cwd, message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } }),
      ].join('\n') + '\n',
    );
    // what the sandbox's own .claude folder holds is not shown when the variable is set
    writeClaudeFixture(root);
    const { app, stop } = await launchApp(root, { NOVA_E2E_CLAUDE_HOME: home });
    try {
      const { page } = app;
      await expect(page.locator('#deck-list .pcard.repo')).toHaveCount(2, { timeout: 20_000 });
      await page.locator('#claude-drop').click();
      const cp = page.locator('#cpop');
      await expect(cp).toHaveClass(/\bon\b/);
      await expect(cp.locator('.cp-row[data-k=s] .pr')).toHaveText(['from the other claude home']);
      expect(await read<string>(page, 'cpData.sessions[0].id')).toBe(id);
      expect(app.consoleErrors).toEqual([]);
    } finally {
      await stop();
      await removeSandbox(root);
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
