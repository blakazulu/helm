import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { sideCards, sideOpen } from '../fixtures/deck';
import { csvFixture, minimalPdf, PDF_PAGES } from '../fixtures/files';
import { mediaFiles } from '../fixtures/media';

/**
 * The coverage check (docs/superpowers/specs/2026-12-09-nova-uses-all-of-helm-design.md, piece 7): Nova reads Helm
 * through seeScan and moves in it through use_helm, so a control she cannot name, a control in no region ("other"),
 * a scroll area with no name, or a right-click target whose menu she cannot read is a hole in what she can do. This
 * walks Helm's controls in a set of states and fails on each of them, naming the element (tag, class, region) in the
 * message, so a new feature cannot leave Nova behind. The fix is always the same: give the control an aria-label (or a
 * visible text), the layer a row in SEE_REGIONS (page/), the scroll area a row in SEE_SCROLLS. Only SEE_OUT (a
 * terminal's screen, the key tips, what is hidden from screen readers) stays out of the scan; never pass a state by
 * leaving a control out of it.
 *
 * seeScan({rows:true}) gives `bare` (the controls with no name, with their region) and the groups (`R.id` is the
 * region; "other" is the region of nothing); seeScrollAreas() lists every shown element that scrolls up or down,
 * with its SEE_SCROLLS name or ''; seeMenuOpen right-clicks as use_helm's menu does and answers the menu that opened,
 * which seeMenuGroup reads. The states each test walks: the board with every window kind, the sidebar and its menus,
 * Settings on every section of this world, the Control center, Ship, the cockpit, the peek, the search bar (and its
 * replace review), the
 * window bar's and the board's menus. The tables: every NOVA_MAP entry has a line, a schema and a run. That every
 * KEYS id is runnable or accounted for is checked in nova-acts.spec.ts (not repeated here).
 *
 * The page may still be drawing (a PDF, a video, a list the app reads): each state polls until it is clean, and a
 * state that never gets clean fails with the last list. Run only before an installer build.
 */

type World = 'app' | 'demo';
type Body = (page: Page, w: World, sandbox: string) => Promise<void>;
const bodies: [string, Body][] = [];
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;
/** Runs `fn` (source of an arrow function, may be async) in the page with `arg`. */
const call = <T = unknown>(page: Page, fn: string, arg?: unknown) =>
  page.evaluate(([f, a]) => (globalThis as any).eval('(' + f + ')')(a), [fn, arg] as [string, unknown]) as Promise<T>;

/** The audit, in the page: what Nova could not use right now. One line per element, "what: tag#id.class (text) in region". */
const AUDIT = String.raw`(()=>{
  const desc=el=>el.tagName.toLowerCase()+(el.id?'#'+el.id:'')+(typeof el.className==='string'&&el.className.trim()?'.'+el.className.trim().split(/\s+/).join('.'):'');
  const txt=el=>(el.textContent||'').trim().slice(0,24);
  const s=seeScan({rows:true}),p=[];
  for(const b of s.bare)p.push('control with no name: '+desc(b.el)+' ('+txt(b.el)+') in region '+b.g.R.id);
  for(const g of s.groups)if(g.R.id==='other')for(const x of g.ctrls)p.push('control in region other: '+x.kind+' '+JSON.stringify(x.name)+' '+desc(x.el));
  for(const a of seeScrollAreas())if(!a.name)p.push('scroll area with no name: '+desc(a.el)+' (scrolls '+(a.el.scrollHeight-a.el.clientHeight)+' px)');
  return [...new Set(p)];
})()`;
const audit = (page: Page) => js<string[]>(page, AUDIT);
/** The state is clean (Nova can name and reach everything in it), once it has finished drawing. */
const clean = (page: Page, state: string) => expect.poll(() => audit(page), { message: state, timeout: 12_000, intervals: [250, 500, 1000] }).toEqual([]);
const settle = (page: Page, ms = 400) => page.waitForTimeout(ms);

