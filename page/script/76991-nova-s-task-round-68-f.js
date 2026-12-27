/* ==================== Nova AI's hand off task card (round 68 F): a task followed through its Claude window ====================
   The kind 'task' of Nova AI's surface (plan docs/superpowers/plans/2026-12-11-nova-surface-slice-6.md, Task 1, rulings
   T9 to T11, T13, T14, T16, T17 and T19; mockups/round68/f-plan-handoff.html's tkBody, the user's pick; style part 280).
   A task is what Nova AI handed to Claude: {id:'t'+n, text, wid, top, name, at, st, why, p0, p1, sentAt, endAt, ans} in
   TK.list, newest first, memory only except the waiting and held ones (Task 3: TK_KEY keeps {id, text, top, at}). st is one of wait, held, typing,
   sent, work, ask, done, fail, gone, off. It follows its window from the cockpit's own state changes (ckApply calls
   tkAgentState beside nsAgentState, and tkSeen when what the cockpit shows changed; closeTile calls tkGone beside
   dgGone): sent or typing to work on working (only once a prompt was sent there since the task was made, p0), to ask
   on waiting; work and ask swap; work or ask to done on done or idle, fail on failed, gone on ended or a close. A done
   task goes back to work when its window works again and no prompt was typed there since the task's own (p1). Never
   per output chunk or frame: the card repaints through nsPaintSoon('task') from a state change, a signature change of
   ckApply or the user's click.
   The card shows the live question through dgAskBox (read from t.ag.ask at paint time, never kept) and keeps on the box
   the hash of the key it was drawn for (data-askh); its buttons answer only through nsAnswer (part 7693): the user's
   trusted click, never while Nova AI presses, only while the window still waits on that same question, through
   ckTryAnswer with the live key. Nova AI never presses them (SEE_ANSWER, NOVA_PRESS_NEVER) and the card body is .ns-q
   (SEE_QUIET). Text goes in as text only (dir=auto); aria-labels and tips are fixed words, window names and numbers.
   show task reads fixed words, counts and window names; Claude's current step goes to Gemini only inside
   novaUntrusted. Never the question, its options, an answer or the task text. Logs: task {op, n, ms} only.
   TK is a var: ckApply can run before this part (T19), so every hook starts with if(!TK)return. */
var TK={list:[],cur:null,seq:0,settle:5000,sentStale:30000,pumpT:0,pumpAt:0,retryT:0};
const TK_KEY='canvas-terminal-nova-tasks',TK_MAX=30,TK_WAIT_MAX=5,TK_TTL=12*3600e3,TK_RETRY=15000,TK_STEP=120;
const TK_IC={task:nsSv('<rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/><path d="M5.5 8.2l1.8 1.8 3.4-3.8"/>')};
const TK_LABEL={wait:'Queued',held:'Queued',typing:'Sent',sent:'Sent',work:'Working',ask:'Waits',done:'Done',fail:'Failed',gone:'Closed',off:'Not sent'};
const TK_WORD={wait:'waits until Claude is free',held:'waits for you',typing:'sending',sent:'sent',work:'working',ask:'waiting for you',done:'done',
  fail:'failed',gone:'window closed',off:'not sent'};
const TK_DONE={chime:'When it is done: chime and glow, Nova AI says it in a talk',speak:'When it is done: Nova AI says it',off:'When it is done: nothing'};
const TK_STEPS=['Sent','Working','Waiting for you','Done'];
const tkActive=x=>!!x&&['wait','held','typing','sent','work','ask'].includes(x.st);
/* the task the card follows: TK.cur's, else the newest active one, else the newest */
function tkCur(){
  if(!TK)return null;
  return TK.list.find(x=>x.id===TK.cur)||TK.list.find(tkActive)||TK.list[0]||null;
}
const tkWin=x=>x&&x.wid!=null?tiles.find(t=>t.wid===x.wid&&tfLive(t))||null:null;
/* Claude's current step, as the drawer reads it (450's hover card): the to-do's when the task is empty or one word */
function tkStep(t){
  const a=t?.ag;if(!a)return '';
  const s=a.todo?.cur&&(!a.task||/^\w+$/.test(a.task))?a.todo.cur:a.task;
  return s?plText(s,TK_STEP):'';
}
const tkTook=x=>plTook((x.endAt||nsClock())-(x.sentAt||x.at));
/* a task of that window finished (done or failed) within the last 15 s (the digest's line, T12) */
/* a declaration, not a const: dgLine (part 7693) may ask before this part ran (T19) */
function tkDoneIn(wid){return !!TK&&TK.list.some(x=>x.wid===wid&&(x.st==='done'||x.st==='fail')&&nsClock()-(x.endAt||0)<=15000);}
const tkWaiting=()=>TK.list.filter(x=>x.st==='wait'||x.st==='held').length;
/* the log: the op, how many wait, and ms from sent to done; nothing else (T17) */
function tkLog(op,ms){const d={op,n:tkWaiting()};if(ms!=null)d.ms=Math.max(0,Math.round(ms));log.info('nova','task',d);}
/* a new task (t: its window, or null for one that waits for a window), newest first and followed by the card; the
   list keeps TK_MAX, dropping finished ones oldest first, never an active one */
