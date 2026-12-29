/* ==================== Status: what a team with several builders is doing right now ====================
   Round 107 A (docs/superpowers/specs/2026-12-29-team-status-design.md, D1): the button Status in the team's bar opens a panel at the right
   of the plan: a headline with why, a summary in plain words, and the last sign of each agent. It is a picture of the moment of the click,
   and Refresh takes a new one: nothing polls. It only reads. It types into no window, changes nothing of the team, and opening it leaves
   the keys where the user types.
   Two calls (team_status.rs): teamStatus gives, from the end of each agent's session file, when it last wrote and whether a call of it is still
   open; what Nova knows of its window is added here, and TMR.status judges both. Then Claude writes the summary (teamSummary), from what the
   agents wrote, for as long as 45 s. One summary at a time: while one is being written the next waits for its end, also after the panel was
   closed and opened again, and an answer that is not for the last read counts for nothing (seq).
   The words are TMR.STATUS. What Claude wrote is set as text only. On TT, for the view only and never kept: sta, null while the panel is
   closed, else {seq, the number of the read; at (ms), when the facts were read; v, what TMR.status gave, null before the first facts;
   sum, the summary, null until it is there; why, the word for why there is none}. Nothing of it is logged but counts, times and such a word.
   Only the user's own click opens, refreshes or closes it (NOVA_PRESS_NEVER): each read sends the agents' words to Claude */
/* how wide the panel is, the px between it and the map, and the width of the group from which the two stand side by side */
const TT_STA_W=390,TT_STA_GAP=10,TT_STA_MIN=900;
/* how long (ms) the demo's summary takes */
let TT_STA_MS=1500;
/* the number of the last read, and the summary that is being written: it is over when this settles, and null after that */
let ttStaNo=0,ttStaBusy=null;

const ttStaEl=T=>T.el.querySelector('.st-wrap');
/* the click on Status. What lies over the plan goes away first, as with Back to the plan */
function ttStatus(e){
  const T=TT;if(e.isTrusted!==true||e.detail>1)return;if(T.sta){ttStatusShut(false);return;}
  if(T.ui.open)ttShut(!e.detail);const from=e.detail?ttStatusFrom(T):null;ttStatusRead(e);if(from)ttStatusGrow(T,from);}
/* round 108 C: after a click of the mouse the button itself grows into the panel, one surface, and what is in it comes one after the other (the
   style sheet, .grow). The panel stands in its place from the start and is only drawn from the button on: moved there and cut to its size, so
   nothing is laid out on the way. from: the button as it was before the click, null when nothing is to move. A key brings the panel with its short slide */
const TT_STA_GROW=680,TT_STA_ALL=1400;
function ttStatusFrom(T){
  if(RM.matches||document.documentElement.classList.contains('lite'))return null;const b=T.el.querySelector('.tm-acts [data-g=status]'),s=getComputedStyle(b);
  return{r:b.getBoundingClientRect(),font:s.font,color:s.color,round:s.borderRadius};}
function ttStatusGrow(T,from){
  const el=ttStaEl(T);if(!el)return;
  el.classList.add('grow');const p=el.getBoundingClientRect(),r=from.r,face=document.createElement('span');
  face.className='st-face';face.setAttribute('aria-hidden','true');face.textContent=TMR.STATUS.button;Object.assign(face.style,{width:r.width+'px',height:r.height+'px',font:from.font,color:from.color});el.append(face);
  /* the end lies outside the panel, or its shadow would come all at once */
  el.animate([{transform:`translate(${r.left-p.left}px,${r.top-p.top}px)`,clipPath:`inset(0px ${p.width-r.width}px ${p.height-r.height}px 0px round ${from.round})`},{transform:'none',clipPath:'inset(-60px -60px -60px -60px round 14px)'}],{duration:TT_STA_GROW,easing:'cubic-bezier(.32,.72,0,1)'});
  setTimeout(()=>{el.classList.remove('grow');face.remove();},TT_STA_ALL);}
/* keys: they go to Status. They go there too when they were in the panel */
function ttStatusShut(keys){
  const T=TT;if(!T?.sta)return;const had=!!ttStaEl(T)?.contains(document.activeElement);T.sta=null;T.askW='';ttNow();
  if(keys||had)T.el.querySelector('.tm-acts [data-g=status]')?.focus({preventScroll:true});}
