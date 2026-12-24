import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/*
 * Web links a program prints (OSC 8) open in the browser with no confirm(); right-click in a terminal copies the
 * selection, else pastes; the sidebar menu has Show in File Explorer; programs (.exe ...) get no preview.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const termIdx = (page: Page) => js<number>(page, "(()=>{const t=createTerm({cwd:rootPath,x:60,y:70,w:700,h:400,link:front,type:null});return tiles.indexOf(t);})()");
const rightClick = (page: Page, i: number) =>
  js(page, `tiles[${i}].el.querySelector('.term').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}))`);

test.describe('terminal extras (demo)', { tag: ['@demo', '@terminal', '@sidebar'] }, () => {
  test('a web link opens in the browser from its popup, without a dialog; only http and https', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.term)"), { timeout: 20_000 }).toBe(true);
    const i = await termIdx(page);
    await js(page, "window.__open=[];window.__conf=0;window.open=(u)=>{window.__open.push(u);return null;};window.confirm=()=>{window.__conf++;return true;}");
    await js(page, `tiles[${i}].term.options.linkHandler.activate(new MouseEvent('click'),'https://example.com/a')`);
    await page.locator('.lk-pop [data-w=ext]').click();
    await js(page, `tiles[${i}].term.options.linkHandler.activate(new MouseEvent('click'),'javascript:alert(1)')`);
    await expect(page.locator('.lk-pop')).toHaveCount(0);
    expect(await js<string[]>(page, 'window.__open')).toEqual(['https://example.com/a']);
    expect(await js<number>(page, 'window.__conf')).toBe(0);
  });

  test('right-click copies the selection, else pastes the clipboard', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.term)"), { timeout: 20_000 }).toBe(true);
    const i = await termIdx(page);
    await js(page, `(()=>{window.__copied=[];window.__w=[];const c=navigator.clipboard;
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:x=>{window.__copied.push(x);return Promise.resolve();},readText:()=>Promise.resolve('pasted-e2e')}});
      const t=tiles[${i}];t.sess.write=d=>window.__w.push(d);})()`);
    // nothing selected: paste
    await rightClick(page, i);
    await expect.poll(() => js<string>(page, 'window.__w.join("")')).toContain('pasted-e2e');
    // something selected: copy, and nothing is pasted
    await js(page, `(()=>{const t=tiles[${i}];t.term.write(' copy-me-e2e ');})()`);
    await expect.poll(() => js<boolean>(page, `(()=>{const t=tiles[${i}];t.term.selectAll();return t.term.getSelection().includes('copy-me-e2e');})()`)).toBe(true);
    await js(page, 'window.__w=[]');
    await rightClick(page, i);
    await expect.poll(() => js<string>(page, 'window.__copied.join("")')).toContain('copy-me-e2e');
    expect(await js<boolean>(page, `tiles[${i}].term.hasSelection()`)).toBe(false);
    expect(await js<string>(page, 'window.__w.join("")')).not.toContain('pasted-e2e');
  });

  test('a program that reads the mouse gets the right-click; Helm does not paste as well', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.term)"), { timeout: 20_000 }).toBe(true);
    const i = await termIdx(page);
    await js(page, `(()=>{window.__w=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.resolve(),readText:()=>Promise.resolve('pasted-e2e')}});
      const t=tiles[${i}];t.sess.write=d=>window.__w.push(d);t.term.write('\x1b[?1000h');})()`);
    await expect.poll(() => js<string>(page, `tiles[${i}].term.modes.mouseTrackingMode`)).not.toBe('none');
    await rightClick(page, i);
    await page.waitForTimeout(300);
    expect(await js<string>(page, 'window.__w.join("")')).not.toContain('pasted-e2e');
  });

  test('the sidebar menu has Show in File Explorer for a folder and a file', async ({ preview }) => {
    const { page } = preview;
    const label = page.locator('.menu.on .mi .nm', { hasText: /^Show in File Explorer$/ });
    const folder = page.locator('#deck-list .pcard').first();
    await expect(folder).toBeVisible({ timeout: 20_000 });
    await folder.click({ button: 'right' });
    await expect(label).toHaveCount(1);
    await page.keyboard.press('Escape');
    // a file row (a loose file of the root, under the cards)
    await js(page, "document.querySelector('#deck-list .row.file').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:200,clientY:200}))");
    await expect(label).toHaveCount(1);
    await page.keyboard.press('Escape');
  });

  test('a program gets no preview, only a note', async ({ preview }) => {
    const { page } = preview;
    await expect.poll(() => js<boolean>(page, "typeof openPeek==='function'&&!!rootPath"), { timeout: 20_000 }).toBe(true);
    await js(page, "openPeek(rootPath+FS.sep+'setup.exe')");
    await expect(page.locator('.toast', { hasText: 'has no preview' })).toBeVisible();
    expect(await js<boolean>(page, '!!peek')).toBe(false);
  });
});

test.describe('terminal web links (app)', { tag: ['@app', '@terminal'] }, () => {
  test('open_link takes http and https only', async ({ app }) => {
    const { page } = app;
    await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
    expect(await js(page, "desktop.helm.openLink('https://example.com/x').then(()=>'ok',e=>String(e))")).toBe('ok');
    expect(await js(page, "desktop.helm.openLink('file:///C:/Windows/notepad.exe').then(()=>'ok',e=>String(e))")).toContain('only opens http');
    expect(app.consoleErrors).toEqual([]);
  });
});
