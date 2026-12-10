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
  await js(page, `(()=>{NS.skew=0;DG.ev=[];DG.from=0;DG.awayAt=0;DG.subs=DG.subs.filter(f=>!f.__test);
    if(globalThis.__dgLand0){dgLand=__dgLand0;delete globalThis.__dgLand0;}
    const c=NS.chips.get('digest');if(c){c.card?.remove();c.btn.remove();NS.chips.delete('digest');if(NS.el)nsRender();}return true;})()`);
}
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
  test.fixme(true, "needs Task 4's digest kind");
  await ready(page);
  await reset(page);
  try {
    const i = await newClaude(page);
    const j = await newClaude(page);
    await js(page, 'dgAway(nsClock());true');
    await notify(page, i, 'done');
    await notify(page, j, 'failed');
    await js(page, 'NS.skew+=300000;dgBack(nsClock());true');
    const chip = page.locator('.ns-chip[data-kind=digest]');
    await expect(chip).toHaveClass(/\bnew\b/);
    await expect(chip).toHaveAttribute('aria-label', /2 new/);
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

test.describe("Nova's digest (app)", { tag: ['@app', '@novasurface', '@cockpit'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app }) => body(app.page, app.consoleErrors));
});

test.describe("Nova's digest (demo)", { tag: ['@demo', '@novasurface', '@cockpit'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors));
});
