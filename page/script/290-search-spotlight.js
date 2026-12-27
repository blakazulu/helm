/* ==================== search: Spotlight (round 9, variant 1) ====================
   One centered glass bar for both searches: file names (Shift pressed twice) and search in files (Ctrl+Shift+F).
   Tab, or "/" or "#" typed first, switches between them in the same bar. Before anything is typed it lists the
   recently opened files. Enter peeks (a match: at its line, the match marked), Ctrl+Enter pins, Esc closes.
   Two backends with one shape:
   - Nova app (Rust): index_* (search.rs) is an in-memory index of every file under the sidebar root, built at
     startup off the main thread and kept current by its own watcher, fuzzy matched on all cores per keystroke;
     grep_* (grep.rs) searches contents with ripgrep's crates on all cores, streams results in batches over a
     Channel and cancels the running search when a new one starts.
   - Demo: the sample FILES.
   Results of a content search are a virtualized list (only the rows in view are in the DOM). Opened from the
   keyboard the bar shows at once (no motion); from a click (Search in this folder) it fades in. Nothing of it
   runs while it is closed. The log gets counts and times only, never what was typed (it can hold secrets). */
const SP={el:null,open:false,mention:null,mpvSeq:0,mode:'names',back:null,nameQ:'',nseq:0,items:[],sel:0,recent:false,timer:0,list:null,
  st:{q:'',cs:false,ww:false,rx:false,inc:'',exc:'',scope:{type:'root'}},find:null};
const IDX={files:0,bytes:0,building:false,ready:false,watching:false,repos:[]};
const RECENT_KEY='canvas-terminal-recent-files';
let RECENT=(()=>{const r=store.get(RECENT_KEY);return Array.isArray(r)?r.filter(x=>x&&typeof x.p==='string').slice(0,20):[];})();
function recentAdd(p){if(!p)return;const k=FS.norm(p);RECENT=[{p,t:Date.now()},...RECENT.filter(x=>FS.norm(x.p)!==k)].slice(0,20);store.set(RECENT_KEY,RECENT);}
const SP_CHEV='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SP_SKIP=new Set(['.git','.hg','.svn','node_modules','bower_components','target','dist','build','.next','.nuxt','.svelte-kit','.turbo','.cache','.parcel-cache','__pycache__','.venv','.gradle']);
const SP_MAX=20000;
const spK=()=>SET.size/13;
const spRoot=()=>rootPath.replace(/[\\/]+$/,'')||rootPath;
/* a path under the root, relative to it (the root's own separator) */
const spRel=p=>{const r=spRoot();return FS.norm(p).startsWith(FS.norm(r)+FS.sep)?p.slice(r.length+1):p;};
const spDirOf=(rel,ns)=>ns>0?rel.slice(0,ns-1):'';
const spPj=top=>{if(!top)return '';const n=baseName(top);return `<span class="sp-pj" style="--c:${hashColor(n)}" data-tip="${esc(top)}"><i>${esc(chipCode(n))}</i><span>${esc(n)}</span></span>`;};
const spProjOf=(path,proj)=>proj||repoFor(path)?.top||IDX.repos.filter(r=>within(path,r)).sort((a,b)=>b.length-a.length)[0]||'';
/* s with the letters at set (offsets from off) in the teal of a fuzzy match */
function spMarked(s,set,off){let o='',on=false;for(let i=0;i<s.length;i++){const h=set.has(i+off);if(h!==on){o+=h?'<span class="sp-fz">':'</span>';on=h;}o+=esc(s[i]);}return o+(on?'</span>':'');}

/* ---- fuzzy file names in the page (the demo): fzy's scoring, the name counts more ---- */
const FZ={GI:-.01,GT:-.005,GL:-.005,CONSEC:1,SLASH:.9,WORD:.8,CAP:.7,DOT:.6,NAME:.45};
let FZ_D=new Float64Array(64*256),FZ_M=new Float64Array(64*256);
function fzBonus(s,ns){const b=new Float32Array(s.length);let prev='/';
  for(let i=0;i<s.length;i++){const c=s[i];
    b[i]=prev==='/'||prev==='\\'?FZ.SLASH:(prev==='-'||prev==='_'||prev===' ')?FZ.WORD:prev==='.'?FZ.DOT:(prev>='a'&&prev<='z'&&c>='A'&&c<='Z')?FZ.CAP:0;
    if(i>=ns)b[i]+=FZ.NAME;prev=c;}
  const dot=s.lastIndexOf('.');if(dot>ns)for(let i=dot+1;i<s.length;i++)b[i]-=.9;return b;}
function fzy(q,s,B,want){
  const n=q.length,m=s.length;if(n>m||n>64)return null;
  if(FZ_D.length<n*m){FZ_D=new Float64Array(n*m);FZ_M=new Float64Array(n*m);}
  const D=FZ_D,M=FZ_M,NEG=-Infinity;
  for(let i=0;i<n;i++){let prev=NEG;const gap=i===n-1?FZ.GT:FZ.GI,qc=q[i];
    for(let j=0;j<m;j++){const k=i*m+j;
      if(qc===s[j]){let sc=NEG;if(i===0)sc=j*FZ.GL+B[j];else if(j>0){const a=M[k-m-1]+B[j],c=D[k-m-1]+FZ.CONSEC;sc=a>c?a:c;}
        D[k]=sc;M[k]=prev=sc>prev+gap?sc:prev+gap;}
      else{D[k]=NEG;M[k]=prev=prev+gap;}}}
  const score=M[n*m-1];if(score===-Infinity)return null;if(!want)return{score};
  const pos=new Array(n);let req=false,j=m-1;
  for(let i=n-1;i>=0;i--){for(;j>=0;j--){const k=i*m+j;if(D[k]!==-Infinity&&(req||D[k]===M[k])){req=i>0&&j>0&&M[k]===D[k-m-1]+FZ.CONSEC;pos[i]=j--;break;}}}
  return{score,pos};}
/* list: [{rel,path,ns}] (ns: where the name starts). Time-sliced (a long rg --files list never blocks the page
   for more than a few ms at a time); alive() false: a newer query took over, so it stops (null) */
async function jsNames(list,raw,limit,recent,alive=()=>true){
  const q=raw.toLowerCase().replace(/\\/g,'/').replace(/\s+/g,'');if(!q)return{top:[],total:0};
  const hits=[];let last=performance.now();
  for(let k=0;k<list.length;k++){const f=list[k];
    if((k&1023)===0&&performance.now()-last>8){await new Promise(r=>setTimeout(r,0));if(!alive())return null;last=performance.now();}
    const s=f.lk||(f.lk=f.rel.toLowerCase().replace(/\\/g,'/'));let j=0,ok=true;
    for(let i=0;i<q.length;i++){j=s.indexOf(q[i],j);if(j<0){ok=false;break;}j++;}
    if(!ok)continue;
    const B=f.b||(f.b=fzBonus(f.rel,f.ns)),r=fzy(q,s,B,false);if(!r)continue;
    let sc=r.score;const nm=s.slice(f.ns);if(nm===q||nm.replace(/\..*$/,'')===q)sc+=3;else if(nm.startsWith(q))sc+=1.2;
    if(recent.has(FS.norm(f.path)))sc+=1.2;hits.push({f,sc});}
  hits.sort((a,b)=>b.sc-a.sc||a.f.rel.length-b.f.rel.length);
  return{top:hits.slice(0,limit).map(h=>({f:h.f,pos:fzy(q,h.f.lk,h.f.b,true).pos})),total:hits.length};}