async function ready(page: Page, w: World) {
  await expect.poll(() => js<boolean>(page, 'REAL_READY===IN_TAURI&&typeof seeScan==="function"&&typeof seeScrollAreas==="function"'), { timeout: 30_000 }).toBe(true);
  // Claude windows run a plain shell in the app (the real one is kept for the Claude tools' tests)
  if (w === 'app')
    await js(page, 'if(!makeAgent.plain)window.__realAgent=makeAgent;makeAgent=(c,co,r,sh,cmd,res,env)=>makeSession(c,co,r,sh,env);makeAgent.plain=true;true');
  await js(page, 'closePrefs(true);closeMenu(true);spClose(true);closePeek(true);treeSearch(false);setHidden(false);setCollapsed(false);true');
}
/** Closes what a test opened: files, previews and docks (the terminals and Claude windows stay, closing a running one asks). */
const tidy = (page: Page) =>
  js(page, "closePrefs(true);closeMenu(true);spClose(true);closePeek(true);ccClose(true);closeShip(true);ckPanel(false,true);for(const t of [...tiles])if(!['term','agent'].includes(t.kind))closeTile(t);true");

/** One file of each kind the previews know: where they are in this world (the demo's fake folder, or files written in the sandbox). */
function samples(w: World, sandbox: string) {
  if (w === 'demo') {
    const d = '~/Code/nebula-app/';
    return {
      text: d + 'src/server.ts', markdown: d + 'README.md', picture: d + 'assets/logo.png', pdf: d + 'docs/Q3-report.pdf',
      video: d + 'docs/title-card.webm', audio: d + 'docs/narration.wav', csv: d + 'docs/customers.csv',
      nameQuery: 'server', contentQuery: 'createServer',
    };
  }
  // not "coverage": search skips folders by that name (search.rs, as it skips build output)
  const dir = path.join(sandbox, 'notes', 'nova-samples');
  fs.mkdirSync(dir, { recursive: true });
  const media = mediaFiles();
  const put = (n: string, data: string | Buffer) => {
    const f = path.join(dir, n);
    if (!fs.existsSync(f)) fs.writeFileSync(f, data);
    return f;
  };
  return {
    text: put('coverage-note.ts', 'export const coverageNeedle = 1;\nexport function coverageNote() {\n  return coverageNeedle;\n}\n'),
    markdown: put('coverage.md', '# Coverage\n\nA paragraph with `code`.\n\n- one\n- two\n'),
    picture: put('coverage.png', media['alpha.png']),
    pdf: put('coverage.pdf', minimalPdf(PDF_PAGES)),
    video: put('coverage.webm', media['tiny.webm']),
    audio: put('coverage.wav', media['tone.wav']),
    csv: put('coverage.csv', csvFixture()),
    nameQuery: 'coverage-note', contentQuery: 'coverageNeedle',
  };
}
type Samples = ReturnType<typeof samples>;
/** Every file window has drawn its view (an editor, a page of Markdown, a picture, a PDF page, a player, a grid). */
const filesDrawn = (page: Page, n: number) =>
  expect
    .poll(() => js<boolean>(page, `(()=>{const f=tiles.filter(t=>t.kind==='file');return f.length>=${n}&&f.every(t=>t.el.querySelector('.ed,.md,.diff,.sbs,.docv,.grid,.pdfv .pg,img,video,.audv'))})()`), { timeout: 20_000 })
    .toBe(true);

bodies.push(['the board: a terminal, a Claude window, a file window of each preview kind, a preview window, a dock window and a watch tile', async (page, w, sandbox) => {
  await ready(page, w);
  const s = samples(w, sandbox);
  await js(page, 'if(!tiles.some(t=>t.kind==="term"))newTerm();true');
  await call(page, "cwd=>{openAgent(cwd);return true}", w === 'app' ? await js<string>(page, 'rootPath') : '~/Code/nebula-app');
  await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='agent')")).toBe(true);
  const kinds = ['text', 'markdown', 'picture', 'pdf', 'video', 'audio', 'csv'] as const;
  for (const k of kinds) await call(page, 'p=>{openFileTile(p);return true}', s[k]);
  await filesDrawn(page, kinds.length);
  await js(page, 'openPreview({});dockOut("machine");true');
  // a watch tile: one watch that never runs by itself
  await js(
    page,
    `(()=>{const x={id:'cov',name:'Coverage watch',cmd:'echo hi',cwd:'',every:60,paused:true};
      if(!WT.list.some(v=>v.id===x.id)){WT.list.push(x);WT.st[x.id]={out:null,prev:null,since:0,fresh:false,checking:false,err:false,nextAt:Date.now()+3600000,showDiff:false,roll:false,demo:0};}
      wtTile(x);return true})()`,
  );
  const have = await js<string[]>(page, 'tiles.map(t=>t.kind)');
  for (const k of ['term', 'agent', 'file', 'preview', 'dock', 'watch']) expect(have, k).toContain(k);
  await clean(page, 'the board with every window kind');
  await tidy(page);
}]);

