/* ==================== replace in files (round 60 C, side by side) ====================
   The look the user picked (mockups/round60/c-sidebyside.html, docs/DECISIONS.md). Search in files gets a Replace
   field; once it holds text the bar's foot becomes a bar with Review... (data-rv type). Review reads the search's files
   again (rpBackend().plan: Rust's replace.rs in the app, rpDemo over FILES in the demo) and shows them side by side
   (data-rv review): the files on the left with their ticks and counts and a locked "Cannot change" group (read-only,
   binary, not UTF-8, too big, gone, or with unsaved edits in Nova: rpDirty), Before and After with a little context on
   the right, a tick per changed line (all ticked at first), and one Apply for everything that counts what is ticked.
   Apply writes only the ticked lines of files still as reviewed (Rust re-reads each; one changed on disk since is named
   and left alone), then shows the result with Undo (data-rv done, the round 58 B gold). Undo puts back every file
   still as written; it stays until the next replace or until Nova closes. Esc (search.close) goes back to the matches
   first. No new shortcut. Nova AI starts it with nova_tool replace_in_files (the review opens, the user approves by voice
   or clicks Apply). The log: counts and times only, never a path, the find text or the replacement. */
const RP={on:false,plan:null,sel:null,done:null,busy:false,seq:0,key:'',err:'',pT:0,find:'',rep:'',opts:null,paths:[],gn:new Map()};
const RP_IC={
  ck:'<svg class="ck" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.4l2.4 2.4 4.6-5.2"/></svg>',
  dash:'<svg class="dash" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3 6h6"/></svg>',
  lock:'<svg class="lock" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="7" width="9.6" height="6.8" rx="1.6"/><path d="M5.4 7V5.2a2.6 2.6 0 015.2 0V7"/></svg>',
  undo:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 3L2.5 6l3 3"/><path d="M3 6h6.2a3.8 3.8 0 010 7.6H6"/></svg>',
  rep:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5.5h9.5M9 3l2.8 2.5L9 8"/><path d="M14 10.5H4.5M7 8l-2.8 2.5L7 13"/></svg>',
  done:'<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.4l2.4 2.4 4.6-5.2"/></svg>'};
/* why a file cannot change (plan's lock, or apply's outcome) */
const RP_WHY={readonly:'Read-only file',binary:'Binary file',encoding:'Not UTF-8 text, so Nova does not change it',big:'Too big to change here (over 4 MB)',
  gone:'No longer there',outside:'Outside the sidebar folder, or inside .git',many:'Too many changes to review in one file (over 1,000 lines or 5,000 matches)',long:'A match or its replacement is too long to show in the review (over 1,000 characters)',
  unsaved:'Unsaved edits in Nova (save or close them first)',changed:'Changed on disk since the review, so it was left as it is',failed:'Nova could not write it'};
const rpS=(n,one,many)=>nf(n)+' '+(n===1?one:many);
const rpNameOf=p=>baseName(p);
const rpDirOf=rel=>{const i=Math.max(rel.lastIndexOf('/'),rel.lastIndexOf('\\'));return i>0?rel.slice(0,i+1):'./';};
/* the files with unsaved edits in Nova (file windows and the peek), for Undo's skip list */
const rpDirtyAll=()=>[...tiles.filter(t=>t.kind==='file'&&t.view?.dirty).map(t=>t.path),...(peek&&peek.v?.dirty?[peek.path]:[])];
/* a file with unsaved edits in Nova (a file window or the peek) */
function rpDirty(p){const k=FS.norm(p);return tiles.some(t=>t.kind==='file'&&t.view?.dirty&&FS.norm(t.path)===k)||!!(peek&&peek.v?.dirty&&FS.norm(peek.path)===k);}

/* ---- backends: the app's Rust (replace.rs), the demo's FILES; one shape ----
   plan(opts, replace, files) -> {id, files:[{path, rel, lock, n, lines, rows:[{n, t, m?, w?}]}], matches};
   apply(id, picks:[{path, lines}]) -> {files:[{path, st, n}], written, matches}; undo(skip) -> the same shape (skip: files
   with unsaved edits in Nova, answered unsaved and kept for a later Undo, as one that failed) */