const spItem=(f,pos)=>({path:f.path,rel:f.rel,name:f.ns,pos,proj:''});

/* ---- search in files in the page: regex, globs, scope ---- */
const spEscRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
/* the matches of one file, for the peek and the editor: [[line,[[a,b],...]],...] with offsets in the whole line */
const spFindOf=g=>({lines:g.lines.map(l=>[l.n,l.r.map(([a,b])=>[a+(l.cut||0),b+(l.cut||0)])])});
function spSplitGlobs(s){const out=[];let d=0,cur='';for(const c of s){if(c==='{')d++;if(c==='}')d--;if(c===','&&d<=0){out.push(cur);cur='';}else cur+=c;}out.push(cur);return out.map(x=>x.trim().replace(/\\/g,'/')).filter(Boolean);}
function spGlobSrc(g){let s='';for(let i=0;i<g.length;i++){const c=g[i];
  if(c==='*'){if(g[i+1]==='*'){s+='.*';i++;if(g[i+1]==='/')i++;}else s+='[^/]*';}
  else if(c==='?')s+='[^/]';else if(c==='{')s+='(?:';else if(c==='}')s+=')';else if(c===',')s+='|';else s+=c.replace(/[.+^$()|[\]\\/]/g,'\\$&');}return s;}
/* a test on a path relative to the searched folder, with "/": a glob without "/" matches the name or any folder in the path */
function spGlobs(str){const pats=spSplitGlobs(str||'');if(!pats.length)return null;
  const tests=pats.map(g=>{const src=spGlobSrc(g.replace(/^\/+/,''));
    if(!g.includes('/')){const re=new RegExp('^(?:'+src+')$','i');return rel=>rel.split('/').some(seg=>re.test(seg));}
    /* a folder glob matches at any depth; a leading "/" ties it to the top */
    const re=new RegExp((g.startsWith('/')?'^':'(?:^|/)')+src+'$','i');return rel=>re.test(rel)||re.test(rel+'/');});
  return rel=>tests.some(t=>t(rel));}
/* one file's matching lines, in the shape Rust sends: {path,rel,n,lines:[{n,text,cut,r:[[a,b]]}]} */
function spGrepText(f,text,re){
  const L=text.split('\n'),lines=[];let n=0;
  for(let i=0;i<L.length&&lines.length<500;i++){const s=L[i].replace(/\r$/,'');re.lastIndex=0;let m,r=null;
    while((m=re.exec(s))){if(!m[0].length){re.lastIndex++;continue;}(r||(r=[])).push([m.index,m.index+m[0].length]);if(r.length>=60)break;}
    if(!r)continue;n+=r.length;let cut=0,t=s;
    if(s.length>400&&r[0][0]>80){cut=r[0][0]-60;t=s.slice(cut,cut+400);}else if(s.length>400)t=s.slice(0,400);
    lines.push({n:i+1,text:t,cut,r:r.map(([a,b])=>[a-cut,b-cut]).filter(([a])=>a>=0&&a<t.length).map(([a,b])=>[a,Math.min(b,t.length)])});}
  return lines.length?{path:f.path,rel:f.rel,n,lines}:null;}
/* searches files one by one (time-sliced), batches every ~30 ms; cb: {dead,batch,done,error} */
async function jsGrep(files,o,getText,cb){
  let src=o.regex?o.query:spEscRe(o.query);if(o.word)src='\\b(?:'+src+')\\b';
  let re;try{re=new RegExp(src,o.case?'g':'gi');}catch(e){cb.error('Not a valid regular expression: '+String(e.message).replace(/^Invalid regular expression: /,''));return;}
  const inc=spGlobs(o.include),exc=spGlobs(o.exclude);
  /* globs see the path below the searched folder, as ripgrep's do */
  const dl=o.dir.replace(/[\\/]+$/,'').length+1;
  const list=files.filter(f=>{if(!within(f.path,o.dir)||IMG_MIME[extOf(f.path)])return false;const r=f.path.slice(dl).replace(/\\/g,'/');return (!inc||inc(r))&&!(exc&&exc(r));});
  let matches=0,nfiles=0,searched=0,capped=false,batch=[],last=performance.now();
  for(const f of list){if(cb.dead())return;let text=null;try{text=await getText(f);}catch{}
    if(cb.dead())return;if(text==null||text.includes('\u0000'))continue;searched++;
    const g=spGrepText(f,text,re);if(g){batch.push(g);nfiles++;matches+=g.n;if(matches>=SP_MAX){capped=true;break;}}
    if(performance.now()-last>30){if(batch.length)cb.batch(batch);batch=[];await new Promise(r=>setTimeout(r,0));last=performance.now();}}
  if(cb.dead())return;if(batch.length)cb.batch(batch);cb.done({files:nfiles,matches:Math.min(matches,SP_MAX),searched,capped});}

/* ---- backends ---- */
const spTauri={
  names:(q,limit,recent)=>desktop.nova.indexQuery(q,limit,recent),
  content(o,cb){let id=null,gone=false;
    desktop.nova.grepStart(o,m=>{if(cb.dead())return;if(m.kind==='batch')cb.batch(m.files);else if(m.kind==='done')cb.done(m);else if(m.kind==='error')cb.error(m.message);})
      .then(x=>{id=x;if(gone)desktop.nova.grepCancel(id).catch(()=>{});}).catch(e=>cb.error(e.message||String(e)));
    return()=>{gone=true;if(id!=null)desktop.nova.grepCancel(id).catch(()=>{});};},
  count:()=>IDX.files,building:()=>IDX.building};
const spDemo={
  list(){if(SP.list?.root===DEMO_TOP&&SP.list.n===Object.keys(FILES).length)return SP.list.list;
    const list=Object.keys(FILES).filter(r=>!r.split('/').some(s=>SP_SKIP.has(s))).sort().map(r=>({rel:r,path:dfull(r),ns:r.lastIndexOf('/')+1}));
    SP.list={root:DEMO_TOP,n:Object.keys(FILES).length,list};return list;},
  async names(q,limit,recent,alive){const t=performance.now(),list=this.list(),r=await jsNames(list,q,limit,new Set(recent.map(p=>FS.norm(p))),alive);if(!r)return null;
    return{items:r.top.map(x=>spItem(x.f,x.pos)),total:r.total,indexed:list.length,ms:performance.now()-t};},
  content(o,cb){const files=this.list().filter(f=>{const e=extOf(f.rel);return !IMG_MIME[e]&&!DEMO_BIN[f.rel]&&!DEMO_BIG[f.rel];});
    jsGrep(files,o,f=>demoText(f.rel)??null,cb);return()=>{};},
  count(){return this.list().length;},building:()=>false};
const spBackend=()=>!REAL?spDemo:spTauri;
/* the Nova app: the index of the sidebar root is built in the background a few seconds after the root is set
   (so startup is not slowed), or at once when Spotlight opens first; then it follows the root */