bodies.push(['the sidebar with a folder open, and the menu of a folder, of a file and of the empty space', async (page, w, sandbox) => {
  await ready(page, w);
  samples(w, sandbox);
  // the Fleet Deck's drawer at a project with folders and files
  await sideOpen(page, w === 'app' ? path.join(sandbox, 'alpha') : await js<string>(page, 'DEMO_ROOT'));
  await expect.poll(() => js<number>(page, "document.querySelectorAll('#tree .row').length"), { timeout: 15_000 }).toBeGreaterThan(3);
  await clean(page, 'the sidebar with a folder open');
  const targets = await js<{ dir: boolean; file: boolean }>(page, "({dir:!!document.querySelector('#tree .row.dir'),file:!!document.querySelector('#tree .row:not(.dir)')})");
  expect(targets).toEqual({ dir: true, file: true });
  // each right-click as use_helm's menu does: the menu that opened lists at least one item, and is itself clean
  for (const [name, sel] of [['a folder', '#tree .row.dir'], ['a file', '#tree .row:not(.dir)'], ['the empty space', '#tree']] as const) {
    const items = await call<{ error?: string; n: number; text: string }>(
      page,
      `async sel=>{const el=document.querySelector(sel);const m=await seeMenuOpen(el,{cancelled:false},'');
        if(m.error)return{error:m.error,n:0,text:''};
        const t=seeText(null,[seeMenuGroup(m)],true).text;return{n:seeMenuGroup(m).ctrls.length,text:t}}`,
      sel,
    );
    expect(items.error, name + ' has a menu Nova can open').toBeUndefined();
    expect(items.n, name + ': its menu lists no item: ' + items.text).toBeGreaterThan(0);
    await clean(page, 'the menu of ' + name);
    await js(page, 'closeMenu(true);true');
  }
  await sideCards(page);
}]);

bodies.push(['Settings, every section of this world', async (page, w) => {
  await ready(page, w);
  const ids = await js<string[]>(page, 'pfSections().map(s=>s.id)');
  for (const id of ['appearance', 'terminal', 'search', 'shells', 'agents', 'ship', 'nova', 'novaapi', 'logs', 'about', 'keys']) expect(ids, id).toContain(id);
  if (w === 'app') for (const id of ['admin', 'news']) expect(ids, id).toContain(id);
  for (const id of ids) {
    await call(page, 'id=>{openPrefs(id,true);pfShow(id);return true}', id);
    await clean(page, 'Settings > ' + id);
  }
  await js(page, 'closePrefs(true);true');
}]);

bodies.push(['the Control center on each section, and Ship with a project', async (page, w) => {
  await ready(page, w);
  const ids = await js<string[]>(page, 'CC_SECTIONS.map(s=>s.id)');
  expect(ids).toEqual(['machine', 'android', 'jobs', 'watches']);
  for (const id of ids) {
    await call(page, 'id=>{ccOpen(id,true);return true}', id);
    await clean(page, 'Control center > ' + id);
  }
  await js(page, 'ccClose(true);true');
  await js(page, 'openShip();true');
  await expect.poll(() => js<boolean>(page, "!!document.querySelector('.prefs.ck-ship')")).toBe(true);
  await clean(page, 'Ship');
  // a project of its own, when this world has one listed
  const first = await js<string | null>(page, "document.querySelector('.ck-ship [data-sh=go][data-top]:not([data-top=all])')?.dataset.top||null");
  if (first) {
    // by the dataset, not a selector: the app's path has backslashes, which a CSS string reads as escapes
    await call(page, "t=>{[...document.querySelectorAll('.ck-ship [data-sh=go][data-top]')].find(b=>b.dataset.top===t).click();return true}", first);
    await clean(page, 'Ship on a project');
  }
  await js(page, 'closeShip(true);true');
}]);

