/* ==================== Nova AI's error card: read and fill (round 68 B) ====================
   The kind 'error' of Nova AI's surface (plan docs/superpowers/plans/2026-12-11-nova-surface-slice-4.md, Task 4; spec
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
   terminal, the file or Nova AI is set as text with dir="auto"; the body is .ns-q, so see_app names its controls by their
   labels only. Logs error {op, lines}: counts and fixed words only, never output, a path or a window name.
   The card is round 68 B's split card (Task 5): the command row (nsLkTop), the excerpt and the cited lines on the left
   with the gold pointer between their cause lines (erPtr), Nova AI's words (nsNovaSaid) and the fix (nsDiff) on the right,
   and Send to Claude (erSend: tfSend with a src, so the paste goes as terminal Send's does, never with Enter; only the
   user's click, data-er="send", which use_app refuses: NOVA_PRESS_NEVER) and Copy. The pointer is measured when the
   left column is first laid out and when it changes size (one ResizeObserver, each column observed once: ER_SEEN),
   never per frame or per output chunk. Logs error {op, lines} also for sent and copied. The demo's scripted step
   (ctx.demo) reads DEMO_ERROR (the demo world) in place of a terminal; a real call in the demo reads a demo terminal. */
const ER_MAX=60,ER_LINE=300,ER_SRC=2,ER_FILE_MAX=2e6,ER_EXPLAIN=600,ER_FIX=300;
const ER_NOT='The file is not in this project, so Nova did not open it.';
const ER_UNREAD='Nova could not read that file as text, so it shows no lines from it.';
const ER_NOLINE='That line is not in the file, so Nova shows no lines from it.';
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
/* the fix's place as the card shows it: file:line, the file alone, or nothing */
const erFixAt=f=>f?.file?f.file+(f.line?':'+f.line:''):'';
/* the text Copy and Send use: a fixed head (the user checks it before sending; ruling F6), the command, the excerpt's
   lines, the explanation and (withFix) the fix */
function erText(withFix){
  const x=ER.x;if(!x)return '';
  let s="Nova: an error in "+x.name+" and Nova AI's suggestion. Check it before you send.\nOutput of "+(x.cmd||'the last command')+':\n'+x.lines.map(l=>l.s).join('\n');
  if(x.explain)s+='\n\n'+x.explain;
  if(withFix&&x.fix){const at=erFixAt(x.fix);s+='\n\nSuggested fix'+(at?' ('+at+')':'')+':\n- '+x.fix.minus+'\n+ '+x.fix.plus;}
  return s;
}
/* why: a fixed word for the card's Send and Copy (closed, gone, prompt, claude, busy, sent, clipboard), never text */
const erRefused=(r,why)=>{log.info('nova','error',why?{op:'refused',why}:{op:'refused'});return r;};

