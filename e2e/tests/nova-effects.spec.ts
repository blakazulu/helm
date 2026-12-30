import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards, sideOpen } from '../fixtures/deck';
import { takeFromRecycleBin } from '../fixtures/recycle';

/**
 * Nova AI's effects on the screen. The black hole delete (round 51 A, mockups/round51/a-fly-over.html; the user,
 * 2026-12-08): when Nova AI deletes (files delete, after the spoken approval) she flies to the file's row, becomes a black
 * hole, swallows a copy of the row (.nova-ghost) and flies home. The delete never waits for it. NOVA.fx is the run now
 * ({kind:'hole'|'fade', from:'nova'|'button'|'here'|'row', t, n}), NOVA.fxLast the last one and NOVA.fxN how many ran;
 * NOVA.bh the black hole's amount on the swarm. The demo has no delete, so its tests play the effect through the
 * demo/sandbox-only hook NOVA.hole(paths), which also takes the fake files away.
 *
 * The pointing thread (round 52 A) and the send to Claude (round 53 C): a tool answer about one window (NOVA_POINT)
 * runs a thread of gold dots from Nova AI (hidden: from NOVA AI) to it and its edge glows (.nova-hl, .nova-on); an answer
 * whose choices are windows threads to each, numbered (.nova-num); send_to_claude plays the send, and the title bar's
 * working shimmer (.nova-shim, NOVA.fxShim) only when Nova saw Claude start. NOVA.fx {kind:'thread'|'send', from, ask,
 * rm, ps}; NOVA.point(ids, ask) is the demo/sandbox-only hook.
 *
 * The close into Nova AI (round 54 A, mockups/round54/a-dots.html): when Nova AI closes windows (nova_action win.close, a
 * close light use_app presses) each breaks into gold dots that fly into her (hidden: into NOVA AI), 70 ms apart, while
 * the window itself closes at once. NOVA.fx {kind:'close', from:'nova'|'button', ws:[{n, at}], used, dur}; NOVA.bright
 * how much she brightens as they land. Reduced motion: no run, the window only fades (NOVA.fxLast {from:'window', rm}).
 * The user's own close is Nova's as before. Both worlds close through the real tools, so no hook is needed.
 *
 * The search ripple (round 56 B, mockups/round56/b-ripple.html): Nova AI's search_files (by name or text) opens the search
 * bar; its rows are there when she answers, and the run (NOVA.fx {kind:'search', from, mode, n, land, rm}) starts with
 * them: a thread from her steps down the rows 40 ms apart, each lands (opacity, translate) and rings (--hl). Reduced
 * motion: only the top row's highlight. The failure scatter (round 57 B, mockups/round57/b-scatter.html): an error
 * Nova AI reports (a tool's, or Google's in a talk) scatters her dots with a warm tint (NOVA.ff, NOVA.spread, NOVA.tint,
 * NOVA.dip; NOVA.ffLast, NOVA.ffN), outside the queue; hidden: NOVA AI's warm ring (.fail). Both run through the real
 * tools in both worlds, so no hook is needed.
 */

const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
type Answer = { ok?: boolean; said?: string; error?: string; needs_approval?: boolean; phrase?: string };
const run = (page: Page, name: string, args: unknown) => js<Answer>(page, `novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)})`);
/** The user's words as Rust's 'heard' event brings them, said once Nova AI asked for them (as in nova-acts.spec.ts). */
const heard = (page: Page, text: string) =>
  js(page, `(()=>{const a=NAP.apr,now=performance.now();if(a&&now-a.at<1500)a.at=now-1500;
    NAP.talking=false;NAP.talkEnd=(a?a.at+500:now-1000);NAP.cap=null;novaHeard(${JSON.stringify(text)},true);return true})()`);
const write = (p: string, text: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
/** Nova AI on (shown or hidden as asked), resting, no flight and no effect running. */
async function novaReady(page: Page, shown: boolean) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof novaRunTool==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, `closePrefs(true);closeMenu(true);if(NOVA.demo)novaDemo();SET.nova=true;novaShow(${shown});novaSetState('resting');NAP.apr=null;true`);
  await expect.poll(() => js<boolean>(page, `!NOVA.fly&&!NOVA.fx&&${shown ? '!!NOVA.el&&!NOVA.el.hidden' : '(!NOVA.el||NOVA.el.hidden)'}`), { timeout: 5_000 }).toBe(true);
}
const place = (page: Page) => js<{ x: number; y: number; size: number }>(page, '({x:NOVA.x,y:NOVA.y,size:NOVA.size})');
/** Nova AI as she rests again: no black hole, her own canvases shown, no copy of a row and no effect canvas left. */
const settled = (page: Page) =>
  js(page, "[NOVA.bh,!!NOVA.el?.classList.contains('hole'),document.querySelectorAll('.nova-ghost,.nova-hole').length,!!NOVA.fx,NOVA.fxQ]");
/** Visible file rows in the Fleet Deck's drawer (the first file scrolled into view; inside the list's box), up to n
 *  paths. The demo tests below open the drawer at nebula-app (deckRootLevel), whose own files never empty it. */
const visibleFiles = (page: Page, n: number) =>
  js<string[]>(
    page,
    `(()=>{visRows().find(r=>r.classList.contains('file'))?.scrollIntoView({block:'center'});
      const t=document.getElementById('tree').getBoundingClientRect();return visRows().filter(r=>{if(!r.classList.contains('file'))return false;
      const b=r.getBoundingClientRect();return b.height>0&&b.top>=t.top&&b.bottom<=t.bottom}).map(r=>r.dataset.path).slice(0,${n})})()`,
  );
const inFiles = (page: Page, p: string) => js<boolean>(page, `drel(${JSON.stringify(p)}) in FILES`);
const hasRow = (page: Page, p: string) => js<boolean>(page, `!!rowFor(${JSON.stringify(p)})`);
/** The Fleet Deck's drawer at the demo's nebula-app: its files and its folders in one level. */
const deckRootLevel = async (page: Page) => sideOpen(page, await js<string>(page, 'DEMO_ROOT'));

