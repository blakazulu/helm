/* ==================== Nova's digest: the event ring and away detection (round 67 F) ====================
   Plan docs/superpowers/plans/2026-12-10-nova-surface-slice-3.md, Task 3 (the kind 'digest' comes in Task 4); spec
   docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Digest glance" and "How cards get their data".
   The ring DG.ev holds what happened, newest first, DG_MAX at most, in memory only (no store key: a restart starts
   empty). It is fed by the cockpit's confirmed notes (ckNotify: done, failed, waiting; a muted window still lands, quiet),
   its state changes (dgState: a question answered), the remote status poll (dgRemote: CI and deploys that end) and the
   jobs view's refresh (dgJobs: a newer last run). The first read of a project or of the jobs only seeds. An event
   holds the window's id and name, times and fixed words, never Claude's text: an ask keeps only askH, a hash of the
   cockpit's key for the question (dgHash), to tell a changed question; the card reads the question and answers with
   the live t.ag.askKey. The same window and kind within DG_SAME is one event (an ask only for the same question,
   still unanswered). Away: hidden or without the focus from DG.awayAt; back after DG_AWAY with new events sets DG.from and lands
   the digest (dgLand). Every time reads nsClock(). Logs digest {op, n} only.
   The kind 'digest' (round 67 F, mockups/round67/f-digest-glance.html, plan Task 4): count tiles by kind (DG_KD), a tile
   opens its rows under the tiles (DG.open), a row jumps to its window (ckFocus and its ping), opens a CI run or deploy
   (openLink, quietly) or the scheduled jobs. An ask row whose question is still the one on screen (dgHash of the live
   t.ag.askKey is the row's askH) shows that question and its options read live from t.ag.ask into the open card only;
   its buttons (data-ck="answer", so see_helm only counts them and use_helm refuses them: SEE_ANSWER, NOVA_PRESS_NEVER)
   answer through the cockpit's own ckTryAnswer, only from the user's trusted click and never while Nova presses. Labels
   are fixed words and indexes only: no window or job name, no Claude text in a tip or an aria-label. show digest
   answers counts with fixed words (dgShow).
   The quiet done form (plan Task 5, the mockup's quietLine, glow and optSay2): the events that are not quiet (a muted
   window's are) gather for DG_GATHER from the first one (DG.gT, DG.batch); then dgTell runs once for them all. Only a
   Claude window that finished or failed gets the form, with dgDone() chime or speak (a waiting question never: the
   cockpit's amber ping marks it; CI, deploys and jobs stay in the ring): one nsChime (not in speak mode, do not disturb
   or with the chime off), the digest chip (landed by dgLand unless its card is open) and NOVA AI glow green for 2.6 s
   (.qglow, on nsAnchorEl: the tab while the dock hides, the tray while the chip hides; NOVA AI's on a ::after layer), one line beside the anchor (DG.qt, .ns-qt,
   outside the dock and the cards, in SEE_QUIET; role=status) or along the top of the open card (.inc) that fades after
   3.6 s. Its words are fixed with window names only (dgLine), never Claude's text. While the page is hidden only the
   chime sounds. Logs told {how, kind, n}. */
const DG={ev:[],seq:0,awayAt:0,from:0,subs:[],q:[],gT:0,batch:[],open:null,qt:null,qtT:0};
const DG_MAX=200,DG_SAME=10000,DG_AWAY=300000;
/* the ring's agent kinds to the cue and say kinds; ci, deploy and jobs have none and are never said */
const DG_CUE={done:'done',fail:'failed',ask:'waiting'};
/* the last state of each project's CI and deploy (top|kind), so a read without one (null for a moment) never repeats an
   event; memory only, one entry a project and kind */
const DG_REM=new Map();
/* an event: {id, k:'done'|'fail'|'ask'|'ci'|'deploy', at, wid, name, dur, askH, ok, src:'agent'|'remote'|'job', top, url,
   answered}; askH is dgHash of the question's key, never the key (it holds Claude's question, options and command) */
const dgHash=s=>hashNum(String(s||''));
const dgUrl=u=>{try{const x=new URL(String(u||''));return x.protocol==='http:'||x.protocol==='https:'?x.href:undefined;}catch{return undefined;}};
/* adds an event (newest first; its id when it has none) and tells the subscribers; an agent event within DG_SAME of
   the newest one of its window and kind is merged into it (null), an ask only when it is the same question and that
   one is still unanswered */
