/* ==================== Nova AI's digest: the event ring and away detection (round 67 F) ====================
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
   its buttons (data-ck="answer", so see_app only counts them and use_app refuses them: SEE_ANSWER, NOVA_PRESS_NEVER)
   answer through the cockpit's own ckTryAnswer, only from the user's trusted click and never while Nova AI presses. Labels
   are fixed words and indexes only: no window or job name, no Claude text in a tip or an aria-label. show digest
   answers counts with fixed words (dgShow).
   The quiet done form (plan Task 5, the mockup's quietLine, glow and optSay2): the events that are not quiet (a muted
   window's are) gather for DG_GATHER from the first one (DG.gT, DG.batch); then dgTell runs once for them all. Each event
   has its own choice (round 70 A, dgTellMode: Claude finished, failed, needs you, CI and deploys, timers and reminders;
   Nothing, Chime or Speak); an event set to Chime or Speak gets the form (jobs stay in the ring): one nsChime (not under
   do not disturb, in quiet hours or with the chime off), the digest chip (landed by dgLand unless its card is open) and NOVA AI glow green for 2.6 s
   (.qglow, on nsAnchorEl: the tab while the dock hides (the Nova AI hub's button while its chips hide), the tray while the chip hides; NOVA AI's on a ::after layer), one line beside the anchor (DG.qt, .ns-qt,
   outside the dock and the cards, in SEE_QUIET; role=status) or along the top of the open card (.inc) that fades after
   3.6 s. Its words are fixed with window names only (dgLine), never Claude's text. While the page is hidden only the
   chime sounds. Logs told {how, kind, n}.
   The window the user is looking at (the user, 2026-12-13): a Claude window's event is never announced (no chime, glow,
   line, cue or said line) when Nova has the focus and that window is in front with the keys in it (dgLooking), when it
   came (e.looked) or when it is told (dgSeen); a held queue item loses such windows before it goes (dgQSeen, told aloud
   {how: seen}), so leaving the window later brings no late announcement. The ring and the digest keep the event.
   The speak-up queue (plan Task 6, DG.q): what is said aloud. dgTell hands the gathered Claude events (DG_CUE: done,
   failed, waiting) and CI and deploys (ci_ok, ci_fail, deploy_ok, deploy_fail, by project name; never jobs) and timeDue
   the due reminders and timers to dgQueue, which routes them by their event's choice (dgRoute, dgKindMode): in a live
   talk a cue (nova_cue: the kind, at most 2 names and how many; Rust builds the sentence from its fixed table,
   CUE_PREFIX) unless it is Nothing; outside one a said line (nova_say, one Gemini request) only for Speak; never with
   Nova AI off or under do not disturb or quiet hours (dgSilent). Items carry the talk's NOVA.sess; one of the
   same kind and route that waits takes the new one in (a window counted once, at most 2 names kept); at most
   DG_Q_MAX, an item older than DG_Q_TTL is dropped. One item is in flight at a time, and a talk's cue waits until
   dgReady: Nova AI listening (not speaking, no tool call, no approval and no wake's first turn open) and the user quiet
   for DG_QUIET_USER. A cue answered after the talk changed (or none, or an item of an older talk) is not trusted and
   goes by the outside rules; busy (and a say's EBUSY) keeps it for the next pump (every DG_RETRY while not empty);
   a say waiting while a talk starts goes in as a cue. Any other error drops it, its code never logged. Only window
   names and fixed words ever go; logs told aloud {how: cue, say or dropped, kind, n}. The demo has no Rust: the line
   (dgCueText, the page's English copy of Rust's cue_line) shows as Nova AI's caption. */
const DG={ev:[],seq:0,awayAt:0,from:0,subs:[],q:[],qT:0,gT:0,batch:[],open:null,qt:null,qtT:0};
const DG_MAX=200,DG_SAME=10000,DG_AWAY=300000;
/* the ring's agent kinds to the cue and say kinds (CI and deploys: dgCueKind; jobs have none and are never said) */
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
/* the user is looking at window t (the user, 2026-12-13: Nova AI never tells you about the window you are in): Nova's
   window has the focus (shown, document.hasFocus(), as mxAway reads it) and t is the front window with the keyboard
   focus inside it (where hkFocus puts the keys) */
function dgLooking(t){
  try{return !!t&&t===front&&tiles.includes(t)&&!document.hidden&&document.hasFocus()&&!!t.el?.contains(document.activeElement);}catch{return false;}
}
/* a Claude window's event the user saw: looked at when it came (e.looked) or now. It is never announced, then or later
   (no chime, glow, line, cue or said line); the ring and the digest keep it */