test.describe('Nova AI effects: the black hole delete (app)', { tag: ['@app', '@nova', '@sidebar'] }, () => {
  test('a delete by Nova AI: the file goes at once, she swallows its row and comes back to her place and size', async ({ app, sandbox }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await novaReady(page, true);
    const box = path.join(sandbox, 'nova-fx');
    const name = 'nova-hole-' + Date.now() + '.txt', file = path.join(box, name);
    write(file, 'hole\n');
    // the folder open in the sidebar's drawer, the file's row in sight
    await js(page, 'reloadDir(rootPath).then(()=>true)');
    await sideOpen(page, box);
    const row = `rowFor(inDir(inDir(rootPath,'nova-fx'),${JSON.stringify(name)}))`;
    await expect.poll(() => js<boolean>(page, `!!${row}?.getClientRects().length`), { timeout: 10_000 }).toBe(true);
    const before = await place(page);
    const n0 = await js<number>(page, 'NOVA.fxN');

    const del = { action: 'delete', items: ['nova-fx/' + name] };
    await heard(page, (await run(page, 'files', del)).phrase!);
    // the answer comes once the file is in the Recycle Bin, while the effect still plays (it never holds the delete up)
    const r = await js<{ a: Answer; fx: { kind: string; from: string; n: number; t: number; dur: number } | null; ghosts: number; canvas: boolean }>(
      page,
      `(async()=>{const a=await novaRunTool('files',${JSON.stringify(del)});const E=NOVA.fx;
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

test.describe('Nova AI effects: the black hole delete (demo)', { tag: ['@demo', '@nova', '@sidebar'] }, () => {
  test.beforeEach(async ({ preview }) => deckRootLevel(preview.page));
  test('Nova AI shown: she flies to the row and back, shrinking on the way; a second delete waits for the first', async ({ preview }) => {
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

  test('Nova AI hidden: a small black hole at NOVA AI takes the row', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, false);
    const [a] = await visibleFiles(page, 1);
    expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(a)}])`)).toBe(true);
    expect(await js(page, '({kind:NOVA.fx.kind,from:NOVA.fx.from,n:NOVA.fx.n})')).toEqual({ kind: 'hole', from: 'button', n: 1 });
    // over the top bar, Nova AI stays hidden and her swarm never turns into the hole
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

  test('reduced motion: the row only fades out, Nova AI stays as she is', async ({ preview }) => {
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

  test('a row out of sight (the drawer back at the cards): no flight, the black hole where she is for a moment', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const [a] = await visibleFiles(page, 1);
    const before = await place(page);
    await sideCards(page);
    await expect.poll(() => hasRow(page, a)).toBe(false);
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

test.describe('Nova AI effects: the pointing thread (app)', { tag: ['@app', '@nova', '@windows'] }, () => {
  test('nova_action on a named window: a thread from Nova AI to it, its edge glows, then all of it goes', async ({ app }) => {
    const { page } = app;
    await novaReady(page, true);
    await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term'&&hkLive(t)&&!away(t))"), { timeout: 30_000 }).toBe(true);
    const wid = await termWid(page);
    const n0 = await js<number>(page, 'NOVA.fxN');
    expect(await run(page, 'nova_action', { id: 'win.focus', window: [wid] })).toEqual({ ok: true });
    expect(await fxNow(page)).toMatchObject({ kind: 'thread', from: 'nova', ask: false, rm: false, ps: [{ wid, n: 0, d: 0 }], canvas: 'nova-thread' });
    await expect.poll(() => js<boolean>(page, `tiles.find(t=>t.wid==='${wid}').el.classList.contains('nova-on')`), { timeout: 2000 }).toBe(true);
    await expect.poll(() => js<number>(page, 'NOVA.fxN'), { timeout: 4000 }).toBe(n0 + 1);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'thread', from: 'nova', wins: 1, ask: false, rm: false, cut: false });
    expect(await threadGone(page)).toEqual([false, null, 0]);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI effects: the pointing thread and the send (demo)', { tag: ['@demo', '@nova', '@windows'] }, () => {
  test('a tool answer about one window threads to that window; a list does not', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const wid = await termWid(page);
    expect((await run(page, 'list_windows', {})).ok).toBe(true);
    expect(await fxNow(page)).toBeNull();
    expect(await run(page, 'nova_action', { id: 'win.focus', window: [wid] })).toEqual({ ok: true });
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
    const r = (await run(page, 'nova_action', { id: 'win.focus', window: ['nebula'] })) as Answer & { choices?: string[] };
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

  test('send_to_claude: the send to the Claude window; the working shimmer only when Nova saw Claude start', async ({ preview }) => {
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
    // the shimmer element lives about 510 ms (NOVA_SHIM_MS + 60), shorter than a poll's later steps, so note where
    // each one is added as it happens instead of looking for it afterwards
    await js(
      page,
      `window.__shimAt=[];window.__shimMo?.disconnect();window.__shimMo=new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes)
        if(n.classList?.contains('nova-shim'))__shimAt.push(tiles.find(t=>t.el===m.target)?.wid??null)});
        __shimMo.observe(document.body,{childList:true,subtree:true});true`,
    );
    const ok = await send(true);
    expect(ok.a).toMatchObject({ ok: true });
    expect(ok.a.said).toContain('started');
    expect(ok.kind).toBe('send');
    expect(ok.wid).toBe(ok.claude);
    await expect.poll(() => js<number>(page, 'NOVA.fxShim'), { timeout: 3000 }).toBe(s0 + 1);
    // on the Claude window's own frame (a direct child of its tile)
    expect(await js(page, '__shimAt')).toEqual([ok.claude]);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'send', from: 'nova', wins: 1, ask: false, rm: false, cut: false });
    // not seen to start (unverified): the thread, no shimmer
    const un = await send(false);
    expect(un.a).toMatchObject({ ok: true, unverified: true });
    expect(un.kind).toBe('send');
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
    await page.waitForTimeout(300);
    expect(await js<number>(page, 'NOVA.fxShim')).toBe(s0 + 1);
    expect(await js(page, '__shimMo.disconnect();__shimAt')).toEqual([ok.claude]);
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

  test('Nova AI hidden: the thread starts at NOVA AI, over the top bar; a show ends it at once', async ({ preview }) => {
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

/** n new terminals in the root, laid side by side, idle (so closing them asks nothing); their window ids. */
const newTerms = async (page: Page, n: number) => {
  const wids = await js<string[]>(
    page,
    `Array.from({length:${n}},(_,i)=>createTerm({cwd:rootPath,x:30+i*90,y:30+i*40,w:520,h:300}).wid)`,
  );
  await expect
    .poll(() => js<boolean>(page, `${JSON.stringify(wids)}.every(w=>{const t=tiles.find(x=>x.wid===w);const b=t&&t.term.buffer.active;return !!(hkLive(t)&&t.state==='idle'&&(b.getLine(b.baseY+b.cursorY)?.translateToString(true)||'').match(/[>❯]/))})`), { timeout: 30_000 })
    .toBe(true);
  return wids;
};
/** The close run now as plain data: each window's start (s), the dots in use, its length and its canvas. */
const closeNow = (page: Page) =>
  js<{ kind: string; from: string; ws: number[]; used: number; dur: number; canvas: string | null } | null>(
    page,
    "(E=>E&&{kind:E.kind,from:E.from,ws:E.ws.map(w=>Math.round(w.at*100)/100),used:E.used,dur:E.dur,canvas:document.querySelector('canvas.nova-close')?.className??null})(NOVA.fx)",
  );
/** None of these windows can be used any more (closing or gone). */
const allGone = (page: Page, wids: string[]) => js<boolean>(page, `${JSON.stringify(wids)}.every(w=>!tiles.some(t=>t.wid===w&&hkLive(t)))`);
const inTiles = (page: Page, wids: string[]) => js<number>(page, `tiles.filter(t=>${JSON.stringify(wids)}.includes(t.wid)).length`);
/** No close left: no run, nothing waiting, no canvas, Nova AI at her own brightness. */
const closeGone = (page: Page) => js(page, "[!!NOVA.fx,NOVA.fxW,document.querySelectorAll('canvas.nova-close').length,NOVA.bright]");

test.describe('Nova AI effects: the close into Nova AI (app)', { tag: ['@app', '@nova', '@windows'] }, () => {
  test('nova_action closes a terminal: it is gone at once and its dots fly into Nova AI', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await novaReady(page, true);
    const [wid] = await newTerms(page, 1);
    const n0 = await js<number>(page, 'NOVA.fxN');
    expect(await run(page, 'nova_action', { id: 'win.close', window: [wid] })).toEqual({ ok: true });
    expect(await allGone(page, [wid])).toBe(true);
    expect(await closeNow(page)).toMatchObject({ kind: 'close', from: 'nova', ws: [0], used: 380, canvas: 'nova-close' });
    await expect.poll(() => inTiles(page, [wid]), { timeout: 1000 }).toBe(0);
    await expect.poll(() => js<number>(page, 'NOVA.fxN'), { timeout: 5000 }).toBe(n0 + 1);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'close', from: 'nova', wins: 1, rm: false, cut: false });
    expect(await closeGone(page)).toEqual([false, null, 0, 0]);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI effects: the close into Nova AI (demo)', { tag: ['@demo', '@nova', '@windows'] }, () => {
  test('Nova AI closes a window: gone at once, its dots fly into her and she brightens, then all of it goes', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const [wid] = await newTerms(page, 1);
    const before = await place(page);
    const n0 = await js<number>(page, 'NOVA.fxN');
    expect(await run(page, 'nova_action', { id: 'win.close', window: [wid] })).toEqual({ ok: true });
    // the window closes at once (the effect never holds it up); the dots come from where it was
    expect(await allGone(page, [wid])).toBe(true);
    expect(await closeNow(page)).toMatchObject({ kind: 'close', from: 'nova', ws: [0], used: 380, canvas: 'nova-close' });
    await expect.poll(() => inTiles(page, [wid]), { timeout: 1000 }).toBe(0);
    // she brightens a little as they land, and eases back once they are in
    await expect.poll(() => js<number>(page, 'NOVA.bright'), { timeout: 2000 }).toBeGreaterThan(0.3);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'close', from: 'nova', wins: 1, rm: false, cut: false });
    expect(await js<number>(page, 'NOVA.fxN')).toBe(n0 + 1);
    expect(await closeGone(page)).toEqual([false, null, 0, 0]);
    expect(await place(page)).toEqual(before);
    expect(await js<boolean>(page, "log.entries().some(e=>e.area==='nova'&&e.msg==='effect'&&e.data?.kind==='close')")).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('closing several (close all): they start 70 ms apart within about 1.2 s and share the dot budget', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const wids = await newTerms(page, 5);
    expect(await run(page, 'nova_action', { id: 'win.close', window: wids })).toEqual({ ok: true });
    expect(await allGone(page, wids)).toBe(true);
    const E = await closeNow(page);
    expect(E).toMatchObject({ kind: 'close', from: 'nova', ws: [0, 0.07, 0.14, 0.21, 0.28], used: 1520 });
    expect(E!.dur).toBeLessThanOrEqual(1.2);
    await expect.poll(() => inTiles(page, wids), { timeout: 1000 }).toBe(0);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 5000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'close', from: 'nova', wins: 5, rm: false, cut: false });
    expect(await closeGone(page)).toEqual([false, null, 0, 0]);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("use_app pressing a window's close light closes it into Nova AI", async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const [wid] = await newTerms(page, 1);
    expect(await run(page, 'use_app', { action: 'press', name: 'Close', where: wid })).toEqual({ ok: true });
    expect(await allGone(page, [wid])).toBe(true);
    await expect.poll(() => js<string | null>(page, "NOVA.fx?.kind??NOVA.fxLast?.kind??null"), { timeout: 1000 }).toBe('close');
    expect(await js<number>(page, 'NOVA.pressing')).toBe(0);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'close', from: 'nova', wins: 1, rm: false, cut: false });
    expect(preview.consoleErrors).toEqual([]);
  });

  test("the user's own close: Nova's close as before, no dots and no fade of Nova AI's", async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const [wid] = await newTerms(page, 1);
    const n0 = await js<number>(page, 'NOVA.fxN');
    const r = await js<{ closing: boolean; script: number }>(
      page,
      `(t=>{t.el.querySelector('.l-close').click();return{closing:t.el.classList.contains('closing'),
        script:t.el.getAnimations().filter(a=>!(a instanceof CSSAnimation)&&!(a instanceof CSSTransition)).length}})(tiles.find(t=>t.wid==='${wid}'))`,
    );
    expect(r).toEqual({ closing: true, script: 0 });
    await js(page, 'new Promise(r=>setTimeout(r,50))');
    expect(await closeGone(page)).toEqual([false, null, 0, 0]);
    expect(await js<number>(page, 'NOVA.fxN')).toBe(n0);
    await expect.poll(() => inTiles(page, [wid]), { timeout: 1000 }).toBe(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('reduced motion: the window only fades out (about 200 ms), no dots, Nova AI unchanged', async ({ preview }) => {
    const { page } = preview;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await novaReady(page, true);
      const [wid] = await newTerms(page, 1);
      const before = await place(page);
      const n0 = await js<number>(page, 'NOVA.fxN');
      // the window's fade: one script animation of opacity, 190 ms
      await js(page, `(window.__nt=tiles.find(t=>t.wid==='${wid}'),true)`);
      expect(await run(page, 'nova_action', { id: 'win.close', window: [wid] })).toEqual({ ok: true });
      expect(await allGone(page, [wid])).toBe(true);
      expect(
        await js(
          page,
          "__nt.el.getAnimations().filter(a=>!(a instanceof CSSAnimation)&&!(a instanceof CSSTransition)).map(a=>({d:a.effect.getTiming().duration,p:Object.keys(a.effect.getKeyframes()[1]).filter(k=>!['offset','easing','composite','computedOffset'].includes(k))}))",
        ),
      ).toEqual([{ d: 190, p: ['opacity'] }]);
      expect(await closeGone(page)).toEqual([false, null, 0, 0]);
      expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'close', from: 'window', wins: 1, rm: true, cut: false });
      expect(await js<number>(page, 'NOVA.fxN')).toBe(n0 + 1);
      await expect.poll(() => inTiles(page, [wid]), { timeout: 1000 }).toBe(0);
      expect(await js<number>(page, 'NOVA.bright')).toBe(0);
      expect(await place(page)).toEqual(before);
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Nova AI hidden: the dots fly into NOVA AI, over the top bar; a show ends it at once', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, false);
    const [a, b] = await newTerms(page, 2);
    expect(await run(page, 'nova_action', { id: 'win.close', window: [a] })).toEqual({ ok: true });
    expect(await allGone(page, [a])).toBe(true);
    expect(await closeNow(page)).toMatchObject({ kind: 'close', from: 'button', ws: [0], used: 380, canvas: 'nova-close top' });
    // they land on the button's middle
    expect(await js<number>(page, '(b=>Math.hypot(NOVA.fx.N.x-b.x,NOVA.fx.N.y-b.y))(novaBtnPt())')).toBeLessThan(1);
    expect(await js<boolean>(page, 'NOVA.el.hidden')).toBe(true);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'close', from: 'button', wins: 1, rm: false, cut: false });
    expect(await closeGone(page)).toEqual([false, null, 0, 0]);
    // a show while one plays ends it at once
    expect(await run(page, 'nova_action', { id: 'win.close', window: [b] })).toEqual({ ok: true });
    expect(await js<string | null>(page, 'NOVA.fx?.kind??null')).toBe('close');
    await js(page, 'novaShow(true);true');
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'close', from: 'button', wins: 1, rm: false, cut: true });
    expect(await closeGone(page)).toEqual([false, null, 0, 0]);
    expect(preview.consoleErrors).toEqual([]);
  });
});

/**
 * The move and copy (round 55 B, mockups/round55/b-thread.html; the user, 2026-12-09): when Nova AI moves or copies files
 * (files move and copy), a thread of gold dots from her (hidden: from NOVA AI) splits to the file's row and the
 * target folder's row, and a copy of the row (.nova-ghost.nova-mv) slides along it into the folder; a copy keeps the
 * original row. The files move at once; the run only follows. NOVA.fx {kind:'move'|'copy', from:'nova'|'button'|'row',
 * n, rm, gs:[{d}], to, dur}. Reduced motion: no thread, the row fades out (a copy keeps it) and fades in at the target
 * (from 'row'). Both worlds move and copy through the real tools, so no hook is needed.
 */
/** Files in the demo tree's view (up to n, different names) and a folder row in view that none of them is in or
 *  named in, to move or copy them into. */
const pickMove = (page: Page, n: number) =>
  js<{ files: string[]; dest: string } | null>(
    page,
    `(()=>{visRows().find(r=>r.classList.contains('file'))?.scrollIntoView({block:'center'});
      const t=document.getElementById('tree').getBoundingClientRect(),inView=r=>{const b=r.getBoundingClientRect();return b.height>0&&b.top>=t.top&&b.bottom<=t.bottom};
      const rows=visRows().filter(inView),files=rows.filter(r=>r.classList.contains('file')).map(r=>r.dataset.path);
      for(const d of rows.filter(r=>r.classList.contains('dir')&&!isRoot(r.dataset.path)).map(r=>r.dataset.path)){
        const names=new Set(demoList(drel(d)).map(x=>x.name)),fs=[];
        for(const f of files)if(FS.parent(f)!==d&&!names.has(baseName(f))){names.add(baseName(f));fs.push(f);}
        if(fs.length>=${n})return{files:fs.slice(0,${n}),dest:d};}
      return null})()`,
  );
const into = (dest: string, f: string) => dest + '/' + f.split('/').pop();
/** The move or copy run now as plain data. */
const moveNow = (page: Page) =>
  js<{ kind: string; from: string; n: number; rm: boolean; d: number[]; t: number; dur: number; to: string; canvas: string | null; ghosts: number } | null>(
    page,
    "(E=>E&&{kind:E.kind,from:E.from,n:E.n,rm:E.rm,d:E.gs.map(g=>Math.round(g.d*100)/100),t:E.t,dur:E.dur,to:E.to,canvas:document.querySelector('canvas.nova-move')?.className??null,ghosts:document.querySelectorAll('.row.nova-ghost.nova-mv').length})(NOVA.fx)",
  );
/** Starts a move or copy by Nova AI and reads its answer and the run right after it. */
const moveRun = (page: Page, action: 'move' | 'copy', files: string[], dest: string) =>
  js<{ a: Answer; fx: Awaited<ReturnType<typeof moveNow>> }>(
    page,
    `(async()=>{const a=await novaRunTool('files',${JSON.stringify({ action, items: files, to: dest })});const E=NOVA.fx;
      return{a,fx:E&&{kind:E.kind,from:E.from,n:E.n,rm:E.rm,d:E.gs.map(g=>Math.round(g.d*100)/100),t:E.t,dur:E.dur,to:E.to,
        canvas:document.querySelector('canvas.nova-move')?.className??null,ghosts:document.querySelectorAll('.row.nova-ghost.nova-mv').length}}})()`,
  );
/** Nothing of a move or copy left: no run, nothing waiting, no copy, canvas, label or gold mark, no held row, Nova AI at her own brightness. */
const moveGone = (page: Page) =>
  js(page, "[!!NOVA.fx,NOVA.fxW,document.querySelectorAll('.nova-ghost,canvas.nova-move,.nova-mvedge,.nova-mvhl,.nova-mvon').length,NOVA_HOLD.size,NOVA.bright]");
const rowShown = (page: Page, p: string) =>
  js<boolean>(page, `(r=>!!r&&r.parentElement.style.visibility!=='hidden'&&r.parentElement.style.opacity!=='0')(rowFor(${JSON.stringify(p)}))`);

test.describe('Nova AI effects: the move and copy (app)', { tag: ['@app', '@nova', '@sidebar'] }, () => {
  test('a move by Nova AI: the file is moved at once, its row slides along a thread into the folder', async ({ app, sandbox }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await novaReady(page, true);
    const box = path.join(sandbox, 'nova-mv');
    const name = 'nova-move-' + Date.now() + '.txt', file = path.join(box, name);
    write(file, 'move\n');
    fs.mkdirSync(path.join(box, 'dest'), { recursive: true });
    // the folder open in the sidebar's drawer, the file's row and the target folder's row in sight
    await js(page, 'reloadDir(rootPath).then(()=>true)');
    await sideOpen(page, box);
    const row = `rowFor(inDir(inDir(rootPath,'nova-mv'),${JSON.stringify(name)}))`;
    await expect.poll(() => js<boolean>(page, `!!${row}?.getClientRects().length&&!!rowFor(inDir(inDir(rootPath,'nova-mv'),'dest'))`), { timeout: 10_000 }).toBe(true);
    const n0 = await js<number>(page, 'NOVA.fxN');
    // the log's flood guard counts the same level+area+message within 2 s instead of writing it, so an 'effect' line
    // left by the test before (this file's app is shared) would swallow this move's own line: start once it is older
    await expect
      .poll(() => js<number>(page, "Date.now()-Math.max(0,...log.entries().filter(e=>e.area==='nova'&&e.msg.startsWith('effect')).map(e=>e.t))"), { timeout: 5000 })
      .toBeGreaterThan(2100);
    const r = await js<{ a: Answer; kind: string | null }>(
      page,
      `(async()=>{const a=await novaRunTool('files',${JSON.stringify({ action: 'move', items: ['nova-mv/' + name], to: 'nova-mv/dest' })});return{a,kind:NOVA.fx?.kind??null}})()`,
    );
    expect(r.a).toEqual({ ok: true });
    // the move is done when Nova AI answers; the effect plays on (or has just ended on a slow machine)
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.existsSync(path.join(box, 'dest', name))).toBe(true);
    if (r.kind) expect(r.kind).toBe('move');
    await expect.poll(() => js<number>(page, 'NOVA.fxN'), { timeout: 5000 }).toBe(n0 + 1);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'move', from: 'nova', rows: 1, rm: false, cut: false });
    expect(await moveGone(page)).toEqual([false, null, 0, 0, 0]);
    await expect.poll(() => js<boolean>(page, `!${row}`)).toBe(true);
    // the drawer stays where it is (the Fleet Deck never moves on its own); the target folder's row is still there
    expect(await js<string>(page, 'deckLevelPath()')).toBe(box);
    expect(await js<boolean>(page, "!!rowFor(inDir(inDir(rootPath,'nova-mv'),'dest'))")).toBe(true);
    // the log has the effect's counts only, never the name
    expect(await js<boolean>(page, "log.entries().some(e=>e.area==='nova'&&e.msg==='effect'&&e.data?.kind==='move')")).toBe(true);
    expect(await js<boolean>(page, `JSON.stringify(log.entries().filter(e=>e.area==='nova')).includes(${JSON.stringify(name)})`)).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI effects: the move and copy (demo)', { tag: ['@demo', '@nova', '@sidebar'] }, () => {
  test.beforeEach(async ({ preview }) => deckRootLevel(preview.page));
  test('Nova AI moves a file: moved at once, its row slides along the thread into the folder', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const pick = await pickMove(page, 1);
    expect(pick).toBeTruthy();
    const [a] = pick!.files, dest = pick!.dest, moved = into(dest, a);
    const before = await place(page);
    const n0 = await js<number>(page, 'NOVA.fxN');
    const r = await moveRun(page, 'move', [a], dest);
    expect(r.a).toEqual({ ok: true });
    // the file moved at once; the effect only follows
    expect(await inFiles(page, a)).toBe(false);
    expect(await inFiles(page, moved)).toBe(true);
    expect(r.fx).toMatchObject({ kind: 'move', from: 'nova', n: 1, rm: false, d: [0], to: 'folder', canvas: 'nova-move', ghosts: 1 });
    expect(r.fx!.t).toBeLessThan(r.fx!.dur);
    // the row's own place is held, hidden behind its copy, and the folder row carries the gold ring's class
    expect(await rowShown(page, a)).toBe(false);
    expect(await js<string | null>(page, "document.querySelector('#tree .row.nova-mvhl')?.dataset.path??null")).toBe(dest);
    // Nova AI brightens a little as the row arrives
    await expect.poll(() => js<number>(page, 'NOVA.bright'), { timeout: 2000, intervals: [40] }).toBeGreaterThan(0.1);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'move', from: 'nova', rows: 1, rm: false, cut: false });
    expect(await js<number>(page, 'NOVA.fxN')).toBe(n0 + 1);
    expect(await moveGone(page)).toEqual([false, null, 0, 0, 0]);
    expect(await place(page)).toEqual(before);
    await expect.poll(() => hasRow(page, a)).toBe(false);
    // the drawer stays at its level: the folder's row is still there, the file is in it
    expect(await hasRow(page, dest)).toBe(true);
    expect(await inFiles(page, moved)).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('a copy keeps the original row; a translucent twin slides to the folder', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const pick = await pickMove(page, 1);
    const [a] = pick!.files, dest = pick!.dest, copied = into(dest, a);
    const r = await moveRun(page, 'copy', [a], dest);
    expect(r.a).toEqual({ ok: true });
    expect(await inFiles(page, a)).toBe(true);
    expect(await inFiles(page, copied)).toBe(true);
    expect(r.fx).toMatchObject({ kind: 'copy', from: 'nova', n: 1, rm: false, canvas: 'nova-move', ghosts: 1 });
    // the original stays as it is; the twin is translucent
    expect(await rowShown(page, a)).toBe(true);
    expect(await js<number>(page, "parseFloat(document.querySelector('.row.nova-ghost.nova-mv').style.opacity)")).toBeLessThanOrEqual(0.55);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'copy', from: 'nova', rows: 1, rm: false, cut: false });
    expect(await moveGone(page)).toEqual([false, null, 0, 0, 0]);
    expect(await rowShown(page, a)).toBe(true);
    expect(await inFiles(page, copied)).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('several items: one thread, the rows 70 ms apart, all of it under 1.8 s', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const pick = await pickMove(page, 3);
    expect(pick).toBeTruthy();
    const r = await moveRun(page, 'move', pick!.files, pick!.dest);
    expect(r.a).toEqual({ ok: true });
    for (const f of pick!.files) {
      expect(await inFiles(page, f)).toBe(false);
      expect(await inFiles(page, into(pick!.dest, f))).toBe(true);
    }
    expect(r.fx).toMatchObject({ kind: 'move', from: 'nova', n: 3, d: [0, 0.07, 0.14], canvas: 'nova-move', ghosts: 3 });
    expect(await js<number>(page, "document.querySelectorAll('canvas.nova-move').length")).toBe(1);
    expect(r.fx!.dur).toBeLessThan(1.8);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'move', from: 'nova', rows: 3, rm: false, cut: false });
    expect(await moveGone(page)).toEqual([false, null, 0, 0, 0]);
    for (const f of pick!.files) await expect.poll(() => hasRow(page, f)).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('reduced motion: no thread; the row fades out of its place and in at the target (a copy keeps it)', async ({ preview }) => {
    const { page } = preview;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await novaReady(page, true);
      const before = await place(page);
      let pick = await pickMove(page, 1);
      const [a] = pick!.files;
      const r = await moveRun(page, 'move', [a], pick!.dest);
      expect(r.a).toEqual({ ok: true });
      expect(r.fx).toMatchObject({ kind: 'move', from: 'row', rm: true, n: 1, canvas: null, ghosts: 1 });
      expect(await js<string>(page, `rowFor(${JSON.stringify(a)})?.parentElement.style.opacity??'gone'`)).toMatch(/^(0|gone)$/);
      await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
      expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'move', from: 'row', rows: 1, rm: true, cut: false });
      expect(await moveGone(page)).toEqual([false, null, 0, 0, 0]);
      expect(await place(page)).toEqual(before);
      // a copy only fades in at the target: the original stays as it is
      pick = await pickMove(page, 1);
      const [b] = pick!.files;
      const c = await moveRun(page, 'copy', [b], pick!.dest);
      expect(c.fx).toMatchObject({ kind: 'copy', from: 'row', rm: true, canvas: null, ghosts: 1 });
      expect(await rowShown(page, b)).toBe(true);
      await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
      expect(await rowShown(page, b)).toBe(true);
      expect(await js<number>(page, 'NOVA.bright')).toBe(0);
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Nova AI hidden: the thread starts at NOVA AI, over the top bar; a show ends it at once', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, false);
    let pick = await pickMove(page, 1);
    const r = await moveRun(page, 'copy', pick!.files, pick!.dest);
    expect(r.a).toEqual({ ok: true });
    expect(r.fx).toMatchObject({ kind: 'copy', from: 'button', canvas: 'nova-move top' });
    // it starts at the button: the thread's first point is within a few px of the button's middle
    expect(await js<number>(page, '(b=>Math.hypot(NOVA.fx.tq.ax-b.x,NOVA.fx.tq.ay-b.y))(novaBtnPt())')).toBeLessThan(14);
    expect(await js<boolean>(page, 'NOVA.el.hidden')).toBe(true);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'copy', from: 'button', rows: 1, rm: false, cut: false });
    expect(await moveGone(page)).toEqual([false, null, 0, 0, 0]);
    // a show while a move plays ends it at once: the row is gone, the file is in the folder
    pick = await pickMove(page, 1);
    const [a] = pick!.files;
    expect((await moveRun(page, 'move', [a], pick!.dest)).fx).toMatchObject({ kind: 'move', from: 'button' });
    await js(page, 'novaShow(true);true');
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'move', from: 'button', rows: 1, rm: false, cut: true });
    expect(await moveGone(page)).toEqual([false, null, 0, 0, 0]);
    await expect.poll(() => hasRow(page, a)).toBe(false);
    expect(await inFiles(page, into(pick!.dest, a))).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('the sidebar hidden: no run, only the NOVA AI button rings; the file still moves', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const pick = await pickMove(page, 1);
    const [a] = pick!.files;
    await js(page, 'setHidden(true);true');
    try {
      const r = await moveRun(page, 'move', [a], pick!.dest);
      expect(r.a).toEqual({ ok: true });
      expect(r.fx).toBeNull();
      expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'move', from: 'button', rows: 0, rm: false, cut: false });
      expect(await inFiles(page, into(pick!.dest, a))).toBe(true);
      expect(await moveGone(page)).toEqual([false, null, 0, 0, 0]);
    } finally {
      await js(page, 'setHidden(false);true');
    }
    expect(preview.consoleErrors).toEqual([]);
  });
});