function dgPush(e,quiet){
  if(e.wid!=null){const o=DG.ev.find(x=>x.wid===e.wid&&x.k===e.k);if(o&&e.at-o.at<DG_SAME&&(e.k!=='ask'||(o.askH===e.askH&&!o.answered)))return null;}
  if(!e.id)e.id=++DG.seq;DG.ev.unshift(e);if(DG.ev.length>DG_MAX)DG.ev.length=DG_MAX;
  for(const f of DG.subs.slice()){try{f({e,quiet:!!quiet});}catch(err){log.warn('nova','digest subscriber failed',{reason:err?.message??String(err)});}}
  return e;
}
const dgOnNew=fn=>{DG.subs.push(fn);return()=>{const i=DG.subs.indexOf(fn);if(i>=0)DG.subs.splice(i,1);};};
/* the events newer than at, newest first */
const dgSince=at=>DG.ev.filter(e=>e.at>at);
/* a confirmed note from the cockpit (ckNotify's kinds) */
function dgAgent(t,kind){
  try{
    const k={done:'done',failed:'fail',waiting:'ask'}[kind],a=t?.ag;if(!k||!a)return null;
    const e={id:0,k,at:nsClock(),wid:t.wid,name:ckName(t),src:'agent',answered:false};
    if(k!=='ask'&&a.runAt){const end=a.endAt>=a.runAt?a.endAt:Date.now();e.dur=Math.max(0,end-a.runAt);}
    if(k==='ask')e.askH=dgHash(a.askKey);
    return dgPush(e,!!a.muted);
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});return null;}
}
/* the question with this key was answered: its newest ask row of the window is marked (ckAnswer, Helm's own answer);
   only a mark that changed repaints the digest (its tiles, and the row's buttons go) */
function dgAnswered(t,key){
  try{
    if(!key)return;const h=dgHash(key),e=DG.ev.find(x=>x.k==='ask'&&x.wid===t.wid&&x.askH===h);
    if(e&&!e.answered){e.answered=true;if(NS.chips.has('digest'))nsPaintSoon('digest');}
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});}
}
/* the cockpit's state change (ckApply; prevKey the question's key read before this screen cleared it): only straight
   from waiting into work counts as an answer typed in the terminal; Esc, an interrupt or a close (idle, done, failed,
   ended) cannot tell, so nothing is marked */
function dgState(t,prev,st,prevKey){
  if(prev==='waiting'&&st==='working')dgAnswered(t,prevKey);
  /* any other way a question left the screen (Esc, an interrupt, a close): an open digest card drops its buttons (a
     state change only, never per output chunk) */
  else if(prev==='waiting'&&NS.chips.get('digest')?.card)nsPaintSoon('digest');
}
/* a project's remote status read: CI or a deploy that ended (ok or fail) since the last read; the first read seeds; a
   read without CI or a deploy keeps the last state it had (DG_REM), so its return is no new event */
function dgRemote(top,prev,next){
  try{
    if(!next)return;
    for(const k of ['ci','deploy']){
      const id=String(top||'')+'|'+k,n=next[k],st=n?.state,last=prev?.[k]?.state??DG_REM.get(id);
      if(st)DG_REM.set(id,st);
      if(!prev||(st!=='ok'&&st!=='fail')||last===st)continue;
      dgPush({k,at:nsClock(),name:baseName(String(top||'')),ok:st==='ok',src:'remote',top,url:dgUrl(n.url),answered:false},false);
    }
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});}
}
/* the jobs view's refresh: a job known before whose last run is newer; the first read seeds. Jobs are read only while
   the view is open (no polling of its own), so runs that ended while it was closed land when it opens again */
function dgJobs(prevList,nextList){
  try{
    if(!Array.isArray(prevList)||!Array.isArray(nextList))return;
    const last=j=>{const v=j?.lastAt?Date.parse(j.lastAt):NaN;return Number.isFinite(v)?v:null;};
    const before=new Map(prevList.map(j=>[j.id,j]));
    for(const j of nextList){
      if(!before.has(j.id))continue;const n=last(j);if(n==null)continue;const p=last(before.get(j.id));if(p!=null&&n<=p)continue;
      const ok=j.lastResult===0;
      dgPush({k:ok?'done':'fail',at:nsClock(),name:String(j.name||''),ok,src:'job',answered:false},false);
    }
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});}
}
/* away from (hidden or without the focus) and back at; the earliest start of an absence counts */
function dgAway(at){if(!DG.awayAt)DG.awayAt=at;}
function dgBack(at){
  const from=DG.awayAt;if(!from)return;DG.awayAt=0;
  if(at-from<DG_AWAY||!dgSince(from).length)return;
  /* a digest chip still there and unseen keeps its older start: a second absence adds to it */
  const c=NS.chips.get('digest');
  if(!(DG.from&&c&&c.unseen))DG.from=from;
  dgLand();
}
/* lands the digest: its chip, unasked (the gold dot and a ping); an open card repaints with the fresh ring */
function dgLand(){
  const n=dgSince(dgFrom()).length;
  const c=NS.chips.get('digest');
  if(c?.card&&!c.closing){nsFresh(c.card);nsPaintSoon('digest');}
  else nsChip('digest');
  log.info('nova','digest',{op:'landed',n});
}
function dgAwayCheck(){if(document.hidden||!document.hasFocus())dgAway(nsClock());else dgBack(nsClock());}
addEventListener('blur',dgAwayCheck);
addEventListener('focus',dgAwayCheck);
document.addEventListener('visibilitychange',dgAwayCheck);