const dgSeen=e=>e?.src==='agent'&&(!!e.looked||dgLooking(dgTile(e)));
/* a confirmed note from the cockpit (ckNotify's kinds) */
function dgAgent(t,kind,jobs=0){
  try{
    const k={done:'done',failed:'fail',waiting:'ask'}[kind],a=t?.ag;if(!k||!a)return null;
    const e={id:0,k,at:nsClock(),wid:t.wid,name:ckName(t),src:'agent',answered:false};
    if(k!=='ask'&&a.runAt){const end=a.endAt>=a.runAt?a.endAt:Date.now();e.dur=Math.max(0,end-a.runAt);}
    if(k==='ask')e.askH=dgHash(a.askKey);
    if(k==='done'&&jobs)e.jobs=jobs;
    if(dgLooking(t))e.looked=true;
    return dgPush(e,!!a.muted);
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});return null;}
}
/* the question with this key was answered: its newest ask row of the window is marked (ckAnswer, Nova's own answer);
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
/* the cockpit's key for the question changed while the window stayed waiting (ckApply: the hooks' placeholder replaced
   by the menu read off the screen, the mod's question read seconds after a screen question): the same ask, so the
   window's newest unanswered ask row that holds the old key's hash takes the new one. A question that went (Esc, an
   interrupt, a close) leaves waiting first, so its row is never re-keyed; a new question after it gets its own row */
function dgRekey(t,oldKey,newKey){
  try{
    if(!oldKey||!newKey||oldKey===newKey)return;
    const e=DG.ev.find(x=>x.k==='ask'&&x.wid===t.wid&&!x.answered);
    if(!e||e.askH!==dgHash(oldKey))return;
    e.askH=dgHash(newKey);
    if(NS.chips.get('digest')?.card)nsPaintSoon('digest');
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});}
}
/* a window left the board (closeTile, once it is out of tiles): an open digest card with an ask row of it repaints, so a
   question that went with the window no longer counts or pulses */
function dgGone(t){
  if(t?.wid!=null&&NS.chips.get('digest')?.card&&DG.ev.some(e=>e.k==='ask'&&e.wid===t.wid))nsPaintSoon('digest');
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
/* blur: read one tick later, so the focus moving into a frame of Nova's own (an HTML or dev preview, where
   document.hasFocus() is true again) is not an absence */
addEventListener('blur',()=>setTimeout(dgAwayCheck,0));
addEventListener('focus',dgAwayCheck);
document.addEventListener('visibilitychange',dgAwayCheck);

/* ---- the digest card (round 67 F) ---- */
const DG_SPAN=12*3600e3;
/* where the digest starts: the away start (DG.from), else the last 12 hours (a "what happened" read) */
const dgFrom=()=>DG.from||nsClock()-DG_SPAN;
/* the events the digest shows, newest first */
const dgShown=()=>dgSince(dgFrom());
/* an ask is open (counted, its tile pulsing, said in show digest) only while its window still waits on that question
   (dgLiveAsk); one that went (Esc, an interrupt, a closed window, another question) stays a plain row, not marked
   answered */
const dgOpenAsk=e=>!!dgLiveAsk(e);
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
/* what Nova AI tells, one choice per event (round 70 A, mockups/round70/a-one-choice-per-event.html; the user, 2026-12-13):
   off (Nothing), chime (the chime and the glow; in a talk Nova AI still says it) or speak (the chime and the glow, and Nova AI says
   it, also outside a talk). Each event's SET key (Settings > Nova AI applies them); an event never chosen gets the defaults
   (DG_TELL_DEF), except that an old explicit single choice (SET.novaDone speak or off) still holds for finished, failed
   and needs you */
const DG_TELL={done:'novaTellDone',fail:'novaTellFail',ask:'novaTellAsk',ci:'novaTellCi',time:'novaTellTime'};
const DG_TELL_V=['off','chime','speak'];
const DG_TELL_DEF={done:'off',fail:'chime',ask:'speak',ci:'off',time:'speak'};
function dgTellMode(ev){
  const k=DG_TELL[ev];if(!k)return 'off';
  const v=SET[k];if(DG_TELL_V.includes(v))return v;
  /* an old single choice the user made (speak or nothing) still holds for the three Claude events; otherwise the
     defaults (the user, 2026-12-13): finished nothing, failed chime, needs you speak, CI nothing, timers speak */
  if(ev!=='ci'&&ev!=='time'){const d=SET.novaDone;if(d==='speak'||d==='off')return d;}
  return DG_TELL_DEF[ev];
}
/* a finished Claude window's choice (the task card's footer reads it) */
function dgDone(){return dgTellMode('done');}
/* the ring's event to its choice: a Claude window's done, fail or ask; a project's CI or deploy; jobs have none */
const dgEvOf=e=>e?.src==='agent'?(['done','fail','ask'].includes(e.k)?e.k:null):e?.src==='remote'?'ci':null;
/* the footer's line: one line while the three Claude choices agree (dgTellMode) */
const DG_DONE={chime:'chime and glow, Nova AI says it in a talk',speak:'chime and glow, and Nova AI says it',off:'nothing, the digest only'};
function dgFootText(){
  const d=dgTellMode('done');
  return dgTellMode('fail')===d&&dgTellMode('ask')===d?'When Claude is done or needs you: '+DG_DONE[d]:'Claude done or waiting: one choice each in Settings > Nova AI';
}
/* a kept "HH:MM" as minutes of the day (def when it is not one) */
function dgHm(s,def){const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s??''));return m?+m[1]*60+ +m[2]:def;}
function dgHmText(s,def){return dgHm(s,-1)<0?def:String(s);}
/* is the minute of the local day `min` inside quiet hours from..to (minutes)? from===to is never quiet; a range whose
   end comes before its start wraps past midnight (22:00 to 07:00: 23:30 and 06:59 are quiet, 07:00 is not) */
