import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { launchApp } from '../fixtures/app';
import { sandboxData, sandboxLogs, logFiles } from '../fixtures/paths';
import { makeSandbox, removeSandbox } from '../fixtures/sandbox';

/**
 * A Claude session opened again comes back where its window last was, at its last size (page/: plcFor, plcNote,
 * plcSession). Kept by session id, so also after its window closed and after a restart. Sandbox mode skips the saved
 * terminal layout, but not this: it only acts when a session is opened again, and each sandbox starts with none.
 */
type Rect = { x: number; y: number; w: number; h: number };
type Win = Rect & { full: boolean };
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
const KEY = 'canvas-terminal-session-places';
const S0 = 'a3f9c2e1-5b7d-4c1a-9e3f-1d2b3c4d5e6f'; // the first two of demoClaude's sessions
const S1 = '9b17d0aa-2c4e-4f6a-8b1d-3e5f7a9c1b2d';

/** The newest open window that holds this session. */
const win = (id: string) => `tiles.filter(t=>t.sid===${JSON.stringify(id)}&&!t.el.classList.contains('closing')).at(-1)`;
const read = (page: Page, t: string) =>
  js<Win>(page, `(t=>({x:Math.round(t.x),y:Math.round(t.y),w:Math.round(t.w),h:Math.round(t.h),full:!!t.saved}))(${t})`);
/** Where a window is once no throw or layout moves it any more. */
async function settled(page: Page, t: string): Promise<Win> {
  await expect.poll(() => js(page, `!(${t}.fly>0)`)).toBe(true);
  return read(page, t);
}
/** What is kept for a session, with what still waits to be written. */
const kept = (page: Page, id: string) => js<Win | null>(page, `(plcFlush(),plcLoad().get(${JSON.stringify(id)})??null)`);
const close = async (page: Page, t: string) => {
  const n = await js<number>(page, 'tiles.length');
  await js(page, `(closeTile(${t}),1)`);
  await expect.poll(() => js(page, 'tiles.length')).toBe(n - 1);
};
/**
 * Presses a window's title bar or grip with the mouse and moves it by (dx, dy); (0, 0) only presses. It is held still
 * for longer than the 100 ms Helm looks back for a throw's speed, unless `thrown`.
 */
async function drag(page: Page, t: string, part: '.bar b' | '.grip', dx: number, dy: number, thrown = false) {
  const p = await js<{ x: number; y: number }>(page, `(r=>({x:r.left+r.width/2,y:r.top+r.height/2}))(${t}.el.querySelector('${part}').getBoundingClientRect())`);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  if (dx || dy) await page.mouse.move(p.x + dx, p.y + dy, { steps: 6 });
  if (!thrown) await page.waitForTimeout(150);
  await page.mouse.up();
}

