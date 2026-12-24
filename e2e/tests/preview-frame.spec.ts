import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { launchApp, type HelmApp } from '../fixtures/app';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * The preview window's frame keeps its clicks and keys to itself. A click into it still brings its window to the
 * front, and Ctrl+Tab still works with the keys inside it (the app, where a mockup runs its scripts).
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const inFrame = (page: Page) => js<boolean>(page, `document.activeElement?.tagName==='IFRAME'`);
const isFront = (page: Page) => js<boolean>(page, `front===svPreviews()[0]`);

/* the preview on the left, a terminal beside it that does not cover it */
async function apart(page: Page) {
  await js(page, `(()=>{const p=svPreviews()[0],t=tiles.find(t=>t.kind==='term'),W=board.clientWidth;
    for(const [w,x,wide] of [[p,8,Math.round(W*.6)],[t,Math.round(W*.6)+16,Math.round(W*.4)-24]]){
      w.x=x;w.y=8;w.w=wide;w.h=420;w.el.style.width=wide+'px';w.el.style.height='420px';place(w);}
    bringToFront(t);t.term.focus();})()`);
}
const clickFrame = async (page: Page) => {
  // while the window still opens, its middle can be a mockup's thumbnail: click once the frame is there and holds still
  let last = '', at = [0, 0];
  await expect
    .poll(async () => {
      const m = await js<number[] | null>(page, `(()=>{const f=svPreviews()[0].el.querySelector('.wv-frame iframe'),r=f?.getBoundingClientRect(),x=r&&r.left+r.width/2,y=r&&r.top+r.height/2;return f&&document.elementFromPoint(x,y)===f?[x,y]:null})()`);
      const still = !!m && last === String(m);
      last = String(m);
      if (m) at = m;
      return still;
    })
    .toBe(true);
  await page.mouse.click(at[0], at[1]);
};
async function clickBringsFront(page: Page) {
  await apart(page);
  expect(await isFront(page)).toBe(false);
  await clickFrame(page);
  await expect.poll(() => isFront(page)).toBe(true);
  // another window comes to the front: the focus leaves the frame, so the next click into it counts again
  await js(page, `bringToFront(tiles.find(t=>t.kind==='term'))`);
  expect(await inFrame(page)).toBe(false);
  await clickFrame(page);
  await expect.poll(() => isFront(page)).toBe(true);
}

test.describe('the preview frame in the demo', { tag: ['@demo', '@devservers'] }, () => {
  test('a click into the mockup brings its window to the front', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js(page, `REPOS.size`), { timeout: 15_000 }).toBe(5);
    await js(page, `(()=>{const t=openPreview({top:dfull('pixel-notes')});svPvMocks(t,null,true);})()`);
    await expect(page.locator('section.tile.k-preview iframe[name=helm-dev-preview]')).toHaveCount(1);
    await expect(page.locator('section.tile.k-preview .sv-mk')).toHaveCount(3);
    await clickBringsFront(page);
    expect(preview.consoleErrors).toEqual([]);
  });
});

test.describe('the preview frame in the app', { tag: ['@app', '@devservers'] }, () => {
  let root = '';
  let app: HelmApp;
  let stop: () => Promise<void>;

  test.beforeAll(async () => {
    root = makeSandbox();
    fs.mkdirSync(path.join(root, 'beta', 'mockups'));
    fs.writeFileSync(path.join(root, 'beta', 'mockups', 'v1.html'), '<!doctype html><title>v1</title><h1>Classic bar</h1>');
    ({ app, stop } = await launchApp(root));
    await expect.poll(() => js<number>(app.page, 'tiles.filter(t=>t.term).length'), { timeout: 30_000 }).toBeGreaterThan(0);
  });
  test.afterAll(async () => {
    await stop?.();
    if (root) await removeSandbox(root);
  });

  test('a click brings it to the front, and Ctrl+Tab works with the keys inside it', async () => {
    const { page } = app;
    await js(page, `(()=>{const t=openPreview({top:E2E_ROOT+'\\\\beta'});svPvMocks(t,null,true);})()`);
    await expect(page.frameLocator('section.tile.k-preview iframe[name=helm-dev-preview]').locator('h1')).toHaveText('Classic bar');
    await clickBringsFront(page);
    await expect.poll(() => inFrame(page)).toBe(true);
    await page.keyboard.press('Control+Tab');
    await expect.poll(() => isFront(page)).toBe(false);
    expect(await inFrame(page)).toBe(false);
  });
});