/* a draw where the panel cannot stay: its button is not there (can), the group is minimized, or an agent lies over the plan. True: the keys were in it */
function ttStatusOff(T,can){
  if(!T.sta||can&&T.mode!=='min'&&!T.ui.open)return false;T.sta=null;T.askW='';return!!ttStaEl(T)?.contains(document.activeElement);}

/* what still runs in the background of window t, as Nova counts it: Claude Code's hook says it at the end of a turn, Codex has its subagents
   (aiSubs) and what its screen says. Only a Stop has the counts, and Claude's note that it waits comes a minute later: so the last Stop, which
   the cockpit keeps (ckApply), until a newer turn begins (ttTurns) */
const ttStaBg=t=>{if(t.kind!=='agent')return t.ai==='codex'?(t.aiOwed?1:0)+aiBg(t):0;const s=t.ag?.stop;return s&&s.ts>(t.tmBegan||0)?(s.agents||0)+(s.jobs||0):0;};
/* the agents that have a window: who and name for Rust, and half, what the page knows for the facts */
const ttStaWho=T=>T.agents.filter(a=>TMR.live(a)&&ttWinOf(a)).map(a=>{const t=a.t;
  return{who:{id:a.id,kind:t.kind==='agent'?'claude':t.ai==='codex'?'codex':'open',sid:ttSid(a)||t.sid||''},name:TMR.short(a),half:{rests:tmRests(t),held:!!t.tmHold,bg:ttStaBg(t)}};});
/* the facts, by agent. A file that could not be read says nothing, and so does a call that failed */
async function ttStaFacts(T,l){
  if(!REAL||T.demo)return TMR.statusDemo(T,Date.now()).facts;
  const got=await desktop.nova.teamStatus(l.map(x=>x.who)).catch(()=>[]);
  return Object.fromEntries(l.map(({who,half})=>{const f=got.find(f=>f.id===who.id);return[who.id,{...half,read:!!f?.read,at:f?.at??null,call:f?.call??null,cmd:!!f?.cmd}];}));}
async function ttStaSum(T,l,v){
  if(REAL&&!T.demo)return desktop.nova.teamSummary(l.map(x=>x.who),l.map(x=>x.name),TMR.sumPlan(T,v));
  const {sum}=TMR.statusDemo(T,Date.now());await new Promise(r=>setTimeout(r,TT_STA_MS));return sum;}
/* Status, Refresh and Try again: the facts show as soon as they are there. Until then the last ones stay */
async function ttStatusRead(e){
  const T=TT;if(e.isTrusted!==true||e.detail>1)return;
  const seq=++ttStaNo,on=()=>TT===T&&T.sta?.seq===seq,l=ttStaWho(T),ms=t=>Math.round(performance.now()-t);let t0=performance.now();
  if(!T.sta)T.askW='';T.sta={seq,at:T.sta?.at||0,v:T.sta?.v||null,sum:null,why:''};ttNow();
  const facts=await ttStaFacts(T,l);log.info('agents','team status',{agents:l.length,read:Object.values(facts).filter(f=>f.read).length,ms:ms(t0)});if(!on())return;
  /* a pause that still lasts is not counted yet (ttUngate) */
  const at=Date.now(),v=TMR.status(T,facts,at,ttTook(T)-(T.paused?at-T.heldAt:0));Object.assign(T.sta,{at,v});ttNow();
  while(ttStaBusy){await ttStaBusy;if(!on())return;}
  t0=performance.now();const going=ttStaSum(T,l,v),over=()=>{ttStaBusy=null;};ttStaBusy=going.then(over,over);
  let sum=null,why='';try{sum=await going;if(!TMR.STATUS.terms.every(k=>typeof sum?.[k.toLowerCase()]==='string'))[sum,why]=[null,'bad'];}catch(x){why=Object.hasOwn(TMR.STATUS.why,x?.message)?x.message:'bad';}
  log.info('agents','team summary',{ok:!why,why,ms:ms(t0)});if(on()){Object.assign(T.sta,{sum,why});ttNow();}}