function tkMake(t,top,text,st){
  const now=nsClock(),s=st||'wait';
  const x={id:'t'+(++TK.seq),text:String(text??''),wid:t?.wid??null,top:String(top||t?.cwd||''),name:t?ckName(t):baseName(String(top||'')),at:now,st:s,
    why:'',p0:t?(t.ckPrompts||0):0,p1:-1,sentAt:s==='typing'||s==='sent'?now:0,endAt:0,ans:''};
  TK.list.unshift(x);TK.cur=x.id;
  for(let i=TK.list.length-1;TK.list.length>TK_MAX&&i>=0;i--)if(!tkActive(TK.list[i]))TK.list.splice(i,1);
  tkLog('made');
  nsPaintSoon('task');
  return x;
}
/* one task's new state: repaints and logs its op once */
function tkSet(x,st){
  if(x.st===st)return;
  x.st=st;
  if(st==='done'||st==='fail'||st==='gone')x.endAt=nsClock();
  else if(st==='work'||st==='ask')x.endAt=0;
  const op={work:'working',ask:'asked',done:'done',fail:'failed',gone:'gone'}[st];
  if(op)tkLog(op,st==='done'||st==='fail'?x.endAt-(x.sentAt||x.at):undefined);
  nsPaintSoon('task');
}
/* from ckApply, on a state change only (T9) */
function tkAgentState(t,prev,st){
  if(!TK)return;
  try{
    for(const x of TK.list){
      if(x.wid==null||x.wid!==t.wid)continue;
      const n=t.ckPrompts||0;
      if(st==='ended'||!tfLive(t)){if(['typing','sent','work','ask'].includes(x.st))tkSet(x,'gone');continue;}
      if(x.st==='typing'||x.st==='sent'){
        /* only Claude's turn after a prompt sent there since the task was made is the task's */
        if(n<=x.p0)continue;
        if(!x.sentAt)x.sentAt=nsClock();
        if(st==='working'){x.p1=n;tkSet(x,'work');}
        else if(st==='waiting'){x.p1=n;tkSet(x,'ask');}
        /* a turn so short the cockpit never read it working: it ended, so the task is done */
        else if(st==='done'||st==='idle'){x.p1=n;tkSet(x,'done');}
        else if(st==='failed'){x.p1=n;tkSet(x,'fail');}
      }else if(x.st==='work'||x.st==='ask'){
        if(st==='working')tkSet(x,'work');
        else if(st==='waiting')tkSet(x,'ask');
        else if(st==='done'||st==='idle')tkSet(x,'done');
        else if(st==='failed')tkSet(x,'fail');
      }else if(x.st==='done'&&st==='working'&&n===x.p1)tkSet(x,'work');
    }
    /* a task waits for this window (Task 3): it may be free once it settled in idle or done; ended, the pump drops it */
    if(TK.list.some(x=>x.st==='wait'&&x.wid===t.wid)){
      if(st==='idle'||st==='done')tkPumpArm(TK.settle);
      else if(st==='ended')tkPumpArm(0);
    }
  }catch(e){log.warn('nova','task state failed',{reason:e?.message??String(e)});}
}
/* from ckApply when what the cockpit shows changed (its signature): a followed window's step or question repaints */
function tkSeen(t){
  if(!TK||!NS.chips.has('task'))return;
  const x=tkCur();
  if(x&&x.wid!=null&&x.wid===t.wid)nsPaintSoon('task');
}
/* from closeTile, once the window is out of tiles: its tasks that were sent, working or asking end */
function tkGone(t){
  if(!TK||t?.wid==null)return;
  try{
    let w=0;
    for(const x of TK.list){
      if(x.wid!==t.wid)continue;
      if(['typing','sent','work','ask'].includes(x.st))tkSet(x,'gone');
      /* a task that waited for it never goes anywhere else (Task 3) */
      else if(x.st==='wait'){tkOff(x,'Its window closed.','gone');w++;}
    }
    if(w)tkSave();
  }catch(e){log.warn('nova','task state failed',{reason:e?.message??String(e)});}
}

