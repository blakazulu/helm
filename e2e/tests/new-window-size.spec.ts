import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * New windows open at 800 x 600 board px: a terminal, a Claude window and a text file window (code, Markdown).
 * A preview (CSV, PDF, images, HTML...) keeps its wider 860 x 540. On a board smaller than that a new window takes the
 * board's size and stays inside it.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Body = (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];

async function ready(page: Page, w: World) {
  await expect
    .poll(() => js<boolean>(page, "REAL===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
    .toBe(true);
  // Claude windows run a plain shell in the app
  if (w === 'app') await js(page, 'makeAgent=(c,co,r,sh,cmd,res,env)=>makeSession(c,co,r,sh,env)');
}

/** A window's size (model and drawn) and place inside the board. */
const box = (page: Page, expr: string) =>
  js<{ w: number; h: number; ow: number; oh: number; x: number; y: number; bw: number; bh: number }>(
    page,
    `(t=>({w:t.w,h:t.h,ow:t.el.offsetWidth,oh:t.el.offsetHeight,x:Math.round(t.x),y:Math.round(t.y),bw:board.clientWidth,bh:board.clientHeight}))(${expr})`,
  );

bodies.push(['a new terminal, Claude window and text file window open at 800 x 600; a preview keeps 860 x 540', async (page, errors, w, sandbox) => {
  await ready(page, w);
  const size = await js<{ w: number; h: number }>(page, '({w:board.clientWidth,h:board.clientHeight})');
  expect(size.w, 'the board must fit 800 x 600 for this test').toBeGreaterThanOrEqual(860);
  expect(size.h, 'the board must fit 800 x 600 for this test').toBeGreaterThanOrEqual(650);

  const term = await box(page, 'newTerm()');
  expect(term).toMatchObject({ w: 800, h: 600, ow: 800, oh: 600 });
  const agent = await box(page, 'openAgent(rootPath)');
  expect(agent).toMatchObject({ w: 800, h: 600, ow: 800, oh: 600 });
  expect(await js<string>(page, 'front.kind')).toBe('agent');
  for (const b of [term, agent]) {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w).toBeLessThanOrEqual(b.bw);
    expect(b.y + b.h).toBeLessThanOrEqual(b.bh);
  }

  const text = w === 'app' ? path.join(sandbox!, 'alpha', 'src', 'app.js') : await js<string>(page, "dfull(Object.keys(FILES).find(k=>/\\.(js|ts|css)$/.test(k)))");
  const md = w === 'app' ? path.join(sandbox!, 'alpha', 'README.md') : await js<string>(page, "dfull(Object.keys(FILES).find(k=>k.endsWith('.md')))");
  expect(await js<boolean>(page, `!pvKind(${JSON.stringify(text)})`)).toBe(true);
  expect(await box(page, `openFileTile(${JSON.stringify(text)})`)).toMatchObject({ w: 800, h: 600, ow: 800, oh: 600 });
  expect(await box(page, `openFileTile(${JSON.stringify(md)})`)).toMatchObject({ w: 800, h: 600, ow: 800, oh: 600 });
  let csv: string;
  if (w === 'app') {
    csv = path.join(sandbox!, 'notes', 'people.csv');
    fs.writeFileSync(csv, 'name,age\nAda,36\n');
  } else csv = await js<string>(page, "(r=>{FILES[r]='name,age\\nAda,36\\n';ORIG[r]=FILES[r];return dfull(r);})(NP+'people.csv')");
  expect(await js<string>(page, `pvKind(${JSON.stringify(csv)})`)).toBe('csv');
  expect(await box(page, `openFileTile(${JSON.stringify(csv)})`)).toMatchObject({ w: 860, h: 540, ow: 860, oh: 540 });
  expect(errors).toEqual([]);
}]);

bodies.push(['on a small board a new window takes the board size and stays inside it', async (page, errors, w) => {
  await ready(page, w);
  await js(page, "board.style.inset='0 auto auto 0';board.style.width='560px';board.style.height='420px';");
  try {
    await expect.poll(() => js<string>(page, "board.clientWidth+'x'+board.clientHeight")).toBe('560x420');
    for (const expr of ['newTerm()', 'openAgent(rootPath)']) {
      const b = await box(page, expr);
      expect(b, expr).toMatchObject({ w: 560, h: 420, ow: 560, oh: 420, x: 0, y: 0 });
    }
  } finally {
    await js(page, "board.style.inset='';board.style.width='';board.style.height='';");
  }
  expect(errors).toEqual([]);
}]);

test.describe('new window size (app)', { tag: ['@app', '@windows'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));
});

test.describe('new window size (demo)', { tag: ['@demo', '@windows'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
});
