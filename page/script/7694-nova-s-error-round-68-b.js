/* ==================== Nova's error card: read and fill (round 68 B) ====================
   The kind 'error' of Nova's surface (plan docs/superpowers/plans/2026-12-11-nova-surface-slice-4.md, Task 4; spec
   docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Error split card"). Only when the user asks: show
   {kind:'error'} with no args, or only window, reads the last output of the named terminal (else the front one,
   novaTfDef) through tfOutput (the output since the user's last Enter; a full-screen program or no Enter yet refuses with
   novaTfOk's words): the command line first, then its last lines, ER_MAX at most, each cut to ER_LINE characters,
   numbered 1 to N in the order Gemini gets them (the card shows the same numbers, so cause names a line the user sees),
   and answers them wrapped untrusted (novaUntrusted, NOVA_UNTRUSTED_NOTE in said). A second call with explain fills the
   card (only for a read of this talk): the cause line, the explanation and a fix. A file the fix names is read here, on
   the page, never sent to Gemini, and only when it stays inside the terminal's project, has no '..' segment, its base
   name is in the excerpt and it loads as text under ER_FILE_MAX (erFile; ruling F5): then lines line-ER_SRC to
   line+ER_SRC. ER is memory only (no store key; a reload starts empty), so nsInit skips the kind. Everything from the
   terminal, the file or Nova is set as text with dir="auto"; the body is .ns-q, so see_helm names its controls by their
   labels only. Logs error {op, lines}: counts and fixed words only, never output, a path or a window name.
   Task 5 replaces erBody with the split card (and adds Send, data-er="send", which use_helm refuses: NOVA_PRESS_NEVER). */
const ER_MAX=60,ER_LINE=300,ER_SRC=2,ER_FILE_MAX=2e6,ER_EXPLAIN=600,ER_FIX=300;
const ER_NOT='The file is not in this project, so Helm did not open it.';
const ER_UNREAD='Helm could not read that file as text, so it shows no lines from it.';
const ER_NOLINE='That line is not in the file, so Helm shows no lines from it.';
/* x: the error read last, {id, sess, wid, name, cmd, at, lines:[{n, s, e}], badge, cause, explain, fix, src, srcWhy}
   plus top and cwd (the terminal's project and folder at the read, for erFile) */
const ER={x:null,seq:0};
const ER_IC={look:nsSv('<circle cx="7" cy="7" r="4.6"/><path d="M10.5 10.5L14 14M7 4.8v2.6M7 9.3h.01"/>')};
const erCut=(s,n)=>{const c=[...String(s??'')];return c.length>n?c.slice(0,n).join(''):c.join('');};
/* the excerpt of a terminal: {cmd, lines} or null (nothing to take) */
function erExcerpt(t){
  const out=tfOutput(t);if(!out)return null;
  const all=out.text.split('\n');
  const kept=out.fromTop?all.slice(-ER_MAX):[all[0],...all.slice(1).slice(-(ER_MAX-1))];
  const lines=kept.map((s,i)=>{const c=erCut(s,ER_LINE);return{n:i+1,s:c,e:TF_ERR.some(re=>re.test(c))};});
  return{cmd:erCut(out.cmd,ER_LINE),lines};
}
/* the badge from fixed patterns: "N failed" (the largest count above 0), else Error on an error line, else none */
function erBadge(lines){
  let n=0;
  for(const l of lines||[])for(const m of String(l.s).matchAll(/(\d{1,6}) failed/gi))n=Math.max(n,+m[1]);
  if(n>0)return n===1?'1 test failed':n+' tests failed';
  return (lines||[]).some(l=>l.e)?'Error':'';
}
/* does the excerpt name the file? the path as Gemini gave it (slashes made /), or the path inside the project, or the
   base name of at least 3 characters, each as a whole word: not inside a longer name ("a.ts" in "data.ts", ".env" in
   ".environment") */
function erNamed(x,paths,base){
  const said=(x.cmd+'\n'+x.lines.map(l=>l.s).join('\n')).replace(/\\/g,'/').toLowerCase();
  const esc=v=>v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const word=v=>!!v&&new RegExp('(?<![a-z0-9_.])'+esc(v.toLowerCase())+'(?![a-z0-9_]|\\.[a-z0-9])','i').test(said);
  return paths.some(word)||[...base].length>=3&&word(base);
}
/* the cited file's lines, read on the page only (ruling F5). A relative path is tried from the terminal's folder first
   (x.cwd, a monorepo package), then from the project's top (x.top); every try stays inside the project. A refusal never
   fails the call: it sets x.srcWhy */