/** Nova AI's search (search_files: names, or text with kind text) and, in the same task as its answer, the search bar's rows and the run. */
const searchRun = (page: Page, name: string, args: unknown) =>
  js<{ a: Answer; open: boolean; rows: number; fx: { kind: string; from: string; mode: string; n: number; land: boolean; rm: boolean; canvas: string | null } | null }>(
    page,
    `(async()=>{const a=await novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)});const E=NOVA.fx;
      return{a,open:!!SP.open,rows:SP.el.querySelectorAll(SP.mode==='names'?'.sp-names .sp-nr':'.sp-vs .sp-vr').length,
        fx:E&&{kind:E.kind,from:E.from,mode:E.mode,n:E.n,land:E.land,rm:E.rm,canvas:document.querySelector('canvas.nova-search')?.className??null}}})()`,
  );
/** No search run left: no run, no canvas, no ripple class on the bar, no row with the run's opacity, translate or ring. */
const searchGone = (page: Page) =>
  js(
    page,
    "[!!NOVA.fx,document.querySelectorAll('canvas.nova-search').length,!!SP.el?.classList.contains('nova-sr'),[...document.querySelectorAll('.sp-nr,.sp-vr')].filter(r=>r.style.opacity||r.style.translate||r.style.getPropertyValue('--hl')).length]",
  );