const rpTauri={plan:(o,rep,files)=>desktop.nova.replacePlan(o,rep,files),apply:(id,picks)=>desktop.nova.replaceApply(id,picks),undo:skip=>desktop.nova.replaceUndo(skip)};
/* the demo: the same rules on the sample files (JavaScript's regex, as the demo's search) */
function rpHitsJs(re,regex,text,rep){
  const out=[],one=regex?new RegExp(re.source,re.flags.replace('g','')):null;let off=0;
  for(const [i,raw] of text.split('\n').entries()){const line=raw.endsWith('\r')?raw.slice(0,-1):raw;re.lastIndex=0;let m;
    while((m=re.exec(line))){if(!m[0].length){re.lastIndex++;continue;}
      out.push({line:i+1,start:off+m.index,end:off+m.index+m[0].length,rep:regex?m[0].replace(one,rep):rep});}
    off+=raw.length+1;}
  return out;}
/* a line with every match: whole up to 400 chars, else the pieces 40 chars around each match ("…" between), as
   replace.rs's show; a long context line is its start */
function rpShowJs(line,ranges){
  if(line.length<=400)return{t:line,m:ranges};
  if(!ranges.length)return{t:line.slice(0,400)+'…',m:[]};
  const W=[];for(const [a,b] of ranges){const w=[Math.max(0,a-40),Math.min(line.length,b+40)],l=W.at(-1);if(l&&w[0]<=l[1])l[1]=Math.max(l[1],w[1]);else W.push(w);}
  let t='',ri=0;const m=[];
  W.forEach(([ws,we],k)=>{if(k||ws)t+='…';while(ri<ranges.length&&ranges[ri][0]<we){const [a,b]=ranges[ri++];m.push([t.length+a-ws,t.length+b-ws]);}t+=line.slice(ws,we);});
  if(W.at(-1)[1]<line.length)t+='…';
  return{t,m};}
function rpRowsJs(text,hits){
  const L=text.split('\n').map(l=>l.endsWith('\r')?l.slice(0,-1):l);if(text.endsWith('\n'))L.pop();
  const starts=[];let off=0;for(const raw of text.split('\n')){starts.push(off);off+=raw.length+1;}
  const want=new Set();for(const h of hits)for(let k=Math.max(0,h.line-3);k<=Math.min(L.length-1,h.line+1);k++)want.add(k);
  return [...want].sort((a,b)=>a-b).map(k=>{const mine=hits.filter(h=>h.line===k+1),sh=rpShowJs(L[k],mine.map(h=>[h.start-starts[k],h.end-starts[k]]));
    return mine.length?{n:k+1,t:sh.t,m:sh.m,w:mine.map(h=>h.rep)}:{n:k+1,t:sh.t};});}
const rpDemo={st:{next:0,plan:null,undo:[]},
  async plan(o,rep,files){
    let src=o.regex?o.query:spEscRe(o.query);if(o.word)src='\\b(?:'+src+')\\b';
    let re;try{re=new RegExp(src,o.case?'g':'gi');}catch{throw new Error('That is not a valid regular expression.');}
    const out=[],held=[];let matches=0;
    for(const p of files){const r=drel(p),f={path:p,rel:spRel(p),lock:'',n:0,lines:0,rows:[]};
      if(!(r in FILES)){f.lock='gone';out.push(f);continue;}
      if(DEMO_BIN[r]||DEMO_BIG[r]){f.lock='binary';out.push(f);continue;}
      const text=demoText(r)??'',hits=rpHitsJs(re,o.regex,text,rep);
      f.n=hits.length;f.lines=new Set(hits.map(h=>h.line)).size;if(!hits.length)continue;
      if(text.includes('\u0000'))f.lock='binary';else if(f.lines>1000||f.n>5000)f.lock='many';
      else if(hits.some(h=>h.end-h.start>1000||h.rep.length>1000))f.lock='long';
      else{f.rows=rpRowsJs(text,hits);held.push({r,path:p,text,hits});}
      matches+=f.n;out.push(f);}
    this.st.plan={id:++this.st.next,held};
    return{id:this.st.next,files:out,matches};},
  async apply(id,picks){const st=this.st;if(!st.plan||st.plan.id!==id)throw new Error('The review is out of date. Review the changes again.');
    const held=st.plan.held;st.plan=null;const files=[],undo=[];let written=0,matches=0;
    for(const pk of picks){const h=held.find(x=>x.path===pk.path);if(!h)continue;const want=new Set(pk.lines),mine=h.hits.filter(x=>want.has(x.line));
      if(!mine.length){files.push({path:pk.path,st:'none',n:0});continue;}
      const now=FILES[h.r];if(now==null){files.push({path:pk.path,st:'gone',n:0});continue;}
      if(now!==h.text){files.push({path:pk.path,st:'changed',n:0});continue;}
      let s='',p=0;for(const x of mine){s+=now.slice(p,x.start)+x.rep;p=x.end;}s+=now.slice(p);
      await FS.write(h.path,s);undo.push({r:h.r,orig:now,wrote:s,path:h.path});written++;matches+=mine.length;files.push({path:pk.path,st:'done',n:mine.length});}
    if(undo.length)st.undo=undo;return{files,written,matches};},
  async undo(skip=[]){const list=this.st.undo;this.st.undo=[];const files=[],keep=[],sk=new Set(skip.map(p=>FS.norm(p)));let written=0;
    for(const u of list){if(sk.has(FS.norm(u.path))){files.push({path:u.path,st:'unsaved',n:0});keep.push(u);continue;}
      if(FILES[u.r]==null){files.push({path:u.path,st:'gone',n:0});continue;}
      if(FILES[u.r]!==u.wrote){files.push({path:u.path,st:'changed',n:0});continue;}
      await FS.write(u.path,u.orig);written++;files.push({path:u.path,st:'done',n:0});}
    if(!this.st.undo.length)this.st.undo=keep;
    return{files,written,matches:0};}};