bodies.push(['the cockpit on each tab', async (page, w) => {
  await ready(page, w);
  await js(page, 'ckPanel(true,true);true');
  const tabs = await js<string[]>(page, "[...document.querySelectorAll('.ck-tabs button')].map(b=>b.dataset.v)");
  expect(tabs.length).toBeGreaterThanOrEqual(4);
  for (const v of tabs) {
    await call(page, 'v=>{ckTab(v);return true}', v);
    await clean(page, 'the cockpit, tab ' + v);
  }
  await js(page, 'ckPanel(false,true);true');
}]);

bodies.push(['a video and a PDF in the peek', async (page, w, sandbox) => {
  await ready(page, w);
  const s = samples(w, sandbox);
  for (const [name, p, sel] of [['a video', s.video, 'video'], ['a PDF', s.pdf, '.pdfv .pg'], ['a sound', s.audio, '.audv']] as const) {
    await call(page, 'p=>{openPeek(p);return true}', p);
    await expect.poll(() => js<boolean>(page, `!!document.querySelector('.peek ${sel}')`), { timeout: 20_000 }).toBe(true);
    await clean(page, 'the peek on ' + name);
    await js(page, 'closePeek(true);true');
  }
}]);

bodies.push(['the search bar in both modes, with results', async (page, w, sandbox) => {
  await ready(page, w);
  const s = samples(w, sandbox);
  const type = (q: string) =>
    call(page, "q=>{SP.inp.value=q;SP.inp.dispatchEvent(new Event('input',{bubbles:true}));return true}", q);
  await js(page, "spOpen('names');true");
  await type(s.nameQuery);
  await expect.poll(() => js<number>(page, "SP.el.querySelectorAll('.sp-names > *').length"), { timeout: 20_000 }).toBeGreaterThan(0);
  await clean(page, 'the search bar, file names with results');
  await js(page, "spMode('content');true");
  await type(s.contentQuery);
  await expect.poll(() => js<number>(page, "SP.c.state.done?SP.c.state.matches:0"), { timeout: 20_000 }).toBeGreaterThan(0);
  await clean(page, 'the search bar, search in files with results');
  // replace in files (round 60 C): the Replace field, then the review side by side (never applied here)
  await call(page, "r=>{SP.rpIn.value=r;SP.rpIn.dispatchEvent(new Event('input',{bubbles:true}));return true}", 'zqCoverage');
  await expect.poll(() => js<boolean>(page, "!SP.fbar.querySelector('[data-rv=go]').disabled"), { timeout: 20_000 }).toBe(true);
  await clean(page, 'the search bar, a replacement typed');
  await js(page, 'rpOpen();true');
  await expect.poll(() => js<string>(page, 'SP.el.dataset.rv'), { timeout: 20_000 }).toBe('review');
  await clean(page, 'the search bar, a replace review');
  await js(page, "rpExit();SP.rpIn.value='';rpBar();spClose(true);true");
}]);

bodies.push(["the window bar's right-click menu and the board's", async (page, w) => {
  await ready(page, w);
  await js(page, 'if(!tiles.some(t=>hkLive(t)))newTerm();true');
  await expect.poll(() => js<boolean>(page, "!!document.querySelector('#strip')&&document.querySelector('#strip').getClientRects().length>0")).toBe(true);
  for (const [name, sel] of [["the window bar's", '#strip'], ["the board's", '#board']] as const) {
    const items = await call<{ error?: string; n: number; text: string }>(
      page,
      `async sel=>{const el=document.querySelector(sel);const m=await seeMenuOpen(el,{cancelled:false},'');
        if(m.error)return{error:m.error,n:0,text:''};
        return{n:seeMenuGroup(m).ctrls.length,text:seeText(null,[seeMenuGroup(m)],true).text}}`,
      sel,
    );
    expect(items.error, name + ' menu can be opened by Nova').toBeUndefined();
    expect(items.n, name + ' menu lists no item: ' + items.text).toBeGreaterThan(0);
    await clean(page, name + ' menu');
    await js(page, 'closeMenu(true);true');
    await settle(page, 150);
  }
}]);

