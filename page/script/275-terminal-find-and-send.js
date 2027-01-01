/* ==================== terminal find and Send to Claude ==================== */
/* The search add-on is part of Nova (lib/xterm/addon-search.js) but loads on the first find, not at start: one shared
   promise, a <script> by relative path (the app's CSP allows Nova's own files), never from the network. */
let tfLibP=null;
function tfLib(){
  if(window.SearchAddon)return Promise.resolve();
  return tfLibP||(tfLibP=new Promise((ok,fail)=>{
    const s=document.createElement('script');s.src='lib/xterm/addon-search.js';
    s.onload=()=>window.SearchAddon?ok():(tfLibP=null,fail(new Error('search add-on missing')));
    s.onerror=()=>{tfLibP=null;fail(new Error('search add-on failed to load'));};
    document.head.appendChild(s);
  }));
}

/* ---- the last-Enter mark and the output text (Send to Claude, Copy output) ----
   The mark is an xterm marker on the line where the user last pressed Enter at an idle prompt. It moves only while the
   terminal is idle, so an Enter typed into a running program (a dev server's "press Enter to restart") keeps it at the
   command that started the program. A command Nova types itself when it opens a terminal (createTerm's run: Start of a
   dev server, a script) sets it too (own: even while the new shell still prints its banner). Reading happens on
   demand only, never per output chunk. */
const TF_CAP=400;
function tfMark(t,d,own){
  if(!t.term||!d||!d.includes('\r')||t.state==='busy'&&!own||t.state==='dead'||t.term.buffer.active.type==='alternate')return;
  const f=t.tf=t.tf||{};
  try{const m=t.term.registerMarker(0);if(!m)return;f.mark?.dispose();f.mark=m;}catch{}
  if(tfIsOpen(t))tfSync(t);
}
/* the prompt is dropped from the command line: what follows the first '> ' or '$ ' (a redirection later in the
   command stays: "PS C:\x> echo a > b.txt" is "echo a > b.txt") */