const rpBackend=()=>!REAL?rpDemo:rpTauri;

/* ---- the bar's state: '' (search), type (a replacement typed or being typed), review, done ---- */
/* counts are matches (a ticked line writes every match on it; f.mc: matches per changed line) */
const rpOn=f=>{let c=0;for(const n of f.on)c+=f.mc.get(n)||0;return c;};
/* a stable digest of what is ticked (every file's path and ticked lines): an approval is good for exactly the set that was spoken */
function rpTickSig(){let h=2166136261,n=0;const add=s=>{for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}};
  if(RP.plan)for(const f of RP.plan.ok){const l=[...f.on].sort((a,b)=>a-b);if(!l.length)continue;n+=l.length;add(f.path+':'+l.join(',')+';');}
  return n+'.'+(h>>>0).toString(36);}
/* a pending replace approval that no longer matches the review on screen (its replacement, its plan or its ticks changed) is dropped, so Nova AI's next ask is not answered 'One approval at a time' */
function rpDropStale(){const a=NAP.apr;if(!a||!String(a.key).startsWith('replace|'))return;
  const cur=String(a.key).startsWith('replace|use|')?(RP.on&&!RP.done?rpPressAsk().key:null):(RP.on&&!RP.done&&RP.key?RP.key+'|'+rpTickSig():null);
  if(a.key!==cur)NAP.apr=null;}
function rpTotals(){let m=0,on=0,fs=0;if(RP.plan)for(const f of RP.plan.ok){m+=f.n;const o=rpOn(f);on+=o;if(o)fs++;}return{m,on,fs,skipped:m-on};}
function rpBar(){
  if(!SP.el||!SP.c)return;
  const v=SP.rpIn.value,foc=document.activeElement===SP.rpIn;
  const rv=SP.mode!=='content'||SP.mention?'':RP.done?'done':RP.on?'review':v||foc?'type':'';
  SP.el.dataset.rv=rv;
  const sum=SP.fbar.querySelector('.sum'),b=sum.querySelector('b'),sm=sum.querySelector('small'),go=SP.fbar.querySelector('[data-rv=go]'),esc=SP.fbar.querySelector('[data-rv=esc]');
  sum.classList.toggle('err',!!RP.err);
  /* data-ap: the button is the review's Apply (NOVA_PRESS_ASK asks Nova AI for the user's approval); never in type mode,
     where the same button is Review... */
  if(rv==='review')go.dataset.ap='1';else delete go.dataset.ap;
  if(rv==='type'){const s=SP.c.state;sum.classList.toggle('err',!!(RP.err||s.err));
    b.textContent=!s.q?'Type what to find':s.err?'The search failed':!s.done?'Searching…':rpS(s.matches,'match','matches')+(s.capped?' or more':'')+' in '+rpS(s.files,'file','files');
    sm.textContent=RP.err||s.err||(!v?'Type a replacement to see Before and After for each one':s.capped||s.timedOut?'Too many matches to replace at once: narrow the search':
      s.done&&!s.matches?'Nothing to replace':'Nothing is written until you review and apply');
    esc.innerHTML='<kbd>Esc</kbd> Close';go.textContent=RP.busy?'Reviewing…':'Review...';
    go.disabled=RP.busy||!!s.err||!(v&&s.q&&s.done&&s.matches&&!s.capped&&!s.timedOut);}
  else if(rv==='review'){const t=rpTotals();
    b.textContent='Replace '+RP.find+' with '+RP.rep+' in '+rpS(t.fs,'file','files');
    sm.textContent=RP.err||rpS(t.on,'change','changes')+(t.skipped?', '+nf(t.skipped)+' skipped':'')+'. Nothing is written until you apply. Never inside .git. Undo stays until the next replace.';
    esc.innerHTML='<kbd>Esc</kbd> Cancel';
    go.innerHTML=RP_IC.rep+'<span></span>';go.lastChild.textContent=RP.busy?'Replacing…':'Apply '+rpS(t.on,'change','changes')+' in '+rpS(t.fs,'file','files');
    go.disabled=RP.busy||!t.on;}
}
function rpBind(){
  const i=SP.rpIn;
  i.addEventListener('input',()=>{RP.key='';RP.err='';
    if(RP.done)rpExit();
    else if(RP.on){clearTimeout(RP.pT);if(!i.value)rpExit();else RP.pT=setTimeout(()=>rpPlan(),150);}
    rpBar();});
  i.addEventListener('focus',rpBar);i.addEventListener('blur',()=>setTimeout(rpBar,0));
  SP.fbar.addEventListener('mousedown',e=>{if(e.target.closest('button'))e.preventDefault();});
  SP.fbar.querySelector('[data-rv=esc]').onclick=()=>{if(RP.on){rpExit();SP.inp.focus({preventScroll:true});}else spClose(false);};
  SP.fbar.querySelector('[data-rv=go]').onclick=()=>{if(RP.on)rpApply(NOVA.pressing?'nova':'mouse');else rpOpen();};
  SP.rv.addEventListener('mousedown',e=>{if(e.target.closest('.sp-rr,.sp-cb,.mini'))e.preventDefault();});
  SP.rv.addEventListener('click',rpClick);
}