function dgQuietAt(min,from,to){
  if(from===to)return false;
  return from<to?min>=from&&min<to:min>=from||min<to;
}
/* do not disturb or quiet hours at `at` (Settings > Nova AI): no chime and no voice; the glow, the line, the digest, the
   time card and Windows notifications stay. Quiet hours read the local wall clock of nsClock() (a DST night only moves
   the wall clock, which is what the user set) */
function dgSilent(at=nsClock()){
  if(SET.novaDnd===true)return true;
  if(SET.novaQuiet!==true)return false;
  const d=new Date(at);
  return dgQuietAt(d.getHours()*60+d.getMinutes(),dgHm(SET.novaQFrom,1320),dgHm(SET.novaQTo,420));
}
/* the chime on or off (the card's bell: from 'card'; the key: 'key'; Settings' Apply: 'settings'): kept, Settings follows, an open Settings draft
   drops its own chime pick (so Apply never turns it back), the card's bell repaints */
function dgChimeSet(on,from){
  on=!!on;SET.novaChime=on;store.set('canvas-terminal-settings',SET);pfSync();
  if(NOVA.edit)delete NOVA.edit.chime;
  log.info('nova','chime',{on,from});
  const b=NS.chips.get('digest')?.card?.querySelector('.ns-body');if(b?._dg)dgFoot(b);
  if(NS.chips.get('task')?.card)nsPaintSoon('task');
}
/* the key (nova.chime) and Nova AI's nova_action: the chime on or off at once, with a toast */
function nsChimeKey(){
  /* keys: nova.chime */
  const on=SET.novaChime===false;dgChimeSet(on,'key');toast(on?'Chime on':'Chime off');
}
/* "Good morning" when the span covers the night (00:00 to 05:00 of the day it ends) and it ends in the morning (05:00
   to 11:59), else "While you were away" */
function dgTitle(from,to){
  const t=new Date(to),h=t.getHours(),y=t.getFullYear(),m=t.getMonth(),d=t.getDate();
  return h>=5&&h<12&&from<=new Date(y,m,d).getTime()&&to>=new Date(y,m,d,5).getTime()?'Good morning':'While you were away';
}
const dgMorning=()=>dgTitle(dgFrom(),nsClock())==='Good morning';
/* a tile's count: an ask only while its window still waits on it (dgOpenAsk) */
const dgCount=(k,ev)=>k==='all'?ev.length:k==='ask'?ev.filter(dgOpenAsk).length:ev.filter(e=>e.k===k).length;
/* a row's badge and words: fixed words, the window's or the job's name as the badge */
function dgWords(e){
  if(e.src==='job')return{w:e.name,t:e.ok?'Scheduled job finished':'Scheduled job failed'};
  if(e.k==='ci')return{w:e.name,t:e.ok?'CI passing':'CI failing'};
  if(e.k==='deploy')return{w:e.name,t:e.ok?'Deployed':'Deploy failed'};
  if(e.k==='done')return{w:e.name,t:e.jobs?'Claude replied':'Claude finished',sub:[e.dur!=null?'after '+ckFmt(e.dur/1000):'',e.jobs?ckJobs(e.jobs):''].filter(Boolean).join(', ')};
  if(e.k==='fail')return{w:e.name,t:'Claude stopped on an error'};
  return{w:e.name,t:e.answered?'Answered':dgOpenAsk(e)?'Claude asks':'Claude asked'};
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
  if(bs.childElementCount)box.append(bs,padEl('small','ns-dg-qn','Only you answer. Nova AI never clicks these.'));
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
  const x=padEl('button','ns-dg-ib');x.type='button';x.dataset.dg='close';x.dataset.tip='Close the rows';x.setAttribute('aria-label','Close the rows');x.innerHTML=NS_IC.x;
  ph.append(padEl('b',null,k==='all'?'Everything':kd.l),padEl('span',null,rows.length+(rows.length===1?' row':' rows')),x);
  const ul=padEl('ul','ns-dg-rl');ul.append(...rows.map((e,i)=>dgRowEl(e,i+1)));
  return [ph,ul];
}
/* a tile: a button while it counts something, else a dimmed box; the ask tile pulses while one waits, and reads
   Answered once every ask is answered (a question that went unanswered keeps the tile's own word) */