function tfCmd(line){
  const is=[line.indexOf('> '),line.indexOf('$ ')].filter(i=>i>=0),i=is.length?Math.min(...is):-1;
  return (i>=0?line.slice(i+2):line).trim();
}
function tfOutput(t){
  const b=t.term?.buffer.active;if(!b||b.type==='alternate')return null;
  const m=t.tf?.mark;if(!m)return null;
  const fromTop=m.isDisposed||m.line<0;
  let start=fromTop?0:m.line;
  while(start>0&&b.getLine(start)?.isWrapped)start--;
  let end=b.length-1;
  while(end>start&&!(b.getLine(end)?.translateToString(true)))end--;
  const logical=[];
  for(let i=start;i<=end;i++){
    const ln=b.getLine(i);if(!ln)continue;
    const next=i<end&&b.getLine(i+1)?.isWrapped;
    const s=ln.translateToString(!next);
    if(ln.isWrapped&&logical.length)logical[logical.length-1]+=s;else logical.push(s);
  }
  if(!logical.length)return null;
  const first=logical[0],rest=logical.slice(1);
  const dropped=Math.max(0,rest.length-TF_CAP),kept=dropped?rest.slice(dropped):rest;
  return{text:[first.trimEnd(),...kept.map(s=>s.trimEnd())].join('\n'),lines:kept.length,dropped,fromTop,cmd:fromTop?'':tfCmd(first)};
}
function tfMessage(out,project){
  const body=(out.dropped?'('+out.dropped+' earlier lines left out)\n':'')+out.text;
  /* the fence is longer than the longest run of backticks in the output, so the output can never close it */
  const fence='`'.repeat(Math.max(3,...(body.match(/`+/g)||[]).map(r=>r.length+1)));
  return 'Output of '+(out.cmd?'`'+out.cmd+'`':'the last command')+' in '+project+':\n'+fence+'\n'+body+'\n'+fence;
}

/* ---- find in a terminal's output (round 63 B: a strip docked at the bottom of the terminal window) ----
   t.tf = {mark (the last Enter, above), el (the strip), addon (xterm's search add-on, loaded on the first find),
   q, cs, re (the field and its two toggles), errs (the error lines' buffer rows)}. Error lines are scanned when the
   strip opens, on a find move and at most once a second while it is open and new output came; never per chunk. */
const TF_ERR=[/\berror\b/i,/ERR!/,/\bfailed\b/i,/Exception\b/,/^Traceback/,/panicked/,/\bfatal\b/i,/\bTS\d{3,5}:/];
const TF_LIMIT=1000;
/* the add-on's decorations take #RRGGBB only: Nova's yellow at about 24% over the tile, and the orange current match */
const TF_LIGHT={matchBackground:'#FFE9A8',matchBorder:'#C99A00',matchOverviewRuler:'#C99A00',
  activeMatchBackground:'#FFB340',activeMatchBorder:'#B86200',activeMatchColorOverviewRuler:'#B86200'};
const TF_DECO={matchBackground:'#4A4219',matchBorder:'#8C7A1E',matchOverviewRuler:'#FFD60A',
  activeMatchBackground:'#FF9F0A',activeMatchBorder:'#FFB340',activeMatchColorOverviewRuler:'#FF9F0A'};
const TF_IC={
  find:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="M10.5 10.5L14 14"/></svg>',
  prev:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg>',
  next:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>',
  err:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.9v3.6M8 11.1h.01"/></svg>',
  send:'<svg viewBox="0 0 16 16" fill="none" stroke="#D97757" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 1.8v12.4M1.8 8h12.4M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8"/></svg>',
  copy:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="2"/><path d="M10.5 3.5V3A1.5 1.5 0 0 0 9 1.5H3.5A1.5 1.5 0 0 0 2 3v5.5A1.5 1.5 0 0 0 3.5 10H4"/></svg>',
  close:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>'};
const tfIsOpen=t=>!!(t?.tf?.el&&!t.tf.el.hidden);
/* the search icon in a terminal's title bar (left of the state dot) */
function tfBarBtn(t){
  const b=document.createElement('button');b.type='button';b.className='tf-bb';b.innerHTML=TF_IC.find;
  b.dataset.key='term.find';b.dataset.tl='Find in the output';hkHint(b);b.setAttribute('aria-label','Find in the output');b.setAttribute('aria-pressed','false');
  b.addEventListener('pointerdown',e=>e.stopPropagation());
  b.addEventListener('click',e=>{e.stopPropagation();if(tfIsOpen(t))tfClose(t);else tfOpen(t);});
  t.el.querySelector('.bar .state').before(b);t.tfBtn=b;
}
/* the strip, built on the first open, kept (hidden) after a close */
function tfBuild(t){
  const f=t.tf=t.tf||{};if(f.el)return f;
  f.q='';f.cs=false;f.re=false;f.errs=[];f.n=0;f.i=-1;
  const el=document.createElement('div');el.className='tf-strip';el.setAttribute('role','search');el.hidden=true;
  el.innerHTML=`<div class="tf-box">${TF_IC.find}<input class="tf-q" placeholder="Find in output" spellcheck="false" autocomplete="off" aria-label="Find in terminal" aria-invalid="false"><span class="tf-cnt" aria-live="polite"></span>`+
    `<button type="button" class="tf-ib tf-tg" data-tf="case" aria-pressed="false" aria-label="Match case"${hkAttrs('tf.case','Match case')}>Aa</button>`+
    `<button type="button" class="tf-ib tf-tg" data-tf="regex" aria-pressed="false" aria-label="Regular expression"${hkAttrs('tf.regex','Regular expression')}>.*</button></div>`+
    `<button type="button" class="tf-ib" data-tf="prev" aria-label="Previous match"${hkAttrs('tf.prev','Previous match')}>${TF_IC.prev}</button>`+
    `<button type="button" class="tf-ib" data-tf="next" aria-label="Next match"${hkAttrs('tf.next','Next match')}>${TF_IC.next}</button>`+
    `<span class="tf-sep"></span>`+
    `<button type="button" class="tf-eb" data-tf="err" data-tip="Jump to the next error line (F8, Shift+F8 back)">${TF_IC.err}<span></span></button>`+
    `<div class="tf-acts">`+
    `<button type="button" class="tf-act tf-claude" data-tf="send" disabled data-tip="Press Enter in this terminal first: Send takes the output since your last Enter">${TF_IC.send}<span>Send output to Claude</span></button>`+
    `<button type="button" class="tf-act tf-ghost" data-tf="copy" disabled data-tip="Press Enter in this terminal first: Copy takes the output since your last Enter">${TF_IC.copy}<span>Copy output</span></button>`+
    `<button type="button" class="tf-ib" data-tf="close" aria-label="Close find"${hkAttrs('tf.close','Close')}>${TF_IC.close}</button></div>`;
  t.body.querySelector(':scope>.term').after(el);f.el=el;f.inp=el.querySelector('.tf-q');f.cnt=el.querySelector('.tf-cnt');
  /* the error ticks: a thin layer over the terminal's own scrollbar */
  const tk=document.createElement('div');tk.className='tf-ticks';tk.hidden=true;t.body.querySelector(':scope>.term').appendChild(tk);f.tk=tk;
  tk.addEventListener('pointerdown',e=>e.stopPropagation());
  tk.addEventListener('click',e=>{const i=e.target.closest('i');if(!i)return;e.stopPropagation();tfErrTo(t,+i.dataset.k);});
  /* typing finds from the bottom (the newest output first); a log line once the typing rests (counts only) */
  f.inp.addEventListener('input',()=>{f.q=f.inp.value;const t0=performance.now();tfRun(t,-1,true);
    clearTimeout(f.logT);const ms=Math.round(performance.now()-t0);f.logT=setTimeout(()=>{if(f.q)log.info('term','find',{matches:f.n,ms});},800);});
  /* keys: term.send term.copy-output (the strip's two buttons) */
  el.addEventListener('click',e=>{const b=e.target.closest('[data-tf]');if(!b||b.disabled)return;const k=b.dataset.tf;
    if(k==='case'||k==='regex'){tfToggle(t,k==='case'?'cs':'re');f.inp.focus();}
    else if(k==='prev'||k==='next'){tfFind(t,k==='prev'?-1:1);f.inp.focus();}
    else if(k==='err')tfErr(t,e.shiftKey?-1:1);
    else if(k==='send')tfSend(t,b);
    else if(k==='copy')tfCopy(t);
    else if(k==='close')tfClose(t);});
  /* keys: tf.next tf.prev tf.case tf.regex tf.err-next tf.err-prev tf.close term.find
     Only while the field or a strip button has the keys, so the shell never sees them; Enter on a button clicks it.
     Ctrl+F here (term.find again) selects the field's text, as in other find bars. */
  el.addEventListener('keydown',e=>{
    const mods=e.ctrlKey||e.metaKey;
    if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&e.code==='KeyF'){f.inp.focus({preventScroll:true});f.inp.select();}
    else if(e.key==='Escape'&&!mods&&!e.altKey&&!e.shiftKey)tfClose(t);
    else if(e.key==='Enter'&&e.target===f.inp&&!mods&&!e.altKey)tfFind(t,e.shiftKey?-1:1);
    else if(e.altKey&&!mods&&(e.code==='KeyC'||e.code==='KeyR')){tfToggle(t,e.code==='KeyC'?'cs':'re');}
    else if(e.key==='F8'&&!mods&&!e.altKey)tfErr(t,e.shiftKey?-1:1);
    else return;
    e.preventDefault();e.stopPropagation();});
  return f;
}
function tfToggle(t,k){
  const f=t.tf;f[k]=!f[k];f.el.querySelector(k==='cs'?'[data-tf=case]':'[data-tf=regex]').setAttribute('aria-pressed',String(f[k]));
  tfRun(t,-1,true);
}
/* the count: "3 of 12", "No results", or the field's error state for a bad regular expression (never a toast) */
function tfCount(t){
  const f=t.tf,c=f.cnt;
  f.inp.classList.toggle('bad',!!f.bad);f.inp.setAttribute('aria-invalid',f.bad?'true':'false');
  let s='',none=false;
  if(f.bad){s='Bad pattern';none=true;}
  else if(f.q&&!f.n){s='No results';none=true;}
  else if(f.q){const all=f.n>=TF_LIMIT?TF_LIMIT+'+':String(f.n);s=f.i>=0?(f.i+1)+' of '+all:all+' matches';}
  if(c.textContent!==s)c.textContent=s;c.classList.toggle('none',none);
}
/* one search: dir -1 from the bottom up, 1 down; fresh starts again from the bottom (a new query or option) */
function tfRun(t,dir,fresh){
  const f=t.tf;if(!f)return;
  f.bad=false;
  if(f.q&&f.re){try{new RegExp(f.q);}catch{f.bad=true;}}
  if(!f.addon){tfCount(t);return;}
  if(!f.q||f.bad){f.addon.clearDecorations();t.term.clearSelection();f.n=0;f.i=-1;tfCount(t);return;}
  /* fresh: the add-on forgets its last term, so a changed option alone also marks the matches again (0.16 compares the
     options after it has stored the new ones, so a toggle by itself would keep the old marks and count) */
  if(fresh){f.addon.clearDecorations();t.term.clearSelection();}
  const o={regex:f.re,caseSensitive:f.cs,decorations:lookLit(t)?TF_LIGHT:TF_DECO};
  try{if(dir<0)f.addon.findPrevious(f.q,o);else f.addon.findNext(f.q,o);}
  catch{f.bad=true;f.addon.clearDecorations();f.n=0;f.i=-1;}
  tfCount(t);
}
/* Enter, Shift+Enter, the arrows: the next or previous match (and the error lines again if output came) */
function tfFind(t,dir){
  const f=t.tf;if(!tfIsOpen(t)||!f.addon)return;
  const t0=performance.now();if(f.dirty)tfScan(t);
  tfRun(t,dir<0?-1:1,false);
  if(f.q&&!f.bad)log.info('term','find',{matches:f.n,ms:Math.round(performance.now()-t0)});
}
async function tfOpen(t){
  if(!t?.term||t.kind!=='term'||!tiles.includes(t))return;
  const f=tfBuild(t);
  if(f.el.hidden){
    f.el.hidden=false;t.tfBtn?.setAttribute('aria-pressed','true');
    /* the strip comes up like Nova's small panels (160 ms, ease-out; none under reduced motion); the terminal fits once */
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){f.el.classList.add('in');void f.el.offsetWidth;f.el.classList.remove('in');}
    t.onFit();
  }
  tfSync(t);
  f.inp.focus({preventScroll:true});f.inp.select();
  try{await tfLib();}
  catch(e){log.warn('term','find could not load',{reason:e.message});toast('Find could not load');return;}
  if(!tfIsOpen(t)||!tiles.includes(t))return;
  if(!f.addon){f.addon=new SearchAddon.SearchAddon({highlightLimit:TF_LIMIT});t.term.loadAddon(f.addon);
    f.addon.onDidChangeResults(r=>{f.n=r.resultCount;f.i=r.resultIndex;if(tfIsOpen(t))tfCount(t);});}
  tfWatch(t,true);tfScan(t);
  if(f.q)tfRun(t,-1,true);else tfCount(t);
}
function tfClose(t,refocus=true){
  const f=t?.tf;if(!tfIsOpen(t))return;
  f.el.hidden=true;t.tfBtn?.setAttribute('aria-pressed','false');
  clearTimeout(f.logT);tfWatch(t,false);tfFlash(t,null);
  f.addon?.clearDecorations();t.term.clearSelection();
  f.errs=[];f.eAt=null;f.tk.hidden=true;f.tk.replaceChildren();
  t.onFit();
  if(refocus&&tiles.includes(t))t.term.focus();
}
/* while the strip is open: new output (or a refit) marks the error lines stale and rescans them at most once a second.
   The write callback only sets a flag and maybe a timer: no DOM work per chunk. */
function tfWatch(t,on){
  const f=t.tf;
  f.wp?.dispose();f.rs?.dispose();f.bc?.dispose();f.wp=f.rs=f.bc=null;clearTimeout(f.scanT);f.scanT=0;
  if(!on)return;
  const soon=()=>{f.dirty=true;if(f.scanT)return;
    f.scanT=setTimeout(()=>{f.scanT=0;if(tfIsOpen(t)&&tiles.includes(t)&&f.dirty)tfScan(t);},Math.max(0,1000-(performance.now()-(f.scanAt||0))));};
  f.wp=t.term.onWriteParsed(soon);f.rs=t.term.onResize(soon);
  /* a full-screen program coming up or leaving: Send and Copy follow at once (a buffer switch, not per chunk) */
  f.bc=t.term.buffer.onBufferChange(()=>{if(tfIsOpen(t))tfSync(t);});
}
/* the error lines of the normal buffer (logical lines: wrapped rows joined), then their ticks */
function tfScan(t){
  const f=t.tf,b=t.term.buffer.normal,errs=[];
  f.dirty=false;f.scanAt=performance.now();
  for(let i=0;i<b.length;i++){
    const ln=b.getLine(i);if(!ln||ln.isWrapped)continue;
    let s=ln.translateToString(!b.getLine(i+1)?.isWrapped);
    for(let j=i+1;j<b.length;j++){const w=b.getLine(j);if(!w?.isWrapped)break;s+=w.translateToString(!b.getLine(j+1)?.isWrapped);}
    if(s.trim()&&TF_ERR.some(r=>r.test(s)))errs.push(i);
  }
  f.errs=errs;f.blen=b.length;
  if(f.eAt!=null&&!errs.includes(f.eAt))f.eAt=null;
  tfTicks(t);tfErrLabel(t);tfSync(t);
}
/* one small red tick per error line, placed by (line / buffer length): rebuilt on a scan only */
const TF_TICKS=200;
function tfTicks(t){
  const f=t.tf,n=Math.max(1,f.blen||1),e=f.errs,m=e.length;
  /* at most TF_TICKS, spread evenly over the error lines when there are more (a tick is a few pixels: more add nothing) */
  const ks=m<=TF_TICKS?e.map((_,k)=>k):Array.from({length:TF_TICKS},(_,j)=>Math.round(j*(m-1)/(TF_TICKS-1)));
  f.tk.replaceChildren(...ks.map(k=>{const i=document.createElement('i');i.dataset.k=k;i.style.top=((e[k]+.5)/n*100).toFixed(3)+'%';
    i.dataset.tip='Error line '+(k+1)+' of '+m;return i;}));
  f.tk.hidden=!f.errs.length;
}
function tfErrLabel(t){
  const f=t.tf,b=f.el.querySelector('[data-tf=err]'),n=f.errs.length,k=f.eAt!=null?f.errs.indexOf(f.eAt):-1;
  b.classList.toggle('none',!n);
  const s=!n?'No errors':k>=0?'Error '+(k+1)+' of '+n:n===1?'1 error':n+' errors';
  const sp=b.querySelector('span');if(sp.textContent!==s)sp.textContent=s;
}
/* F8 / Shift+F8: the next or previous error line, from the last one jumped to, else from what is in view */
function tfErr(t,dir){
  const f=t.tf;if(!tfIsOpen(t))return;
  if(f.dirty||f.blen==null)tfScan(t);
  const e=f.errs,n=e.length;if(!n){tfErrLabel(t);return;}
  let k=f.eAt!=null?e.indexOf(f.eAt):-1;
  if(k>=0)k=(k+(dir<0?-1:1)+n)%n;
  else{const b=t.term.buffer.normal,top=b.viewportY,bot=top+t.term.rows-1;
    if(dir<0){k=-1;for(let j=n-1;j>=0;j--)if(e[j]<=bot){k=j;break;}if(k<0)k=n-1;}
    else{k=e.findIndex(l=>l>=top);if(k<0)k=0;}}
  tfErrTo(t,k);
}
function tfErrTo(t,k){
  const f=t.tf,line=f.errs[k];if(line==null)return;
  f.eAt=line;
  if(t.term.buffer.active.type==='normal'){t.term.scrollToLine(Math.max(0,line-Math.floor(t.term.rows/2)));tfFlash(t,line);}
  tfErrLabel(t);
}
/* the error line just jumped to is tinted red for a moment (an xterm decoration, gone after 900 ms) */
function tfFlash(t,line){
  const f=t.tf;clearTimeout(f.flT);f.fl?.dispose();f.flm?.dispose();f.fl=f.flm=null;
  if(line==null)return;
  try{const b=t.term.buffer.active,m=t.term.registerMarker(line-(b.baseY+b.cursorY));if(!m)return;
    f.flm=m;f.fl=t.term.registerDecoration({marker:m,width:t.term.cols,backgroundColor:lookLit(t)?'#FFD3D0':'#5A1F1B',layer:'bottom'});
    f.flT=setTimeout(()=>tfFlash(t,null),900);}catch{}
}

/* ---- Send output to Claude, Copy output (the strip's two buttons) ----
   Both take tfOutput as tfMessage words it. Send pastes it into a Claude window of the terminal's project as one
   bracketed paste and never presses Enter (novaPasteNoEnter: refused, nothing typed, while that Claude asks something
   or shows a menu). One such window: at once. None or several: a menu to pick, with "Open Claude ... and send". Logs:
   counts only, never the output, the command, the project or a path.
   src (optional; Nova AI's error card, part 7694): {text:()=>string|null, lines, log:()=>void, head} sends src.text() in
   place of the output (the card's text, read again right before the paste), calls src.log() in place of the send
   output line, toasts "Pasted into Claude in <name>. Not sent: press Enter there." and titles the menu src.head; its
   items carry data-mid="er.send" (Nova AI never picks them: NOVA_PRESS_NEVER), and each refusal also calls
   src.refused(word) with a fixed word (closed, prompt, gone, claude, busy). Without src every path is as it always was. */
const TF_WAIT=30000;
const tfLines=n=>n+(n===1?' line':' lines');
/* Send and Copy work once there was an Enter, and not while a full-screen program is up (tfOutput is then null) */
const tfCan=t=>!!(t?.term&&t.tf?.mark&&t.term.buffer.active.type==='normal');
const TF_TIP={send:['Paste the output since your last Enter into Claude. Enter stays yours','Send'],
  copy:['Copy the output since your last Enter, with the command and project','Copy']};
function tfSync(t){
  const f=t.tf;if(!f?.el)return;
  const ok=tfCan(t),alt=t.term.buffer.active.type!=='normal';
  for(const k of ['send','copy']){const b=f.el.querySelector('[data-tf='+k+']');if(!b)continue;
    const tip=ok?TF_TIP[k][0]:alt?'A full-screen program is up: '+TF_TIP[k][1]+' works once it closes':'Press Enter in this terminal first: '+TF_TIP[k][1]+' takes the output since your last Enter';
    if(b.disabled===ok)b.disabled=!ok;if(b.dataset.tip!==tip)b.dataset.tip=tip;}
}
/* the Claude windows a terminal's output goes to: its project's, newest first; outside any project, every one. None of a team at
   work (novaPasteNoEnter refuses those) */
const tfLive=o=>o.kind==='agent'&&tiles.includes(o)&&o.state!=='dead'&&o.ag?.st!=='ended'&&!o.el.classList.contains('closing');
function tfTargets(t){
  const proj=projOf(t.cwd)?.top||null,k=proj&&FS.norm(proj);
  return{proj,wins:tiles.filter(o=>tfLive(o)&&!tmAtWork(o)&&(!proj||FS.norm(projOf(o.cwd)?.top||'')===k)).reverse()};
}
function tfNo(why){toast(why,4000);return{error:why};}
/* a refusal of a Send with a src (the error card's): src.refused hears a fixed word, never the text */
function tfNay(src,word,why){src?.refused?.(word);return tfNo(why);}
const TF_NONE='Nothing to take yet: press Enter in this terminal first, and not while a full-screen program is up';
/* a src whose text went (a new read replaced the card's error) */
const TF_GONE='That error is no longer on the card, so nothing was sent';
/* the answer is also Nova AI's (nova_action term.send): {ok, said}, {error} or {menu:true}. One Send at a time per terminal:
   another while a paste waits for Claude (or an Open and send waits for it to start) does nothing */
async function tfSend(t,at,src){
  if(t.tfSending)return{error:'Nova is still sending this output.'};
  if(src?src.text()==null:!tfOutput(t)){if(!src)tfSync(t);return tfNay(src,'gone',src?TF_GONE:TF_NONE);}
  const {proj,wins}=tfTargets(t);
  if(wins.length===1)return tfGuard(t,()=>tfSendTo(t,wins[0],src));
  tfSendMenu(t,proj,wins,at,src);return{menu:true};
}
async function tfGuard(t,f){
  if(t.tfSending)return{error:'Nova is still sending this output.'};
  t.tfSending=true;try{return await f();}finally{t.tfSending=false;}
}
/* the output now (it may have grown since the menu opened), into Claude window w; w comes to the front with the keys.
   A working Claude is waited for (a permission menu may be coming that Nova has not read yet): until it is idle or done,
   at most TF_WAIT, the screen read again right before the paste */
async function tfSendTo(t,w,src){
  const t0=Date.now(),p0=w.ckPrompts||0;let told=false;
  for(;;){
    if(!tiles.includes(t))return tfNay(src,'closed','The terminal has closed, so nothing was sent');
    /* the user sent Claude a prompt of their own while Send waited: it is called off, as in tfOpenSend */
    if((w.ckPrompts||0)>p0)return tfNay(src,'prompt','You sent Claude in '+ckName(w)+' a prompt yourself, so nothing was typed');
    const out=src?null:tfOutput(t),text=src?src.text():out&&tfMessage(out,ckName(t));
    if(text==null){if(!src)tfSync(t);return tfNay(src,'gone',src?TF_GONE:TF_NONE);}
    const r=novaPasteNoEnter(w,text);
    if(r.ok){
      if(src)src.log();else log.info('term','send output',{lines:out.lines,dropped:out.dropped,waitMs:Date.now()-t0});
      jumpLate(w,hkShow);
      const said=src?'Pasted into Claude in '+ckName(w)+'. Not sent: press Enter there.':'Sent '+tfLines(out.lines)+' to Claude in '+ckName(w);toast(said);return{ok:true,said};}
    if(!r.wait)return tfNay(src,'claude',r.why+' Nothing was typed.');
    if(Date.now()-t0>=TF_WAIT)return tfNay(src,'busy','Claude in '+ckName(w)+' was not done after 30 seconds, so nothing was typed');
    /* untapped: Nova AI's call answers "still doing it", not this note as an error */
    if(!told){told=true;toast('Waiting for Claude in '+ckName(w)+' to finish',TF_WAIT,{untapped:true});}
    await ckSleep(400);
  }
}
function tfSendMenu(t,proj,wins,at,src){
  const r=(at?.isConnected&&at.getClientRects().length?at:t.el).getBoundingClientRect(),name=proj?baseName(proj):'';
  /* the error card's items: only the user's click picks them (NOVA_PRESS_NEVER names er.send) */
  const mid=src?'er.send':undefined;
  const item=w=>{const n=hkOrder().indexOf(w)+1;
    return['✻',ckName(w),CLAUDE,()=>{tfGuard(t,()=>tfSendTo(t,w,src)).catch(()=>{});},[CK_LABEL[w.ag?.st]||'',n?'window '+n:''].filter(Boolean).join(', '),mid];};
  const groups=[];
  if(wins.length)groups.push({title:proj?'Claude in '+name:'Claude windows',items:wins.map(item)});
  groups.push({items:[['✻',proj?'Open Claude in '+name+' and send':'Open Claude here and send',CLAUDE,()=>{tfGuard(t,()=>tfOpenSend(t,src)).catch(()=>{});},undefined,mid]]});
  /* none in the project: the other projects' Claude windows too */
  if(proj&&!wins.length){const others=tiles.filter(o=>tfLive(o)&&!tmAtWork(o)).reverse();if(others.length)groups.push({title:'Other projects',items:others.map(item)});}
  openMenu(r.left,r.bottom+6,{title:src?src.head:'Send output to Claude',noShells:true,groups});
}
/* a new Claude window in the terminal's folder; the output goes in once Claude sits idle at its input box (as
   novaClaudeReady reads it), at most TF_WAIT, else a toast and nothing typed */
async function tfOpenSend(t,src){
  if(src?src.text()==null:!tfOutput(t))return tfNay(src,'gone',src?TF_GONE:TF_NONE);
  const w=openAgent(t.cwd,{cmd:CK.agentCmd()});bringToFront(w);ping(w);
  const name=ckName(w),t0=Date.now(),p0=w.ckPrompts||0;
  while(Date.now()-t0<TF_WAIT){
    await ckSleep(400);
    if((w.ckPrompts||0)>p0)return tfNay(src,'prompt','You sent Claude in '+name+' a prompt yourself, so nothing was typed');
    const r=novaClaudeReady(w);
    if(r.ok)return tfSendTo(t,w,src);
    if(!r.wait)return tfNay(src,'claude',r.why+' Nothing was typed.');
  }
  return tfNay(src,'busy','Claude in '+name+' was not ready after 30 seconds, so nothing was typed');
}
async function tfCopy(t){
  const out=tfOutput(t);if(!out){tfSync(t);return tfNo(TF_NONE);}
  try{if(!navigator.clipboard)throw new Error('no clipboard');await navigator.clipboard.writeText(tfMessage(out,ckName(t)));}
  catch{return tfNo('Copy was blocked');}
  log.info('term','copy output',{lines:out.lines,dropped:out.dropped});
  const said='Copied '+tfLines(out.lines);toast(said);return{ok:true,said};
}