/* ---- the review ---- */
async function rpOpen(){
  const s=SP.c.state,rep=SP.rpIn.value;
  if(RP.busy)return{error:'The review is still loading.'};
  if(!rep)return{error:'Type a replacement first.'};
  if(s.err)return{error:'The search failed: fix it first.'};
  if(!s.done)return{error:'The search is still running.'};
  if(!s.matches)return{error:'Nothing to replace.'};
  if(s.capped||s.timedOut)return{error:'Too many matches to replace at once. Narrow the search.'};
  const st=SP.st;RP.find=st.q;
  RP.opts={dir:spScopeDir(st.scope),root:spRoot(),query:st.q,case:!!st.cs,word:!!st.ww,regex:!!st.rx,include:st.inc,exclude:st.exc};
  RP.paths=SP.c.groups.map(g=>g.path);RP.gn=new Map(SP.c.groups.map(g=>[FS.norm(g.path),g.n]));
  return rpPlan();
}
async function rpPlan(){
  const my=++RP.seq,rep=SP.rpIn.value,t0=performance.now();
  if(!rep){rpExit();return{error:'Type a replacement first.'};}
  RP.busy=true;RP.err='';rpBar();
  let p;
  try{p=await rpBackend().plan(RP.opts,rep,RP.paths);}
  catch(e){if(my!==RP.seq)return{error:'The review was closed.'};RP.busy=false;RP.err='The review failed: '+String(e?.message||e);rpBar();
    log.warn('replace','review failed',{ms:Math.round(performance.now()-t0)});return{error:RP.err};}
  if(my!==RP.seq)return{error:'The review was closed.'};
  RP.busy=false;
  if(!SP.open||SP.mode!=='content'){rpBar();return{error:'The review was closed.'};}
  RP.rep=rep;
  for(const f of p.files){
    if(!f.lock&&rpDirty(f.path)){f.lock='unsaved';f.rows=[];}
    if(f.lock&&!f.n)f.n=RP.gn.get(FS.norm(f.path))||0;
    f.on=new Set(f.rows.filter(r=>r.m).map(r=>r.n));f.mc=new Map(f.rows.filter(r=>r.m).map(r=>[r.n,r.m.length]));}
  const by=(a,b)=>a.rel.localeCompare(b.rel);
  const ok=p.files.filter(f=>!f.lock).sort(by),blk=p.files.filter(f=>f.lock).sort(by);
  if(!ok.length&&!blk.length){RP.err='Nothing to replace any more: the files changed. Search again.';rpExit(true);return{error:RP.err};}
  const was=RP.on&&RP.sel?(RP.sel.k==='f'?RP.plan.ok:RP.plan.blk)[RP.sel.i]?.path:null;
  RP.plan={id:p.id,ok,blk};RP.on=true;RP.done=null;
  const keep=was?ok.findIndex(f=>f.path===was):-1;
  RP.sel=keep>=0?{k:'f',i:keep}:ok.length?{k:'f',i:0}:{k:'b',i:0};
  log.info('replace','review',{files:ok.length,locked:blk.length,matches:p.matches,ms:Math.round(performance.now()-t0)});
  rpDropStale();
  rpDraw(true);rpBar();return{ok:true};
}
/* back to the matches; after an apply the search runs again (the files changed) */
function rpExit(keepErr){
  const was=RP.done;RP.on=false;RP.done=null;RP.plan=null;RP.sel=null;RP.key='';RP.busy=false;RP.seq++;clearTimeout(RP.pT);if(!keepErr)RP.err='';
  /* Nova AI's pending approval was for that review: it goes with it (one approval at a time stays free) */
  if(NAP.apr&&String(NAP.apr.key).startsWith('replace|'))NAP.apr=null;
  if(SP.rv)SP.rv.innerHTML='';
  if(SP.hints&&!SP.mention)SP.hints.innerHTML=SP_HINTS[SP.mode];
  rpBar();
  if(was&&SP.open&&SP.mode==='content')SP.c.run(true);
}
const rpCb=(st,label)=>`<button class="sp-cb" role="checkbox" aria-checked="${st}" aria-label="${esc(label)}">${RP_IC.ck}${RP_IC.dash}</button>`;
/* a changed line: Before with the matches struck, After with what they become */
function rpSides(r){const t=r.t||'';let L='',R='',p=0;
  r.m.forEach(([a,b],i)=>{if(a<p)return;const same=esc(t.slice(p,a)),old=esc(t.slice(a,b));L+=same+'<del>'+old+'</del>';R+=same+'<span class="kp">'+old+'</span><ins>'+esc(r.w[i]??'')+'</ins>';p=b;});
  return [L+esc(t.slice(p)),R+esc(t.slice(p))];}
