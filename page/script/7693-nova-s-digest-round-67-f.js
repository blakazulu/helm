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
   the digest (dgLand). Every time reads nsClock(). Logs digest {op, n} only. */
const DG={ev:[],seq:0,awayAt:0,from:0,subs:[],q:[],gT:0,batch:[]};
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
/* the question with this key was answered: its newest ask row of the window is marked (ckAnswer, Helm's own answer) */
function dgAnswered(t,key){
  try{
    if(!key)return;const h=dgHash(key),e=DG.ev.find(x=>x.k==='ask'&&x.wid===t.wid&&x.askH===h);
    if(e&&!e.answered)e.answered=true;
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});}
}
/* the cockpit's state change (ckApply; prevKey the question's key read before this screen cleared it): only straight
   from waiting into work counts as an answer typed in the terminal; Esc, an interrupt or a close (idle, done, failed,
   ended) cannot tell, so nothing is marked */
function dgState(t,prev,st,prevKey){
  if(prev==='waiting'&&st==='working')dgAnswered(t,prevKey);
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
/* lands the digest (the kind comes in Task 4) */
function dgLand(){log.info('nova','digest',{op:'landed',n:dgSince(DG.from).length});}
function dgAwayCheck(){if(document.hidden||!document.hasFocus())dgAway(nsClock());else dgBack(nsClock());}
addEventListener('blur',dgAwayCheck);
addEventListener('focus',dgAwayCheck);
document.addEventListener('visibilitychange',dgAwayCheck);
