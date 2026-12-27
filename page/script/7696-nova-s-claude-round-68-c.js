/* ==================== Nova AI's What Claude did: read and fill (round 68 C) ====================
   The kind 'claude' of Nova AI's surface (plan docs/superpowers/plans/2026-12-11-nova-surface-slice-4.md, Task 7; spec
   docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md; mockups/round68/c-look-picture.html's cdBody, the
   user's pick). Only when the user asks: show {kind:'claude'} with no summary reads the last turn of a Claude window's
   session (the named one, else the front Claude window, else the newest) through Rust's claude_last_turn
   (claudeLastTurn: the typed prompt, Claude's own words, tool counts, the edited paths, test counts; never tool inputs
   or results, ruling F12) and answers the prompt, the words, the tool counts and the test counts wrapped untrusted
   (novaUntrusted, NOVA_UNTRUSTED_NOTE in said). The paths stay on the page: those inside the window's project
   (projOf(t.cwd)?.top, else t.cwd), CD_FILES at most, get git's counts from one git diff --numstat HEAD (cdNumstat;
   ruling F11: a path git does not list reads "no change now"); a chip opens its diff (cdDiff, read on its first open and
   kept while the card lives). File names, counts and diffs never go to Gemini. A second call with summary fills Nova AI's
   words (only for a read of this talk). CD is memory only (no store key; a reload starts empty), so nsInit skips the
   kind. The demo answers NOVA_APP_ONLY for a real call; a demo step (ctx.demo) reads DEMO_CLAUDE (the demo world). The
   body is .ns-q: every control has a fixed aria-label, never a file or window name. Logs claude turn {op, files, chars}:
   counts and fixed words only. A read belongs to its talk (NOVA.sess) and is the newest (CD.reads): a talk that changed
   or a newer read while it waited drops it. Paths go to git as ':(literal)<rel>' (no pathspec magic). The diff opens with the mockup's grid-rows spring (style 276), the classes changed in
   place so it runs; reduced motion: at once. */
const CD_FILES=40,CD_DIFF=60,CD_LINE=300,CD_SUMMARY=500;
/* x: {id, sess, wid, name, top, from, to, said, tools, tests, files:[{rel, a, d, bin, none, diff?}], summary};
   open: the index of the chip whose diff is open */
const CD={x:null,open:null,seq:0,reads:0};
/* the Claude mark the pad's Send uses */
const CLAUDE_IC=PAD_IC.cli;
const CD_IC={open:nsSv('<path d="M6 3.5H3.5v9h9V10M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/>')};
const cdLog=(op,files,chars)=>log.info('nova','claude turn',{op,files:files|0,chars:chars|0});

/* a path as git takes it literally: no pathspec magic (":(top)", "*", "?") from a transcript's path; never
   --literal-pathspecs, which Ship's git refusals do not allow */
const cdLit=rel=>':(literal)'+rel;
/* git's counts for rels (paths inside top, with /): {rel: {a, d, bin}}; null when git failed */
async function cdNumstat(top,files){
  if(!files.length)return{};
  let r;
  try{r=await desktop.nova.gitRun(top,['-c','core.quotepath=false','diff','--numstat','HEAD','--',...files.map(cdLit)],8000);}catch{return null;}
  if(r?.code!==0)return null;
  const out={};
  for(const l of String(r.stdout||'').split(/\r?\n/)){
    const m=/^(-|\d+)\t(-|\d+)\t(.+)$/.exec(l);if(!m)continue;
    const bin=m[1]==='-'||m[2]==='-';
    out[m[3]]={a:bin?0:+m[1],d:bin?0:+m[2],bin};
  }
  return out;
}
/* the diff of one file against HEAD: its hunk lines only, [k, text], CD_DIFF at most, each cut to CD_LINE */
async function cdDiff(top,rel){
  let r;
  try{r=await desktop.nova.gitRun(top,['-c','core.quotepath=false','diff','HEAD','--',cdLit(rel)],8000);}catch{return[];}
  if(r?.code!==0)return[];
  const rows=[];let inHunk=false;
  for(const l of String(r.stdout||'').split(/\r?\n/)){
    if(l.startsWith('@@')){inHunk=true;continue;}
    if(!inHunk||!l||!/^[ +-]/.test(l))continue;
    rows.push([l[0],erCut(l.slice(1),CD_LINE)]);
    if(rows.length>=CD_DIFF)break;
  }
  return rows;
}
/* the turn's paths made relative to the project (with /), inside it only, no '..', each once, CD_FILES at most */
function cdRels(paths,top){
  const T=String(top||'').replace(/[\\/]+$/,'');if(!T)return[];
  const nt=FS.norm(T)+FS.sep,out=[];
  for(const p of paths||[]){
    const s=String(p||'');
    if(!FS.norm(s).startsWith(nt))continue;
    const segs=s.slice(T.length+1).split(/[\\/]+/).filter(x=>x&&x!=='.');
    if(!segs.length||segs.includes('..'))continue;
    const rel=segs.join('/');
    if(!out.includes(rel))out.push(rel);
    if(out.length>=CD_FILES)break;
  }
  return out;
}
/* the Claude window a read is for: the front one, else the newest */
const cdDef=()=>{if(hkLive(front)&&front.kind==='agent')return[front];const a=tiles.filter(o=>o.kind==='agent'&&hkLive(o));return a.length?[a[a.length-1]]:null;};
const CD_ERR=n=>({error:'Nova found no finished turn for Claude in '+n+'.'});