bodies.push(["Nova's dock, its chip menu and an open card", async (page, w) => {
  await ready(page, w);
  // a kind of the test's own (names starting __ are never declared), its card long enough to scroll
  await js(
    page,
    `nsReg('__cov',{title:'Coverage',icon:'',color:'var(--gold)',w:300,label:()=>'Cov',tip:()=>'Coverage card',meta:()=>'3 lines',
      body:b=>{b.replaceChildren(...Array.from({length:120},(_,i)=>{const d=document.createElement('div');d.textContent='Line '+(i+1);return d;}))},
      line:'a test kind',params:{type:'object',properties:{}},act:()=>({ok:true}),nd:()=>'Coverage'});nsChip('__cov',{asked:false,by:'nova'});true`,
  );
  try {
    await expect(page.locator('.ns-chip[data-kind=__cov]')).toBeVisible();
    await clean(page, "Nova's dock with a chip");
    const items = await call<{ error?: string; n: number; text: string }>(
      page,
      `async()=>{const el=document.querySelector('.ns-chip[data-kind=__cov]');const m=await seeMenuOpen(el,{cancelled:false},'');
        if(m.error)return{error:m.error,n:0,text:''};
        return{n:seeMenuGroup(m).ctrls.length,text:seeText(null,[seeMenuGroup(m)],true).text}}`,
    );
    expect(items.error, 'the chip menu can be opened by Nova').toBeUndefined();
    expect(items.n, 'the chip menu lists no item: ' + items.text).toBeGreaterThan(0);
    await clean(page, 'the chip menu');
    await js(page, "closeMenu(true);nsOpen('__cov');true");
    await expect(page.locator('.ns-card[data-kind=__cov]')).toBeVisible();
    // the card's body scrolls, so its scroll area is in the audit too
    await expect.poll(() => js<boolean>(page, "(()=>{const b=document.querySelector('.ns-card[data-kind=__cov] .ns-bi');return b.scrollHeight>b.clientHeight+4})()")).toBe(true);
    await clean(page, 'an open card');
    expect(await js<string>(page, "seeScrollAreas().find(a=>a.el.matches('.ns-bi'))?.name||''")).toBe('Nova card');
  } finally {
    await js(page, "closeMenu(true);(()=>{const c=NS.chips.get('__cov');c?.card?.remove();c?.btn.remove();NS.chips.delete('__cov');delete NS_KINDS.__cov;NS.S.order=NS.S.order.filter(k=>k!=='__cov');nsRender();return true})()");
  }
}]);

bodies.push(['an open web card on an answer, with sources and Ask more open', async (page, w) => {
  await ready(page, w);
  // two answers (so Back shows), the shown one with sources, a link-less source and follow-ups; Ask more open
  await js(
    page,
    `(()=>{const src=[{title:'Node.js Releases',uri:'https://nodejs.org/en/about/releases',domain:'nodejs.org'},{title:'endoflife.date',uri:'',domain:'endoflife.date'}];
      const one=(id,q)=>({id,turn:null,q,a:'Node.js 26 is the Active LTS.',more:'It became LTS in October [1][2].',next:['when does it end?','which should I use?'],at:nsClock(),
        src:src.map(s=>({...s})),sup:[{text:'It became LTS in October',src:[0,1]}],searched:['node lts']});
      ANS.list=[one('c1','first'),one('c2','what is the current Node LTS?')];ANS.more=true;WEB.sel={k:'a',id:'c2'};WEB.f='all';WEB.reading=false;nsChip('web',{asked:true});nsOpen('web');return true})()`,
  );
  try {
    await expect(page.locator('.ns-card[data-kind=web] .ns-an-s li')).toHaveCount(2);
    await expect(page.locator('.ns-card[data-kind=web] .ns-wb-ul li')).toHaveCount(2);
    await expect(page.locator('.ns-card[data-kind=web] .ns-an-more.on')).toHaveCount(1);
    await clean(page, 'an open web card on an answer');
  } finally {
    await js(page, "(()=>{const c=NS.chips.get('web');c?.card?.remove();c?.btn.remove();NS.chips.delete('web');delete NS.S.geo.web;ANS.list=[];ANS.more=false;WEB.sel=null;WEB.reading=false;nsRender();return true})()");
  }
}]);

