/* ==================== Nova AI's time: the timer chip and the card of timers and reminders (round 66 D) ====================
   The kind 'time' of Nova AI's surface (spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Time"; the
   look mockups/round66/d-time-chip.html): the chip is the timer (a ring round the clock icon and the lead timer's
   mm:ss, timeLead; a badge counts the other open timers and reminders; the orange due dot while one is due) and opens
   into one card of every timer and reminder. Kept in canvas-terminal-nova-time (TIME: timers, rem, seq; a broken value
   starts empty and logs surface reset store). A running timer keeps its end time (ms), a paused one its seconds left.
   One setTimeout to the soonest moment drives the due logic (timeArm, re-armed on every change, visibilitychange and
   focus, so sleep or a throttled page never loses one; timeCatchUp marks all that is due by then, once); a 1 s paint
   (timePaint) runs only while a timer runs and the page is visible. Due (timeDue): the chip pings with its due dot,
   an open card gets the fresh ring, a short chime (nsChime, SET.novaChime; none under do not disturb or quiet hours, dgSilent, or with Timers and reminders set to Nothing, dgTellMode), and while Nova is out of sight a Windows
   notification in the app (the demo toasts); what comes due in one catch-up chimes and notifies once. Across a
   restart something that came due while Nova was closed is due now when under TIME_FRESH late, else Missed with no
   chime (a timer keeps miss and at, the moment it ended, so its row reads "Missed, 09:30" after every start). The data
   loads from nsInit (the kind's init), once the dock's saved layout is read, so a chip brought back at start lands in
   the user's dock. The Windows notification follows Settings > Notifications (SET.notify), and holds a label or text
   only with Show the message (SET.notifyText), as the agents' and the watches' do. The chip's tip holds counts and
   mm:ss only and the card body is .ns-q, so see_app never reads a label or a reminder's text; Nova AI hears them only
   in a read, inside novaUntrusted. Logs: time {op, timers, reminders} and due {kind, n, late}, never labels or text. */
const TIME_KEY='canvas-terminal-nova-time',TIME_MAX_T=20,TIME_MAX_R=100,TIME_FRESH=15*60e3,TIME_SNOOZE=10;
const TIME_TEXT=300,TIME_READ=5,TIME_PLAN=1600,TIME_LONG=2**31-1;
/* due at start: said aloud only when under this late (the card's own late chime keeps TIME_FRESH) */
const TIME_SAY=10*60e3;
/* Nova AI asking for the same timer again this soon is the same request (she repeats the call to show it) */
const TIME_AGAIN=30e3;
const TIME_DEF=()=>({timers:[],rem:[],seq:0});
let TIME=TIME_DEF();
/* the items timeDue handled (once each, until they run again) */
let TIME_FIRED=new WeakSet();
let TIME_T=0,TIME_PT=0,NS_AC=null;
const TIME_MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];

