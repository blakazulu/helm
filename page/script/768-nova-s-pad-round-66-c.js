/* ==================== Nova's pad: the checklist card (round 66 C) ====================
   The kind 'pad' of Nova's surface (spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Pad"; the
   look mockups/round66/c-pad-checklist.html): to-dos the user types into the card or says to Nova (show pad). Kept in
   canvas-terminal-nova-pad (PAD: items, file, seq; a broken value starts empty and logs surface reset store). Each
   to-do: its text (cut to PAD_TEXT), done, a due day ('YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM', padDueWord words it), whether
   Nova added it, and where it went: Send to Claude pastes it into a Claude window's input without Enter
   (novaPasteNoEnter, the rules of terminal Send: nothing while Claude asks or shows a menu, a working Claude is waited
   for, a prompt the user sends meanwhile calls it off) and the row then follows that window's state (nsAgentState,
   from ckApply on a state change only). Text is set as text, never as HTML; the card body is .ns-q, so see_helm names
   its controls by their labels only ("Tick to-do 3") and never reads a to-do. Nova hears to-do text only for a read,
   at most PAD_READ open lines inside novaUntrusted. Logs: pad {op, n} only, never text. */
const PAD_KEY='canvas-terminal-nova-pad',PAD_MAX=200,PAD_TEXT=300,PAD_READ=5,PAD_PLAN=1600;
const PAD_DEF=()=>({items:[],file:null,seq:0});
let PAD=PAD_DEF();
/* ids of to-dos whose Send waits for Claude (one at a time per to-do) */
const PAD_SENDING=new Set();
const PAD_DUE_RE=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
/* a due value as a Date at local midnight and its minutes (null when there is no time); null when it is no real date */
function padDueParts(due){
  const m=PAD_DUE_RE.exec(String(due??''));if(!m)return null;
  const [y,mo,d]=[+m[1],+m[2],+m[3]],day=new Date(y,mo-1,d);
  if(day.getFullYear()!==y||day.getMonth()!==mo-1||day.getDate()!==d)return null;
  if(m[4]!=null&&(+m[4]>23||+m[5]>59))return null;
  return{day,min:m[4]!=null?+m[4]*60+ +m[5]:null};
}
const padDueOk=due=>!!padDueParts(due);
const padP2=n=>String(n).padStart(2,'0');
const padYmd=d=>d.getFullYear()+'-'+padP2(d.getMonth()+1)+'-'+padP2(d.getDate());
const PAD_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/* whole days from today (the surface's clock) to a local midnight */
function padDays(day){const n=new Date(nsClock());return Math.round((day-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);}
/* the due button's word and class: "Today 17:00", "Tomorrow", "Friday" (within the week), "12 Dec"; past: "Yesterday"
   or the date, class od (a time today that has passed is overdue too) */
function padDueWord(due){
  const p=padDueParts(due);if(!p)return{text:'No date',cls:''};
  const dd=padDays(p.day),tm=p.min!=null?' '+padP2(Math.floor(p.min/60))+':'+padP2(p.min%60):'';
  const date=p.day.getDate()+' '+PAD_MON[p.day.getMonth()];
  if(dd<0)return{text:dd===-1?'Yesterday':date,cls:'od'};
  if(dd===0){const n=new Date(nsClock()),late=p.min!=null&&n.getHours()*60+n.getMinutes()>p.min;return{text:'Today'+tm,cls:late?'od':'today'};}
  if(dd===1)return{text:'Tomorrow'+tm,cls:''};
  if(dd<7)return{text:NS_DAYS[p.day.getDay()]+tm,cls:''};
  return{text:date+tm,cls:''};
}
const padOverdue=i=>!i.done&&padDueWord(i.due).cls==='od';
const padToday=i=>!i.done&&padDueWord(i.due).cls==='today';
const padLeft=()=>PAD.items.filter(i=>!i.done).length;

/* ---- the saved pad: a bad value starts empty, a bad to-do is dropped (Review Focus 4) ---- */
function padItemOk(i){
  return!!i&&typeof i==='object'&&!Array.isArray(i)&&typeof i.id==='string'&&!!i.id&&typeof i.t==='string'&&typeof i.done==='boolean'&&
    (i.due===null||i.due===undefined||padDueOk(i.due))&&(i.nova===undefined||typeof i.nova==='boolean')&&(i.at===undefined||typeof i.at==='number'&&isFinite(i.at));
}
function padLoad(){
  const d=PAD_DEF(),reset=()=>log.info('nova','surface',{what:'reset store',kind:'pad'});
  let r;try{r=store.get(PAD_KEY);}catch{r=null;}
  if(r==null){PAD=d;return;}
  if(typeof r!=='object'||Array.isArray(r)||!Array.isArray(r.items)){reset();PAD=d;return;}
  let bad=false;
  const ids=new Set();
  for(const i of r.items){
    if(!padItemOk(i)||ids.has(i.id)){bad=true;continue;}
    ids.add(i.id);
    /* a window id names a window of this run only, so where a to-do went is not kept across a restart */
    d.items.push({id:i.id,t:i.t.slice(0,PAD_TEXT),done:i.done,due:i.due??null,nova:!!i.nova,at:i.at??0,sent:null});
    if(d.items.length>=PAD_MAX)break;
  }
  if(r.file===null||r.file===undefined||typeof r.file==='string')d.file=r.file??null;else bad=true;
  d.seq=typeof r.seq==='number'&&isFinite(r.seq)?Math.max(0,Math.floor(r.seq)):0;
  /* the next id never repeats a kept one */
  for(const i of d.items){const n=+String(i.id).replace(/^p/,'');if(isFinite(n)&&n>d.seq)d.seq=n;}
  if(bad)reset();
  PAD=d;
}
function padSave(){store.set(PAD_KEY,PAD);}
/* after every change: kept, and the chip and an open card repaint in the next frame */
function padChanged(){padSave();nsPaintSoon('pad');}
const padNew=(t,o={})=>({id:'p'+(++PAD.seq),t:String(t).replace(/[\r\n\t]+/g,' ').trim().slice(0,PAD_TEXT),done:false,due:o.due??null,nova:!!o.nova,at:nsClock(),sent:null});

/* ---- names: "3" or "number 3" in the card's order, else the to-do's words (novaPick); two close ones answer the
   numbers to choose from, never the texts (to-do text reaches Nova only inside an untrusted read) ---- */
function padFind(ref){
  const s=String(ref??'').trim();
  if(!s)return{error:'pad: say which to-do (its number or words).'};
  const m=/^(?:number\s*|no\.?\s*|#)?(\d{1,3})$/i.exec(s);
  if(m){const it=PAD.items[+m[1]-1];return it?{item:it}:{error:'pad: there is no to-do number '+m[1]+'. The list has '+PAD.items.length+'.'};}
  if(!PAD.items.length)return{error:'pad: the list is empty.'};
  const r=novaPick(s,PAD.items.map((i,k)=>({names:[i.t],label:String(k+1),v:i})));
  if(r.item)return{item:r.item};
  if(r.choices)return{error:'pad: more than one to-do fits. Which number? They are on the card.',choices:r.choices};
  return{error:'pad: no to-do fits those words.'};
}

/* ---- what Nova does (show pad) ---- */
const PAD_DUE_BAD='pad: due must be a date like 2026-12-12.';
function padAct(a){
  const left=()=>' '+padLeft()+' left.',dueSay=d=>' Due '+padDueWord(d).text+'.';
  if(a.due!=null&&!padDueOk(a.due))return{error:PAD_DUE_BAD};
  if(a.add!=null){
    if(a.item!=null||a.set!=null||a.clear_done)return{error:'pad: add new to-dos in a call of its own.'};
    const ts=a.add.map(t=>String(t).replace(/[\r\n\t]+/g,' ').trim()).filter(Boolean);
    if(!ts.length)return{error:'pad: add needs the to-do text.'};
    if(PAD.items.length+ts.length>PAD_MAX)return{error:'pad: the list holds at most '+PAD_MAX+' to-dos. Clear the done ones first.'};
    for(const t of ts)PAD.items.push(padNew(t,{due:a.due??null,nova:true}));
    padChanged();log.info('nova','pad',{op:'add',n:ts.length});
    return{ok:true,said:ts.length===1?'Added.'+(a.due?dueSay(a.due):'')+left():'Added '+ts.length+'.'};
  }
  if(a.clear_done){
    const n=PAD.items.filter(i=>i.done).length;PAD.items=PAD.items.filter(i=>!i.done);
    padChanged();log.info('nova','pad',{op:'clear',n});
    return{ok:true,said:'Cleared '+n+' done.'};
  }
  if(a.item!=null||a.set!=null){
    if(a.item==null)return{error:'pad: set needs item, the to-do (its number or words).'};
    const set=a.set??(a.due!=null?'due':null);
    if(!set)return{error:'pad: say what to do with it: set done, open, remove or due.'};
    const f=padFind(a.item);if(!f.item)return f;
    const it=f.item;
    if(set==='done'){it.done=true;padChanged();log.info('nova','pad',{op:'done',n:1});return{ok:true,said:'Marked done.'+left()};}
    if(set==='open'){it.done=false;padChanged();log.info('nova','pad',{op:'open',n:1});return{ok:true,said:'Back on the list.'};}
    if(set==='remove'){PAD.items=PAD.items.filter(i=>i!==it);padChanged();log.info('nova','pad',{op:'remove',n:1});return{ok:true,said:'Removed.'};}
    if(set==='due'){if(a.due==null)return{error:PAD_DUE_BAD};it.due=a.due;padChanged();log.info('nova','pad',{op:'due',n:1});return{ok:true,said:'Due '+padDueWord(a.due).text+'.'};}
    return{error:'pad: set must be done, open, remove or due.'};
  }
  /* a read: the counts to say, and at most PAD_READ open lines as data */
  log.info('nova','pad',{op:'read',n:PAD.items.length});
  if(!PAD.items.length)return{ok:true,said:'The list is empty.'};
  const od=PAD.items.filter(padOverdue).length,td=PAD.items.filter(padToday).length;
  const said=[padLeft()+' left',od?od+' overdue':'',td?td+' due today':''].filter(Boolean).join(', ')+'.';
  const open=PAD.items.map((i,k)=>[i,k+1]).filter(([i])=>!i.done).slice(0,PAD_READ);
  if(!open.length)return{ok:true,said};
  /* the wrapped lines always fit novaResult's plan (PAD_PLAN) with the closing tag, also after novaUntrusted's
     escaping: each to-do's text is cut shorter until they do */
  let cap=PAD_TEXT,plan;
  do{plan=novaUntrusted(open.map(([i,n])=>n+'. '+i.t.slice(0,cap)+(i.t.length>cap?'...':'')+(i.due?' (due '+padDueWord(i.due).text+')':'')).join('\n'),'pad');cap-=20;}
  while(plan.length>PAD_PLAN&&cap>0);
  return{ok:true,said:said+' '+NOVA_UNTRUSTED_NOTE,plan};
}

/* ---- the due button's cycle: No date, Today 17:00, Tomorrow, the coming Friday (at least two days on), No date; an
   overdue day goes to No date ---- */
function padCycle(due){
  const p=padDueParts(due);if(!p)return padYmd(new Date(nsClock()))+'T17:00';
  const dd=padDays(p.day),n=new Date(nsClock()),day=k=>{const d=new Date(n.getFullYear(),n.getMonth(),n.getDate()+k);return padYmd(d);};
  if(dd===0)return day(1);
  if(dd===1){let k=2;while(new Date(n.getFullYear(),n.getMonth(),n.getDate()+k).getDay()!==5)k++;return day(k);}
  return null;
}

/* ---- Send to Claude ---- */
const padWin=wid=>tiles.find(o=>o.wid===wid&&tfLive(o))||null;
/* where a to-do went, when that window is still there */
function padSentWin(i){return i.sent?padWin(i.sent.wid):null;}
/* a window closed: its rows drop their Claude line */
function padGone(wid){
  let n=0;for(const i of PAD.items)if(i.sent?.wid===wid){i.sent=null;n++;}
  if(n)padChanged();
}
/* the menu under the row's button: the live Claude windows, front first (state and bar number as hints), then a new
   one in the sidebar folder */
function padSend(id,at){
  const it=PAD.items.find(i=>i.id===id);if(!it||it.done)return;
  const r=(at?.isConnected&&at.getClientRects().length?at:NS.layer).getBoundingClientRect();
  const z=o=>+o.el.style.zIndex||0,wins=tiles.filter(tfLive).sort((a,b)=>z(b)-z(a));
  const item=w=>{const n=hkOrder().indexOf(w)+1;
    return['✻',ckName(w),CLAUDE,()=>{padSendTo(it,w).catch(()=>{});},[CK_LABEL[w.ag?.st]||'',n?'window '+n:''].filter(Boolean).join(', ')];};
  const groups=[];
  if(wins.length)groups.push({items:wins.map(item)});
  groups.push({items:[['✻','New Claude window in '+baseName(rootPath),CLAUDE,()=>{padOpenSend(it).catch(()=>{});}]]});
  const m=openMenu(r.left,r.bottom+6,{title:'Send to Claude',noShells:true,groups});m.dataset.from='ns-pad';
}
const padNo=why=>{toast(why,4000);return{error:why};};
/* the to-do into Claude window w's input as one paste, never Enter (novaPasteNoEnter). A working Claude is waited for
   (TF_WAIT, the screen read again right before); a prompt the user sends there meanwhile, the to-do ticked or removed,
   or the window closing calls it off */
async function padSendTo(it,w){
  if(PAD_SENDING.has(it.id))return padNo('Helm is still sending this to-do.');
  PAD_SENDING.add(it.id);
  try{
    const t0=Date.now(),p0=w.ckPrompts||0;let told=false;
    for(;;){
      if(!PAD.items.includes(it)||it.done)return{error:'gone'};
      if((w.ckPrompts||0)>p0)return padNo('You sent Claude in '+ckName(w)+' a prompt yourself, so nothing was typed');
      const r=novaPasteNoEnter(w,it.t);
      if(r.ok){
        it.sent={wid:w.wid,p0:w.ckPrompts||0,st:'input'};
        /* closing the window drops the rows' Claude line (onClose: closeTile runs it once; t.stop is for springs and
           runs on every drag, resize or minimize) */
        if(!w.padClose){w.padClose=true;const oc=w.onClose;w.onClose=()=>{try{oc?.();}finally{padGone(w.wid);}};}
        padChanged();hkShow(w);
        log.info('nova','pad',{op:'send',n:1});
        const said='Pasted into Claude in '+ckName(w)+'. Not sent: press Enter there.';toast(said);return{ok:true,said};
      }
      if(!r.wait)return padNo(r.why+' Nothing was typed.');
      if(Date.now()-t0>=TF_WAIT)return padNo('Claude in '+ckName(w)+' was not done after 30 seconds, so nothing was typed');
      if(!told){told=true;toast('Waiting for Claude in '+ckName(w)+' to finish',TF_WAIT,{untapped:true});}
      await ckSleep(400);
    }
  }finally{PAD_SENDING.delete(it.id);}
}
/* a new Claude window in the sidebar folder; the to-do goes in once Claude sits idle at its input box, at most TF_WAIT */
async function padOpenSend(it){
  const w=openAgent(rootPath,{cmd:CK.agentCmd()});bringToFront(w);ping(w);
  const name=ckName(w),t0=Date.now(),p0=w.ckPrompts||0;
  while(Date.now()-t0<TF_WAIT){
    await ckSleep(400);
    if(!PAD.items.includes(it)||it.done)return{error:'gone'};
    if((w.ckPrompts||0)>p0)return padNo('You sent Claude in '+name+' a prompt yourself, so nothing was typed');
    const r=novaClaudeReady(w);
    if(r.ok)return padSendTo(it,w);
    if(!r.wait)return padNo(r.why+' Nothing was typed.');
  }
  return padNo('Claude in '+name+' was not ready after 30 seconds, so nothing was typed');
}
/* from ckApply, on a state change only: the rows sent to window t follow it. In Claude's input until a prompt is sent
   there and Claude works; working until it is done (or idle); the line goes when Claude ends */
function nsAgentState(t,prev,st){
  try{
    let ch=false;
    for(const i of PAD.items){
      const s=i.sent;if(!s||s.wid!==t.wid)continue;
      if(st==='ended'||!tfLive(t)){i.sent=null;ch=true;}
      else if(s.st==='input'&&st==='working'&&(t.ckPrompts||0)>s.p0){s.st='working';ch=true;}
      else if(s.st==='working'&&(st==='done'||st==='idle'||st==='failed')){s.st='done';ch=true;}
    }
    if(ch)padChanged();
  }catch(e){log.warn('nova','pad state failed',{reason:e?.message??String(e)});}
}

/* ---- the card ---- */
const PAD_IC={
  pad:nsSv('<path d="M4 2.5h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/><path d="M5.5 6.5l1.2 1.2L9 5.4M5.5 10.5h5"/>'),
  check:nsSv('<path d="M3.5 8.5l3 3 6-6.5" stroke-width="2.2"/>'),
  ok:nsSv('<path d="M3.5 8.5l3 3 6-6.5"/>'),
  mic:nsSv('<rect x="6" y="2" width="4" height="7.5" rx="2"/><path d="M3.8 8a4.2 4.2 0 0 0 8.4 0M8 12.2V14"/>'),
  cli:nsSv('<path d="M2.5 8h8M7.5 4.5L11 8l-3.5 3.5M13.5 3v10"/>')};
const padEl=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
/* the frame once (the add field keeps its focus and what is typed across repaints), then the ring, the summary and
   the rows */
function padBody(b){
  if(!b._pd){
    b._pd=true;b.classList.add('ns-q');
    b.innerHTML=`<div class="ns-pd-hd"><span class="ns-pd-ring"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="tr" cx="18" cy="18" r="15.5" pathLength="100"/><circle class="pg" cx="18" cy="18" r="15.5" pathLength="100"/></svg><b></b></span>`+
      `<div class="ns-pd-sum"><b></b><small></small></div></div><ul class="ns-pd-l"></ul>`+
      `<label class="ns-add"><input type="text" dir="auto" maxlength="${PAD_TEXT}" placeholder="Add a to-do" aria-label="Add a to-do" data-key="nova.cardadd"><span>${PAD_IC.mic}or say it</span></label>`;
    hkHint(b.querySelector('.ns-add input'));
    padWire(b);
  }
  padPaint(b);
}
function padPaint(b){
  /* a row whose window went away (closed while Helm did not see it) loses its Claude line */
  for(const i of PAD.items)if(i.sent&&!padSentWin(i))i.sent=null;
  const n=PAD.items.length,d=n-padLeft(),od=PAD.items.filter(padOverdue).length,td=PAD.items.filter(padToday).length;
  const cl=PAD.items.filter(i=>!i.done&&i.sent&&i.sent.st!=='done').length;
  b.querySelector('.ns-pd-ring .pg').style.strokeDashoffset=(100*(1-(n?d/n:0))).toFixed(2);
  b.querySelector('.ns-pd-ring b').textContent=d+'/'+n;
  b.querySelector('.ns-pd-sum b').textContent=d+' of '+n+' done';
  const sm=b.querySelector('.ns-pd-sum small'),parts=[];
  if(od){const e=padEl('em','od',od+' overdue');parts.push(e);}
  if(td)parts.push(td+' due today');
  if(cl)parts.push(cl+' with Claude');
  sm.replaceChildren();
  if(!parts.length)sm.textContent='Nothing due';
  else parts.forEach((p,k)=>{if(k)sm.append(' · ');sm.append(p);});
  const ul=b.querySelector('.ns-pd-l');
  ul.replaceChildren(...PAD.items.map((i,k)=>padRow(i,k+1)));
}
function padRow(i,n){
  const li=padEl('li');li.dataset.id=i.id;li.setAttribute('dir','auto');
  const w=padSentWin(i),cs=w?i.sent.st:'';
  li.className=(i.done?'done':'')+(cs?' cl-'+cs:'');
  const cb=padEl('button','ns-pd-cb');cb.type='button';cb.dataset.pd='tick';cb.setAttribute('aria-label','Tick to-do '+n);cb.setAttribute('aria-pressed',String(i.done));cb.innerHTML=PAD_IC.check;
  const m=padEl('div','ns-pd-m'),tx=padEl('span','ns-pd-tx',i.t);tx.setAttribute('dir','auto');
  const meta=padEl('span','ns-pd-meta'),dw=padDueWord(i.due);
  const due=padEl('button','ns-pd-due'+(i.due?(dw.cls?' '+dw.cls:''):' none'),dw.text);due.type='button';due.dataset.pd='due';
  due.title='Change the date';due.setAttribute('aria-label','Due date of to-do '+n);
  meta.append(due);
  if(i.nova){const f=padEl('span','ns-pd-from');f.innerHTML=PAD_IC.mic;f.append('From Nova');meta.append(f);}
  if(w){
    const name=ckName(w),c=padEl('span','ns-pd-cl'+(cs==='done'?' ok':''));
    if(cs==='working'){c.append(padEl('i'),'Claude in '+name+', working');}
    else if(cs==='done'){c.innerHTML=PAD_IC.ok;c.append('Claude finished, check it');}
    else c.textContent="In Claude's input in "+name;
    meta.append(c);
  }
  m.append(tx,meta);li.append(cb,m);
  if(!i.done&&cs!=='working'){
    const s=padEl('button','ns-pd-send');s.type='button';s.dataset.pd='send';s.title='Send to Claude';s.setAttribute('aria-label','Send to-do '+n+' to Claude');
    s.innerHTML=PAD_IC.cli;s.append(padEl('span',null,'Send to Claude'));li.append(s);
  }
  return li;
}
/* the card's clicks and its add field (once per card body) */
function padWire(b){
  b.addEventListener('click',e=>{
    const btn=e.target.closest('[data-pd]'),li=btn?.closest('li'),it=li&&PAD.items.find(i=>i.id===li.dataset.id);if(!it)return;
    const k=btn.dataset.pd;
    if(k==='tick'){
      it.done=!it.done;padChanged();log.info('nova','pad',{op:it.done?'done':'open',n:1});
      /* the tick pops once the row is painted again */
      if(!RM.matches)requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const cb=b.querySelector(`li[data-id="${CSS.escape(it.id)}"] .ns-pd-cb`);
        cb?.animate([{transform:'scale(.8)'},{transform:'none'}],{duration:NS_SP.dur,easing:NS_SP.easing});}));
    }else if(k==='due'){it.due=padCycle(it.due);padChanged();log.info('nova','pad',{op:'due',n:1});}
    else if(k==='send')padSend(it.id,btn);
  });
  const inp=b.querySelector('.ns-add input');
  /* keys: nova.cardadd
     Enter in the add field adds the to-do; the field keeps the keys for the next one */
  inp.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
    e.preventDefault();e.stopPropagation();
    const t=inp.value.replace(/[\r\n\t]+/g,' ').trim();if(!t)return;
    if(PAD.items.length>=PAD_MAX){toast('The list holds at most '+PAD_MAX+' to-dos. Clear the done ones first.',4000);return;}
    const it=padNew(t);PAD.items.push(it);inp.value='';padChanged();log.info('nova','pad',{op:'add',n:1});
    if(!RM.matches)requestAnimationFrame(()=>requestAnimationFrame(()=>{
      b.querySelector(`li[data-id="${CSS.escape(it.id)}"]`)?.animate([{opacity:0,transform:'translateY(-4px)'},{opacity:1,transform:'none'}],{duration:220,easing:NS_OUT});}));
  });
}

nsReg('pad',{
  title:'To-dos',icon:PAD_IC.pad,color:'var(--yellow)',w:350,
  label:()=>padLeft()+' left',tip:()=>'To-dos, '+padLeft()+' left',meta:()=>padLeft()+' left',
  body:b=>padBody(b),
  line:'the to-do list. args: add (list), due (YYYY-MM-DD), item (number or words) with set (done, open, remove, due), clear_done',
  params:{type:'object',properties:{add:{type:'array',items:{type:'string'}},due:{type:'string'},item:{type:'string'},set:{type:'string',enum:['done','open','remove','due']},clear_done:{type:'boolean'}}},
  act:(a,ctx)=>padAct(a,ctx),
  /* What Nova did (memory only): what the call did, never a to-do's text */
  nd:a=>Array.isArray(a.add)?'Pad: added '+a.add.length:a.clear_done?'Pad: cleared done':
    a.set?{done:'Pad: marked done',open:'Pad: back on the list',remove:'Pad: removed',due:'Pad: new date'}[a.set]||'Pad':a.due?'Pad: new date':'Pad: read'});
try{padLoad();}catch(e){PAD=PAD_DEF();log.error('nova','pad could not start',{reason:e?.message??String(e)});}