test.describe('Nova AI effects: the search ripple (app)', { tag: ['@app', '@nova', '@search'] }, () => {
  test('search_files: the results are in the bar when Nova AI answers and the thread ripples down them', async ({ app }) => {
    test.setTimeout(60_000);
    const { page } = app;
    await novaReady(page, true);
    // the log's flood guard counts the same level+area+message within 2 s instead of writing it: the move test before
    // (this file's app is shared) leaves an 'effect' line that would swallow this search's own, so start once it is older
    await expect
      .poll(() => js<number>(page, "Date.now()-Math.max(0,...log.entries().filter(e=>e.area==='nova'&&e.msg.startsWith('effect')).map(e=>e.t))"), { timeout: 5000 })
      .toBeGreaterThan(2100);
    const n0 = await js<number>(page, 'NOVA.fxN');
    const r = await searchRun(page, 'search_files', { query: 'app.js' });
    expect(r.a.ok).toBe(true);
    expect(r.open).toBe(true);
    await expect.poll(() => js<number>(page, 'NOVA.fxN'), { timeout: 5000 }).toBeGreaterThan(n0);
    expect(await js(page, 'NOVA.fxLast')).toMatchObject({ kind: 'search', from: 'nova', mode: 'names', rm: false, cut: false });
    expect(await searchGone(page)).toEqual([false, 0, false, 0]);
    // the log has the effect's counts only, never what was searched
    expect(await js<boolean>(page, "log.entries().some(e=>e.area==='nova'&&e.msg==='effect'&&e.data?.kind==='search')")).toBe(true);
    expect(await js<boolean>(page, "JSON.stringify(log.entries().filter(e=>e.area==='nova')).includes('app.js')")).toBe(false);
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe('Nova AI effects: the search ripple (demo)', { tag: ['@demo', '@nova', '@search'] }, () => {
  test('a Nova AI search: the results are there at once, the thread steps down them 40 ms apart, then all of it goes', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const r = await searchRun(page, 'search_files', { query: 'read' });
    expect(r.a.ok).toBe(true);
    // the bar is open with its rows in the page when Nova AI answers; the run started with them (never the other way round)
    expect(r.open).toBe(true);
    expect(r.rows).toBeGreaterThan(1);
    expect(r.fx).toEqual({ kind: 'search', from: 'nova', mode: 'names', n: Math.min(r.rows, 7), land: true, rm: false, canvas: 'nova-search' });
    // each row lands 40 ms after the one above it: the top one is in while a lower one still fades in
    await expect.poll(() => js<boolean>(page, "(rs=>rs[0].style.opacity===''&&!!rs[0].style.getPropertyValue('--hl'))([...SP.nl.querySelectorAll('.sp-nr')])"), { timeout: 1000 }).toBe(true);
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'search', from: 'nova', mode: 'names', rows: r.fx!.n, rm: false, cut: false });
    expect(await searchGone(page)).toEqual([false, 0, false, 0]);
    expect(await js<number>(page, 'NOVA.bright')).toBe(0);
    // the rows are all there, fully shown
    expect(await js<number>(page, "[...SP.nl.querySelectorAll('.sp-nr')].filter(r=>getComputedStyle(r).opacity==='1').length")).toBe(r.rows);
    // search in files too: the matches' rows ripple (they come in a frame later, streamed)
    const n0 = await js<number>(page, 'NOVA.fxN');
    const c = await searchRun(page, 'search_files', { query: 'import', kind: 'text' });
    expect(c.a.ok).toBe(true);
    await expect.poll(() => js<number>(page, 'NOVA.fxN'), { timeout: 4000 }).toBe(n0 + 1);
    expect(await js(page, 'NOVA.fxLast')).toMatchObject({ kind: 'search', from: 'nova', mode: 'content', rm: false, cut: false });
    expect(await searchGone(page)).toEqual([false, 0, false, 0]);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("the user's own search: no ripple", async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const n0 = await js<number>(page, 'NOVA.fxN');
    await js(page, "(async()=>{HK_RUN['search.names']();SP.inp.value='read';await spNames('read');return true})()");
    expect(await js<number>(page, 'SP.nl.querySelectorAll(".sp-nr").length')).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    expect(await js<number>(page, 'NOVA.fxN')).toBe(n0);
    expect(await js<boolean>(page, 'NOVA.fx===null')).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('reduced motion: no thread, no rings, no landing; only the top result highlights and fades', async ({ preview }) => {
    const { page } = preview;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await novaReady(page, true);
      const r = await searchRun(page, 'search_files', { query: 'read' });
      expect(r.fx).toEqual({ kind: 'search', from: 'row', mode: 'names', n: Math.min(r.rows, 7), land: false, rm: true, canvas: null });
      await expect.poll(() => js<number>(page, "+(SP.nl.querySelector('.sp-nr').style.getPropertyValue('--hl')||0)"), { timeout: 1000 }).toBeGreaterThan(0.5);
      // only the top one, and no row ever hidden
      expect(await js<number>(page, "[...SP.nl.querySelectorAll('.sp-nr')].slice(1).filter(r=>r.style.getPropertyValue('--hl')||r.style.opacity).length")).toBe(0);
      await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 3000 }).toBe(true);
      expect(await js(page, 'NOVA.fxLast')).toEqual({ kind: 'search', from: 'row', mode: 'names', rows: r.fx!.n, rm: true, cut: false });
      expect(await searchGone(page)).toEqual([false, 0, false, 0]);
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Nova AI hidden: the thread starts at NOVA AI, over the top bar; closing the bar ends it', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, false);
    const r = await searchRun(page, 'search_files', { query: 'read' });
    expect(r.fx).toMatchObject({ kind: 'search', from: 'button', mode: 'names', land: true, canvas: 'nova-search top' });
    // it starts at the button: its first dot is within a few px of the button's middle
    expect(await js<number>(page, '(b=>Math.hypot(NOVA.fx.q.ax-b.x,NOVA.fx.q.ay-b.y))(novaBtnPt())')).toBeLessThan(14);
    await js(page, 'spClose(true);true');
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 1000 }).toBe(true);
    expect(await js(page, 'NOVA.fxLast')).toMatchObject({ kind: 'search', from: 'button', cut: false });
    expect(await searchGone(page)).toEqual([false, 0, false, 0]);
    expect(preview.consoleErrors).toEqual([]);
  });
});