function rpHunks(f,applied){
  const hs=[];let cur=null;for(const r of f.rows){if(!cur||r.n-cur.at(-1).n>1){cur=[];hs.push(cur);}cur.push(r);}
  return hs.map(h=>{const n=h.reduce((c,r)=>c+(r.m?r.m.length:0),0),a=h[0].n,b=h.at(-1).n;
    return `<div class="sp-rhk"><div class="sp-rhh">lines ${a}${b>a?' to '+b:''} · ${rpS(n,'change','changes')}</div>`+h.map(r=>{
      if(!r.m)return `<div class="sp-rw"><div class="l"><span class="n">${r.n}</span><span class="c">${esc(r.t)}</span></div><div class="g"></div><div class="r"><span class="n">${r.n}</span><span class="c">${esc(r.t)}</span></div></div>`;
      const on=f.on.has(r.n),[L,R]=rpSides(r),k=r.m.length;
      return `<div class="sp-rw ch${on?'':' off'}" data-n="${r.n}"><div class="l"><span class="n">${r.n}</span><span class="c">${L}</span></div><div class="g">${applied?'':rpCb(on,'Change line '+r.n+(k>1?' ('+k+' matches)':''))}${k>1?`<span class="mc" data-tip="${k} matches on this line">×${k}</span>`:''}</div><div class="r"><span class="n">${r.n}</span><span class="c">${R}</span></div></div>`;}).join('')+'</div>';}).join('');}
function rpPane(f,applied){const o=rpOn(f),name=rpNameOf(f.path);
  if(applied&&f.st&&f.st!=='done'&&f.st!=='none'&&f.st!=='skip')return rpLockPane(f,f.st);
  return `<div class="sp-rph"><span class="ic">${fileIcon(name,false)}</span><b>${esc(name)}</b><span class="pp">${esc(rpDirOf(f.rel))}</span><span class="acts">`+
    (applied?`<span class="sp-pill${f.st==='done'?' g':''}">${f.st==='done'?nf(o)+' of '+nf(f.n)+' replaced':'not changed'}</span>`:
      `<span class="sp-pill${o?' g':''}">${nf(o)} of ${nf(f.n)} will change</span><button class="mini" data-all="1">${f.on.size===f.lines?'Skip file':'Include all'}</button>`)+
    `</span></div><div class="sp-rcols"><span>${applied?'Was':'Before'}</span><span></span><span>${applied?'Now':'After'}</span></div><div class="sp-rhunks">${rpHunks(f,applied)}</div>`;}