/* ---- the digest card (round 67 F) ---- */
const DG_SPAN=12*3600e3;
/* where the digest starts: the away start (DG.from), else the last 12 hours (a "what happened" read) */
const dgFrom=()=>DG.from||nsClock()-DG_SPAN;
/* the events the digest shows, newest first */
const dgShown=()=>dgSince(dgFrom());
const dgOpenAsk=e=>e.k==='ask'&&!e.answered;
const dgTile=e=>e.wid!=null?tiles.find(x=>x.wid===e.wid)||null:null;
const DG_IC={
  ok:nsSv('<path d="M3.5 8.5l3 3 6-6.5"/>'),
  fail:nsSv('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>'),
  wait:nsSv('<path d="M8 4.5V8l2 1.5"/><circle cx="8" cy="8" r="5.5"/>'),
  ci:nsSv('<circle cx="4" cy="4" r="1.6"/><circle cx="4" cy="12" r="1.6"/><circle cx="12" cy="8" r="1.6"/><path d="M4 5.6v4.8M5.6 4h2.4a2 2 0 0 1 2 2v.4"/>'),
  deploy:nsSv('<path d="M8 10.5V3M5 6l3-3 3 3"/><path d="M3 10.5v1.5a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 13 12v-1.5"/>'),
  bellOff:nsSv('<path d="M4 11V7a4 4 0 0 1 6.3-3.3M12 7v4l1 1.5H3M6.6 14a1.5 1.5 0 0 0 2.8 0M2.5 2.5l11 11"/>')};
/* the tiles: each kind's word, color and icon (the mockup's KD in its order KORD), then All */
const DG_KD={done:{l:'Finished',c:'var(--green)',ic:DG_IC.ok},fail:{l:'Failed',c:'var(--red)',ic:DG_IC.fail},
  ask:{l:'Waiting for you',c:'var(--orange)',ic:DG_IC.wait},ci:{l:'CI changed',c:'var(--blue)',ic:DG_IC.ci},
  deploy:{l:'Deploys',c:'var(--teal)',ic:DG_IC.deploy},all:{l:'All',c:'rgba(235,235,245,.7)',ic:DG_IC.wait}};
const DG_ORD=['done','fail','ask','ci','deploy','all'];
/* the footer's line, by what happens when something finishes (dgDone) */
const DG_DONE={chime:'When something finishes: chime and glow, Nova says it in a talk',speak:'When something finishes: Nova says it',
  off:'When something finishes: nothing, the digest only'};
/* the user's choice of what happens when something finishes: chime, speak or off (Settings > Nova, Task 7) */
function dgDone(){return SET.novaDone||'chime';}
/* do not disturb or quiet hours now (Task 7 gives it its body) */
function dgSilent(){return false;}
/* the chime on or off (the card's bell: from 'card'; the key: 'key'): kept, Settings follows, an open Settings draft
   drops its own chime pick (so Apply never turns it back), the card's bell repaints */
function dgChimeSet(on,from){
  on=!!on;SET.novaChime=on;store.set('canvas-terminal-settings',SET);pfSync();
  if(NOVA.edit)delete NOVA.edit.chime;
  log.info('nova','chime',{on,from});
  const b=NS.chips.get('digest')?.card?.querySelector('.ns-body');if(b?._dg)dgFoot(b);
}
/* "Good morning" when the span covers the night (00:00 to 05:00 of the day it ends) and it ends in the morning (05:00
   to 11:59), else "While you were away" */