bodies.push(['an open news reader, wide and narrow', async (page, w) => {
  await ready(page, w);
  // thirty stories (the list scrolls) with long text (the story scrolls), two topics, one with a link
  await js(
    page,
    `(()=>{const at=nsClock(),body=Array.from({length:12},(_,i)=>'Paragraph '+i+' of a long story that goes on for a while.').join(' ');
      NEWS.list=Array.from({length:30},(_,i)=>({id:'cov'+i,topic:i%2?'Tech':'Science',h:'Headline '+i,src:'Publisher '+i,dek:'Short version.',body:[body,body,body],
        n:null,turn:null,sess:null,at,seen:i<3,opened:false,link:i===0?{uri:'https://one.example/',domain:'one.example'}:null}));
      NEWS.at=at;WEB.sel={k:'n',id:'cov0'};WEB.f='all';WEB.reading=false;nsChip('web',{asked:true});nsOpen('web');return true})()`,
  );
  try {
    const card = page.locator('.ns-card[data-kind=web]');
    await expect(card.locator('.ns-wb-ul li')).toHaveCount(30);
    await expect.poll(() => js<boolean>(page, "(()=>{const u=document.querySelector('.ns-wb-ul'),s=document.querySelector('.ns-nw-sc');return u.scrollHeight>u.clientHeight+4&&s.scrollHeight>s.clientHeight+4})()")).toBe(true);
    await clean(page, 'an open news reader');
    expect(await js<string[]>(page, "seeScrollAreas().filter(a=>a.el.closest('.ns-wb')).map(a=>a.name).sort()")).toEqual(['News story', 'Web results']);
    // narrow: the list, then a story with Back to the list
    await js(page, "nsKeepGeo('web',{w:500});nsLayout();true");
    await expect.poll(() => js<number>(page, "document.querySelector('.ns-card[data-kind=web]').offsetWidth")).toBe(500);
    await clean(page, 'a narrow news reader (the list)');
    await card.locator('.ns-wb-ul li').nth(1).click();
    await expect(card.locator('.ns-wb-back')).toBeVisible();
    await clean(page, 'a narrow news reader (a story)');
  } finally {
    await js(page, "(()=>{const c=NS.chips.get('web');c?.card?.remove();c?.btn.remove();NS.chips.delete('web');delete NS.S.geo.web;NEWS.list=[];WEB.sel=null;WEB.reading=false;nsRender();return true})()");
  }
}]);

bodies.push(["an open error card (round 68 B) with the cited lines and a fix", async (page, w) => {
  await ready(page, w);
  // kept data, as a read and a fill leave it: five lines, the cause, the file's lines and the fix
  await js(
    page,
    `(()=>{const lines=['main.go:9:21: Error return value is not checked (errcheck)','    http.ListenAndServe(":8080", nil)','                       ^','1 issues:','* errcheck: 1'].map((s,i)=>({n:i+1,s,e:i===0}));
      ER.x={id:'ecov',sess:NOVA.sess,wid:null,name:'orbit-api',cmd:'golangci-lint run',at:nsClock(),lines,badge:'Error',cause:1,explain:'The error from ListenAndServe is never checked.',
        fix:{minus:'http.ListenAndServe(":8080", nil)',plus:'log.Fatal(http.ListenAndServe(":8080", nil))',file:'main.go',line:9},
        src:{file:'main.go',at:9,lines:[7,8,9,10].map(n=>({n,s:'line '+n}))},srcWhy:null,top:'',cwd:'',sh:'pwsh',shc:'',wc:'var(--blue)',sent:false};
      nsChip('error',{asked:true});nsOpen('error');return true})()`,
  );
  try {
    await expect(page.locator('.ns-card[data-kind=error] .ns-lb-code li')).toHaveCount(4);
    await expect(page.locator('.ns-card[data-kind=error] [data-er=send]')).toBeVisible();
    await clean(page, 'an open error card');
  } finally {
    await js(page, "(()=>{const c=NS.chips.get('error');c?.card?.remove();c?.btn.remove();NS.chips.delete('error');ER.x=null;nsRender();return true})()");
  }
}]);