function rpLockPane(f,why){const name=rpNameOf(f.path),n=f.n||RP.gn.get(FS.norm(f.path))||0;
  return `<div class="sp-rph"><span class="ic">${fileIcon(name,false)}</span><b>${esc(name)}</b><span class="pp">${esc(rpDirOf(f.rel))}</span><span class="acts"><span class="sp-pill o">${rpS(n,'match stays','matches stay')}</span></span></div>`+
    `<div class="sp-rmsg">${RP_IC.lock}<b>${why==='changed'||why==='failed'?'This file was not changed':'This file cannot be changed'}</b><span>${esc(RP_WHY[why]||why)}. Its ${rpS(n,'match is','matches are')} listed but never written.</span></div>`;}
function rpDraw(top){
  const P=RP.plan,el=SP.rv;if(!P)return;
  const hk=el.querySelector('.sp-rhunks'),sc=top?0:hk?.scrollTop||0,nl=el.querySelector('.sp-rl'),nsc=nl?.scrollTop||0,done=RP.done;
  const row=(f,i)=>{const o=rpOn(f),st=f.on.size===f.lines?'true':f.on.size?'mixed':'false',name=rpNameOf(f.path),sel=RP.sel?.k==='f'&&RP.sel.i===i;
    const lead=done?(f.st==='done'?`<span class="ok">${RP_IC.done}</span>`:f.st&&f.st!=='none'&&f.st!=='skip'?RP_IC.lock:'<span class="ok"></span>'):rpCb(st,'Change '+name);
    return `<div class="sp-rr${sel?' sel':''}" role="option" aria-selected="${sel}" data-k="f" data-i="${i}">${lead}<span class="ic">${fileIcon(name,false)}</span><span class="tx"><b>${esc(name)}</b><small>${esc(rpDirOf(f.rel))}</small></span><span class="sp-pill${o?' g':''}">${nf(o)}/${nf(f.n)}</span></div>`;};
  const brow=(f,i)=>{const name=rpNameOf(f.path),sel=RP.sel?.k==='b'&&RP.sel.i===i;
    return `<div class="sp-rr blk${sel?' sel':''}" role="option" aria-selected="${sel}" data-k="b" data-i="${i}">${RP_IC.lock}<span class="ic">${fileIcon(name,false)}</span><span class="tx"><b>${esc(name)}</b><small>${esc(rpDirOf(f.rel))}</small></span><span class="sp-pill o">${nf(f.n||0)}</span></div>`;};
  const t=rpTotals();
  const sum=done?`<span><b>${nf(done.matches)}</b> ${done.matches===1?'change':'changes'} written in <b>${nf(done.files)}</b> ${done.files===1?'file':'files'}</span><span>${done.skipped?rpS(done.skipped,'match','matches')+' skipped by you':'Nothing skipped'}${done.left?', '+(done.left===1?'1 file left as it was':nf(done.left)+' files left as they were'):''}</span>`:
    `<span><b>${nf(t.on)}</b> ${t.on===1?'change':'changes'} in <b>${nf(t.fs)}</b> ${t.fs===1?'file':'files'}</span><span>${nf(t.skipped)} skipped, ${rpS(P.blk.length,'file cannot','files cannot')} change</span>`;
  const f=RP.sel?.k==='f'?P.ok[RP.sel.i]:null,b=RP.sel?.k==='b'?P.blk[RP.sel.i]:null;
  let pane=f?rpPane(f,!!done):b?rpLockPane(b,b.lock):'';
  if(done)pane=`<div class="sp-rdone-w"><div class="sp-rdone"><span class="dot">${RP_IC.done}</span><div><b>${done.files?'Replaced '+rpS(done.matches,'match','matches')+' in '+rpS(done.files,'file','files'):'Nothing was replaced'}</b><small>${done.files?'The old text is kept until the next replace or until Nova closes':'The files changed since the review. Search again to see them as they are now'}</small></div><span class="sp"></span>${done.files?`<button class="mini undo" data-undo="1">${RP_IC.undo}${done.kept?'Undo '+rpS(done.kept,'file','files')+' left':'Undo all '+rpS(done.files,'file','files')}</button>`:''}</div></div>`+pane.replace(/^<div class="sp-rph">[\s\S]*?<\/span><\/span><\/div>/,'');
  el.innerHTML=`<div class="sp-rnav"><div class="sp-rl" role="listbox" aria-label="Files to change">${P.ok.map(row).join('')}${P.blk.length?`<div class="sp-rh">${done?'Not changed':'Cannot change'}</div>`+P.blk.map(brow).join(''):''}</div><div class="sp-rsum">${sum}</div></div><div class="sp-rpane">${pane}</div>`;
  const h2=el.querySelector('.sp-rhunks');if(h2)h2.scrollTop=sc;const n2=el.querySelector('.sp-rl');if(n2)n2.scrollTop=nsc;
  if(done){SP.hints.innerHTML='<span><kbd>Esc</kbd>Back to the matches</span>';spStatus(f?esc(rpNameOf(f.path))+': '+(f.st==='done'?nf(rpOn(f))+' of '+nf(f.n)+' replaced':'not changed'):'');}
}
function rpClick(e){
  if(e.target.closest('[data-undo]')){rpUndo();return;}
  const P=RP.plan;if(!P||RP.busy)return;
  const cb=e.target.closest('.sp-cb'),rr=e.target.closest('.sp-rr'),rw=e.target.closest('.sp-rw');
  if(!RP.done&&cb&&rr){const f=P.ok[+rr.dataset.i];if(f){const all=f.on.size===f.lines;f.on=new Set(all?[]:f.rows.filter(r=>r.m).map(r=>r.n));}}
  else if(!RP.done&&cb&&rw){const f=P.ok[RP.sel.i],n=+rw.dataset.n;if(f){if(f.on.has(n))f.on.delete(n);else f.on.add(n);}}
  else if(!RP.done&&e.target.closest('[data-all]')){const f=P.ok[RP.sel.i];if(f){const all=f.on.size===f.lines;f.on=new Set(all?[]:f.rows.filter(r=>r.m).map(r=>r.n));}}
  else if(rr){RP.sel={k:rr.dataset.k,i:+rr.dataset.i};rpDraw(true);rpBar();return;}
  else return;
  rpDropStale();
  rpDraw();rpBar();
}
/* arrows in the search box: the next or previous file of the review */
function rpMove(d){const P=RP.plan;if(!P||!RP.sel)return;const all=[...P.ok.map((_,i)=>({k:'f',i})),...P.blk.map((_,i)=>({k:'b',i}))];
  const at=all.findIndex(x=>x.k===RP.sel.k&&x.i===RP.sel.i),nx=all[clamp(0,at+d,all.length-1)];if(!nx||nx===all[at])return;RP.sel=nx;rpDraw(true);
  SP.rv.querySelector('.sp-rr.sel')?.scrollIntoView({block:'nearest'});}
