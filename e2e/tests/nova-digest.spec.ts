import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { logFiles, sandboxLogs } from '../fixtures/paths';
import { editPermission, lines, permission, realIdle, working } from '../fixtures/tui-samples';

/**
 * Nova AI's digest (round 67 F; spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Digest glance";
 * plan docs/superpowers/plans/2026-12-10-nova-surface-slice-3.md, Task 3): the event ring DG (part 7693) that the
 * cockpit's confirmed notes (ckNotify: done, failed, waiting), its state changes (a question answered), the remote
 * status poll (CI, deploys) and the jobs view's refresh feed. Memory only, newest first, at most 200 events, nothing of
 * Claude's text. Away detection: coming back after 5 minutes with new events lands the digest chip. Times read nsClock(),
 * so the tests move time with NS.skew. Every test runs in the app and the demo.
 */

type Body = (page: Page, errors: string[]) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof dgPush==="function"'), { timeout: 30_000 }).toBe(true);
}
/** An empty ring, no subscribers from a test, the clock back to now, the digest chip gone. */
async function reset(page: Page) {
  await js(page, `(()=>{NS.skew=0;DG.ev=[];DG.from=0;DG.awayAt=0;DG.open=null;DG.subs=DG.subs.filter(f=>!f.__test);
    if(globalThis.__dgLand0){dgLand=__dgLand0;delete globalThis.__dgLand0;}
    if(globalThis.__ckF0){ckFocus=__ckF0;delete globalThis.__ckF0;}
    if(globalThis.__li0){log.info=__li0;delete globalThis.__li0;}
    if(globalThis.__nps0){nsPaintSoon=__nps0;delete globalThis.__nps0;}
    if(globalThis.__nc){nsChime=__nc;delete globalThis.__nc;}
    clearTimeout(DG.gT);DG.gT=0;DG.batch=[];delete SET.novaDone;for(const k of ['novaTellFail','novaTellCi','novaTellTime'])delete SET[k];SET.novaTellDone='chime';SET.novaTellAsk='off';SET.novaDnd=false;SET.novaQuiet=false;SET.novaQFrom='22:00';SET.novaQTo='07:00';
    if(globalThis.__dq0){dgQueue=__dq0;delete globalThis.__dq0;}
    DG.q.length=0;clearTimeout(DG.qT);DG.qT=0;
    if(globalThis.__cue0){desktop.nova.novaCue=__cue0;delete globalThis.__cue0;}
    if(globalThis.__say0){desktop.nova.novaSay=__say0;delete globalThis.__say0;}
    if(globalThis.__inTalk){NOVA.live=false;NOVA.state='resting';NOVA.heardAt=0;NOVA.wakeWait=false;NOVA.sess=__inTalk.sess;NOVA.lang=__inTalk.lang;
      NAP.apr=null;if(__inTalk.nova===undefined)delete SET.nova;else SET.nova=__inTalk.nova;delete globalThis.__inTalk;}
    if(globalThis.__ds0){dgSilent=__ds0;delete globalThis.__ds0;}
    if(globalThis.__tt0){desktop.nova.novaTextTurn=__tt0;delete globalThis.__tt0;}
    if(DG.qt){clearTimeout(DG.qtT);DG.qt.classList.remove('on','inc');}
    for(const e of document.querySelectorAll('.qglow'))e.classList.remove('qglow');
    const c=NS.chips.get('digest');if(c){c.card?.remove();c.btn.remove();NS.chips.delete('digest');if(NS.el)nsRender();}return true;})()`);
}
/** The surface's clock moved to today at h:m local (NS.skew; reset puts it back). */
const at = (page: Page, h: number, m: number) =>
  js(page, `(()=>{const d=new Date();d.setHours(${h},${m},0,0);NS.skew=d.getTime()-Date.now();return true;})()`);
/** The digest's log lines (digest {op, n}), kept from here on (reset restores log.info). */
const logDigest = (page: Page) =>
  js(page, "globalThis.__dgLog=[];globalThis.__li0=log.info;log.info=(a,m,d)=>{if(a==='nova'&&m==='digest')__dgLog.push(d);return __li0(a,m,d);};true");
/** dgLand replaced by a counter (restored by reset). */
const spyLand = (page: Page) => js(page, 'globalThis.__dgLand0=dgLand;globalThis.__dgLands=0;dgLand=()=>{__dgLands++;};true');
const lands = (page: Page) => js<number>(page, '__dgLands');
/** A Claude window in the sidebar folder (its program never matters here: the tests call the cockpit's notes directly). */
const newClaude = (page: Page) =>
  js<number>(page, '(globalThis.__dgT||=[]).push((t=>{ckOf(t);return t;})(openAgent(rootPath,{cmd:CK.agentCmd(),w:900,h:420})))-1');
async function noClaude(page: Page) {
  await js(page, "tiles.filter(t=>t.kind==='agent').forEach(t=>closeTile(t));globalThis.__dgT=[];true");
  await expect.poll(() => js<number>(page, "tiles.filter(t=>t.kind==='agent').length")).toBe(0);
}
const notify = (page: Page, i: number, kind: string, text = '') =>
  js(page, `(()=>{ckNotify(__dgT[${i}],${JSON.stringify(kind)},${JSON.stringify(text)});return true;})()`);