function dgTileEl(k,ev){
  const kd=DG_KD[k],n=dgCount(k,ev),asks=k==='ask'?ev.filter(e=>e.k==='ask'):[];
  const word=!n&&asks.length&&asks.every(e=>e.answered)?'Answered':kd.l,on=DG.open===k;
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
  /* its chip is always in the dock (the user, 2026-12-14): with nothing new the card says so (the chime's switch stays) */
  nsEmpty(b.querySelector('.ns-dg'),['.ns-dg-hd','.ns-dg-g','.ns-dg-x'].map(s=>b.querySelector(s)),!ev.length,'Nothing new while you were away.');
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
  b.querySelector('.ns-dg-ft span').textContent=dgFootText();
  const bell=b.querySelector('.ns-dg-bell'),on=SET.novaChime!==false;
  bell.classList.toggle('on',on);bell.dataset.tip=on?'Chime on':'Chime off';bell.setAttribute('aria-pressed',String(on));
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
/* the checks every card's answer button shares (the digest's rows, the task card, part 76991): the user's own trusted
   click, never while Nova AI presses, window t still there and still waiting on the question whose key hashes to askH
   (else the toast and false: the card repaints), then the box's buttons are disabled and ckTryAnswer answers with the
   live key (it reads the screen again). true when it answered */
function nsAnswer(ev,btn,t,askH){
  if(!ev?.isTrusted||NOVA.pressing)return false;
  const a=t?.ag;
  if(!t||!tiles.includes(t)||!a||a.st!=='waiting'||!a.askKey||dgHash(a.askKey)!==askH){toast('The question changed. Read it again before answering',3600);return false;}
  const box=btn.closest('.ns-dg-q');if(box)for(const x of box.querySelectorAll('[data-ck="answer"]'))x.disabled=true;
  return ckTryAnswer(t,a.askKey,btn.dataset.text!=null?{text:btn.dataset.text}:{opt:btn.dataset.opt});
}
/* an answer button: only the user's own click (a trusted event, never while Nova AI presses: use_app is refused anyway by
   NOVA_PRESS_NEVER), only for the question the row was drawn for, through the cockpit's ckTryAnswer with the live key
   (it reads the screen again and refuses a changed question with its own note) */
function dgAnswer(ev,btn){
  if(!ev.isTrusted||NOVA.pressing)return;
  const li=btn.closest('li[data-id]'),e=li&&DG.ev.find(x=>String(x.id)===li.dataset.id);if(!e)return;
  const t=dgTile(e);if(!t){toast('That window is closed.');return;}
  const box=btn.closest('.ns-dg-q');
  const said=btn.textContent;
  if(!nsAnswer(ev,btn,t,e.askH)){nsPaintSoon('digest');return;}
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
  const c=k=>ev.filter(e=>e.k===k).length,open=ev.filter(dgOpenAsk).length,ans=ev.filter(e=>e.k==='ask'&&e.answered).length;
  /* an ask neither open nor answered (Esc, an interrupt, a closed window): a question no longer waiting */
  const parts=[[c('done'),'finished'],[c('fail'),'failed'],[open,'waiting for you'],[ans,'answered'],
    [c('ask')-open-ans,'question no longer waiting','questions no longer waiting'],
    [c('ci'),'CI change','CI changes'],[c('deploy'),'deploy','deploys']].filter(p=>p[0]>0).map(([n,one,more])=>n+' '+(n===1||!more?one:more));
  return{ok:true,said:ev.length+' new: '+parts.join(', ')+'.'};
}
/* what lands while the digest is in the dock: its chip and an open card repaint */
dgOnNew(()=>{if(NS.chips.has('digest'))nsPaintSoon('digest');});
nsReg('digest',{
  title:()=>dgShown().length?dgTitle(dgFrom(),nsClock()):'Digest',icon:NS_IC.sun,color:'var(--purple)',w:360,
  /* the ring is memory only: a pinned digest brings no chip back at start (nsInit skips a kind with an init; only the
     demo's init lands one) */
  has:()=>DG.ev.length>0,
  /* with nothing new the chip is quiet: its plain name, never "0 new" */
  label:()=>{const n=dgShown().length;return !n?'Digest':dgMorning()?'Morning':n+' new';},
  tip:()=>{const n=dgShown().length;return n?dgTitle(dgFrom(),nsClock())+': '+n+' new':'Digest: nothing new';},
  meta:()=>timeHm(dgFrom())+' to '+timeHm(nsClock()),
  body:b=>dgBody(b),
  open:()=>log.info('nova','digest',{op:'opened',n:dgShown().length}),
  line:'what happened while the user was away (finished, failed, waiting, CI, deploys). No args.',
  params:{type:'object',properties:{}},
  act:(a,ctx)=>dgShow(a,ctx),
  /* from nsInit: the demo's invented night (dgDemoSeed); the app's ring starts empty */
  init:()=>{if(!IN_TAURI&&!navigator.webdriver)dgDemoSeed();},
  /* its chip is always in the dock, also with nothing new (the user, 2026-12-14); a landing fills that chip */
  always:true,
  nd:()=>'Digest'});
/* the demo world (plan Task 9): invented events of last night, two finished, one failed and one waiting, in the demo's
   project names (no window: those sessions are closed, so a row says so and the ask row has no buttons), the digest
   from 23:00 (or 6 hours before the last event when the night is too short), the chip landed quietly (no gold dot at
   start). Not under automation (as the tour and Nova AI's start), so the demo's tests start with an empty ring; a test
   calls it. Pushed quiet: no chime, no line, no cue */
function dgDemoSeed(){
  const now=nsClock(),mid=new Date(now);mid.setHours(0,0,0,0);
  const end=now-15*60e3;let from=mid.getTime()-3600e3;if(end-from<3600e3)from=end-6*3600e3;
  const at=f=>Math.round(from+(end-from)*f);
  for(const [f,k,name,dur] of [[.2,'done','nebula-app',18*60e3],[.45,'fail','pixel-notes',0],[.7,'done','orbit-api',42*60e3],[.9,'ask','nebula-app',0]]){
    const e={id:0,k,at:at(f),name,src:'agent',answered:false};
    if(k==='done')e.dur=dur;if(k==='ask')e.askH=dgHash('demo');
    dgPush(e,true);
  }
  DG.from=from;
  nsChip('digest',{quiet:true});
  log.info('nova','digest',{op:'landed',n:dgShown().length});
}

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
  const cl=batch.filter(e=>e.k==='done'||e.k==='fail');
  if(!cl.length)return dgLineOther(batch);
  const by=new Map();for(const e of cl)by.set(e.wid??e.id,e);
  const ev=[...by.values()],nf=ev.filter(e=>e.k==='fail').length,nd=ev.length-nf,k=nf?'fail':'done';
  const t=nf?'Claude stopped on an error':ev.every(e=>e.jobs)?'Claude replied':'Claude finished';
  /* every window of the batch had a task that finished there (tkDoneIn): the task's words (T12), no window names */
  if(typeof tkDoneIn==='function'&&ev.length&&ev.every(e=>e.wid!=null&&tkDoneIn(e.wid))){
    const n=ev.length,tk=nf?'stopped on an error':'done';
    if(nd&&nf)return{w:'',t:(nd===1?'Task done':nd+' tasks done')+', '+nf+' stopped on an error',k,task:true};
    return{w:'',t:n===1?'Task '+tk:n+' tasks '+tk,k,task:true};
  }
  if(nd&&nf)return{w:'',t:nd+' finished, '+nf+' failed',k};
  if(ev.length===1)return{w:String(ev[0].name||''),t,k};
  if(ev.length===2)return{w:String(ev[0].name||'')+' and '+String(ev[1].name||''),t,k};
  return{w:'',t:ev.length+(nf?' windows failed':' windows finished'),k};
}
/* the line for a batch with no finished or failed Claude window: a waiting question (k 'ask'), else CI and deploys that
   ended (one a project and kind, its last; the row's own words for one) */