function dgTitle(from,to){
  const t=new Date(to),h=t.getHours(),y=t.getFullYear(),m=t.getMonth(),d=t.getDate();
  return h>=5&&h<12&&from<=new Date(y,m,d).getTime()&&to>=new Date(y,m,d,5).getTime()?'Good morning':'While you were away';
}
const dgMorning=()=>dgTitle(dgFrom(),nsClock())==='Good morning';
/* a tile's count: an ask only while unanswered */
const dgCount=(k,ev)=>k==='all'?ev.length:k==='ask'?ev.filter(dgOpenAsk).length:ev.filter(e=>e.k===k).length;
/* a row's badge and words: fixed words, the window's or the job's name as the badge */
function dgWords(e){
  if(e.src==='job')return{w:e.name,t:e.ok?'Scheduled job finished':'Scheduled job failed'};
  if(e.k==='ci')return{w:e.name,t:e.ok?'CI passing':'CI failing'};
  if(e.k==='deploy')return{w:e.name,t:e.ok?'Deployed':'Deploy failed'};
  if(e.k==='done')return{w:e.name,t:'Claude finished',sub:e.dur!=null?'after '+ckFmt(e.dur/1000):''};
  if(e.k==='fail')return{w:e.name,t:'Claude stopped on an error'};
  return{w:e.name,t:e.answered?'Answered':'Claude asks'};
}
/* a row's aria-label: the tile's word and the row's number only */
function dgRowLabel(e,i){
  const w=DG_KD[e.k].l+' row '+i;
  return e.src==='agent'?w+', jump to its window':e.src==='remote'?w+', open the run':w;
}
/* an ask row's window while its question is still the one on screen and unanswered, else null */
function dgLiveAsk(e){
  if(e.k!=='ask'||e.answered)return null;
  const t=dgTile(e),a=t?.ag;
  return a&&a.st==='waiting'&&a.ask&&a.askKey&&dgHash(a.askKey)===e.askH?t:null;
}
/* the question box: Claude's question and its options read live from the cockpit (as text, never stored or logged),
   each option a button the cockpit's way (data-ck="answer", data-opt; data-text for a typed answer) */
function dgAskBox(t){
  const k=t.ag.ask,box=padEl('div','ns-dg-q'),q=padEl('q',null,String(k.q||''));q.setAttribute('dir','auto');box.append(q);
  const bs=padEl('div','ns-dg-qb');
  const btn=(text,set,pri)=>{const b=padEl('button','ns-dg-ob'+(pri?' pri':''),text);b.type='button';b.dataset.ck='answer';Object.assign(b.dataset,set);b.setAttribute('dir','auto');return b;};
  if(k.opts?.length)k.opts.forEach((o,i)=>bs.append(btn(String(o.label||o.k),k.menu?{opt:String(o.k)}:{opt:String(o.k),text:String(o.k)},i===0)));
  else if(!k.menu&&!['hook','work','multi'].includes(k.kind))['yes','continue','do it'].forEach((x,i)=>bs.append(btn(x,{text:x},i===0)));
  if(bs.childElementCount)box.append(bs,padEl('small','ns-dg-qn','Only you answer. Nova never clicks these.'));
  return box;
}
function dgRowEl(e,i){
  const w=dgWords(e),li=padEl('li','ns-dg-r'+(e.seen?' seen':''));li.dataset.id=String(e.id);li.style.setProperty('--dc',DG_KD[e.k].c);
  const b=padEl('button','ns-dg-row');b.type='button';b.dataset.dg='row';b.setAttribute('aria-label',dgRowLabel(e,i));
  const m=padEl('div','ns-dg-m'),tl=padEl('b'),wn=padEl('span','ns-dg-w',w.w||'');wn.setAttribute('dir','auto');
  tl.append(wn,w.t);m.append(tl);if(w.sub)m.append(padEl('small',null,w.sub));
  b.append(padEl('i','ns-dg-d'),m,padEl('span','ns-dg-tm',timeHm(e.at)));
  li.append(b);
  const t=dgLiveAsk(e);if(t)li.append(dgAskBox(t));
  return li;
}
/* a tile's rows under the tiles: its word, how many, the close X, the rows newest first */
function dgRowsEl(k){
  const ev=dgShown(),rows=k==='all'?ev:ev.filter(e=>e.k===k),kd=DG_KD[k];
  const ph=padEl('div','ns-dg-ph');ph.style.setProperty('--dc',k==='all'?'var(--text)':kd.c);
  const x=padEl('button','ns-dg-ib');x.type='button';x.dataset.dg='close';x.title='Close the rows';x.setAttribute('aria-label','Close the rows');x.innerHTML=NS_IC.x;
  ph.append(padEl('b',null,k==='all'?'Everything':kd.l),padEl('span',null,rows.length+(rows.length===1?' row':' rows')),x);
  const ul=padEl('ul','ns-dg-rl');ul.append(...rows.map((e,i)=>dgRowEl(e,i+1)));
  return [ph,ul];
}
/* a tile: a button while it counts something, else a dimmed box; the ask tile pulses while one waits, and reads
   Answered once all are */