/* ---- the hand-off (Task 2: send_to_claude and open_claude in part 670) ---- */
/* a hand-off's card (T2): the user's own request, so it opens with the fresh ring and never the focus; inside a plan
   step, or while Settings, the Control center, Ship, What's new, a question, the search bar, a menu or the tour is
   up, only the chip lands (the gold dot and a ping). An open card only gets the fresh ring */
function tkLand(x,ctx){
  if(!TK||!x)return '';
  const c=NS.chips.get('task');
  if(c?.card&&!c.closing){nsFresh(c.card);nsPaintSoon('task');return 'open';}
  if(ctx?.plan||hkCovered()||SP.open||menu||ONB){nsChip('task',{asked:false,by:'nova'});return 'chip';}
  nsChip('task',{asked:true,by:'nova'});nsOpen('task',{fresh:true});
  return 'open';
}
/* the text went in (novaType wrote it; its Enter follows): the prompts before it are p0, its own will be p0+1 */
function tkTyped(x,t){
  if(!TK||!x||!t)return;
  x.p0=t.ckPrompts||0;x.p1=x.p0+1;x.sentAt=nsClock();x.why='';
  x.st='sent';x.endAt=0;
  tkLog('typed');
  nsPaintSoon('task');
}
/* Nova AI gave up on it, or no Enter went (a menu came up): not sent, with the words it said why. A task already ended
   (a closed window, Claude ended) keeps its state */
function tkOff(x,why,op='dropped'){
  if(!TK||!x||!tkActive(x))return;
  x.st='off';x.why=String(why||'').slice(0,240);x.endAt=nsClock();
  tkLog(op);
  nsPaintSoon('task');
}

/* ---- waiting tasks (Task 3, rulings T3, T4, T6 to T8): when_free, the pump, the store and a restart ----
   A task waits for a busy window only when Nova AI's call said when_free and Nova checked the user's own yes for that
   text and window (novaApprove, "I approve waiting", in part 670; T3), or after the user's own trusted click on Keep
   waiting (T7). Held ones expire after TK_TTL too (the pump, tkSave, tkKeep). It goes in only through
   tkFree (Nova AI on; its own window, never another of the project; idle or done at the input box as novaClaudeReady
   reads the screen again; settled there and nothing typed for TK.settle; no dictation; nothing else of that window in
   flight; oldest first) and novaType. The pump runs from tkAgentState (a change to idle or done, after TK.settle), a
   retry every TK_RETRY while one waits, and the user's Keep waiting; never per output chunk or frame. The store keeps
   only waiting and held tasks as {id, text, top, at} (T8); after a restart they come back held (T7). */
const tkWaitOf=()=>TK.list.filter(x=>x.st==='wait'||x.st==='held');
/* the store: written on every change of a waiting or held task, oldest first */
function tkSave(){
  if(!TK)return;
  const now=nsClock();
  store.set(TK_KEY,{v:1,wait:tkWaitOf().filter(x=>now-x.at<=TK_TTL).slice(0,TK_WAIT_MAX).reverse().map(x=>({id:x.id,text:x.text,top:x.top,at:x.at}))});
}
/* at start (the kind's init): the stored tasks, checked and cleaned again, come back held; nothing goes in until the
   user's click on Keep waiting */
