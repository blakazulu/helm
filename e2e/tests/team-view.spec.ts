import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The tree of a team with several builders (round 95 A, part 3244) in the demo, which plays a made-up run (ttDemo): its rows, the
 * question over it, the one window beside it, the narrow and the folded group, and the end. What the rows and questions say is
 * decided in TMR (e2e/team-rules.test.mjs). The same view with the real engine: team-tree.spec.ts.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const row = (page: Page, name: string) => page.locator('.tt-tree .ag').filter({ has: page.locator('b', { hasText: name }) });

/** the run up to builder 2's question; answered, it goes on to the end */
async function toQuestion(page: Page) {
  await js(page, `(TT_DEMO_MS=150,document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),
    teamStart(DEMO_TOP+'/pixel-notes','A login that holds',{manager:'claude',builder:'claude',reviewer:'claude'},0,'',null,{lim:{builders:2,reviewers:1,all:6}}).then(()=>1))`);
  await expect(page.locator('.tt-ask')).toHaveCount(1, { timeout: 20_000 });
  await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
}
const over = async (page: Page) => {
  await js(page, 'Promise.resolve(TT&&ttClose()).then(()=>(TT_DEMO_MS=3200,1))');
  await expect(page.locator('.tmg')).toHaveCount(0);
};

test.describe('The tree of a team (demo)', { tag: ['@demo', '@agents', '@board'] }, () => {
  test('a run: the tree, a question that is answered once, and the end', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const g = page.locator('.tmg.ttg'), ask = page.locator('.tt-ask');
      await expect(g).toHaveClass(/\bneed\b/);
      await expect(ask).toContainText('Builder 2 waits for you. Should the history be a table or a timeline?');
      await expect(ask.getByRole('button')).toHaveText(['A table', 'A timeline', 'Write an answer']);
      await expect(row(page, 'Builder 2').locator('.st')).toHaveText('Waits for you');
      // the one who asks is beside the tree by itself; the user picks another one, and the one window changes
      const shown = () => js<string>(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).map(a=>a.id).join()');
      await expect.poll(shown).toBe('o,b2');
      await row(page, 'Builder 1').click();
      await expect.poll(shown).not.toContain('b2');
      await expect(row(page, 'Builder 1')).toHaveAttribute('aria-pressed', 'true');
      // a click made by a script answers nothing; a double click answers once
      await ask.getByRole('button', { name: 'A table' }).evaluate((b) => (b as HTMLElement).click());
      await expect(ask).toHaveCount(1);
      await ask.getByRole('button', { name: 'A table' }).dblclick();
      await expect(ask).toHaveCount(0);
      await expect(g).toHaveClass(/\bmet\b/, { timeout: 20_000 });
      await expect(g.locator('.tm-num')).toHaveText('Goal reached, 2 of 2 tasks merged');
      await expect(row(page, 'Result')).toHaveAttribute('aria-pressed', 'true');
      await expect(g.locator('.tm-read')).toContainText('not committed');
      await expect(g.locator('.tm-acts button')).toHaveText(['See changes', 'Fold']);
    } finally {
      await over(page);
    }
  });

  test('with the keyboard, in the user\'s own words', async ({ preview }) => {
    const { page } = preview;
    try {
      await toQuestion(page);
      const own = page.locator('.tt-ask [data-g=own]'), field = page.locator('.tt-own');
      await own.focus();
      await page.keyboard.press('Enter');
      await expect(field).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(field).toBeHidden();
      await expect(own).toBeFocused();
      await page.keyboard.press('Enter');
      await page.keyboard.type('A table, newest first');
      await page.keyboard.press('Enter');
      await expect(page.locator('.tt-ask')).toHaveCount(0);
      // the keys go to the chosen row, and from there into its window
      await expect(row(page, 'Builder 2')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect.poll(() => js(page, "document.activeElement.closest('.tile')===TT.agents.find(a=>a.id==='b2').t.el")).toBe(true);
    } finally {
      await over(page);
    }
  });

  test('narrow, folded and light: everything stays in reach', async ({ preview }) => {
    const { page } = preview;
    const size = page.viewportSize()!;
    try {
      await toQuestion(page);
      // a folded group keeps its question
      await page.locator('.tm-acts [data-g=fold]').click();
      await expect(page.locator('.tm-acts button')).toHaveText(['Stop', 'Open']);
      await expect(page.locator('.tt-ask')).toBeVisible();
      await expect(page.locator('.tt-tree')).toBeHidden();
      await page.locator('.tm-acts [data-g=fold]').click();
      await expect(page.locator('.tt-tree')).toBeVisible();
      // too narrow for three: the orchestrator is a row, and nothing is outside the board
      await page.setViewportSize({ width: 640, height: 900 });
      await expect(row(page, 'Orchestrator')).toBeVisible();
      await expect.poll(() => js(page, '(r=>r.x>=0&&r.x+r.w<=board.clientWidth)(teamRect())')).toBe(true);
      await expect.poll(() => js(page, 'TT.agents.filter(a=>a.t&&!a.t.mz).length')).toBe(1);
      // each word on its ground, light too
      await js(page, "(SET.mode='light',applySettings(),1)");
      const dark = await row(page, 'Builder 2').locator('b').evaluate((e) => getComputedStyle(e).color.match(/[\d.]+/g)!.slice(0, 3).map(Number).every((n) => n < 90));
      expect(dark).toBe(true);
    } finally {
      await js(page, "(SET.mode='dark',applySettings(),1)");
      await page.setViewportSize(size);
      await over(page);
    }
  });
});
