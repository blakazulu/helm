import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { editPermission, lines, permission, realIdle, working } from '../fixtures/tui-samples';

/**
 * Nova's digest (round 67 F; spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Digest glance";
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
   and records what Helm writes ---- */
const ESC = '\x1b';
const screen = (s: string) => `${ESC}[?2004h${ESC}[2J${ESC}[3J${ESC}[H` + lines(s).join('\r\n');
const OWN = "t=>{t.sent=[];t.sess.write=d=>{t.sent.push(d);};const w=t.term.write.bind(t.term);t.rawWrite=w;t.term.write=(d,cb)=>{if(typeof cb==='function')cb();};return t;}";
const put = (page: Page, i: number, s: string) =>
  page.evaluate(([n, x]) => new Promise<void>((ok) => (globalThis as any).eval(`__dgT[${n}]`).rawWrite(x, ok)), [i, s] as [number, string]);
const read = (page: Page, i: number) => js<string>(page, `(()=>{const t=__dgT[${i}];ckApply(t,AGP.screen(ckLines(t)));return t.ag.st;})()`);
/** A Claude window idle at its input box; in the app the start command Helm types first is waited for and forgotten. */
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

bodies.push(['an answer through Helm marks its ask row answered', async (page, errors) => {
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
    await expect(tilesOf(page).locator('.ns-dg-n')).toHaveText(['2', '1', '1', '1', '0', '5']);
    expect(await tilesOf(page).evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')))).toEqual(
      ['Finished, 2', 'Failed, 1', 'Waiting for you, 1', 'CI changed, 1', 'Deploys, 0', 'All, 5']);
    // a tile with nothing is no button
    expect(await tilesOf(page).evaluateAll((l) => l.map((b) => b.tagName))).toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'DIV', 'BUTTON']);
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
    await expect(q).toContainText('Only you answer. Nova never clicks these.');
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

bodies.push(['the arrow keys move between the tiles and skip the dimmed ones', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    // done, ask and deploy: Failed and CI changed are 0 (dimmed, no buttons)
    await js(page, `(()=>{const now=nsClock();DG.from=now-60000;
      dgPush({k:'done',at:now-3000,wid:-1,name:'x',src:'agent',dur:1000,answered:false},false);
      dgPush({k:'ask',at:now-2000,wid:-2,name:'x',src:'agent',askH:dgHash('q'),answered:false},false);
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
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['use_helm refuses the digest\'s answer buttons and see_helm counts them', async (page, errors) => {
  await ready(page);
  await reset(page);
  await noClaude(page);
  try {
    const i = await ownClaude(page);
    await asks(page, i, permission);
    await askRow(page);
    const r = await js<any>(page, "novaRunTool('see_helm',{where:'cards'})");
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.outline).toContain('Claude asks you something here (3 answers); only you answer it.');
    for (const bit of ['proceed', "don't ask again", 'git push', 'tell Claude']) expect(r.outline).not.toContain(bit);
    // a ref to an answer button (as a choices answer could give one) is refused with the reason
    const u = await js<any>(page, `(()=>{NOVA_SEE.refs.set('b9990',document.querySelector('.ns-dg-q [data-ck=answer]'));return novaRunTool('use_helm',{action:'press',ref:'b9990'});})()`);
    expect(u).toEqual({ error: "That answers Claude's question, which only you do: click your answer in Helm." });
    // by its words it is not even there to press
    const v = await js<any>(page, "novaRunTool('use_helm',{action:'press',name:'Yes',where:'cards'})");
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
  try {
    const i = await newClaude(page);
    const j = await newClaude(page);
    await js(page, `(()=>{const now=nsClock();DG.from=now-60000;
      for(const [w,k] of [[__dgT[${i}],'done'],[__dgT[${j}],'done'],[__dgT[${i}],'ask']])
        dgPush({k,at:now-1000,wid:w.wid,name:ckName(w),src:'agent',answered:false,...(k==='ask'?{askH:dgHash('q')}:{})},false);return true;})()`);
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
    await expect(bell).toHaveAttribute('title', 'Chime on');
    await expect(bell).toHaveAttribute('aria-label', 'Chime on or off');
    await expect(card(page).locator('.ns-dg-ft span')).toHaveText('When something finishes: chime and glow, Nova says it in a talk');
    await bell.click();
    expect(await js<boolean>(page, 'SET.novaChime')).toBe(false);
    expect(await js<boolean>(page, "'chime' in (NOVA.edit||{})")).toBe(false);
    await expect(bell).toHaveAttribute('title', 'Chime off');
  } finally {
    await js(page, "SET.novaChime=true;store.set('canvas-terminal-settings',SET);pfSync();true");
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['reduced motion: no pulse and no expand spring', async (page, errors) => {
  await ready(page);
  await reset(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await js(page, "DG.from=nsClock()-60000;dgPush({k:'ask',at:nsClock(),wid:-1,name:'x',src:'agent',askH:dgHash('q'),answered:false},false);true");
    await openDigest(page);
    const hot = card(page).locator('.ns-dg-tile.hot');
    await expect(hot).toHaveCount(1);
    expect(await hot.evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe('none');
    // no expand spring (Helm's reduced motion rule leaves every transition at 1 ms at most)
    expect(await card(page).locator('.ns-dg-x').evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThanOrEqual(0.001);
  } finally {
    await page.emulateMedia({ reducedMotion: null });
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

/* app only: a restart of Helm */
const appBodies: [string, Body][] = [];
appBodies.push(['the digest goes with a restart', async (page, errors) => {
  await ready(page);
  await reset(page);
  try {
    await js(page, "dgPush({k:'ci',at:nsClock(),name:'x',ok:true,src:'remote',top:'x',answered:false},false);DG.from=nsClock()-60000;dgLand();nsPin('digest',true);nsWrite();true");
    expect(await js<boolean>(page, "NS.chips.has('digest')")).toBe(true);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    // the ring is memory only; the pin stays, but a kind with nothing in it brings no chip back (nsInit asks has())
    expect(await js<number>(page, 'DG.ev.length')).toBe(0);
    expect(await js<boolean>(page, "NS.S.pinned.includes('digest')")).toBe(true);
    expect(await js<boolean>(page, "NS.chips.has('digest')")).toBe(false);
  } finally {
    await js(page, "nsPin('digest',false);nsWrite();true");
    await reset(page);
  }
  expect(errors).toEqual([]);
}]);

test.describe("Nova's digest (app)", { tag: ['@app', '@novasurface', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of [...bodies, ...appBodies]) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe("Nova's digest (demo)", { tag: ['@demo', '@novasurface', '@cockpit'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