function tkLoad(){
  if(!TK)return;
  const raw=store.get(TK_KEY);if(raw==null)return;
  const now=nsClock(),l=Array.isArray(raw?.wait)?raw.wait:[];
  let ok=l.filter(e=>e&&typeof e==='object'&&typeof e.id==='string'&&/^t\d+$/.test(e.id)&&typeof e.text==='string'&&e.text.trim()&&
    typeof e.top==='string'&&e.top&&typeof e.at==='number'&&isFinite(e.at)&&e.at<=now);
  const old=ok.filter(e=>now-e.at>TK_TTL);
  ok=ok.filter(e=>now-e.at<=TK_TTL).sort((a,b)=>b.at-a.at).slice(0,TK_WAIT_MAX).reverse();
  for(const e of old)tkLog('expired');
  let n=0;
  for(const e of ok){
    const text=novaClean(e.text);if(!text)continue;
    const x=tkMake(null,e.top.slice(0,1024),text,'held');x.at=e.at;n++;
  }
  if(n){nsChip('task',{quiet:true});tkLog('held');}
  tkSave();tkRetry();
}
/* the busy branch of send_to_claude with when_free (the user agreed to wait): the task waits for window t */
function tkQueue(t,text,ctx){
  if(tkWaitOf().length>=TK_WAIT_MAX)return{error:'Five tasks already wait. Drop one on the card first.'};
  const x=tkMake(t,projOf(t.cwd)?.top||t.cwd,text,'wait');
  tkSave();
  try{tkLand(x,ctx);}catch(e){log.warn('nova','task state failed',{reason:e?.message??String(e)});}
  tkPumpArm(TK.settle);tkRetry();
  tkLog('queued');
  return{ok:true,queued:true,task:x.id,said:'Claude in '+ckName(t)+' is busy, so the task waits on the card and goes in once Claude is free.'};
}
/* may a waiting task go into window t now? {ok:true}, or {why, end} (end: closed or ended, the task is dropped), or
   {why, ms} (it settles in ms: the pump looks again then) */
/* a sent task whose turn ended unseen (done to done, or idle, with no state change to follow): once its window sits
   idle or done at the box TK.sentStale after it was sent, it is done, so nothing behind it (the queue, a model switch:
   part 755) waits on it for 12 h */
function tkSweep(t){
  if(!TK||!t)return;
  if(t.ag?.st==='idle'||t.ag?.st==='done')for(const x of TK.list)if(x.wid===t.wid&&x.st==='sent'&&nsClock()-(x.sentAt||x.at)>=TK.sentStale){x.p1=t.ckPrompts||0;tkSet(x,'done');}
}
function tkFree(t){
  if(!t||!tiles.includes(t)||t.state==='dead'||!t.sess||t.el?.classList.contains('closing'))return{why:'Its window closed.',end:true};
  if(t.ag?.st==='ended')return{why:'Claude ended there.',end:true};
  if(SET.nova===false)return{why:'Nova AI is off.'};
  tkSweep(t);
  /* one task in flight per window */
  if(TK.list.some(x=>x.wid===t.wid&&['typing','sent','work','ask'].includes(x.st)))return{why:'Another task is in flight there.'};
  if(t.mic&&t.mic.st!=='idle')return{why:'Talk dictates there.'};
  /* Nova AI switches its model or effort (claude_model, part 755): never a task between /model and /effort */
  if(t.clmOn)return{why:'Nova AI is switching Claude there.',ms:250};
  const r=novaClaudeReady(t);
  if(!r.ok){if(t.ag?.st==='ended')return{why:'Claude ended there.',end:true};return{why:'Not free.'};}
  const now=Date.now(),idle=now-(t.ag?.since||0),typed=now-(t.ckTypedAt||0),left=TK.settle-Math.min(idle,typed);
  if(left>0)return{why:'Not settled.',ms:left};
  return{ok:true};
}
/* the retry: every TK_RETRY, only while a task waits */
function tkRetry(){
  if(!TK)return;
  /* held ones too: they expire after TK_TTL as the waiting ones do */
  if(!TK.list.some(x=>x.st==='wait'||x.st==='held')){clearTimeout(TK.retryT);TK.retryT=0;return;}
  if(!TK.retryT)TK.retryT=setTimeout(()=>{TK.retryT=0;tkPump();},TK_RETRY);
}
/* the pump in ms (an earlier one already armed stays) */
function tkPumpArm(ms){
  if(!TK)return;
  const at=Date.now()+Math.max(0,ms||0);
  if(TK.pumpT&&TK.pumpAt<=at)return;
  clearTimeout(TK.pumpT);TK.pumpAt=at;
  TK.pumpT=setTimeout(()=>{TK.pumpT=0;TK.pumpAt=0;tkPump();},Math.max(0,ms||0));
}
/* each window's oldest waiting task: in when its window is free, dropped when it closed or Claude ended there, or when
   it waited TK_TTL; else it waits on */
