/* ==================== Nova's digest: the event ring and away detection (round 67 F) ====================
   Plan docs/superpowers/plans/2026-12-10-nova-surface-slice-3.md, Task 3 (the kind 'digest' comes in Task 4); spec
   docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Digest glance" and "How cards get their data".
   The ring DG.ev holds what happened, newest first, DG_MAX at most, in memory only (no store key: a restart starts
   empty). It is fed by the cockpit's confirmed notes (ckNotify: done, failed, waiting; a muted window still lands, quiet),
   its state changes (dgState: a question answered), the remote status poll (dgRemote: CI and deploys that end) and the
   jobs view's refresh (dgJobs: a newer last run). The first read of a project or of the jobs only seeds. An event
   holds the window's id and name, times and fixed words, never Claude's text (askKey is the cockpit's own key for
   the question, kept to tell a changed question; never logged or said). The same window and kind within DG_SAME is one
   event. Away: hidden or without the focus from DG.awayAt; back after DG_AWAY with new events sets DG.from and lands
   the digest (dgLand). Every time reads nsClock(). Logs digest {op, n} only. */
const DG={ev:[],seq:0,awayAt:0,from:0,subs:[],q:[],gT:0,batch:[]};
const DG_MAX=200,DG_SAME=10000,DG_AWAY=300000;
/* the ring's agent kinds to the cue and say kinds; ci, deploy and jobs have none and are never said */
const DG_CUE={done:'done',fail:'failed',ask:'waiting'};
const dgUrl=u=>{try{const x=new URL(String(u||''));return x.protocol==='http:'||x.protocol==='https:'?x.href:undefined;}catch{return undefined;}};
/* adds an event (newest first) and tells the subscribers; an agent event within DG_SAME of the newest one of its
   window and kind is merged into it (null) */
function dgPush(e,quiet){
  if(e.wid!=null){const o=DG.ev.find(x=>x.wid===e.wid&&x.k===e.k);if(o&&e.at-o.at<DG_SAME)return null;}
  DG.ev.unshift(e);if(DG.ev.length>DG_MAX)DG.ev.length=DG_MAX;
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
    if(k==='ask')e.askKey=a.askKey||'';
    const o=DG.ev.find(x=>x.wid===e.wid&&x.k===k);if(o&&e.at-o.at<DG_SAME)return null;
    e.id=++DG.seq;return dgPush(e,!!a.muted);
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});return null;}
}
/* the cockpit's state change: leaving waiting (not by closing) marks the window's newest ask row answered */
function dgState(t,prev,st){
  try{
    if(prev!=='waiting'||st==='waiting'||st==='ended')return;
    const e=DG.ev.find(x=>x.k==='ask'&&x.wid===t.wid);if(!e||e.answered)return;
    const key=t.ag?.askKey||'';if(key&&key!==e.askKey)return;
    e.answered=true;
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});}
}
/* a project's remote status read: CI or a deploy that ended (ok or fail) since the last read; the first read seeds */
function dgRemote(top,prev,next){
  try{
    if(!prev||!next)return;
    for(const k of ['ci','deploy']){
      const n=next[k],st=n?.state;if(st!=='ok'&&st!=='fail')continue;
      if(prev[k]?.state===st)continue;
      dgPush({id:++DG.seq,k,at:nsClock(),name:baseName(String(top||'')),ok:st==='ok',src:'remote',top,url:dgUrl(n.url),answered:false},false);
    }
  }catch(err){log.warn('nova','digest failed',{reason:err?.message??String(err)});}
}
/* the jobs view's refresh: a job known before whose last run is newer; the first read seeds */
function dgJobs(prevList,nextList){
  try{
    if(!Array.isArray(prevList)||!Array.isArray(nextList))return;
    const last=j=>{const v=j?.lastAt?Date.parse(j.lastAt):NaN;return Number.isFinite(v)?v:null;};
    const before=new Map(prevList.map(j=>[j.id,j]));
    for(const j of nextList){
      if(!before.has(j.id))continue;const n=last(j);if(n==null)continue;const p=last(before.get(j.id));if(p!=null&&n<=p)continue;
      const ok=j.lastResult===0;
      dgPush({id:++DG.seq,k:ok?'done':'fail',at:nsClock(),name:String(j.name||''),ok,src:'job',answered:false},false);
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