function idxSoon(root){clearTimeout(IDX.t);IDX.root=root;IDX.started=null;IDX.t=setTimeout(()=>idxStart(root),4000);}
function idxNow(){if(IN_TAURI&&REAL&&IDX.root&&IDX.started!==IDX.root){clearTimeout(IDX.t);idxStart(IDX.root);}}
function idxStart(root){
  IDX.started=root;IDX.building=true;IDX.ready=false;IDX.repos=[];IDX.capped=false;
  desktop.nova.indexStart(root,e=>{IDX.files=e.files;IDX.bytes=e.bytes;IDX.capped=!!e.capped;
    if(e.kind==='ready'){IDX.building=false;IDX.ready=true;log.info('search','index ready',{files:e.files,bytes:e.bytes,ms:e.ms});
      desktop.nova.indexInfo().then(i=>{IDX.repos=i.repos||[];}).catch(()=>{});}
    spIndexChanged();pfIndexRow();})
  .then(i=>{IDX.files=i.files;IDX.building=i.building;IDX.watching=i.watching;if(!i.building)IDX.ready=true;pfIndexRow();})
  .catch(e=>{IDX.building=false;log.warn('search','index could not start',{reason:e?.message??String(e)});});
}
/* the watcher changed the index: an open name search follows (once the burst is over) */
function spIndexChanged(){if(!SP.open||SP.mode!=='names')return;clearTimeout(SP.ixT);SP.ixT=setTimeout(()=>{if(SP.open&&SP.mode==='names')spNames(SP.inp.value,true);},150);}
function pfIndexRow(){const o=PF.el?.querySelector('[data-out=index]');if(o)o.textContent=spIndexText();}
function spIndexText(){const n=spBackend().count(),root=spRoot(),skip='Skips .git, node_modules, build folders and .gitignored files';
  if(IN_TAURI&&REAL&&IDX.building&&!n)return 'Indexing the file names under '+root+'… '+skip;
  if(IN_TAURI&&REAL&&IDX.capped)return 'Index limit reached: '+nf(n)+' file names under '+root+' are in it, the rest are not found by name. Choose a smaller folder in the sidebar. '+skip;
  return (n?nf(n)+' file names under '+root:'File names under '+root+', read when you search')+'. '+skip+(IN_TAURI&&REAL&&IDX.bytes?' ('+fmtSize(IDX.bytes)+' in memory)':'');}

/* ---- the bar ---- */
function spBuild(){
  if(SP.el)return;
  const scrim=document.createElement('div');scrim.className='sp-scrim';
  const el=document.createElement('div');el.className='spot';el.dataset.mode='names';el.setAttribute('role','dialog');el.setAttribute('aria-label','Search');
  el.innerHTML=`<div class="sp-top">${PF_IC.search}<span class="sp-at" aria-hidden="true">@</span><button class="sp-tok" data-tip="Back to file names (Backspace in an empty box)">In files<span>×</span></button><input class="sp-in" spellcheck="false" autocomplete="off" aria-label="Search">`+
    `<span class="sp-tgs"><button class="sp-tg" data-t="cs" data-tip="Match case (Alt+C)" aria-label="Match case" aria-pressed="false">Aa</button><button class="sp-tg" data-t="ww" data-tip="Whole word (Alt+W)" aria-label="Whole word" aria-pressed="false"><span class="ww">ab</span></button><button class="sp-tg" data-t="rx" data-tip="Regular expression (Alt+R)" aria-label="Regular expression" aria-pressed="false">.*</button></span>`+
    `<div class="sp-seg" role="tablist"><button data-m="names" aria-pressed="true">Names</button><button data-m="content" aria-pressed="false">In files<kbd>Tab</kbd></button></div></div>`+
    `<div class="sp-flt"><label class="sp-gl rp"><span>Replace</span><input data-r="1" placeholder="replace with" spellcheck="false" autocomplete="off" aria-label="Replace with"></label><label class="sp-gl"><span>Include</span><input data-g="inc" placeholder="src/**, *.ts" spellcheck="false" autocomplete="off" aria-label="Files to include"></label><label class="sp-gl"><span>Exclude</span><input data-g="exc" placeholder="*.test.*, docs/**" spellcheck="false" autocomplete="off" aria-label="Files to exclude"></label><button class="sp-scope" aria-haspopup="menu"></button></div>`+
    `<div class="sp-body"><div class="sp-names" role="listbox" aria-label="Files"></div><div class="sp-mpv" aria-hidden="true"></div><div class="sp-split"><div class="sp-resw"><div class="sp-prog"></div><div class="sp-vs" role="listbox" aria-label="Matches"></div></div><div class="sp-pv"></div></div><div class="sp-rv"></div></div>`+
    `<div class="sp-fbar"><div class="sum"><b></b><small></small></div><button class="mini quiet" data-rv="esc"><kbd>Esc</kbd> Close</button><button class="mini pri" data-rv="go">Review...</button></div>`+
    `<div class="sp-foot"><span class="sp-hints"></span><span class="sp-st" aria-live="polite"></span></div>`;
  surface.append(scrim,el);
  Object.assign(SP,{el,scrim,inp:el.querySelector('.sp-in'),body:el.querySelector('.sp-body'),nl:el.querySelector('.sp-names'),vs:el.querySelector('.sp-vs'),
    prog:el.querySelector('.sp-prog'),pv:el.querySelector('.sp-pv'),stEl:el.querySelector('.sp-st'),hints:el.querySelector('.sp-hints'),mpv:el.querySelector('.sp-mpv'),
    rpIn:el.querySelector('[data-r]'),rv:el.querySelector('.sp-rv'),fbar:el.querySelector('.sp-fbar')});
  SP.c=spContentCtl();
  /* a search still running when the page goes (reload, close) is cancelled in Rust too */
  if(!SP.pagehide){SP.pagehide=true;addEventListener('pagehide',()=>{try{SP.c?.cancel();}catch{}});}
  scrim.addEventListener('click',()=>{if(!spLiteral(''))spClose(false);});
  el.querySelector('.sp-tok').onclick=()=>{spMode('names');SP.inp.focus({preventScroll:true});};
  for(const b of el.querySelectorAll('.sp-seg button,.sp-tg,.sp-tok'))b.addEventListener('mousedown',e=>e.preventDefault());
  el.querySelectorAll('.sp-seg button').forEach(b=>b.onclick=()=>{spMode(b.dataset.m);SP.inp.focus({preventScroll:true});});
  el.querySelectorAll('.sp-tg').forEach(b=>b.onclick=()=>{SP.st[b.dataset.t]=!SP.st[b.dataset.t];spSyncFilters();SP.c.run(true);});
  el.querySelectorAll('[data-g]').forEach(i=>i.oninput=()=>{SP.st[i.dataset.g]=i.value;SP.c.run(false);});
  rpBind();
  el.querySelector('.sp-scope').onclick=e=>spScopeMenu(e.currentTarget);
  SP.inp.addEventListener('input',e=>{const v=SP.inp.value;if(e.isTrusted){NOVA.spMine=false;NOVA.srWant=null;}
    if(SP.mode==='names'&&!SP.mention&&(v.startsWith('/')||v.startsWith('#'))){SP.inp.value=v.slice(1);SP.nameQ='';spMode('content');return;}
    if(SP.mode==='names'){const d=spBackend().nameDelay||0;clearTimeout(SP.nT);if(d){SP.nseq++;SP.nT=setTimeout(()=>spNames(v),d);}else spNames(v);}else{SP.st.q=v;SP.c.run(false);}});
  /* keys: search.mode search.move search.peek search.pin search.toggles */
  el.addEventListener('keydown',e=>{
    const main=e.target===SP.inp,glob=!!e.target.matches?.('.sp-gl input');if(!main&&!glob)return;
    if(RP.on&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();rpMove(e.key==='ArrowDown'?1:-1);return;}
    if(RP.on&&e.key==='Enter'){e.preventDefault();return;}
    /* Enter in the Replace field is Review (never a peek that closes the bar) */
    if(e.target===SP.rpIn&&e.key==='Enter'){e.preventDefault();if(!SP.fbar.querySelector('[data-rv=go]').disabled)rpOpen();return;}
    if(e.key==='Tab'&&main&&SP.mention){e.preventDefault();return;}
    if(e.key===' '&&main&&SP.mention){e.preventDefault();spLiteral(' ');return;}
    if(e.key==='Backspace'&&main&&SP.mention&&!SP.inp.value){e.preventDefault();spClose(true);return;}
    if(e.key==='Tab'&&main&&!e.ctrlKey&&!e.altKey){e.preventDefault();spMode(SP.mode==='names'?'content':'names');return;}
    if(SP.mode==='content'&&e.altKey&&!e.ctrlKey&&!e.metaKey){const k={KeyC:'cs',KeyW:'ww',KeyR:'rx'}[e.code];if(k){e.preventDefault();SP.st[k]=!SP.st[k];spSyncFilters();SP.c.run(true);return;}}
    if(e.key==='Backspace'&&main&&SP.mode==='content'&&!SP.inp.value){e.preventDefault();spMode('names');return;}
    const ctl=SP.mode==='names'?{move:spNameMove,open:spNameOpen}:SP.c;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();ctl.move(e.key==='ArrowDown'?1:-1);}
    else if(e.key==='PageDown'||e.key==='PageUp'){e.preventDefault();for(let i=0;i<8;i++)ctl.move(e.key==='PageDown'?1:-1);}
    else if(e.key==='Enter'&&!e.altKey){e.preventDefault();ctl.open(e.ctrlKey||e.metaKey);}});
  /* names: a click peeks (Ctrl+click pins); the pointer moves the highlight */
  SP.nl.addEventListener('mousedown',e=>{if(e.target.closest('.sp-nr'))e.preventDefault();});
  SP.nl.addEventListener('click',e=>{const r=e.target.closest('.sp-nr');if(!r)return;SP.sel=+r.dataset.i;spNameOpen(e.ctrlKey||e.metaKey);});
  let lx=-1,ly=-1;SP.nl.addEventListener('mousemove',e=>{if(e.clientX===lx&&e.clientY===ly)return;lx=e.clientX;ly=e.clientY;const r=e.target.closest('.sp-nr');if(r&&+r.dataset.i!==SP.sel)spNameSel(+r.dataset.i,true);});
  SP.pv.addEventListener('click',e=>{const a=e.target.closest('[data-a]')?.dataset.a;const s=SP.pvSel;if(!a||!s)return;spOpenHit(s.g,s.h.n,a==='pin');});
  spSyncFilters();
}
const SP_HINTS={names:'<span><kbd>↑</kbd><kbd>↓</kbd>move</span><span><kbd>Enter</kbd>peek</span><span><kbd>Ctrl+Enter</kbd>pin</span><span><kbd>Tab</kbd>or <kbd>/</kbd> search in files</span><span><kbd>Esc</kbd>close</span>',
  content:'<span><kbd>↑</kbd><kbd>↓</kbd>move</span><span><kbd>Enter</kbd>peek at the line</span><span><kbd>Ctrl+Enter</kbd>pin</span><span><kbd>Alt+C</kbd><kbd>W</kbd><kbd>R</kbd>case, word, regex</span><span><kbd>Tab</kbd>file names</span>'};
