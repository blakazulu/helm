import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test, typeText } from '../fixtures';
import { takeFromRecycleBin } from '../fixtures/recycle';

/**
 * Nova AI's answer, part one (slice 2 of Nova AI's surface, plan docs/superpowers/plans/2026-12-10-nova-surface-slice-2.md,
 * Task 3): the talk's web sources and typed turns on the page (part 767). Rust's 'grounding' event (one per frame's
 * groundingMetadata, stamped with the reply's turn) is kept per turn in NG: sources merged across frames and capped,
 * supports pointing into the merged list, the Google queries as text; the newest NG_TURNS turns; all gone at a talk's
 * end. Links open only when they are http or https, quietly (openLink(uri, true): Rust logs no host). Typed lines go
 * into the live talk through nsTypeToNova / nsTypeField (nova_text_turn, stubbed here): each outcome says why it did
 * not go, the field keeps the text until the page knows it went out (queued: marked sending until Rust's 'typed'
 * event), and typed words never count as a spoken approval. The answer card itself is Task 4's.
 *
 * Review Focus 1 (grounding that arrives late or twice: the merge, the per-turn store), 2 (what the web can send: bad
 * URIs never kept or opened, sources without a link kept once, citations to a dropped source removed) and 4 (a typed
 * follow-up at the wrong moment: no talk, busy, queued then sent or dropped, the demo, never an approval).
 *
 * Task 4, the answer card (round 67 B, part 7691): show {kind:'answer', args:{q, a, more, next}} keeps the answer (ANS,
 * up to ANS_KEEP, memory only) with the sources of its turn (the app: nsSources(ctx.turn) and later ones through
 * ansGround; the demo: Task 6's DEMO_ANSWER) and draws the mockup's answer: the question, the short answer, the longer
 * text with citation buttons ([k] of a source that exists), "N sources agree" or "N sources", the Google Search line
 * (queries as text), the sources with what they back up and Open source; Ask more (Nova AI's follow-ups and the field
 * nova.ask, into the talk) and Copy. A read answers counts only. Review Focus 1 (late sources), 2 (too much from Nova AI,
 * citations without a source, reads never carry text) and 3 (Hebrew).
 *
 * Since the web card (plan docs/superpowers/plans/2026-12-15-nova-web-card.md, Task 4): the answer has no chip or card
 * of its own (alias 'web'). It is a row of the web card's list and, while selected (WEB.sel), shows in the answer block
 * (.ns-wb .ns-an, WEB_PANES.a), made once so the follow-up field survives a story selected in between and a fold. The
 * list is the history (the old Back and ANS.at are gone): a new answer is selected and shown; another row shows another.
 */

type World = 'app' | 'demo';
type Body = (page: Page, errors: string[], w: World, sandbox?: string) => Promise<void>;
const bodies: [string, Body][] = [];
const appOnly: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

async function ready(page: Page) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&NOVA.ready&&typeof novaGrounding==="function"'), { timeout: 30_000 }).toBe(true);
  await js(page, 'ngReset();NOVA.live=false;true');
}
/** One 'grounding' event as Rust sends it, through novaEvent with the talk live for the call (as nova-effects does). */
const ground = (page: Page, m: object) =>
  js(page, `(()=>{const was=NOVA.live;NOVA.live=true;try{novaEvent(NOVA.sess,${JSON.stringify({ t: 'grounding', ...m })})}finally{NOVA.live=was}return true})()`);
const sources = (page: Page, turn: number | null) => js<{ src: { title: string; uri: string; domain: string }[]; sup: { text: string; src: number[] }[]; searched: string[] }>(page, `nsSources(${JSON.stringify(turn)})`);
const ch = (title: string, uri = 'https://' + title + '.example/') => ({ title, uri });
const toastText = (page: Page) => js<string>(page, "document.querySelector('#toast')?.classList.contains('on')?document.querySelector('#toast').textContent:''");
const novaLogs = (page: Page) => js<string>(page, "JSON.stringify(log.entries().filter(e=>e.area==='nova'))");

bodies.push(['grounding is kept per turn, merged and capped', async (page, errors) => {
  await ready(page);
  await ground(page, { turn: 4, chunks: [ch('a'), ch('b')], supports: [], queries: [] });
  await ground(page, { turn: 4, chunks: [ch('b'), ch('c')], supports: [{ text: 'backed', chunks: [1] }], queries: [] });
  const s = await sources(page, 4);
  expect(s.src.map((x) => x.title)).toEqual(['a', 'b', 'c']);
  expect(s.sup).toEqual([{ text: 'backed', src: [2] }]);
  // twelve sources: ten kept
  await ground(page, { turn: 6, chunks: Array.from({ length: 12 }, (_, i) => ch('s' + i)), supports: [], queries: [] });
  expect((await sources(page, 6)).src.length).toBe(10);
  expect(await sources(page, 5)).toEqual({ src: [], sup: [], searched: [] });
  expect(await sources(page, null)).toEqual({ src: [], sup: [], searched: [] });
  // a copy: changing it changes nothing kept
  expect(await js<number>(page, 'nsSources(4).src.splice(0),nsSources(4).src.length')).toBe(3);
  // not shaped as the event: dropped
  await ground(page, { turn: 'x', chunks: [ch('z')] });
  await ground(page, { turn: 7, chunks: 'nope' });
  expect(await js<number>(page, 'NG.turns.size')).toBe(2);
  // nine turns: the newest eight stay
  await js(page, 'ngReset();true');
  for (let t = 1; t <= 9; t++) await ground(page, { turn: t, chunks: [ch('t' + t)], supports: [], queries: [] });
  expect(await js<number[]>(page, '[...NG.turns.keys()].sort((a,b)=>a-b)')).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
  // the log has the counts only
  const g = await js<any[]>(page, "log.entries().filter(e=>e.area==='nova'&&e.msg==='grounding').map(e=>e.data)");
  expect(g.length).toBeGreaterThan(0);
  for (const d of g) expect(Object.keys(d).sort()).toEqual(['queries', 'sources', 'supports']);
  expect(await novaLogs(page)).not.toContain('.example');
  expect(errors).toEqual([]);
}]);

bodies.push(['sources without a link are kept once', async (page, errors) => {
  await ready(page);
  const m = { turn: 2, chunks: [{ title: 'bad', uri: '' }, { title: '', uri: '' }], supports: [{ text: 'only dropped', chunks: [1] }, { text: 'both', chunks: [1, 0] }, { text: 'nowhere', chunks: [9, -1] }], queries: [] };
  await ground(page, m);
  await ground(page, m);
  const s = await sources(page, 2);
  expect(s.src).toEqual([{ title: 'bad', uri: '', domain: '' }]);
  // the same frame twice: each support once
  expect(s.sup).toEqual([{ text: 'both', src: [0] }]);
  expect(errors).toEqual([]);
}]);

bodies.push(['the search queries are kept as text', async (page, errors) => {
  await ready(page);
  await ground(page, { turn: 3, chunks: [], supports: [], queries: ['node lts', 'node lts', '<b>x</b>'] });
  await ground(page, { turn: 3, chunks: [], supports: [], queries: ['a', 7, 'b', 'c', 'd'] });
  expect((await sources(page, 3)).searched).toEqual(['node lts', '<b>x</b>', 'a', 'b', 'c']);
  // cut to 100
  await ground(page, { turn: 8, chunks: [], supports: [], queries: ['q'.repeat(300)] });
  expect((await sources(page, 8)).searched[0].length).toBe(100);
  expect(await novaLogs(page)).not.toContain('node lts');
  expect(errors).toEqual([]);
}]);