/* writes the ticked lines (via: mouse or nova); answers counts or an error */
async function rpApply(via){
  if(!RP.on||RP.done||RP.busy||!RP.plan)return{error:'Nothing to apply.'};
  const P=RP.plan;
  /* a file that got unsaved edits in Nova since the review is left alone */
  for(const f of P.ok)if(f.on.size&&rpDirty(f.path)){f.lock='unsaved';f.on=new Set();}
  const moved=P.ok.filter(f=>f.lock);if(moved.length){P.ok=P.ok.filter(f=>!f.lock);P.blk.push(...moved);RP.sel=P.ok.length?{k:'f',i:0}:{k:'b',i:0};}
  const picks=P.ok.filter(f=>f.on.size).map(f=>({path:f.path,lines:[...f.on]}));
  if(!picks.length){rpDraw();rpBar();return{error:'Nothing is ticked in the review.'};}
  const t0=performance.now(),skipped=rpTotals().skipped,my=RP.seq;RP.busy=true;rpBar();
  let a;
  try{a=await rpBackend().apply(P.id,picks);}
  catch(e){const m=String(e?.message||e);if(my===RP.seq){RP.busy=false;RP.err=m;rpBar();}log.warn('replace','apply failed',{ms:Math.round(performance.now()-t0)});return{error:'Nothing was replaced: '+m};}
  /* the review was left while it wrote (a new search): the files are still refreshed and the counts answered */
  const gone=my!==RP.seq;if(!gone)RP.busy=false;
  /* the user's own Apply uses up a pending spoken approval for this review */
  if(NAP.apr&&String(NAP.apr.key).startsWith('replace|'))NAP.apr=null;
  const by=new Map(a.files.map(x=>[FS.norm(x.path),x]));
  for(const f of P.ok){const d=by.get(FS.norm(f.path));f.st=d?d.st:'skip';if(f.st!=='done')f.on=new Set();}
  for(const x of a.files)if(x.st==='done'){SP_TEXT.delete(x.path);fileChanged(x.path);if(REAL)refreshFor(x.path);}
  const left=a.files.filter(x=>x.st!=='done'&&x.st!=='none');
  const res={files:a.written,matches:a.matches,left:left.length,skipped};
  log.info('replace','applied',{via,files:a.written,matches:a.matches,left:left.length,ms:Math.round(performance.now()-t0)});
  if(!gone){RP.done=res;rpDraw();rpBar();}
  /* the user's own Apply on the review a plan step opened finishes that step (part 7698) */
  if(!gone&&via==='mouse')plRpApplied(RP.key,res);
  return{ok:true,...res};
}
/* puts back what the last replace wrote: files changed since are named and left alone; files with unsaved edits in
   Nova are named and skipped (Rust keeps their old text, as for one it could not write, so Undo again puts them back) */