const spStatus=(html,err)=>{SP.stEl.innerHTML=html||'';SP.stEl.classList.toggle('err',!!err);};
/* the @ picker hugs the prompt it writes into: just above its input line (below it only when there is no room above),
   centered on that window. The line is the lowest one on screen that starts with a prompt mark, else the cursor's. */
function spAnchor(){const t=SP.mention,el=SP.el,term=t?.term,scr=t?.el.querySelector('.xterm-screen');if(!term||!scr)return;
  const sr=surface.getBoundingClientRect(),r=scr.getBoundingClientRect(),w=t.el.getBoundingClientRect(),cell=r.height/term.rows,buf=term.buffer.active;
  let row=clamp(0,buf.baseY+buf.cursorY-buf.viewportY,term.rows-1);
  for(let i=term.rows-1;i>=0;i--){if(/^\s*(?:│\s*)?[>❯](?:\s|$)/.test(buf.getLine(buf.viewportY+i)?.translateToString(true)??'')){row=i;break;}}
  const line=r.top+row*cell-sr.top,above=line-cell-14,below=sr.height-line-2*cell-14,up=above>=240||above>=below,chrome=100*spK()/1.2308;
  SP.body.style.height=Math.round(clamp(120,(up?above:below)-chrome,300*spK()/1.2308))+'px';
  const half=el.offsetWidth/2+8;
  el.style.left=Math.round(clamp(half,w.left+w.width/2-sr.left,Math.max(half,sr.width-half)))+'px';
  el.style.top=up?'auto':Math.round(line+2*cell)+'px';
  el.style.bottom=up?Math.round(sr.height-(line-cell))+'px':'auto';
  el.style.transformOrigin=up?'50% 100%':'50% 0';}
function spSizeBody(){if(SP.mention){spAnchor();return;}
  Object.assign(SP.el.style,{left:'',top:'',bottom:'',transformOrigin:''});
  if(SP.mode==='content'){const top=SP.el.offsetTop||surface.clientHeight*.09;SP.body.style.height=Math.round(Math.max(260,Math.min(600,surface.clientHeight-top-150*spK()/1.2308)))+'px';}else SP.body.style.height='';}