bodies.push(['a bad URI is never kept or opened', async (page, errors) => {
  await ready(page);
  await ground(page, { turn: 1, chunks: [{ title: 'evil', uri: 'javascript:alert(1)' }, { title: 'sp', uri: 'https://a.example/x y' }], supports: [], queries: [] });
  expect((await sources(page, 1)).src.map((x) => x.uri)).toEqual(['', '']);
  await js(page, 'window.__ol=[];window.__olReal=openLink;openLink=(u,q)=>{__ol.push([u,q])};true');
  try {
    expect(await js<boolean>(page, "nsOpenSource('javascript:alert(1)','answer')")).toBe(false);
    expect(await js<boolean>(page, "nsOpenSource('file:///C:/x','answer')")).toBe(false);
    expect(await js<unknown[]>(page, '__ol')).toEqual([]);
    // the log's flood guard counts a second "nova surface" line within 2 s instead of writing it, and the To-dos and
    // Time chips made at start log one: wait until the last such line is over 2 s old
    await expect
      .poll(() => js<boolean>(page, "(()=>{const e=log.entries().filter(e=>e.area==='nova'&&e.msg.startsWith('surface'));return !e.length||Date.now()-e[e.length-1].t>2200})()"), { timeout: 15_000 })
      .toBe(true);
    expect(await js<boolean>(page, "nsOpenSource('https://a.example/','answer')")).toBe(true);
    expect(await js<unknown[]>(page, '__ol')).toEqual([['https://a.example/', true]]);
    const l = await js<any[]>(page, "log.entries().filter(e=>e.area==='nova'&&e.msg==='surface'&&e.data?.what==='opened link').map(e=>e.data)");
    expect(l.length).toBe(1);
    expect(JSON.stringify(l)).not.toContain('example');
  } finally {
    await js(page, 'openLink=window.__olReal;true');
  }
  expect(errors).toEqual([]);
}]);

bodies.push(['the domain shown', async (page, errors) => {
  await ready(page);
  expect(await js<string>(page, "nsDomain('nodejs.org','https://vertexaisearch.cloud.google.com/grounding-api-redirect/x')")).toBe('nodejs.org');
  expect(await js<string>(page, "nsDomain('Node.js Releases','https://www.nodejs.org/en')")).toBe('nodejs.org');
  expect(await js<string>(page, "nsDomain('Some title','')")).toBe('');
  expect(await js<string>(page, "nsDomain('Some title','https://vertexaisearch.cloud.google.com/x')")).toBe('');
  // the mark: the first letter, hidden from screen readers
  expect(await js<string[]>(page, "(()=>{const i=nsFav('nodejs.org');return[i.tagName,i.className,i.textContent,i.getAttribute('aria-hidden'),String(!!i.style.getPropertyValue('--sc'))]})()")).toEqual(['I', 'ns-fv', 'N', 'true', 'true']);
  expect(errors).toEqual([]);
}]);

bodies.push(['the end of a talk forgets the sources', async (page, errors) => {
  await ready(page);
  await ground(page, { turn: 1, chunks: [ch('a')], supports: [], queries: ['q'] });
  expect(await js<number>(page, 'NG.turns.size')).toBe(1);
  await js(page, "novaEnded('stopped');true");
  expect(await js<number>(page, 'NG.turns.size')).toBe(0);
  expect(errors).toEqual([]);
}]);

appOnly.push(['the tool event carries its turn into the call', async (page, errors) => {
  await ready(page);
  await js(page, `window.__rt=novaRunTool;window.__ta=novaToolAnswer;window.__turn='unset';
    novaRunTool=async(n,a,ctx)=>{window.__turn=ctx.turn;return{ok:true}};novaToolAnswer=()=>{};true`);
  try {
    await js(page, "novaToolCall({id:'9',name:'list_windows',args:{},turn:3})");
    expect(await js<unknown>(page, '__turn')).toBe(3);
    await js(page, "novaToolCall({id:'10',name:'list_windows',args:{}})");
    expect(await js<unknown>(page, '__turn')).toBe(null);
  } finally {
    await js(page, 'novaRunTool=window.__rt;novaToolAnswer=window.__ta;true');
  }
  expect(errors).toEqual([]);
}]);