bodies.push(["an open What Claude did card (round 68 C) with a diff open", async (page, w) => {
  await ready(page, w);
  await js(
    page,
    `(()=>{CD.x={id:'ccov',sess:NOVA.sess,wid:null,name:'nebula-app',top:'',from:'2026-12-11T09:12:00',to:'2026-12-11T09:19:00',said:'',tools:[],tests:{passed:12,failed:1},
        summary:'Claude added a rate limit to the login route.',files:[{rel:'src/routes/auth.ts',a:2,d:0,diff:[[' ','one'],['+','two']]},{rel:'img/logo.png',a:0,d:0,bin:true},{rel:'src/old.ts',a:0,d:0,none:true}]};
      CD.open=null;nsChip('claude',{asked:true});nsOpen('claude');return true})()`,
  );
  try {
    const card = page.locator('.ns-card[data-kind=claude]');
    await expect(card.locator('.ns-cd-f')).toHaveCount(3);
    await card.locator('.ns-cd-f').nth(0).click();
    await expect(card.locator('.ns-cd-x.on .ns-diff span')).toHaveCount(2);
    await clean(page, 'an open What Claude did card with a diff open');
  } finally {
    await js(page, "(()=>{const c=NS.chips.get('claude');c?.card?.remove();c?.btn.remove();NS.chips.delete('claude');CD.x=null;CD.open=null;nsRender();return true})()");
  }
}]);

bodies.push(['an open plan card (round 68 D) in review and an open command card (round 68 E)', async (page, w) => {
  await ready(page, w);
  await js(page, 'if(!tiles.some(t=>t.kind==="term"))newTerm();true');
  await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='term')")).toBe(true);
  const drop = (k: string, x: string) =>
    `(()=>{const c=NS.chips.get('${k}');c?.card?.remove();c?.btn.remove();NS.chips.delete('${k}');${x}=null;NAP.apr=null;nsRender();return true})()`;
  try {
    // a checked plan of three steps, the last one asking first, as plAct leaves it after the planner (both worlds)
    const raw = {
      title: 'Cover the plan card', say: 'Three steps, the last asks first.', not: 'Nothing is committed.',
      steps: [
        { t: 'List the projects', tool: 'list_projects', args: '{}' },
        { t: 'List the windows', tool: 'list_windows', args: '{}' },
        { t: 'Stop the command', tool: 'helm_action', args: JSON.stringify({ id: 'term.ctrlc', window: ['terminal'] }) },
      ],
    };
    await js(page, `(()=>{NV.typedAt=-1e9;const c=plCheck(${JSON.stringify(raw)});plShow(c.plan,'cover');nsOpen('plan');return true})()`);
    await expect(page.locator('.ns-card[data-kind=plan] [data-pl="ok"]')).toBeVisible();
    await clean(page, 'an open plan card in review');
    await js(page, drop('plan', 'PL.x'));
    // a command card in review on the front terminal, as cmAct opens it
    await js(page, `(()=>{NV.typedAt=-1e9;const t=tiles.find(x=>x.kind==='term');const line='git status';
      cmOpen({id:'ccov',mode:'run',sess:NOVA.sess,wid:t.wid,proj:false,cut:false,top:t.cwd,name:novaWinName(t)||'terminal',shell:shellBase(t.shellId)||'',cwd:t.cwd,branch:'main',
        wc:t.color||'var(--blue)',line,cmds:[line],msg:'',files:null,risk:cmRisk(line),note:'Runs in the terminal. You can stop it there with Ctrl+C.',
        state:'review',out:[],t0:0,ms:0,key:'command|cov',base:'command|cov',by:null,res:'',why:''});nsOpen('command');return true})()`);
    await expect(page.locator('.ns-card[data-kind=command] [data-cm="ok"]')).toBeVisible();
    await clean(page, 'an open command card in review');
  } finally {
    await js(page, drop('plan', 'PL.x'));
    await js(page, drop('command', 'CM.x'));
  }
}]);

