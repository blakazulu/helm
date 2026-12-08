import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { takeFromRecycleBin } from '../fixtures/recycle';

/**
 * Nova's effects on the screen. The black hole delete (round 51 A, mockups/round51/a-fly-over.html; the user,
 * 2026-12-08): when Nova deletes (delete_items, after the spoken approval) she flies to the file's row, becomes a black
 * hole, swallows a copy of the row (.nova-ghost) and flies home. The delete never waits for it. NOVA.fx is the run now
 * ({kind:'hole'|'fade', from:'nova'|'button'|'here'|'row', t, n}), NOVA.fxLast the last one and NOVA.fxN how many ran;
 * NOVA.bh the black hole's amount on the swarm. The demo has no delete, so its tests play the effect through the
 * demo/sandbox-only hook NOVA.hole(paths), which also takes the fake files away.
 *
 * The pointing thread (round 52 A) and the send to Claude (round 53 C): a tool answer about one window (NOVA_POINT)
 * runs a thread of gold dots from Nova (hidden: from NOVA AI) to it and its edge glows (.nova-hl, .nova-on); an answer
 * whose choices are windows threads to each, numbered (.nova-num); send_to_claude plays the send, and the title bar's
 * working shimmer (.nova-shim, NOVA.fxShim) only when Helm saw Claude start. NOVA.fx {kind:'thread'|'send', from, ask,
 * rm, ps}; NOVA.point(ids, ask) is the demo/sandbox-only hook.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string; needs_approval?: boolean; phrase?: string };
const run = (page: Page, name: string, args: unknown) => js<Answer>(page, `novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)})`);
/** The user's words as Rust's 'heard' event brings them, said once Nova asked for them (as in nova-acts.spec.ts). */
const heard = (page: Page, text: string) =>
  js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=(a?a.at+500:now-1000);NAP.cap=null;novaHeard(${JSON.stringify(text)},true);return true})()`);
const write = (p: string, text: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
/** Nova on (shown or hidden as asked), resting, no flight and no effect running. */
async function novaReady(page: Page, shown: boolean) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, `closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();SET.nova=true;novaShow(${shown});novaSetState('resting');NAP.apr=null;true`);
  await expect.poll(() => js<boolean>(page, `!NOVA.fly&&!NOVA.fx&&${shown ? '!!NOVA.el&&!NOVA.el.hidden' : '(!NOVA.el||NOVA.el.hidden)'}`), { timeout: 5_000 }).toBe(true);
}
const place = (page: Page) => js<{ x: number; y: number; size: number }>(page, '({x:NOVA.x,y:NOVA.y,size:NOVA.size})');
/** Nova as she rests again: no black hole, her own canvases shown, no copy of a row and no effect canvas left. */
const settled = (page: Page) =>
  js(page, "[NOVA.bh,!!NOVA.el?.classList.contains('hole'),document.querySelectorAll('.nova-ghost,.nova-hole').length,!!NOVA.fx,NOVA.fxQ]");
/** Visible file rows in the demo tree (the first file scrolled into view; inside the tree's box), up to n paths, each
 *  from another folder (the demo's folders exist only while they hold a file: emptied, a folder's listing is gone). */
const visibleFiles = (page: Page, n: number) =>
  js<string[]>(
    page,
    `(()=>{visRows().find(r=>r.classList.contains('file'))?.scrollIntoView({block:'center'});
      const t=document.getElementById('tree').getBoundingClientRect();return visRows().filter(r=>{if(!r.classList.contains('file'))return false;
      const b=r.getBoundingClientRect();return b.height>0&&b.top>=t.top&&b.bottom<=t.bottom}).map(r=>r.dataset.path)
      .filter((p,i,a)=>a.findIndex(q=>FS.parent(q)===FS.parent(p))===i).slice(0,${n})})()`,
  );
const inFiles = (page: Page, p: string) => js<boolean>(page, `drel(${JSON.stringify(p)}) in FILES`);
const hasRow = (page: Page, p: string) => js<boolean>(page, `!!rowFor(${JSON.stringify(p)})`);

test.describe('Nova effects: the black hole delete (app)', { tag: ['@app', '@nova', '@sidebar'] }, () => {
  test('a delete by Nova: the file goes at once, she swallows its row and comes back to her place and size', async ({ app, sandbox }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await novaReady(page, true);
    const box = path.join(sandbox, 'nova-fx');
    const name = 'nova-hole-' + Date.now() + '.txt', file = path.join(box, name);
    write(file, 'hole\n');
    // the folder open in the sidebar, the file's row in sight
    await js(page, "(async()=>{await reloadDir(rootPath);const r=rowFor(inDir(rootPath,'nova-fx'));if(r&&!r.classList.contains('open'))await r._open();return true})()");
    const row = `rowFor(inDir(inDir(rootPath,'nova-fx'),${JSON.stringify(name)}))`;
    await expect.poll(() => js<boolean>(page, `!!${row}?.getClientRects().length`), { timeout: 10_000 }).toBe(true);
    const before = await place(page);
    const n0 = await js<number>(page, 'NOVA.fxN');

    const del = { items: ['nova-fx/' + name] };
    await heard(page, (await run(page, 'delete_items', del)).phrase!);
    // the answer comes once the file is in the Recycle Bin, while the effect still plays (it never holds the delete up)
    const r = await js<{ a: Answer; fx: { kind: string; from: string; n: number; t: number; dur: number } | null; ghosts: number; canvas: boolean }>(
      page,
      `(async()=>{const a=await novaRunTool('delete_items',${JSON.stringify(del)});const E=NOVA.fx;
        return{a,fx:E&&{kind:E.kind,from:E.from,n:E.n,t:E.t,dur:E.dur},ghosts:document.querySelectorAll('.row.nova-ghost').length,canvas:!!document.querySelector('canvas.nova-hole')}})()`,
    );
    expect(r.a).toEqual({ ok: true });
    expect(fs.existsSync(file)).toBe(false);
    expect(r.fx).toMatchObject({ kind: 'hole', from: 'nova', n: 1 });
    expect(r.fx!.t).toBeLessThan(r.fx!.dur);
    // she becomes the black hole while she is over the row
    await expect.poll(() => js<number>(page, 'NOVA.bh'), { timeout: 3000 }).toBeGreaterThan(0.5);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 5000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'hole', from: 'nova', rows: 1, cut: false });
    expect(await js<number>(page, 'NOVA.fxN')).toBe(n0 + 1);
    expect(await place(page)).toEqual(before);
    expect(await settled(page)).toEqual([0, false, 0, false, null]);
    await expect.poll(() => js<boolean>(page, `!${row}`)).toBe(true);
    // the log has the effect's counts only, never the name
    expect(await js<boolean>(page, "log.entries().some(e=>e.area==='nova'&&e.msg==='effect')")).toBe(true);
    expect(await js<boolean>(page, `JSON.stringify(log.entries().filter(e=>e.area==='nova')).includes(${JSON.stringify(name)})`)).toBe(false);
    expect(takeFromRecycleBin(box, name.replace('.txt', ''))).toBe(1);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova effects: the black hole delete (demo)', { tag: ['@demo', '@nova', '@sidebar'] }, () => {
  test('Nova shown: she flies to the row and back, shrinking on the way; a second delete waits for the first', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const [a, b] = await visibleFiles(page, 2);
    expect(b).toBeTruthy();
    const before = await place(page);
    const n0 = await js<number>(page, 'NOVA.fxN');
    expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(a)}])`)).toBe(true);
    expect(await js(page, '({kind:NOVA.fx.kind,from:NOVA.fx.from,n:NOVA.fx.n})')).toEqual({ kind: 'hole', from: 'nova', n: 1 });
    expect(await js<number>(page, "document.querySelectorAll('.row.nova-ghost:not(.top)').length")).toBe(1);
    // the second one waits, its row still there
    expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(b)}])`)).toBe(true);
    expect(await js<number>(page, 'NOVA.fxQ.length')).toBe(1);
    expect(await hasRow(page, b)).toBe(true);
    // her flight shrinks her to 56% over the row, as a black hole; her own place and size do not change
    await expect.poll(() => js<number>(page, 'NOVA.fx?.k??1'), { timeout: 3000 }).toBeLessThan(0.6);
    await expect.poll(() => js<number>(page, 'NOVA.bh'), { timeout: 3000 }).toBeGreaterThan(0.5);
    expect(await place(page)).toEqual(before);
    await expect.poll(() => js<number>(page, 'NOVA.fxN'), { timeout: 8000 }).toBe(n0 + 2);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'hole', from: 'nova', rows: 1, cut: false });
    expect(await place(page)).toEqual(before);
    expect(await settled(page)).toEqual([0, false, 0, false, null]);
    for (const p of [a, b]) {
      expect(await inFiles(page, p)).toBe(false);
      await expect.poll(() => hasRow(page, p)).toBe(false);
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Nova hidden: a small black hole at NOVA AI takes the row', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, false);
    const [a] = await visibleFiles(page, 1);
    expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(a)}])`)).toBe(true);
    expect(await js(page, '({kind:NOVA.fx.kind,from:NOVA.fx.from,n:NOVA.fx.n})')).toEqual({ kind: 'hole', from: 'button', n: 1 });
    // over the top bar, Nova stays hidden and her swarm never turns into the hole
    expect(await js<number>(page, "document.querySelectorAll('.row.nova-ghost.top').length")).toBe(1);
    expect(await js<boolean>(page, "!!document.querySelector('canvas.nova-hole.top')")).toBe(true);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 5000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'hole', from: 'button', rows: 1, cut: false });
    expect(await js<boolean>(page, 'NOVA.el.hidden')).toBe(true);
    expect(await settled(page)).toEqual([0, false, 0, false, null]);
    expect(await inFiles(page, a)).toBe(false);
    await expect.poll(() => hasRow(page, a)).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('reduced motion: the row only fades out, Nova stays as she is', async ({ preview }) => {
    const { page } = preview;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await novaReady(page, true);
      const [a] = await visibleFiles(page, 1);
      const before = await place(page);
      expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(a)}])`)).toBe(true);
      expect(await js(page, '({kind:NOVA.fx.kind,from:NOVA.fx.from})')).toEqual({ kind: 'fade', from: 'row' });
      expect(await js<number>(page, "document.querySelectorAll('.nova-ghost,.nova-hole').length")).toBe(0);
      expect(await js<string>(page, `rowFor(${JSON.stringify(a)}).parentElement.style.opacity`)).toBe('0');
      await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 2000 }).toBe(true);
      expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'fade', from: 'row', rows: 1, cut: false });
      expect(await js<number>(page, 'NOVA.bh')).toBe(0);
      expect(await place(page)).toEqual(before);
      await expect.poll(() => hasRow(page, a)).toBe(false);
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a row out of sight (its folder closed): no flight, the black hole where she is for a moment', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const [a] = await visibleFiles(page, 1);
    const before = await place(page);
    await js(page, `(async()=>{await rowFor(FS.parent(${JSON.stringify(a)}))._close();return true})()`);
    expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(a)}])`)).toBe(true);
    expect(await js(page, '({kind:NOVA.fx.kind,from:NOVA.fx.from,n:NOVA.fx.n})')).toEqual({ kind: 'hole', from: 'here', n: 0 });
    expect(await js<number>(page, "document.querySelectorAll('.nova-ghost,.nova-hole').length")).toBe(0);
    await expect.poll(() => js<number>(page, 'NOVA.bh'), { timeout: 3000 }).toBeGreaterThan(0.5);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await place(page)).toEqual(before);
    expect(await settled(page)).toEqual([0, false, 0, false, null]);
    expect(await inFiles(page, a)).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a hide during the effect ends it at once; the row is gone', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const [a] = await visibleFiles(page, 1);
    expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(a)}])`)).toBe(true);
    await js(page, 'novaShow(false);true');
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'hole', from: 'nova', rows: 1, cut: true });
    expect(await js<number>(page, "document.querySelectorAll('.nova-ghost,.nova-hole').length")).toBe(0);
    expect(await js<number>(page, 'NOVA.bh')).toBe(0);
    await expect.poll(() => hasRow(page, a)).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });
});

/** The run now as plain data: its kind, from, ask, reduced motion and each thread's window, number and delay. */
const fxNow = (page: Page) =>
  js<{ kind: string; from: string; ask: boolean; rm: boolean; ps: { wid: string; n: number; d: number }[]; canvas: string | null } | null>(
    page,
    "(E=>E&&{kind:E.kind,from:E.from,ask:E.ask,rm:E.rm,ps:E.ps.map(q=>({wid:q.t.wid,n:q.n,d:Math.round(q.d*100)/100})),canvas:document.querySelector('canvas.nova-thread')?.className??null})(NOVA.fx)",
  );
/** No thread left: no run, nothing waiting, no canvas, number, glow or glow class. */
const threadGone = (page: Page) =>
  js(page, "[!!NOVA.fx,NOVA.fxW,document.querySelectorAll('.nova-thread,.nova-num,.tile.nova-hl,.tile.nova-on').length]");
const termWid = (page: Page) => js<string>(page, "tiles.find(t=>t.kind==='term'&&hkLive(t)&&!away(t)).wid");

test.describe('Nova effects: the pointing thread (app)', { tag: ['@app', '@nova', '@windows'] }, () => {
  test('helm_action on a named window: a thread from Nova to it, its edge glows, then all of it goes', async ({ app }) => {
    const { page } = app;
    await novaReady(page, true);
    await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term'&&hkLive(t)&&!away(t))"), { timeout: 30_000 }).toBe(true);
    const wid = await termWid(page);
    const n0 = await js<number>(page, 'NOVA.fxN');
    expect(await run(page, 'helm_action', { id: 'win.focus', window: [wid] })).toEqual({ ok: true });
    expect(await fxNow(page)).toMatchObject({ kind: 'thread', from: 'nova', ask: false, rm: false, ps: [{ wid, n: 0, d: 0 }], canvas: 'nova-thread' });
    await expect.poll(() => js<boolean>(page, `tiles.find(t=>t.wid==='${wid}').el.classList.contains('nova-on')`), { timeout: 2000 }).toBe(true);
    await expect.poll(() => js<number>(page, 'NOVA.fxN'), { timeout: 4000 }).toBe(n0 + 1);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'thread', from: 'nova', wins: 1, ask: false, rm: false, cut: false });
    expect(await threadGone(page)).toEqual([false, null, 0]);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova effects: the pointing thread and the send (demo)', { tag: ['@demo', '@nova', '@windows'] }, () => {
  test('a tool answer about one window threads to that window; a list does not', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const wid = await termWid(page);
    expect((await run(page, 'list_windows', {})).ok).toBe(true);
    expect(await fxNow(page)).toBeNull();
    expect(await run(page, 'helm_action', { id: 'win.focus', window: [wid] })).toEqual({ ok: true });
    expect(await fxNow(page)).toMatchObject({ kind: 'thread', from: 'nova', ask: false, ps: [{ wid, n: 0, d: 0 }] });
    expect(await js<boolean>(page, `tiles.find(t=>t.wid==='${wid}').el.classList.contains('nova-hl')`)).toBe(true);
    // a second one while it plays waits for it
    expect(await js<boolean>(page, `NOVA.point(['${wid}'])`)).toBe(true);
    expect(await js<number>(page, 'NOVA.fxW.length')).toBe(1);
    const n0 = await js<number>(page, 'NOVA.fxN');
    await expect.poll(() => js<number>(page, 'NOVA.fxN'), { timeout: 6000 }).toBe(n0 + 1);
    await expect.poll(() => threadGone(page), { timeout: 4000 }).toEqual([false, null, 0]);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'thread', from: 'nova', wins: 1, ask: false, rm: false, cut: false });
    expect(preview.consoleErrors).toEqual([]);
  });

  test('"which one?": a thread to each window choice, numbered as the answer lists them, 140 ms apart', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    // two windows fit the name (the demo's terminal and Claude, both in nebula-app)
    const wids = await js<string[]>(page, "(novaWins('nebula',false).vals||[]).map(t=>t.wid)");
    expect(wids.length).toBe(2);
    const r = (await run(page, 'helm_action', { id: 'win.focus', window: ['nebula'] })) as Answer & { choices?: string[] };
    expect(r.error).toContain('Which one?');
    expect(r.choices!.length).toBe(2);
    expect(Object.keys(r)).not.toContain('vals');
    expect(await fxNow(page)).toMatchObject({ kind: 'thread', ask: true, ps: [{ wid: wids[0], n: 1, d: 0 }, { wid: wids[1], n: 2, d: 0.14 }] });
    await expect.poll(() => js<string>(page, "[...document.querySelectorAll('.nova-num.on')].map(n=>n.textContent).join(',')"), { timeout: 2000 }).toBe('1,2');
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 5000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'thread', from: 'nova', wins: 2, ask: true, rm: false, cut: false });
    expect(await threadGone(page)).toEqual([false, null, 0]);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('send_to_claude: the send to the Claude window; the working shimmer only when Helm saw Claude start', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    // Claude ready and typing stubbed (the demo's Claude is waiting on a question): only the effect is under test
    const send = (started: boolean) =>
      js<{ a: Answer; kind: string | null; wid: string | null; claude: string }>(
        page,
        `(async()=>{const s={r:novaClaudeReady,ty:novaType,st:novaClaudeStarted,td:novaTypingDone};
          novaClaudeReady=()=>({ok:true});novaType=()=>{};novaTypingDone=async()=>{};novaClaudeStarted=async()=>${started};
          try{const a=await novaRunTool('send_to_claude',{instructions:'add tests'});const E=NOVA.fx;
            return{a,kind:E?.kind??null,wid:E?.ps[0].t.wid??null,claude:novaClaudes()[0].wid}}
          finally{novaClaudeReady=s.r;novaType=s.ty;novaClaudeStarted=s.st;novaTypingDone=s.td}})()`,
      );
    const s0 = await js<number>(page, 'NOVA.fxShim');
    const ok = await send(true);
    expect(ok.a).toMatchObject({ ok: true });
    expect(ok.a.said).toContain('started');
    expect(ok.kind).toBe('send');
    expect(ok.wid).toBe(ok.claude);
    await expect.poll(() => js<number>(page, 'NOVA.fxShim'), { timeout: 3000 }).toBe(s0 + 1);
    expect(await js<boolean>(page, `!!tiles.find(t=>t.wid==='${ok.claude}').el.querySelector(':scope>.nova-shim')`)).toBe(true);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'send', from: 'nova', wins: 1, ask: false, rm: false, cut: false });
    // not seen to start (unverified): the thread, no shimmer
    const un = await send(false);
    expect(un.a).toMatchObject({ ok: true, unverified: true });
    expect(un.kind).toBe('send');
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
    await page.waitForTimeout(300);
    expect(await js<number>(page, 'NOVA.fxShim')).toBe(s0 + 1);
    await expect.poll(() => js<number>(page, "document.querySelectorAll('.nova-shim').length"), { timeout: 2000 }).toBe(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('reduced motion: no thread and no shimmer, only the window highlight fades in and out', async ({ preview }) => {
    const { page } = preview;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await novaReady(page, true);
      const wid = await termWid(page);
      expect(await js<boolean>(page, `NOVA.point(['${wid}'])`)).toBe(true);
      expect(await fxNow(page)).toMatchObject({ kind: 'thread', rm: true, ps: [{ wid }], canvas: null });
      await expect.poll(() => js<boolean>(page, `tiles.find(t=>t.wid==='${wid}').el.classList.contains('nova-on')`), { timeout: 1000 }).toBe(true);
      await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
      expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'thread', from: 'nova', wins: 1, ask: false, rm: true, cut: false });
      expect(await threadGone(page)).toEqual([false, null, 0]);
      // the send too: its highlight, never a shimmer
      const s0 = await js<number>(page, 'NOVA.fxShim');
      expect(await js<boolean>(page, 'NOVA.send(novaClaudes()[0].wid,true)')).toBe(true);
      expect(await fxNow(page)).toMatchObject({ kind: 'send', rm: true, canvas: null });
      await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
      expect(await js<number>(page, 'NOVA.fxShim')).toBe(s0);
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Nova hidden: the thread starts at NOVA AI, over the top bar; a show ends it at once', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, false);
    const wid = await termWid(page);
    expect(await js<boolean>(page, `NOVA.point(['${wid}'])`)).toBe(true);
    expect(await fxNow(page)).toMatchObject({ kind: 'thread', from: 'button', ps: [{ wid }], canvas: 'nova-thread top' });
    // it starts at the button: its first dot is within a few px of the button's middle
    expect(await js<number>(page, '(b=>Math.hypot(NOVA.fx.ps[0].A.x-b.x,NOVA.fx.ps[0].A.y-b.y))(novaBtnPt())')).toBeLessThan(14);
    expect(await js<boolean>(page, 'NOVA.el.hidden')).toBe(true);
    await js(page, 'novaShow(true);true');
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'thread', from: 'button', wins: 1, ask: false, rm: false, cut: true });
    expect(await threadGone(page)).toEqual([false, null, 0]);
    expect(preview.consoleErrors).toEqual([]);
  });
});