/* read t's last turn into CD.x; the tool's answer */
const CD_STALE={error:'That talk ended, so Nova dropped the read.'},CD_NEWER={error:'A newer read of Claude took its place.'};
async function cdRead(t,ctx){
  const name=ckName(t)||'Claude';
  /* a read belongs to its talk and is the newest: after each wait, a changed talk or a newer read drops it */
  const sess=NOVA.sess,my=++CD.reads;
  const stale=()=>NOVA.sess!==sess?CD_STALE:CD.reads!==my?CD_NEWER:null;
  let turn;
  if(ctx?.demo&&!IN_TAURI){
    if(typeof DEMO_CLAUDE==='undefined')return{error:NOVA_APP_ONLY};
    turn=DEMO_CLAUDE;
  }else{
    if(!t.sid)return{error:'Claude in '+name+' has no turn Nova can read yet.'};
    try{turn=await desktop.nova.claudeLastTurn(t.sid);}
    catch(e){const m=String(e?.message||e);
      if(m==='ENOID')return{error:'Claude in '+name+' has no turn Nova can read yet.'};
      return stale()||CD_ERR(name);}
  }
  if(stale())return stale();
  if(!turn)return CD_ERR(name);
  const top=projOf(t.cwd)?.top||t.cwd||'';
  let files;
  if(turn.demoFiles)files=turn.demoFiles.slice(0,CD_FILES).map(f=>({...f}));
  else{
    const rels=cdRels(turn.files,top);
    const ns=IN_TAURI&&rels.length?await cdNumstat(top,rels):{};
    if(stale())return stale();
    /* git failed (no HEAD, not a repo): the counts stay unknown (a:null); none only when git answered without the path */
    files=rels.map(rel=>{const n=ns?.[rel];return n?{rel,a:n.a,d:n.d,bin:n.bin,none:false}:ns?{rel,a:0,d:0,bin:false,none:true}:{rel,a:null,d:null,bin:false,none:false};});
  }
  const said=String(turn.said||''),prompt=String(turn.prompt||'');
  const tools=(turn.tools||[]).map(([k,n])=>[String(k),n|0]);
  const tests=turn.tests&&Number.isFinite(+turn.tests.passed)?{passed:+turn.tests.passed|0,failed:+turn.tests.failed|0}:null;
  CD.x={id:'c'+(++CD.seq),sess,wid:t.wid,name,top,from:String(turn.from||''),to:String(turn.to||''),said,tools,tests,files,summary:''};
  CD.open=null;
  cdLog('read',files.length,[...said].length);
  const parts=['You asked: '+prompt,'Claude said: '+said];
  if(tools.length)parts.push('Tools: '+tools.map(([k,n])=>k+' '+n).join(', '));
  if(tests)parts.push('Tests: '+tests.passed+' passed, '+tests.failed+' failed');
  const plan=novaUntrusted(parts.join('\n'),'transcript');
  /* planMax: novaResult keeps the whole turn (its usual cap is 1,600; Claude's words go to 3,000) */
  return{ok:true,said:'Read the last turn of Claude in '+name+'. '+NOVA_UNTRUSTED_NOTE+' Now call show claude again with summary.',plan,planMax:plan.length};
}

