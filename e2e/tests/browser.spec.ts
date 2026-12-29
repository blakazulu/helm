import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';

/**
 * The inner browser (round 91 D, parts 326 and 327, browser.rs). A website is drawn by Windows over Nova's page, so
 * the app's tests ask what Nova told it (BR.sent) and read websites through browser_act, never through the DOM.
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const ready = (page: Page) => expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI'), { timeout: 30_000 }).toBe(true);
const shown = (page: Page) => js<boolean>(page, 'JSON.parse(BR.sent).show');

/** A small site; `localhost` and `127.0.0.1` are two sites of it. */
async function site() {
  const srv = http.createServer((q, r) => {
    r.setHeader('content-type', 'text/html');
    r.end(`<title>Page ${q.url}</title>${q.url === '/blue' ? '<body style="background:#0000ff">' : ''}<h1>Welcome</h1><label>Email <input id=em></label>
      <button onclick="o.textContent='hello '+em.value">Sign in</button><p id=o></p>
      <a target=_blank href="/two">two</a> <a href="http://localhost:${(srv.address() as AddressInfo).port}/other">other</a>
      <div style="height:0;overflow:hidden"><a href="/m1">shut menu</a></div><div style="opacity:0"><a href="/m2">faded menu</a></div><div hidden="until-found"><a href="/m3">folded part</a></div>
      <span style="position:relative"><input type=checkbox role=button aria-label="52 languages" style="position:absolute;inset:0;opacity:0">52 languages</span>
      <input type=radio id=dark style="position:absolute;width:1px;height:1px;opacity:0"><label for=dark>Dark</label>
      <label>Secret <input type=password></label><div style="height:3000px"></div><a href="/low">far below</a><p>the last words</p>`);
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
      await expect.poll(() => js<boolean>(page, '!!side.br')).toBe(false); // it has slid in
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
      test('slides in from the right and out again, as the sidebar does; with Reduce effects it is there and gone at once', async ({ preview: { page: demo } }) => {
        await ready(demo);
        const at = () => js<[boolean, number, number]>(demo, '[!!side.br,BR.el.offsetWidth,BR.stage.offsetWidth]');
        const [moving, w0, inner] = await js<[boolean, number, number]>(demo, 'brOpen(true),[!!side.br,BR.el.offsetWidth,BR.stage.offsetWidth]');
        // it starts from nothing, its contents already at full width
        expect([moving, w0]).toEqual([true, 0]);
        expect(inner).toBeGreaterThan(300);
        await expect.poll(async () => (await at())[0]).toBe(false);
        expect((await at())[1]).toBe(inner);
        expect(await js(demo, 'brOpen(false),[!!side.br,app.classList.contains("br-on")]')).toEqual([true, true]);
        await expect(demo.locator('.brw')).toBeHidden();
        // an arrow key on its edge while it still slides: it stands at its width at once, and that changes
        await js(demo, 'brOpen(true),BR.edge.focus(),1');
        await demo.keyboard.press('ArrowRight');
        expect(await js(demo, '[!!side.br,BR.el.offsetWidth]')).toEqual([false, inner - 24]);
        await js(demo, 'brOpen(false),1');
        await expect(demo.locator('.brw')).toBeHidden();
        expect(await js(demo, `document.documentElement.classList.add('lite'),brOpen(true),brOpen(false),[!!side.br,app.classList.contains('br-on')]`)).toEqual([false, false]);
      });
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

  test('Nova AI opens a page and closes the panel, also when she wraps the call in itself', { tag: '@nova' }, async ({ preview: { page: demo } }) => {
    await ready(demo);
    const run = (tool: string, args: object) => js<{ ok?: boolean; error?: string }>(demo, `novaRunTool(${JSON.stringify(tool)},${JSON.stringify(args)})`);
    const url = async (args: object) => {
      expect(await run('nova_tool', { tool: 'browser', args: JSON.stringify(args) })).toMatchObject({ ok: true });
      return js<string>(demo, 'BR.cur.url');
    };
    // what comes after ? and # never leaves with her
    expect(await url({ url: 'localhost:5173/login?token=1#x' })).toBe('http://localhost:5173/login');
    expect(await url({ tool: 'browser', args: JSON.stringify({ url: 'https://github.com' }) })).toBe('https://github.com/');
    expect(await url({ tool: 'browser', url: 'https://example.com/a' })).toBe('https://example.com/a');
    // details asked for with the address in the same call: it opens; with no arguments it only explains
    expect(await run('nova_tool', { tool: 'browser', details: true, args: JSON.stringify({ url: 'https://example.com/b' }) })).toMatchObject({ ok: true });
    expect(await js(demo, 'BR.cur.url')).toBe('https://example.com/b');
    expect(await run('nova_tool', { tool: 'browser', details: true, args: JSON.stringify({ tool: 'browser' }) })).toHaveProperty('parameters');
    expect((await run('nova_tool', { tool: 'browser', args: JSON.stringify({ url: 'https://me:pw@example.com' }) })).error).toBeTruthy();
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
      await js(page, `desktop.nova.browserAct(BR.cur.id,'${s.url}',{what:'read'}).then(()=>desktop.nova.browserAct(BR.cur.id,'${s.url}',{what:'click',n:3})).then(()=>1)`);
      await expect(page.locator('.br-t')).toHaveCount(2);
      await expect(page.locator('.br-t.on')).toContainText('Page /two');
      await page.click('#tb-web');
      await expect.poll(() => shown(page)).toBe(false);
      // opened again, the website comes once the panel stands still, exactly over its place
      await expect(page.locator('.brw')).toBeHidden();
      await page.click('#tb-web');
      await expect.poll(() => shown(page)).toBe(true);
      expect(await js(page, `(()=>{const r=BR.stage.getBoundingClientRect(),d=devicePixelRatio;return !side.br&&JSON.parse(BR.sent).x===Math.round(r.left*d);})()`)).toBe(true);
      // closed for the next test, which shares this app
      await page.click('#tb-web');
      await expect(page.locator('.brw')).toBeHidden();
    } finally {
      s.close();
    }
  });

  test('a tab switched to shows its page, also while something of Nova\'s lies over the panel', async ({ app }) => {
    const { page } = app;
    const s = await site();
    /** the picture that stands in for the page: the color at its middle, or none */
    const pic = () => js<string>(page, `(async()=>{const i=BR.el.querySelector('.br-pic');if(i.hidden||!i.src)return 'none';await i.decode().catch(()=>{});
      const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.drawImage(i,i.naturalWidth/2,i.naturalHeight*.9,1,1,0,0,1,1);const [r,g,b]=x.getImageData(0,0,1,1).data;return b>200&&r<60&&g<60?'blue':r>200&&g>200?'white':[r,g,b].join();})()`);
    const seen = () => js(page, '(()=>{const s=JSON.parse(BR.sent);return [s.show,s.id===BR.cur.id];})()');
    const tab = (n: number) => page.locator('.br-t button[role=tab]').nth(n);
    const menu = "openMenu(innerWidth-420,200,{title:'x',noShells:true,groups:[{title:'',items:[['a','One','#fff',()=>{}]]}]});1";
    try {
      await ready(page);
      // the tests before this one share the app and leave their tabs
      await js(page, '[...BR.tabs].forEach(brClose);1');
      await js(page, `brTo('${s.url}/one');1`);
      await expect(page.locator('.br-t.on')).toContainText('Page /one');
      await js(page, `brNew('${s.url}/blue');1`);
      await expect(page.locator('.br-t.on')).toContainText('Page /blue');
      // there and back, with nothing over the panel, and by way of an empty tab
      for (const n of [0, 1, 0]) {
        await tab(n).click();
        await expect.poll(seen).toEqual([true, true]);
      }
      await page.locator('[data-br=new]').click();
      await expect(page.locator('.br-new')).toBeVisible();
      await tab(0).click();
      await expect.poll(seen).toEqual([true, true]);
      await expect(page.locator('.br-new')).toBeHidden();
      // a menu lies over it: each tab switched to has its own picture there
      await js(page, menu);
      await expect.poll(pic).toBe('white');
      await js(page, 'brShow(BR.tabs[1]);1');
      await expect.poll(pic).toBe('blue');
      await js(page, 'brShow(BR.tabs[0]);1');
      await expect.poll(pic).toBe('white');
      // an empty tab has none, and the way back has one again
      await js(page, 'brShow(BR.tabs[2]);1');
      await expect.poll(pic).toBe('none');
      await js(page, 'brShow(BR.tabs[1]);1');
      await expect.poll(pic).toBe('blue');
      expect(await js(page, 'JSON.parse(BR.sent).show')).toBe(false);
      await js(page, 'closeMenu();1');
      await expect.poll(seen).toEqual([true, true]);
      await expect.poll(pic).toBe('none');
      // a page that takes long to give its picture still gives it
      await js(page, "window.__shot=desktop.nova.browserShot;desktop.nova.browserShot=id=>new Promise(r=>setTimeout(r,700)).then(()=>__shot(id));1");
      await js(page, menu);
      await expect.poll(pic).toBe('blue');
      await js(page, 'desktop.nova.browserShot=__shot;closeMenu();1');
      await expect.poll(seen).toEqual([true, true]);
      await js(page, '[...BR.tabs].forEach(brClose);1');
      await expect(page.locator('.brw')).toBeHidden();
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
      const whole = (await answer(1)).text;
      expect(whole).toContain('[1] field Email');
      // the whole page: what a site draws itself is there, what is shut away is not
      expect(whole).toMatch(/button 52 languages \(off\)/);
      expect(whole).toMatch(/radio Dark \(off\)/);
      expect(whole).toMatch(/link far below \(scroll\)/);
      expect(whole).toContain('the last words');
      expect(whole).not.toMatch(/link (shut|faded|folded)/);
      const steps = page.locator('.tile .br-steps li');
      await expect(steps).toHaveText([/Open 127\.0\.0\.1:\d+\/login/]);
      await expect(steps.first()).toHaveClass('done');
      await expect(page.locator('.br-drive')).toContainText('Claude is using this page');
      expect(await js(page, '!!__a.brFull')).toBe(true);

      ask(2, 'browser_type', { n: 1, text: 'sam' });
      await answer(2);
      ask(3, 'browser_click', { n: 2 });
      // a step gives what shows, and says there is more
      const part = (await answer(3)).text;
      expect(part).toContain('hello sam');
      expect(part).toContain('only what shows on the screen (1 more items are off it)');
      expect(part).not.toMatch(/far below|the last words/);
      const n = (name: string) => Number(whole.match(new RegExp('\\[(\\d+)\\] \\S+ ' + name))![1]);
      ask(31, 'browser_click', { n: n('Dark') });
      expect((await answer(31)).text).toContain('radio Dark (on)');
      ask(32, 'browser_type', { n: n('Secret'), text: 'hunter2' });
      await answer(32);
      await expect(steps).toHaveText([/Open/, 'Type "sam" in Email', 'Click Sign in', 'Click Dark', 'Fill in Secret'].map((x) => (typeof x === 'string' ? new RegExp(x + '$') : x)));
      ask(40, 'browser_look', {});
      expect((await answer(40)).image?.length).toBeGreaterThan(1000);

      await page.locator('.br-drive button').click();
      ask(50, 'browser_read', {});
      await page.waitForTimeout(700);
      expect(fs.existsSync(file(50))).toBe(false);
      await page.locator('.br-drive button').click();
      const back = await answer(50);
      expect(back.error, back.text).toBe(false);

      // a link to another site: its text stays unread until the user says yes
      ask(60, 'browser_click', { n: 4 });
      await expect(card).toContainText('localhost');
      await card.locator('[data-bk=no]').click();
      const no = await answer(60);
      expect(no.error).toBe(true);
      expect(no.text).not.toContain('Welcome');

      // closed while it works: the windows come back and the globe says so
      await page.click('#tb-web');
      await expect(page.locator('#tb-web')).toHaveClass(/busy/);
      expect(await js(page, '[!!__a.brFull,!!__a.saved]')).toEqual([false, false]);
      // the last step was refused; the list goes when the agent is done
      await expect(steps.last()).toHaveClass('done');
      await js(page, 'brEnd(__a),1');
      await expect(page.locator('.br-steps')).toHaveCount(0);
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

/** The made-up run of a team with several builders, held while both builders work; free: "Work without asking me for permission" */
async function team(page: Page, free: boolean) {
  await js(page, `(TT_DEMO_MS=150,document.querySelector('.banner')?.remove(),[...tiles].forEach(t=>closeTile(t)),
    teamStart(DEMO_TOP+'/pixel-notes','A login that holds',{manager:'claude',builder:'claude',reviewer:'claude'},0,'',null,{free:${free},lim:{builders:2,reviewers:1,all:6}}).then(()=>1))`);
  // the step that opens them still comes to its end, which is when both have written something. The one after that does not come
  await expect.poll(() => js<boolean>(page, "TT.agents.filter(a=>a.role==='builder'&&a.t).length===2&&!!(TT_DEMO_MS=1e9)"), { timeout: 20_000, intervals: [50] }).toBe(true);
  await expect.poll(() => js<boolean>(page, "TT.agents.filter(a=>a.role==='builder').every(a=>a.t?.ttQuiet)")).toBe(true);
  await js(page, '(clearTimeout(TT.dt),1)');
  // what each call of an agent gets; the demo has no program that reads it
  await js(page, "(globalThis.__say=tmSay,globalThis.__got=[],globalThis.__b=TT.agents.find(a=>a.id==='b1'),tmSay=(t,x,bad)=>{if(t.tmHold)__got.push([x,!!bad]);return __say(t,x,bad);},1)");
}
const wants = (page: Page, url: string) => js(page, `(__b.t.tmHold={n:900+__got.length,tool:'browser_open'},brCall(__b.t,'browser_open',{url:${JSON.stringify(url)}}),1)`);
const got = (page: Page) => js<[string, boolean][]>(page, '__got');
const teamOff = async (page: Page) => {
  await js(page, 'Promise.resolve(TT&&ttClose()).then(()=>(globalThis.__say&&(tmSay=__say),TT_DEMO_MS=3200,1))');
  await expect(page.locator('.tmg')).toHaveCount(0);
};

test.describe('A team with several builders in the browser (demo)', { tag: ['@demo', '@browser', '@agents'] }, () => {
  test('the team asks about a website in its popup, nothing is in the hidden window, and only a real click answers', async ({ preview: { page } }) => {
    try {
      await team(page, false);
      await wants(page, 'https://nebula.example/start');
      const need = page.locator('.tt-need'), ask = page.locator('.tt-over .tt-ask');
      await expect(need).toContainText("It wants to use https://nebula.example in Nova's browser.");
      await expect(need).toContainText('Builder 1 waits for you.');
      await expect(page.locator('.br-ask')).toHaveCount(0);
      expect(await js(page, '[__b.t.mz,BR.open]')).toEqual([true, false]);
      await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
      await need.click();
      await expect(ask.locator('[data-g=tta]')).toHaveText([/Yes$/, /Always on this site$/, /No$/]);
      await expect(ask.locator('.tt-own')).toHaveCount(0);
      await page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
      // a script's click is no answer
      await js(page, "(document.querySelector('.tt-over [data-g=tta]').click(),1)");
      await expect(ask).toBeVisible();
      expect(await got(page)).toEqual([]);
      await ask.locator('[data-g=tta][data-i="0"]').click();
      await expect.poll(async () => (await got(page)).map(([x, bad]) => [x.startsWith('Page:'), bad])).toEqual([[true, false]]);
      await expect(page.locator('.tt-over')).toBeHidden();
      await expect(need).toBeHidden();
      // it leaves: its tab goes with it
      expect(await js(page, 'BR.tabs.length')).toBe(1);
      await js(page, "(ttLeave(__b),1)");
      expect(await js(page, 'BR.tabs.length')).toBe(0);
    } finally {
      await teamOff(page);
    }
  });

  test('a team that works without asking opens a website at once, and this PC is never asked about', async ({ preview: { page } }) => {
    for (const [free, url] of [[true, 'https://nebula.example/start'], [false, 'http://localhost:5173/']] as const)
      try {
        await team(page, free);
        await wants(page, url);
        await expect.poll(async () => (await got(page)).map(([, bad]) => bad)).toEqual([false]);
        expect(await js(page, "[TMR.calls(TT).filter(c=>c.kind==='site').length,document.querySelectorAll('.br-ask').length,BR.tabs.length]")).toEqual([0, 0, 1]);
      } finally {
        await teamOff(page);
      }
  });
});

test.describe('A team with several builders in the browser (app)', { tag: ['@app', '@browser', '@agents'] }, () => {
  for (const free of [false, true])
    test(free ? 'a team that works without asking opens a website at once' : 'the team asks about a website in its popup, and a real Yes opens it', async ({ app, sandbox }) => {
      const { page } = app, s = await site();
      // 127.0.0.2 is this PC too, but not one of the names that never take a question
      const other = s.url.replace('127.0.0.1', '127.0.0.2'), dir = path.join(sandbox, 'web-team-' + free);
      try {
        await ready(page);
        // what the start of the app finds would take the place of what is set below
        await expect.poll(() => js<boolean>(page, '!!AIC.info'), { timeout: 30_000 }).toBe(true);
        // the pages that earlier tests left open are not the team's
        await js(page, '([...BR.tabs].forEach(t=>brClose(t)),1)');
        expect(await js(page, 'BR.tabs.length')).toBe(0);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'a.txt'), 'a one\n');
        const git = (...a: string[]) => execFileSync('git', a, { cwd: dir });
        git('init', '--quiet', '--initial-branch=main');
        for (const [k, v] of [['user.name', 'Nova E2E'], ['user.email', 'e2e@nova.invalid'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) git('config', k, v);
        git('add', '-A');
        git('commit', '--quiet', '--no-verify', '-m', 'first');
        // the windows start no real program, and what the PC has free decides nothing
        await js(page, "(globalThis.__k=[aiLook,AIC.info,aiCmd,desktop.nova.teamMem],desktop.nova.teamMem=async l=>({free:21*2**30,used:l.map(()=>0)}),aiLook=async()=>{},AIC.info={claude:{path:'claude',onPath:true},codex:{path:''},open:{path:''}},aiCmd=()=>'echo x',1)");
        await js(page, `teamStart(${JSON.stringify(dir)},'Try the page',{manager:'claude',builder:'claude',reviewer:'claude'},0,'',null,{free:${free},lim:{builders:1,reviewers:1,all:3}}).then(()=>1)`);
        const calls = await js<string>(page, 'CK.dir');
        let n = 0;
        /** a call of an agent, as nova.exe --team-tool writes it; gives the file its answer comes in */
        const ask = async (id: string, tool: string, args: object) => {
          await expect.poll(() => js<boolean>(page, `!!TT.agents.find(a=>a.id==='${id}')?.t`), { timeout: 60_000 }).toBe(true);
          const [w, key] = await js<string[]>(page, `(t=>[t.aid,t.tmKey])(TT.agents.find(a=>a.id==='${id}').t)`), f = path.join(calls, `${w}.${++n}.ask`);
          fs.writeFileSync(f + '.tmp', JSON.stringify({ id: w, key, n, tool, args }));
          fs.renameSync(f + '.tmp', f);
          return path.join(calls, `${w}.${n}.ans`);
        };
        const answer = async (f: string) => {
          await expect.poll(() => fs.existsSync(f), { timeout: 60_000 }).toBe(true);
          return JSON.parse(fs.readFileSync(f, 'utf8')) as { text: string; error: boolean };
        };
        const plan = await answer(await ask('o', 'set_plan', { goal_facts: '', tasks: [{ id: '1', title: 'Task 1', task: 'Do part 1', files: ['a.txt'], needs: [] }] }));
        expect(plan.error, plan.text).toBeFalsy();
        const out = await ask('b1', 'browser_open', { url: other + '/start' });
        if (!free) {
          const need = page.locator('.tt-need'), yes = page.locator('.tt-over .tt-ask [data-g=tta][data-i="0"]'), wait = async () => page.waitForTimeout(await js<number>(page, 'TT_TWICE+100'));
          await expect(need).toContainText(`It wants to use ${other} in Nova's browser.`);
          await expect(page.locator('.br-ask')).toHaveCount(0);
          await wait();
          await need.click();
          await expect(yes).toBeVisible();
          await wait();
          await js(page, "(document.querySelector('.tt-over .tt-ask [data-g=tta]').click(),1)");
          await expect(yes).toBeVisible();
          expect(fs.existsSync(out)).toBe(false);
          await yes.click();
        }
        const page1 = await answer(out);
        expect(page1.error, page1.text).toBeFalsy();
        expect(page1.text).toContain('Welcome');
        expect(await js(page, "[TMR.calls(TT).filter(c=>c.kind==='site').length,document.querySelectorAll('.br-ask').length,BR.tabs.length]")).toEqual([0, 0, 1]);
      } finally {
        // the replaced start line never outlives the test
        await js(page, 'Promise.resolve(TT&&ttClose()).then(()=>(globalThis.__k&&([aiLook,AIC.info,aiCmd,desktop.nova.teamMem]=__k),1))');
        s.close();
      }
      // the closed team took its page along
      await expect.poll(() => js(page, 'BR.tabs.length')).toBe(0);
    });
});