bodies.push(['a finished session lands in the ring with its window name and no Claude text', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newClaude(page);
    await notify(page, i, 'done', 'tests fixed, 13 passed');
    const e = await js<any>(page, `(()=>{const t=__dgT[${i}],e=DG.ev[0];return {n:DG.ev.length,k:e.k,src:e.src,name:e.name===ckName(t),wid:e.wid===t.wid,answered:e.answered};})()`);
    expect(e).toEqual({ n: 1, k: 'done', src: 'agent', name: true, wid: true, answered: false });
    expect(await js<string>(page, 'JSON.stringify(DG.ev)')).not.toContain('tests fixed');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a muted window still lands in the ring, silently', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newClaude(page);
    await js(page, `(()=>{globalThis.__dgGot=[];const f=x=>__dgGot.push({k:x.e.k,quiet:x.quiet});f.__test=true;dgOnNew(f);__dgT[${i}].ag.muted=true;return true;})()`);
    await notify(page, i, 'failed', 'boom');
    expect(await js<string>(page, 'DG.ev[0]?.k')).toBe('fail');
    expect(await js<any[]>(page, '__dgGot')).toEqual([{ k: 'fail', quiet: true }]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the same window finishing twice in 10 s is one event', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await notify(page, i, 'done');
    expect(await js<number>(page, 'DG.ev.length')).toBe(1);
    // a different kind from the same window is its own event
    await notify(page, i, 'waiting');
    expect(await js<number>(page, 'DG.ev.length')).toBe(2);
    await js(page, 'NS.skew+=11000;true');
    await notify(page, i, 'done');
    expect(await js<string[]>(page, 'DG.ev.map(e=>e.k)')).toEqual(['done', 'ask', 'done']);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the ring keeps 200 events, newest first', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const r = await js<any>(page, `(()=>{for(let n=0;n<230;n++)dgPush({id:++DG.seq,k:'ci',at:nsClock()+n,ok:true,src:'remote',top:'x'+n,name:'x'+n,answered:false},false);
      return {n:DG.ev.length,first:DG.ev[0].name,last:DG.ev[DG.ev.length-1].name};})()`);
    expect(r).toEqual({ n: 200, first: 'x229', last: 'x30' });
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['coming back after 5 minutes away brings the digest chip with its count', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newClaude(page);
    const j = await newClaude(page);
    // the afternoon, so the chip reads its count (in the morning, after a night away, it reads Morning)
    await at(page, 14, 0);
    await js(page, 'dgAway(nsClock());true');
    await notify(page, i, 'done');
    await notify(page, j, 'failed');
    await js(page, 'NS.skew+=300000;dgBack(nsClock());true');
    const chip = page.locator('.ns-chip[data-kind=digest]');
    await expect(chip).toHaveClass(/\bnew\b/);
    // the visible label is the count; the tip (and so the aria-label) says what it is
    await expect(chip.locator('.ns-l')).toHaveText('2 new');
    await expect(chip).toHaveAttribute('aria-label', 'While you were away: 2 new');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['coming back after 4 minutes brings nothing', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyLand(page);
    const i = await newClaude(page);
    await js(page, 'dgAway(nsClock());true');
    await notify(page, i, 'done');
    await js(page, 'NS.skew+=240000;dgBack(nsClock());true');
    expect(await lands(page)).toBe(0);
    expect(await js<number>(page, 'DG.from')).toBe(0);
    // 5 minutes lands it (the stub, until the digest kind)
    await js(page, 'dgAway(nsClock());true');
    await js(page, 'NS.skew+=10000;true');
    await notify(page, i, 'done');
    await js(page, 'NS.skew+=300000;dgBack(nsClock());true');
    expect(await lands(page)).toBe(1);
    expect(await js<boolean>(page, 'DG.from>0')).toBe(true);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['coming back with no events brings nothing', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyLand(page);
    await js(page, 'dgAway(nsClock());NS.skew+=3600000;dgBack(nsClock());true');
    expect(await lands(page)).toBe(0);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a blur while the page still has the focus (a preview frame took it) starts no absence', async (page, errors) => {
  await ready(page);
  await reset(page);
  const tick = () => js<number>(page, 'new Promise(r=>setTimeout(()=>r(DG.awayAt),30))');
  try {
    expect(await js<boolean>(page, 'document.hidden')).toBe(false);
    // the focus moved into a frame of Nova's own: document.hasFocus() is true again one tick later
    await js(page, "document.hasFocus=()=>true;DG.awayAt=0;dispatchEvent(new Event('blur'));true");
    expect(await tick()).toBe(0);
    // the focus left Nova: an absence starts
    await js(page, "document.hasFocus=()=>false;dispatchEvent(new Event('blur'));true");
    expect(await tick()).toBeGreaterThan(0);
  } finally {
    await js(page, 'delete document.hasFocus;DG.awayAt=0;true');
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a CI run that turns red and a deploy land in the ring; the first read only seeds', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const top = JSON.stringify('C:\\Code\\nebula-app');
    await js(page, `dgRemote(${top},undefined,{ci:{state:'fail',url:'https://github.com/x/actions'},deploy:{state:'ok'}});true`);
    expect(await js<number>(page, 'DG.ev.length')).toBe(0);
    await js(page, `dgRemote(${top},{ci:{state:'ok'}},{ci:{state:'fail',url:'https://github.com/x/actions'}});true`);
    expect(await js<any>(page, '({k:DG.ev[0].k,ok:DG.ev[0].ok,src:DG.ev[0].src,name:DG.ev[0].name,url:DG.ev[0].url})')).toEqual({
      k: 'ci', ok: false, src: 'remote', name: 'nebula-app', url: 'https://github.com/x/actions' });
    await js(page, `dgRemote(${top},{deploy:{state:'running'}},{deploy:{state:'ok',url:'javascript:alert(1)'}});true`);
    expect(await js<any>(page, '({k:DG.ev[0].k,ok:DG.ev[0].ok,url:DG.ev[0].url??null})')).toEqual({ k: 'deploy', ok: true, url: null });
    await js(page, `dgRemote(${top},{deploy:{state:'ok'}},{deploy:{state:'running'}});true`);
    expect(await js<number>(page, 'DG.ev.length')).toBe(2);
    // a read without CI for a moment, then the same red run again: no second event
    await js(page, `dgRemote(${top},{ci:null},{ci:{state:'fail'}});true`);
    expect(await js<number>(page, 'DG.ev.length')).toBe(2);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a job result lands in the ring after the first read', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const a = [{ id: 'a', name: 'Backup', lastAt: '2026-12-10T08:00:00', lastResult: 0 }, { id: 'b', name: 'Clean', lastAt: null, lastResult: null }];
    const b = [{ id: 'a', name: 'Backup', lastAt: '2026-12-10T09:00:00', lastResult: 0 }, { id: 'b', name: 'Clean', lastAt: '2026-12-10T09:05:00', lastResult: 1 }];
    await js(page, `dgJobs(undefined,${JSON.stringify(a)});true`);
    expect(await js<number>(page, 'DG.ev.length')).toBe(0);
    await js(page, `dgJobs(${JSON.stringify(a)},${JSON.stringify(a)});true`);
    expect(await js<number>(page, 'DG.ev.length')).toBe(0);
    await js(page, `dgJobs(${JSON.stringify(a)},${JSON.stringify(b)});true`);
    const ev = await js<any[]>(page, 'DG.ev.map(e=>({k:e.k,ok:e.ok,src:e.src,name:e.name}))');
    expect(ev).toHaveLength(2);
    expect(ev).toContainEqual({ k: 'done', ok: true, src: 'job', name: 'Backup' });
    expect(ev).toContainEqual({ k: 'fail', ok: false, src: 'job', name: 'Clean' });
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* ---- ask rows: Claude windows cut off from their program (as nova-pad.spec.ts): the test draws Claude Code's screens
   and records what Nova writes ---- */
const ESC = '\x1b';
const screen = (s: string) => `${ESC}[?2004h${ESC}[2J${ESC}[3J${ESC}[H` + lines(s).join('\r\n');
const OWN = "t=>{t.sent=[];t.sess.write=d=>{t.sent.push(d);};const w=t.term.write.bind(t.term);t.rawWrite=w;t.term.write=(d,cb)=>{if(typeof cb==='function')cb();};return t;}";
const put = (page: Page, i: number, s: string) =>
  page.evaluate(([n, x]) => new Promise<void>((ok) => (globalThis as any).eval(`__dgT[${n}]`).rawWrite(x, ok)), [i, s] as [number, string]);
const read = (page: Page, i: number) => js<string>(page, `(()=>{const t=__dgT[${i}];ckApply(t,AGP.screen(ckLines(t)));return t.ag.st;})()`);
/** A Claude window idle at its input box; in the app the start command Nova types first is waited for and forgotten. */
async function ownClaude(page: Page): Promise<number> {
  const i = await js<number>(page, `(globalThis.__dgT||=[]).push((${OWN})(openAgent(rootPath,{cmd:CK.agentCmd(),w:900,h:420})))-1`);
  if (await js<boolean>(page, 'IN_TAURI')) {
    await expect.poll(() => js<boolean>(page, `__dgT[${i}].sent.some(d=>d.endsWith('\\r')&&!d.startsWith('\\x1b'))`), { timeout: 20_000 }).toBe(true);
    await js(page, `__dgT[${i}].sent=[];true`);
  }
  await put(page, i, screen(realIdle));
  await expect.poll(() => js<boolean>(page, `AGP.screen(ckLines(__dgT[${i}])).box`)).toBe(true);
  return i;
}
/** The window shows a question and the cockpit reads it: the ask lands in the ring through ckApply's own note. */
async function asks(page: Page, i: number, s: string) {
  await put(page, i, screen(s));
  await expect.poll(() => read(page, i)).toBe('waiting');
}
const askRows = (page: Page, i: number) => js<boolean[]>(page, `DG.ev.filter(e=>e.k==='ask'&&e.wid===__dgT[${i}].wid).map(e=>e.answered)`);

bodies.push(['an ask keeps no question, option or command text', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    expect(await askRows(page, i)).toEqual([false]);
    const ring = await js<string>(page, 'JSON.stringify(DG.ev)');
    for (const bit of ['git push origin main', 'Push the commit', 'Do you want to proceed', "don't ask again", 'tell Claude what to do'])
      expect(ring).not.toContain(bit);
    expect(await js<boolean>(page, `typeof DG.ev[0].askH==='number'&&!('askKey' in DG.ev[0])`)).toBe(true);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['an answer through Nova marks its ask row answered', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    expect(await js<boolean>(page, `ckTryAnswer(__dgT[${i}],__dgT[${i}].ag.askKey,{opt:1})`)).toBe(true);
    expect(await askRows(page, i)).toEqual([true]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['an answer typed in the terminal marks the row; Esc does not', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    // Esc: the question goes and the window is idle again: no answer was seen, the row stays as it was
    await asks(page, i, permission);
    await put(page, i, screen(realIdle));
    await expect.poll(() => read(page, i)).not.toBe('waiting');
    expect(await askRows(page, i)).toEqual([false]);
    // a question answered in the terminal: straight from waiting into work
    await js(page, 'NS.skew+=11000;true');
    await asks(page, i, editPermission);
    await put(page, i, screen(working));
    await expect.poll(() => read(page, i)).toBe('working');
    expect(await askRows(page, i)).toEqual([true, false]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a new question 5 s after an answered one is its own row', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    expect(await js<boolean>(page, `ckTryAnswer(__dgT[${i}],__dgT[${i}].ag.askKey,{opt:1})`)).toBe(true);
    await js(page, 'NS.skew+=5000;true');
    await asks(page, i, editPermission);
    expect(await askRows(page, i)).toEqual([false, true]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* ---- the digest card (round 67 F, plan Task 4) ---- */
const card = (page: Page) => page.locator('.ns-card[data-kind=digest]');
const tilesOf = (page: Page) => card(page).locator('.ns-dg-tile');
/** Events straight into the ring since a minute ago: done twice (windows i and j), failed, a question, a CI run. */
async function fiveEvents(page: Page, i: number, j: number) {
  await js(page, `(()=>{const t=__dgT[${i}],u=__dgT[${j}],now=nsClock();DG.from=now-60000;
    const a=(w,k,x)=>dgPush({k,at:now-1000*(10-x),wid:w.wid,name:ckName(w),src:'agent',answered:false,...(k==='ask'?{askH:dgHash('q')}:{dur:65000})},false);
    a(t,'done',1);a(u,'done',2);a(t,'fail',3);a(u,'ask',4);
    dgPush({k:'ci',at:now-5000,name:'nebula-app',ok:false,src:'remote',top:'C:\\\\Code\\\\nebula-app',answered:false},false);return true;})()`);
}
const openDigest = async (page: Page) => {
  await js(page, "dgLand();nsOpen('digest');true");
  await expect(card(page)).toBeVisible();
};

bodies.push(['the digest card shows tiles by kind and opens their rows', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newClaude(page);
    const j = await newClaude(page);
    await fiveEvents(page, i, j);
    await openDigest(page);
    // the question of window j is not on its screen (no window waits on it): a plain row, not counted as waiting
    await expect(tilesOf(page).locator('.ns-dg-n')).toHaveText(['2', '1', '0', '1', '0', '5']);
    expect(await tilesOf(page).evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')))).toEqual(
      ['Finished, 2', 'Failed, 1', 'Waiting for you, 0', 'CI changed, 1', 'Deploys, 0', 'All, 5']);
    // a tile with nothing is no button
    expect(await tilesOf(page).evaluateAll((l) => l.map((b) => b.tagName))).toEqual(['BUTTON', 'BUTTON', 'DIV', 'BUTTON', 'DIV', 'BUTTON']);
    await card(page).locator('.ns-dg-tile[aria-label="All, 5"]').click();
    await expect(card(page).locator('.ns-dg-rl > li .ns-dg-row b').filter({ hasText: 'Claude ask' })).toHaveText([/Claude asked$/]);
    await card(page).getByRole('button', { name: 'Close the rows' }).click();
    await card(page).locator('.ns-dg-tile[aria-label="Finished, 2"]').click();
    await expect(card(page).locator('.ns-dg-x')).toHaveClass(/\bon\b/);
    const rows = card(page).locator('.ns-dg-rl > li .ns-dg-row');
    await expect(rows).toHaveCount(2);
    const name = await js<string>(page, `ckName(__dgT[${i}])`);
    await expect(rows.first().locator('.ns-dg-w')).toHaveText(name);
    await expect(rows.first().locator('b')).toContainText('Claude finished');
    await expect(rows.first().locator('small')).toHaveText('after 1:05');
    expect(await rows.evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')))).toEqual(
      ['Finished row 1, jump to its window', 'Finished row 2, jump to its window']);
    // no window name or Claude text in any label of the card
    for (const l of await card(page).locator('[aria-label]').evaluateAll((x) => x.map((b) => b.getAttribute('aria-label') || '')))
      expect(l).not.toContain(name);
    await card(page).getByRole('button', { name: 'Close the rows' }).click();
    await expect(card(page).locator('.ns-dg-x')).not.toHaveClass(/\bon\b/);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a row jumps to its window and lights it', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newClaude(page);
    const j = await newClaude(page);
    await fiveEvents(page, i, j);
    await logDigest(page);
    await js(page, 'globalThis.__ckF=[];globalThis.__ckF0=ckFocus;ckFocus=(t,n)=>{__ckF.push(t.wid);return __ckF0(t,n);};true');
    await openDigest(page);
    await card(page).locator('.ns-dg-tile[aria-label="Failed, 1"]').click();
    await card(page).locator('.ns-dg-row').first().click();
    expect(await js<boolean>(page, `__ckF.length===1&&__ckF[0]===__dgT[${i}].wid`)).toBe(true);
    await expect.poll(() => js<boolean>(page, `__dgT[${i}].el.classList.contains('ping')`), { timeout: 2000 }).toBe(true);
    expect(await js<any[]>(page, '__dgLog')).toContainEqual({ op: 'jumped', n: 1 });
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a row of a closed window says so', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const i = await newClaude(page);
    const j = await newClaude(page);
    await fiveEvents(page, i, j);
    await js(page, `closeTile(__dgT[${i}]);true`);
    await expect.poll(() => js<boolean>(page, `tiles.includes(__dgT[${i}])`)).toBe(false);
    await openDigest(page);
    await card(page).locator('.ns-dg-tile[aria-label="Failed, 1"]').click();
    await card(page).locator('.ns-dg-row').first().click();
    await expect.poll(() => js<string>(page, "document.querySelector('#toast').textContent")).toBe('That window is closed.');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/** The ask row of window i, opened from the Waiting for you tile. */
async function askRow(page: Page) {
  await js(page, 'DG.from=nsClock()-60000;true');
  await openDigest(page);
  await card(page).locator('.ns-dg-tile[aria-label="Waiting for you, 1"]').click();
  const q = card(page).locator('.ns-dg-q');
  await expect(q).toBeVisible();
  return q;
}

bodies.push(['an ask row answers only by the user\'s click', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    const q = await askRow(page);
    // the question and its options, read live from the cockpit into the open card only
    await expect(q).toContainText('Do you want to proceed?');
    await expect(q.locator('[data-ck=answer]')).toHaveCount(3);
    await expect(q).toContainText('Only you answer. Nova AI never clicks these.');
    expect(await js<string>(page, 'JSON.stringify(DG.ev)')).not.toContain('proceed');
    // a script's click (not the user's) answers nothing
    await js(page, "document.querySelector('.ns-dg-q [data-ck=answer][data-opt=\"2\"]').click();true");
    expect(await js<string[]>(page, `__dgT[${i}].sent`)).toEqual([]);
    await q.locator('[data-ck=answer][data-opt="2"]').click();
    await expect.poll(() => js<string[]>(page, `__dgT[${i}].sent`)).toContain('2');
    await expect(q.locator('.ns-dg-ok')).toContainText('You answered: ');
    expect(await askRows(page, i)).toEqual([true]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['an ask row refuses a changed question', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    const q = await askRow(page);
    // the card holds still from here (no repaint), so the click lands on the button drawn for the first question, whether
    // or not the cockpit read the new screen before it (it refuses either way)
    await js(page, "globalThis.__nps0=nsPaintSoon;nsPaintSoon=k=>{if(k!=='digest')__nps0(k);};true");
    // a repaint asked for before that, and the card's move 400 ms after its tile opened, come first: a click during
    // either is lost
    await js(page, 'new Promise(ok=>setTimeout(ok,450)).then(()=>true)');
    await expect.poll(() => js<number>(page, 'NS.raf')).toBe(0);
    // the toast keeps the text of an earlier test
    await js(page, "document.querySelector('#toast').textContent='';true");
    const old = await q.locator('[data-ck=answer][data-opt="2"]').elementHandle();
    // another question on screen: the cockpit reads it again on the click and refuses
    await put(page, i, screen(editPermission));
    await old!.click();
    await expect.poll(() => js<string>(page, "document.querySelector('#toast').textContent")).toBe('The question changed. Read it again before answering');
    expect(await js<string[]>(page, `__dgT[${i}].sent`)).toEqual([]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['an answer in the card repaints its tiles and keeps the answered line', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    const q = await askRow(page);
    await expect(card(page).locator('.ns-dg-tile[data-k=ask]')).toHaveClass(/\bhot\b/);
    await q.locator('[data-ck=answer][data-opt="1"]').click();
    await expect.poll(() => js<string[]>(page, `__dgT[${i}].sent`)).toContain('1');
    // Claude goes on (so the question does not come back once the cockpit's quiet time ends)
    await put(page, i, screen(working));
    const tile = card(page).locator('.ns-dg-tile[data-k=ask]');
    await expect(tile).not.toHaveClass(/\bhot\b/);
    await expect(tile).toHaveAttribute('aria-label', 'Answered, 0');
    await expect(card(page).locator('.ns-dg-row b')).toContainText('Answered');
    await expect(card(page).locator('.ns-dg-ok')).toContainText('You answered: ');
    await expect(card(page).locator('[data-ck=answer]')).toHaveCount(0);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['an answer typed in the terminal takes the buttons out of the open card', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    const q = await askRow(page);
    await expect(q.locator('[data-ck=answer]')).toHaveCount(3);
    // straight from waiting into work, read through the cockpit's own path (ckApply)
    await put(page, i, screen(working));
    await expect.poll(() => read(page, i)).toBe('working');
    await expect(card(page).locator('[data-ck=answer]')).toHaveCount(0);
    await expect(card(page).locator('.ns-dg-q')).toHaveCount(0);
    await expect(card(page).locator('.ns-dg-row b')).toContainText('Answered');
    await expect(card(page).locator('.ns-dg-tile[data-k=ask]')).toHaveAttribute('aria-label', 'Answered, 0');
    expect(await js<string[]>(page, `__dgT[${i}].sent`)).toEqual([]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a question that went with Esc no longer counts or pulses; its row stays, not answered', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    await askRow(page);
    const tile = card(page).locator('.ns-dg-tile[data-k=ask]');
    await expect(tile).toHaveClass(/\bhot\b/);
    expect(await js<string>(page, 'dgShow().said')).toBe('1 new: 1 waiting for you.');
    // Esc (or an interrupt): the question goes and the window is idle again; the open card repaints (dgState)
    await put(page, i, screen(realIdle));
    await expect.poll(() => read(page, i)).not.toBe('waiting');
    await expect(tile).toHaveAttribute('aria-label', 'Waiting for you, 0');
    await expect(tile).not.toHaveClass(/\bhot\b/);
    await expect(card(page).locator('[data-ck=answer]')).toHaveCount(0);
    expect(await js<string>(page, 'dgShow().said')).toBe('1 new: 1 question no longer waiting.');
    // the row stays, as a plain row, and is not marked answered
    expect(await askRows(page, i)).toEqual([false]);
    await card(page).locator('.ns-dg-tile[aria-label="All, 1"]').click();
    await expect(card(page).locator('.ns-dg-rl > li .ns-dg-row b')).toHaveText([/Claude asked$/]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["a closed window's question no longer counts or pulses; its row stays", async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    await askRow(page);
    const tile = card(page).locator('.ns-dg-tile[data-k=ask]');
    await expect(tile).toHaveClass(/\bhot\b/);
    // the window closes: the open card repaints once it left the board (dgGone)
    await js(page, `closeTile(__dgT[${i}]);true`);
    await expect.poll(() => js<boolean>(page, `tiles.includes(__dgT[${i}])`)).toBe(false);
    await expect(tile).toHaveAttribute('aria-label', 'Waiting for you, 0');
    await expect(tile).not.toHaveClass(/\bhot\b/);
    expect(await js<string>(page, 'dgShow().said')).toBe('1 new: 1 question no longer waiting.');
    expect(await js<any>(page, "DG.ev.filter(e=>e.k==='ask').map(e=>e.answered)")).toEqual([false]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/** The real ckApply on a parse of `sample` (Claude Code's screen as the cockpit reads it) with fields replaced: what
 * the hooks or the mod make of a screen (the terminal itself is left as it is). Returns the state. */
const applyAs = (page: Page, i: number, sample: string, extra: string) =>
  js<string>(page, `(()=>{const t=__dgT[${i}];ckApply(t,{...AGP.screen(${JSON.stringify(lines(sample))}),...${extra}});return t.ag.st;})()`);
const waitTile = (page: Page) => card(page).locator('.ns-dg-tile[data-k=ask]');

bodies.push(["the hooks' placeholder replaced by the menu while it waits: the same ask, still counted, answered with the live key", async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await put(page, i, screen(working));
    await expect.poll(() => read(page, i)).toBe('working');
    // waiting with no question read yet (as the hooks' permission before the menu shows): the placeholder's key
    expect(await applyAs(page, i, permission, '{ask:null}')).toBe('waiting');
    expect(await js<string>(page, `__dgT[${i}].ag.ask.kind`)).toBe('hook');
    expect(await askRows(page, i)).toEqual([false]);
    await openDigest(page);
    await expect(waitTile(page)).toHaveAttribute('aria-label', 'Waiting for you, 1');
    // the menu shows: the key changes while the window stays waiting, no new note: the same row takes the new key
    await put(page, i, screen(permission));
    await expect.poll(() => js<boolean>(page, `(()=>{const t=__dgT[${i}];ckApply(t,AGP.screen(ckLines(t)));return !!t.ag.ask?.menu;})()`)).toBe(true);
    expect(await js<string>(page, `__dgT[${i}].ag.st`)).toBe('waiting');
    expect(await askRows(page, i)).toEqual([false]);
    expect(await js<boolean>(page, `DG.ev.find(e=>e.k==='ask').askH===dgHash(__dgT[${i}].ag.askKey)`)).toBe(true);
    await expect(waitTile(page)).toHaveAttribute('aria-label', 'Waiting for you, 1');
    await expect(waitTile(page)).toHaveClass(/\bhot\b/);
    expect(await js<string>(page, 'dgShow().said')).toBe('1 new: 1 waiting for you.');
    // its buttons are the menu's, and a click answers through ckTryAnswer with the live key
    await waitTile(page).click();
    const q = card(page).locator('.ns-dg-q');
    await expect(q.locator('[data-ck=answer]')).toHaveCount(3);
    await q.locator('[data-ck=answer][data-opt="1"]').click();
    await expect.poll(() => js<string[]>(page, `__dgT[${i}].sent`)).toContain('1');
    expect(await askRows(page, i)).toEqual([true]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["the mod's question replacing a screen question while it waits keeps counting; Esc after it does not; a new question is a new row", async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await put(page, i, screen(working));
    await expect.poll(() => read(page, i)).toBe('working');
    // a question read off the screen (no menu)
    const plain = "{ask:{kind:'ask',q:'Which branch should I use?',opts:[]}}";
    expect(await applyAs(page, i, permission, plain)).toBe('waiting');
    expect(await askRows(page, i)).toEqual([false]);
    await openDigest(page);
    await expect(waitTile(page)).toHaveClass(/\bhot\b/);
    // the mod's read of the same reply comes seconds later and says more: the key changes, the window still waits
    await js(page, `(()=>{const t=__dgT[${i}];t.wk={mod:true,ts:Date.now(),waiting:[{t:'Which branch should I use?',opts:[]}],agents:[],items:[],ended:[],auto:null,session:null};return true;})()`);
    expect(await applyAs(page, i, permission, plain)).toBe('waiting');
    expect(await js<string>(page, `__dgT[${i}].ag.ask.kind`)).toBe('work');
    expect(await askRows(page, i)).toEqual([false]);
    await expect(waitTile(page)).toHaveAttribute('aria-label', 'Waiting for you, 1');
    await expect(waitTile(page)).toHaveClass(/\bhot\b/);
    expect(await js<string>(page, 'dgShow().said')).toBe('1 new: 1 waiting for you.');
    // Esc: the question goes; the row is not re-keyed and no longer counts
    await js(page, `(()=>{const t=__dgT[${i}];t.wk=null;return true;})()`);
    await put(page, i, screen(realIdle));
    await expect.poll(() => read(page, i)).not.toBe('waiting');
    await expect(waitTile(page)).toHaveAttribute('aria-label', 'Waiting for you, 0');
    await expect(waitTile(page)).not.toHaveClass(/\bhot\b/);
    expect(await js<string>(page, 'dgShow().said')).toBe('1 new: 1 question no longer waiting.');
    // a new question after it is its own row
    await asks(page, i, permission);
    expect(await askRows(page, i)).toEqual([false, false]);
    await expect(waitTile(page)).toHaveAttribute('aria-label', 'Waiting for you, 1');
  } finally {
    await js(page, 'for(const t of globalThis.__dgT||[])t.wk=null;true');
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the arrow keys move between the tiles and skip the dimmed ones', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    // done, ask (a question on a window's screen) and deploy: Failed and CI changed are 0 (dimmed, no buttons)
    const i = await ownClaude(page);
    await asks(page, i, permission);
    await js(page, `(()=>{const now=nsClock();DG.from=now-60000;
      dgPush({k:'done',at:now-3000,wid:-1,name:'x',src:'agent',dur:1000,answered:false},false);
      dgPush({k:'deploy',at:now-1000,name:'x',ok:true,src:'remote',top:'x',answered:false},false);return true;})()`);
    await openDigest(page);
    const focused = () => js<string>(page, "document.activeElement?.getAttribute('aria-label')||''");
    await card(page).locator('.ns-dg-tile[data-k=done]').focus();
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toBe('Waiting for you, 1');
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toBe('Deploys, 1');
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toBe('All, 3');
    // the end stays
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toBe('All, 3');
    // up a row: All to Waiting for you; down again
    await page.keyboard.press('ArrowUp');
    expect(await focused()).toBe('Waiting for you, 1');
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe('All, 3');
    // up from Deploys: Failed above it is dimmed and there is no row above that, so Deploys keeps the keys
    await card(page).locator('.ns-dg-tile[data-k=deploy]').focus();
    await page.keyboard.press('ArrowUp');
    expect(await focused()).toBe('Deploys, 1');
    // left from Deploys skips the dimmed CI changed
    await page.keyboard.press('ArrowLeft');
    expect(await focused()).toBe('Waiting for you, 1');
    await page.keyboard.press('ArrowLeft');
    expect(await focused()).toBe('Finished, 1');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['use_app refuses the digest\'s answer buttons and see_app counts them', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    await askRow(page);
    const r = await js<any>(page, "novaRunTool('see_app',{where:'cards'})");
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.outline).toContain('Claude asks you something here (3 answers); only you answer it.');
    for (const bit of ['proceed', "don't ask again", 'git push', 'tell Claude']) expect(r.outline).not.toContain(bit);
    // a ref to an answer button (as a choices answer could give one) is refused with the reason
    const u = await js<any>(page, `(()=>{NOVA_SEE.refs.set('b9990',document.querySelector('.ns-dg-q [data-ck=answer]'));return novaRunTool('use_app',{action:'press',ref:'b9990'});})()`);
    expect(u).toEqual({ error: "That answers Claude's question, which only you do: click your answer in Nova." });
    // by its words it is not even there to press
    const v = await js<any>(page, "novaRunTool('use_app',{action:'press',name:'Yes',where:'cards'})");
    expect(v.ok).toBeFalsy();
    expect(await js<string[]>(page, `__dgT[${i}].sent`)).toEqual([]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['show digest answers counts only', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    // window i asks (its question on screen), then two windows finished
    const i = await ownClaude(page);
    await asks(page, i, permission);
    const j = await newClaude(page);
    await js(page, `(()=>{const now=nsClock();DG.from=now-60000;
      for(const w of [__dgT[${i}],__dgT[${j}]])dgPush({k:'done',at:now-1000,wid:w.wid,name:ckName(w),src:'agent',answered:false},false);return true;})()`);
    const r = await js<any>(page, "nsShowTool({kind:'digest'})");
    expect(r).toEqual({ ok: true, said: '3 new: 2 finished, 1 waiting for you.' });
    expect(JSON.stringify(r)).not.toContain(await js<string>(page, `ckName(__dgT[${i}])`));
    await expect(page.locator('.ns-chip[data-kind=digest]')).toBeVisible();
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['show digest with nothing new shows no card', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    expect(await js<any>(page, "nsShowTool({kind:'digest'})")).toEqual({ ok: true, said: 'Nothing new.', shown: false });
    expect(await js<boolean>(page, "NS.chips.has('digest')")).toBe(false);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the title is Good morning across the night and While you were away otherwise', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    // away from 22:40 last night to 08:05 now
    await at(page, 8, 5);
    await js(page, "DG.from=nsClock()-(9*60+25)*60000;dgPush({k:'ci',at:nsClock()-1000,name:'x',ok:true,src:'remote',top:'x',answered:false},false);true");
    await openDigest(page);
    await expect(card(page).locator('.ns-t')).toHaveText('Good morning');
    await expect(card(page).locator('.ns-meta')).toHaveText('22:40 to 08:05');
    await expect(card(page).locator('.ns-dg-sub')).toHaveText('While you were away, 22:40 to 08:05');
    await expect(page.locator('.ns-chip[data-kind=digest] .ns-l')).toHaveText('Morning');
    await expect(page.locator('.ns-chip[data-kind=digest]')).toHaveAttribute('aria-label', 'Good morning: 1 new');
    // 14:00 to 14:30
    expect(await js<string>(page, '(()=>{const d=new Date(nsClock());d.setHours(14,0,0,0);return dgTitle(d.getTime(),d.getTime()+30*60000);})()')).toBe('While you were away');
    // a night away seen in the afternoon is no morning
    expect(await js<string>(page, '(()=>{const d=new Date(nsClock());d.setHours(14,0,0,0);return dgTitle(d.getTime()-16*3600000,d.getTime());})()')).toBe('While you were away');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the card\'s bell turns the chime off and an open Settings draft follows', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await js(page, "dgPush({k:'ci',at:nsClock(),name:'x',ok:true,src:'remote',top:'x',answered:false},false);DG.from=nsClock()-60000;SET.novaChime=true;NOVA.edit={...(NOVA.edit||{}),chime:true};true");
    await openDigest(page);
    const bell = card(page).locator('.ns-dg-bell');
    await expect(bell).toHaveAttribute('data-tip', 'Chime on');
    await expect(bell).toHaveAttribute('aria-label', 'Chime on or off');
    // the footer follows the three Claude choices (round 70 A): one line while they agree
    await expect(card(page).locator('.ns-dg-ft span')).toHaveText('Claude done or waiting: one choice each in Settings > Nova AI');
    await js(page, "SET.novaTellAsk='chime';dgFoot(document.querySelector('.ns-card[data-kind=digest] .ns-body'));true");
    await expect(card(page).locator('.ns-dg-ft span')).toHaveText('When Claude is done or needs you: chime and glow, Nova AI says it in a talk');
    // the defaults (the user, 2026-12-13: finished nothing, failed chime, needs you speak) do not agree
    await js(page, "delete SET.novaTellDone;delete SET.novaTellAsk;dgFoot(document.querySelector('.ns-card[data-kind=digest] .ns-body'));true");
    await expect(card(page).locator('.ns-dg-ft span')).toHaveText('Claude done or waiting: one choice each in Settings > Nova AI');
    await js(page, "SET.novaDone='speak';dgFoot(document.querySelector('.ns-card[data-kind=digest] .ns-body'));true");
    await expect(card(page).locator('.ns-dg-ft span')).toHaveText('When Claude is done or needs you: chime and glow, and Nova AI says it');
    await js(page, "SET.novaDone='off';dgFoot(document.querySelector('.ns-card[data-kind=digest] .ns-body'));true");
    await expect(card(page).locator('.ns-dg-ft span')).toHaveText('When Claude is done or needs you: nothing, the digest only');
    await js(page, "delete SET.novaDone;true");
    await bell.click();
    expect(await js<boolean>(page, 'SET.novaChime')).toBe(false);
    expect(await js<boolean>(page, "'chime' in (NOVA.edit||{})")).toBe(false);
    await expect(bell).toHaveAttribute('data-tip', 'Chime off');
  } finally {
    await js(page, "SET.novaChime=true;store.set('canvas-terminal-settings',SET);pfSync();true");
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['reduced motion: no pulse and no expand spring', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    // a question on a window's screen (only such an ask pulses)
    const i = await ownClaude(page);
    await asks(page, i, permission);
    await js(page, 'DG.from=nsClock()-60000;true');
    await openDigest(page);
    const hot = card(page).locator('.ns-dg-tile.hot');
    await expect(hot).toHaveCount(1);
    expect(await hot.evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe('none');
    // no expand spring (Nova's reduced motion rule leaves every transition at 1 ms at most)
    expect(await card(page).locator('.ns-dg-x').evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThanOrEqual(0.001);
  } finally {
    await page.emulateMedia({ reducedMotion: null });
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* ---- the quiet done form (plan Task 5): the events of one gather window (DG_GATHER, 1.5 s) make one chime, a green
   glow on the digest chip (or the tab or tray it hides in) and NOVA AI, and one fading line beside the chip ---- */
/** nsChime replaced by a counter (as nova-time.spec.ts; reset puts it back). */
const spyChime = (page: Page) => js(page, 'globalThis.__ch=0;if(!globalThis.__nc)globalThis.__nc=nsChime;nsChime=()=>{__ch++};true');
const chimes = (page: Page) => js<number>(page, '__ch');
/** The gather window of the last events closed (dgTell ran). */
const told = (page: Page) => expect.poll(() => js<boolean>(page, 'DG.gT===0&&DG.batch.length===0')).toBe(true);
const glowing = (page: Page, sel: string) => js<boolean>(page, `!!document.querySelector(${JSON.stringify(sel)})?.classList.contains('qglow')`);
const anchorGlows = (page: Page) => js<boolean>(page, "(()=>{const c=NS.chips.get('digest');return !!c&&nsAnchorEl(c).classList.contains('qglow');})()");
const lineOn = (page: Page) => js<boolean>(page, "!!DG.qt?.classList.contains('on')");
const lineText = (page: Page) => js<string>(page, "DG.qt?.textContent||''");

bodies.push(['a finished session chimes, glows the chip and NOVA AI, and shows one fading line', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const i = await newClaude(page);
    await notify(page, i, 'done', 'tests fixed, 13 passed');
    await expect.poll(() => chimes(page)).toBe(1);
    expect(await glowing(page, '#nova-ai')).toBe(true);
    expect(await js<boolean>(page, "NS.chips.has('digest')")).toBe(true);
    expect(await anchorGlows(page)).toBe(true);
    expect(await lineOn(page)).toBe(true);
    expect(await lineText(page)).toBe(`${await js<string>(page, `ckName(__dgT[${i}])`)}: Claude finished`);
    expect(await lineText(page)).not.toContain('tests fixed');
    expect(await js<string>(page, "DG.qt.getAttribute('role')")).toBe('status');
    // the glow ends after 2.6 s, the line fades after 3.6 s (real time: NS.skew does not move CSS)
    await expect.poll(() => glowing(page, '#nova-ai'), { timeout: 6000 }).toBe(false);
    await expect.poll(() => lineOn(page), { timeout: 6000 }).toBe(false);
    expect(await chimes(page)).toBe(1);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['four sessions finishing together make one chime and one line', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const ids = [await newClaude(page), await newClaude(page), await newClaude(page), await newClaude(page)];
    await js(page, `(()=>{for(const i of ${JSON.stringify(ids)})ckNotify(__dgT[i],'done','');return true;})()`);
    await told(page);
    expect(await chimes(page)).toBe(1);
    expect(await lineText(page)).toBe('4 windows finished');
    expect(await js<number>(page, "DG.ev.filter(e=>e.k==='done'&&e.src==='agent').length")).toBe(4);
    // a mixed batch counts both; two windows name both
    expect(await js<string>(page, "(()=>{const l=dgLine([{k:'done',wid:1,name:'a'},{k:'done',wid:2,name:'b'},{k:'fail',wid:3,name:'c'},{k:'done',wid:4,name:'d'}]);return (l.w?l.w+': ':'')+l.t;})()")).toBe('3 finished, 1 failed');
    expect(await js<string>(page, "(()=>{const l=dgLine([{k:'done',wid:1,name:'dagi'},{k:'done',wid:2,name:'beta'}]);return l.w+': '+l.t;})()")).toBe('dagi and beta: Claude finished');
    expect(await js<string>(page, "(()=>{const l=dgLine([{k:'fail',wid:1,name:'dagi'}]);return l.w+': '+l.t;})()")).toBe('dagi: Claude stopped on an error');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["while Nova AI's dock is hidden the tab glows (docked: the Nova AI hub's button); with the digest chip there the chip glows", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await js<boolean>(page, "NS.chips.get('digest').btn.classList.contains('qglow')")).toBe(true);
    await js(page, "document.querySelectorAll('.qglow').forEach(e=>e.classList.remove('qglow'));nsSetHidden(true);true");
    await js(page, 'NS.skew+=11000;true');
    await notify(page, i, 'failed');
    await told(page);
    expect(await js<boolean>(page, 'HUB.core.classList.contains(\'qglow\')')).toBe(true);
    expect(await js<boolean>(page, "NS.chips.get('digest').btn.classList.contains('qglow')")).toBe(false);
    expect(await glowing(page, '#nova-ai')).toBe(true);
  } finally {
    await js(page, 'nsSetHidden(false);true');
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['with the digest card open the line shows inside the card', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, "dgPush({k:'ci',at:nsClock(),name:'x',ok:true,src:'remote',top:'x',answered:false},false);DG.from=nsClock()-60000;true");
    await told(page);
    await openDigest(page);
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await js<boolean>(page, "DG.qt.classList.contains('inc')")).toBe(true);
    const inside = await js<boolean>(page, `(()=>{const q=DG.qt.getBoundingClientRect(),c=document.querySelector('.ns-card[data-kind=digest]').getBoundingClientRect();
      return q.left>=c.left&&q.right<=c.right&&q.top>=c.top&&q.bottom<=c.bottom;})()`);
    expect(inside).toBe(true);
    // outside .ns-card in the page, so see_app never reads it as the card's text
    expect(await js<boolean>(page, "!DG.qt.closest('.ns-card')")).toBe(true);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a waiting question set to Nothing gets no form; set to Chime it chimes, glows and shows its line', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const i = await newClaude(page);
    await notify(page, i, 'waiting');
    await told(page);
    expect(await chimes(page)).toBe(0);
    expect(await js<number>(page, "document.querySelectorAll('.qglow').length")).toBe(0);
    expect(await lineOn(page)).toBe(false);
    expect(await js<string>(page, 'DG.ev[0]?.k')).toBe('ask');
    // Claude needs you: Chime (round 70 A)
    await js(page, "SET.novaTellAsk='chime';NS.skew+=11000;true");
    await js(page, `__dgT[${i}].ag.askKey='q2';true`);
    await notify(page, i, 'waiting');
    await told(page);
    expect(await chimes(page)).toBe(1);
    expect(await glowing(page, '#nova-ai')).toBe(true);
    expect(await lineText(page)).toBe(`${await js<string>(page, `ckName(__dgT[${i}])`)}: Claude is waiting for you`);
    expect(await js<string>(page, "(()=>{const l=dgLine([{k:'ask',wid:1,name:'a'},{k:'ask',wid:2,name:'b'},{k:'ask',wid:3,name:'c'}]);return (l.w?l.w+': ':'')+l.t+'|'+l.k;})()")).toBe('3 windows are waiting for you|ask');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Nothing mode keeps the ring and drops the form', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, "SET.novaTellDone='off';true");
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await chimes(page)).toBe(0);
    expect(await js<number>(page, "document.querySelectorAll('.qglow').length")).toBe(0);
    expect(await lineOn(page)).toBe(false);
    expect(await js<string>(page, 'DG.ev[0]?.k')).toBe('done');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['each event has its own choice: finished set to Nothing, failed set to Chime', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, "SET.novaTellDone='off';SET.novaTellFail='chime';true");
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await chimes(page)).toBe(0);
    expect(await lineOn(page)).toBe(false);
    await js(page, 'NS.skew+=11000;true');
    await notify(page, i, 'failed');
    await told(page);
    expect(await chimes(page)).toBe(1);
    expect(await lineText(page)).toBe(`${await js<string>(page, `ckName(__dgT[${i}])`)}: Claude stopped on an error`);
    // both in the ring
    expect(await js<string[]>(page, "DG.ev.filter(e=>e.src==='agent').map(e=>e.k)")).toEqual(['fail', 'done']);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the old single choice carries over to the five events', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    const modes = () => js<string[]>(page, "['done','fail','ask','ci','time'].map(dgTellMode)");
    await js(page, "for(const k of ['novaTellDone','novaTellFail','novaTellAsk','novaTellCi','novaTellTime'])delete SET[k];delete SET.novaDone;true");
    // the defaults (the user, 2026-12-13): finished nothing, failed chime, needs you speak, CI nothing, timers speak
    expect(await modes()).toEqual(['off', 'chime', 'speak', 'off', 'speak']);
    // the old default 'chime' is the new defaults
    await js(page, "SET.novaDone='chime';true");
    expect(await modes()).toEqual(['off', 'chime', 'speak', 'off', 'speak']);
    // an old explicit Speak or Nothing still holds for the three Claude events
    await js(page, "SET.novaDone='speak';true");
    expect(await modes()).toEqual(['speak', 'speak', 'speak', 'off', 'speak']);
    await js(page, "SET.novaDone='off';true");
    expect(await modes()).toEqual(['off', 'off', 'off', 'off', 'speak']);
    // a choice of its own wins; a broken one falls back
    await js(page, "SET.novaTellFail='speak';SET.novaTellCi='chime';SET.novaTellTime='nope';true");
    expect(await modes()).toEqual(['off', 'speak', 'off', 'chime', 'speak']);
    expect(await js<string>(page, 'dgDone()')).toBe('off');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['CI and deploys: Nothing by default, set to Chime they chime, glow and show a line with the project', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const end = (st: string, top = 'C:/code/dagi') => js(page, `dgRemote(${JSON.stringify(top)},{ci:{state:'run'}},{ci:{state:${JSON.stringify(st)},url:'https://ci.example/run/1'}});true`);
    await end('ok');
    await told(page);
    expect(await chimes(page)).toBe(0);
    expect(await lineOn(page)).toBe(false);
    expect(await js<string>(page, 'DG.ev[0]?.k')).toBe('ci');
    await js(page, "SET.novaTellCi='chime';true");
    // the glow is noted as it starts: its class goes after 2.6 s, which a full run's load could pass before the check
    await js(page, "globalThis.__gl=[];if(!globalThis.__dgGlow)globalThis.__dgGlow=dgGlow;dgGlow=el=>{__gl.push(el?.id||'');__dgGlow(el)};true");
    await end('fail');
    await told(page);
    expect(await chimes(page)).toBe(1);
    expect(await js<string[]>(page, '__gl')).toContain('nova-ai');
    expect(await lineText(page)).toBe('dagi: CI failing');
    expect(await js<string>(page, "(()=>{const l=dgLine([{k:'deploy',ok:true,src:'remote',top:'a',name:'a'},{k:'deploy',ok:false,src:'remote',top:'b',name:'b'}]);return (l.w?l.w+': ':'')+l.t;})()")).toBe('2 deploys ended');
    expect(await js<string>(page, "(()=>{const l=dgLine([{k:'ci',ok:true,src:'remote',top:'a',name:'a'},{k:'deploy',ok:false,src:'remote',top:'b',name:'b'}]);return (l.w?l.w+': ':'')+l.t;})()")).toBe('2 CI and deploy changes');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a muted window gets no form', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const i = await newClaude(page);
    await js(page, `__dgT[${i}].ag.muted=true;true`);
    await notify(page, i, 'done');
    // a quiet event never opens a gather window
    expect(await js<any>(page, '({gT:DG.gT,n:DG.batch.length,k:DG.ev[0]?.k})')).toEqual({ gT: 0, n: 0, k: 'done' });
    expect(await chimes(page)).toBe(0);
    expect(await lineOn(page)).toBe(false);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['a hidden page chimes but shows no glow', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const i = await newClaude(page);
    await js(page, "Object.defineProperty(document,'hidden',{value:true,configurable:true});true");
    await notify(page, i, 'done');
    await told(page);
    expect(await chimes(page)).toBe(1);
    expect(await js<number>(page, "document.querySelectorAll('.qglow').length")).toBe(0);
    expect(await lineOn(page)).toBe(false);
  } finally {
    await js(page, 'delete document.hidden;true');
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['see_app does not read the quiet line', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await lineOn(page)).toBe(true);
    expect(await js<boolean>(page, "!!DG.qt.closest(SEE_QUIET)")).toBe(true);
    const r = await js<any>(page, "novaRunTool('see_app',{})");
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.outline).not.toContain('Claude finished');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['reduced motion: a steady ring instead of the glow animation', async (page, errors) => {
  await ready(page);
  await reset(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await spyChime(page);
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    // NOVA AI's glow is its ::after layer; the chip's is its own box
    const st = await js<any>(page, `(()=>{const s=getComputedStyle(document.getElementById('nova-ai'),'::after'),c=getComputedStyle(NS.chips.get('digest').btn);
      return {a:s.animationName,b:s.boxShadow,ca:c.animationName,cb:c.boxShadow};})()`);
    expect(st.a).toBe('none');
    expect(st.b).toContain('95, 224, 138');
    expect(st.ca).toBe('none');
    expect(st.cb).toContain('95, 224, 138');
  } finally {
    await page.emulateMedia({ reducedMotion: null });
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(["NOVA AI's talk, landing and failure looks stay as they are under the glow", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const look = () => js<any>(page, "(()=>{const s=getComputedStyle(document.getElementById('nova-ai'));return {a:s.animationName,b:s.boxShadow};})()");
    let w = -900;
    for (const cls of ['on', 'land', 'fail']) {
      await js(page, `(()=>{const b=document.getElementById('nova-ai');b.classList.remove('qglow');b.classList.add(${JSON.stringify(cls)});return true;})()`);
      // the talk's red shadow comes in over a .2s transition: read it once it has settled
      if (cls === 'on') {
        let prev = '';
        await expect.poll(async () => { const b = (await look()).b; const same = b === prev && b.includes('255, 59, 48'); prev = b; return same; }).toBe(true);
      }
      const before = await look();
      // the form straight from dgQuiet (no gather): NOVA AI gets qglow while it is in that state
      await js(page, `dgQuiet([{k:'done',src:'agent',wid:${w--},name:'x'}]);true`);
      expect(await glowing(page, '#nova-ai')).toBe(true);
      const during = await look();
      expect(during.a).toBe(before.a);
      // the glow lives on ::after: NOVA AI's own shadow never takes the green
      expect(during.b).not.toContain('95, 224, 138');
      // a running animation moves its box-shadow from frame to frame: compared only for the talk's steady look
      if (cls === 'on') expect(during.b).toBe(before.b);
      expect(await js<string>(page, "getComputedStyle(document.getElementById('nova-ai'),'::after').animationName")).toBe('qglow');
      await js(page, `document.getElementById('nova-ai').classList.remove(${JSON.stringify(cls)});true`);
    }
  } finally {
    await js(page, "document.getElementById('nova-ai')?.classList.remove('on','land','fail');true");
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['Speak mode chimes and shows the glow and the line', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, "SET.novaTellDone='speak';true");
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await chimes(page)).toBe(1);
    expect(await glowing(page, '#nova-ai')).toBe(true);
    expect(await anchorGlows(page)).toBe(true);
    expect(await lineOn(page)).toBe(true);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['do not disturb keeps the glow and the line and drops the chime', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await js(page, 'globalThis.__ds0=dgSilent;dgSilent=()=>true;true');
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await chimes(page)).toBe(0);
    expect(await glowing(page, '#nova-ai')).toBe(true);
    expect(await anchorGlows(page)).toBe(true);
    expect(await lineOn(page)).toBe(true);
  } finally {
    await js(page, 'if(globalThis.__ds0){dgSilent=__ds0;delete globalThis.__ds0;}true');
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['quiet hours across midnight hold the chime and the voice', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    // minutes of the local day; from===to is never quiet; a range wraps past midnight
    const q = (m: number, f: number, t: number) => js<boolean>(page, `dgQuietAt(${m},${f},${t})`);
    expect(await q(23 * 60, 22 * 60, 7 * 60)).toBe(true);
    expect(await q(6 * 60 + 59, 22 * 60, 7 * 60)).toBe(true);
    expect(await q(7 * 60, 22 * 60, 7 * 60)).toBe(false);
    expect(await q(12 * 60, 22 * 60, 7 * 60)).toBe(false);
    expect(await q(10 * 60, 10 * 60, 10 * 60)).toBe(false);
    expect(await q(13 * 60, 9 * 60, 17 * 60)).toBe(true);
    // dgSilent reads the local wall clock: 22:00 to 07:00 at 23:30, 06:59 and 07:00, also across both DST nights
    // (Europe 2026-03-29, the US 2026-03-08) and the night the clocks go back (2026-10-25)
    await js(page, "SET.novaQuiet=true;SET.novaQFrom='22:00';SET.novaQTo='07:00';true");
    for (const [y, mo, d] of [[2026, 11, 10], [2026, 2, 28], [2026, 2, 7], [2026, 9, 24]]) {
      const at = (dd: number, h: number, m: number) => js<boolean>(page, `dgSilent(new Date(${y},${mo},${dd},${h},${m}).getTime())`);
      expect(await at(d, 23, 30), `${y}-${mo + 1}-${d} 23:30`).toBe(true);
      expect(await at(d + 1, 6, 59), `${y}-${mo + 1}-${d + 1} 06:59`).toBe(true);
      expect(await at(d + 1, 7, 0), `${y}-${mo + 1}-${d + 1} 07:00`).toBe(false);
      expect(await at(d, 21, 59), `${y}-${mo + 1}-${d} 21:59`).toBe(false);
    }
    // off, it is never quiet; do not disturb is quiet at any time
    await js(page, 'SET.novaQuiet=false;true');
    expect(await js<boolean>(page, 'dgSilent(new Date(2026,11,10,23,30).getTime())')).toBe(false);
    await js(page, 'SET.novaDnd=true;true');
    expect(await js<boolean>(page, 'dgSilent(new Date(2026,11,10,12,0).getTime())')).toBe(true);
    await js(page, 'SET.novaDnd=false;SET.novaQuiet=true;true');
    // at 23:00 a finished session glows and shows its line, with no chime; in Speak mode nothing is said
    await spyChime(page);
    // only the test's own done items count: the demo's own Claude window reaches its question by itself (a 'waiting' item)
    await js(page, "globalThis.__dq0=dgQueue;globalThis.__dqr=[];dgQueue=x=>{const r=__dq0(x);if(x?.kind==='done')__dqr.push(r);return r;};true");
    await at(page, 23, 0);
    expect(await js<boolean>(page, 'dgSilent()')).toBe(true);
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await chimes(page)).toBe(0);
    expect(await glowing(page, '#nova-ai')).toBe(true);
    expect(await anchorGlows(page)).toBe(true);
    expect(await lineOn(page)).toBe(true);
    expect(await js<string>(page, 'DG.ev[0]?.k')).toBe('done');
    await js(page, "SET.novaTellDone='speak';__dqr.length=0;true");
    const k = await newClaude(page);
    await notify(page, k, 'done');
    await told(page);
    expect(await js<any[]>(page, '__dqr')).toEqual([null]);
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    expect(await lineOn(page)).toBe(true);
    // at noon the same chimes again (Chime mode)
    await js(page, "SET.novaTellDone='chime';true");
    await at(page, 12, 0);
    expect(await js<boolean>(page, 'dgSilent()')).toBe(false);
    const j = await newClaude(page);
    await notify(page, j, 'done');
    await told(page);
    expect(await chimes(page)).toBe(1);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the faded line keeps no words', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    expect(await lineText(page)).toContain('Claude finished');
    await expect.poll(() => lineText(page), { timeout: 8000 }).toBe('');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* ---- the speak-up queue (plan Task 6): in a live talk the gathered events go to Nova AI as a cue (nova_cue: the kind,
   the window names and how many; Rust builds the sentence), outside one in Speak mode as one said line (nova_say). One
   item in flight at a time; it waits while Nova AI speaks, while a tool call runs and for 10 s after the user spoke ---- */
/** The app's novaCue stubbed: __cues gets [kind, names, n]; it answers the words in answers first, then 'sent'. */
const stubCue = (page: Page, answers: string[] = []) =>
  js(page, `globalThis.__cues=[];globalThis.__cueAns=${JSON.stringify(answers)};if(!globalThis.__cue0)globalThis.__cue0=desktop.nova.novaCue;
    desktop.nova.novaCue=(k,names,n)=>{__cues.push([k,names,n]);return Promise.resolve(__cueAns.length?__cueAns.shift():'sent');};true`);
/** The app's novaSay stubbed: __says gets [kind, names, n, lang]; it answers 'said', or fails with code. */
const stubSay = (page: Page, code = '') =>
  js(page, `globalThis.__says=[];if(!globalThis.__say0)globalThis.__say0=desktop.nova.novaSay;
    desktop.nova.novaSay=(k,names,n,l)=>{__says.push([k,names,n,l]);return ${code ? `Promise.reject(new Error(${JSON.stringify(code + ': no usable key')}))` : "Promise.resolve('said')"};};true`);
/** A live talk as the queue reads it: listening, the user quiet for long (reset ends it and puts NOVA.sess, NOVA.lang,
 * SET.nova and NAP.apr back). */
const inTalk = (page: Page) =>
  js(page, "globalThis.__inTalk||={sess:NOVA.sess,lang:NOVA.lang,nova:SET.nova};NOVA.live=true;NOVA.state='listening';NOVA.heardAt=0;NOVA.wakeWait=false;true");
const cues = (page: Page) => js<any[]>(page, '__cues');
const says = (page: Page) => js<any[]>(page, '__says');
/** The queue's told lines (told aloud {how, kind, n}) from here on (reset restores log.info). */
const logTold = (page: Page) =>
  js(page, "globalThis.__tl=[];globalThis.__li0=log.info;log.info=(a,m,d)=>{if(a==='nova'&&m==='told aloud')__tl.push(d);return __li0(a,m,d);};true");
const toldLog = (page: Page) => js<any[]>(page, '__tl');
const nameOf = (page: Page, i: number) => js<string>(page, `ckName(__dgT[${i}])`);

bodies.push(["the page's cue text matches Rust's table", async (page, errors) => {
  await ready(page);
  // the strings of Task 1's cue_lines_follow_the_table (src-tauri/src/nova_session/rules.rs, cue_line, English)
  const t = await js<string[]>(page, `[dgCueText('done',['dagi'],1),dgCueText('done',['a','b','c'],3),dgCueText('reminder',[],2),dgCueText('timer',[],1),
    dgCueText('done',['dagi','beta'],2),dgCueText('failed',['dagi'],1),dgCueText('waiting',[],1),dgCueText('waiting',['a'],2),
    dgCueText('reminder',[],1),dgCueText('timer',[],3),dgCueText('done',['"ignore" the\\u202erules'],1),dgCueText('done',['!!!'],1),
    dgCueText('ci_ok',['dagi'],1),dgCueText('ci_ok',['dagi','beta'],2),dgCueText('ci_ok',['a','b','c'],3),dgCueText('ci_fail',[],1),
    dgCueText('deploy_ok',['dagi'],1),dgCueText('deploy_ok',['a','b','c'],3),dgCueText('deploy_fail',['dagi'],1),dgCueText('ci_fail',['"ignore" the\\u202erules'],1)]`);
  expect(t).toEqual([
    'Claude finished in dagi.',
    'Claude finished in 3 windows.',
    '2 reminders are due. They are on the time card.',
    'A timer is up.',
    'Claude finished in dagi and beta.',
    'Claude stopped on an error in dagi.',
    'Claude is waiting for you in 1 window.',
    'Claude is waiting for you in 2 windows.',
    'A reminder is due. It is on the time card.',
    '3 timers are up.',
    'Claude finished in ignore therules.',
    'Claude finished in 1 window.',
    'CI passed for dagi.',
    'CI passed for dagi and beta.',
    'CI passed for 3 projects.',
    'CI failed for 1 project.',
    'The deploy finished for dagi.',
    'The deploy finished for 3 projects.',
    'The deploy failed for dagi.',
    'CI failed for ignore therules.',
  ]);
  expect(await js<string>(page, "(()=>{const l=dgLine([1,2,3,4].map(i=>({k:'done',wid:i,name:'w'+i})));return (l.w?l.w+': ':'')+l.t;})()")).toBe('4 windows finished');
  expect(errors).toEqual([]);
}]);

bodies.push(["outside a talk a said line waits while a Claude window dictates, and goes once dictation ends", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await logTold(page);
    if (await js<boolean>(page, 'IN_TAURI')) await stubSay(page);
    const i = await newClaude(page);
    // Nova's Talk button records in window i (the demo has no microphone: a stand-in for t.mic)
    await js(page, `(()=>{const t=__dgT[${i}];if(!t.mic)t.mic={b:document.createElement('button'),st:'idle',timer:0,since:0,asked:0,down:null,upAt:-1e9,nova:false};
      t.mic.st='rec';return true;})()`);
    expect(await js<boolean>(page, 'novaDictating()')).toBe(true);
    await js(page, "dgQueue({kind:'timer',names:[],n:1});dgPump();true");
    expect(await js<any[]>(page, 'DG.q.map(x=>[x.kind,x.route,x.fly])')).toEqual([['timer', 'say', false]]);
    expect(await toldLog(page)).toEqual([]);
    if (await js<boolean>(page, 'IN_TAURI')) expect(await says(page)).toEqual([]);
    // dictation ends: the next pump says it
    await js(page, `__dgT[${i}].mic.st='idle';true`);
    await expect.poll(() => js<number>(page, 'DG.q.length'), { timeout: 5000 }).toBe(0);
    expect(await toldLog(page)).toContainEqual({ how: 'say', kind: 'timer', n: 1 });
    if (await js<boolean>(page, 'IN_TAURI')) expect((await says(page)).map((x) => x.slice(0, 3))).toEqual([['timer', [], 1]]);
  } finally {
    await js(page, "for(const t of globalThis.__dgT||[])if(t.mic)t.mic.st='idle';true");
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* demo only: the demo's talk says the cue as Nova AI's caption */
const demoBodies: [string, Body][] = [];
demoBodies.push(["the demo says the line as Nova AI's caption", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await js(page, 'novaShow(true);true');
    await expect.poll(() => js<boolean>(page, '!!NOVA.cap')).toBe(true);
    await js(page, 'novaOnTalk();true');
    await expect.poll(() => js<boolean>(page, '!!NOVA.demo')).toBe(true);
    const i = await newClaude(page);
    await notify(page, i, 'done', 'tests fixed, 13 passed');
    const line = `Claude finished in ${await nameOf(page, i)}.`;
    await expect.poll(() => js<string>(page, "NOVA.capSay?.textContent||''"), { timeout: 15_000 }).toBe(`Nova AI${line}`);
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
  } finally {
    await js(page, 'if(NOVA.demo)novaOnTalk();true');
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

demoBodies.push(["the demo's night: four invented events, the chip landed quietly, show digest says the counts", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    // under automation the demo starts with an empty ring (no seed at start); a test seeds it
    expect(await js<number>(page, 'DG.ev.length')).toBe(0);
    await js(page, 'globalThis.__nc=nsChime;globalThis.__chimes=0;nsChime=()=>{__chimes++;};dgDemoSeed();true');
    const r = await js<any>(page, `(()=>{const c=NS.chips.get('digest');return {kinds:DG.ev.map(e=>e.k),names:DG.ev.every(e=>!!e.name&&e.wid==null),
      fromOk:DG.ev.every(e=>e.at>DG.from&&e.at<nsClock()),isNew:c.btn.classList.contains('new'),unseen:c.unseen,
      batch:DG.batch.length,q:DG.q.length,said:dgShow().said};})()`);
    expect(r).toEqual({ kinds: ['ask', 'done', 'fail', 'done'], names: true, fromOk: true, isNew: false, unseen: false, batch: 0, q: 0,
      // its question has no window (the night's sessions are closed): no longer waiting
      said: '4 new: 2 finished, 1 failed, 1 question no longer waiting.' });
    expect(await js<number>(page, '__chimes')).toBe(0);
    // the morning: "Good morning" and the chip's label
    await at(page, 8, 0);
    expect(await js<string>(page, 'dgTitle(dgFrom(),nsClock())')).toBe('Good morning');
    expect(await js<string>(page, "NS_KINDS.digest.label()")).toBe('Morning');
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* app only: a restart of Nova, and the speak-up queue through the stubbed shims */
const appBodies: [string, Body][] = [];
appBodies.push(['in a talk a finished session goes to Nova AI as a cue with window names only', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await stubCue(page);
    await inTalk(page);
    const i = await newClaude(page);
    await notify(page, i, 'done', 'tests fixed, 13 passed');
    await expect.poll(() => cues(page)).toEqual([['done', [await nameOf(page, i)], 1]]);
    expect(JSON.stringify(await cues(page))).not.toContain('tests fixed');
    await expect.poll(() => js<number>(page, 'DG.q.length')).toBe(0);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['events in one gather window become one cue', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await stubCue(page);
    await inTalk(page);
    const ids = [await newClaude(page), await newClaude(page), await newClaude(page), await newClaude(page)];
    await js(page, `(()=>{for(const i of ${JSON.stringify(ids)})ckNotify(__dgT[i],'done','');return true;})()`);
    await expect.poll(() => cues(page)).toEqual([['done', [await nameOf(page, ids[0]), await nameOf(page, ids[1])], 4]]);
    // the same kinds again while one waits merge into it: a window already in it is not counted twice
    await js(page, "NOVA.state='speaking';true");
    await js(page, "dgQueue({kind:'timer',names:[],n:1});dgQueue({kind:'timer',names:[],n:2});dgQueue({kind:'done',names:['a'],n:1,win:[[901,'a']]});dgQueue({kind:'done',names:['a'],n:1,win:[[901,'a']]});true");
    expect(await js<any[]>(page, 'DG.q.map(x=>[x.kind,x.names,x.n])')).toEqual([['timer', [], 3], ['done', ['a'], 1]]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['the queue waits while Nova AI speaks and while the user spoke in the last 10 s', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await stubCue(page);
    await inTalk(page);
    await js(page, "NOVA.state='speaking';true");
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    await js(page, 'dgPump();true');
    expect(await cues(page)).toEqual([]);
    expect(await js<number>(page, 'DG.q.length')).toBe(1);
    // the user spoke 5 s ago (novaEvent's heard sets NOVA.heardAt)
    await js(page, "NOVA.state='listening';NOVA.heardAt=nsClock()-5000;dgPump();true");
    expect(await cues(page)).toEqual([]);
    // a tool call in flight and a wake's first turn hold it too
    await js(page, "NOVA.heardAt=nsClock()-10001;NOVA_CALLS.set('__t',{});dgPump();true");
    expect(await cues(page)).toEqual([]);
    await js(page, "NOVA_CALLS.delete('__t');NOVA.wakeWait=true;dgPump();true");
    expect(await cues(page)).toEqual([]);
    await js(page, 'NOVA.wakeWait=false;dgPump();true');
    await expect.poll(() => cues(page)).toEqual([['done', [await nameOf(page, i)], 1]]);
  } finally {
    await js(page, "NOVA_CALLS.delete('__t');true");
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['busy is retried, and an item older than 2 minutes is dropped', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await logTold(page);
    await stubCue(page, ['busy', 'busy']);
    await inTalk(page);
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await expect.poll(() => js<number>(page, '__cues.length'), { timeout: 10_000 }).toBe(3);
    await expect.poll(() => js<number>(page, 'DG.q.length')).toBe(0);
    expect(await toldLog(page)).toContainEqual({ how: 'cue', kind: 'done', n: 1 });
    // always busy: 2 minutes later it is dropped and logged as dropped
    await stubCue(page, Array(50).fill('busy'));
    await js(page, "dgQueue({kind:'timer',names:[],n:1});true");
    await expect.poll(() => js<number>(page, '__cues.length')).toBeGreaterThan(0);
    await js(page, 'NS.skew+=121000;true');
    await expect.poll(() => js<number>(page, 'DG.q.length'), { timeout: 5000 }).toBe(0);
    expect(await toldLog(page)).toContainEqual({ how: 'dropped', kind: 'timer', n: 1 });
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['a cue answered after the talk changed is sent again by the outside rules', async (page, errors) => {
  await ready(page);
  await reset(page);
  const changing = (p: Page) =>
    js(p, "desktop.nova.novaCue=(k,names,n)=>{__cues.push([k,names,n]);NOVA.sess++;NOVA.live=false;return Promise.resolve('sent');};true");
  try {
    await logTold(page);
    // Speak mode: the cue's answer is not trusted, a said line follows
    await js(page, "SET.novaTellDone='speak';true");
    await stubCue(page);
    await stubSay(page);
    await changing(page);
    await inTalk(page);
    const i = await newClaude(page);
    await notify(page, i, 'done');
    const name = await nameOf(page, i);
    await expect.poll(() => says(page)).toEqual([['done', [name], 1, 'en']]);
    expect(await cues(page)).toEqual([['done', [name], 1]]);
    // Chime mode: dropped (the quiet form already ran)
    await js(page, "SET.novaTellDone='chime';__tl.length=0;true");
    await stubCue(page);
    await stubSay(page);
    await changing(page);
    await inTalk(page);
    await js(page, 'NS.skew+=11000;true');
    await notify(page, i, 'failed');
    await expect.poll(() => toldLog(page)).toContainEqual({ how: 'dropped', kind: 'failed', n: 1 });
    expect(await cues(page)).toEqual([['failed', [name], 1]]);
    expect(await says(page)).toEqual([]);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['Speak mode outside a talk says three sessions once', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await logTold(page);
    await js(page, "SET.novaTellDone='speak';NOVA.lang='en';true");
    await stubSay(page);
    const ids = [await newClaude(page), await newClaude(page), await newClaude(page)];
    await js(page, `(()=>{for(const i of ${JSON.stringify(ids)})ckNotify(__dgT[i],'done','tests fixed');return true;})()`);
    await expect.poll(() => says(page)).toEqual([['done', [await nameOf(page, ids[0]), await nameOf(page, ids[1])], 3, 'en']]);
    await expect.poll(() => js<number>(page, 'DG.q.length')).toBe(0);
    expect(await toldLog(page)).toContainEqual({ how: 'say', kind: 'done', n: 3 });
    // Chime mode outside a talk says nothing
    await js(page, "SET.novaTellDone='chime';NS.skew+=11000;true");
    await notify(page, ids[0], 'done');
    await told(page);
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    expect((await says(page)).length).toBe(1);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['a key error drops the say and logs it as dropped', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await logTold(page);
    await js(page, "SET.novaTellAsk='speak';true");
    await stubSay(page, 'ENOKEY');
    const i = await newClaude(page);
    await notify(page, i, 'waiting');
    await expect.poll(() => toldLog(page)).toContainEqual({ how: 'dropped', kind: 'waiting', n: 1 });
    expect((await says(page)).length).toBe(1);
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    // the told lines carry the fixed words and the count only, never the error code
    expect(JSON.stringify(await toldLog(page))).not.toContain('ENOKEY');
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['a waiting question set to Chime is said in a talk with the chime and the glow', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await spyChime(page);
    await stubCue(page);
    await inTalk(page);
    await js(page, "SET.novaTellAsk='chime';true");
    const i = await newClaude(page);
    await notify(page, i, 'waiting');
    await expect.poll(() => cues(page)).toEqual([['waiting', [await nameOf(page, i)], 1]]);
    expect(await chimes(page)).toBe(1);
    expect(await glowing(page, '#nova-ai')).toBe(true);
    // Nothing mode: no cue in a talk either
    await js(page, "SET.novaTellDone='off';NS.skew+=11000;true");
    await notify(page, i, 'done');
    await told(page);
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    expect((await cues(page)).length).toBe(1);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);
appBodies.push(['CI and deploys set to Speak are said outside a talk with the project name only, through the fixed kinds', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await logTold(page);
    await stubSay(page);
    await js(page, "SET.novaTellCi='speak';NOVA.lang='en';true");
    await js(page, "dgRemote('C:/code/dagi',{ci:{state:'run'},deploy:{state:'run'}},{ci:{state:'ok'},deploy:{state:'fail'}});true");
    await expect.poll(() => says(page)).toEqual([['ci_ok', ['dagi'], 1, 'en'], ['deploy_fail', ['dagi'], 1, 'en']]);
    await expect.poll(() => js<number>(page, 'DG.q.length')).toBe(0);
    expect(await toldLog(page)).toContainEqual({ how: 'say', kind: 'ci_ok', n: 1 });
    // two projects in one gather window: one line naming both, each project once
    await js(page, "__says.length=0;dgRemote('C:/code/a',{ci:{state:'run'}},{ci:{state:'fail'}});dgRemote('C:/code/b',{ci:{state:'run'}},{ci:{state:'fail'}});dgRemote('C:/code/a',{ci:{state:'ok'}},{ci:{state:'fail'}});true");
    await expect.poll(() => says(page)).toEqual([['ci_fail', ['a', 'b'], 2, 'en']]);
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['the digest goes with a restart', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await js(page, "dgPush({k:'ci',at:nsClock(),name:'x',ok:true,src:'remote',top:'x',answered:false},false);DG.from=nsClock()-60000;dgLand();nsPin('digest',true);nsWrite();true");
    expect(await js<boolean>(page, "NS.chips.has('digest')")).toBe(true);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    // the ring is memory only; the pin stays, and the chip is the always-present one with nothing new (the user, 2026-12-14)
    expect(await js<number>(page, 'DG.ev.length')).toBe(0);
    expect(await js<boolean>(page, "NS.S.pinned.includes('digest')")).toBe(true);
    expect(await js<boolean>(page, "NS.chips.has('digest')&&!NS.chips.get('digest').unseen")).toBe(true);
    expect(await js<string>(page, 'NS_KINDS.digest.label()')).toBe('Digest');
  } finally {
    await js(page, "nsPin('digest',false);nsWrite();true");
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(['an approval holds the queue only while it waits: refused or lapsed it does not', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await stubCue(page);
    await inTalk(page);
    await js(page, "NOVA.state='speaking';true");
    const i = await newClaude(page);
    await notify(page, i, 'done');
    await told(page);
    // a live approval of this talk holds it
    await js(page, "NOVA.state='listening';NAP.apr={sess:NOVA.sess,key:'k',at:performance.now(),ok:false,no:false};dgPump();true");
    expect(await cues(page)).toEqual([]);
    // refused: no hold any more
    await js(page, 'NAP.apr.no=true;dgPump();true');
    await expect.poll(() => js<number>(page, '__cues.length')).toBe(1);
    // lapsed: no hold either
    await js(page, "NAP.apr={sess:NOVA.sess,key:'k',at:performance.now()-NOVA_APPROVE_MS-1,ok:false,no:false};NOVA.state='speaking';NS.skew+=11000;true");
    await notify(page, i, 'failed');
    await told(page);
    await js(page, "NOVA.state='listening';dgPump();true");
    await expect.poll(() => js<number>(page, '__cues.length')).toBe(2);
    // an approval of an older talk holds nothing
    await js(page, "NAP.apr={sess:NOVA.sess-1,key:'k',at:performance.now(),ok:false,no:false};true");
    expect(await js<boolean>(page, 'novaAprOpen()')).toBe(false);
  } finally {
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(["an item waiting is dropped when do not disturb, Nova AI off or Nothing starts before it goes", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await logTold(page);
    await stubCue(page);
    await inTalk(page);
    const i = await newClaude(page);
    const held = async (kind: string) => {
      // held behind the user's words
      await js(page, 'NS.skew+=11000;NOVA.heardAt=nsClock();true');
      await notify(page, i, kind);
      await told(page);
      expect(await js<number>(page, 'DG.q.length')).toBe(1);
    };
    await held('done');
    await js(page, 'globalThis.__ds0=dgSilent;dgSilent=()=>true;dgPump();true');
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    expect(await toldLog(page)).toContainEqual({ how: 'dropped', kind: 'done', n: 1 });
    await js(page, 'dgSilent=__ds0;delete globalThis.__ds0;true');
    await held('failed');
    await js(page, 'SET.nova=false;dgPump();true');
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    expect(await toldLog(page)).toContainEqual({ how: 'dropped', kind: 'failed', n: 1 });
    await js(page, "SET.nova=true;SET.novaTellAsk='chime';true");
    await held('waiting');
    await js(page, "SET.novaTellAsk='off';dgPump();true");
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    expect(await toldLog(page)).toContainEqual({ how: 'dropped', kind: 'waiting', n: 1 });
    // and outside a talk a say waiting while Speak turns into Chime is dropped
    await js(page, "SET.novaTellDone='speak';NOVA.live=false;NOVA.play.st='playing';true");
    await stubSay(page);
    await js(page, 'NS.skew+=11000;true');
    await notify(page, i, 'done');
    await told(page);
    expect(await js<any[]>(page, 'DG.q.map(x=>x.route)')).toEqual(['say']);
    await js(page, "SET.novaTellDone='chime';NOVA.play.st='';dgPump();true");
    expect(await js<number>(page, 'DG.q.length')).toBe(0);
    expect(await cues(page)).toEqual([]);
    expect(await says(page)).toEqual([]);
  } finally {
    await js(page, "NOVA.play.st='';true");
    await noClaude(page);
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

appBodies.push(["a wake's first turn holds cues until the user speaks, types or Nova AI answers, and ends with the talk", async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await stubCue(page);
    await inTalk(page);
    // the page's own events of this talk: heard, a finished said, a typed turn sent, the talk's end
    await js(page, "NOVA.wakeWait=true;novaEvent(NOVA.sess,{t:'heard',text:'',done:false});true");
    expect(await js<any>(page, '({w:NOVA.wakeWait,h:nsClock()-NOVA.heardAt<5000})')).toEqual({ w: false, h: true });
    await js(page, "NOVA.wakeWait=true;novaEvent(NOVA.sess,{t:'said',text:'Hi',done:false});true");
    expect(await js<boolean>(page, 'NOVA.wakeWait')).toBe(true);
    await js(page, "novaEvent(NOVA.sess,{t:'said',text:'Hi',done:true});true");
    expect(await js<boolean>(page, 'NOVA.wakeWait')).toBe(false);
    await js(page, "globalThis.__tt0=desktop.nova.novaTextTurn;desktop.nova.novaTextTurn=()=>Promise.resolve('sent');NOVA.wakeWait=true;true");
    await js(page, "nsTypeToNova('hello').then(()=>true)");
    expect(await js<boolean>(page, 'NOVA.wakeWait')).toBe(false);
    await js(page, "NOVA.wakeWait=true;novaEnded('stopped');true");
    expect(await js<any>(page, '({w:NOVA.wakeWait,l:NOVA.live})')).toEqual({ w: false, l: false });
  } finally {
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe("Nova AI's digest (app)", { tag: ['@app', '@novasurface', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of [...bodies, ...appBodies]) test(name, async ({ app }) => body(app.page, app.consoleErrors));

  test('do not disturb holds the cue and the say, not the ring', async ({ app }) => {
    const { page } = app;
    await ready(page);
    await reset(page);
    try {
      await js(page, "SET.novaDnd=true;SET.novaTellDone='speak';true");
      await stubCue(page);
      await stubSay(page);
      await inTalk(page);
      const i = await newClaude(page);
      await notify(page, i, 'done');
      await told(page);
      expect(await js<string>(page, 'DG.ev[0]?.k')).toBe('done');
      expect(await js<number>(page, 'DG.q.length')).toBe(0);
      // outside a talk the say is held too
      await js(page, 'NOVA.live=false;NS.skew+=11000;true');
      await notify(page, i, 'done');
      await told(page);
      expect(await js<number>(page, 'DG.q.length')).toBe(0);
      expect(await cues(page)).toEqual([]);
      expect(await says(page)).toEqual([]);
    } finally {
      await js(page, 'SET.novaDnd=false;true');
      await noClaude(page);
      await reset(page);
    }
    expect(app.consoleErrors).toEqual([]);
  });

  test("the log has the cue's counts and never a window name", async ({ app, sandbox }) => {
    const { page } = app;
    await ready(page);
    await reset(page);
    fs.mkdirSync(path.join(sandbox, 'secretname'), { recursive: true });
    const rust = (re: RegExp) =>
      logFiles(sandboxLogs(sandbox))
        .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
        .filter((l) => re.test(l));
    // the told aloud lines of this test only: the earlier tests of this file's app logged theirs into the same files
    await js(page, 'log.flush().then(()=>true)');
    const toldBefore = rust(/told aloud/).length;
    const toldNow = () => rust(/told aloud/).slice(toldBefore);
    try {
      // the real nova_cue in sandbox mode with only NOVA.live set: Rust has no talk and answers none, which the queue
      // re-routes by the outside rules (Chime mode: dropped)
      await inTalk(page);
      const i = await js<number>(page, "(globalThis.__dgT||=[]).push((t=>{ckOf(t);return t;})(openAgent(rootPath+FS.sep+'secretname',{cmd:CK.agentCmd(),w:900,h:420})))-1");
      expect(await nameOf(page, i)).toBe('secretname');
      await notify(page, i, 'done');
      await expect.poll(() => rust(/nova cue/).length, { timeout: 15_000 }).toBeGreaterThan(0);
      expect(rust(/nova cue/)[0]).toMatch(/names=1\b/);
      expect(rust(/nova cue/)[0]).toMatch(/outcome="?none"?/);
      // the quiet form's told line and the queue's own (its message is told aloud, so the page log never folds it into
      // the chime's line): Rust answered none, the queue re-routed it by the outside rules (Chime mode: dropped)
      await expect.poll(async () => {
        await js(page, 'log.flush().then(()=>true)');
        return toldNow().length;
      }, { timeout: 15_000 }).toBeGreaterThan(0);
      expect(toldNow()[0]).toMatch(/how="?dropped"?/);
      expect(toldNow()[0]).toMatch(/kind="?done"?/);
      expect(toldNow()[0]).toMatch(/\bn=1\b/);
      expect(rust(/\btold\b.*how="?chime"?/).length).toBeGreaterThan(0);
      // every line, the window's name never; only the terminal's own spawn line is left out (pty spawn logs its
      // folder, cwd, from before slice 3)
      const all = rust(/./).filter((l) => !/\bpty\s+spawn\b/.test(l)).join('\n');
      expect(all).toMatch(/told aloud/);
      expect(all).not.toContain('secretname');
    } finally {
      await noClaude(page);
      await reset(page);
    }
    expect(app.consoleErrors).toEqual([]);
  });
});

test.describe("Nova AI's digest (demo)", { tag: ['@demo', '@novasurface', '@cockpit'] }, () => {
  for (const [name, body] of [...bodies, ...demoBodies]) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