function dgLineOther(batch){
  const asks=new Map();for(const e of batch)if(e.k==='ask')asks.set(e.wid??e.id,e);
  if(asks.size){
    const ev=[...asks.values()],t='Claude is waiting for you';
    if(ev.length===1)return{w:String(ev[0].name||''),t,k:'ask'};
    if(ev.length===2)return{w:String(ev[0].name||'')+' and '+String(ev[1].name||''),t,k:'ask'};
    return{w:'',t:ev.length+' windows are waiting for you',k:'ask'};
  }
  const rm=new Map();for(const e of batch)if(e.k==='ci'||e.k==='deploy')rm.set(e.k+'|'+(e.top??e.name),e);
  const ev=[...rm.values()];
  if(!ev.length)return{w:'',t:'',k:'done'};
  if(ev.length===1)return{w:String(ev[0].name||''),t:dgWords(ev[0]).t,k:ev[0].k};
  const ci=ev.filter(e=>e.k==='ci').length;
  return{w:'',t:ci===ev.length?ev.length+' CI changes':!ci?ev.length+' deploys ended':ev.length+' CI and deploy changes',k:ci?'ci':'deploy'};
}
/* the green glow, once (2.4 s in CSS, the class kept 2.6 s); reduced motion: a steady ring for that time */
function dgGlow(el){
  if(!el)return;
  el.classList.remove('qglow');void el.offsetWidth;el.classList.add('qglow');
  clearTimeout(el._qgT);el._qgT=setTimeout(()=>el.classList.remove('qglow'),2600);
}
/* a ring event's cue and say kind: a Claude window's done, failed or waiting; a project's ci_ok, ci_fail, deploy_ok or
   deploy_fail (round 70 A); jobs have none */