/* ---- what Nova AI does (show error): a read without explain, a fill with it ---- */
/* a read into ER.x: ex the excerpt, o where it came from {wid, name, top, cwd, sh, shc, wc}, say the window in words */
function erTake(ex,o,say){
  const N=ex.lines.length;
  ER.x={id:'e'+(++ER.seq),sess:NOVA.sess,wid:o.wid,name:o.name,cmd:ex.cmd,at:nsClock(),lines:ex.lines,
    badge:erBadge(ex.lines),cause:null,explain:'',fix:null,src:null,srcWhy:null,top:o.top,cwd:o.cwd,
    sh:o.sh,shc:o.shc,wc:o.wc,sent:false};
  log.info('nova','error',{op:'read',lines:N});
  const plan=novaUntrusted('Command: '+ex.cmd+'\n'+ex.lines.map(l=>l.n+'| '+l.s).join('\n'),'terminal');
  /* planMax: novaResult keeps the whole excerpt (its usual cap is 1,600) */
  return{ok:true,said:'Read '+N+' lines from '+say+'. '+NOVA_UNTRUSTED_NOTE+' Now call show error again with explain and cause.',plan,planMax:plan.length};
}
async function erAct(a,ctx){
  a=a||{};
  if(a.explain==null){
    /* the demo's scripted step reads the invented excerpt (DEMO_ERROR, the demo world); a real call reads a terminal */
    if(ctx?.demo&&!IN_TAURI&&typeof DEMO_ERROR!=='undefined'){
      const D=DEMO_ERROR,lines=D.lines.slice(-ER_MAX).map((s,i)=>{const c=erCut(s,ER_LINE);return{n:i+1,s:c,e:TF_ERR.some(re=>re.test(c))};});
      return erTake({cmd:erCut(D.cmd,ER_LINE),lines},{wid:null,name:D.name,top:D.top,cwd:D.top,sh:D.sh,shc:shellColor({id:D.sh}),wc:'var(--blue)'},D.name);
    }
    const w=novaWins(a.window,false,novaTfDef());
    if(w.error)return erRefused(w);
    const t=w.ts[0],bad=novaTfOk(t);
    if(bad)return erRefused(bad);
    const ex=erExcerpt(t);
    if(!ex)return erRefused({error:'There is no output to take from '+novaWinsSay([t])+': it counts from the last Enter there, and not while a full-screen program is up.'});
    return erTake(ex,{wid:t.wid,name:novaWinName(t)||'terminal',top:projOf(t.cwd)?.top||t.cwd||'',cwd:t.cwd||'',
      sh:shellBase(t.shellId)||'',shc:shellColor({id:t.shellId}),wc:t.color||'var(--blue)'},novaWinsSay([t]));
  }
  const x=ER.x;
  if(!x||x.sess!==NOVA.sess&&!ctx?.demo)return erRefused({error:'Read it first: call show error with no explanation.'});
  const explain=erCut(String(a.explain).trim(),ER_EXPLAIN);
  if(!explain)return erRefused({error:'error: explain is needed.'});
  if((a.fix_minus==null)!==(a.fix_plus==null))return erRefused({error:'error: fix_minus and fix_plus go together.'});
  const N=x.lines.length;
  if(a.cause!=null&&!(Number.isInteger(a.cause)&&a.cause>=1&&a.cause<=N))return erRefused({error:'error: cause must be one of the lines read, 1 to '+N+'.'});
  const file=a.file!=null?erCut(String(a.file).trim(),400):'',line=Number.isInteger(a.line)?a.line:null;
  x.explain=explain;x.cause=a.cause??null;x.sent=false;
  x.fix=a.fix_minus!=null?{minus:erCut(a.fix_minus,ER_FIX),plus:erCut(a.fix_plus,ER_FIX),file:file||null,line}:null;
  x.src=null;x.srcWhy=null;
  if(file&&line)await erFile(x,file,line);
  log.info('nova','error',{op:'filled',lines:N});
  return{ok:true,said:'On the card.'};
}

/* ---- the split card (round 68 B, mockups/round68/b-look-split.html; style part 272) ---- */
const erEl=(tag,cls,text,dir)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;if(dir)e.setAttribute('dir','auto');return e;};
/* the mockup's icons: Nova AI's mic, Send's prompt arrow, Copy, the tick after it */
const ER_BI={mic:nsSv('<rect x="6" y="2" width="4" height="7.5" rx="2"/><path d="M3.8 8a4.2 4.2 0 0 0 8.4 0M8 12.2V14"/>'),
  cli:nsSv('<path d="M2.5 8h8M7.5 4.5L11 8l-3.5 3.5M13.5 3v10"/>'),
  copy:nsSv('<rect x="5.5" y="5.5" width="8" height="8" rx="2"/><path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5"/>'),
  ok:nsSv('<path d="M3.5 8.5l3 3 6-6.5"/>')};