/** A tool call and, in the same task as its answer, the failure run (NOVA.ff) and how many failures showed. */
const failRun = (page: Page, name: string, args: unknown) =>
  js<{ a: Answer & { choices?: string[] }; ff: { rm: boolean; why: string } | null; n: number }>(
    page,
    `(async()=>{const n0=NOVA.ffN;const a=await novaRunTool(${JSON.stringify(name)},${JSON.stringify(args)});const F=NOVA.ff;
      return{a,ff:F&&{rm:F.rm,why:F.why},n:NOVA.ffN-n0+(F?1:0)}})()`,
  );
/** Nova AI as she was: no failure running, no tint, scatter or dip, no ring on NOVA AI. */
const failGone = (page: Page) => js(page, "[!!NOVA.ff,NOVA.tint,NOVA.spread,NOVA.dip,!!NOVA.btn?.classList.contains('fail')]");

test.describe('Nova AI effects: the failure scatter (demo)', { tag: ['@demo', '@nova'] }, () => {
  test('a tool error: the dots scatter and turn warm orange, then regather into gold within about 0.7 s', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const r = await failRun(page, 'open_file', { path_or_name: 'no-such-file-zzz.txt' });
    expect(r.a.error).toBeTruthy();
    // the answer is not held up: the failure starts with it
    expect(r.ff).toEqual({ rm: false, why: 'tool' });
    await expect.poll(() => js<boolean>(page, 'NOVA.spread>.3&&NOVA.tint>.3'), { timeout: 1000 }).toBe(true);
    await expect.poll(() => js<boolean>(page, 'NOVA.ff===null'), { timeout: 2000 }).toBe(true);
    expect(await js(page, 'NOVA.ffLast')).toEqual({ kind: 'fail', from: 'nova', rm: false, why: 'tool', cut: false });
    expect(await failGone(page)).toEqual([false, 0, 0, 0, false]);
    // a failure plays beside a queued effect and never waits for it or holds it up
    const wid = await termWid(page);
    expect(await js<boolean>(page, `NOVA.point(['${wid}'])`)).toBe(true);
    const f = await failRun(page, 'open_file', { path_or_name: 'no-such-file-zzz.txt' });
    expect(f.ff).toEqual({ rm: false, why: 'tool' });
    expect(await js<string>(page, 'NOVA.fx?.kind')).toBe('thread');
    expect(await js(page, 'NOVA.fxW')).toBeNull();
    // the log has the effect's kind and counts, never the answer
    expect(await js<boolean>(page, "log.entries().some(e=>e.area==='nova'&&e.msg==='effect'&&e.data?.kind==='fail')")).toBe(true);
    expect(await js<boolean>(page, "JSON.stringify(log.entries().filter(e=>e.area==='nova')).includes('no-such-file')")).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('an approval request, a "which one?" and a call off are no failure', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    const wid = await termWid(page);
    // Ctrl+C in a terminal waits for the user's spoken approval
    const ask = await failRun(page, 'nova_action', { id: 'term.ctrlc', window: [wid] });
    expect(ask.a.needs_approval).toBe(true);
    expect(ask.n).toBe(0);
    // asked again before the user approved: the approval's own talk, still no failure
    const again = await js<{ a: Answer; n: number }>(
      page,
      // (a call whose time is used up: novaLeft gives it no wait for the approval)
      `(async()=>{const n0=NOVA.ffN;try{const a=await novaRunTool('nova_action',{id:'term.ctrlc',window:['${wid}']},{cancelled:false,t0:performance.now()-1e6});return{a,n:NOVA.ffN-n0+(NOVA.ff?1:0)}}finally{NAP.apr=null}})()`,
    );
    expect(again.a.error).toContain('approval');
    expect(again.n).toBe(0);
    // two windows fit the name: Nova AI asks which one
    const which = await failRun(page, 'nova_action', { id: 'win.focus', window: ['nebula'] });
    expect(which.a.choices!.length).toBe(2);
    expect(which.n).toBe(0);
    // called off by Rust
    const off = await js<number>(page, "(async()=>{const n0=NOVA.ffN;await novaRunTool('open_file',{path_or_name:'zzz-nothing'},{cancelled:true});return NOVA.ffN-n0+(NOVA.ff?1:0)})()");
    expect(off).toBe(0);
    expect(await failGone(page)).toEqual([false, 0, 0, 0, false]);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("Google's errors in a talk scatter her; a step down to another model does not", async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    // the session's notices as Rust sends them (a live talk faked for the page)
    const notice = (kind: string) =>
      js<number>(page, `(()=>{const n0=NOVA.ffN,was=NOVA.live;NOVA.live=true;try{novaEvent(NOVA.sess,{t:'notice',kind:'${kind}',text:'x'})}finally{NOVA.live=was}
        const n=NOVA.ffN-n0+(NOVA.ff?1:0);if(NOVA.ff)novaFailEnd(false);return n})()`);
    for (const k of ['offline', 'failed', 'out', 'refused', 'reconnected']) expect(await notice(k), k).toBe(1);
    for (const k of ['stepdown', 'text', 'device', 'paused', 'resumed']) expect(await notice(k), k).toBe(0);
    expect(preview.consoleErrors).toEqual([]);
  });

  test('reduced motion: no scatter, the warm tint fades in and out with a small dip of the glow', async ({ preview }) => {
    const { page } = preview;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try {
      await novaReady(page, true);
      const r = await failRun(page, 'open_file', { path_or_name: 'no-such-file-zzz.txt' });
      expect(r.ff).toEqual({ rm: true, why: 'tool' });
      await expect.poll(() => js<boolean>(page, 'NOVA.tint>.3&&NOVA.dip>.1'), { timeout: 1000 }).toBe(true);
      expect(await js<number>(page, 'NOVA.spread')).toBe(0);
      await expect.poll(() => js<boolean>(page, 'NOVA.ff===null'), { timeout: 2000 }).toBe(true);
      expect(await js(page, 'NOVA.ffLast')).toEqual({ kind: 'fail', from: 'nova', rm: true, why: 'tool', cut: false });
      expect(await failGone(page)).toEqual([false, 0, 0, 0, false]);
    } finally {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
    expect(preview.consoleErrors).toEqual([]);
  });

  test('Nova AI hidden: a short warm ring on NOVA AI (the hub while docked) instead; a hide during the scatter ends it at once', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, false);
    const r = await failRun(page, 'open_file', { path_or_name: 'no-such-file-zzz.txt' });
    expect(r.ff).toBeNull();
    expect(r.n).toBe(1);
    expect(await js(page, 'NOVA.ffLast')).toEqual({ kind: 'fail', from: 'button', rm: false, why: 'tool', cut: false });
    expect(await js<boolean>(page, "novaRingEl().classList.contains('fail')")).toBe(true);
    await expect.poll(() => js<boolean>(page, "novaRingEl().classList.contains('fail')"), { timeout: 2000 }).toBe(false);
    // shown, a hide mid-scatter ends it at once
    await novaReady(page, true);
    expect((await failRun(page, 'open_file', { path_or_name: 'no-such-file-zzz.txt' })).ff).toEqual({ rm: false, why: 'tool' });
    await js(page, 'novaShow(false);true');
    expect(await js(page, 'NOVA.ffLast')).toEqual({ kind: 'fail', from: 'nova', rm: false, why: 'tool', cut: true });
    expect(await failGone(page)).toEqual([false, 0, 0, 0, false]);
    expect(preview.consoleErrors).toEqual([]);
  });
});

