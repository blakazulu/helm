/* ==================== Nova's command block (round 68 E): run a command ====================
   The kind 'command' of Nova's surface (plan docs/superpowers/plans/2026-12-11-nova-surface-slice-5.md, Task 3, rulings
   P13 to P15, P17, P20, P21; mockups/round68/e-plan-command.html's cmBody, the user's pick; style part 279). show
   {kind:'command', args:{command, window?, project?}} puts the exact line on a card "Before it runs", with where it runs
   (the terminal, its shell, the folder, the branch) and Helm's own risk pill (cmRisk: fixed patterns, never the model).
   Nothing is typed from Nova's call: only the user's trusted click on Approve (e.isTrusted), a trusted Enter on the card
   (part 764 calls the approve hook) or the spoken phrase "I approve running ..." heard by novaHeard (novaApprove, the
   same call made again). The line is cleaned once (cmClean: one line, no control, bidi or zero-width characters, 500 at
   most); what the card shows is what the key holds and what Helm types, then Enter (\r), never a bracketed paste. Only
   into a plain terminal (kind term), never a Claude window; at approval the terminal is checked again (alive, idle, not
   on the alternate screen; cmCheck) and a refusal leaves the card in review. A project target opens its terminal at
   approval. The output is read (cmRead, through tfOutput from the mark Helm sets as it types) on the terminal's idle
   edges (cmEdge, from setState) and once a second while it runs, the card is open and the page visible: never per
   output chunk; the last CM_OUT lines, each cut to CM_LINE, as text. Done is the idle edge after the command (no exit
   code: Helm has no shell hooks). The output never goes to Gemini. One command card at a time (P21): a new one replaces
   one in review and is refused while one runs. Memory only (no store key). Logs: command {op, mode, ms}, fixed words
   only; never the command, a folder, a window name or the output. Task 4 adds the commit, push and script modes. */
const CM={x:null,seq:0,poll:0};
const CM_MAX=500,CM_OUT=200,CM_LINE=300;
const CM_TITLE={run:'Run a command',commit:'Commit',push:'Push',script:'Run a script'};
const CM_IC={branch:nsSv('<circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="5.5" r="1.5"/><path d="M4.5 5v6M11.5 7c0 2.5-2.5 3-7 4"/>'),
  ok:nsSv('<path d="M3.5 8.5l3 3 6-6.5"/>')};
const CM_BUSY='The terminal is busy, so Helm did not type the command.',CM_GONE='The terminal has closed, so Helm did not type the command.';
const CM_NOTYET='The terminal is not ready yet. Try approving again in a moment.';
const CM_CLAUDE='Helm never types a command into a Claude window. Name a terminal or a project.';
const cmLog=(op,mode,ms)=>log.info('nova','command',ms==null?{op,mode}:{op,mode,ms:Math.round(ms)});

/* ---- the line (P13) ---- */
/* control characters (C0, DEL, C1), bidi controls (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069),
   invisible and zero-width characters (soft hyphen, the grapheme joiner, the Mongolian vowel separator, U+200B to
   U+200D, U+2060 to U+2064, U+FEFF) and tag characters (U+E0000 to U+E007F) */