function tkPump(){
  if(!TK)return;
  let soon=Infinity;
  try{
    const now=nsClock(),seen=new Set();
    for(const x of [...TK.list].reverse()){
      if(x.st!=='wait'&&x.st!=='held')continue;
      if(now-x.at>TK_TTL){tkOff(x,'it waited 12 hours.','expired');tkSave();continue;}
      if(x.st==='held')continue;
      if(seen.has(x.wid))continue;
      const t=tiles.find(o=>o.wid!=null&&o.wid===x.wid)||null,f=tkFree(t);
      if(f.end){tkOff(x,f.why,'gone');tkSave();continue;}
      seen.add(x.wid);
      if(f.ok){novaTypeTask(t,x.text,x);tkSave();continue;}
      if(f.ms)soon=Math.min(soon,f.ms);
    }
  }catch(e){log.warn('nova','task pump failed',{reason:e?.message??String(e)});}
  if(soon<Infinity)tkPumpArm(soon);
  clearTimeout(TK.retryT);TK.retryT=0;tkRetry();
}
/* Keep waiting on a held task: only the user's own trusted click (nvUserCtx; Nova AI cannot press it, NOVA_PRESS_NEVER).
   The task goes to the Claude window in its project (the front one, else the first in the bar) and waits again */
function tkKeep(e,x){
  if(!nvUserCtx(e)||!x||x.st!=='held')return;
  if(nsClock()-x.at>TK_TTL){tkOff(x,'it waited 12 hours.','expired');tkSave();toast('That task waited 12 hours, so it was dropped.');return;}
  const l=novaClaudes().filter(t=>tfLive(t)&&(projOf(t.cwd)?.top||t.cwd)===x.top);
  const t=l.includes(front)?front:l[0];
  if(!t){toast('Open Claude in '+baseName(x.top)+' first.');return;}
  x.wid=t.wid;x.name=ckName(t);x.p0=t.ckPrompts||0;x.st='wait';
  tkLog('kept');
  tkSave();nsPaintSoon('task');
  toast('The task waits for Claude in '+x.name+'.');
  tkPumpArm(0);tkRetry();
}
/* Drop it (the user's click, or show task cancel): only a task that still waits; nothing was sent */
function tkDrop(x,by){
  if(!x||(x.st!=='wait'&&x.st!=='held'))return false;
  tkOff(x,'you dropped it.','dropped');
  tkSave();
  return true;
}

/* ---- answering Claude on the card ---- */
/* an answer button of the followed task's question: nsAnswer's checks (part 7693), then the label the user clicked is
   kept in memory for the done line, and the task works again */
function tkAnswer(ev,btn){
  if(!ev.isTrusted||NOVA.pressing)return;
  /* the task the box was drawn for (data-tid), still the one on the card and still in the same window; else nothing */
  const q=btn.closest('.ns-dg-q'),x=TK.list.find(y=>y.id===q?.dataset.tid);
  if(!x||x!==tkCur()||x.wid==null||String(x.wid)!==q.dataset.wid){toast('The question changed. Read it again before answering',3600);nsPaintSoon('task');return;}
  const t=tkWin(x);if(!t){toast('That window is closed.');nsPaintSoon('task');return;}
  const askH=Number(q.dataset.askh);
  const said=btn.textContent;
  if(!nsAnswer(ev,btn,t,askH)){nsPaintSoon('task');return;}
  x.ans=said;
  tkLog('answered');
  if(x.st==='ask')tkSet(x,'work');else nsPaintSoon('task');
}

/* ---- show task ---- */
const tkOthers=x=>{
  const o=TK.list.filter(y=>y!==x);
  const parts=[[o.filter(y=>['typing','sent','work','ask'].includes(y.st)).length,'working'],[o.filter(y=>y.st==='wait'||y.st==='held').length,'waiting'],
    [o.filter(y=>y.st==='done').length,'done']].filter(p=>p[0]>0).map(p=>p[0]+' '+p[1]);
  if(!o.length)return '';
  return ' '+novaS(o.length,'other task','other tasks')+(parts.length?': '+parts.join(', '):'')+'.';
};
/* what Nova AI reads of a task: fixed words and the window name; Claude's step only inside the untrusted block (T11) */
function tkRead(x){
  const n='Claude in '+String(x.name||'').slice(0,80);let s;
  if(x.st==='work'){
    s=n+' is working on it.'+tkOthers(x);
    /* Claude's step last and only whole: novaResult cuts said at 400, and the untrusted block keeps its closing tag */
    const step=tkStep(tkWin(x));
    if(step){const tail=' '+NOVA_UNTRUSTED_NOTE+' Its step: '+novaUntrusted('Claude now: '+step,'claude');if(s.length+tail.length<=400)s+=tail;}
    return s;
  }
  else if(x.st==='ask')s=n+' asks the user something. The question is on the card; only the user answers it.';
  else if(x.st==='done')s=n+' finished it in '+tkTook(x)+'.';
  else if(x.st==='fail')s=n+' stopped on an error.';
  else if(x.st==='wait')s='It waits until '+n+' is free.';
  else if(x.st==='held')s='Nova restarted, so it waits for the user on the card.';
  else if(x.st==='typing'||x.st==='sent')s='Sent to '+n+'.';
  else if(x.st==='gone')s='Its window closed.';
  else s='It was not sent.';
  return s+tkOthers(x);
}
/* show task: no args reads the followed task; task (an id or words) follows one first. Two close ones answer
   choices of ids, window names and states, never the text */
