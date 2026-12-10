import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { takeFromRecycleBin } from '../fixtures/recycle';

/**
 * Nova's answer, part one (slice 2 of Nova's surface, plan docs/superpowers/plans/2026-12-10-nova-surface-slice-2.md,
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
  await js(page, `window.__tt=desktop.helm.novaTextTurn;window.__ans=[];window.__calls=0;
    desktop.helm.novaTextTurn=async t=>{window.__calls++;const a=__ans.shift();if(a==='throw')throw new Error('x');return a};
    window.__cap=[];window.__nc=novaCaption;novaCaption=(t,w)=>{__cap.push([t,w]);return __nc(t,w)};true`);
  const say = (o: string) => js<string>(page, `nsTypeSay(${JSON.stringify(o)})`);
  const lastHeard = () => js<string>(page, "(()=>{const T=ND.talks[0];if(!T||T.key!==ndKey())return'';const u=ndLastTurn(T);return u?u.hd:''})()");
  try {
    await js(page, 'NOVA.live=true;true');
    // sent: the caption and a finished user line in What Nova did
    await js(page, "__ans.push('sent');true");
    expect(await js<string>(page, `nsTypeToNova(${JSON.stringify('  ' + SECRET + '  ')})`)).toBe('sent');
    expect(await js<unknown[]>(page, '__cap.at(-1)')).toEqual([SECRET, 'You']);
    expect(await lastHeard()).toBe(SECRET);
    // busy (and a rejection), none: their toasts
    await js(page, "__ans.push('busy');true");
    expect(await js<string>(page, "nsTypeToNova('x')")).toBe('busy');
    expect(await toastText(page)).toBe(await say('busy'));
    expect(await say('busy')).toBe("Nova can't take typed words right now. Try again in a moment.");
    await js(page, "__ans.push('throw');true");
    expect(await js<string>(page, "nsTypeToNova('x')")).toBe('busy');
    await js(page, "__ans.push('none');true");
    expect(await js<string>(page, "nsTypeToNova('x')")).toBe('none');
    expect(await toastText(page)).toBe('Nova is not in a talk. Click Nova, then ask again.');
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
    await js(page, "__f.value='q3';desktop.helm.novaTextTurn=async()=>{novaEvent(NOVA.sess,{t:'typed',outcome:'sent'});return'queued'};true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    expect(await js<unknown[]>(page, "[__f.value,__f.classList.contains('sending'),NT.early.length]")).toEqual(['', false, 0]);
    await js(page, "desktop.helm.novaTextTurn=async t=>{window.__calls++;const a=__ans.shift();if(a==='throw')throw new Error('x');return a};true");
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
    await js(page, "__f.value='q6';desktop.helm.novaTextTurn=async()=>{__f.value='my edit';return'queued'};true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'dropped'});true");
    expect(await js<unknown[]>(page, "[__f.value,__f.readOnly]")).toEqual(['my edit', false]);
    await js(page, "__f.value='q7';desktop.helm.novaTextTurn=async()=>{__f.value='other edit';return'queued'};true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('queued');
    await js(page, "novaEvent(NOVA.sess,{t:'typed',outcome:'sent'});true");
    expect(await js<string>(page, '__f.value')).toBe('other edit');
    await js(page, "desktop.helm.novaTextTurn=async t=>{window.__calls++;const a=__ans.shift();if(a==='throw')throw new Error('x');return a};true");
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
    await js(page, "NOVA.live=true;desktop.helm.novaTextTurn=async()=>{novaEnded('stopped');return'queued'};true");
    expect(await js<string>(page, "nsTypeToNova('late')")).toBe('none');
    expect(await js<number>(page, 'NT.wait.length')).toBe(0);
    await js(page, "desktop.helm.novaTextTurn=async t=>{window.__calls++;const a=__ans.shift();if(a==='throw')throw new Error('x');return a};true");

    // no talk: none, without asking Rust
    const n0 = await js<number>(page, '__calls');
    await js(page, 'NOVA.live=false;true');
    expect(await js<string>(page, "nsTypeToNova('x')")).toBe('none');
    expect(await js<number>(page, '__calls')).toBe(n0);

    // an approval waiting, with the gate open (Nova spoke after the request and has been quiet NOVA_QUIET_MS, as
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
    await js(page, "desktop.helm.novaTextTurn=window.__tt;novaCaption=window.__nc;NOVA.live=false;NAP.apr=null;NS.skew=0;window.__f?.remove();true");
  }
  expect(errors).toEqual([]);
}]);

test.describe("Nova's answer: sources and typed turns (app)", { tag: ['@app', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));
  for (const [name, body] of appOnly) test(name, async ({ app, sandbox }) => body(app.page, app.consoleErrors, 'app', sandbox));
});

test.describe("Nova's answer: sources and typed turns (demo)", { tag: ['@demo', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, preview.consoleErrors, 'demo'));
  test('typed words in the demo: the outcome is demo and its toast, nothing logged of the text', async ({ preview }) => {
    const page = preview.page;
    await ready(page);
    expect(await js<string>(page, `nsTypeToNova(${JSON.stringify(SECRET)})`)).toBe('demo');
    expect(await toastText(page)).toBe('In the demo Nova only plays her script. In the Helm app this goes to Nova.');
    await js(page, "window.__f=document.createElement('input');window.__f.value='keep me';document.body.append(__f);true");
    expect(await js<string>(page, 'nsTypeField(__f)')).toBe('demo');
    expect(await js<string>(page, '__f.value')).toBe('keep me');
    await js(page, '__f.remove();true');
    expect(await js<string>(page, 'log.text()')).not.toContain(SECRET);
    expect(preview.consoleErrors).toEqual([]);
  });
});
