import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The inner browser (round 91 D, parts 326 and 327, browser.rs). A website is drawn by Windows over Helm's page, so
 * the app's tests ask what Helm told it (BR.sent) and read websites through browser_act, never through the DOM.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const ready = (page: Page) => expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
const shown = (page: Page) => js<boolean>(page, 'JSON.parse(BR.sent).show');

/** A small site; `localhost` and `127.0.0.1` are two sites of it. */
async function site() {
  const srv = http.createServer((q, r) => {
    r.setHeader('content-type', 'text/html');
    r.end(`<title>Page ${q.url}</title><h1>Welcome</h1><label>Email <input id=em></label>
      <button onclick="o.textContent='hello '+em.value">Sign in</button><p id=o></p>
      <a target=_blank href="/two">two</a> <a href="http://localhost:${(srv.address() as AddressInfo).port}/other">other</a>`);
  });
  srv.listen(0);
  await new Promise((r) => srv.once('listening', r));
  return { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, close: () => srv.close() };
}

for (const w of ['app', 'demo'] as const)
  test.describe(`The browser panel (${w})`, { tag: [`@${w}`, '@browser'] }, () => {
    const flow = async (page: Page, globe: string) => {
      await ready(page);
      await page.click(globe);
      await expect(page.locator('.brw')).toBeVisible();
      await expect(page.locator('.br-url')).toBeFocused();
      // the panel takes its room from the board, and the edge changes its width
      const w0 = await page.locator('.brw').evaluate((e) => (e as HTMLElement).offsetWidth);
      await page.locator('.br-edge').focus();
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => page.locator('.brw').evaluate((e) => (e as HTMLElement).offsetWidth)).toBeLessThan(w0);
      await page.keyboard.press('Control+Shift+F7');
      await expect(page.locator('.brw')).toBeHidden();
    };
    if (w === 'app') test('opens from the globe and the keys, and changes its width', async ({ app }) => flow(app.page, '#tb-web'));
    else {
      test('opens from the globe and the keys, and changes its width', async ({ preview }) => flow(preview.page, '#web-btn'));
      test('Point asks what should change at the picked place', async ({ preview: { page: demo } }) => {
        await ready(demo);
        await js(demo, "brTo('http://localhost:5173/login');1");
        await expect(demo.locator('.br-t.on')).toContainText('Nebula');
        await demo.locator('.br-pt').click();
        await js(demo, "document.querySelector('.br-demo').shadowRoot.querySelector('.go').click();1");
        await expect(demo.locator('.br-note')).toContainText('Sign in');
        await demo.keyboard.press('Escape');
        await expect(demo.locator('.br-note')).toHaveCount(0);
      });
    }
  });

test.describe('What the address field takes (demo)', { tag: ['@demo', '@browser'] }, () => {
  test('addresses and words to search for', async ({ preview: { page: demo } }) => {
    const to = (s: string) => js<string>(demo, `brWants(${JSON.stringify(s)})`);
    expect(await to('localhost:5173/a')).toBe('http://localhost:5173/a');
    expect(await to('github.com')).toBe('https://github.com');
    expect(await to('https://a.b/c?d')).toBe('https://a.b/c?d');
    expect(await to('how to center a div')).toContain('google.com/search?q=how%20to');
    expect(await to('node.js 24')).toContain('google.com/search');
    expect(await to('file:///c:/x')).toContain('google.com/search');
    expect(await to('  ')).toBe('');
  });

  test('Nova opens a page and closes the panel, also when she wraps the call in itself', { tag: '@nova' }, async ({ preview: { page: demo } }) => {
    await ready(demo);
    const run = (tool: string, args: object) => js<{ ok?: boolean; error?: string }>(demo, `novaRunTool(${JSON.stringify(tool)},${JSON.stringify(args)})`);
    const url = async (args: object) => {
      expect(await run('helm_tool', { tool: 'browser', args: JSON.stringify(args) })).toMatchObject({ ok: true });
      return js<string>(demo, 'BR.cur.url');
    };
    // what comes after ? and # never leaves with her
    expect(await url({ url: 'localhost:5173/login?token=1#x' })).toBe('http://localhost:5173/login');
    expect(await url({ tool: 'browser', args: JSON.stringify({ url: 'https://github.com' }) })).toBe('https://github.com/');
    expect(await url({ tool: 'browser', url: 'https://example.com/a' })).toBe('https://example.com/a');
    // details asked for with the address in the same call: it opens; with no arguments it only explains
    expect(await run('helm_tool', { tool: 'browser', details: true, args: JSON.stringify({ url: 'https://example.com/b' }) })).toMatchObject({ ok: true });
    expect(await js(demo, 'BR.cur.url')).toBe('https://example.com/b');
    expect(await run('helm_tool', { tool: 'browser', details: true, args: JSON.stringify({ tool: 'browser' }) })).toHaveProperty('parameters');
    expect((await run('helm_tool', { tool: 'browser', args: JSON.stringify({ url: 'https://me:pw@example.com' }) })).error).toBeTruthy();
    expect(await run('close_panel', { what: 'browser' })).toMatchObject({ ok: true });
    expect(await js(demo, 'BR.open')).toBe(false);
  });
});