async function erFile(x,file,line){
  x.src=null;x.srcWhy=null;
  const why=w=>{x.srcWhy=w;return false;};
  const trim=p=>String(p||'').replace(/[\\/]+$/,'');
  const f=String(file??'').trim(),top=trim(x.top),cwd=trim(x.cwd)||top;
  if(!f||!top||f.length>400||!Number.isInteger(line)||line<1||/[\u0000-\u001f<>"|?*]/.test(f))return why(ER_NOT);
  /* a drive, a root, a UNC share or the demo's ~ */
  const abs=/^(?:[a-zA-Z]:|[\\/~])/.test(f);
  /* a ':' anywhere but a drive letter (a stream name, "file.ts:42") is no path in the project */
  if((abs&&/^[a-zA-Z]:/.test(f)?f.slice(2):f).includes(':'))return why(ER_NOT);
  if(f.split(/[\\/]+/).some(s=>s==='..'))return why(ER_NOT);
  const parts=p=>p.split(/[\\/]+/).filter(s=>s&&s!=='.');
  const inTop=p=>FS.norm(p).startsWith(FS.norm(top)+FS.sep);
  const segs=parts(f);
  if(!segs.length)return why(ER_NOT);
  /* the places to try, each {full, rel} (rel: the path inside the project) */
  const tries=[];
  if(abs){
    if(!inTop(f))return why(ER_NOT);
    const rel=parts(f.slice(top.length+1)),full=top+FS.sep+rel.join(FS.sep);
    /* the path built again must still be the one checked */
    if(!rel.length||FS.norm(full)!==FS.norm(f))return why(ER_NOT);
    tries.push({full,rel});
  }else for(const base of new Set([cwd,top])){
    if(base!==top&&!inTop(base))continue;
    const rel=[...(base===top?[]:parts(base.slice(top.length+1))),...segs],full=top+FS.sep+rel.join(FS.sep);
    if(inTop(full))tries.push({full,rel});
  }
  if(!tries.length)return why(ER_NOT);
  /* the excerpt must name the file */
  if(!erNamed(x,[segs.join('/'),...tries.map(t=>t.rel.join('/'))],segs[segs.length-1]))return why(ER_NOT);
  let r=null,at=null;
  for(const t of tries){try{r=await FS.load(t.full);at=t;break;}catch{}}
  if(!at)return why(ER_UNREAD);
  if(r?.kind!=='text'||typeof r.text!=='string'||r.text.length>ER_FILE_MAX)return why(ER_UNREAD);
  const ls=r.text.split(/\r?\n/);
  if(line>ls.length)return why(ER_NOLINE);
  const out=[];
  for(let n=Math.max(1,line-ER_SRC);n<=Math.min(ls.length,line+ER_SRC);n++)out.push({n,s:erCut(ls[n-1],ER_LINE)});
  x.src={file:at.rel.join('/'),at:line,lines:out};
  return true;
}
/* the text Copy and Send use: the command, the numbered lines, the explanation and (withFix) the fix */
function erText(withFix){
  const x=ER.x;if(!x)return '';
  let s='Command: '+x.cmd+'\n'+x.lines.map(l=>l.n+'| '+l.s).join('\n');
  if(x.explain)s+='\n\n'+x.explain;
  if(withFix&&x.fix)s+='\n\nSuggested fix'+(x.fix.file?' in '+x.fix.file+(x.fix.line?':'+x.fix.line:''):'')+':\n- '+x.fix.minus+'\n+ '+x.fix.plus;
  return s;
}
const erRefused=r=>{log.info('nova','error',{op:'refused'});return r;};

/* ---- what Nova does (show error): a read without explain, a fill with it ---- */
async function erAct(a,ctx){
  a=a||{};
  if(a.explain==null){
    const w=novaWins(a.window,false,novaTfDef());
    if(w.error)return erRefused(w);
    const t=w.ts[0],bad=novaTfOk(t);
    if(bad)return erRefused(bad);
    const ex=erExcerpt(t);
    if(!ex)return erRefused({error:'There is no output to take from '+novaWinsSay([t])+': it counts from the last Enter there, and not while a full-screen program is up.'});
    const N=ex.lines.length;
    ER.x={id:'e'+(++ER.seq),sess:NOVA.sess,wid:t.wid,name:novaWinName(t)||'terminal',cmd:ex.cmd,at:nsClock(),lines:ex.lines,
      badge:erBadge(ex.lines),cause:null,explain:'',fix:null,src:null,srcWhy:null,top:projOf(t.cwd)?.top||t.cwd||'',cwd:t.cwd||''};
    log.info('nova','error',{op:'read',lines:N});
    const plan=novaUntrusted('Command: '+ex.cmd+'\n'+ex.lines.map(l=>l.n+'| '+l.s).join('\n'),'terminal');
    /* planMax: novaResult keeps the whole excerpt (its usual cap is 1,600) */
    return{ok:true,said:'Read '+N+' lines from '+novaWinsSay([t])+'. '+NOVA_UNTRUSTED_NOTE+' Now call show error again with explain and cause.',plan,planMax:plan.length};
  }
  const x=ER.x;
  if(!x||x.sess!==NOVA.sess&&!ctx?.demo)return erRefused({error:'Read it first: call show error with no explanation.'});
  const explain=erCut(String(a.explain).trim(),ER_EXPLAIN);
  if(!explain)return erRefused({error:'error: explain is needed.'});
  if((a.fix_minus==null)!==(a.fix_plus==null))return erRefused({error:'error: fix_minus and fix_plus go together.'});
  const N=x.lines.length;
  if(a.cause!=null&&!(Number.isInteger(a.cause)&&a.cause>=1&&a.cause<=N))return erRefused({error:'error: cause must be one of the lines read, 1 to '+N+'.'});
  const file=a.file!=null?erCut(String(a.file).trim(),400):'',line=Number.isInteger(a.line)?a.line:null;
  x.explain=explain;x.cause=a.cause??null;
  x.fix=a.fix_minus!=null?{minus:erCut(a.fix_minus,ER_FIX),plus:erCut(a.fix_plus,ER_FIX),file:file||null,line}:null;
  x.src=null;x.srcWhy=null;
  if(file&&line)await erFile(x,file,line);
  log.info('nova','error',{op:'filled',lines:N});
  return{ok:true,said:'On the card.'};
}

/* ---- the card (plain until Task 5's split card) ---- */
const erEl=(tag,cls,text,dir)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;if(dir)e.setAttribute('dir','auto');return e;};
function erBody(b){
  b.classList.add('ns-q');
  const x=ER.x;
  if(!x){b.replaceChildren(erEl('p','er-none','No error read yet.'));return;}
  const head=erEl('div','er-cmd');
  head.append(erEl('span','er-ct',x.cmd?'$ '+x.cmd:'The last output',true));
  if(x.badge)head.append(erEl('span','er-badge',x.badge));
  const ol=erEl('ol','er-lines');
  for(const l of x.lines){
    const li=erEl('li',(l.e?'e':'')+(l.n===x.cause?' cause':''));li.dataset.n=String(l.n);
    li.append(erEl('span','er-n',String(l.n)),erEl('span','er-s',l.s,true));
    ol.append(li);
  }
  const parts=[head,ol];
  if(x.src){
    const sec=erEl('div','er-src');
    sec.append(erEl('div','er-sf',x.src.file+':'+x.src.at,true));
    const sl=erEl('ol','er-code');
    for(const l of x.src.lines){const li=erEl('li',l.n===x.src.at?'at':'');li.dataset.n=String(l.n);li.append(erEl('span','er-n',String(l.n)),erEl('span','er-s',l.s,true));sl.append(li);}
    sec.append(sl);parts.push(sec);
  }else if(x.srcWhy)parts.push(erEl('p','er-why',x.srcWhy));
  parts.push(erEl('p','er-ex',x.explain||'Nova is reading the lines.',true));
  if(x.fix){
    const fx=erEl('div','er-fix');
    if(x.fix.file)fx.append(erEl('div','er-ff',x.fix.file+(x.fix.line?':'+x.fix.line:''),true));
    fx.append(erEl('div','er-minus','- '+x.fix.minus,true),erEl('div','er-plus','+ '+x.fix.plus,true));
    parts.push(fx);
  }
  b.replaceChildren(...parts);
}

nsReg('error',{title:"What's this error",icon:ER_IC.look,color:'var(--red)',w:660,
  has:()=>!!ER.x,label:()=>'Error',tip:()=>ER.x?'Error in '+ER.x.name:'Error',
  meta:()=>ER.x?ER.x.name+' · '+timeHm(ER.x.at):'',body:b=>erBody(b),
  line:'explain an error in a terminal, only when the user asks. First call with no args, or window (a name, id or number), to read its last output; then again with explain, cause (the line number), and fix_minus, fix_plus, file, line when there is a fix',
  params:{type:'object',properties:{window:{type:'string'},explain:{type:'string'},cause:{type:'integer',minimum:1,maximum:60},fix_minus:{type:'string'},fix_plus:{type:'string'},file:{type:'string'},line:{type:'integer',minimum:1}}},
  act:(a,ctx)=>erAct(a,ctx),nd:()=>'Error card'});