const SP_MHINTS='<span><kbd>↑</kbd><kbd>↓</kbd>move</span><span><kbd>Enter</kbd>add</span><span><kbd>Ctrl+Enter</kbd>add and stay</span><span><kbd>Space</kbd><kbd>Esc</kbd>type @ as written</span>';
function spModeUI(){const m=SP.mode;SP.el.dataset.mode=m;SP.el.classList.toggle('mention',!!SP.mention);SP.el.querySelectorAll('.sp-seg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.m===m)));
  SP.hints.innerHTML=SP.mention?SP_MHINTS:SP_HINTS[m];SP.inp.placeholder=SP.mention?'Find a file to add':m==='names'?'Search files by name':'Search in files';spSizeBody();rpBar();}
/* Tab, "/" or "#": the same bar switches between names and contents, carrying what was typed */
function spMode(m){if(m===SP.mode)return;
  if(SP.mode==='names')SP.nameQ=SP.inp.value;else SP.st.q=SP.inp.value;
  if(RP.on||RP.busy)rpExit();
  SP.mode=m;spModeUI();
  if(m==='names'){SP.inp.value=SP.st.q;SP.c.cancel();spNames(SP.inp.value);}
  else{SP.inp.value=SP.inp.value||SP.nameQ;SP.st.q=SP.inp.value;SP.c.run(true);}
  log.debug('search','mode',{mode:m});}
/* opts.now: from the keyboard, so no motion; opts.scope: search in that project or folder */
function spOpen(m,o={}){
  if(dialogOpen||PF.el)return;
  idxNow();spBuild();closeMenu(true);
  /* o.mention: a Claude window's tile; the bar picks a file for its prompt (names only) */
  if(SP.open&&!!SP.mention!==!!o.mention)spClose(true);
  if(o.mention){m='names';SP.nameQ='';}
  SP.mention=o.mention||null;
  if(peek&&!peek.v.dirty&&!SP.mention)closePeek(true);
  if(o.scope){SP.st.scope=o.scope;spSyncFilters();}
  if(!SP.open){
    SP.back=document.activeElement;SP.open=true;SP.mode=m;spModeUI();
    for(const x of [SP.el,SP.scrim])x.classList.toggle('now',!!o.now);
    SP.el.classList.add('on');SP.scrim.classList.add('on');
    if(o.now)requestAnimationFrame(()=>{SP.el.classList.remove('now');SP.scrim.classList.remove('now');});
    SP.inp.value=m==='names'?SP.nameQ:SP.st.q;spSizeBody();
    if(m==='names')spNames(SP.inp.value);else SP.c.run(true);
    log.debug('search','opened',{mode:m,from:o.now?'key':'click'});}
  else if(m!==SP.mode)spMode(m);
  else if(o.scope&&m==='content')SP.c.run(true);
  SP.inp.focus({preventScroll:true});SP.inp.select();
}
/* toPeek: a result is opening, so the focus goes there rather than back */
function spClose(now,toPeek){
  if(!SP.open)return false;SP.open=false;
  if(SP.mention)SP.nameQ='';else if(SP.mode==='names')SP.nameQ=SP.inp.value;else SP.st.q=SP.inp.value;
  SP.mention=null;SP.mpvSeq=(SP.mpvSeq||0)+1;clearTimeout(SP.mpvT);
  for(const x of [SP.el,SP.scrim])x.classList.toggle('now',!!now);
  SP.el.classList.remove('on');SP.scrim.classList.remove('on');
  if(now)requestAnimationFrame(()=>{SP.el.classList.remove('now');SP.scrim.classList.remove('now');});
  SP.c.cancel();clearTimeout(SP.ixT);rpExit();
  if(menu?.dataset.from==='sp-scope')closeMenu(true);
  const b=SP.back;SP.back=null;
  if(!toPeek&&b?.isConnected&&b!==document.body)b.focus({preventScroll:true});else if(SP.el.contains(document.activeElement))document.activeElement.blur();
  return true;
}

/* ---- file names ---- */
function spRecentItems(){
  const out=[];for(const x of RECENT){if(!within(x.p,spRoot())||FS.norm(x.p)===FS.norm(spRoot()))continue;const rel=spRel(x.p);
    out.push({path:x.p,rel,name:Math.max(rel.lastIndexOf('/'),rel.lastIndexOf('\\'))+1,pos:[],proj:'',t:x.t});if(out.length>=8)break;}
  return out;}
async function spNames(q,quiet){
  const my=++SP.nseq,t=performance.now(),be=spBackend();
  if(!q.trim()){SP.items=spRecentItems();SP.recent=true;SP.sel=0;spNameRender();
    const n=be.count();spStatus(be.building()&&!n?'Indexing…':n?nf(n)+' files indexed':'');return;}
  let r;try{r=await be.names(q,50,RECENT.map(x=>x.p),()=>my===SP.nseq);}catch(e){if(my===SP.nseq)spStatus('Search failed: '+esc(e.message||String(e)),true);return;}
  if(!r||my!==SP.nseq||!SP.open||SP.mode!=='names')return;
  const ms=performance.now()-t;
  SP.items=r.items||[];SP.recent=false;if(!quiet)SP.sel=0;else SP.sel=clamp(0,SP.sel,Math.max(0,SP.items.length-1));spNameRender();
  if(r.building)spStatus('Indexing the files under '+esc(spRoot())+'…');
  else spStatus(`<b>${nf(r.total)}</b> of ${nf(r.indexed)} files, ${ms<1?ms.toFixed(1):Math.round(ms)} ms${IDX.capped&&IN_TAURI&&REAL?' (index limit reached)':''}`);
  if(ms>200)log.info('search','slow name search',{ms:Math.round(ms),files:r.indexed,total:r.total});
}
function spNameRow(it,i){
  const set=new Set(it.pos||[]),nm=it.rel.slice(it.name),dir=spDirOf(it.rel,it.name)||baseName(spRoot());
  const when=SP.recent&&it.t?`<span class="when">${esc(ago(it.t))}</span>`:'';
  return `<div class="sp-nr${i===SP.sel?' sel':''}" data-i="${i}" role="option" aria-selected="${i===SP.sel}" data-tip="${esc(it.path)}"><span class="ic">${fileIcon(nm,false)}</span><span class="tx"><b>${spMarked(nm,set,it.name)}</b><small>${spMarked(spDirOf(it.rel,it.name)?dir:'',set,0)||esc(dir)}</small></span>${when}${spPj(spProjOf(it.path,it.proj))}</div>`;}
function spNameRender(){
  const q=SP.inp.value.trim();
  SP.nl.innerHTML=SP.items.length?(SP.recent?'<div class="sp-nh">Recent files</div>':'')+SP.items.map(spNameRow).join('')
    :q?`<div class="sp-empty">No file names match <b>${esc(q)}</b>.</div>`:'<div class="sp-empty">Type part of a file name. Letters can skip, as in <b>plcard</b> for PlayerCard.</div>';
  SP.nl.scrollTop=0;spMentionPv();
  /* round 56 B: the results of Nova AI's search ripple (the run starts now, with them in the page) */
  if(!SP.recent&&!SP.mention)novaSearchLanded('names',SP.items.length);}
function spNameSel(i,hover){if(!SP.items.length)return;SP.sel=clamp(0,i,SP.items.length-1);
  for(const r of SP.nl.querySelectorAll('.sp-nr')){const on=+r.dataset.i===SP.sel;r.classList.toggle('sel',on);r.setAttribute('aria-selected',String(on));if(on&&!hover)r.scrollIntoView({block:'nearest'});}
  spMentionPv();}
const spNameMove=d=>spNameSel(SP.sel+d,false);
/* the @ picker: what goes into the prompt. A path inside the window's folder is relative to it, any other absolute;
   forward slashes; quoted when it has a space. */
function mentionText(t,path){const base=(t.cwd||'').replace(/[\\/]+$/,'');
  let p=base&&FS.norm(path).startsWith(FS.norm(base)+FS.sep)?path.slice(base.length+1):path;p=p.replace(/\\/g,'/');
  return '@'+(/\s/.test(p)?'"'+p+'"':p)+' ';}
/* keep: Ctrl+Enter adds the file and leaves the bar open for the next one */
function spMention(it,keep){const t=SP.mention;if(!t||!it)return false;
  if(!tiles.includes(t)||!t.mnWrite){spClose(true);return false;}
  t.mnWrite(mentionText(t,it.path));log.debug('search','file added to prompt',{keep:!!keep});
  if(keep){SP.inp.value='';spNames('');SP.inp.focus({preventScroll:true});}else spClose(false);
  return true;}
/* the preview of the highlighted file: its first lines, read once the highlight rests for a moment */
function spMentionPv(){if(!SP.mention||!SP.mpv)return;clearTimeout(SP.mpvT);const it=SP.items[SP.sel],seq=++SP.mpvSeq;
  if(!it){SP.mpv.textContent='';return;}
  SP.mpvT=setTimeout(async()=>{let body='';
    try{const tx=await spText(it.path);body=tx==null?'(not a text file)':tx.split('\n').slice(0,16).map(l=>l.length>120?l.slice(0,120)+'…':l).join('\n').slice(0,1800);}catch{body='(could not be read)';}
    if(seq!==SP.mpvSeq||!SP.open||!SP.mention)return;
    SP.mpv.innerHTML='<h4>'+esc(it.rel)+'</h4>'+esc(body);},90);}
/* the @ was meant as text: the bar closes and the prompt gets the @ and whatever was typed after it */
function spLiteral(end){const t=SP.mention;if(!t)return false;const s='@'+SP.inp.value+end;spClose(true);
  if(tiles.includes(t))t.mnWrite?.(s);return true;}
function spNameOpen(pin){const it=SP.items[SP.sel];if(!it)return SP.mention?spLiteral(' '):false;if(SP.mention)return spMention(it,pin);spClose(false,true);if(pin)openFileTile(it.path);else openPeek(it.path);return true;}
function spOpenHit(g,line,pin){const find=spFindOf(g),path=g.path;spClose(false,true);if(pin)openFileTile(path,{tab:'Edit',line,find});else openPeek(path,{line,find});}

/* ---- contents: filters and scope ---- */
const spScopeDir=sc=>sc.type==='root'?spRoot():sc.path;
const spScopeLabel=sc=>sc.type==='root'?spRoot():sc.type==='project'?baseName(sc.path):sc.path.split(/[\\/]/).filter(Boolean).slice(-2).join(FS.sep);
function spSyncFilters(){
  const st=SP.st,el=SP.el;
  /* a scope outside the current root (the root changed) goes back to the root */
  if(st.scope.type!=='root'&&!within(st.scope.path,spRoot()))st.scope={type:'root'};
  el.querySelectorAll('.sp-tg').forEach(b=>b.setAttribute('aria-pressed',String(!!st[b.dataset.t])));
  el.querySelectorAll('[data-g]').forEach(i=>{if(i.value!==st[i.dataset.g])i.value=st[i.dataset.g];});
  const b=el.querySelector('.sp-scope'),sc=st.scope;
  const ic=sc.type==='project'?`<span class="sp-pj" style="--c:${hashColor(baseName(sc.path))}"><i>${esc(chipCode(baseName(sc.path)))}</i></span>`:fileIcon(sc.type==='root'?'Code':baseName(sc.path),true);
  b.innerHTML=`<span class="lb">In</span><span class="ic">${ic}</span><span class="nm"></span><span class="dn">▾</span>`;b.querySelector('.nm').textContent=spScopeLabel(sc);
  b.classList.toggle('folder',sc.type==='folder');b.dataset.tip='Search in '+spScopeDir(sc)+'. One folder: right-click it in the sidebar, then Search in this folder';}
function spProjects(){const tops=new Map();for(const r of REPOS.values())if(within(r.top,spRoot()))tops.set(FS.norm(r.top),r.top);for(const r of IDX.repos)if(within(r,spRoot()))tops.set(FS.norm(r),r);
  return [...tops.values()].sort((a,b)=>NAME_CMP.compare(baseName(a),baseName(b))).slice(0,40);}
function spScopeMenu(btn){
  if(menu?.dataset.from==='sp-scope'){closeMenu();SP.inp.focus({preventScroll:true});return;}
  const st=SP.st,set=sc=>{st.scope=sc;spSyncFilters();SP.c.run(true);SP.inp.focus({preventScroll:true});},r=btn.getBoundingClientRect();
  const projs=spProjects();
  const groups=[{title:'Search in',items:[[fileIcon('Code',true),spRoot()+', everything','#98989D',()=>set({type:'root'}),st.scope.type==='root'?'✓':'']]}];
  if(projs.length)groups.push({title:'One project',items:projs.map(p=>[chipCode(baseName(p)),baseName(p),hashColor(baseName(p)),()=>set({type:'project',path:p}),st.scope.type==='project'&&FS.norm(st.scope.path)===FS.norm(p)?'✓':''])});
  if(st.scope.type==='folder')groups.push({title:'One folder',items:[[fileIcon(baseName(st.scope.path),true),spScopeLabel(st.scope),'#64D2FF',()=>set(st.scope),'✓']]});
  const m=openMenu(r.left,r.bottom+4,{title:'Search in',noShells:true,groups:groups.map((g,i)=>i?g:{items:g.items})});
  m.dataset.from='sp-scope';
}

/* ---- contents: the virtualized list (only the rows in view, plus a few, are in the DOM) ---- */
function spVList(sc,{h,render}){
  const inner=document.createElement('div');inner.className='sp-vl';sc.appendChild(inner);
  let rows=[],off=new Float64Array(1),raf=0,ver=0;const els=new Map();
  const first=y=>{let lo=0,hi=rows.length;while(lo<hi){const m=lo+hi>>1;if(off[m+1]<=y)lo=m+1;else hi=m;}return lo;};
  function draw(){const top=sc.scrollTop,H=sc.clientHeight||500,a=Math.max(0,first(top)-6),b=Math.min(rows.length,first(top+H)+7);
    for(const [i,el] of els)if(i<a||i>=b){el.remove();els.delete(i);}
    for(let i=a;i<b;i++){let el=els.get(i);if(!el){el=document.createElement('div');inner.appendChild(el);els.set(i,el);el._v=-1;}
      const s=api.sel===i;if(el._v!==ver||el._s!==s){el._v=ver;el._s=s;el.dataset.i=i;el.style.transform=`translateY(${off[i]}px)`;el.style.height=(off[i+1]-off[i])+'px';render(rows[i],el,s);}}}
  const api={sel:-1,get rows(){return rows;},get count(){return els.size;},
    set(r){rows=r;off=new Float64Array(r.length+1);for(let i=0;i<r.length;i++)off[i+1]=off[i]+h(r[i]);inner.style.height=off[r.length]+'px';ver++;draw();},
    draw,reveal(i){if(i<0||i>=rows.length)return;const t=off[i],b=off[i+1];if(t<sc.scrollTop)sc.scrollTop=t;else if(b>sc.scrollTop+sc.clientHeight)sc.scrollTop=b-sc.clientHeight;draw();},
    top(){sc.scrollTop=0;}};
  sc.addEventListener('scroll',()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;draw();});},{passive:true});
  new ResizeObserver(()=>{if(SP.open)draw();}).observe(sc);
  return api;}