/** The typed-text secret every test checks the log for. */
const SECRET = 'what about the k2 summit';
appOnly.push(['typed words: each outcome says why, the field keeps them until they went, and never approves', async (page, errors, _w, sandbox) => {
  await ready(page);
  await js(page, `window.__tt=desktop.nova.novaTextTurn;window.__ans=[];window.__calls=0;
    desktop.nova.novaTextTurn=async t=>{window.__calls++;const a=__ans.shift();if(a==='throw')throw new Error('x');return a};
    window.__cap=[];window.__nc=novaCaption;novaCaption=(t,w)=>{__cap.push([t,w]);return __nc(t,w)};true`);
  const say = (o: string) => js<string>(page, `nsTypeSay(${JSON.stringify(o)})`);
  const lastHeard = () => js<string>(page, "(()=>{const T=ND.talks[0];if(!T||T.key!==ndKey())return'';const u=ndLastTurn(T);return u?u.hd:''})()");
  try {
    await js(page, 'NOVA.live=true;true');
    // sent: the caption and a finished user line in What Nova AI did
    await js(page, "__ans.push('sent');true");
    expect(await js<string>(page, `nsTypeToNova(${JSON.stringify('  ' + SECRET + '  ')})`)).toBe('sent');
    expect(await js<unknown[]>(page, '__cap.at(-1)')).toEqual([SECRET, 'You']);
    expect(await lastHeard()).toBe(SECRET);
    // busy (and a rejection), none: their toasts
    await js(page, "__ans.push('busy');true");
    expect(await js<string>(page, "nsTypeToNova('x')")).toBe('busy');
    expect(await toastText(page)).toBe(await say('busy'));
    expect(await say('busy')).toBe("Nova AI can't take typed words right now. Try again in a moment.");
    await js(page, "__ans.push('throw');true");
    expect(await js<string>(page, "nsTypeToNova('x')")).toBe('busy');
    await js(page, "__ans.push('none');true");
    expect(await js<string>(page, "nsTypeToNova('x')")).toBe('none');
    expect(await toastText(page)).toBe('Nova AI is not in a talk. Click Nova AI, then ask again.');
    expect(await js<string>(page, "nsTypeToNova('   ')")).toBe('empty');

    // the field: sent clears it; busy and none keep it
    await js(page, "window.__f=document.createElement('input');document.body.append(__f);true");
    for (const [a, keep] of [['sent', false], ['busy', true], ['none', true]] as const) {
      await js(page, `__f.value='line';__ans.push('${a}');true`);
      expect(await js<string>(page, 'nsTypeField(__f)')).toBe(a);
      expect(await js<string>(page, '__f.value')).toBe(keep ? 'line' : '');
    }
    // queued: kept and marked sending; a later typed sent clears it
    await js(page, "__f.value='q1';__ans.push('queued');true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    expect(await js<unknown[]>(page, "[__f.value,__f.classList.contains('sending'),__f.readOnly,__f.getAttribute('aria-busy')]")).toEqual(['q1', true, true, 'true']);
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('busy');
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'sent'});true");
    expect(await js<unknown[]>(page, "[__f.value,__f.classList.contains('sending'),__f.readOnly]")).toEqual(['', false, false]);
    // queued then dropped: the text comes back, editable, and the toast says so
    await js(page, "__f.value='q2';__ans.push('queued');true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    await js(page, "__f.value='';novaEvent(NOVA.sess,{t:'typed',outcome:'dropped'});true");
    expect(await js<unknown[]>(page, "[__f.value,__f.classList.contains('sending'),__f.readOnly]")).toEqual(['q2', false, false]);
    expect(await toastText(page)).toBe(await say('dropped'));
    // the 'typed' event before the queued answer still settles the field
    await js(page, "__f.value='q3';desktop.nova.novaTextTurn=async()=>{novaEvent(NOVA.sess,{t:'typed',outcome:'sent'});return'queued'};true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    expect(await js<unknown[]>(page, "[__f.value,__f.classList.contains('sending'),NT.early.length]")).toEqual(['', false, 0]);
    await js(page, "desktop.nova.novaTextTurn=async t=>{window.__calls++;const a=__ans.shift();if(a==='throw')throw new Error('x');return a};true");
    // a stale early outcome (typed events carry no id) settles no later line: older than NT_EARLY_MS it is dropped
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'sent'});true");
    expect(await js<number>(page, 'NT.early.length')).toBe(1);
    await js(page, 'NS.skew+=NT_EARLY_MS+500;true');
    await js(page, "__f.value='q5';__ans.push('queued');true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    expect(await js<unknown[]>(page, "[__f.value,__f.classList.contains('sending'),NT.early.length,NT.wait.length]")).toEqual(['q5', true, 0, 1]);
    await js(page, "NS.skew=0;novaEvent(NOVA.sess,{t:'typed',outcome:'dropped'});true");
    expect(await js<unknown[]>(page, "[__f.value,__f.classList.contains('sending')]")).toEqual(['q5', false]);
    // the user's edit while Rust answered is never overwritten when the queued line is dropped (nor cleared when sent)
    await js(page, "__f.value='q6';desktop.nova.novaTextTurn=async()=>{__f.value='my edit';return'queued'};true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'dropped'});true");
    expect(await js<unknown[]>(page, "[__f.value,__f.readOnly]")).toEqual(['my edit', false]);
    await js(page, "__f.value='q7';desktop.nova.novaTextTurn=async()=>{__f.value='other edit';return'queued'};true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'sent'});true");
    expect(await js<string>(page, '__f.value')).toBe('other edit');
    await js(page, "desktop.nova.novaTextTurn=async t=>{window.__calls++;const a=__ans.shift();if(a==='throw')throw new Error('x');return a};true");
    // onDone: once, with the final word, never with text
    await js(page, "window.__od=[];window.__odf=w=>__od.push(w);__f.value='q8';__ans.push('queued');true");
    expect(await js<string>(page, 'nsTypeField(__f,{onDone:__odf})')).toBe('queued');
    expect(await js<string[]>(page, '__od')).toEqual([]);
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'sent'});true");
    expect(await js<string[]>(page, '__od')).toEqual(['sent']);
    await js(page, "__od.length=0;__f.value='q9';__ans.push('queued');true");
    expect(await js<string>(page, 'nsTypeField(__f,{onDone:__odf})')).toBe('queued');
    expect(await js<string>(page, 'nsTypeField(__f,{onDone:__odf})')).toBe('busy');
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'dropped'});true");
    expect(await js<string[]>(page, '__od')).toEqual(['busy', 'dropped']);
    await js(page, "__od.length=0;__f.value='q10';__ans.push('none');true");
    expect(await js<string>(page, 'nsTypeField(__f,{onDone:__odf})')).toBe('none');
    expect(await js<string[]>(page, '__od')).toEqual(['none']);
    // a line still queued at the talk's end gets its text back (onDone: dropped)
    await js(page, "__od.length=0;__f.value='q4';__ans.push('queued');true");
    expect(await js<string>(page, 'nsTypeField(__f,{onDone:__odf})')).toBe('queued');
    await js(page, "novaEnded('stopped');true");
    expect(await js<unknown[]>(page, "[__f.value,__f.classList.contains('sending'),NT.wait.length,NT.early.length]")).toEqual(['q4', false, 0, 0]);
    expect(await js<string[]>(page, '__od')).toEqual(['dropped']);
    // a queued answer that comes after the talk ended is none, and nothing waits
    await js(page, "NOVA.live=true;desktop.nova.novaTextTurn=async()=>{novaEnded('stopped');return'queued'};true");
    expect(await js<string>(page, "nsTypeToNova('late')")).toBe('none');
    expect(await js<number>(page, 'NT.wait.length')).toBe(0);
    await js(page, "desktop.nova.novaTextTurn=async t=>{window.__calls++;const a=__ans.shift();if(a==='throw')throw new Error('x');return a};true");

    // no talk: none, without asking Rust
    const n0 = await js<number>(page, '__calls');
    await js(page, 'NOVA.live=false;true');
    expect(await js<string>(page, "nsTypeToNova('x')")).toBe('none');
    expect(await js<number>(page, '__calls')).toBe(n0);

    // an approval waiting, with the gate open (Nova AI spoke after the request and has been quiet NOVA_QUIET_MS, as
    // novaHeard needs): typing its phrase approves nothing; the same phrase heard does
    const box = path.join(sandbox!, 'nova-typed');
    const stem = 'typed-' + Date.now(), name = stem + '.txt';
    fs.mkdirSync(box, { recursive: true });
    fs.writeFileSync(path.join(box, name), 'x\n');
    await js(page, 'NOVA.live=true;NAP.apr=null;NAP.cap=null;NAP.talking=false;true');
    const del = JSON.stringify({ action: 'delete', items: ['nova-typed/' + name] });
    const ask = await js<{ needs_approval?: boolean; phrase?: string }>(page, `novaRunTool('files',${del})`);
    expect(ask.needs_approval).toBe(true);
    await js(page, "novaSpoke('speaking');novaSpoke('listening');true");
    expect(await js<boolean>(page, 'NAP.talkEnd>NAP.apr.at')).toBe(true);
    await expect.poll(() => js<boolean>(page, 'performance.now()-NAP.talkEnd>=NOVA_QUIET_MS')).toBe(true);
    await js(page, "__ans.push('sent');true");
    expect(await js<string>(page, `nsTypeToNova(${JSON.stringify(ask.phrase)})`)).toBe('sent');
    expect(await js<boolean>(page, '!!NAP.apr&&NAP.apr.ok')).toBe(false);
    const again = await js<{ error?: string; needs_approval?: boolean }>(page, `novaRunTool('files',${del})`);
    expect(again.error ?? '').toContain('I did not hear the approval');
    expect(fs.existsSync(path.join(box, name))).toBe(true);
    // the control: the same phrase spoken (Rust's 'heard' event) approves it, and the call runs
    await js(page, `novaEvent(NOVA.sess,{t:'heard',text:${JSON.stringify(ask.phrase)},done:true});true`);
    expect(await js<boolean>(page, '!!NAP.apr&&NAP.apr.ok')).toBe(true);
    const ran = await js<{ ok?: boolean; error?: string }>(page, `novaRunTool('files',${del})`);
    expect(ran.error).toBeUndefined();
    await expect.poll(() => fs.existsSync(path.join(box, name))).toBe(false);
    expect(takeFromRecycleBin(box, stem)).toBe(1);

    // no log line holds the typed text or the phrase
    const logs = await js<string>(page, 'log.text()');
    expect(logs).not.toContain(SECRET);
    expect(logs).not.toContain(ask.phrase!);
  } finally {
    await js(page, "desktop.nova.novaTextTurn=window.__tt;novaCaption=window.__nc;NOVA.live=false;NAP.apr=null;NS.skew=0;window.__f?.remove();true");
  }
  expect(errors).toEqual([]);
}]);


/* ---- Task 4: the answer card ---- */
const cardBodies: [string, Body][] = [];
const cardApp: [string, Body][] = [];
/** The web card; the answer block is its .ns-an (the .ns-an-* classes are the block's only). */
const CARD = '.ns-card[data-kind=web]';
const BLOCK = CARD + ' .ns-wb .ns-an';
type Ans = { ok?: boolean; said?: string; error?: string };
type Ctx = { cancelled: boolean; turn?: number; demo?: boolean };
const ctxOf = (w: World, turn = 7): Ctx => (w === 'demo' ? { cancelled: false, demo: true } : { cancelled: false, turn });
/** show answer through the tool, as Nova AI calls it (open: she was asked to show it). */
const answer = (page: Page, args: object | null, ctx: Ctx, open = true) =>
  js<Ans>(page, `novaRunTool('show',${JSON.stringify({ kind: 'answer', ...(args ? { args: JSON.stringify(args) } : {}), ...(open ? { open: true } : {}) })},${JSON.stringify(ctx)})`);
/** No answers or stories, no selection, the web card closed at once (its chip is always there), no sources. */
async function cardReset(page: Page) {
  await js(page, `(()=>{ngReset();ANS.list=[];ANS.more=false;ANS.asking.clear();NEWS.list=[];WEB.sel=null;WEB.f='all';WEB.reading=false;NS.held=null;closeMenu(true);
    const f=ANS.field?.querySelector('input');if(f){f.value='';f.classList.remove('sending');f.readOnly=false;f.removeAttribute('aria-busy');}
    delete NS.S.geo.web;NS.S.pinned=NS.S.pinned.filter(k=>k!=='web');
    const c=NS.chips.get('web');if(c?.card){c.card.remove();c.card=null;nsChipOn(c,false);}
    document.querySelectorAll('${CARD}').forEach(e=>e.remove());if(NS.el)nsRender();nsPaintSoon('web');return true})()`);
}
/** The rows of the web card's list, newest first. */
const rowsOf = (page: Page) => page.locator(`${CARD} .ns-wb-ul li`);
const NODE = {
  q: 'what is the current Node LTS?',
  a: 'Node.js 26 is the Active LTS.',
  more: 'It became LTS in October 2026 [1][2]. Node 24 gets fixes until April 2028 [3].',
  next: ['when does Node 26 stop getting fixes?'],
};
const THREE = {
  chunks: [ch('nodejs', 'https://nodejs.org/en/about/releases'), ch('github', 'https://github.com/nodejs/Release'), ch('endoflife', 'https://endoflife.date/nodejs')],
  supports: [{ text: 'It became LTS in October 2026', chunks: [0] }, { text: 'Node 24 gets fixes until April 2028', chunks: [1] }],
  queries: ['node lts'],
};
/** The sources the demo's answer gets (Task 6's DEMO_ANSWER), 0 before it exists. */
const demoSrc = (page: Page) => js<number>(page, "typeof DEMO_ANSWER!=='undefined'?DEMO_ANSWER.src.length:0");
const cardText = (page: Page, sel: string) => js<string>(page, `document.querySelector('${CARD} ${sel}')?.textContent??null`);