function tkAct(a,ctx){
  a=a||{};
  if(!TK.list.length)return novaBool(a.cancel)===true?{error:'Nothing to drop.'}:{ok:true,said:'No tasks handed to Claude.',shown:false};
  const s=novaStr(a.task);
  let x;
  if(s){
    if(/^t\d+$/i.test(s)){x=TK.list.find(y=>y.id===s.toLowerCase());if(!x)return{error:'No task has the id '+s.toLowerCase()+'.'};}
    else{
      const r=novaPick(s,TK.list.map(y=>({names:[y.text,y.name],label:y.id+' ('+y.name+', '+TK_WORD[y.st]+')',v:y})));
      if(r.choices)return{error:'More than one task fits. Which one?',choices:r.choices};
      if(!r.item)return{error:'No task fits those words.'};
      x=r.item;
    }
    TK.cur=x.id;nsPaintSoon('task');
  }else x=tkCur();
  /* cancel (Task 3): only a task that still waits; one sent cannot be taken back. Nothing here keeps a held task
     waiting: only the user's click on Keep waiting does that */
  if(novaBool(a.cancel)===true){
    if(tkDrop(x,'nova'))return{ok:true,said:'Dropped. It was not sent.'};
    if(!x||x.st==='off'||x.st==='gone')return{error:'Nothing to drop.'};
    return{error:'That task was sent already; Nova cannot take it back. Stopping Claude in its window stops it.'};
  }
  return{ok:true,said:tkRead(x)};
}