function dgTileEl(k,ev){
  const kd=DG_KD[k],n=dgCount(k,ev),word=k==='ask'&&!n&&ev.some(e=>e.k==='ask')?'Answered':kd.l,on=DG.open===k;
  const el=padEl(n?'button':'div','ns-dg-tile'+(n?'':' off')+(k==='all'?' all':'')+(k==='ask'&&n?' hot':'')+(on?' on':''));
  el.dataset.k=k;el.style.setProperty('--dc',kd.c);
  if(n){el.type='button';el.dataset.dg='tile';el.setAttribute('aria-expanded',String(on));}else el.setAttribute('role','group');
  el.setAttribute('aria-label',word+', '+n);
  const ic=padEl('span','ns-dg-ic');ic.innerHTML=kd.ic;
  el.append(ic,padEl('b','ns-dg-n',String(n)),padEl('span','ns-dg-l',k==='all'?'All, newest first':word));
  return el;
}
/* the frame once (its clicks and keys wired once per card body), then everything */
function dgBody(b){
  if(!b._dg){
    b._dg=true;b.classList.add('ns-q');
    b.innerHTML='<div class="ns-dg"><div class="ns-dg-hd"><div class="ns-dg-hi"></div><div class="ns-dg-sub"></div></div>'+
      '<div class="ns-dg-g" role="group" aria-label="What happened, by kind"></div><div class="ns-dg-x"><div class="ns-dg-xi"></div></div>'+
      '<div class="ns-dg-ft"><span></span><button type="button" class="ns-dg-ib ns-dg-bell" data-dg="bell" aria-label="Chime on or off"></button></div></div>';
    dgWire(b);
  }
  dgKeep(b,()=>dgPaint(b));
}
function dgPaint(b){
  const ev=dgShown(),from=dgFrom(),now=nsClock();
  b.querySelector('.ns-dg-hi').textContent=dgTitle(from,now);
  b.querySelector('.ns-dg-sub').textContent='While you were away, '+timeHm(from)+' to '+timeHm(now);
  b.querySelector('.ns-dg-g').replaceChildren(...DG_ORD.map(k=>dgTileEl(k,ev)));
  const x=b.querySelector('.ns-dg-x'),xi=b.querySelector('.ns-dg-xi');
  clearTimeout(b._dgT);
  if(DG.open){dgFillRows(xi,DG.open);x.classList.add('on');}
  else{x.classList.remove('on');xi.replaceChildren();}
  dgFoot(b);
}
/* the rows of a tile into the open card; a question the user just answered here keeps its "You answered" box (it lives
   in the open card's DOM only, never in the ring) while its row is shown and answered */
function dgFillRows(xi,k){
  const kept=new Map();
  for(const q of xi.querySelectorAll('li[data-id]>.ns-dg-q'))if(q.querySelector('.ns-dg-ok'))kept.set(q.parentElement.dataset.id,q);
  xi.replaceChildren(...dgRowsEl(k));
  for(const [id,q] of kept){
    const li=xi.querySelector(`li[data-id="${CSS.escape(id)}"]`),e=DG.ev.find(x=>String(x.id)===id);
    if(li&&e?.answered&&!li.querySelector('.ns-dg-q'))li.append(q);
  }
}
function dgFoot(b){
  b.querySelector('.ns-dg-ft span').textContent=DG_DONE[dgDone()]||DG_DONE.chime;
  const bell=b.querySelector('.ns-dg-bell'),on=SET.novaChime!==false;
  bell.classList.toggle('on',on);bell.title=on?'Chime on':'Chime off';bell.setAttribute('aria-pressed',String(on));
  bell.innerHTML=on?TIME_IC.bell:DG_IC.bellOff;
}
/* the control that had the keys has them again after a repaint: a tile by its kind, a row by its event, else the
   button of the same data-dg, else the card */
function dgKeep(b,fn){
  const a=document.activeElement;
  if(!a||!b.contains(a)){fn();return;}
  const k=a.dataset?.dg==='tile'?a.dataset.k:null,id=a.closest('li[data-id]')?.dataset.id,dg=a.dataset?.dg;
  fn();
  if(a.isConnected&&document.activeElement===a)return;
  const to=k?b.querySelector(`.ns-dg-tile[data-k="${CSS.escape(k)}"]`):id?b.querySelector(`li[data-id="${CSS.escape(id)}"] .ns-dg-row`):dg?b.querySelector(`[data-dg="${CSS.escape(dg)}"]`):null;
  (to&&to.tagName==='BUTTON'?to:b.closest('.ns-card'))?.focus({preventScroll:true});
}
/* a tile opens its rows under the tiles (the mockup's glOpen: the 380 ms grid-rows spring), the same tile or the X
   closes them */