/* a match line: leading space trimmed, the first match in view, every match marked */
function spSnippet(h){const s=h.text,lead=s.length-s.trimStart().length;let cut=lead;const r=h.r;
  if(r.length&&r[0][0]-cut>40)cut=r[0][0]-16;let out=(cut>lead||h.cut)?'… ':'',p=cut;
  for(const [a,b] of r){if(b<=p)continue;const aa=Math.max(a,p);out+=esc(s.slice(p,aa))+'<mark>'+esc(s.slice(aa,b))+'</mark>';p=b;if(p-cut>300)break;}
  return out+esc(s.slice(p,p+300));}
function spContentCtl(){
  let groups=[],rows=[],token=0,timer=0,files=0,matches=0,searched=0,capped=false,timedOut=false,done=true,t0=0,ms=0,cancel=null,buildRaf=0,first=true,pend=false,err='';const collapsed=new Set();
  const rowF=()=>Math.round(27*spK()),rowL=()=>Math.round(21*spK());
  const vl=spVList(SP.vs,{h:r=>r.t==='f'?rowF():rowL(),render(r,el,s){
    if(r.t==='f'){const g=r.g,ns=Math.max(g.rel.lastIndexOf('/'),g.rel.lastIndexOf('\\'))+1,name=g.rel.slice(ns);
      el.className='sp-vr f'+(collapsed.has(g.path)?' col':'')+(s?' sel':'');
      if(el._g===g)return;el._g=g;
      el.innerHTML=`<span class="cv">${SP_CHEV}</span><span class="ic">${fileIcon(name,false)}</span><span class="fn"></span><span class="fd"><bdi></bdi></span><span class="cnt">${nf(g.n)}</span>`;
      el.querySelector('.fn').textContent=name;el.querySelector('bdi').textContent=spDirOf(g.rel,ns);el.dataset.tip=g.path;}
    else{el._g=null;el.className='sp-vr l'+(s?' sel':'');el.innerHTML=`<span class="ln">${r.h.n}</span><span class="lt">${spSnippet(r.h)}</span>`;}}});
  const empty=document.createElement('div');empty.className='sp-empty';SP.vs.appendChild(empty);
  const EMPTY=()=>'Type to search the contents of every text file under '+esc(spRoot())+'.<br>Try <b>TODO</b>, or a regex like <b>use\\w+Store</b> with <b>.*</b> on.';
  const setEmpty=h=>{empty.innerHTML=h;empty.style.display=h?'':'none';};
  function build(keep){const was=vl.rows[vl.sel];rows=[];
    for(const g of groups){rows.push({t:'f',g});if(!collapsed.has(g.path))for(const h of g.lines)rows.push({t:'l',g,h});}
    if(keep&&was)vl.sel=rows.findIndex(r=>r.g===was.g&&r.h===was.h);vl.set(rows);}
  const buildSoon=()=>{if(!buildRaf)buildRaf=requestAnimationFrame(()=>{buildRaf=0;build(true);
    if(first&&rows.length>1&&vl.sel<0){first=false;select(1,'auto');}stat();if(rows.length)novaSearchLanded('content',rows.length);});};
  function stat(){rpBar();const st=SP.st;if(!st.q){spStatus('');return;}
    spStatus(done?`<b>${nf(matches)}${capped?'+':''}</b> matches in <b>${nf(files)}</b> files, ${Math.round(ms)} ms${timedOut?'. Search timed out, so some files were not searched':''}`:`Searching: <b>${nf(matches)}</b> matches in <b>${nf(files)}</b> files`);}
  function stop(){token++;clearTimeout(timer);pend=false;cancelAnimationFrame(buildRaf);buildRaf=0;if(cancel){const c=cancel;cancel=null;if(!done)c();}SP.prog.classList.remove('on');}
  function start(){
    if(RP.on||RP.busy)rpExit();
    stop();const my=token,st={...SP.st};groups=[];files=matches=searched=0;capped=false;timedOut=false;first=true;err='';collapsed.clear();vl.sel=-1;
    build(false);vl.top();
    if(!st.q){done=true;setEmpty(EMPTY());spStatus('');spPreview(null);return;}
    setEmpty('');done=false;t0=performance.now();SP.prog.classList.add('on');stat();
    const o={dir:spScopeDir(st.scope),root:spRoot(),query:st.q,case:!!st.cs,word:!!st.ww,regex:!!st.rx,include:st.inc,exclude:st.exc};
    cancel=spBackend().content(o,{dead:()=>my!==token,
      batch(fs){if(my!==token)return;for(const f of fs){groups.push(f);files++;matches+=f.n;}buildSoon();},
      done(d){if(my!==token)return;done=true;ms=performance.now()-t0;capped=!!d.capped;timedOut=!!d.timedOut;files=d.files??files;matches=d.matches??matches;searched=d.searched||0;
        SP.prog.classList.remove('on');cancelAnimationFrame(buildRaf);buildRaf=0;build(true);if(first&&rows.length>1&&vl.sel<0){first=false;select(1,'auto');}stat();
        novaSearchLanded('content',rows.length);
        if(!groups.length){setEmpty(`No results for <b>${esc(st.q)}</b>${st.scope.type!=='root'?' in '+esc(spScopeLabel(st.scope)):''}.${timedOut?' Search timed out before every file was searched.':''}`);spPreview(null);}
        log.debug('search','in files',{files,matches,searched,ms:Math.round(ms),capped,timedOut});
        if(ms>3000)log.info('search','slow search in files',{files,matches,searched,ms:Math.round(ms)});},
      error(msg){if(my!==token)return;done=true;err=String(msg||'The search failed.');SP.prog.classList.remove('on');setEmpty('');spPreview(null);spStatus(esc(msg),true);rpBar();novaSearchLanded('content',0);}});
  }
  function select(i,from){if(i<0||i>=rows.length)return;vl.sel=i;vl.reveal(i);vl.draw();const r=rows[i];spPreview({g:r.g,h:r.t==='l'?r.h:r.g.lines[0]},from);}
  function move(d){if(!rows.length)return;let i=vl.sel;do{i+=d;}while(i>=0&&i<rows.length&&rows[i].t==='f'&&!collapsed.has(rows[i].g.path));if(i<0||i>=rows.length)return;select(i,'key');}
  function toggle(g){if(collapsed.has(g.path))collapsed.delete(g.path);else collapsed.add(g.path);build(true);if(vl.sel<0){vl.sel=rows.findIndex(r=>r.g===g&&r.t==='f');vl.draw();}}
  function open(pin){const r=rows[vl.sel];if(!r)return false;if(r.t==='f'){toggle(r.g);return true;}spOpenHit(r.g,r.h.n,pin);return true;}
  /* pointer: a short rest on a line previews it, a click peeks it, Ctrl+click pins, a file row folds */
  let hov=0;
  SP.vs.addEventListener('mousedown',e=>{if(e.target.closest('.sp-vr'))e.preventDefault();});
  SP.vs.addEventListener('click',e=>{const el=e.target.closest('.sp-vr');if(!el)return;const i=+el.dataset.i,r=rows[i];if(!r)return;
    if(r.t==='f'){vl.sel=i;toggle(r.g);return;}vl.sel=i;vl.draw();spOpenHit(r.g,r.h.n,e.ctrlKey||e.metaKey);});
  SP.vs.addEventListener('mousemove',e=>{const el=e.target.closest('.sp-vr.l');if(!el)return;clearTimeout(hov);const i=+el.dataset.i;
    hov=setTimeout(()=>{const r=rows[i];if(r&&r.t==='l'&&vl.sel!==i){vl.sel=i;vl.draw();spPreview({g:r.g,h:r.h},'hover');}},70);});
  /* typing: the running search stops at once (its late results are dropped), the next starts after a light
     debounce (100 ms); the bar says it is searching at once, so no old count stays up */
  return{run(now){clearTimeout(timer);if(RP.on||RP.busy)rpExit();if(now){start();return;}stop();pend=true;if(SP.st.q){SP.prog.classList.add('on');spStatus('Searching…');}rpBar();timer=setTimeout(start,spBackend().contentDelay||100);},cancel:stop,move,open,vl,get rows(){return rows;},
    /* for replace: the files found, and whether the search is done (not while a run waits for its debounce), whole
       (not capped or timed out), or failed (err: a bad regex or glob) */
    get groups(){return groups;},get state(){return{done:done&&!pend,capped,timedOut,files,matches,q:SP.st.q,err:pend?'':err};}};
}