/* ---- what Nova AI does (show claude): a read without summary, a fill with it ---- */
async function cdAct(a,ctx){
  a=a||{};
  if(a.summary==null){
    if(!IN_TAURI&&!ctx?.demo)return{error:NOVA_APP_ONLY};
    /* the demo's scripted step: its Claude window in DEMO_CLAUDE's project when one is open, else the invented one */
    if(!IN_TAURI&&typeof DEMO_CLAUDE!=='undefined'){
      const D=DEMO_CLAUDE;
      return cdRead(tiles.find(o=>o.kind==='agent'&&hkLive(o)&&ckName(o)===D.name)||{kind:'agent',wid:null,cwd:D.top},ctx);
    }
    const w=novaWins(a.window,false,cdDef());
    if(w.error)return w;
    const t=w.ts[0];
    if(t.kind!=='agent')return{error:novaWinsSay([t])+' is not a Claude window.'};
    return cdRead(t,ctx);
  }
  const x=CD.x;
  if(!x||x.sess!==NOVA.sess&&!ctx?.demo)return{error:'Read it first: call show claude with no summary.'};
  const s=erCut(String(a.summary).trim(),CD_SUMMARY);
  if(!s)return{error:'claude: summary is needed.'};
  x.summary=s;
  cdLog('filled',x.files.length,[...s].length);
  return{ok:true,said:'On the card.'};
}