/*
 * With the Fleet Deck on (spec 1.8): a row is in sight when its folder is open in the drawer; one in a closed folder is not
 * (the black hole plays where Nova AI is), and a move into the project's own folder or outside it lands on the back button.
 */
test.describe('Nova AI effects with the Fleet Deck (demo)', { tag: ['@demo', '@nova', '@sidebar'] }, () => {
  async function deckAt(page: Page, sub: string) {
    await js(page, 'SET.deck=true,applySettings()');
    await expect.poll(() => js<boolean>(page, 'DECK.on&&!!document.querySelector("#deck-list .pcard")'), { timeout: 20_000 }).toBe(true);
    await js(page, `deckStep(DEMO_ROOT,${JSON.stringify(sub)},'click')`);
    await expect.poll(() => js<string>(page, `DECK.view+":"+!!rowFor(DEMO_ROOT+'/'+${JSON.stringify(sub)})?.classList.contains('open')`)).toBe('drawer:true');
    await expect.poll(() => js<number>(page, "document.querySelectorAll('#tree .row').length")).toBeGreaterThan(0);
    await page.waitForTimeout(450);
  }
  test('the black hole of a row in an open folder plays from Nova AI; of one in a closed folder where Nova AI is', async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    await deckAt(page, 'src');
    const here = await js<string>(page, "DEMO_ROOT+'/src/index.ts'"), other = await js<string>(page, "DEMO_ROOT+'/styles/main.css'");
    expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(here)}])`)).toBe(true);
    expect(await js(page, '({kind:NOVA.fx.kind,from:NOVA.fx.from,n:NOVA.fx.n})')).toEqual({ kind: 'hole', from: 'nova', n: 1 });
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 8000 }).toBe(true);
    expect(await js<boolean>(page, `NOVA.hole([${JSON.stringify(other)}])`)).toBe(true);
    expect(await js(page, '({kind:NOVA.fx.kind,from:NOVA.fx.from,n:NOVA.fx.n})')).toEqual({ kind: 'hole', from: 'here', n: 0 });
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 8000 }).toBe(true);
    expect(await inFiles(page, here)).toBe(false);
    expect(await inFiles(page, other)).toBe(false);
    expect(preview.consoleErrors).toEqual([]);
  });

  test("a Nova AI move into the project's own folder anchors at the back button", async ({ preview }) => {
    const { page } = preview;
    await novaReady(page, true);
    await deckAt(page, 'src');
    const a = await js<string>(page, "DEMO_ROOT+'/src/index.ts'"), dest = await js<string>(page, 'DEMO_ROOT');
    const r = await moveRun(page, 'move', [a], dest);
    expect(r.a).toEqual({ ok: true });
    expect(r.fx).toMatchObject({ kind: 'move', from: 'nova', n: 1, to: 'back' });
    await expect.poll(() => js<boolean>(page, 'NOVA.fx===null'), { timeout: 4000 }).toBe(true);
    expect(await inFiles(page, into(dest, a))).toBe(true);
    expect(preview.consoleErrors).toEqual([]);
  });
});