function dgCueKind(e){
  if(e.src==='agent')return DG_CUE[e.k]||null;
  if(e.src==='remote'&&(e.k==='ci'||e.k==='deploy'))return e.k+(e.ok?'_ok':'_fail');
  return null;
}
/* one gather window's events: those whose event is not set to Nothing (dgTellMode) and that the user did not see (dgSeen)
   get the quiet form, then the speak-up queue (one item a kind: its windows or projects, each once, in the order they
   came; it routes by the event's choice) */
function dgTell(batch){
  let seen=0;
  const told=batch.filter(e=>{const ev=dgEvOf(e);if(!ev||dgTellMode(ev)==='off')return false;if(dgSeen(e)){seen++;return false;}return true;});
  if(seen)log.info('nova','told',{how:'seen',n:seen});
  if(!told.length)return;
  dgQuiet(told);
  const by=new Map();
  for(const e of told){
    const k=dgCueKind(e);if(!k)continue;
    if(!by.has(k))by.set(k,new Map());by.get(k).set(e.src==='remote'?'p:'+String(e.top??e.name):e.wid??-e.id,String(e.name||''));
  }
  for(const [kind,m] of by)dgQueue({kind,names:[...m.values()],n:m.size,win:[...m.entries()]});
}
/* the form: one chime (Chime and Speak alike; never with the chime off, under do not disturb or in quiet hours), the glow
   and the line */