function dgOpenTile(b,k){
  const was=DG.open;DG.open=DG.open===k?null:k;
  const x=b.querySelector('.ns-dg-x'),xi=b.querySelector('.ns-dg-xi');
  for(const t of b.querySelectorAll('.ns-dg-tile')){const on=t.dataset.k===DG.open;t.classList.toggle('on',on);if(t.tagName==='BUTTON')t.setAttribute('aria-expanded',String(on));}
  clearTimeout(b._dgT);
  if(DG.open){
    dgFillRows(xi,DG.open);x.classList.add('on');
    if(was&&!RM.matches)xi.animate([{opacity:0,transform:'translateY(-4px)'},{opacity:1,transform:'none'}],{duration:220,easing:NS_OUT});
  }else{x.classList.remove('on');if(RM.matches)xi.replaceChildren();else b._dgT=setTimeout(()=>{if(!DG.open)xi.replaceChildren();},380);}
  /* the card grew or shrank: placed again once the spring settled */
  setTimeout(nsLayout,RM.matches?0:400);
}
/* a row: its window comes forward and lights up, a run or deploy opens in the browser, a job opens the jobs */
function dgRowGo(li){
  const e=li&&DG.ev.find(x=>String(x.id)===li.dataset.id);if(!e)return;
  e.seen=true;li.classList.add('seen');
  if(e.src==='agent'){
    const t=dgTile(e);if(!t){toast('That window is closed.');return;}
    ckFocus(t);ping(t);
  }else if(e.src==='remote'){if(!e.url){toast('No link for this run.');return;}openLink(e.url,true);}
  else ccOpen('jobs');
  log.info('nova','digest',{op:'jumped',n:1});
}
/* an answer button: only the user's own click (a trusted event, never while Nova presses: use_helm is refused anyway by
   NOVA_PRESS_NEVER), only for the question the row was drawn for, through the cockpit's ckTryAnswer with the live key
   (it reads the screen again and refuses a changed question with its own note) */
