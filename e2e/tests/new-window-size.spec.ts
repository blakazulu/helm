import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * New windows open at the user's sizes in board px: a terminal and a Claude window 1024 x 768, every file window (code,
 * Markdown, a preview such as CSV) 1280 x 1024. On a board smaller than that a window takes the board's size there and
 * stays inside it. The peek overlay is 1280 x 1024 too, inside its margins.
 */

type World = 'app' | 'demo';
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Body = (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];

async function ready(page: Page, w: World) {
  await expect
    .poll(() => js<boolean>(page, "REAL_READY===IN_TAURI&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')"), { timeout: 30_000 })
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

bodies.push(['a new terminal and Claude window open at 1024 x 768, file windows and the peek at 1280 x 1024 (board-capped)', async (page, errors, w, sandbox) => {
  await ready(page, w);
  // docked, new windows end at the dock's top (boardH)
  const size = await js<{ w: number; h: number }>(page, '({w:board.clientWidth,h:boardH()})');
  const cap = (a: number, b: number) => ({ w: Math.min(a, size.w), h: Math.min(b, size.h) });
  const tw = cap(1024, 768), fw = cap(1280, 1024);

  const term = await box(page, 'newTerm()');
  expect(term).toMatchObject({ w: tw.w, h: tw.h, ow: tw.w, oh: tw.h });
  const agent = await box(page, 'openAgent(rootPath)');
  expect(agent).toMatchObject({ w: tw.w, h: tw.h, ow: tw.w, oh: tw.h });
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
  expect(await box(page, `openFileTile(${JSON.stringify(text)})`)).toMatchObject({ w: fw.w, h: fw.h, ow: fw.w, oh: fw.h });
  expect(await box(page, `openFileTile(${JSON.stringify(md)})`)).toMatchObject({ w: fw.w, h: fw.h, ow: fw.w, oh: fw.h });
  let csv: string;
  if (w === 'app') {
    csv = path.join(sandbox!, 'notes', 'people.csv');
    fs.writeFileSync(csv, 'name,age\nAda,36\n');
  } else csv = await js<string>(page, "(r=>{FILES[r]='name,age\\nAda,36\\n';ORIG[r]=FILES[r];return dfull(r);})(NP+'people.csv')");
  expect(await js<string>(page, `pvKind(${JSON.stringify(csv)})`)).toBe('csv');
  expect(await box(page, `openFileTile(${JSON.stringify(csv)})`)).toMatchObject({ w: fw.w, h: fw.h, ow: fw.w, oh: fw.h });

  // the peek: 1280 x 1024, inside a 24 px side margin and 120 px of height kept for the bar
  await js(page, `openPeek(${JSON.stringify(text)})`);
  const pk = await js<{ w: number; h: number; pw: number; ph: number }>(page, "(e=>({w:e.offsetWidth,h:e.offsetHeight,pw:e.offsetParent.clientWidth,ph:e.offsetParent.clientHeight}))(document.querySelector('.peek'))");
  expect(pk.w).toBe(Math.min(1280, pk.pw - 48));
  expect(pk.h).toBe(Math.min(1024, pk.ph - 120));
  expect(errors).toEqual([]);
}]);

bodies.push(['on a small board a new window takes the board size and stays inside it', async (page, errors, w) => {
  await ready(page, w);
  await js(page, "board.style.inset='0 auto auto 0';board.style.width='560px';board.style.height='420px';");
  try {
    await expect.poll(() => js<string>(page, "board.clientWidth+'x'+board.clientHeight")).toBe('560x420');
    for (const expr of ['newTerm()', 'openAgent(rootPath)']) {
      const b = await box(page, expr);
      // docked, the room above the dock
      const h = 420 - (await js<number>(page, 'hubReserve()'));
      expect(b, expr).toMatchObject({ w: 560, h, ow: 560, oh: h, x: 0, y: 0 });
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