/* ---- contents: the preview of the selected match (the lines around it, matches marked) ---- */
const SP_TEXT=new Map();
async function spText(path){if(SP_TEXT.has(path))return SP_TEXT.get(path);const r=await FS.load(path);const t=r.kind==='text'?r.text.replace(/\r\n/g,'\n'):null;
  SP_TEXT.set(path,t);if(SP_TEXT.size>6)SP_TEXT.delete(SP_TEXT.keys().next().value);return t;}
function spLineHTML(s,ext,ranges){
  const re=ext==='md'?RE_MD:HASH_LANGS.test(ext)?RE_HASH:RE_C,cls=ext==='md'?'m':'t',segs=[];let last=0,m;re.lastIndex=0;
  if(s.length<2000)while((m=re.exec(s))){if(!m[0]){re.lastIndex++;continue;}if(m.index>last)segs.push(['',last,m.index]);segs.push([cls+m.slice(1).findIndex(x=>x!==undefined),m.index,m.index+m[0].length]);last=m.index+m[0].length;}
  if(last<s.length)segs.push(['',last,s.length]);
  const wrap=(c,h)=>c?`<span class="${c}">${h}</span>`:h;
  if(!ranges||!ranges.length)return segs.map(([c,a,b])=>wrap(c,esc(s.slice(a,b)))).join('');
  let out='';for(const [c,a,b] of segs){let p=a;
    while(p<b){const r=ranges.find(r=>r[0]<=p&&p<r[1]);let q;
      if(r){q=Math.min(b,r[1]);out+=wrap(c,'<mark>'+esc(s.slice(p,q))+'</mark>');}
      else{let nx=b;for(const r2 of ranges)if(r2[0]>p&&r2[0]<nx)nx=r2[0];q=nx;out+=wrap(c,esc(s.slice(p,q)));}p=q;}}
  return out;}
