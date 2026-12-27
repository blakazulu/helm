import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The cockpit's button carries the word "Cockpit" (the user, 2026-12-13: "I didn't find it, I don't want just an icon, I
 * want a label next to it"): the icon and the label in the same pill look as Needs you, Running and Ship (font, size,
 * colour, height), the tooltip and the Ctrl+. hint stay, a click opens and closes the panel, and nothing in the top bar
 * (the app) or the bar of windows (the demo) overlaps at this width (1280 px).
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function body(page: Page, errors: string[], world: 'app' | 'demo') {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof NOVA==="object"&&NOVA.ready'), { timeout: 30_000 }).toBe(true);
  const pill = page.locator('.ck-pills .ck-pill[data-ck=panel]');
  await expect(pill).toBeVisible();
  // the label is the pill's own text (the count badge is a separate span), next to its icon
  expect(await js<string>(page, "[...document.querySelector('.ck-pill[data-ck=panel]').childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim()")).toBe('Cockpit');
  expect(await js<number>(page, "document.querySelectorAll('.ck-pill[data-ck=panel] > svg').length")).toBe(1);
  expect(await pill.getAttribute('data-tip')).toBe('Cockpit (Ctrl+.)');
  expect(await pill.getAttribute('aria-label')).toBe('Cockpit');
  // wider than an icon alone, and styled like the labelled pills beside it
  const look = (sel: string) =>
    js<{ fs: string; ff: string; h: number; col: string; w: number }>(
      page,
      `(()=>{const e=document.querySelector('${sel}'),c=getComputedStyle(e);return{fs:c.fontSize,ff:c.fontFamily,h:e.getBoundingClientRect().height,col:c.color,w:e.getBoundingClientRect().width}})()`,
    );
  const mine = await look('.ck-pill[data-ck=panel]');
  const run = await look('.ck-pill[data-ck=open-run]');
  expect(mine.w).toBeGreaterThan(60);
  // docked in the Nova AI hub with no room (the demo at this width), the other pills show their icon and number only, and
  // Cockpit keeps its word: its size is the size the others have with theirs
  const short = await js<boolean>(page, "strip.classList.contains('in-hub')&&strip.classList.contains('short')");
  if (short) expect(mine.fs).toBe(await js<string>(page, "(()=>{strip.classList.remove('short');const f=getComputedStyle(document.querySelector('.ck-pill[data-ck=open-run]')).fontSize;strip.classList.add('short');return f})()"));
  else expect(mine.fs).toBe(run.fs);
  expect(mine.ff).toBe(run.ff);
  expect(mine.col).toBe(run.col);
  expect(Math.abs(mine.h - run.h)).toBeLessThan(0.6);
  // a click on the label opens the panel, the panel's X closes it
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  expect(await js<boolean>(page, 'CK.panel')).toBe(true);
  // (the open panel may cover the button in the demo: its own X closes it)
  await page.locator('#ck-panel .ck-head [data-ck=panel]').click();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');
  expect(await js<boolean>(page, 'CK.panel')).toBe(false);
  // nothing overlaps: the app's top bar items in order, or the demo's bar of windows and its pills
  const boxes = await js<{ id: string; l: number; r: number; t: number; b: number }[]>(
    page,
    world === 'app'
      ? "['tb-brand','tb-admin','tb-sep','tb-set','tb-keys','tb-cc','ck-pills','nova-ai','tb-ctl'].map(id=>{const e=document.getElementById(id);if(!e||e.hidden)return null;const r=e.getBoundingClientRect();return r.width?{id,l:r.left,r:r.right,t:r.top,b:r.bottom}:null}).filter(Boolean)"
      : "[...document.querySelectorAll('.ck-pills .ck-pill')].map((e,i)=>{const r=e.getBoundingClientRect();return{id:'p'+i,l:r.left,r:r.right,t:r.top,b:r.bottom}})",
  );
  expect(boxes.length).toBeGreaterThan(world === 'app' ? 4 : 3);
  for (let i = 1; i < boxes.length; i++) expect(boxes[i].l, `${boxes[i - 1].id} then ${boxes[i].id}`).toBeGreaterThanOrEqual(boxes[i - 1].r - 0.5);
  const vw = await js<number>(page, 'innerWidth');
  for (const b of boxes) expect(b.r).toBeLessThanOrEqual(vw + 0.5);
  expect(errors).toEqual([]);
}

test.describe('the cockpit button has a label (app)', { tag: ['@app', '@cockpit'] }, () => {
  test('Cockpit next to its icon, like the other pills, and the top bar does not overlap', async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe('the cockpit button has a label (demo)', { tag: ['@demo', '@cockpit'] }, () => {
  test('Cockpit next to its icon, like the other pills, and the bar does not overlap', async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