function dgQuiet(batch){
  if(SET.nova===false)return;
  const chime=!dgSilent()&&SET.novaChime!==false;
  if(chime)nsChime();
  const L=dgLine(batch);
  log.info('nova','told',{how:chime?'chime':'quiet',kind:L.k,n:batch.length});
  /* the digest lands as on a return (dgLand: the chip unasked with its gold dot, the tab's mark while the dock hides,
     the landed log); an open card only repaints, and its tile's count pops below */
  let c=NS.chips.get('digest');
  if(!(c?.card&&!c.closing)){dgLand();c=NS.chips.get('digest');}
  if(!c||document.hidden)return;
  /* a task's done line anchors on the task chip when it is in the dock (the digest still landed above) */
  const tc=L.task?NS.chips.get('task'):null,an=tc&&!tc.closing?tc:c;
  dgGlow(nsAnchorEl(an));dgGlow(document.getElementById('nova-ai'));
  const open=an.card&&!an.closing?an.card:null;
  /* an open digest card: its tile's count pops once it is painted (the frame after the ring's repaint) */
  if(open&&an===c&&!RM.matches)requestAnimationFrame(()=>open.querySelector(`.ns-dg-tile[data-k="${L.k}"] .ns-dg-n`)?.animate([{transform:'scale(1.35)'},{transform:'none'}],{duration:NS_SP.dur,easing:NS_SP.easing}));
  dgQtShow(an,L,open);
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

/* ---- the speak-up queue (plan Task 6) ---- */
const DG_Q_MAX=5,DG_Q_TTL=120000,DG_QUIET_USER=10000,DG_RETRY=1000;
const DG_SAY_KINDS=['done','failed','waiting','reminder','timer','ci_ok','ci_fail','deploy_ok','deploy_fail'];
const dgAgentKind=k=>k==='done'||k==='failed'||k==='waiting';
/* the kinds that name windows or projects (each counted once: win) */
const dgNamedKind=k=>dgAgentKind(k)||/^(ci|deploy)_(ok|fail)$/.test(k);
/* a queue kind to its event's choice (dgTellMode) */
const DG_KIND_EV={done:'done',failed:'fail',waiting:'ask',ci_ok:'ci',ci_fail:'ci',deploy_ok:'ci',deploy_fail:'ci',reminder:'time',timer:'time'};
const dgKindMode=k=>dgTellMode(DG_KIND_EV[k]);
/* a talk the queue speaks into: the app's live talk, the demo's scripted one */
const dgTalk=()=>IN_TAURI?!!NOVA.live:!!NOVA.demo;
/* how an item goes outside a talk: a said line when its event is set to Speak, or null */
function dgRouteOut(kind){
  if(SET.nova===false||dgSilent())return null;
  return dgKindMode(kind)==='speak'?'say':null;
}
/* how an item goes now: a cue in a talk (never when its event is set to Nothing), else by the outside rules */
function dgRoute(kind){
  if(!dgTalk())return dgRouteOut(kind);
  if(SET.nova===false||dgSilent())return null;
  return dgKindMode(kind)==='off'?null:'cue';
}
/* the page's English copy of Rust's cue_line (src-tauri/src/nova_session/rules.rs; the demo's caption only): a name as
   cue_name keeps it (letters, digits, space and -_. only, runs of spaces one, 40 characters) */
function dgCueName(s){
  const kept=[...String(s??'')].filter(c=>/[\p{Alphabetic}\p{N}]/u.test(c)||c===' '||c==='-'||c==='_'||c==='.').join('');
  return [...kept.split(' ').filter(Boolean).join(' ')].slice(0,40).join('').trimEnd()||null;
}
function dgCueText(kind,names,n){
  n=Math.floor(+n||0);if(n<1)return '';
  const clean=(Array.isArray(names)?names:[]).map(dgCueName).filter(Boolean).slice(0,2);
  const named=(n===1||n===2)&&clean.length===n;
  const place=named?'in '+clean.join(' and '):n===1?'in 1 window':'in '+n+' windows';
  if(kind==='done')return 'Claude finished '+place+'.';
  if(kind==='failed')return 'Claude stopped on an error '+place+'.';
  if(kind==='waiting')return 'Claude is waiting for you '+place+'.';
  if(kind==='reminder')return n===1?'A reminder is due. It is on the time card.':n+' reminders are due. They are on the time card.';
  if(kind==='timer')return n===1?'A timer is up.':n+' timers are up.';
  const whom=named?'for '+clean.join(' and '):n===1?'for 1 project':'for '+n+' projects';
  if(kind==='ci_ok')return 'CI passed '+whom+'.';
  if(kind==='ci_fail')return 'CI failed '+whom+'.';
  if(kind==='deploy_ok')return 'The deploy finished '+whom+'.';
  if(kind==='deploy_fail')return 'The deploy failed '+whom+'.';
  return '';
}
/* the queue's told line (fixed words and the count only). Its own message beside the quiet form's 'told': the page log
   folds the same message within 2 s into a count, which would hide a cue that goes right after the chime */
const dgTold=(how,it)=>log.info('nova','told aloud',{how,kind:it.kind,n:it.n});
function dgQDel(it){const i=DG.q.indexOf(it);if(i>=0)DG.q.splice(i,1);}
function dgDrop(it){dgQDel(it);dgTold('dropped',it);}
/* b goes into a: Claude's windows each once (n is how many, the first 2 names kept), reminders and timers add up; the
   newer time counts */
function dgMerge(a,b){
  if(a.win){
    const seen=new Set(a.win.map(w=>w[0]));
    for(const w of b.win||[])if(!seen.has(w[0])){seen.add(w[0]);a.win.push(w);}
    a.n=a.win.length;a.names=a.win.slice(0,2).map(w=>w[1]);
  }else a.n+=b.n;
  a.at=Math.max(a.at,b.at);
}
/* an item into the queue: merged into a waiting one of its kind, route and talk, else at the end (the oldest waiting one
   dropped when DG_Q_MAX are held) */
function dgQPut(it){
  const o=DG.q.find(x=>x!==it&&!x.fly&&x.kind===it.kind&&x.route===it.route&&x.sess===it.sess);
  if(o){dgMerge(o,it);dgQDel(it);return o;}
  if(!DG.q.includes(it)){
    if(DG.q.length>=DG_Q_MAX){const old=DG.q.find(x=>!x.fly);if(old)dgDrop(old);}
    DG.q.push(it);
  }
  return it;
}
/* an item that cannot go as it is: by the outside rules, stamped with the talk of now, or dropped */
function dgReroute(it){
  const r=dgRouteOut(it.kind);
  if(!r){dgDrop(it);return;}
  it.route=r;it.sess=NOVA.sess;dgQPut(it);
}
/* something to say: {kind, names, n} (Claude's events and CI and deploys also win: [[wid or project key, name], ...]); only
   window or project names and fixed words */
function dgQueue(item){
  try{
    const kind=String(item?.kind||''),n=Math.floor(+item?.n||0);
    if(!DG_SAY_KINDS.includes(kind)||n<1)return null;
    const route=dgRoute(kind);if(!route)return null;
    const it={kind,names:(Array.isArray(item.names)?item.names:[]).map(x=>String(x??'')).slice(0,2),n,at:nsClock(),sess:NOVA.sess,route,fly:false};
    if(dgNamedKind(kind))it.win=Array.isArray(item.win)?item.win.map(w=>[w[0],String(w[1]??'')]):it.names.map((x,i)=>[-1-i,x]);
    if(it.win){it.n=Math.max(1,it.win.length);it.names=it.win.slice(0,2).map(w=>w[1]);}
    const q=dgQPut(it);
    dgPump();
    return q;
  }catch(err){log.warn('nova','told failed',{reason:err?.message??String(err)});return null;}
}
/* Nova AI may take a line now. A talk: listening, not starting, not speaking, no tool call in flight (NOVA_CALLS), no
   approval waiting (novaAprOpen: of this talk, not refused, not lapsed), no memory question up (memOpen, part 7695), no wake's first turn still open
   (NOVA.wakeWait) and the user quiet for DG_QUIET_USER.
   The demo's talk: not speaking. Outside a talk: no sample playing (and in the app no talk starting) and no Claude
   window dictating (novaDictating: the microphone would write the said line into Claude's prompt); a held item waits
   for the next pump, at most DG_Q_TTL */
function dgReady(){
  if(!IN_TAURI)return NOVA.demo?NOVA.state!=='speaking':!NOVA.play?.st&&!novaDictating();
  if(NOVA.live)return NOVA.state==='listening'&&!NOVA.starting&&!novaSpeaking()&&!NOVA_CALLS.size&&!novaAprOpen()&&!memOpen()&&!NOVA.wakeWait&&
    nsClock()-(NOVA.heardAt||0)>=DG_QUIET_USER;
  return !NOVA.play?.st&&!NOVA.starting&&!novaDictating();
}
/* the next pump while something is held (none when the queue is empty) */
function dgPumpArm(){
  if(!DG.q.length){clearTimeout(DG.qT);DG.qT=0;return;}
  if(!DG.qT)DG.qT=setTimeout(()=>{DG.qT=0;dgPump();},DG_RETRY);
}
/* old items go; the front one is fixed to the talk and the choices of now (a cue of an older or ended talk by the
   outside rules; then the route asked again right before it goes, so Nova AI switched off, do not disturb, quiet hours or
   a mode changed while it waited drop it or send it the new way, a say while a talk runs as a cue); it goes when Nova AI
   may take it, one at a time */
/* a held item of Claude's windows: the windows the user looks at now go (seen, never told late); true when none is left
   and the item went (told aloud {how: seen}) */
function dgQSeen(it){
  if(!it.win||!dgAgentKind(it.kind))return false;
  const keep=it.win.filter(w=>!dgLooking(tiles.find(x=>x.wid===w[0])));
  if(keep.length===it.win.length)return false;
  if(!keep.length){dgQDel(it);dgTold('seen',it);return true;}
  it.win=keep;it.n=keep.length;it.names=keep.slice(0,2).map(w=>w[1]);return false;
}
function dgPump(){
  try{
    const now=nsClock();
    for(const it of DG.q.slice())if(!it.fly&&now-it.at>DG_Q_TTL)dgDrop(it);
    if(!DG.q.some(x=>x.fly)){
      let it,ok=false;
      for(let i=0;i<=2*DG_Q_MAX+1&&(it=DG.q[0]);i++){
        if(dgQSeen(it))continue;
        if(it.route==='cue'&&(!dgTalk()||it.sess!==NOVA.sess)){dgReroute(it);continue;}
        const r=dgRoute(it.kind);
        if(!r){dgDrop(it);continue;}
        if(r!==it.route){it.route=r;it.sess=NOVA.sess;dgQPut(it);continue;}
        ok=true;break;
      }
      if(ok&&DG.q[0]===it&&dgReady())dgSend(it);
    }
  }catch(err){log.warn('nova','told failed',{reason:err?.message??String(err)});}
  dgPumpArm();
}
/* one line out: the demo's caption, the app's cue or said line; the answer decides what becomes of it */
async function dgSend(it){
  it.fly=true;
  const cue=it.route==='cue',id=NOVA.sess;let out;
  try{
    if(!IN_TAURI){novaCaption(dgCueText(it.kind,it.names,it.n),'Nova AI');out=cue?'sent':'said';}
    else if(cue){
      try{out=await desktop.nova.novaCue(it.kind,it.names,it.n);}catch{out='error';}
      /* the talk changed or ended while Rust answered: not trusted (the nova_text_turn pattern) */
      if(NOVA.sess!==id||!NOVA.live)out='none';
    }else{
      /* a line said outside a talk rises Nova AI out of the hub while she says it (605) */
      NOVA.saying=true;novaTalkEdge();
      try{out=await desktop.nova.novaSay(it.kind,it.names,it.n,NOVA.lang==='he'?'he':'en');}
      catch(e){out=novaCode(e)==='EBUSY'?'busy':'error';}
      finally{NOVA.saying=false;novaTalkEdge();}
    }
  }catch{out='error';}
  it.fly=false;
  /* gone meanwhile (a reset): nothing more */
  if(DG.q.includes(it)){
    if(out==='sent'&&cue||out==='said'&&!cue){dgQDel(it);dgTold(cue?'cue':'say',it);}
    else if(out==='busy')dgQPut(it);
    else if(out==='none'&&cue)dgReroute(it);
    else dgDrop(it);
  }
  dgPumpArm();
}