/* ---- the card (round 68 F, the mockup's tkBody; style part 280) ---- */
const TK_WIRED=new WeakSet();
function tkBtn(k,label,html,cls='ns-lk-b'){
  const b=plEl('button',cls);b.type='button';b.dataset.tk=k;b.setAttribute('aria-label',label);b.innerHTML=html;return b;
}
/* the stepper's place of a state: Sent, Working, Waiting for you, Done (-1: none of them) */
const tkStage=st=>({typing:0,sent:0,work:1,ask:2,done:3,fail:3})[st]??-1;
function tkStepper(x){
  const s=tkStage(x.st),ol=plEl('ol','ns-tk-st');
  TK_STEPS.forEach((w,i)=>{
    const fail=x.st==='fail'&&i===3,done=!fail&&(i<s||s===3),on=!done&&!fail&&i===s;
    const li=plEl('li',(done?'done':on?'on':'')+(i===2&&x.st==='ask'?' ask':'')+(fail?' fail':''));
    const d=plEl('span','ns-tk-d');
    if(fail)d.innerHTML=DG_IC.fail;
    else if(done)d.innerHTML=PL_IC.check;
    else if(on)d.innerHTML=i===2?PL_IC.wait:'<span class="ns-spin" aria-hidden="true"></span>';
    li.append(d,plEl('span','ns-tk-sl',fail?'Failed':w));
    ol.append(li);
  });
  return ol;
}
function tkNow(x,t){
  const n=x.name,box=plEl('div','ns-tk-now');
  const lab=(w,ic)=>{const l=plEl('span','ns-tk-lab');if(ic)l.innerHTML=ic;l.append(w);return l;};
  const spin=w=>{const l=plEl('span','ns-tk-nl');l.innerHTML='<span class="ns-spin" aria-hidden="true"></span>';l.append(plEl('span','',w,true));return l;};
  if(x.st==='typing')box.append(spin('Typing the task into Claude in '+n));
  else if(x.st==='sent')box.append(spin('Sent. Waiting for Claude in '+n+' to start'));
  else if(x.st==='work')box.append(lab('Claude now'),plEl('span','ns-tk-nl',tkStep(t)||'Working',true));
  else if(x.st==='ask'){
    box.classList.add('ask');box.append(lab('Claude asks'));
    const a=t?.ag;
    /* the live question (T10): a hook's placeholder or none cannot be answered here */
    if(a&&a.st==='waiting'&&a.ask&&a.askKey&&a.ask.kind!=='hook'){const q=dgAskBox(t);q.dataset.askh=String(dgHash(a.askKey));q.dataset.tid=x.id;q.dataset.wid=String(t.wid);box.append(q);}
    else box.append(plEl('p','','Claude in '+n+' needs you. Jump to answer it there.',true));
  }
  else if(x.st==='done'){
    box.classList.add('done');box.append(lab('Done in '+tkTook(x),PL_IC.ok),plEl('p','','Say "what did Claude do" for the details.'));
    if(x.ans)box.append(plEl('small','','You answered Claude: '+x.ans,true));
  }
  else if(x.st==='fail'){box.classList.add('fail');box.append(plEl('p','','Claude stopped on an error. Jump to look at it.'));}
  else if(x.st==='gone')box.append(plEl('p','','The window closed.'));
  else if(x.st==='off')box.append(plEl('p','','Not sent: '+x.why,true));
  else if(x.st==='wait'){
    const ab=plEl('div','ns-tk-ab');ab.append(tkBtn('drop','Drop it','<span>Drop it</span>'));
    box.append(plEl('p','','Waits until Claude in '+n+' is free.',true),ab);
  }else if(x.st==='held'){
    const ab=plEl('div','ns-tk-ab');ab.append(tkBtn('keep','Keep waiting','<span>Keep waiting</span>','ns-lk-b pri'),tkBtn('drop','Drop it','<span>Drop it</span>'));
    box.append(plEl('p','','Nova restarted, so this task waits for you.'),ab);
  }
  return box;
}
/* a row of Your other tasks: a button that makes the card follow it, then its jump */
function tkRow(y){
  const li=plEl('li');li.dataset.id=y.id;
  const f=tkBtn('follow','Task '+y.id.slice(1)+', '+TK_WORD[y.st],'','ns-tk-ob');
  const act=['typing','sent','work'].includes(y.st),waits=y.st==='wait'||y.st==='held';
  const os=plEl('span','ns-tk-os'+(y.st==='done'?' done':waits||y.st==='ask'?' queued':act?'':' bad'));
  os.innerHTML=act?'<span class="ns-spin" aria-hidden="true"></span>':y.st==='done'?PL_IC.check:waits||y.st==='ask'?PL_IC.wait:DG_IC.fail;
  const m=plEl('span','ns-tk-om'),sm=plEl('small'),pill=plEl('span','ns-lk-win',y.name,true);
  const t=tkWin(y);pill.style.setProperty('--wc',t?.color||hashColor(y.name||''));
  const sub=act?'Working, '+Math.max(0,Math.floor((nsClock()-(y.sentAt||y.at))/60000))+' min':y.st==='ask'?'Waiting for you':waits?'Waits until '+y.name+"'s Claude is free":
    y.st==='done'?'Done at '+timeHm(y.endAt||y.at):y.st==='fail'?'Failed at '+timeHm(y.endAt||y.at):y.st==='gone'?'Window closed':'Not sent';
  sm.append(pill,plEl('span','',sub,true));
  m.append(plEl('b','',y.text,true),sm);
  f.append(os,m);
  li.append(f,tkBtn('ojump','Jump to '+y.name,CD_IC.open,'ns-dg-ib'));
  return li;
}
function tkJump(x){
  const t=tkWin(x);if(!t){toast('That window is closed.');return;}
  ckFocus(t);ping(t);
}
/* the card's clicks, once per card body: only the user's own (isTrusted); answers through tkAnswer (nsAnswer) */
function tkWire(b){
  if(TK_WIRED.has(b))return;TK_WIRED.add(b);
  b.addEventListener('click',e=>{
    const ans=e.target.closest('[data-ck="answer"]');if(ans&&b.contains(ans)){tkAnswer(e,ans);return;}
    if(!e.isTrusted)return;
    const btn=e.target.closest('[data-tk]');if(!btn||!b.contains(btn))return;
    const k=btn.dataset.tk,id=btn.closest('li[data-id]')?.dataset.id,y=id?TK.list.find(o=>o.id===id):tkCur();
    if(k==='bell'){dgChimeSet(SET.novaChime===false,'card');nsPaintSoon('task');return;}
    if(!y)return;
    if(k==='jump')tkJump(y);
    else if(k==='follow'){TK.cur=y.id;nsPaintSoon('task');}
    else if(k==='ojump'){if(y.st==='wait'||y.st==='held')toast('The task goes in when Claude in '+y.name+' is free.');else tkJump(y);}
    /* Keep waiting and Drop it (Task 3): the user's own click only (isTrusted above; tkKeep checks it again) */
    else if(k==='keep')tkKeep(e,y);
    else if(k==='drop')tkDrop(y,'you');
  });
  /* the card's own Close with no task active: the finished tasks go with the chip (with one active, Close only folds:
     the kind is live). Only the user's own click */
  b.closest('.ns-card')?.addEventListener('click',ev=>{
    if(ev.isTrusted&&ev.target.closest('.ns-tools .x')&&!TK.list.some(tkActive)){TK.list=[];TK.cur=null;}
  });
}
function tkBody(b){
  b.classList.add('ns-q');tkWire(b);
  const x=tkCur();
  if(!x){b.replaceChildren(plEl('p','ns-cm-note','No tasks yet.'));return;}
  /* the keys stay where they were: the same data-tk control (of the same row), else the card; never an answer button */
  const a=document.activeElement,had=a&&b.contains(a)?{k:a.dataset?.tk||'',id:a.closest('li[data-id]')?.dataset.id||''}:null;
  const t=tkWin(x),root=plEl('div','ns-pl ns-tk');
  const you=plEl('div','ns-pl-you'),yh=plEl('span','ns-pl-yh');yh.innerHTML=PAD_IC.mic;yh.append('You asked');
  you.append(yh,plEl('span','ns-pl-tm',timeHm(x.at)));
  const tt=plEl('div','ns-tk-t');tt.append(plEl('b','',x.text,true));
  const waits=x.st==='wait'||x.st==='held';
  const win=plEl('div','ns-tk-win'),cl=plEl('span','ns-tk-cl');cl.innerHTML=CLAUDE_IC;
  const wm=plEl('div','ns-tk-wm');
  wm.append(plEl('b','','Claude in '+x.name,true),plEl('span','',(t?.cwd||x.top)+' · '+(waits?'waits since ':'started ')+timeHm(waits?x.at:x.sentAt||x.at),true));
  win.append(cl,wm,tkBtn('jump','Jump to the window',CD_IC.open+'<span>Jump</span>'));
  root.append(you,tt,tkStepper(x),win,tkNow(x,t));
  const o=TK.list.filter(y=>y!==x);
  if(o.length){
    const h=plEl('div','ns-pl-h','Your other tasks');h.append(plEl('span','',String(o.length)));
    const ul=plEl('ul','ns-tk-o');ul.append(...o.slice(0,6).map(tkRow));
    root.append(h,ul);
    if(o.length>6)root.append(plEl('small','ns-tk-more','and '+(o.length-6)+' more'));
  }
  const ft=plEl('div','ns-tk-ft'),on=SET.novaChime!==false;
  const bell=tkBtn('bell','Chime on or off',on?TIME_IC.bell:DG_IC.bellOff,'ns-dg-ib'+(on?' on':''));bell.dataset.tip=on?'Chime on':'Chime off';bell.setAttribute('aria-pressed',String(on));
  ft.append(plEl('span','',TK_DONE[dgDone()]||TK_DONE.chime),bell);
  root.append(ft);
  b.replaceChildren(root);
  if(had){
    const row=had.id?b.querySelector(`li[data-id="${CSS.escape(had.id)}"]`):null;
    const to=had.k?(row||(had.id?null:b))?.querySelector(`[data-tk="${CSS.escape(had.k)}"]`):null;
    (to||b.closest('.ns-card'))?.focus({preventScroll:true});
  }
}

nsReg('task',{title:'Task',icon:TK_IC.task,color:'var(--claude)',w:400,
  has:()=>TK.list.length>0,live:()=>TK.list.some(tkActive),
  label:()=>TK_LABEL[tkCur()?.st]||'Task',
  tip:()=>{const x=tkCur();return x?'Task in '+x.name+': '+TK_WORD[x.st]:'Tasks';},
  meta:()=>{const x=tkCur();return x?x.name+' · '+TK_WORD[x.st]:'';},
  chip:btn=>btn.classList.toggle('due',tkCur()?.st==='ask'),
  body:b=>tkBody(b),
  line:'tasks handed to Claude and how they go. task: an id or words to pick one; cancel:true drops one still waiting',
  params:{type:'object',properties:{task:{type:'string'},cancel:{type:'boolean'}}},
  act:(a,ctx)=>tkAct(a,ctx),init:()=>tkLoad(),nd:()=>'Task'});