async function spPreview(sel){
  const pv=SP.pv;SP.pvSel=sel;const tok=SP.pvTok=(SP.pvTok||0)+1;
  if(!sel){pv.innerHTML='<div class="sp-pv-empty">Move to a result to see it here</div>';return;}
  const {g,h}=sel,line=h.n,ns=Math.max(g.rel.lastIndexOf('/'),g.rel.lastIndexOf('\\'))+1,name=g.rel.slice(ns),ext=extOf(name);
  const head=`<div class="sp-pv-h"><span class="ic">${fileIcon(name,false)}</span><b></b><span class="ln">:${line}</span><span class="pp"><bdi></bdi></span><span class="acts"><button class="mini" data-a="peek">Peek<kbd>Enter</kbd></button><button class="mini" data-a="pin">Pin<kbd>Ctrl+Enter</kbd></button></span></div>`;
  let text=null;try{text=await spText(g.path);}catch{}
  if(tok!==SP.pvTok)return;
  let body;
  if(text==null)body=`<div class="sp-pv-empty">${esc(name)} cannot be shown here.</div>`;
  else{const L=text.split('\n'),a=Math.max(1,line-120),b=Math.min(L.length,line+120),by=new Map(spFindOf(g).lines);
    /* only the lines and ranges the search returned are marked */
    let out='';for(let i=a;i<=b;i++){const s=L[i-1]??'',r=by.get(i)||null;
      out+=`<div class="sp-cl${r?' hit':''}${i===line?' cur':''}" data-n="${i}"><span class="n">${i}</span><span class="c">${spLineHTML(s,ext,r)||' '}</span></div>`;}
    body=`<div class="sp-code">${out}</div>`;}
  pv.innerHTML=head+body;pv.querySelector('.sp-pv-h b').textContent=name;pv.querySelector('.sp-pv-h bdi').textContent=spDirOf(g.rel,ns);
  const code=pv.querySelector('.sp-code'),cur=code?.querySelector('.sp-cl.cur');if(cur)code.scrollTop=cur.offsetTop-code.clientHeight/2+cur.offsetHeight/2;
}
window.addEventListener('resize',()=>{if(SP.open)spSizeBody();});

/* ---- keys ----
   keys: search.content search.close
   Ctrl+Shift+F (by the key's position) opens search in files from anywhere, terminals included, and closes it
   again; Escape closes the bar (a scope menu first). Both at once, with no motion. */
function spKey(e){
  if(e.ctrlKey&&e.shiftKey&&!e.altKey&&!e.metaKey&&(e.code==='KeyF'||((!e.code||e.code==='Unidentified')&&(e.key==='f'||e.key==='F')))){
    if(dialogOpen||PF.el||SH.el||CC.el)return false;e.preventDefault();e.stopPropagation();if(e.repeat)return true;
    if(SP.open&&SP.mode==='content')spClose(true);else HK_RUN['search.content']();return true;}
  if(!SP.open||e.key!=='Escape')return false;
  if(menu){if(menu.dataset.from!=='sp-scope')return false;e.preventDefault();e.stopPropagation();closeMenu(true);SP.inp.focus({preventScroll:true});return true;}
  /* a replace review (or its result) goes back to the matches first */
  if(RP.on){e.preventDefault();e.stopPropagation();rpExit();SP.inp.focus({preventScroll:true});return true;}
  e.preventDefault();e.stopPropagation();if(!spLiteral(''))spClose(true);return true;
}
/* keys: search.names
   Shift pressed twice: two taps, each pressed and released within 300 ms with no other key, modifier, click or
   wheel during or between them, the second pressed within 400 ms of the first one's release. It fires on the
   second release, so Alt+Shift (a layout switch), Shift held for a capital or Shift+click never count. Not while
   a terminal, the editor or a text field has the keys (rename, the root box, a sheet's search, an answer field),
   unless Settings > Terminals allows it; never while Settings, a question or the Ship sheet is open. */
const SHIFT2={down:0,other:false,tapUp:-1e9,held:new Set()};
const spTyping=t=>!!t?.closest?.('.xterm,.ed,input,textarea,select,[contenteditable]:not([contenteditable=false])')&&!t.closest('.spot');
/* which Shift (left or right): both down together is a chord, never a tap */
const shiftKey=e=>e.code||'Shift'+e.location;
addEventListener('keydown',e=>{
  if(e.key==='Shift'){if(!e.repeat){SHIFT2.held.add(shiftKey(e));
      if(SHIFT2.held.size>1){SHIFT2.other=true;SHIFT2.tapUp=-1e9;}
      else{SHIFT2.down=performance.now();SHIFT2.other=e.ctrlKey||e.altKey||e.metaKey;}}return;}
  SHIFT2.other=true;SHIFT2.tapUp=-1e9;},true);
addEventListener('keyup',e=>{
  if(e.key!=='Shift')return;const now=performance.now();
  SHIFT2.held.delete(shiftKey(e));
  /* the first of two held Shifts let go: still a chord until both are up */
  if(SHIFT2.held.size){SHIFT2.other=true;return;}
  const tap=!SHIFT2.other&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&now-SHIFT2.down<300;
  if(!tap){SHIFT2.tapUp=-1e9;return;}
  if(SHIFT2.down-SHIFT2.tapUp>=400){SHIFT2.tapUp=now;return;}
  SHIFT2.tapUp=-1e9;
  if(dialogOpen||PF.el||SH.el||CC.el)return;
  if(spTyping(e.target)&&!SET.shiftSearch)return;
  HK_RUN['search.names']();},true);
const shiftReset=()=>{SHIFT2.other=true;SHIFT2.tapUp=-1e9;SHIFT2.held.clear();};
addEventListener('blur',shiftReset);
addEventListener('pointerdown',shiftReset,true);
addEventListener('wheel',shiftReset,{capture:true,passive:true});