/* ---- the panel on the group ---- */
/* what the map gives up for it (px). In a narrow group the panel lies over the map */
const ttStatusW=T=>T.sta&&teamRect().w>=TT_STA_MIN?TT_STA_W+TT_STA_GAP:0;
/* its place: under the bar, and over the popup when there is one */
function ttStatusPut(T){const el=ttStaEl(T);if(el)Object.assign(el.style,{right:TT_PAD+'px',top:TT_BAR+10+'px',bottom:TT_PAD+(T.askH||0)+'px',width:`min(${TT_STA_W}px,100% - ${2*TT_PAD}px)`});}
function ttStatusMake(T){
  const el=document.createElement('section'),W=TMR.STATUS;el.className='st-wrap';el.setAttribute('aria-label',W.label);
  el.innerHTML=`<div class="st-top"><span class="st-dot" aria-hidden="true"></span><h3 class="st-ttl" aria-live="polite"></h3><button class="st-x" data-g="stshut" aria-label="${W.shut}" data-tip="${W.shut}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg></button><p class="st-why" aria-live="polite"></p></div>`
    +`<div class="st-mid" tabindex="0" role="group" aria-label="${W.mid}"><section><h4 class="st-h">${W.sum}</h4><div class="st-box" aria-live="polite"></div></section><section class="st-last" hidden><h4 class="st-h">${W.last}</h4><ul class="st-ag"></ul><p class="st-tot st-num"></p></section></div>`
    +`<div class="st-ft"><span class="st-by"></span><button class="mini" data-g="stagain">${W.fresh}</button></div>`;
  /* Esc with the keys in it. The panel takes them only from a click or Tab */
  /* keys: app.escape */
  el.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||e.isComposing||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;e.preventDefault();e.stopPropagation();ttStatusShut(true);});
  /* before the popup, so Tab comes from the plan to it */
  T.el.insertBefore(el,T.el.querySelector('.tt-need'));return el;}
/* only what changed: what stays does not come in again, and keeps where it was scrolled */
function ttStatusDraw(T){
  const s=T.sta;let el=ttStaEl(T);T.el.querySelector('.tm-acts [data-g=status]')?.setAttribute('aria-pressed',String(!!s));
  if(!s){el?.remove();return;}
  el??=ttStatusMake(T);const W=TMR.STATUS,v=s.v,q=x=>el.querySelector(x),put=(x,t)=>{const e=q(x);if(e.textContent!==t)e.textContent=t;};
  el.dataset.t=v&&v.t!=='held'?v.t:'run';put('.st-ttl',v?v.title:W.label);put('.st-why',v?v.why:'');
  put('.st-by',s.at?W.checked(ndClock(s.at))+(s.sum?W.by:''):'');
  if(v&&el._v!==v){
    el._v=v;q('.st-last').hidden=false;put('.st-tot',v.total);const ul=q('.st-ag');ul.replaceChildren();
    for(const a of v.agents){
      const li=ttAdd(ul)('li',a.mark),add=ttAdd(li);li.innerHTML=aiMark(aiOf(T.who[a.role]));add('b','',a.name);add('time','st-num',a.ago);add('span','w',a.line);}}
  const sum=s.sum||s.why||'read';if(el._sum===sum)return;el._sum=sum;
  const box=q('.st-box'),had=box.contains(document.activeElement),add=ttAdd(box);box.replaceChildren();
  if(s.sum){const dl=ttAdd(add('dl','st-sum'));for(const k of W.terms){const r=ttAdd(dl('div'));r('dt','',k);r('dd','',s.sum[k.toLowerCase()]).setAttribute('dir','auto');}}
  /* before the agents wrote anything there is nothing to try again */
  else if(s.why){const m=ttAdd(add('div','st-miss')),none=s.why==='empty';m('p','',W.why[s.why]+(none?'':W.still));if(!none)m('button','mini',W.again).dataset.g='stagain';}
  else{const r=ttAdd(add('div','st-read'));r('p','',W.read);for(let i=0;i<3;i++)r('i');}
  /* Try again had them */
  if(had)q('.st-ft button').focus({preventScroll:true});}