bodies.push(['an open task card (round 68 F) working and asking, with another task listed', async (page, w) => {
  await ready(page, w);
  await js(page, 'if(!tiles.some(t=>t.kind==="agent"))openAgent(rootPath);true');
  await expect.poll(() => js<boolean>(page, "tiles.some(t=>t.kind==='agent')")).toBe(true);
  const drop = () =>
    `(()=>{const c=NS.chips.get('task');c?.card?.remove();c?.btn.remove();NS.chips.delete('task');TK.list=[];TK.cur=null;nsRender();return true})()`;
  try {
    // a task working in the front Claude window, as tkMake and the cockpit's changes leave it, and an older finished one
    await js(page, `(()=>{const t=tiles.find(x=>x.kind==='agent');TK.list=[];TK.cur=null;
      const o=tkMake(t,t.cwd,'Write the release notes','typing');o.st='done';o.sentAt=nsClock()-60000;o.endAt=nsClock();
      const x=tkMake(t,t.cwd,'Tidy the rate limiter','typing');x.st='work';x.sentAt=nsClock()-5000;
      nsChip('task',{asked:true});nsOpen('task');return true})()`);
    await expect(page.locator('.ns-card[data-kind=task] .ns-tk-now')).toBeVisible();
    await clean(page, 'an open task card, working, with another task listed');
    // the same task asking: the window's question with its answer buttons
    await js(page, `(()=>{const t=tiles.find(x=>x.kind==='agent');
      t.ag={st:'waiting',ask:{q:'Allow Claude to edit src/limiter.ts?',kind:'permission',menu:true,opts:[{k:'1',label:'Yes'},{k:'2',label:'Yes, and do not ask again'},{k:'3',label:'No'}]},askKey:'cov'};
      TK.list.find(y=>y.st==='work').st='ask';nsPaintSoon('task');return true})()`);
    await expect(page.locator('.ns-card[data-kind=task] .ns-tk-now .ns-dg-q [data-ck=answer]')).toHaveCount(3);
    await clean(page, 'an open task card, asking, with its answer buttons');
  } finally {
    await js(page, "(()=>{const t=tiles.find(x=>x.kind==='agent');if(t)t.ag=null;return true})()");
    await js(page, drop());
  }
}]);

bodies.push(['the tables: every NOVA_MAP entry has a line, a schema and a run', async (page, w) => {
  await ready(page, w);
  const rows = await js<{ k: string; line: string; type: string; run: string }[]>(
    page,
    "Object.keys(NOVA_MAP).map(k=>{const e=NOVA_MAP[k];return{k,line:typeof e.line==='string'?e.line:'',type:String(e.decl?.parameters?.type),run:typeof e.run}})",
  );
  for (const n of ['machine', 'pin', 'file_menu', 'diff', 'recent', 'zoom', 'reopen', 'terminal', 'git']) expect(rows.map((r) => r.k), n).toContain(n);
  for (const r of rows) {
    expect(r.line.length, r.k + ' has a line of 1 to 80 characters').toBeGreaterThanOrEqual(1);
    expect(r.line.length, r.k + ' has a line of 1 to 80 characters').toBeLessThanOrEqual(80);
    expect(r.type, r.k + ' has a schema (decl.parameters.type)').toBe('object');
    expect(r.run, r.k + ' has a run').toBe('function');
  }
}]);

test.describe('Nova coverage (app)', { tag: ['@app', '@nova', '@windows', '@sidebar', '@settings', '@machine', '@ship', '@cockpit', '@media', '@previews', '@devservers', '@search', '@novasurface'] }, () => {
  test.describe.configure({ mode: 'serial' });
  for (const [name, body] of bodies) test(name, async ({ app, sandbox }) => body(app.page, 'app', sandbox));
});

test.describe('Nova coverage (demo)', { tag: ['@demo', '@nova', '@windows', '@sidebar', '@settings', '@machine', '@ship', '@cockpit', '@media', '@previews', '@devservers', '@search', '@novasurface'] }, () => {
  for (const [name, body] of bodies) test(name, async ({ preview }) => body(preview.page, 'demo', ''));
});