/* ---- the card (round 68 C, mockups/round68/c-look-picture.html's cdBody; style part 276) ---- */
const cdHm=v=>{const ms=Date.parse(v);return Number.isFinite(ms)?timeHm(ms):'';};
const cdSum=x=>x.files.reduce((s,f)=>({a:s.a+(f.a|0),d:s.d+(f.d|0)}),{a:0,d:0});
/* the text Copy uses: the summary, then one line per file */
function cdText(){
  const x=CD.x;if(!x)return '';
  /* as the chip shows it (the mockup's chip leaves out -0); unknown counts: the path only */
  const ls=x.files.map(f=>f.none?f.rel+' no change now':f.bin?f.rel+' binary':f.a==null?f.rel:f.rel+' +'+f.a+(f.d?' -'+f.d:''));
  return [x.summary,...ls].filter(Boolean).join('\n');
}
/* the open diff's inside: the path, then its rows */
function cdFill(xi,f){
  if(!f){xi.replaceChildren();return;}
  const p=erEl('div','ns-cd-p',f.rel,true);
  xi.replaceChildren(p,f.diff?.length?nsDiff(f.diff):erEl('p','ns-lb-why','No lines to show.'));
}
/* a chip's click: open its diff (read on its first open), or close it; classes change in place so the spring runs */
async function cdToggle(b,i){
  const x=CD.x;if(!x)return;
  const f=x.files[i];if(!f)return;
  const close=CD.open===i;
  if(!close&&!f.diff){
    /* one git diff per file: a click while it is read does nothing */
    if(f.reading)return;
    if(IN_TAURI){f.reading=true;try{f.diff=await cdDiff(x.top,f.rel);}finally{f.reading=false;}cdLog('diff',1,f.diff.reduce((s,r)=>s+[...r[1]].length,0));}
    else f.diff=[];
    if(CD.x!==x)return;
  }
  CD.open=close?null:i;
  const box=b.querySelector('.ns-cd-x'),xi=b.querySelector('.ns-cd-xi');
  b.querySelectorAll('.ns-cd-f').forEach((c,k)=>{const on=k===CD.open;c.classList.toggle('on',on);c.setAttribute('aria-expanded',String(on));});
  if(!close)cdFill(xi,f);
  box?.classList.toggle('on',!close);
}
function cdJump(){
  const x=CD.x;if(!x)return;
  const t=tiles.find(o=>o.wid===x.wid&&hkLive(o));
  if(!t){toast('That window is closed.');return;}
  ckFocus(t);hkShow(t);ping(t);
  cdLog('jumped',x.files.length,0);
}
const CD_WIRED=new WeakSet();
function cdWire(b){
  if(CD_WIRED.has(b))return;CD_WIRED.add(b);
  b.addEventListener('click',e=>{
    const btn=e.target.closest('[data-cd]');if(!btn||!b.contains(btn)||!CD.x)return;
    const k=btn.dataset.cd;
    if(k==='f'){cdToggle(b,+btn.dataset.i).catch(()=>{});return;}
    if(k==='jump'){cdJump();return;}
    if(k==='copy'){
      const x=CD.x,text=cdText();if(!text)return;
      (async()=>{if(!navigator.clipboard)throw new Error('no clipboard');await navigator.clipboard.writeText(text);})().then(()=>{
        cdLog('copied',x.files.length,[...text].length);
        if(btn.isConnected)erCopied(btn,'Copy');
      },()=>toast('Copy was blocked',4000));
    }
  });
}
function cdBody(b){
  b.classList.add('ns-q');cdWire(b);
  const x=CD.x;
  if(!x){b.replaceChildren(erEl('p','ns-lb-why','No turn read yet.'));return;}
  const had=b.contains(document.activeElement)?document.activeElement:null,hadK=had?.dataset?.cd,hadI=had?.dataset?.i;
  const cd=erEl('div','ns-cd');
  /* the source row: Claude in <name>, last turn, HH:MM to HH:MM */
  const f0=cdHm(x.from),t0=cdHm(x.to);
  cd.append(nsLkTop({win:'Claude in '+x.name,wc:'var(--claude)',cmd:'last turn'+(f0&&t0?', '+f0+' to '+t0:'')}));
  const nv=nsNovaSaid(erEl('div',''),x.summary||'Nova AI is reading the turn.');
  if(!x.summary)nv.classList.add('wait');
  cd.append(nv);
  if(x.tests){
    const {passed:P,failed:F}=x.tests,row=erEl('div','ns-cd-t'),bar=erEl('span','ns-cd-tb');bar.setAttribute('aria-hidden','true');
    if(P){const i=erEl('i','');i.style.flex=String(P);bar.append(i);}
    if(F){const i=erEl('i','bad');i.style.flex=String(F);bar.append(i);}
    const s=erEl('span','');s.append(erEl('b','g',P+' passed'),' · ',erEl('b','r',F+' failed'));
    row.append(bar,s);cd.append(row);
  }
  const {a:A,d:D}=cdSum(x),n=x.files.length;
  const h=erEl('div','ns-lb-h ns-cd-h');h.append('Files changed',erEl('span','',n+(n===1?' file':' files')+', +'+A+' -'+D));
  cd.append(h);
  const fs=erEl('div','ns-cd-fs');
  x.files.forEach((f,i)=>{
    const c=erEl('button','ns-cd-f'+(CD.open===i?' on':'')+(f.none?' none':''));c.type='button';c.dataset.cd='f';c.dataset.i=String(i);
    c.setAttribute('aria-expanded',String(CD.open===i));c.setAttribute('aria-label','Changed file '+(i+1));
    c.append(erEl('bdi','',f.rel.split('/').pop(),true));
    if(f.none)c.append(erEl('b','n','no change now'));
    else if(f.bin)c.append(erEl('b','n','binary'));
    /* unknown counts (git failed): the name only */
    else if(f.a!=null){c.append(erEl('b','a','+'+f.a));if(f.d)c.append(erEl('b','d','-'+f.d));}
    fs.append(c);
  });
  cd.append(fs);
  const o=CD.open!=null?x.files[CD.open]:null;
  const xb=erEl('div','ns-cd-x'+(o?' on':'')),xi=erEl('div','ns-cd-xi');xb.append(xi);
  if(o)cdFill(xi,o);
  cd.append(xb);
  const ft=erEl('div','ns-lk-ft');
  const jb=erEl('button','ns-lk-b');jb.type='button';jb.dataset.cd='jump';jb.setAttribute('aria-label','Jump to the window');jb.innerHTML=CD_IC.open;jb.append(erEl('span','','Jump to '+x.name,true));
  const cp=erEl('button','ns-lk-b');cp.type='button';cp.dataset.cd='copy';cp.setAttribute('aria-label','Copy');cp.innerHTML=ER_BI.copy;cp.append(erEl('span','','Copy'));
  ft.append(jb,cp,erEl('span','ns-lk-priv','From the transcript, read on request'));
  cd.append(ft);
  b.replaceChildren(cd);
  if(hadK)b.querySelector(hadK==='f'?`[data-cd="f"][data-i="${hadI}"]`:`[data-cd="${hadK}"]`)?.focus({preventScroll:true});
}

nsReg('claude',{title:'What Claude did',icon:CLAUDE_IC,color:'var(--claude)',w:400,
  has:()=>!!CD.x,label:()=>'Claude',tip:()=>CD.x?'What Claude did in '+CD.x.name+': '+CD.x.files.length+(CD.x.files.length===1?' file':' files'):'What Claude did',
  meta:()=>CD.x?CD.x.name+' · last turn':'',body:b=>cdBody(b),
  line:'what Claude did in its last turn, only when the user asks. First window (a name, id or number) to read it; then again with summary (two or three sentences)',
  params:{type:'object',properties:{window:{type:'string'},summary:{type:'string'}}},
  act:(a,ctx)=>cdAct(a,ctx),nd:()=>'What Claude did'});