async function rpUndo(){
  if(RP.busy)return{error:'A replace is still running.'};
  const t0=performance.now();RP.busy=true;
  let u;
  try{u=await rpBackend().undo(rpDirtyAll());}catch(e){RP.busy=false;const m='Undo failed: '+String(e?.message||e);toast(m);return{error:m};}
  RP.busy=false;
  for(const x of u.files)if(x.st==='done'){SP_TEXT.delete(x.path);fileChanged(x.path);if(REAL)refreshFor(x.path);}
  const of=st=>u.files.filter(x=>st.includes(x.st)).map(x=>rpNameOf(x.path));
  const unsaved=of(['unsaved']),failed=of(['failed']),left=of(['changed','gone']);
  const names=l=>l.slice(0,3).join(', ')+(l.length>3?' and '+(l.length-3)+' more':'');
  log.info('replace','undone',{files:u.written,left:left.length,unsaved:unsaved.length,failed:failed.length,ms:Math.round(performance.now()-t0)});
  if(u.files.length)toast((u.written?'Undone: '+rpS(u.written,'file is','files are')+' back as '+(u.written===1?'it was.':'they were.'):'Nothing was put back.')+
    (unsaved.length?' Unsaved edits in Nova, not undone yet: '+names(unsaved)+'. Save or close '+(unsaved.length===1?'it':'them')+', then Undo again.':'')+
    (failed.length?' Nova could not write '+names(failed)+'; Undo again to try once more.':'')+
    (left.length?' Changed since, left as they are: '+names(left)+'.':''),4200);
  else toast('Nothing to undo.');
  const kept=unsaved.length+failed.length;
  if(RP.done){if(kept){RP.done.kept=kept;rpDraw();}else rpExit();}
  return{ok:true,written:u.written,left:left.length,unsaved:unsaved.length,failed:failed.length};
}
/* Nova AI's review: the bar filled as asked, the search run to its end, then the review; {} when it is open */
const NOVA_RP_MS=15000;
async function rpStart(o,rep,ctx){
  spBuild();if(SP.open&&SP.mention)spClose(true);
  /* the review is the user's: it stays open through Nova AI's other calls (novaSearchDone) */
  NOVA.spMine=false;
  Object.assign(SP.st,{q:o.q,cs:o.cs,ww:o.ww,rx:o.rx,inc:o.inc,exc:'',scope:o.scope});spSyncFilters();
  SP.rpIn.value=rep;
  if(!SP.open)spOpen('content');else{if(SP.mode!=='content')spMode('content');SP.inp.value=o.q;SP.c.run(true);}
  if(!SP.open)return{error:'The search bar could not open.'};
  const end=performance.now()+novaLeft(ctx,NOVA_RP_MS);
  while(!SP.c.state.done&&SP.open&&!ctx.cancelled&&performance.now()<end)await ckSleep(100);
  if(ctx.cancelled)return novaOff;
  if(!SP.open)return{error:'The search bar was closed.'};
  const s=SP.c.state;
  if(s.err)return{error:'The search could not run: '+s.err};
  if(!s.done)return{error:'The search is still running; ask again once the search bar shows every match.'};
  if(!s.matches)return{answer:{ok:true,said:'No file'+o.where+' has that text, so nothing to replace.'}};
  if(s.capped||s.timedOut)return{error:'Too many matches to replace at once. Narrow it to a project or a folder.'};
  const r=await rpOpen();if(r.error)return r;
  return{};
}
const rpLive=key=>RP.on&&!RP.done&&!RP.busy&&RP.key===key&&SP.open;