/* ---- clocks and words ---- */
const timeP2=n=>String(n).padStart(2,'0');
const timeHm=ms=>{const d=new Date(ms);return timeP2(d.getHours())+':'+timeP2(d.getMinutes());};
/* whole days from today (the surface's clock) to the day of ms */
function timeDays(ms){const d=new Date(ms),n=new Date(nsClock());return Math.round((new Date(d.getFullYear(),d.getMonth(),d.getDate())-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);}
/* a reminder's moment on its row: "14:30", "Tomorrow 09:00", "Yesterday 09:30", "Friday 09:00", "12 Dec 09:00" */
function timeWhen(ms){
  const dd=timeDays(ms),hm=timeHm(ms),d=new Date(ms);
  if(dd===0)return hm;if(dd===1)return 'Tomorrow '+hm;if(dd===-1)return 'Yesterday '+hm;
  if(dd>1&&dd<7)return NS_DAYS[d.getDay()]+' '+hm;
  return d.getDate()+' '+PAD_MON[d.getMonth()]+' '+hm;
}
/* seconds as mm:ss, or h:mm:ss from an hour */
function timeFmt(s){
  s=Math.max(0,Math.ceil(s));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;
  return h?h+':'+timeP2(m)+':'+timeP2(x):timeP2(Math.floor(s/60))+':'+timeP2(x);
}
/* a timer's seconds left, from the surface's clock */
function timeLeft(t){
  if(t.up)return 0;
  if(t.end!=null)return Math.max(0,Math.ceil((t.end-nsClock())/1000));
  return Math.max(0,t.left);
}
const timeRuns=t=>!t.up&&t.end!=null;
/* a missed timer running again is a plain one */
const timeUnmiss=t=>{delete t.miss;delete t.at;};
/* the soonest running timer, else the soonest paused one */
function timeLead(){
  const by=(a,b)=>timeLeft(a)-timeLeft(b),open=TIME.timers.filter(t=>!t.up);
  return open.filter(timeRuns).sort(by)[0]||open.sort(by)[0]||null;
}
const timeOpenRem=()=>TIME.rem.filter(r=>r.st!=='done');
const timeHas=()=>TIME.timers.length>0||TIME.rem.some(r=>r.st!=='done');
const timeRunning=()=>TIME.timers.filter(timeRuns).length;
const timeDueN=()=>TIME.rem.filter(r=>r.st==='due').length+TIME.timers.filter(t=>t.up&&!t.miss).length;
const timeLog=op=>log.info('nova','time',{op,timers:TIME.timers.length,reminders:timeOpenRem().length});

/* ---- the saved time: a bad value starts empty, a bad timer or reminder is dropped (Review Focus 4) ---- */
const timeFin=v=>typeof v==='number'&&isFinite(v);
function timeTimerOk(t){
  return!!t&&typeof t==='object'&&!Array.isArray(t)&&typeof t.id==='string'&&!!t.id&&typeof t.label==='string'&&timeFin(t.total)&&t.total>0&&
    (t.end===null||timeFin(t.end))&&timeFin(t.left)&&t.left>=0&&typeof t.up==='boolean'&&(t.nova===undefined||typeof t.nova==='boolean')&&
    (t.miss===undefined||typeof t.miss==='boolean')&&(t.at===undefined||timeFin(t.at))&&(t.demo===undefined||typeof t.demo==='boolean');
}
function timeRemOk(r){
  return!!r&&typeof r==='object'&&!Array.isArray(r)&&typeof r.id==='string'&&!!r.id&&typeof r.text==='string'&&timeFin(r.at)&&
    ['later','due','done','missed'].includes(r.st)&&(r.nova===undefined||typeof r.nova==='boolean');
}
function timeLoad(){
  const d=TIME_DEF(),reset=()=>log.info('nova','surface',{what:'reset store',kind:'time'});
  TIME_FIRED=new WeakSet();
  let r;try{r=store.get(TIME_KEY);}catch{r=null;}
  if(r!=null){
    if(typeof r!=='object'||Array.isArray(r)||!Array.isArray(r.timers)||!Array.isArray(r.rem)){reset();TIME=d;}
    else{
      let bad=false;const ids=new Set();
      for(const t of r.timers){
        if(!timeTimerOk(t)||ids.has(t.id)){bad=true;continue;}
        if(d.timers.length>=TIME_MAX_T)break;
        ids.add(t.id);d.timers.push({id:t.id,label:t.label.slice(0,TIME_TEXT),total:t.total,end:t.up?null:t.end,left:t.left,up:t.up,nova:!!t.nova,...(t.demo?{demo:true}:{}),...(t.up&&t.miss?{miss:true,...(t.at!=null?{at:t.at}:{})}:{})});
      }
      /* finished reminders of earlier days are let go */
      for(const x of r.rem){
        if(!timeRemOk(x)||ids.has(x.id)){bad=true;continue;}
        if(x.st==='done'&&timeDays(x.at)<0)continue;
        if(d.rem.length>=TIME_MAX_R)break;
        ids.add(x.id);d.rem.push({id:x.id,text:x.text.slice(0,TIME_TEXT),at:x.at,st:x.st,nova:!!x.nova});
      }
      d.rem.sort((a,b)=>a.at-b.at);
      d.seq=timeFin(r.seq)?Math.max(0,Math.floor(r.seq)):0;
      /* the next id never repeats a kept one */
      for(const id of ids){const n=+id.replace(/^[tr]/,'');if(isFinite(n)&&n>d.seq)d.seq=n;}
      if(bad)reset();
      TIME=d;
    }
  }else TIME=d;
  timeCatchUp(true);
  /* what is still open keeps its chip across a restart (no gold dot: nothing new) */
  if(timeHas()&&!NS.chips.has('time'))nsChip('time',{quiet:true});
  timeArm();
}
function timeSave(){store.set(TIME_KEY,{timers:TIME.timers,rem:TIME.rem,seq:TIME.seq});}
/* after every change: kept, the clock armed again, the chip and an open card repaint in the next frame */
function timeChanged(op){
  TIME.rem.sort((a,b)=>a.at-b.at);
  timeSave();timeArm();nsPaintSoon('time');
  if(op)timeLog(op);
}

/* ---- the clock: one timeout to the soonest moment, the 1 s paint while a timer runs ---- */
function timeArm(){
  clearTimeout(TIME_T);TIME_T=0;
  let soon=Infinity;
  for(const t of TIME.timers)if(timeRuns(t))soon=Math.min(soon,t.end);
  for(const r of TIME.rem)if(r.st==='later')soon=Math.min(soon,r.at);
  if(soon<Infinity)TIME_T=setTimeout(()=>{TIME_T=0;timeCatchUp(false);timeArm();},Math.min(TIME_LONG,Math.max(0,soon-nsClock())));
  timePaintArm();
}
function timePaintArm(){
  const need=TIME.timers.some(timeRuns)&&!document.hidden;
  if(need&&!TIME_PT)TIME_PT=setInterval(timePaint,1000);
  else if(!need&&TIME_PT){clearInterval(TIME_PT);TIME_PT=0;}
}
/* everything due by now: a timer up, a reminder due (each once). atStart: what came due while Nova was closed and
   is over TIME_FRESH late is Missed (a reminder) or quietly up (a timer), with no chime */
function timeCatchUp(atStart){
  const now=nsClock(),fire=[];let ch=false;
  for(const t of TIME.timers){
    if(!timeRuns(t)||t.end>now)continue;
    const late=now-t.end;t.end=null;t.left=0;t.up=true;ch=true;
    if(atStart&&late>TIME_FRESH){t.miss=true;t.at=now-late;}else fire.push(['timer',t,late]);
  }
  for(const r of TIME.rem){
    if(r.st!=='later'||r.at>now)continue;
    const late=now-r.at;ch=true;
    if(atStart&&late>TIME_FRESH)r.st='missed';else{r.st='due';fire.push(['reminder',r,late]);}
  }
  if(!ch)return;
  timeSave();nsPaintSoon('time');
  timeDue(fire,atStart);
}
/* what came due in one catch-up ([kind, item, late] each; an item fires once): the chip (made if needed) pings with
   its due dot, an open card gets the fresh ring, one chime, and out of sight one Windows notification for them all
   (the app) or a toast (the demo). The notification's body holds the label or text only with Settings > General >
   Show the message (SET.notifyText), as the agents' and the watches' do. Said aloud (Nova AI's surface slice 3): one item a
   kind for the speak-up queue (dgQueue: a cue in a talk, else a said line; counts only, never a label or text); at
   start only what is under TIME_SAY late */
function timeDue(fire,atStart){
  const now=fire.filter(([,it])=>!TIME_FIRED.has(it));
  if(!now.length)return;
  for(const [,it] of now)TIME_FIRED.add(it);
  const c=NS.chips.get('time');
  if(c?.card&&!c.closing){nsFresh(c.card);nsPing(c.btn);}
  else nsChip('time');
  nsPaintSoon('time');
  /* do not disturb and quiet hours hold the chime (dgSilent), and so does Timers and reminders set to Nothing (round 70 A,
     dgTellMode; dgQueue then says nothing either); the dot, the card and the notification stay */
  if(SET.novaChime!==false&&!dgSilent()&&dgTellMode('time')!=='off')nsChime();
  const said=atStart?now.filter(([,,l])=>l<TIME_SAY):now;
  for(const k of ['reminder','timer']){const n=said.filter(([x])=>x===k).length;if(n)dgQueue({kind:k,names:[],n});}
  const rn=now.filter(([k])=>k==='reminder').length,tn=now.length-rn,kind=rn?'reminder':'timer';
  const title=now.length===1?(rn?'Reminder':'Time is up'):!tn?rn+' reminders':!rn?tn+' timers are up':now.length+' timers and reminders due';
  const text=now.map(([k,it])=>k==='reminder'?it.text:it.label).join(' · ');
  /* one due line for the batch: its kind (reminder when one is in it), how many and the latest one's lateness */
  log.info('nova','due',{kind,n:now.length,late:Math.round(Math.max(...now.map(([,,l])=>l))/1000)});
  if(IN_TAURI){
    if((document.hidden||!document.hasFocus())&&SET.notify!==false)
      desktop.nova.notify(kind,title,SET.notifyText?text.slice(0,180):'',()=>{log.info('nova','due clicked',{kind});nsOpen('time');})
        .catch(e=>log.warn('nova','notification failed',{reason:e?.message??String(e)}));
  }else toast(title+': '+text,6000);
}
/* the chime: two sine notes, 880 Hz then 1,318.5 Hz, a 12 ms attack to 0.06 and a 1.1 s decay. One AudioContext for
   the page, made on first use; a failure stays silent */
function nsChime(){
  try{
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    const ac=NS_AC||(NS_AC=new AC());if(ac.state==='suspended')ac.resume().catch(()=>{});
    const t0=ac.currentTime,g=ac.createGain(),o=ac.createOscillator();
    g.gain.setValueAtTime(0.0001,t0);g.gain.linearRampToValueAtTime(0.06,t0+0.012);g.gain.exponentialRampToValueAtTime(0.0001,t0+1.1);
    o.type='sine';o.frequency.setValueAtTime(880,t0);o.frequency.setValueAtTime(1318.5,t0+0.13);
    o.connect(g);g.connect(ac.destination);o.start(t0);o.stop(t0+1.2);
  }catch{}
}
/* once a second while a timer runs and the page shows: the chip, and the open card's running numbers and rings */
function timePaint(){
  if(!TIME.timers.some(timeRuns)||document.hidden){timePaintArm();return;}
  const c=NS.chips.get('time');if(!c)return;
  nsPaintChip(c);
  const b=c.card?.querySelector('.ns-body');if(!b)return;
  for(const li of b.querySelectorAll('.ns-tm-t')){const t=TIME.timers.find(x=>x.id===li.dataset.id);if(t)timeRowTick(li,t);}
}
function timeRowTick(li,t){
  const s=timeLeft(t),tt=li.querySelector('.ns-tm-tt');
  tt.textContent=timeFmt(s);tt.classList.toggle('last',timeRuns(t)&&s<=10);
  li.querySelector('.ns-tm-ring .pg').style.strokeDashoffset=(100*(1-(t.total?s/t.total:0))).toFixed(2);
}

/* ---- typed: "10 min tea" is a timer, "14:00 call Dana" a reminder today (tomorrow once past), anything else a 5
   minute timer named by the text. Pure but for the clock ---- */
function timeParse(text){
  const s=String(text??'').replace(/[\r\n\t]+/g,' ').trim();
  const t=/^(\d+(?:[.,]\d+)?)\s*(?:min|mins|minute|minutes)\b\s*(.*)$/i.exec(s);
  if(t)return{timer:{minutes:+t[1].replace(',','.'),label:t[2].trim()||'Timer'}};
  const r=/^(\d{1,2}):(\d{2})\b\s*(.*)$/.exec(s);
  if(r&&+r[1]<24&&+r[2]<60){
    const n=new Date(nsClock());let at=new Date(n.getFullYear(),n.getMonth(),n.getDate(),+r[1],+r[2]).getTime();
    if(at<=nsClock())at=new Date(n.getFullYear(),n.getMonth(),n.getDate()+1,+r[1],+r[2]).getTime();
    return{remind:{at,text:r[3].trim()||'Reminder'}};
  }
  return{timer:{minutes:5,label:s||'Timer'}};
}

/* ---- changes (Nova AI and the card share them) ---- */
const timeClean=s=>String(s??'').replace(/[\r\n\t]+/g,' ').trim().slice(0,TIME_TEXT);
/* demo: added by the demo's scripted talk (kept), which takes its earlier timers away before it adds again */
function timeAddTimer(minutes,label,nova,demo){
  if(!(minutes>=0.1&&minutes<=1440))return{error:'time: minutes must be from 0.1 to 1440.'};
  const keep=demo?TIME.timers.filter(t=>!t.demo):TIME.timers;
  if(keep.length>=TIME_MAX_T)return{error:'time: at most '+TIME_MAX_T+' timers. Remove one first.'};
  TIME.timers=keep;
  const total=Math.round(minutes*60),t={id:'t'+(++TIME.seq),label:timeClean(label)||'Timer',total,end:nsClock()+total*1000,left:total,up:false,nova:!!nova,...(demo?{demo:true}:{})};
  TIME.timers.push(t);timeChanged('timer');
  return{ok:true,item:t};
}
function timeAddRem(at,text,nova){
  if(!timeFin(at))return{error:'time: a reminder needs at (YYYY-MM-DDTHH:MM) or in_minutes.'};
  if(at<=nsClock())return{error:'time: that time has passed.'};
  if(TIME.rem.length>=TIME_MAX_R){
    /* the oldest finished one makes room */
    const k=TIME.rem.findIndex(r=>r.st==='done');
    if(k<0)return{error:'time: at most '+TIME_MAX_R+' reminders. Mark some done first.'};
    TIME.rem.splice(k,1);
  }
  const r={id:'r'+(++TIME.seq),text:timeClean(text)||'Reminder',at,st:'later',nova:!!nova};
  TIME.rem.push(r);timeChanged('remind');
  return{ok:true,item:r};
}
/* what a set does to a timer or a reminder (k: 'timer' or 'reminder'); answers what Nova AI says */
function timeSet(k,it,set,minutes){
  const now=nsClock();
  if(k==='timer'){
    if(set==='pause'){
      if(it.up)return{error:'time: that timer is up. Say resume to run it again.'};
      if(timeRuns(it)){it.left=timeLeft(it);it.end=null;}
      timeChanged('pause');return{ok:true,said:'Paused.'};
    }
    if(set==='resume'){
      /* a timer that is up runs again from its full length (the card's Again) */
      if(it.up){it.up=false;it.left=it.total;timeUnmiss(it);}
      if(!timeRuns(it))it.end=now+timeLeft(it)*1000;
      TIME_FIRED.delete(it);timeChanged('resume');return{ok:true,said:'Going again.'};
    }
    if(set==='add_minute'){
      if(it.up){it.up=false;it.left=60;it.end=now+60e3;timeUnmiss(it);TIME_FIRED.delete(it);}
      else if(timeRuns(it))it.end+=60e3;else it.left+=60;
      it.total=Math.max(it.total,timeLeft(it));
      timeChanged('add minute');return{ok:true,said:'One more minute.'};
    }
    if(set==='cancel'||set==='done'){
      TIME.timers=TIME.timers.filter(x=>x!==it);
      timeChanged(set);return{ok:true,said:set==='done'?'Done.':'Cancelled.'};
    }
    return{error:'time: '+set+' works on reminders, not timers.'};
  }
  if(set==='snooze'){
    const m=minutes??TIME_SNOOZE;
    if(!(m>=0.1&&m<=1440))return{error:'time: minutes must be from 0.1 to 1440.'};
    it.at=(it.st==='later'?Math.max(it.at,now):now)+Math.round(m*60)*1000;it.st='later';TIME_FIRED.delete(it);
    timeChanged('snooze');return{ok:true,said:'Snoozed to '+timeHm(it.at)+'.'};
  }
  if(set==='done'){it.st='done';timeChanged('done');return{ok:true,said:'Done.'};}
  if(set==='cancel'){TIME.rem=TIME.rem.filter(x=>x!==it);timeChanged('cancel');return{ok:true,said:'Cancelled.'};}
  return{error:'time: '+set+' works on timers, not reminders.'};
}
/* the card's rows in order: the timers, then the reminders not done */
const timeRows=()=>[...TIME.timers.map(v=>({k:'timer',v})),...timeOpenRem().map(v=>({k:'reminder',v}))];
/* "2" or "number 2" in the card's order, else the words of a label or a reminder; two close ones answer the
   numbers, never the texts */
function timeFind(ref){
  const s=String(ref??'').trim(),rows=timeRows();
  if(!s)return{error:'time: say which one (its number or words).'};
  const m=/^(?:number\s*|no\.?\s*|#)?(\d{1,3})$/i.exec(s);
  if(m){const x=rows[+m[1]-1];return x?{row:x}:{error:'time: there is no number '+m[1]+'. The card has '+rows.length+'.'};}
  if(!rows.length)return{error:'time: there are no timers or reminders.'};
  const r=novaPick(s,rows.map((x,k)=>({names:[x.k==='timer'?x.v.label:x.v.text],label:String(k+1),v:x})));
  if(r.item)return{row:r.item};
  if(r.choices)return{error:'time: more than one fits. Which number? They are on the card.',choices:r.choices};
  return{error:'time: nothing fits those words.'};
}

/* ---- what Nova AI does (show time) ---- */
function timeEnds(ms){const dd=timeDays(ms);return timeHm(ms)+(dd===1?' tomorrow':dd>1?' on '+timeDate(ms):'');}
const timeDate=ms=>{const d=new Date(ms);return NS_DAYS[d.getDay()]+' '+d.getDate()+' '+TIME_MONTHS[d.getMonth()];};
const timeMins=m=>Number.isInteger(m)?String(m):String(+m.toFixed(1));
function timeAct(a,ctx){
  const has=k=>a[k]!=null;
  if(has('remind')){
    if(has('minutes')||has('item')||has('set'))return{error:'time: a reminder goes in a call of its own.'};
    const text=timeClean(a.remind);if(!text)return{error:'time: remind needs the text.'};
    let at=null;
    if(has('at')){
      const p=padDueParts(a.at);
      if(!p||p.min==null)return{error:'time: at must be like 2026-12-12T14:30.'};
      at=new Date(p.day.getFullYear(),p.day.getMonth(),p.day.getDate(),Math.floor(p.min/60),p.min%60).getTime();
    }else if(has('in_minutes'))at=nsClock()+Math.round(a.in_minutes*60)*1000;
    else return{error:'time: a reminder needs at (YYYY-MM-DDTHH:MM) or in_minutes.'};
    const r=timeAddRem(at,text,true);if(r.error)return r;
    const dd=timeDays(at);
    return{ok:true,said:'I will remind you at '+timeHm(at)+(dd===0?' today':dd===1?' tomorrow':' on '+timeDate(at))+'.'};
  }
  if(has('item')||has('set')){
    if(!has('item'))return{error:'time: set needs item, the timer or reminder (its number or words).'};
    if(!has('set'))return{error:'time: say what to do with it: set pause, resume, add_minute, cancel, done or snooze.'};
    const f=timeFind(a.item);if(!f.row)return f;
    return timeSet(f.row.k,f.row.v,a.set,a.set==='snooze'?a.minutes:undefined);
  }
  if(has('minutes')){
    if(has('at')||has('in_minutes'))return{error:'time: at and in_minutes go with remind.'};
    const label=timeClean(a.label)||'Timer';
    /* not the demo's scripted talk, which replaces its own timers */
    const same=!ctx?.demo&&TIME.timers.find(t=>t.nova&&!t.up&&timeRuns(t)&&t.label===label&&t.total===Math.round(a.minutes*60)&&nsClock()-(t.end-t.total*1000)<TIME_AGAIN);
    if(same){timeLog('again');return{ok:true,said:'That timer is already running, '+timeFmt(timeLeft(same))+' left. For a second one of the same length, give it its own label.'};}
    const r=timeAddTimer(a.minutes,label,true,!!ctx?.demo);if(r.error)return r;
    return{ok:true,said:(a.minutes===1?'One minute':timeMins(a.minutes)+' minutes')+', '+label+'. Ends '+timeEnds(r.item.end)+'.'};
  }
  if(has('at')||has('in_minutes')||has('label'))return{error:'time: give minutes for a timer, or remind with at or in_minutes.'};
  /* a read: the counts to say, at most TIME_READ rows as data */
  timeLog('read');
  const rows=timeRows();
  if(!rows.length)return{ok:true,said:'No timers or reminders.'};
  const said=timeRunning()+' running, '+timeDueN()+' due.';
  const line=(x,cap)=>{
    const cut=s=>s.slice(0,cap)+(s.length>cap?'...':'');
    if(x.k==='timer'){const t=x.v;return cut(t.label)+(t.miss?', missed at '+timeWhen(t.at??nsClock()):t.up?', time is up':', '+timeFmt(timeLeft(t))+' left'+(timeRuns(t)?'':', paused'));}
    const r=x.v;return cut(r.text)+(r.st==='due'?', due now since '+timeWhen(r.at):r.st==='missed'?', missed at '+timeWhen(r.at):timeDays(r.at)===0?' at '+timeWhen(r.at):', '+timeWhen(r.at));
  };
  const top=rows.slice(0,TIME_READ);
  /* the wrapped rows always fit novaResult's plan (TIME_PLAN) with the closing tag, also after the escaping */
  let cap=TIME_TEXT,plan;
  do{plan=novaUntrusted(top.map((x,k)=>(k+1)+'. '+line(x,cap)).join('\n'),'time');cap-=20;}
  while(plan.length>TIME_PLAN&&cap>0);
  return{ok:true,said:said+' '+NOVA_UNTRUSTED_NOTE,plan};
}

/* ---- the chip: the ring, mm:ss, the badge, paused, the due dot ---- */
const TIME_IC={
  time:nsSv('<circle cx="8" cy="9" r="5"/><path d="M8 6.5V9l1.6 1.2M6.5 1.8h3"/>'),
  bell:nsSv('<path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3L4 11zM6.6 14a1.5 1.5 0 0 0 2.8 0"/>'),
  play:'<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3.2v9.6a.6.6 0 0 0 .9.5l7.6-4.8a.6.6 0 0 0 0-1L5.9 2.7a.6.6 0 0 0-.9.5z"/></svg>',
  pause:'<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="2.8" height="10" rx="1"/><rect x="9.2" y="3" width="2.8" height="10" rx="1"/></svg>',
  again:nsSv('<path d="M3.2 8a4.8 4.8 0 1 0 1.4-3.4M3.2 2.6v2.6h2.6"/>')};
const timeRing=cls=>`<svg class="${cls}" viewBox="0 0 36 36" aria-hidden="true"><circle class="tr" cx="18" cy="18" r="16" pathLength="100"/><circle class="pg" cx="18" cy="18" r="16" pathLength="100"/></svg>`;
function timeChip(btn){
  const ic=btn.querySelector('.ns-i');
  if(!ic.querySelector('.rg')){ic.insertAdjacentHTML('afterbegin',timeRing('rg'));ic.insertAdjacentHTML('beforeend','<span class="ns-tm-n" hidden></span>');}
  const t=timeLead(),s=t?timeLeft(t):0,n=TIME.timers.length+timeOpenRem().length-(t?1:0);
  btn.querySelector('.ns-l').classList.toggle('mono',!!t);
  ic.querySelector('.rg .pg').style.strokeDashoffset=t?(100*(1-(t.total?s/t.total:0))).toFixed(2):'100';
  btn.classList.toggle('paused',!!t&&!timeRuns(t));
  const nn=ic.querySelector('.ns-tm-n');nn.textContent=n>0?String(n):'';nn.hidden=n<=0;
  btn.querySelector('.dot').classList.toggle('due',timeDueN()>0);
}
/* the tip and aria-label: counts and mm:ss only, never a label (see_app reads chip labels to Nova AI) */
function timeTip(){
  const t=timeLead(),n=TIME.timers.length+timeOpenRem().length-(t?1:0),d=timeDueN();
  if(!t)return 'Timers and reminders'+(d?', '+d+' due':'');
  return (timeRuns(t)?'Timer, ':'Timer paused, ')+timeFmt(timeLeft(t))+' left'+(n>0?'. '+n+' more':'');
}
function timeMeta(){
  const r=timeRunning(),d=timeDueN();
  return [r?r+' running':'',d?d+' due':''].filter(Boolean).join(', ')||'Nothing running';
}

/* ---- the card ---- */
const timeEl=padEl;
function timeBody(b){
  if(!b._tm){
    b._tm=true;b.classList.add('ns-q');
    b.innerHTML=`<div class="ns-tm-h"><span>Timers</span><em></em></div><ul class="ns-tm-l ns-tm-tl"></ul>`+
      `<div class="ns-tm-h"><span>Reminders</span><em></em></div><ul class="ns-tm-l ns-tm-rl"></ul>`+
      `<label class="ns-add"><input type="text" dir="auto" maxlength="${TIME_TEXT+12}" placeholder="10 min tea, or 14:00 call Dana" aria-label="Add a timer or a reminder" data-key="nova.cardadd"><span>${PAD_IC.mic}or say it</span></label>`;
    hkHint(b.querySelector('.ns-add input'));
    timeWire(b);
  }
  timeCardPaint(b);
}
function timeCardPaint(b){
  const [th,rh]=b.querySelectorAll('.ns-tm-h em'),run=timeRunning(),dn=TIME.rem.filter(r=>r.st==='due').length;
  th.textContent=run?run+' running':'';
  rh.textContent=dn?dn+' due now':'';rh.classList.toggle('hot',dn>0);
  /* a row's control that had the keys has them again after the rebuild */
  nsKeepFocus(b,'tm',()=>{
    let n=0;
    const tl=TIME.timers.map(t=>timeTRow(t,++n));
    if(!tl.length)tl.push(timeEl('li','ns-tm-empty','No timers. Say "timer 10 minutes".'));
    b.querySelector('.ns-tm-tl').replaceChildren(...tl);
    const open=timeOpenRem(),done=TIME.rem.length-open.length,rl=open.map(r=>timeRRow(r,++n));
    if(!rl.length)rl.push(timeEl('li','ns-tm-empty','Nothing waiting.'));
    if(done)rl.push(timeEl('li','ns-tm-dn',done+' done today'));
    b.querySelector('.ns-tm-rl').replaceChildren(...rl);
  });
}
const timeBtn=(cls,k,label,html)=>{const e=timeEl('button',cls);e.type='button';e.dataset.tm=k;e.dataset.tip=label;e.setAttribute('aria-label',label);if(html!=null)e.innerHTML=html;return e;};
const timeFrom=()=>{const f=timeEl('span','ns-pd-from');f.innerHTML=PAD_IC.mic;f.append('From Nova AI');return f;};
function timeTRow(t,n){
  const run=timeRuns(t),li=timeEl('li','ns-tm-t'+(run?' run':'')+(t.up?' end':''));li.dataset.id=t.id;
  const ring=timeEl('span','ns-tm-ring');ring.innerHTML=timeRing('');
  const m=timeEl('div','ns-tm-m'),lb=timeEl('b',null,t.label);lb.setAttribute('dir','auto');
  const sm=timeEl('small',null,t.miss?'Missed, '+timeWhen(t.at??nsClock()):t.up?'Time is up':run?'Running':'Paused');if(t.nova)sm.append(timeFrom());
  m.append(lb,sm);
  const tt=timeEl('span','ns-tm-tt');
  const ac=timeEl('span','ns-tm-ac');
  ac.append(timeBtn('ns-tm-ib','plus','One more minute on timer '+n,'<b>+1</b>'),
    timeBtn('ns-tm-ib'+(run?'':' go'),'run',(t.up?'Again: timer ':run?'Pause timer ':'Start timer ')+n,t.up?TIME_IC.again:run?TIME_IC.pause:TIME_IC.play),
    timeBtn('ns-tm-ib','del','Remove timer '+n,NS_IC.x));
  li.append(ring,m,tt,ac);
  timeRowTick(li,t);
  return li;
}
function timeRRow(r,n){
  const due=r.st==='due',li=timeEl('li','ns-tm-r'+(due?' hot':r.st==='missed'?' missed':''));li.dataset.id=r.id;
  const bell=timeEl('span','ns-tm-bell');bell.innerHTML=TIME_IC.bell;
  const m=timeEl('div','ns-tm-m'),tx=timeEl('b',null,r.text);tx.setAttribute('dir','auto');
  const sm=timeEl('small',null,due?'Due now, '+timeWhen(r.at):r.st==='missed'?'Missed, '+timeWhen(r.at):timeWhen(r.at));if(r.nova)sm.append(timeFrom());
  m.append(tx,sm);
  const ac=timeEl('span','ns-tm-ac');
  if(due){const s=timeBtn('ns-tm-btn','snooze','Snooze reminder '+n+' for 10 minutes');s.textContent='Snooze 10 min';ac.append(s);}
  const d=timeBtn('ns-tm-btn'+(due?' pri':''),'done','Done: reminder '+n);d.textContent='Done';ac.append(d);
  li.append(bell,m,ac);
  return li;
}
/* the card's clicks and its add field (once per card body) */
function timeWire(b){
  b.addEventListener('click',e=>{
    const btn=e.target.closest('[data-tm]'),id=btn?.closest('li')?.dataset.id;if(!id)return;
    const t=TIME.timers.find(x=>x.id===id),r=t?null:TIME.rem.find(x=>x.id===id);if(!t&&!r)return;
    const k=btn.dataset.tm;
    if(t)timeSet('timer',t,k==='plus'?'add_minute':k==='del'?'cancel':t.up?'resume':timeRuns(t)?'pause':'resume');
    else timeSet('reminder',r,k==='snooze'?'snooze':'done');
  });
  const inp=b.querySelector('.ns-add input');
  /* keys: nova.cardadd
     Enter in the add field adds a timer or a reminder (timeParse); the field keeps the keys for the next one */
  inp.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
    e.preventDefault();e.stopPropagation();
    const s=inp.value.replace(/[\r\n\t]+/g,' ').trim();if(!s)return;
    const p=timeParse(s),r=p.timer?timeAddTimer(p.timer.minutes,p.timer.label,false):timeAddRem(p.remind.at,p.remind.text,false);
    if(r.error){toast(r.error.replace(/^time: /,'').replace(/^./,c=>c.toUpperCase()),4000);return;}
    inp.value='';
    if(!RM.matches)requestAnimationFrame(()=>requestAnimationFrame(()=>{
      b.querySelector(`li[data-id="${CSS.escape(r.item.id)}"]`)?.animate([{opacity:0,transform:'translateY(-4px)'},{opacity:1,transform:'none'}],{duration:220,easing:NS_OUT});}));
  });
}