const CM_STRIP=/[\x00-\x1f\x7f-\x9f\u00ad\u034f\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\u{e0000}-\u{e007f}]/gu;
/* the command cleaned but not cut, or null for an empty command or more than one line */
function cmCleanAll(s){
  s=String(s??'').trim();
  if(/[\r\n\u2028\u2029\x85\v\f]/.test(s))return null;
  s=s.replace(CM_STRIP,'').trim();
  return s||null;
}
/* the line as Helm shows, keys and types it (CM_MAX at most), or null */
function cmClean(s){
  const c=cmCleanAll(s);if(c==null)return null;
  return Array.from(c).slice(0,CM_MAX).join('').trim()||null;
}
/* ---- the risk pill (P14): Helm's own patterns. Every command asks, whatever its pill ---- */
const CM_RISK={warn:'Deletes, ends or changes the system',safe:'Reads only',ask:'Runs a command'};
const CM_W='(?:^|[\\s;&|(`])',CM_E='(?=$|[\\s;&|)`])';
const CM_WARN=[
  /* deletes, ends, power, the registry and service control, with PowerShell's aliases (ri, spps, sc) and running text as code (iex) */
  new RegExp(CM_W+'(?:rm|ri|del|rd|rmdir|erase|remove-item|taskkill|stop-process|spps|kill|powercfg|disable-scheduledtask|format|shutdown|reg|set-itemproperty|sp|sc|sc\\.exe|iex|invoke-expression)'+CM_E,'i'),
  /\bkill-port\b/i,/\bfuser\s+(?:\S+\s+)*-k\b/i,/\bnvidia-smi\b.*\s-pl\b/i,/\bschtasks\b.*\/change\b/i,
  /\bgit\s+(?:\S+\s+)*?(?:push|clean)\b/i,/\bgit\b.*\breset\b.*--hard\b/i,/\bgit\b.*\bcheckout\b.*\s--(?:\s|$)/i,/\bgit\b.*\bbranch\b.*\s-D\b/,
  /(?:^|\s)--force\b/i,/\bgit\b.*\s-f\b/i,/\|\s*(?:iex|invoke-expression|sh|bash|zsh|pwsh|powershell|cmd)\b/i];
/* reads only: a short list, its arguments with no chaining, redirection, sub-expression, script block, splat or
   variable ( ; & | < > ` $ ( ) { } @ ), and no --output (git diff and log write a file with it) */