function dgAnswer(ev,btn){
  if(!ev.isTrusted||NOVA.pressing)return;
  const li=btn.closest('li[data-id]'),e=li&&DG.ev.find(x=>String(x.id)===li.dataset.id);if(!e)return;
  const t=dgTile(e);if(!t){toast('That window is closed.');return;}
  const a=t.ag;
  if(!a||a.st!=='waiting'||!a.askKey||dgHash(a.askKey)!==e.askH){toast('The question changed. Read it again before answering',3600);nsPaintSoon('digest');return;}
  const box=btn.closest('.ns-dg-q');for(const x of box.querySelectorAll('[data-ck="answer"]'))x.disabled=true;
  const said=btn.textContent;
  if(!ckTryAnswer(t,a.askKey,btn.dataset.text!=null?{text:btn.dataset.text}:{opt:btn.dataset.opt})){nsPaintSoon('digest');return;}
  e.seen=true;li.classList.add('seen');
  /* kept while the card is open (dgFillRows); the row reads Answered */
  const ok=padEl('span','ns-dg-ok');ok.innerHTML=DG_IC.ok;const s=padEl('span',null,'You answered: '+said);s.setAttribute('dir','auto');ok.append(s);
  box.querySelector('.ns-dg-qb')?.replaceWith(ok);box.querySelector('.ns-dg-qn')?.remove();
  li.querySelector('.ns-dg-row')?.focus({preventScroll:true});
  /* the tiles follow (the cockpit's answer marked the row: dgAnswered asked for this frame too) */
  nsPaintSoon('digest');
  log.info('nova','digest',{op:'answered',n:1});
}
/* the card's clicks and keys (once per card body) */
function dgWire(b){
  b.addEventListener('click',ev=>{
    const ans=ev.target.closest('[data-ck="answer"]');if(ans&&b.contains(ans)){dgAnswer(ev,ans);return;}
    if(ev.target.closest('.ns-dg-q'))return;
    const el=ev.target.closest('[data-dg]');if(!el||!b.contains(el))return;
    const k=el.dataset.dg;
    if(k==='tile')dgOpenTile(b,el.dataset.k);
    else if(k==='close'){const was=DG.open;if(!was)return;dgOpenTile(b,was);b.querySelector(`.ns-dg-tile[data-k="${CSS.escape(was)}"]`)?.focus({preventScroll:true});}
    else if(k==='bell')dgChimeSet(SET.novaChime===false,'card');
    else if(k==='row')dgRowGo(el.closest('li[data-id]'));
  });
  /* keys: nova.tiles
     arrow keys move between the tiles that are buttons (three in a row): left and right one, up and down a row */
  b.addEventListener('keydown',ev=>{
    if(ev.ctrlKey||ev.altKey||ev.metaKey||ev.shiftKey||ev.defaultPrevented||ev.isComposing)return;
    const t=ev.target;if(!t?.matches?.('.ns-dg-tile'))return;
    const d={ArrowLeft:-1,ArrowRight:1,ArrowUp:-3,ArrowDown:3}[ev.key];if(!d)return;
    ev.preventDefault();
    const all=[...b.querySelectorAll('.ns-dg-tile')];
    for(let i=all.indexOf(t)+d;i>=0&&i<all.length;i+=d)if(all[i].tagName==='BUTTON'){all[i].focus({preventScroll:true});return;}
  });
  /* the card's own Close: the digest's start and its open rows go with it */
  b.closest('.ns-card')?.addEventListener('click',ev=>{if(ev.target.closest('.ns-tools .x'))dgClose();});
}
/* the card closed (its X; nsClose takes the chip): the digest starts again from the next absence */
function dgClose(){
  const n=dgShown().length;
  DG.from=0;DG.open=null;
  log.info('nova','digest',{op:'closed',n});
}
/* show digest: counts by kind in fixed words, nothing else (no window or job names: plan F17) */
function dgShow(){
  const ev=dgShown();
  if(!ev.length)return{ok:true,said:'Nothing new.',shown:false};
  const c=k=>ev.filter(e=>e.k===k).length,open=ev.filter(dgOpenAsk).length;
  const parts=[[c('done'),'finished'],[c('fail'),'failed'],[open,'waiting for you'],[c('ask')-open,'answered'],
    [c('ci'),'CI change','CI changes'],[c('deploy'),'deploy','deploys']].filter(p=>p[0]>0).map(([n,one,more])=>n+' '+(n===1||!more?one:more));
  return{ok:true,said:ev.length+' new: '+parts.join(', ')+'.'};
}
/* what lands while the digest is in the dock: its chip and an open card repaint */
dgOnNew(()=>{if(NS.chips.has('digest'))nsPaintSoon('digest');});
nsReg('digest',{
  title:()=>dgTitle(dgFrom(),nsClock()),icon:NS_IC.sun,color:'var(--purple)',w:360,
  /* the ring is memory only: a pinned digest brings no chip back at start (nsInit) */
  has:()=>DG.ev.length>0,
  label:()=>dgMorning()?'Morning':dgShown().length+' new',
  tip:()=>dgTitle(dgFrom(),nsClock())+': '+dgShown().length+' new',
  meta:()=>timeHm(dgFrom())+' to '+timeHm(nsClock()),
  body:b=>dgBody(b),
  open:()=>log.info('nova','digest',{op:'opened',n:dgShown().length}),
  line:'what happened while the user was away (finished, failed, waiting, CI, deploys). No args.',
  params:{type:'object',properties:{}},
  act:(a,ctx)=>dgShow(a,ctx),
  nd:()=>'Digest'});

/* ---- the quiet done form (plan Task 5) ---- */
const DG_GATHER=1500;
/* the line, made once, before its first words (so a screen reader knows the live region before it speaks) */
function dgQt(){
  if(DG.qt?.isConnected)return DG.qt;
  const q=padEl('div','ns-qt');q.setAttribute('role','status');surface.append(q);DG.qt=q;return q;
}
/* the line's words for the Claude windows that finished or failed in one gather window (one event a window, its last):
   fixed words and window names only. {w: the names or '', t: the words, k: 'done' or 'fail' (the dot's color)} */