/* the looks family's shared parts (round 68; the error card now, What Claude did later) */
/* the command row: o = {win, wc (the window's color), sh, shc (the shell and its color), cmd, badge, at (HH:MM)} */
function nsLkTop(o){
  const top=erEl('div','ns-lk-top'),src=erEl('span','ns-lk-src');
  const w=erEl('span','ns-lk-win',o.win||'',true);w.style.setProperty('--wc',o.wc||'var(--blue)');src.append(w);
  if(o.sh){const sh=erEl('span','ns-lk-sh',o.sh);if(o.shc)sh.style.setProperty('--shc',o.shc);src.append(sh);}
  if(o.cmd)src.append(erEl('code','',o.cmd,true));
  if(o.badge)src.append(erEl('span','ns-lk-bad',o.badge));
  top.append(src);
  if(o.at)top.append(erEl('span','ns-lk-tm',o.at));
  return top;
}
/* the gold "Nova AI" box in el: her words as text */
function nsNovaSaid(el,text){
  el.classList.add('ns-lk-nv');
  const h=erEl('span','ns-lk-nvh');h.innerHTML=ER_BI.mic;h.append('Nova AI');
  el.replaceChildren(h,erEl('p','',text,true));
  return el;
}
/* a small diff: rows [['-'|'+'|' ', text]] to a pre.ns-diff (text only) */
function nsDiff(rows){
  const pre=erEl('pre','ns-diff');
  for(const [k,t] of rows){const s=erEl('span',k==='-'?'m':k==='+'?'p':'');s.append(erEl('b','',k==='-'||k==='+'?k:' '),erEl('bdi','',String(t??''),true));pre.append(s);}
  return pre;
}

/* ---- the pointer: from the cause line in the excerpt down the left gutter to the cause line in the code. One
   ResizeObserver; each left column is observed once (ER_SEEN), and its first notice comes once it is laid out, so it is
   drawn once per render and again only when the column changes size; a column a repaint took out is let go ---- */
const ER_SEEN=new WeakSet();
let erRO=null;
function erObserve(sec){
  erRO??=new ResizeObserver(es=>{for(const e of es){if(!e.target.isConnected){erRO.unobserve(e.target);continue;}erPtr(e.target);}});
  if(!ER_SEEN.has(sec)){ER_SEEN.add(sec);erRO.observe(sec);}
}
function erPtr(sec){
  if(!sec?.isConnected)return;
  const svg=sec.querySelector('.ns-lb-ptr');if(!svg)return;
  const a=sec.querySelector('.ns-lb-ex li.c'),b=sec.querySelector('.ns-lb-code li.c');
  svg.style.display=a&&b?'':'none';
  if(!a||!b)return;
  /* the mockup's shape (gutter 14, x0 3, the bend at -7, the dot at 12, the arrow 6 to 10) scaled to the gutter as
     measured (calc(14px*var(--k))) */
  const q=(parseFloat(getComputedStyle(sec).paddingLeft)||14)/14,X=v=>+(v*q).toFixed(2);
  const y1=a.offsetTop+a.offsetHeight/2,y2=b.offsetTop+b.offsetHeight/2,x0=X(3),xm=X(-7),xd=X(12),xa=X(9),xb=X(13),ah=X(3.5);
  svg.setAttribute('width',sec.offsetWidth);svg.setAttribute('height',sec.offsetHeight);
  svg.querySelector('.ns-lb-pl').setAttribute('d',`M${xd} ${y1} H${x0} C${xm} ${y1} ${xm} ${y2} ${x0} ${y2} H${xd}`);
  svg.querySelector('.ns-lb-pa').setAttribute('d',`M${xa} ${y2-ah} L${xb} ${y2} L${xa} ${y2+ah}`);
  const d=svg.querySelector('.ns-lb-pd');d.setAttribute('cx',xd);d.setAttribute('cy',y1);d.setAttribute('r',X(3));
}

/* ---- Send to Claude: the card's text into a Claude window of the terminal's project, as terminal Send pastes (one
   bracketed paste, never Enter, refused while Claude asks, waited for while it works; one Claude: at once; none or
   several: the menu, with "Open Claude in <project> and send"). Only the user's click (data-er="send"). The text is
   read again right before the paste: a new read in the meantime sends nothing ---- */