const CM_SAFE=/^(?:git\s+(?:status|log|diff)(?:\s+[^;&|<>`$(){}@]*)?|git\s+branch|dir(?:\s+[^;&|<>`$(){}@]*)?|ls(?:\s+[^;&|<>`$(){}@]*)?|get-childitem(?:\s+[^;&|<>`$(){}@]*)?|pwd|node\s+-v|npm\s+-v|(?:where|which|type|cat|get-content)\s+[^;&|<>`$(){}@]+)$/i;
function cmRisk(line){
  const s=String(line||'');
  const c=CM_WARN.some(r=>r.test(s))?'warn':CM_SAFE.test(s.trim())&&!/--output|(?:^|\s)-o\b/i.test(s)?'safe':'ask';
  return{c,t:CM_RISK[c]};
}

/* ---- where it runs ---- */
const cmTile=x=>x?.wid?tiles.find(o=>o.wid===x.wid)||null:null;
/* {t} a terminal, {top, name} a project whose terminal opens at approval, or an answer for Nova */
async function cmTarget(a,ctx){
  if(novaStr(a.window)){
    const w=novaWins(a.window,false);if(w.error)return w;
    const t=w.ts[0];
    if(t.kind==='agent')return{error:CM_CLAUDE};
    if(t.kind!=='term')return{error:novaWinsSay([t])+' is not a terminal. Name a terminal or a project.'};
    return novaTermOk(t)||{t};
  }
  if(novaStr(a.project)){
    const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;
    return{top:m.item,name:m.label};
  }
  const f=hkLive(front)?front:null;
  if(f?.kind==='agent')return{error:CM_CLAUDE};
  if(f?.kind==='term')return novaTermOk(f)||{t:f};
  return{error:'Say which terminal or project.'};
}
/* a shell that is up: the real makers in place, a session, quiet, its prompt on screen */
const cmShellUp=t=>{const b=t?.term?.buffer.active;return REAL_READY===IN_TAURI&&!!t.sess&&t.state==='idle'&&!!b&&(b.cursorX>0||b.cursorY>0);};
/* why Helm will not type into t now (P13's run-time checks), or ''. A terminal Helm opened for a project (t.cmFresh)
   must first show its shell up once: until then it is not ready */
function cmCheck(t){
  if(!t||!tiles.includes(t)||t.closing||t.el?.classList.contains('closing')||t.state==='dead')return CM_GONE;
  if(t.kind!=='term')return CM_CLAUDE;
  if(t.cmFresh){if(!cmShellUp(t))return CM_NOTYET;t.cmFresh=false;}
  if(!t.sess)return CM_NOTYET;
  if(t.state==='busy'||t.term?.buffer.active.type==='alternate')return CM_BUSY;
  return '';
}
/* a new terminal in a project, waited for (up to 5 s) until its shell is up and quiet: the prompt is on screen. Not up
   by then: cmCheck refuses it as not ready, and the next approval waits for it again */
async function cmWaitUp(t){
  const end=performance.now()+5000;
  while(performance.now()<end){
    if(cmShellUp(t))return;
    if(!tiles.includes(t)||t.state==='dead')return;
    await ckSleep(100);
  }
}
async function cmOpenTerm(x){
  const t=createTerm({cwd:x.top,x:40+tiles.length*28,y:56+tiles.length*28,link:front,type:null});bringToFront(t);ping(t);
  t.cmFresh=true;x.wid=t.wid;
  await cmWaitUp(t);
  return t;
}
const cmPrompt=x=>x.shell==='git'?'':/^(?:cmd|vscmd)$/.test(x.shell)?x.cwd+'>':'PS '+x.cwd+'>';

/* ---- the card's states ---- */
/* puts x on the card: a card in review gives way (cancelled, its spoken approval dropped); a review card opens by the
   review rule (nvReviewOpen), one that runs at once opens without the focus */
function cmOpen(x){
  const old=CM.x;
  if(old&&old.state==='review'){old.state='cancel';nvDropApr(old.key);cmLog('cancelled',old.mode);}
  CM.x=x;
  cmLog('shown',x.mode);
  nsPaintSoon('command');
  if(x.state==='review')return nvReviewOpen('command');
  nsOpen('command',{fresh:true});return 'open';
}
/* the user approved (by: click, key or voice): checks the terminal again, then types the line. {ok} or {error} */
async function cmApprove(by){
  const x=CM.x;if(!x||x.state!=='review'||x.busy)return{error:'No command waits for approval.'};
  x.busy=true;
  try{
    let t=cmTile(x);
    /* a project's terminal that is gone: a new one opens (a named terminal that is gone is refused) */
    if(x.proj&&(!t||cmCheck(t)===CM_GONE)){x.wid=null;t=null;}
    if(!t&&x.proj)t=await cmOpenTerm(x);
    else if(t?.cmFresh)await cmWaitUp(t);
    if(CM.x!==x||x.state!=='review')return{error:'No command waits for approval.'};
    const why=cmCheck(t);
    if(why){x.why=why;toast(why,4000);cmLog('refused',x.mode);nsPaintSoon('command');return{error:why};}
    x.why='';
    nvDropApr(x.key);x.by=by;nvApproved('command',by);
    x.state='run';x.t0=performance.now();x.ms=0;x.out=[];x.sawBusy=false;x.stopped=false;
    x.name=novaWinName(t)||x.name;x.cwd=t.cwd||x.cwd;
    if(!cmType(t)){x.state='fail';x.res='Helm could not type into the terminal.';cmLog('failed',x.mode);nsPaintSoon('command');return{error:x.res};}
    clearInterval(CM.poll);CM.poll=setInterval(cmTick,1000);
    nsPaintSoon('command');
    return{ok:true};
  }finally{x.busy=false;}
}
/* types the approved line into its terminal, then Enter: the mark goes first, so the output is read from this line */
function cmType(t){
  const x=CM.x;if(!x||!t?.sess)return false;
  try{tfMark(t,'\r',true);t.sess.write(x.line+'\r');}catch{return false;}
  cmLog('typed',x.mode);
  return true;
}
/* the card in review cancelled (by: click or key); false when it was not in review */
function cmCancel(by){
  const x=CM.x;if(!x||x.state!=='review')return false;
  x.state='cancel';nvDropApr(x.key);cmLog('cancelled',x.mode);
  nsPaintSoon('command');
  return true;
}
/* Stop: Ctrl+C into the terminal it runs in, from the user's click */
function cmStop(){
  const x=CM.x;if(!x||x.state!=='run'||x.mode!=='run')return false;
  const t=cmTile(x);if(!t?.sess||t.state==='dead')return false;
  try{t.sess.write('\x03');}catch{return false;}
  x.stopped=true;cmLog('stopped',x.mode);
  return true;
}
/* Run again and Show it again: back to review with a new key, so only a new approval runs it */
function cmAgain(){
  const x=CM.x;if(!x||!['done','cancel','fail'].includes(x.state))return false;
  Object.assign(x,{state:'review',key:x.base+'|'+(++CM.seq),by:null,out:[],ms:0,why:'',res:'',stopped:false});
  nsPaintSoon('command');
  return true;
}
/* the output since the command (its own line left out): the last CM_OUT lines, each cut to CM_LINE. Repaints only
   when it changed */
function cmRead(){
  const x=CM.x,t=cmTile(x);if(!x||!t)return;
  const o=tfOutput(t);if(!o)return;
  const rows=o.text.split('\n').slice(1).slice(-CM_OUT).map(l=>Array.from(l).slice(0,CM_LINE).join(''));
  while(rows.length&&!rows[rows.length-1].trim())rows.pop();
  if(rows.length===x.out.length&&rows[rows.length-1]===x.out[x.out.length-1])return;
  x.out=rows;nsPaintSoon('command');
}
function cmDone(x){
  x.state='done';x.ms=performance.now()-x.t0;
  clearInterval(CM.poll);CM.poll=0;
  cmLog('finished',x.mode,x.ms);
  nsPaintSoon('command');
}
/* the terminal's edges (setState, part 260): the idle edge after the command reads the output and ends the run */
function cmEdge(t,prev,s){
  const x=CM.x;if(!x||x.state!=='run'||x.mode!=='run'||t.wid!==x.wid)return;
  if(s==='busy'){x.sawBusy=true;return;}
  /* read once xterm has parsed what came before the edge (an empty write's callback runs after it) */
  if(prev==='busy'&&s==='idle'){
    const fin=()=>{if(CM.x!==x||x.state!=='run')return;cmRead();cmDone(x);};
    try{t.term.write('',fin);}catch{fin();}
  }
}
/* once a second while it runs: the output while the card is open and the page visible; a closed terminal fails it; a
   terminal that never went busy (it printed nothing at all) is done after 3 s */
function cmTick(){
  const x=CM.x;if(!x||x.state!=='run'){clearInterval(CM.poll);CM.poll=0;return;}
  if(x.mode!=='run')return;
  const t=cmTile(x);
  if(!t||!tiles.includes(t)||t.state==='dead'){x.state='fail';x.res='The terminal closed.';x.ms=performance.now()-x.t0;clearInterval(CM.poll);CM.poll=0;cmLog('failed',x.mode);nsPaintSoon('command');return;}
  if(!document.hidden&&NS.chips.get('command')?.card)cmRead();
  if(!x.sawBusy&&t.state==='idle'&&performance.now()-x.t0>=3000){cmRead();cmDone(x);}
}

/* ---- what Nova does (show command) ---- */
const CM_SAID={review:"Waiting for the user's approval.",run:'Running.',done:'Finished.',cancel:'Cancelled.',fail:'It did not run.'};
async function cmAct(a,ctx){
  a=a||{};
  if(a.command==null){
    const x=CM.x;if(!x)return{error:'No command is on the card.'};
    return{ok:true,said:CM_SAID[x.state]||'',shown:false};
  }
  const line=cmClean(a.command);
  if(line==null)return{error:'One command on one line, please.'};
  const cut=Array.from(cmCleanAll(a.command)).length>CM_MAX;
  const tg=await cmTarget(a,ctx);if(tg.error)return tg;
  if(ctx?.cancelled)return{error:'Called off.'};
  const t=tg.t||null,top=t?(projOf(t.cwd)?.top||t.cwd||''):tg.top;
  const key=['command',t?.wid||top,line].join('|');
  const act='running '+line.slice(0,60),words=novaSubject(novaWordsOf(act),1),o={tool:'show',key,act,words};
  const x=CM.x;
  if(x&&x.base===key&&x.mode==='run'){
    if(x.state==='review'){
      o.key=x.key;
      const g=await novaApprove(ctx,o);if(g)return g;
      /* the card the phrase was for, still waiting: not replaced, edited or answered while Nova waited */
      if(CM.x!==x||x.key!==o.key||x.state!=='review')return{error:'The card changed while Nova waited. The user approves it there.'};
      const r=await cmApprove('voice');if(r.error)return r;
      return{ok:true,said:'Running it on the card.',shown:false};
    }
    if(x.state==='cancel')return{error:'The user cancelled it on the card.'};
    if(x.by&&(x.state==='run'||x.state==='done'))return{ok:true,said:'The user approved it on the card. It runs there.',shown:false};
  }
  if(x&&x.state==='run')return{error:'A command is still running on the card.'};
  const cwd=t?t.cwd||'':top,sh=t?shellBase(t.shellId):shellBase(defaultShell()?.id);
  const name=t?novaWinName(t)||'':tg.name,r=projOf(cwd),risk=cmRisk(line);
  cmOpen({id:'c'+(++CM.seq),mode:'run',sess:NOVA.sess,wid:t?.wid||null,proj:!t,cut,top,name,shell:sh||'',cwd,branch:r?.branch||'',
    wc:t?.color||hashColor(name||''),line,cmds:[line],msg:'',files:null,risk,
    note:'Runs in the '+name+' terminal. You can stop it there with Ctrl+C.',
    state:'review',out:[],t0:0,ms:0,key,base:key,by:null,res:'',why:''});
  const g=await novaApprove(ctx,o);
  if(g?.needs_approval)return{...g,said:'The command is on the card. Ask the user to approve it there (a click or Enter) or to say "I approve running".'};
  /* another spoken approval is pending: the card waits for a click */
  if(g)return g;
  return{needs_approval:true,phrase:'',said:'The command is on the card. Ask the user to approve it there with a click or Enter.'};
}

/* ---- the card (round 68 E, mockups/round68/e-plan-command.html's cmBody; style part 279) ---- */
const cmEl=(tag,cls,text,dir)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;if(dir)e.setAttribute('dir','auto');return e;};
function cmBtn(k,label,html,pri){
  const b=cmEl('button','ns-lk-b'+(pri?' pri':''));b.type='button';b.dataset.cm=k;b.setAttribute('aria-label',label);
  b.innerHTML=html;return b;
}
/* the card's clicks, once per card body: only the user's own (isTrusted); a script's .click() does nothing */
const CM_WIRED=new WeakSet();
function cmWire(b){
  if(CM_WIRED.has(b))return;CM_WIRED.add(b);
  b.addEventListener('click',e=>{
    if(!e.isTrusted)return;
    const btn=e.target.closest('[data-cm]');if(!btn||!b.contains(btn))return;
    const k=btn.dataset.cm;
    if(k==='ok')cmApprove('click');
    else if(k==='no')cmCancel('click');
    else if(k==='stop')cmStop();
    else if(k==='again')cmAgain();
  });
}
/* the body is .ns-q inside .ns-pl (see_helm names its controls by their aria-label only; Nova never presses them,
   NOVA_PRESS_NEVER): the line, the folder and the output as text only */
function cmBody(b){
  b.classList.add('ns-q');cmWire(b);
  const x=CM.x;
  if(!x){b.replaceChildren(cmEl('p','ns-cm-note','No command yet.'));return;}
  const had=b.contains(document.activeElement)?document.activeElement.dataset?.cm||'':null;
  const st=x.state,root=cmEl('div','ns-pl ns-cm');
  /* where: the window, the shell, the folder, the branch, the pill */
  const wh=cmEl('div','ns-cm-where');
  const win=cmEl('span','ns-lk-win',x.name,true);win.style.setProperty('--wc',x.wc||'var(--blue)');
  wh.append(win,cmEl('span','ns-cm-sh',x.shell||''),cmEl('code','',x.cwd,true));
  if(x.branch){const br=cmEl('span','ns-cm-br');br.innerHTML=CM_IC.branch;br.append(cmEl('bdi','',x.branch,true));wh.append(br);}
  wh.append(cmEl('span','ns-rk '+x.risk.c,x.risk.t));
  root.append(wh,cmEl('div','ns-pl-h','The command'));
  const blk=cmEl('div','ns-cm-blk'+(st==='review'?' live':''));
  const ps=cmPrompt(x);
  if(ps)blk.append(cmEl('span','ns-cm-ps',ps),' ');
  blk.append(cmEl('b','',x.line,true));
  root.append(blk);
  if(x.cut)root.append(cmEl('div','ns-cm-note warn ns-cm-cut','The command was cut to '+CM_MAX+' characters.'));
  root.append(cmEl('div','ns-cm-note'+(x.risk.c==='warn'?' warn':''),x.note));
  if(st==='review'&&x.why)root.append(cmEl('div','ns-cm-note warn',x.why));
  const out=cmEl('div','ns-cm-out'+(st==='review'?'':' on')),oi=cmEl('div','ns-cm-oi',x.out.join('\n'));
  out.append(oi);root.append(out);
  const ft=cmEl('div','ns-pl-ft');
  if(st==='review'){
    ft.append(cmBtn('ok','Approve',CM_IC.ok+'<span>Approve</span>'+nvKb('Enter'),true),cmBtn('no','Cancel','<span>Cancel</span>'+nvKb('Esc')));
    ft.insertAdjacentHTML('beforeend',NV_ONLY);
  }else if(st==='run'){
    const r=cmEl('span','ns-cm-run');r.innerHTML='<span class="ns-spin" aria-hidden="true"></span>';r.append('Running in ',cmEl('bdi','',x.name,true));
    ft.append(r,cmBtn('stop','Stop','<span>Stop</span>'));
  }else if(st==='done'){
    const r=cmEl('span','ns-pl-res ok');r.innerHTML=CM_IC.ok;r.append('Finished in '+Math.max(0,Math.round(x.ms/1000))+' s');
    ft.append(r,cmBtn('again','Run again','<span>Run again</span>'));
  }else if(st==='cancel'){
    ft.append(cmEl('span','ns-pl-res','Cancelled. Nothing ran.'),cmBtn('again','Show it again','<span>Show it again</span>'));
  }else{
    ft.append(cmEl('span','ns-pl-res',x.res||x.why||'It did not run.'),cmBtn('again','Show it again','<span>Show it again</span>'));
  }
  root.append(ft);
  b.replaceChildren(root);
  oi.scrollTop=oi.scrollHeight;
  /* the keys stay on the card: the same button again, else the card itself */
  if(had!=null)(had&&b.querySelector(`[data-cm="${had}"]`)||b.closest('.ns-card'))?.focus({preventScroll:true});
}

nsReg('command',{title:'Before it runs',icon:NS_IC.plan,color:'var(--gold)',w:440,
  has:()=>!!CM.x,live:()=>!!CM.x&&['review','run'].includes(CM.x.state),
  label:()=>({review:'Approve?',run:'Running',done:'Done',cancel:'Cancelled',fail:'Failed'})[CM.x?.state]||'Command',
  tip:()=>CM.x?'Before it runs: '+CM_TITLE[CM.x.mode]:'Before it runs',meta:()=>CM.x?CM_TITLE[CM.x.mode]:'',body:b=>cmBody(b),
  review:()=>CM.x?.state==='review',approve:by=>cmApprove(by),cancel:by=>cmCancel(by),primary:()=>CM.x&&document.querySelector('.ns-card[data-kind="command"] [data-cm="ok"]'),
  line:'one shell command in a terminal: command (exact, one line), window or project. Helm shows it on a card the user approves; after they say I approve running, call again the same way',
  params:{type:'object',properties:{command:{type:'string'},window:{type:'string'},project:{type:'string'}}},
  act:(a,ctx)=>cmAct(a,ctx),nd:()=>'Command'});