function dgLine(batch){
  const by=new Map();for(const e of batch)by.set(e.wid??e.id,e);
  const ev=[...by.values()],nf=ev.filter(e=>e.k==='fail').length,nd=ev.length-nf,k=nf?'fail':'done';
  const t=nf?'Claude stopped on an error':'Claude finished';
  if(nd&&nf)return{w:'',t:nd+' finished, '+nf+' failed',k};
  if(ev.length===1)return{w:String(ev[0].name||''),t,k};
  if(ev.length===2)return{w:String(ev[0].name||'')+' and '+String(ev[1].name||''),t,k};
  return{w:'',t:ev.length+(nf?' windows failed':' windows finished'),k};
}
/* the green glow, once (2.4 s in CSS, the class kept 2.6 s); reduced motion: a steady ring for that time */
function dgGlow(el){
  if(!el)return;
  el.classList.remove('qglow');void el.offsetWidth;el.classList.add('qglow');
  clearTimeout(el._qgT);el._qgT=setTimeout(()=>el.classList.remove('qglow'),2600);
}
/* one gather window's events: the quiet form for the Claude windows that finished or failed (Task 6 adds the queue) */
function dgTell(batch){
  const mode=dgDone();if(mode==='off')return;
  const told=batch.filter(e=>e.src==='agent'&&(e.k==='done'||e.k==='fail'));
  if(told.length)dgQuiet(told);
}
function dgQuiet(batch){
  if(SET.nova===false)return;
  const chime=dgDone()==='chime'&&!dgSilent()&&SET.novaChime!==false;
  if(chime)nsChime();
  const L=dgLine(batch);
  log.info('nova','told',{how:chime?'chime':'quiet',kind:L.k,n:batch.length});
  /* the digest lands as on a return (dgLand: the chip unasked with its gold dot, the tab's mark while the dock hides,
     the landed log); an open card only repaints, and its tile's count pops below */
  let c=NS.chips.get('digest');
  if(!(c?.card&&!c.closing)){dgLand();c=NS.chips.get('digest');}
  if(!c||document.hidden)return;
  dgGlow(nsAnchorEl(c));dgGlow(document.getElementById('nova-ai'));
  const open=c.card&&!c.closing?c.card:null;
  /* an open card: its tile's count pops once it is painted (the frame after the ring's repaint) */
  if(open&&!RM.matches)requestAnimationFrame(()=>open.querySelector(`.ns-dg-tile[data-k="${L.k}"] .ns-dg-n`)?.animate([{transform:'scale(1.35)'},{transform:'none'}],{duration:NS_SP.dur,easing:NS_SP.easing}));
  dgQtShow(c,L,open);
}
/* the line beside the anchor on the dock's open side, inside the board; along the top of an open card */
function dgQtShow(c,L,open){
  const q=dgQt(),d=padEl('span','ns-qt-d');d.style.background=DG_KD[L.k].c;
  const parts=[d];
  if(L.w){const b=padEl('b',null,L.w+':');b.setAttribute('dir','auto');parts.push(b,' ');}
  parts.push(padEl('span',null,L.t));
  q.classList.remove('on');q.replaceChildren(...parts);q.classList.toggle('inc',!!open);q.style.width='';
  const {w:bw,h:bh}=nsDims();
  if(open){
    const hd=open.querySelector('.ns-h')?.offsetHeight||0;
    q.style.width=Math.max(0,Math.round(open.offsetWidth-20))+'px';
    q.style.left=Math.round(c.px+10)+'px';q.style.top=Math.round(c.py+hd+6)+'px';q.dataset.side='below';
  }else{
    const a=nsAnchorBox(c),sd=nsSide(),w=q.offsetWidth,h=q.offsetHeight;let x,y;
    if(sd==='left'){x=a.l-12-w;y=a.t+a.h/2-h/2;}else if(sd==='right'){x=a.r+12;y=a.t+a.h/2-h/2;}
    else if(sd==='below'){x=a.l+a.w/2-w/2;y=a.b+12;}else{x=a.l+a.w/2-w/2;y=a.t-12-h;}
    q.style.left=Math.round(clamp(6,x,Math.max(6,bw-w-6)))+'px';q.style.top=Math.round(clamp(6,y,Math.max(6,bh-h-6)))+'px';q.dataset.side=sd;
  }
  void q.offsetWidth;q.classList.add('on');
  /* faded: its words go too, so a screen reader never reaches a stale line */
  clearTimeout(DG.qtT);DG.qtT=setTimeout(()=>{q.classList.remove('on');DG.qtT=setTimeout(()=>{if(!q.classList.contains('on'))q.replaceChildren();},800);},3600);
}
/* the gather: a quiet event (a muted window) stays in the ring only */
dgOnNew(({e,quiet})=>{
  if(quiet)return;
  if(DG.batch.length<DG_MAX)DG.batch.push(e);
  if(DG.gT)return;
  if(SET.nova!==false)dgQt();
  DG.gT=setTimeout(()=>{
    DG.gT=0;const b=DG.batch;DG.batch=[];
    try{dgTell(b);}catch(err){log.warn('nova','told failed',{reason:err?.message??String(err)});}
  },DG_GATHER);
});