test.describe('Websites in the browser panel (app)', { tag: ['@app', '@browser'] }, () => {
  test('a website shows, steps aside for a menu, and is gone when the panel closes', async ({ app }) => {
    const { page } = app;
    const s = await site();
    try {
      await ready(page);
      await js(page, `brTo('${s.url}/one');1`);
      await expect(page.locator('.br-t.on')).toContainText('Page /one');
      await expect.poll(() => shown(page)).toBe(true);
      // a new tab starts with an empty address
      await page.locator('.br-url').click();
      await page.keyboard.press('Control+t');
      await expect(page.locator('.br-url')).toHaveValue('');
      await page.keyboard.press('Control+w');
      await expect.poll(() => shown(page)).toBe(true);
      await js(page, "openMenu(innerWidth-420,200,{title:'x',noShells:true,groups:[{title:'',items:[['a','One','#fff',()=>{}]]}]});1");
      await expect.poll(() => shown(page)).toBe(false);
      await expect(page.locator('.br-pic')).toBeVisible();
      await js(page, 'closeMenu();1');
      await expect.poll(() => shown(page)).toBe(true);
      // a link to a new window is a tab
      await js(page, `desktop.helm.browserAct(BR.cur.id,'${s.url}',{what:'read'}).then(()=>desktop.helm.browserAct(BR.cur.id,'${s.url}',{what:'click',n:3})).then(()=>1)`);
      await expect(page.locator('.br-t')).toHaveCount(2);
      await expect(page.locator('.br-t.on')).toContainText('Page /two');
      await page.click('#tb-web');
      await expect.poll(() => shown(page)).toBe(false);
    } finally {
      s.close();
    }
  });

  test('an agent asks for each site, works beside its window, waits while the user has the page', async ({ app, sandbox }) => {
    const { page } = app;
    const s = await site();
    try {
      await ready(page);
      const ai = path.join(sandbox, 'ai');
      fs.mkdirSync(ai, { recursive: true });
      fs.writeFileSync(path.join(ai, 'claude.cmd'), '@echo fake-claude %*\r\n');
      await js(page, 'aiLook().then(()=>1)');
      await js(page, "aiOpen('claude',rootPath).then(t=>{window.__a=t;return 1})");
      const [dir, id, key] = await js<string[]>(page, '[CK.dir,__a.aid,__a.tmKey]');
      const ask = (n: number, tool: string, args: object) => {
        const f = path.join(dir, `${id}.${n}.ask`);
        fs.writeFileSync(f + '.tmp', JSON.stringify({ id, key, n, tool, args }));
        fs.renameSync(f + '.tmp', f);
      };
      const file = (n: number) => path.join(dir, `${id}.${n}.ans`);
      const answer = async (n: number) => {
        await expect.poll(() => fs.existsSync(file(n)), { timeout: 15_000 }).toBe(true);
        return JSON.parse(fs.readFileSync(file(n), 'utf8')) as { text: string; error: boolean; image?: string };
      };
      const card = page.locator('.br-ask');

      ask(1, 'browser_open', { url: s.url + '/login' });
      await expect(card).toContainText('Let Claude use the browser on 127.0.0.1');
      // only the user's own click answers
      await js(page, "document.querySelector('.br-ask [data-bk=yes]').click();1");
      await expect(card).toHaveCount(1);
      expect(await js(page, 'BR.open')).toBe(false);
      await card.locator('[data-bk=yes]').click();
      expect((await answer(1)).text).toContain('[1] field Email');
      await expect(page.locator('.br-drive')).toContainText('Claude is using this page');
      expect(await js(page, '!!__a.brFull')).toBe(true);

      ask(2, 'browser_type', { n: 1, text: 'sam' });
      await answer(2);
      ask(3, 'browser_click', { n: 2 });
      expect((await answer(3)).text).toContain('hello sam');
      ask(4, 'browser_look', {});
      expect((await answer(4)).image?.length).toBeGreaterThan(1000);

      await page.locator('.br-drive button').click();
      ask(5, 'browser_read', {});
      await page.waitForTimeout(700);
      expect(fs.existsSync(file(5))).toBe(false);
      await page.locator('.br-drive button').click();
      expect((await answer(5)).error).toBe(false);

      // a link to another site: its text stays unread until the user says yes
      ask(6, 'browser_click', { n: 4 });
      await expect(card).toContainText('localhost');
      await card.locator('[data-bk=no]').click();
      const no = await answer(6);
      expect(no.error).toBe(true);
      expect(no.text).not.toContain('Welcome');

      // closed while it works: the windows come back and the globe says so
      await page.click('#tb-web');
      await expect(page.locator('#tb-web')).toHaveClass(/busy/);
      expect(await js(page, '[!!__a.brFull,!!__a.saved]')).toEqual([false, false]);
      await expect.poll(() => shown(page)).toBe(false);
    } finally {
      s.close();
    }
  });

  test('windows stay where they are while the user types in another one, and a pop-up stays with the agent', async ({ app, sandbox }) => {
    const { page } = app;
    const s = await site();
    try {
      await ready(page);
      const ai = path.join(sandbox, 'ai');
      fs.mkdirSync(ai, { recursive: true });
      fs.writeFileSync(path.join(ai, 'claude.cmd'), '@echo fake-claude %*\r\n');
      await js(page, 'aiLook().then(()=>1)');
      await js(page, "aiOpen('claude',rootPath).then(t=>{window.__a=t;t.brOk=new Set(['" + s.url + "']);return 1})");
      await js(page, "window.__b=createTerm({cwd:rootPath,x:40,y:60,w:420,h:260});1");
      await js(page, '__b.term.focus();1');
      await page.keyboard.type('echo');
      const box = () => js<number[]>(page, '[__a.x,__a.y,__a.w,__a.h].map(Math.round)');
      const was = await box();
      const call = (tool: string, args: object) => js<string>(page, `new Promise(r=>{const o=tmSay;tmSay=(t,x)=>{tmSay=o;t.tmHold=null;r(x)};__a.tmHold={n:++__n};brCall(__a,${JSON.stringify(tool)},${JSON.stringify(args)})})`);
      await js(page, 'window.__n=900;1');
      expect(await call('browser_open', { url: s.url + '/one' })).toContain('Welcome');
      expect(await js(page, '[BR.open,!!__a.brFull]')).toEqual([true, false]);
      expect(await box()).toEqual(was);
      await call('browser_click', { n: 3 });
      await expect.poll(() => js(page, '__a.brTab.url')).toContain('/two');
      expect(await js(page, '__a.br.tab===__a.brTab&&__a.brTab.by===__a')).toBe(true);
      expect(await call('browser_read', {})).toContain('Page /two');
    } finally {
      s.close();
    }
  });
});