test.describe("a Claude session's window comes back where it was (demo)", { tag: ['@demo', '@windows', '@rail'] }, () => {
  async function ready(page: Page) {
    await expect(page.locator('section.tile')).toHaveCount(3);
    await js(page, `(document.querySelector('.banner')?.remove(),1)`); // it lies over the title bars at the top
  }
  /** Opens a session from the Claude popover, as a user does. */
  async function open(page: Page, id: string) {
    const n = await page.locator('section.tile').count();
    await expect(page.locator('#cpop')).not.toHaveClass(/\bon\b/);
    await page.locator('#claude-drop').click();
    await expect(page.locator('#cpop')).toHaveClass(/\bon\b/);
    await page.locator(`#cpop .cp-row[data-k=s][data-tip$="${id}"]`).click();
    await expect(page.locator('section.tile')).toHaveCount(n + 1);
    return win(id);
  }

  test('moved and resized by the mouse, closed, Helm started again: each session is back in its own place', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    const a = await open(page, S0);
    await drag(page, a, '.grip', -420, -330);
    await drag(page, a, '.bar b', 260, 240);
    const was0 = await settled(page, a);
    expect(was0.x).toBeGreaterThan(0);
    const b = await open(page, S1);
    await drag(page, b, '.grip', -600, -420);
    await drag(page, b, '.bar b', 30, 40, true);
    const was1 = await settled(page, b);
    expect([was1.w, was1.h]).not.toEqual([was0.w, was0.h]);
    await close(page, a);
    await close(page, b);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    // nothing opens by itself, and the order they open in does not matter
    expect(await js(page, `tiles.filter(t=>t.sid).length`)).toBe(0);
    expect(await read(page, await open(page, S1))).toEqual(was1);
    expect(await read(page, await open(page, S0))).toEqual(was0);
    // a layout moves windows too: where it puts this one is its place, even when it closes on the way there
    await js(page, `(arrange('grid'),layEnd(),closeTile(${win(S0)}),1)`);
    const laid = (await kept(page, S0))!;
    expect(laid).not.toEqual(was0);
    expect(await settled(page, win(S1))).toEqual(await kept(page, S1));
    expect(await read(page, await open(page, S0))).toEqual(laid);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('filled comes back filled with its normal size behind it; minimized or folded comes back in view', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    const a = await open(page, S0);
    await drag(page, a, '.grip', -420, -330);
    await drag(page, a, '.bar b', 120, 90);
    const was = await settled(page, a);
    await js(page, `(${a}.el.querySelector('.l-max').click(),1)`);
    const filled = await read(page, a);
    expect(filled.full).toBe(true);
    await close(page, a);
    await open(page, S0);
    expect(await read(page, a)).toEqual(filled);
    await js(page, `(${a}.el.querySelector('.l-max').click(),1)`);
    expect(await read(page, a)).toEqual(was);
    for (const hide of [`minimize(${a},true)`, `fold(${a})`]) {
      await js(page, `(${hide},1)`);
      expect(await js(page, `away(${a})`)).toBe(true);
      await close(page, a);
      await open(page, S0);
      expect(await js(page, `away(${a})`)).toBe(false);
      expect(await read(page, a)).toEqual(was);
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a smaller board shows all of it and changes nothing, until the user moves it', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    const place = { x: 500, y: 330, w: 480, h: 420, full: false };
    await js(page, `store.set('${KEY}',[[${JSON.stringify(S0)},500,330,480,420,0]])`);
    await page.setViewportSize({ width: 900, height: 600 });
    const a = await open(page, S0);
    const fits = `(t=>t.x>=0&&t.y>=0&&t.x+t.el.offsetWidth<=board.clientWidth&&t.y+t.el.offsetHeight<=board.clientHeight)(${a})`;
    expect(await js(page, fits)).toBe(true);
    expect(await read(page, a)).not.toEqual(place);
    // a press without a move, and filling it and back
    await drag(page, a, '.bar b', 0, 0);
    await js(page, `(${a}.el.querySelector('.l-max').click(),${a}.el.querySelector('.l-max').click(),1)`);
    expect(await kept(page, S0)).toEqual(place);
    await close(page, a);
    // back on a big board (tall enough for it above the docked bar), then shrunk while it is open
    await page.setViewportSize({ width: 1280, height: 900 });
    expect(await read(page, await open(page, S0))).toEqual(place);
    await page.setViewportSize({ width: 900, height: 600 });
    await expect.poll(() => js(page, fits)).toBe(true);
    expect(await kept(page, S0)).toEqual(place);
    await drag(page, a, '.bar b', -40, -30);
    const moved = await settled(page, a);
    expect(await kept(page, S0)).toEqual(moved);
    expect(moved).not.toEqual(place);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a session open twice, a place the caller gives, broken data, and the cap', async ({ preview }) => {
    const { page } = preview;
    await ready(page);
    // open twice: the second window opens like a new one, and only the first keeps the place
    await js(page, `store.set('${KEY}',[[${JSON.stringify(S0)},40,60,420,300,0]])`);
    const place = { x: 40, y: 60, w: 420, h: 300, full: false };
    expect(await read(page, await open(page, S0))).toEqual(place);
    const second = await open(page, S0);
    expect((await read(page, second)).w).not.toBe(420);
    await js(page, `(plcNote(${second},5,6),1)`);
    expect(await kept(page, S0)).toEqual(place);
    // once the first one's Claude ended, the second one keeps it
    await js(page, `(ckEnd(tiles.find(t=>t.plcOwn)),plcNote(${second},5,6),1)`);
    expect(await kept(page, S0)).toMatchObject({ x: 5, y: 6 });

    // what the caller gives wins; the size is still the session's
    const given = await js<Rect>(page, `(store.set('${KEY}',[['g1',40,60,420,300,1]]),(t=>({x:t.x,y:t.y,w:t.w,h:t.h,full:!!t.saved}))(openAgent(DEMO_ROOT,{x:90,y:70,cmd:'claude --resume g1'})))`);
    expect(given).toEqual({ x: 90, y: 70, w: 420, h: 300, full: false });

    // only valid ids
    expect(await js(page, `['claude --resume abc','claude --settings "C:/a b.json" --resume a_b-1','claude --resume','claude --resume --model x','claude --resume a;b','claude --resume '+'a'.repeat(65)].map(plcId)`)).toEqual(['abc', 'a_b-1', null, null, null, null]);

    // broken data never breaks a window
    for (const bad of ['{{{', '5', '{"a":1}', '[1,null,[],["x"]]', '[["b1","1","2",3,4,0]]', '[["b1",1e999,2,3,4,0]]', '[["b1",-5000,1e9,1e9,-4,0]]']) {
      const ok = await js(page, `(localStorage.setItem('${KEY}',${JSON.stringify(bad)}),PLC.q.clear(),(t=>{const ok=[t.x,t.y,t.w,t.h].every(Number.isFinite)&&t.w>=300&&t.h>=170&&t.w<=board.clientWidth&&t.x>=0&&t.y>=0;closeTile(t);return ok;})(openAgent(DEMO_ROOT,{cmd:'claude --resume b1'})))`);
      expect(ok, bad).toBe(true);
    }

    // 200 at most: the ones used last stay, also one that only opened again. Many moves are one write
    const r = await js<{ n: number; first: string; last: string[]; writes: number }>(
      page,
      `(async()=>{const set=store.set;let writes=0;PLC.q.clear();clearTimeout(PLC.timer);PLC.timer=0;
        set('${KEY}',Array.from({length:200},(_,i)=>['s'+i,i,i,400,300,0]));
        store.set=(k,v)=>{if(k==='${KEY}')writes++;set(k,v);};
        openAgent(DEMO_ROOT,{cmd:'claude --resume s0'});const t=openAgent(DEMO_ROOT,{cmd:'claude --resume brand-new'});
        for(let i=0;i<50;i++)plcNote(t,i,i);
        while(PLC.q.size)await new Promise(r=>setTimeout(r,50));
        store.set=set;const l=store.get('${KEY}').map(e=>e[0]);return{n:l.length,first:l[0],last:l.slice(-2),writes};})()`,
    );
    expect(r).toEqual({ n: 200, first: 's2', last: ['s0', 'brand-new'], writes: 1 });
    expect(preview.consoleErrors).toEqual([]);
  });
});

test.describe("a Claude session's window comes back where it was (app)", { tag: ['@app', '@windows', '@cockpit'] }, () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  test('a new window gets its session from the hooks; /clear, an ended Claude and a real restart', async () => {
    test.setTimeout(170_000);
    const root = makeSandbox();
    const alpha = JSON.stringify(path.join(root, 'alpha'));
    /** One run of Helm, closed with its own close button. Claude windows run a plain shell. */
    const run = async (body: (page: Page) => Promise<void>) => {
      const { app, stop } = await launchApp(root);
      try {
        await expect.poll(() => js(app.page, `REAL&&!!CK.dir&&tiles.some(t=>t.kind==='term'&&t.state!=='dead')`), { timeout: 30_000 }).toBe(true);
        await js(app.page, '(makeAgent=(c,co,r,sh,cmd,res,env)=>makeSession(c,co,r,sh,env),1)');
        await body(app.page);
        expect(app.consoleErrors).toEqual([]);
        await app.page.locator('#tb-close').click();
        await expect.poll(() => alive(app.pid), { timeout: 15_000 }).toBe(false);
        // WebView2 ends after it and writes localStorage to the disk: stop() must not end it first
        await expect
          .poll(() => fetch(`http://127.0.0.1:${app.cdpPort}/json/version`).then(() => true, () => false), { timeout: 15_000 })
          .toBe(false);
      } finally {
        await stop();
      }
    };
    try {
      let first!: Win, cleared!: Win;
      await run(async (page) => {
        const aid = await js<string>(page, `openAgent(${alpha},{x:30,y:40,w:420,h:300}).aid`);
        const t = `tiles.find(t=>t.aid===${JSON.stringify(aid)})`;
        let n = 0;
        const hook = (event: string, session: string) =>
          fs.writeFileSync(path.join(sandboxData(root), 'agents', aid + '.json'), JSON.stringify({ id: aid, event, kind: '', session, ts: Date.now() + 1000 * ++n }));
        // moved before Helm knows which session it is
        await drag(page, t, '.bar b', 60, 50);
        first = await settled(page, t);
        expect(await js(page, `${t}.sid??null`)).toBeNull();
        hook('UserPromptSubmit', 'place-first');
        await expect.poll(() => kept(page, 'place-first'), { timeout: 10_000 }).toEqual(first);
        // a nested claude -p while this one works is not the window's session
        await expect.poll(() => js(page, `${t}.ag.st`)).toBe('working');
        hook('Stop', 'place-nested');
        await js(page, 'ckHooksRead().then(()=>1)');
        expect(await js(page, `${t}.sid`)).toBe('place-first');
        hook('Stop', 'place-first');
        await expect.poll(() => js(page, `${t}.ag.st`), { timeout: 10_000 }).not.toBe('working');
        expect(await kept(page, 'place-nested')).toBeNull();
        // /clear: another session in the same window; the one before keeps its place
        hook('UserPromptSubmit', 'place-cleared');
        await expect.poll(() => js(page, `${t}.sid`), { timeout: 10_000 }).toBe('place-cleared');
        await drag(page, t, '.grip', 70, 40);
        await settled(page, t);
        // its Claude ends, the window is moved once more, then closed
        expect(await js(page, `(ckEnd(${t}),CK.sess.has(${JSON.stringify(aid)}))`)).toBe(false);
        await drag(page, t, '.bar b', 40, 30);
        cleared = await settled(page, t);
        expect(cleared).not.toEqual(first);
        await close(page, t);
      });
      await run(async (page) => {
        expect(await js(page, `tiles.filter(t=>t.kind==='agent').length`)).toBe(0);
        for (const [id, was] of [['place-cleared', cleared], ['place-first', first]] as const) {
          await js(page, `(openAgent(${alpha},{cmd:'claude --resume ${id}'}),1)`);
          expect(await read(page, win(id))).toEqual(was);
        }
      });
      // no session ids in the log
      const log = logFiles(sandboxLogs(root)).map((f) => fs.readFileSync(f, 'utf8')).join('');
      expect(log).toContain('closing');
      expect(log).not.toMatch(/place-(first|nested|cleared)/);
    } finally {
      await removeSandbox(root);
    }
  });
});