cardBodies.push(['an answer by voice: the card from the mockup', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  try {
    if (w === 'app') await ground(page, { turn: 7, ...THREE });
    const r = await answer(page, NODE, ctxOf(w));
    expect(r.said).toBe('Shown.');
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    expect(await js<boolean>(page, `document.querySelector('${CARD} .ns-body').classList.contains('ns-q')`)).toBe(true);
    // the answer block sits in the web card's reader, shown, and is the one block there is
    await expect(page.locator(BLOCK)).toBeVisible();
    expect(await js<number>(page, "document.querySelectorAll('.ns-an').length")).toBe(1);
    expect(await js<boolean>(page, `document.querySelector('${BLOCK}')===ANS.block`)).toBe(true);
    await expect(card.locator('.ns-an-qt')).toHaveText(NODE.q);
    await expect(card.locator('.ns-an-a')).toHaveText(NODE.a);
    await expect(card.locator('.ns-an-tm')).toHaveText(/^\d\d:\d\d$/);
    const n = w === 'app' ? 3 : await demoSrc(page);
    await expect(card.locator('.ns-an-c')).toHaveCount(Math.min(3, n));
    await expect(card.locator('.ns-an-s li')).toHaveCount(n);
    if (w === 'app') {
      await expect(card.locator('.ns-an-ag')).toHaveText(/^2 sources agree\s*Searched \d\d:\d\d$/);
      expect(await js<string[]>(page, `[...document.querySelectorAll('${CARD} .ns-an-d')].map(e=>e.textContent)`)).toEqual(['nodejs.org', 'github.com', 'endoflife.date']);
      // the first support citing a source is what its row backs up
      await expect(card.locator('.ns-an-s li').first().locator('.ns-an-bk')).toHaveText('Backs up: "It became LTS in October 2026"');
      await expect(card.locator('.ns-an-s li').nth(2).locator('.ns-an-bk')).toHaveCount(0);
      await expect(card.locator('.ns-an-note')).toHaveText('Answers can be wrong. Check the sources.');
    }
    // it lands on the web chip and is the list's one row, selected and (shown in the open card) read
    expect(await js<boolean>(page, "NS.chips.has('web')&&!NS.chips.has('answer')")).toBe(true);
    expect(await js<string>(page, "NS.chips.get('web').btn.querySelector('.ns-l').textContent")).toBe('Web');
    await expect.poll(() => js<string>(page, "NS.chips.get('web').btn.getAttribute('aria-label')")).toBe('Web, all read');
    await expect(card.locator('.ns-meta')).toHaveText('Reader · 1 answer');
    await expect(rowsOf(page)).toHaveCount(1);
    await expect(rowsOf(page).first()).toHaveAttribute('data-wb-k', 'a');
    await expect(rowsOf(page).first()).toHaveClass(/\bon\b/);
    await expect(rowsOf(page).first().locator('b')).toHaveText(NODE.q);
    expect(await js<boolean>(page, "WEB.sel?.k==='a'&&WEB.sel.id===ANS.list.at(-1).id&&ANS.list.at(-1).seen===true&&ansShown()===ANS.list.at(-1)")).toBe(true);
    // the log: counts only
    const l = await js<any[]>(page, "log.entries().filter(e=>e.area==='nova'&&e.msg==='answer').map(e=>e.data)");
    expect(l.at(-1)).toEqual({ op: 'shown', sources: n });
    const logs = await js<string>(page, 'log.text()');
    for (const t of [NODE.q, NODE.a, 'nodejs.org', 'node lts']) expect(logs).not.toContain(t);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['citations: only sources that exist', async (page, errors) => {
  await ready(page);
  expect(await js<unknown[]>(page, "ansCites('a [1] b [9] c [2][3]',2)")).toEqual(['a ', 1, ' b  c ', 2]);
  expect(await js<unknown[]>(page, "ansCites('[1] only',0)")).toEqual([' only']);
  expect(await js<unknown[]>(page, "ansCites('',3)")).toEqual([]);
  expect(await js<number>(page, "ansAgree({sup:[{text:'x',src:[0,1]},{text:'y',src:[1]}]})")).toBe(2);
  expect(errors).toEqual([]);
}]);

cardApp.push(['an answer without sources', async (page, errors) => {
  await ready(page);
  await cardReset(page);
  try {
    expect((await answer(page, NODE, { cancelled: false, turn: 7 })).said).toBe('Shown.');
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    await expect(card.locator('.ns-an-c')).toHaveCount(0);
    await expect(card.locator('.ns-an-ag')).toBeHidden();
    await expect(card.locator('.ns-an-g')).toBeHidden();
    await expect(card.locator('.ns-an-s')).toBeHidden();
    await expect(card.locator('.ns-an-s li')).toHaveCount(0);
    await expect(card.locator('.ns-an-note')).toHaveText('Answers can be wrong.');
    // the text without its markers, and without the space a removed marker left before punctuation
    await expect(card.locator('.ns-an-m')).toHaveText('It became LTS in October 2026. Node 24 gets fixes until April 2028.');
    // ansCites keeps the spaces (its parts as briefed); only the card tidies them, never before a citation
    await answer(page, { q: 'x', a: 'y', more: 'a [1] b [9] c [2][3].' }, { cancelled: false, turn: 7 });
    await expect(card.locator('.ns-an-m')).toHaveText('a  b  c.');
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardApp.push(['the Google Search line shows the queries as text', async (page, errors) => {
  await ready(page);
  await cardReset(page);
  try {
    await ground(page, { turn: 7, chunks: THREE.chunks, supports: [], queries: ['node lts', '<b>x</b>'] });
    await answer(page, NODE, { cancelled: false, turn: 7 });
    const g = page.locator(`${CARD} .ns-an-g`);
    await expect(g).toBeVisible();
    expect(await js<string[]>(page, `[...document.querySelectorAll('${CARD} .ns-an-g > *')].map(e=>e.tagName+':'+e.textContent+':'+(e.getAttribute('dir')||''))`)).toEqual([
      'B:Google Search:',
      'SPAN:node lts:auto',
      'SPAN:<b>x</b>:auto',
    ]);
    expect(await js<number>(page, `document.querySelectorAll('${CARD} .ns-an-g b').length`)).toBe(1);
    // with sources but one support: "3 sources", no agree
    await expect(page.locator(`${CARD} .ns-an-ag`)).toHaveText(/^3 sources\s*Searched/);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardApp.push(['late sources reach the open card and the list', async (page, errors) => {
  await ready(page);
  await cardReset(page);
  try {
    await answer(page, { q: 'eight', a: 'Turn 8.' }, { cancelled: false, turn: 8 });
    const card = page.locator(CARD);
    await expect(card.locator('.ns-an-s')).toBeHidden();
    await ground(page, { turn: 8, chunks: [ch('a'), ch('b')], supports: [], queries: [] });
    await expect(card.locator('.ns-an-s li')).toHaveCount(2);
    // a later turn's answer without sources of its own shows turn 8's (Nova AI often shows turns after she searched),
    // and turn 8's third source reaches both it and turn 8's answer in the history
    await answer(page, { q: 'nine', a: 'Turn 9.' }, { cancelled: false, turn: 9 });
    await expect(card.locator('.ns-an-a')).toHaveText('Turn 9.');
    await expect(card.locator('.ns-an-s li')).toHaveCount(2);
    await ground(page, { turn: 8, chunks: [ch('c')], supports: [], queries: [] });
    await js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    await expect(card.locator('.ns-an-a')).toHaveText('Turn 9.');
    await expect(card.locator('.ns-an-s li')).toHaveCount(3);
    // a turn with sources of its own keeps them: turn 8's late ones never reach turn 10's answer
    await ground(page, { turn: 10, chunks: [ch('d')], supports: [], queries: [] });
    await answer(page, { q: 'ten', a: 'Turn 10.' }, { cancelled: false, turn: 10 });
    await ground(page, { turn: 8, chunks: [ch('e')], supports: [], queries: [] });
    await js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    await expect(card.locator('.ns-an-a')).toHaveText('Turn 10.');
    await expect(card.locator('.ns-an-s li')).toHaveCount(1);
    // the earlier answers are rows of the list, newest first: each shows with its sources
    await expect(rowsOf(page)).toHaveCount(3);
    await rowsOf(page).nth(1).click();
    await expect(card.locator('.ns-an-a')).toHaveText('Turn 9.');
    await expect(card.locator('.ns-an-s li')).toHaveCount(4);
    await rowsOf(page).nth(2).click();
    await expect(card.locator('.ns-an-a')).toHaveText('Turn 8.');
    await expect(card.locator('.ns-an-s li')).toHaveCount(4);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardApp.push(['the list keeps up to seven answers, newest first; each row shows its answer', async (page, errors) => {
  await ready(page);
  await cardReset(page);
  try {
    for (let i = 1; i <= 8; i++) {
      await answer(page, { q: 'question ' + i, a: 'Answer ' + i + '.' }, { cancelled: false, turn: 10 + i });
      await js(page, 'NS.skew+=1000;true');
    }
    expect(await js<number>(page, 'ANS.list.length')).toBe(7);
    const card = page.locator(CARD);
    await expect(card.locator('.ns-an-a')).toHaveText('Answer 8.');
    await expect(rowsOf(page)).toHaveCount(7);
    expect(await js<string[]>(page, `[...document.querySelectorAll('${CARD} .ns-wb-ul li b')].map(b=>b.textContent)`)).toEqual(
      [8, 7, 6, 5, 4, 3, 2].map((i) => 'question ' + i),
    );
    for (let i = 7; i >= 2; i--) {
      await rowsOf(page).nth(8 - i).click();
      await expect(card.locator('.ns-an-a')).toHaveText('Answer ' + i + '.');
      expect(await js<string>(page, 'ansShown().a')).toBe('Answer ' + i + '.');
    }
    // no Back of the answer's own: the list is the history
    await expect(card.locator('.ns-an-back')).toHaveCount(0);
    // a new answer goes first in the list, is selected and shown (the oldest leaves)
    await answer(page, { q: 'question 9', a: 'Answer 9.' }, { cancelled: false, turn: 19 });
    await expect(card.locator('.ns-an-a')).toHaveText('Answer 9.');
    await expect(rowsOf(page).first().locator('b')).toHaveText('question 9');
    await expect(rowsOf(page).first()).toHaveClass(/\bon\b/);
    await expect(rowsOf(page)).toHaveCount(7);
    expect(await js<string[]>(page, 'ANS.list.map(x=>x.a)')).toEqual(['Answer 3.', 'Answer 4.', 'Answer 5.', 'Answer 6.', 'Answer 7.', 'Answer 8.', 'Answer 9.']);
  } finally {
    await js(page, 'NS.skew=0;true');
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardApp.push(['what Nova AI sends that is too much', async (page, errors) => {
  await ready(page);
  await cardReset(page);
  try {
    // a 300 KB more is kept at 4,000; a q of 1,000 at 300
    await answer(page, { q: 'q'.repeat(1000), a: 'A.', more: 'm'.repeat(300_000) }, { cancelled: false, turn: 7 });
    expect(await js<number>(page, 'ANS.list.at(-1).more.length')).toBe(4000);
    expect(await js<number>(page, 'ANS.list.at(-1).q.length')).toBe(300);
    // next of 5: refused by the schema (Task 5's maxItems), nothing shown
    const n0 = await js<number>(page, 'ANS.list.length');
    const bad = await answer(page, { q: 'x', a: 'y', next: ['1', '2', '3', '4', '5'] }, { cancelled: false, turn: 7 });
    expect(bad.error).toBe('answer: next must be a list of at most 3.');
    expect(await js<number>(page, 'ANS.list.length')).toBe(n0);
    // ansAct called straight keeps 3
    await js(page, "ansAct({q:'x',a:'y',next:['1','2','3','4','5']},{cancelled:false,turn:7});true");
    expect(await js<string[]>(page, 'ANS.list.at(-1).next')).toEqual(['1', '2', '3']);
    // the card's header tools stay inside its rect, with the long question shown
    await answer(page, { q: 'w'.repeat(1000), a: 'A.' }, { cancelled: false, turn: 7 });
    await expect(page.locator(CARD)).toHaveCount(1);
    const inside = await js<boolean>(page, `(()=>{const c=document.querySelector('${CARD}'),r=c.getBoundingClientRect();
      return [...c.querySelectorAll('.ns-tools button,.ns-an-tm')].every(b=>{const q=b.getBoundingClientRect();return q.left>=r.left-1&&q.right<=r.right+1})})()`);
    expect(inside).toBe(true);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['Hebrew reads right to left with its citations', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  try {
    if (w === 'app') await ground(page, { turn: 7, ...THREE });
    await answer(page, { q: 'מהי גרסת ה-LTS?', a: 'גרסה 26 של Node היא ה-LTS הפעילה.', more: 'היא הפכה ל-LTS [1] באוקטובר 2026.' }, ctxOf(w));
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    for (const sel of ['.ns-an-a', '.ns-an-m']) {
      expect(await js<string[]>(page, `(()=>{const e=document.querySelector('${CARD} ${sel}');return[e.getAttribute('dir'),getComputedStyle(e).direction]})()`), sel).toEqual(['auto', 'rtl']);
    }
    const n = w === 'app' ? 3 : await demoSrc(page);
    if (n) {
      // the citation button sits inside the sentence, between two text nodes
      expect(await js<string[]>(page, `[...document.querySelector('${CARD} .ns-an-m').childNodes].map(c=>c.nodeType===3?'text':c.tagName+'.'+c.className)`)).toEqual(['text', 'BUTTON.ns-an-c', 'text']);
    }
    // the header tools stay inside the card
    expect(await js<boolean>(page, `(()=>{const c=document.querySelector('${CARD}'),r=c.getBoundingClientRect();return[...c.querySelectorAll('.ns-tools button')].every(b=>{const q=b.getBoundingClientRect();return q.left>=r.left-1&&q.right<=r.right+1})})()`)).toBe(true);
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['Open source opens only its own link, quietly', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  const spy = w === 'app' ? "window.__ol=[];window.__olReal=desktop.nova.openLink;desktop.nova.openLink=async(u,q)=>{__ol.push([u,q])};true" : "window.__ol=[];window.__olReal=window.open;window.open=(u,t,f)=>{__ol.push([u,t]);return null};true";
  const unspy = w === 'app' ? 'desktop.nova.openLink=window.__olReal;true' : 'window.open=window.__olReal;true';
  await js(page, spy);
  try {
    if (w === 'app') await ground(page, { turn: 7, chunks: [ch('one', 'https://one.example/a'), { title: 'two.example', uri: '' }], supports: [], queries: [] });
    await answer(page, NODE, ctxOf(w));
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    const opens = card.locator('.ns-an-o');
    const n = await opens.count();
    if (w === 'app') {
      // the source without a link has no Open button
      expect(n).toBe(1);
      await expect(opens.first()).toHaveAttribute('aria-label', 'Open source 1');
      await expect(opens.first()).toHaveAttribute('data-tip', 'Opens one.example in your browser');
    }
    if (n) {
      await opens.first().click();
      const uri = await js<string>(page, 'ansShown().src[0].uri');
      await expect.poll(() => js<unknown[]>(page, '__ol')).toEqual([[uri, w === 'app' ? true : '_blank']]);
      expect(await js<string>(page, 'log.text()')).not.toContain(new URL(uri).hostname);
    }
  } finally {
    await js(page, unspy);
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['a follow-up from the card', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  // nsTypeToNova stubbed as it answers (its toast too): the outcome is __out
  await js(page, "window.__ttn=nsTypeToNova;window.__typed=[];window.__out='sent';nsTypeToNova=async(t,el,od)=>{__typed.push(String(t));const s=nsTypeSay(__out);if(s)toast(s,4000);return __out};true");
  try {
    await answer(page, NODE, ctxOf(w));
    const card = page.locator(CARD);
    await expect(card).toHaveCount(1);
    // folded, Ask more's field takes no keys
    expect(await js<boolean>(page, `document.querySelector('${CARD} .ns-an-mi').inert`)).toBe(true);
    await card.locator('.ns-an-ask').click();
    await expect(card.locator('.ns-an-ask')).toHaveAttribute('aria-expanded', 'true');
    const pill = card.locator('.ns-an-sug button').first();
    await expect(pill).toHaveText(NODE.next[0]);
    await expect(pill).toHaveAttribute('dir', 'auto');
    await pill.click();
    await expect.poll(() => js<string[]>(page, '__typed')).toEqual([NODE.next[0]]);
    const field = card.locator('.ns-add input');
    await expect(field).toHaveAttribute('aria-label', 'Ask a follow-up');
    await expect(field).toHaveAttribute('placeholder', 'Ask a follow-up');
    await expect(field).toHaveAttribute('data-key', 'nova.ask');
    await field.focus();
    await typeText(page, 'and node 24?');
    await page.keyboard.press('Enter');
    await expect.poll(() => js<string[]>(page, '__typed')).toEqual([NODE.next[0], 'and node 24?']);
    await expect(field).toHaveValue('');
    // none: the text stays and the toast says why
    await js(page, "__out='none';true");
    await typeText(page, 'keep me');
    await page.keyboard.press('Enter');
    await expect.poll(() => js<number>(page, '__typed.length')).toBe(3);
    await expect(field).toHaveValue('keep me');
    expect(await toastText(page)).toBe('Nova AI is not in a talk. Click Nova AI, then ask again.');
    // the field's Esc folds the card
    await page.keyboard.press('Escape');
    await expect(page.locator(CARD)).toHaveCount(0);
    expect(await js<boolean>(page, "NS.chips.has('web')")).toBe(true);
  } finally {
    await js(page, 'nsTypeToNova=window.__ttn;true');
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['Copy copies the answer and its sources', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  await js(page, "window.__cb=[];window.__cbReal=navigator.clipboard;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{__cb.push(t)}}});true");
  try {
    if (w === 'app') await ground(page, { turn: 7, ...THREE });
    await answer(page, NODE, ctxOf(w));
    const card = page.locator(CARD);
    await card.locator('.ns-an-cp').click();
    await expect(card.locator('.ns-an-cp')).toHaveText('Copied');
    const want = await js<string>(page, 'ansCopy(ansShown())');
    await expect.poll(() => js<string[]>(page, '__cb')).toEqual([want]);
    if (w === 'app') {
      expect(want).toBe(
        'Node.js 26 is the Active LTS.\nIt became LTS in October 2026. Node 24 gets fixes until April 2028.\n\n' +
          '[1] nodejs (nodejs.org)\n[2] github (github.com)\n[3] endoflife (endoflife.date)',
      );
    }
    await expect(card.locator('.ns-an-cp')).toHaveText('Copy', { timeout: 4000 });
    expect(await js<string>(page, 'log.text()')).not.toContain(NODE.a);
  } finally {
    await js(page, "Object.defineProperty(navigator,'clipboard',{configurable:true,value:window.__cbReal});true");
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['a read of the card never returns its text', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  try {
    if (w === 'app') await ground(page, { turn: 7, chunks: [ch('SECRET-T', 'https://secret.example/')], supports: [], queries: [] });
    expect((await answer(page, { q: 'SECRET-Q', a: 'SECRET-A' }, ctxOf(w))).said).toBe('Shown.');
    const n = w === 'app' ? 1 : await demoSrc(page);
    const r = await answer(page, null, ctxOf(w), false);
    expect(r).toEqual({ ok: true, said: 'Answers kept: 1. Sources of the one shown: ' + n + '.' });
    expect(JSON.stringify(r)).not.toContain('SECRET');
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardApp.push(['an answer from an earlier talk keeps its own sources', async (page, errors) => {
  await ready(page);
  await cardReset(page);
  const sess0 = await js<number>(page, 'NOVA.sess');
  try {
    await ground(page, { turn: 7, ...THREE });
    await answer(page, NODE, { cancelled: false, turn: 7 });
    const before = await js<string[]>(page, 'ansShown().src.map(s=>s.title)');
    expect(before).toEqual(['nodejs', 'github', 'endoflife']);
    // the talk ends and a new one starts: Rust counts its turns from 0 again
    await js(page, "novaEnded('stopped');NOVA.sess=NOVA.sess+1000;ngReset();true");
    await ground(page, { turn: 7, chunks: [ch('other')], supports: [], queries: ['other talk'] });
    await js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    expect(await js<string[]>(page, 'ANS.list[0].src.map(s=>s.title)')).toEqual(before);
    expect(await js<string[]>(page, 'ANS.list[0].searched')).toEqual(['node lts']);
    // the talk's end closed the card (not pinned); opened again, it still shows the old answer's sources
    await expect(page.locator(CARD)).toHaveCount(0);
    await js(page, "nsOpen('web');true");
    await expect(page.locator(`${CARD} .ns-an-s li`)).toHaveCount(3);
    // the control: an answer of the new talk's turn 7 takes them
    await answer(page, { q: 'new', a: 'New.' }, { cancelled: false, turn: 7 });
    expect(await js<string[]>(page, 'ansShown().src.map(s=>s.title)')).toEqual(['other']);
  } finally {
    await js(page, `NOVA.sess=${sess0};ngReset();true`);
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['typed words and a pill survive a fold, and a pill sends once', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  await js(page, "window.__ttn=nsTypeToNova;window.__typed=[];window.__go=null;nsTypeToNova=(t)=>{__typed.push(String(t));return new Promise(r=>{window.__go=r})};true");
  try {
    await answer(page, NODE, ctxOf(w));
    const card = page.locator(CARD);
    await card.locator('.ns-an-ask').click();
    const field = card.locator('.ns-add input');
    await field.focus();
    await typeText(page, 'not sent yet');
    // fold and reopen: the same field, its words, Ask more still open
    await js(page, "window.__f0=ANS.field.querySelector('input');nsFold('web');true");
    await expect(page.locator(CARD)).toHaveCount(0);
    await js(page, "nsOpen('web');true");
    await expect(page.locator(`${CARD} .ns-add input`)).toHaveValue('not sent yet');
    expect(await js<boolean>(page, `document.querySelector('${CARD} .ns-add input')===window.__f0`)).toBe(true);
    expect(await js<boolean>(page, `document.querySelector('${CARD} .ns-an-mi').inert`)).toBe(false);
    // a pill: one send while Rust has not answered, the pill off meanwhile
    const pill = page.locator(`${CARD} .ns-an-sug button`).first();
    await pill.click();
    await expect(pill).toBeDisabled();
    await js(page, `document.querySelector('${CARD} .ns-an-sug button').click();true`);
    expect(await js<string[]>(page, '__typed')).toEqual([NODE.next[0]]);
    await js(page, "__go('sent');true");
    await expect(pill).toBeEnabled();
  } finally {
    await js(page, "nsTypeToNova=window.__ttn;ANS.field&&(ANS.field.querySelector('input').value='');true");
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(["Nova AI never sends the user's typed words: use_app is refused, a made-up key or click sends nothing", async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  const WHY = "Those are the user's typed words to Nova AI; only the user types or picks them.";
  // every outcome of nsTypeToNova (the field and the pills call it by name), and what reached Rust (the app)
  await js(page, "window.__ttn=nsTypeToNova;window.__outs=[];nsTypeToNova=async(...a)=>{const r=await __ttn(...a);__outs.push(r);return r};true");
  if (w === 'app') await js(page, "window.__tt=desktop.nova.novaTextTurn;window.__calls=[];desktop.nova.novaTextTurn=async t=>{__calls.push(String(t));return'sent'};NOVA.live=true;true");
  const outs = () => js<string[]>(page, '__outs');
  const calls = () => (w === 'app' ? js<string[]>(page, '__calls') : Promise.resolve([] as string[]));
  try {
    await answer(page, NODE, ctxOf(w));
    const card = page.locator(CARD);
    await card.locator('.ns-an-ask').click();
    await expect(card.locator('.ns-an-ask')).toHaveAttribute('aria-expanded', 'true');
    const field = card.locator('.ns-add input');
    const pill = card.locator('.ns-an-sug button').first();
    // use_app: pressing a suggested follow-up, typing into the field (with Enter or without) and pressing it: refused
    const use = (a: object) => js<{ error?: string }>(page, `novaRunTool('use_app',${JSON.stringify(a)})`);
    expect(await use({ action: 'press', name: 'Suggested follow-up 1' })).toEqual({ error: WHY });
    expect(await use({ action: 'type', name: 'Ask a follow-up', text: 'forged words', enter: true })).toEqual({ error: WHY });
    expect(await use({ action: 'type', name: 'Ask a follow-up', text: 'forged words' })).toEqual({ error: WHY });
    expect(await use({ action: 'press', name: 'Ask a follow-up' })).toEqual({ error: WHY });
    await expect(field).toHaveValue('');
    await expect(pill).toBeEnabled();
    expect(await outs()).toEqual([]);
    // a key or click the page made itself (not isTrusted), and a line while Nova AI presses: busy, nothing goes
    await js(page, `(()=>{const f=document.querySelector('${CARD} .ns-add input');f.value='forged words';
      f.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));return true})()`);
    await expect.poll(outs).toEqual(['busy']);
    expect(await toastText(page)).toBe("Nova AI can't take typed words right now. Try again in a moment.");
    await expect(field).toHaveValue('forged words');
    await js(page, `document.querySelector('${CARD} .ns-an-sug button').click();true`);
    await expect.poll(outs).toEqual(['busy', 'busy']);
    await expect(pill).toBeEnabled();
    expect(await js<string>(page, "NOVA.pressing=(NOVA.pressing||0)+1;nsTypeToNova('forged').finally(()=>{NOVA.pressing--})")).toBe('busy');
    expect(await calls()).toEqual([]);
    // the user's own Enter and click still send
    const go = w === 'app' ? 'sent' : 'demo';
    await field.fill('');
    await field.focus();
    await typeText(page, 'my own words');
    await page.keyboard.press('Enter');
    await expect.poll(outs).toEqual(['busy', 'busy', 'busy', go]);
    await pill.click();
    await expect.poll(outs).toEqual(['busy', 'busy', 'busy', go, go]);
    if (w === 'app') expect(await calls()).toEqual(['my own words', NODE.next[0]]);
    const logs = await js<string>(page, 'log.text()');
    for (const t of ['forged words', 'my own words', NODE.next[0]]) expect(logs).not.toContain(t);
  } finally {
    await js(page, 'NOVA.pressing=0;nsTypeToNova=window.__ttn;true');
    if (w === 'app') await js(page, 'desktop.nova.novaTextTurn=window.__tt;NOVA.live=false;ngReset();true');
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardApp.push(['a pill stays off until its queued line went or is gone', async (page, errors) => {
  await ready(page);
  await cardReset(page);
  await js(page, "window.__tt=desktop.nova.novaTextTurn;window.__calls=0;window.__a='queued';desktop.nova.novaTextTurn=async()=>{__calls++;if(__a==='throw')throw new Error('x');return __a};NOVA.live=true;true");
  const frame = () => js(page, 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  try {
    await answer(page, NODE, { cancelled: false, turn: 7 });
    const card = page.locator(CARD);
    await card.locator('.ns-an-ask').click();
    const pill = card.locator('.ns-an-sug button').first();
    // queued: off after Rust's answer and after a repaint, and a second click sends nothing
    await pill.click();
    await expect.poll(() => js<number>(page, '__calls')).toBe(1);
    await js(page, "nsPaintSoon('web');true");
    await frame();
    await expect(pill).toBeDisabled();
    await pill.click({ force: true });
    await frame();
    expect(await js<number>(page, '__calls')).toBe(1);
    // Rust's 'typed' sent: on again
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'sent'});true");
    await expect(pill).toBeEnabled();
    // queued then dropped: on again (the toast says it did not go)
    await pill.click();
    await expect.poll(() => js<number>(page, '__calls')).toBe(2);
    await expect(pill).toBeDisabled();
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'dropped'});true");
    await expect(pill).toBeEnabled();
    expect(await toastText(page)).toBe('Nova AI did not get your typed words. Send them again.');
    // queued at the talk's end (ngReset settles every waiting line): on again
    await pill.click();
    await expect.poll(() => js<number>(page, '__calls')).toBe(3);
    await expect(pill).toBeDisabled();
    await js(page, 'ngReset();true');
    await expect(pill).toBeEnabled();
    expect(await js<number>(page, 'ANS.asking.size')).toBe(0);
    // an error (busy) and sent: on again at once
    for (const a of ['throw', 'sent']) {
      await js(page, `__a='${a}';true`);
      await pill.click();
      await expect(pill).toBeEnabled();
    }
    expect(await js<number>(page, '__calls')).toBe(5);
    expect(await js<number>(page, 'ANS.asking.size')).toBe(0);
  } finally {
    await js(page, 'desktop.nova.novaTextTurn=window.__tt;NOVA.live=false;ngReset();true');
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardApp.push(['a line still with Rust survives a fold, and dropped puts it back in view', async (page, errors) => {
  await ready(page);
  await cardReset(page);
  await js(page, "window.__tt=desktop.nova.novaTextTurn;desktop.nova.novaTextTurn=async()=>'queued';NOVA.live=true;true");
  try {
    await answer(page, NODE, { cancelled: false, turn: 7 });
    const card = page.locator(CARD);
    await card.locator('.ns-an-ask').click();
    const field = card.locator('.ns-add input');
    await field.focus();
    await typeText(page, 'what about node 24?');
    await page.keyboard.press('Enter');
    await expect(field).toHaveClass(/\bsending\b/);
    // fold, then reopen: still sending, and the field's busy guard holds
    await js(page, "nsFold('web');true");
    await expect(page.locator(CARD)).toHaveCount(0);
    await js(page, "nsOpen('web');true");
    const f2 = page.locator(`${CARD} .ns-add input`);
    await expect(f2).toHaveClass(/\bsending\b/);
    expect(await js<string>(page, `nsTypeField(document.querySelector('${CARD} .ns-add input'))`)).toBe('busy');
    // Ask more folded meanwhile; dropped: the words are back and Ask more opens to show them
    await card.locator('.ns-an-ask').click();
    await expect.poll(() => js<boolean>(page, `document.querySelector('${CARD} .ns-an-mi').inert`)).toBe(true);
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'dropped'});true");
    await expect(f2).toHaveValue('what about node 24?');
    await expect.poll(() => js<boolean>(page, `document.querySelector('${CARD} .ns-an-mi').inert`)).toBe(false);
    await expect(f2).not.toHaveClass(/\bsending\b/);
    expect(await toastText(page)).toBe('Nova AI did not get your typed words. Send them again.');
  } finally {
    await js(page, "desktop.nova.novaTextTurn=window.__tt;NOVA.live=false;ngReset();ANS.field&&(ANS.field.querySelector('input').value='');true");
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['every control of an open answer card with follow-ups has a name', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  try {
    if (w === 'app') await ground(page, { turn: 7, ...THREE });
    await answer(page, { ...NODE, next: ['first follow-up?', 'second follow-up?'] }, ctxOf(w));
    const card = page.locator(CARD);
    await card.locator('.ns-an-ask').click();
    await expect(card.locator('.ns-an-ask')).toHaveAttribute('aria-expanded', 'true');
    // the pills are named by fixed words and their number, never by Nova AI's text
    expect(await js<string[]>(page, `[...document.querySelectorAll('${CARD} .ns-an-sug button')].map(b=>b.getAttribute('aria-label'))`)).toEqual([
      'Suggested follow-up 1',
      'Suggested follow-up 2',
    ]);
    // the whole web card: the answer block and the list's filters
    expect(await js<string[]>(page, `seeScan({rows:true}).bare.filter(b=>b.el.closest('${CARD}')).map(b=>b.el.outerHTML.slice(0,80))`)).toEqual([]);
    expect(await js<string>(page, `JSON.stringify(seeScan({rows:true}).groups.flatMap(g=>g.ctrls).filter(x=>x.el.closest('${CARD}')).map(x=>x.name))`)).not.toContain('follow-up?');
  } finally {
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(["Nova AI's show answer replaces the auto item Nova made for its turn", async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  try {
    // a story first (newsAct drops this talk's newest auto item, so it goes in before the auto one)
    await js(page, `newsAct({topic:'Tech',stories:[{h:'A story'}]},${JSON.stringify(ctxOf(w))});nsPaintSoon('web');true`);
    // Nova's own item for a search Nova AI did not show (part 7671's wsAutoFire): selected, so it shows
    await ground(page, { turn: 7, ...THREE });
    expect(await js<number>(page, "ansAuto('node lts',7)")).toBe(3);
    await js(page, "nsLand('answer',true);true");
    const card = page.locator(CARD);
    await expect(card.locator('.ns-an-a')).toHaveText('3 results from the web');
    await expect(rowsOf(page)).toHaveCount(2);
    const autoId = await js<string>(page, 'ANS.list.at(-1).id');
    expect(await js<boolean>(page, `ANS.list.at(-1).auto===true&&WEB.sel?.id===${JSON.stringify(autoId)}`)).toBe(true);
    // then Nova AI shows her own answer for the turn: the auto item gives way to it, and the selection moves to hers
    // (never left on the item that went)
    await js(page, 'NS.skew+=1000;true');
    // (its turn's: the demo's call names the turn too)
    expect((await answer(page, NODE, { ...ctxOf(w), turn: 7 })).said).toBe('Shown.');
    expect(await js<string[]>(page, "ANS.list.map(x=>x.auto?'auto':x.a)")).toEqual([NODE.a]);
    expect(await js<boolean>(page, "WEB.sel?.k==='a'&&WEB.sel.id===ANS.list[0].id&&ansShown()===ANS.list[0]")).toBe(true);
    await expect(card.locator('.ns-an-a')).toHaveText(NODE.a);
    await expect(rowsOf(page)).toHaveCount(2);
    await expect(card.locator(`.ns-wb-ul li[data-id="${autoId}"]`)).toHaveCount(0);
    await expect(rowsOf(page).first()).toHaveAttribute('data-wb-k', 'a');
    await expect(rowsOf(page).first()).toHaveClass(/\bon\b/);
  } finally {
    await js(page, 'NS.skew=0;true');
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['an auto item of an earlier search stays when a later turn shows news or an answer', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  try {
    const at = (turn: number) => ({ ...ctxOf(w), turn });
    // Nova's own item for the search of turn 7
    await ground(page, { turn: 7, ...THREE });
    expect(await js<number>(page, "ansAuto('node lts',7)")).toBe(3);
    const autoId = await js<string>(page, 'ANS.list.at(-1).id');
    // a later search (turn 9, sources of its own) and Nova AI's news for it: the turn 7 item stays
    await ground(page, { turn: 9, chunks: [{ title: 'nine', uri: 'https://nine.example/' }], supports: [], queries: ['later'] });
    await js(page, 'NS.skew+=1000;true');
    await js(page, `newsAct({topic:'Tech',stories:[{h:'Later story'}]},${JSON.stringify(at(9))});true`);
    expect(await js<boolean>(page, `ANS.list.some(x=>x.id===${JSON.stringify(autoId)})`)).toBe(true);
    // Nova AI's answer for turn 9 leaves it too
    await js(page, 'NS.skew+=1000;true');
    await js(page, `ansAct({q:'Later?',a:'Later.'},${JSON.stringify(at(9))});true`);
    expect(await js<boolean>(page, `ANS.list.some(x=>x.id===${JSON.stringify(autoId)})`)).toBe(true);
    // a show with no turn known takes nothing away either
    await ground(page, { turn: 11, ...THREE });
    expect(await js<number>(page, "ansAuto('again',11)")).toBe(3);
    const auto2 = await js<string>(page, 'ANS.list.at(-1).id');
    await js(page, `newsAct({topic:'Tech',stories:[{h:'No turn'}]},${JSON.stringify(w === 'demo' ? { cancelled: false, demo: true } : { cancelled: false })});true`);
    expect(await js<boolean>(page, `ANS.list.some(x=>x.id===${JSON.stringify(auto2)})`)).toBe(true);
    // a news call two turns after that search (no sources of its own: it takes turn 11's) replaces it
    await js(page, `newsAct({topic:'Tech',stories:[{h:'Its own'}]},${JSON.stringify(at(13))});true`);
    expect(await js<boolean>(page, `ANS.list.some(x=>x.id===${JSON.stringify(auto2)})`)).toBe(false);
    expect(await js<boolean>(page, `ANS.list.some(x=>x.id===${JSON.stringify(autoId)})`)).toBe(true);
  } finally {
    await js(page, 'NS.skew=0;true');
    await cardReset(page);
  }
  expect(errors).toEqual([]);
}]);

cardBodies.push(['answer and what Nova AI did', async (page, errors) => {
  await ready(page);
  expect((await js<{ label: string }>(page, `ndWords('show',{kind:'answer',args:${JSON.stringify(JSON.stringify(NODE))}})`)).label).toBe('Web answer');
  expect((await js<{ label: string }>(page, "ndWords('show',{kind:'answer'})")).label).toBe('Showed the answer');
  expect(errors).toEqual([]);
}]);

cardBodies.push(['no answer yet shows nothing', async (page, errors, w) => {
  await ready(page);
  await cardReset(page);
  const r = await answer(page, null, ctxOf(w), false);
  expect(r).toEqual({ ok: true, said: 'No answer yet.' });
  expect(await js<boolean>(page, "NS.chips.has('answer')")).toBe(false);
  expect(await js<number>(page, 'webItems().length')).toBe(0);
  expect(errors).toEqual([]);
}]);

test.describe("Nova AI's answer: sources and typed turns (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));
  for (const [name, body] of appOnly) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));
});

test.describe("Nova AI's answer: sources and typed turns (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
  test('typed words in the demo: the outcome is demo and its toast, nothing logged of the text', async ({ preview }) => {
    const page = preview.page;
    await ready(page);
    expect(await js<string>(page, `nsTypeToNova(${JSON.stringify(SECRET)})`)).toBe('demo');
    expect(await toastText(page)).toBe('In the demo Nova AI only plays her script. In the Nova app this goes to Nova AI.');
    await js(page, "window.__f=document.createElement('input');window.__f.value='keep me';document.body.append(__f);true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('demo');
    expect(await js<string>(page, '__f.value')).toBe('keep me');
    await js(page, '__f.remove();true');
    expect(await js<string>(page, 'log.text()')).not.toContain(SECRET);
    expect(preview.consoleErrors).toEqual([]);
  });
});

test.describe("Nova AI's answer card (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of cardBodies) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
  for (const [name, body] of cardApp) test(name, async ({ app }) => body(app.page, app.consoleErrors, 'app'));
});

test.describe("Nova AI's answer card (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of cardBodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
  test("show answer in the demo is the app's", async ({ preview }) => {
    const page = preview.page;
    await ready(page);
    await cardReset(page);
    expect((await answer(page, NODE, { cancelled: false })).error).toBe(await js<string>(page, 'NOVA_APP_ONLY'));
    expect(await js<number>(page, 'ANS.list.length')).toBe(0);
    expect(await js<boolean>(page, "NS.chips.has('answer')")).toBe(false);
    expect(await js<unknown>(page, 'WEB.sel')).toBe(null);
    expect(preview.consoleErrors).toEqual([]);
  });
  test('a replay of the demo replaces its answer', async ({ preview }) => {
    const page = preview.page;
    await ready(page);
    await cardReset(page);
    try {
      await answer(page, NODE, { cancelled: false, demo: true });
      await answer(page, NODE, { cancelled: false, demo: true });
      expect(await js<number>(page, 'ANS.list.length')).toBe(1);
      await expect(rowsOf(page)).toHaveCount(1);
      expect(await js<boolean>(page, 'WEB.sel?.id===ANS.list[0].id')).toBe(true);
    } finally {
      await cardReset(page);
    }
    expect(preview.consoleErrors).toEqual([]);
  });
});