nsReg('time',{
  title:'Time',icon:TIME_IC.time,color:'var(--orange)',w:356,live:true,has:()=>timeHas(),hand:'Timers and reminders',
  /* its chip is always in the dock, also with no timer or reminder (the user, 2026-12-14) */
  always:true,
  label:()=>{const t=timeLead();return t?timeFmt(timeLeft(t)):'Time';},
  tip:()=>timeTip(),meta:()=>timeMeta(),
  chip:btn=>timeChip(btn),
  body:b=>timeBody(b),
  line:'timers and reminders. args: minutes with label (a timer), remind with at (YYYY-MM-DDTHH:MM) or in_minutes (a reminder), item (number or words) with set (pause, resume, add_minute, cancel, done, snooze)',
  params:{type:'object',properties:{minutes:{type:'number',minimum:0.1,maximum:1440},label:{type:'string'},remind:{type:'string'},at:{type:'string'},
    in_minutes:{type:'number',minimum:1,maximum:43200},item:{type:'string'},set:{type:'string',enum:['pause','resume','add_minute','cancel','done','snooze']}}},
  act:(a,ctx)=>timeAct(a,ctx),
  /* from nsInit, once the dock's saved layout is read (a chip brought back at start lands in the user's dock) */
  init:()=>{try{timeLoad();}catch(e){TIME=TIME_DEF();log.error('nova','time could not start',{reason:e?.message??String(e)});}},
  /* What Nova AI did (memory only): what the call did, never a label or a reminder's text */
  nd:a=>a.remind!=null?'Time: reminder':a.set?{pause:'Time: paused',resume:'Time: going again',add_minute:'Time: one more minute',cancel:'Time: cancelled',done:'Time: done',snooze:'Time: snoozed'}[a.set]||'Time':
    a.minutes!=null?'Time: timer '+timeMins(a.minutes)+' min':'Time: read'});
/* sleep, a minimized Nova or a throttled page: whatever came due meanwhile comes due now, once */
document.addEventListener('visibilitychange',()=>{try{timeCatchUp(false);timeArm();}catch{}});
window.addEventListener('focus',()=>{try{timeCatchUp(false);timeArm();}catch{}});