const ER_CLOSED='The terminal has closed, so nothing was sent';
async function erSend(at){
  const x=ER.x;if(!x)return erRefused(tfNo('Nothing to send: Nova AI has not read an error yet'),'gone');
  /* pasted once: the button is off until the card is read or filled again; nothing is pasted twice */
  if(x.sent)return erRefused({error:'It is already pasted in Claude. Read or fill the card again to send it once more.'},'sent');
  const t=tiles.find(o=>o.wid===x.wid&&o.term);
  if(!t)return erRefused(tfNo(ER_CLOSED),'closed');
  const n=x.lines.length;
  return tfSend(t,at,{text:()=>ER.x===x?erText(true):null,lines:n,head:'Send the error to Claude',
    log:()=>{x.sent=true;log.info('nova','error',{op:'sent',lines:n});nsPaintSoon('error');},
    refused:w=>log.info('nova','error',{op:'refused',why:w})});
}
/* a button's short "Copied" */
function erCopied(btn,label){
  btn.classList.add('ok');btn.innerHTML=ER_BI.ok;btn.append(erEl('span','','Copied'));
  clearTimeout(btn._cpT);btn._cpT=setTimeout(()=>{if(!btn.isConnected)return;btn.classList.remove('ok');btn.innerHTML=ER_BI.copy;btn.append(erEl('span','',label));},1600);
}
/* the card's clicks, once per card body */
const ER_WIRED=new WeakSet();
function erWire(b){
  if(ER_WIRED.has(b))return;ER_WIRED.add(b);
  b.addEventListener('click',e=>{
    const btn=e.target.closest('[data-er]');if(!btn||!b.contains(btn))return;
    const x=ER.x,k=btn.dataset.er;if(!x)return;
    if(k==='send'){if(btn.getAttribute('aria-disabled')!=='true')erSend(btn).catch(()=>{});return;}
    const text=k==='copy'?erText(true):k==='copyfix'?x.fix?.plus:null;if(!text)return;
    /* Copied only once the clipboard took it; refused: terminal Copy's words, a refused line */
    (async()=>{if(!navigator.clipboard)throw new Error('no clipboard');await navigator.clipboard.writeText(text);})().then(()=>{
      log.info('nova','error',{op:'copied',lines:x.lines.length});
      if(btn.isConnected)erCopied(btn,k==='copy'?'Copy':'Copy the fix');
    },()=>{erRefused(null,'clipboard');toast('Copy was blocked',4000);});
  });
}
/* the body is .ns-q (see_app names its controls by their aria-label only): every button has a fixed one */
function erBody(b){
  b.classList.add('ns-q');erWire(b);
  const x=ER.x;
  if(!x){b.replaceChildren(erEl('p','ns-lb-why','No error read yet.'));return;}
  /* the control that had the keys has them again after the repaint */
  const had=b.contains(document.activeElement)?document.activeElement.dataset?.er:null;
  /* a head: its words (own: a file name from Gemini, set apart in its own direction) and the note at its end */
  const head=(t,sp,cls,own)=>{const h=erEl('div','ns-lb-h'+(cls?' '+cls:''));h.append(own?erEl('bdi','',t,true):t);if(sp)h.append(erEl('span','',sp,true));return h;};
  const lk=erEl('div','ns-lk');
  lk.append(nsLkTop({win:x.name,wc:x.wc,sh:x.sh,shc:x.shc,cmd:x.cmd,badge:x.badge,at:timeHm(x.at)}));
  const L=erEl('section','ns-lb-l'),R=erEl('section','ns-lb-r');
  /* left: the excerpt (li.e red, li.c the cause, gold), then the cited file's lines or why there are none */
  L.append(head('Terminal','lines '+x.lines[0].n+' to '+x.lines[x.lines.length-1].n));
  const ol=erEl('ol','ns-lk-ln ns-lb-ex');
  for(const l of x.lines){
    const li=erEl('li',[l.e?'e':'',l.n===x.cause?'c':''].filter(Boolean).join(' '));li.dataset.n=String(l.n);
    li.append(erEl('i','',String(l.n)),erEl('code','',l.s,true));ol.append(li);
  }
  L.append(ol);
  if(x.src){
    L.append(head(x.src.file,'the cause, line '+x.src.at,'ns-lb-h2',true));
    const sl=erEl('ol','ns-lk-ln ns-lb-code');
    for(const l of x.src.lines){const li=erEl('li',l.n===x.src.at?'c':'');li.dataset.n=String(l.n);li.append(erEl('i','',String(l.n)),erEl('code','',l.s,true));sl.append(li);}
    L.append(sl);
    L.insertAdjacentHTML('beforeend','<svg class="ns-lb-ptr" aria-hidden="true"><path class="ns-lb-pl"/><path class="ns-lb-pa"/><circle class="ns-lb-pd" r="3"/></svg>');
  }else if(x.srcWhy)L.append(erEl('p','ns-lb-why',x.srcWhy));
  /* right: Nova AI's words (the sweep while she reads), the fix, Send and Copy, and what was read */
  R.append(head('What happened'));
  const nv=nsNovaSaid(erEl('div',''),x.explain||'Nova AI is reading the lines.');
  if(!x.explain)nv.classList.add('wait');
  R.append(nv);
  if(x.fix){
    R.append(head('Suggested fix',erFixAt(x.fix)));
    const fx=erEl('div','ns-lb-fix');
    const cf=erEl('button','ns-lk-lnk ns-lb-cf');cf.type='button';cf.dataset.er='copyfix';cf.setAttribute('aria-label','Copy the fix');cf.innerHTML=ER_BI.copy;cf.append(erEl('span','','Copy the fix'));
    fx.append(nsDiff([['-',x.fix.minus],['+',x.fix.plus]]),cf);
    R.append(fx);
  }
  const ft=erEl('div','ns-lk-ft');
  const sd=erEl('button','ns-lk-b ns-lk-send'+(x.sent?' sent':''));sd.type='button';sd.dataset.er='send';sd.setAttribute('aria-label',x.sent?'Pasted in Claude':'Send to Claude');
  if(x.sent){sd.setAttribute('aria-disabled','true');sd.dataset.tip='Pasted. Read or fill the card again to send it once more';}
  sd.innerHTML=x.sent?ER_BI.ok:ER_BI.cli;sd.append(erEl('span','',x.sent?'Pasted in Claude':'Send to Claude'));
  const cp=erEl('button','ns-lk-b');cp.type='button';cp.dataset.er='copy';cp.setAttribute('aria-label','Copy');cp.innerHTML=ER_BI.copy;cp.append(erEl('span','','Copy'));
  ft.append(sd,cp);
  const pv=erEl('span','ns-lk-priv','Read on request: only the ');pv.append(erEl('bdi','',x.name,true),' window');pv.dataset.tip='Screen text goes to Google only when you ask';
  R.append(ft,pv);
  const grid=erEl('div','ns-lb');grid.append(L,R);lk.append(grid);
  b.replaceChildren(lk);
  if(had)b.querySelector(`[data-er="${had}"]`)?.focus({preventScroll:true});
  if(x.src)erObserve(L);
}

nsReg('error',{title:"What's this error",icon:ER_IC.look,color:'var(--red)',w:660,
  has:()=>!!ER.x,label:()=>'Error',tip:()=>ER.x?'Error in '+ER.x.name:'Error',
  meta:()=>ER.x?ER.x.name+' · '+timeHm(ER.x.at):'',body:b=>erBody(b),
  line:'explain an error in a terminal, only when the user asks. First call with no args, or window (a name, id or number), to read its last output; then again with explain, cause (the line number), and fix_minus, fix_plus, file, line when there is a fix',
  params:{type:'object',properties:{window:{type:'string'},explain:{type:'string'},cause:{type:'integer',minimum:1,maximum:60},fix_minus:{type:'string'},fix_plus:{type:'string'},file:{type:'string'},line:{type:'integer',minimum:1}}},
  act:(a,ctx)=>erAct(a,ctx),nd:()=>'Error card'});
