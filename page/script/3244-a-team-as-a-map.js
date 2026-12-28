/* ==================== the group of a team with several builders ====================
   Round 103 C (docs/superpowers/specs/2026-12-28-team-map-design.md): the plan as a map. One card for each task, in columns from left
   to right, with a line from each task to the ones that need it. No window of an agent shows by itself: while there is no task yet
   the orchestrator's fills the group, and when the plan comes it shrinks into the button Orchestrator, which brings it back over
   the map. The others run hidden. What waits for the user is one popup under the map, for the oldest question (ttNeed). A click on it
   opens the agent over the map, with its window and its question (ttOpen), and after the answer that goes away again (ttShut).
   The words, the cards, their columns and lines are TMR's (part 323); the engine calls ttDraw (part 3241); the bar has
   Pause, and Resume in its place while the team is paused (ttPause, ttGoOn), before Stop and Fold; the
   group's frame, place and modes are shared with the team of three (part 324). On TT, none of it kept: el, rect, mode and lay
   as there; cards, the drawn ones by id ({el, sig}); lineSig, the lines as drawn; list, the calls as drawn; calls, the same by id ({c, sig, el}: el,
   the question's card, made when it is opened and kept while it waits, with what is typed in it); askH, the height of the popup with the gap under it, and
   askW, for what sizes that and the place of the opened window were read; ui: open, what lies over the map (the id of a call, 'o' for the orchestrator's
   window, or ''), who, whose window that is, kind, of that call, had, that window showed, last, the one that showed last, at, its place there, head, its name as drawn, call and
   words, what the popup shows, need, since when it is what and where it is (TMR.fresh), down, what it said when the pointer went down on it, paused and over, how the team was at the last draw, pick, the mockups in the opened question while they show: {el, its card, close} (part 3246);
   demoMark, the demo's own step after a draw. The card at the end, in the place of the popup, is part 3245. The engine and the restart write on the same TT: no name here may be one of theirs
   (FIELDS in e2e/team-engine.test.mjs) */
const TT_BAR=48,TT_PAD=10;

/* the width the group likes, when there is room beside other windows: three columns of cards of about 300 px, with the lines between them */
const TT_WIDE=1010;
/* folded, it is the bar with the popup under it */
const ttBar=T=>T.mode==='fold'?TT_BAR+(T.askH||0):TT_BAR;
const ttAlone=T=>!T.tasks.length&&!ttOver()&&!T.agents.some(a=>a.t&&a.role!=='orchestrator');
const ttAgentOf=id=>TT.agents.find(a=>a.id===id);

ttSpot=a=>{
  const T=TT,behind=!!T.el;if(!T.el)ttFrame(T);const r=teamRect(),[x,y,w,h]=ttBody(T,r);
  /* only the first one, with which the group begins, comes to the front. No later one takes that, or the keys, from what the user works in */
  return{x:r.x+x,y:r.y+y,w,h,behind};};
/* a window that is there: into the group, and hidden at once, unless it is the orchestrator's and there is no plan yet. One that
   opened behind lies on the group (it is later on the board, at the same height), wherever that is */
ttSeat=a=>{
  const t=a.t;t.tm=a.id;t.el.classList.add('tm','ttw');tmBadge(t,TMR.short(a));t.el.querySelector('.tm-role').insertAdjacentHTML('beforebegin','<span class="tt-mk"></span>');
  t.el.querySelector('.tm-role').insertAdjacentHTML('afterend','<span class="tt-ab"></span>'+(a.role==='orchestrator'?'':'<button class="mini tt-stop">Stop</button>'));
  /* the bar around it drags the group, and takes the pointer: not from here */
  const stop=t.el.querySelector('.tt-stop');for(const n of ['pointerdown','dblclick'])stop?.addEventListener(n,e=>e.stopPropagation());
  stop?.addEventListener('click',e=>{e.stopPropagation();if(e.isTrusted===true)ttStopOne(a);});
  /* its lights, when Nova AI presses one while the user types in the team: nothing */
  for(const l of t.el.querySelectorAll('.l-min,.l-close'))l.addEventListener('click',e=>{if(e.isTrusted!==true&&ttHidesKeys(l))e.stopImmediatePropagation();},true);
  /* over the map its minimize light is Back to the plan, and only without a plan the group's */
  t.el.querySelector('.l-min')?.addEventListener('click',e=>{if(!TT?.ui?.open||ttWinOf(ttAgentOf(TT.ui.who))!==t)return;e.stopImmediatePropagation();ttShut(!e.detail,e.isTrusted===true);},true);
  layRefitSoon();ttNow();if(front===t)teamRaise();else t.el.style.zIndex=TT.el.style.zIndex;renderStrip();};
ttDraw=()=>{
  const T=TT;if(!T)return;if(!T.el){if(T.st!=='back')return;/* the user clicked Go on */ttFrame(T);ttFront();renderStrip();}
  if(!T.raf)T.raf=requestAnimationFrame(()=>{T.raf=0;if(TT===T)ttNow();});};
/* TT is not this team any more. Was it in front, the next window takes that and the keys, however the team was closed: none of its own, which
   close only after this (ttShutWindow) */
ttUndraw=T=>{
  cancelAnimationFrame(T.raf);T.raf=0;clearTimeout(T.dt);if(!T.el)return;ttPickOff(T);const up=ttUp(T),own=tiles.filter(t=>t.tm);ttMapOff(T.el);T.el.remove();T.el=T.pop=null;
  for(const t of own){t.tm=null;t.el.classList.remove('tm','ttw','tt-in','tm-need');ttLight(t);}
  for(const t of T.down||[])if(tiles.includes(t))restore(t);T.down=null;renderStrip();drawLinks();layRefitSoon();if(up)hkNext(own);};
/* no window of T changes: only the orchestrator's is left, and it stays as it is. Its terminal never gets the keys here, or Nova could not
   type its line there (tmKeys) */
ttPass=(T,N)=>{
  cancelAnimationFrame(T.raf);T.raf=0;clearTimeout(T.dt);const el=T.el;if(!el)return;ttPickOff(T);
  const {rect,mode,lay,down}=T,keys=el.contains(document.activeElement);ttMapOff(el);el.remove();T.el=T.down=T.pop=null;
  ttFrame(N);Object.assign(N,{rect,mode,lay,down});teamRaise();ttNow();if(keys)ttKeys();};

function ttFrame(T){
  const el=T.el=document.createElement('section');T.mode='open';T.lay=null;T.askH=0;T.askW='';T.ui={open:'',who:'',last:''};T.cards=new Map();T.lineSig='';T.calls=new Map();
  el.className='tmg ttg';el.setAttribute('aria-label','Team in '+baseName(T.cwd));
  el.innerHTML=`<div class="tm-bar"><div class="lights"><button class="l-close" data-g="close" aria-label="Close the team" data-tip="Close the team">×</button><button class="l-min" data-g="min" aria-label="Minimize the team" data-tip="Minimize the team">−</button><button class="l-max" data-g="fill" aria-label="Fill the board with the team" data-tip="Fill the board with the team, again to restore">+</button></div><b>Team</b><span class="tt-goal"></span><span class="tm-num" role="status"></span><div class="tm-acts"></div></div><span class="tt-say" role="status"></span><i class="tt-far" aria-hidden="true"></i><div class="tt-map" role="list" aria-label="The plan" tabindex="0"><svg class="tt-lines" aria-hidden="true"></svg><div class="tt-loose" id="tt-loose" hidden></div></div><button class="tt-need" data-g="need" hidden><span class="tt-nm"></span><span class="tt-nt"><b></b><span dir="auto"></span><small></small></span><span class="tt-ng"></span></button><div class="tt-over" role="group" tabindex="-1" hidden><div class="tt-oh"><span class="tt-nm"></span><b></b><span class="tt-ot" dir="auto"></span><button class="mini" data-g="back"></button></div><div class="tt-place"></div></div>`+RZ_DIRS.map(d=>`<div class="wrz" data-d="${d}" aria-hidden="true"></div>`).join('');
  const goal=el.querySelector('.tt-goal');goal.textContent=goal.dataset.tip=T.goal;
  el.addEventListener('click',ttClick);
  /* keys: agent.send app.escape */
  el.addEventListener('keydown',e=>{
    /* a key that is held down presses once: the button that has the keys after that is another one */
    if(e.repeat&&e.key==='Enter'&&e.target.closest('button'))e.preventDefault();
    const f=e.target.closest('.tt-own');if(!f)return;e.stopPropagation();if(e.key==='Enter'&&!e.isComposing&&!e.repeat){if(e.shiftKey||!ttToUse(e,f))ttSendOwn(e,f);}else if(e.key==='Escape'&&!e.isComposing){e.preventDefault();ttShut(true);}});
  /* the popup may show another question by the time the button of the mouse comes up */
  el.addEventListener('pointerdown',e=>{T.ui.down=e.target.closest('.tt-need')?T.ui.call||'':'';},true);
  const map=el.querySelector('.tt-map');map._ro=new ResizeObserver(()=>ttLines(T));map._ro.observe(map);
  teamGrip(T,el);el.addEventListener('pointerdown',ttFront,true);}
function ttClick(e){
  const T=TT,b=e.target.closest('[data-g]');if(!T||!b)return;const g=b.dataset.g,call=b.closest('.tt-ask'),c=call&&T.calls.get(call.dataset.q)?.c,pop=!!b.closest('.tt-pop');
  if(pop&&!ttPopTakes(e)||e.isTrusted!==true&&(ttHidesKeys(b)||ttFillHides(b)))return;
  /* its window over the map, and away again. A key does it at once, and a double click counts once */
  if(g==='orch'){if(e.detail>1)return;if(T.ui.open==='o')ttShut(!e.detail,e.isTrusted===true);else ttOpen('o',e);}
  else if(g==='need')ttNeedOpen(e);
  else if(g==='back'){if(!(e.detail>1))ttShut(!e.detail,e.isTrusted===true);}
  /* never waits for what it gives: that can take as long as a command that still runs */
  else if(g==='close')ttAskClose(e.isTrusted===true);
  else if(g==='stop')ttAskStop(null,e.isTrusted===true);
  /* the two have one place in the bar: neither takes the second half of a double click. Resume is the user's own click (ttGoOn) */
  else if(g==='pause'){if(!(e.detail>1))ttPause();}else if(g==='go')ttGoOn(e);
  else if(g==='min'||g==='fill'||g==='fold')ttMode(g);
  else if(g==='diff')openShip(T.cwd);
  /* in the card at the end, which took this click as the user's own (ttPopTakes), or with an opened call, under the same rules */
  else if(g==='push'||g==='nopush'){if(pop)ttPush(g==='push');else if(c?.kind==='push'&&ttTakes(e,c.id)){ttPush(g==='push');ttShut();}}
  /* only opens the card. The other two are in it */
  else if(g==='next'){if(!(e.detail>1))ttPopOpen(e.isTrusted===true);}else if(g==='stay')ttPopStay();else if(g==='nextsend')ttPopSend(e);
  else if(g==='putin'){if(!(e.detail>1)&&Date.now()-T.readAt>=TT_TWICE)ttPutNow(e);}
  else if(!c)return;
  /* with what the user wrote under it. One that was taken takes the agent away again */
  /* Use waits for the page it is about (part 3246) */
  else if(g==='tta'){if(b.getAttribute('aria-disabled')==='true')return;if(ttAnswer(e,c.id,{pick:+b.dataset.i,text:call.querySelector('.tt-own')?.value||''}))ttShut();}
  else if(g==='ttsend')ttSendOwn(e,call.querySelector('.tt-own'));
  else if(g==='mock'){const p=ttCopyAt(ttPickOne(c));if(p)svMockOpen(T.cwd,svMockRoot(p),p).catch(()=>{});}}
/* Enter in the wish for a mockup could mean both answers, so it is none: it goes to Use, and the next press is a press of that button, which has
   just come under the key (ttTakes, ttAnswer). false: this question has no Use */
function ttToUse(e,f){const ask=f.closest('.tt-ask'),use=ask.querySelector('.tt-use'),d=TT.drawn?.[ask.dataset.q];if(!use)return false;e.preventDefault();if(d)d.at=Date.now();if(e.isTrusted===true)use.focus();return true;}
/* the user's own words. In a list of mockups they are its last choice, "Something else" */
function ttSendOwn(e,f){const c=TT.calls.get(f.closest('.tt-ask').dataset.q).c;if(!f.value.trim()){if(e.isTrusted===true)f.focus();return;}if(ttAnswer(e,c.id,{pick:c.kind==='mockups'?c.tips.length-1:null,text:f.value}))ttShut();}
/* click e is the user's own, once, on the opened call id as it was drawn a moment ago */
const ttTakes=(e,id)=>e.isTrusted===true&&!(e.detail>1)&&!e.repeat&&TT.ui.open===id&&Date.now()-(TT.drawn?.[id]?.at??Infinity)>=TT_TWICE;

/* ---- an agent over the map: its window and, under it, what it asks. The only way to see a window of the team, but for the orchestrator's
   while there is no plan ---- */
/* call id, or 'o', the orchestrator's window alone. e: the click. The keys go to the question, never to a button of it, and into the window only
   after a click of the mouse: a second Enter could answer something there */
function ttOpen(id,e){
  const T=TT;if(!T?.el)return;if(T.mode==='fold'||T.mode==='min')teamMode('open');
  const c=T.list?.find(c=>c.id===id);if(id==='o'?ttAlone(T)||!ttWinOf(ttLead()):!c)return;
  Object.assign(T.ui,{open:id,who:id==='o'?ttLead().id:c.agent,kind:c?.kind||'',had:false});const t=ttWinOf(ttAgentOf(T.ui.who));T.ui.win=t?.el||null;if(t?.ag)t.ag.trayOff=false;
  ttNow(e?.detail===0);if(t&&!t.mz)bringToFront(t);else ttFront();if(id==='o'||e?.isTrusted!==true)return;
  const card=T.el.querySelector('.tt-over .tt-ask');if(!card&&e.detail&&t?.term)t.term.focus();else(card||T.el.querySelector('.tt-over')).focus({preventScroll:true});}
/* away again, however it is closed: the window goes back out of sight, and the keys that were there go to the map. still: at once. own false: a
   press that is not the user's, which moves no keys */
function ttShut(still,own=true){
  const T=TT;if(!T?.el||!T.ui.open)return;const keys=own&&(ttHasKeys(T)||[null,document.body].includes(document.activeElement));T.ui.open='';ttNow(still);if(keys)ttKeys(true);}
/* what brings the plan back is called; without a plan there is none to go back to */
const ttBackSay=T=>ttAlone(T)?'Back':'Back to the plan';
/* the minimize light of window t says what it does: back, or '' when it is the light of any window again, with its keys (part 260). Those minimize
   the team, so the way back shows none */
function ttLight(t,back=''){
  const b=t.el.querySelector('.l-min'),x=back||'Minimize';if(!b||b.getAttribute('aria-label')===x)return;b.setAttribute('aria-label',x);
  if(back){delete b.dataset.key;delete b.dataset.tl;b.removeAttribute('aria-keyshortcuts');b.dataset.tip=x;}else{b.dataset.key='win.minimize';b.dataset.tl=x;hkHint(b);}}
/* the window of a that is there */
const ttWinOf=a=>a?.t&&!a.t.el.classList.contains('closing')?a.t:null;
/* call c is about mockups: they show in place of the agent's window (part 3246) */
const ttPicks=c=>!!c?.files?.length;
function ttPickOff(T){T.ui.pick?.close();T.ui.pick=null;}
/* the keys are in what is open. Its window (ui.win) can be gone already, and a terminal that went left them on the page */
const ttHasKeys=T=>{const f=document.activeElement,w=T.ui.win;
  return!!f&&f!==document.body?T.el.querySelector('.tt-over').contains(f)||!!w?.contains(f):!!w&&!ttWinOf(ttAgentOf(T.ui.who))&&ttUp(T);};
/* nothing that Nova AI presses in a team moves the user's keys. What moves them asks for a trusted event, and what would take them from where the
   user types in the team is refused (ttClick, ttSeat, and NOVA_PRESS_NEVER in part 690, which tells her why), and so are the pause and
   the stop of her tool team (ttDoes, part 757). One exception: while the user types
   somewhere else, her Close, Stop and See changes open their question or sheet, which takes the keys as every question of Nova does, with the safe
   button in focus. The user types in what lies over the map, in the orchestrator's window while there is no plan yet, or in the card at the end: */
const ttKeysHeld=()=>!!TT?.el&&(!!TT.ui.open&&ttHasKeys(TT)||ttAlone(TT)&&!!ttWinOf(ttLead())?.el.contains(document.activeElement)||ttPopOn(TT)&&TT.pop.contains(document.activeElement));
/* button b would hide that, or opens something that takes the keys. The lights of a window of the team are Back to the plan or the group's, and
   Close, which asks. Pause takes away only what lies over the map */
const TT_HIDES=['next','need','orch','back','fold','min','close','stop','diff'];
const ttHidesKeys=b=>(TT_HIDES.includes(b.dataset?.g)||b.dataset?.g==='pause'&&!!TT?.ui?.open||!!b.closest('.ttw')&&['l-min','l-close'].some(c=>b.classList.contains(c)))&&ttKeysHeld();
/* b fills the board with the team, which minimizes the window outside it that has the keys (teamMode) */
const ttFillHides=b=>b.dataset?.g==='fill'&&!!TT?.el&&TT.mode!=='fill'&&tiles.some(t=>!t.tm&&!t.mz&&canMin(t)&&t.el.contains(document.activeElement));
/* what is open has no reason to be any more: the call is gone, its window is, or the team was paused, ended, folded or minimized. The user still
   writes in the window of one that needed a look, or whose program asked: it stays until the agent is at work again. What the user types shows
   there too and looks like work (ttWatch), so only the time since the last key counts */
function ttMustShut(T,calls,over){
  const u=T.ui,a=ttAgentOf(u.who),c=calls.find(c=>c.id===u.open),t=ttPicks(c)?null:ttWinOf(a),had=u.had&&!ttPicks(c);u.had=!!t;if(t)u.win=t.el;
  if(T.mode==='fold'||T.mode==='min'||had&&!t||T.paused&&!u.paused||over&&!u.over)return true;
  if(u.open==='o')return!t||ttAlone(T);
  if(c)return c.kind==='push'&&TMR.won(T);
  return!(t&&(u.kind==='look'||u.kind==='program')&&document.activeElement?.closest?.('.xterm')&&t.el.contains(document.activeElement)&&!t.tmHold&&!(a.busy>=TT_WORKS&&Date.now()-(t.tmKeyAt||0)>=TT_WORKS*1000));}
/* the popup was clicked. It opens what it says, and that only: not one that just came to its place. The push of a team that met its goal is asked in
   the card at the end (part 3245) */
function ttNeedOpen(e){
  const T=TT,u=T.ui,id=u.call,c=T.list?.find(c=>c.id===id),down=u.down;u.down='';
  if(!c||e.detail>1||e.detail&&down&&down!==id||Date.now()-(u.need?.[id]?.at??Infinity)<TT_TWICE)return;
  if(c.kind!=='push'||!TMR.won(T)){ttOpen(id,e);return;}
  if(T.mode==='fold')teamMode('open');if(!ttPopOn(T))ttPopOpen();if(ttPopOn(T))ttPopShip(T,e.isTrusted===true);}
/* Esc is Back to the plan. One in a terminal is meant for that, and what lies over the group takes it first: this is the last place it comes to */
/* keys: app.escape */
addEventListener('keydown',e=>{
  const T=TT,f=document.activeElement;if(e.key!=='Escape'||!T?.el||!T.ui.open||ttPopOn(T)||e.defaultPrevented||e.isComposing||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||hkCovered())return;
  const t=ttAgentOf(T.ui.who)?.t;if(f&&f!==document.body&&!T.el.contains(f)&&!(t?.el.contains(f)&&!f.closest('.xterm,input,textarea')))return;
  e.preventDefault();ttShut(true);});
async function ttStopOne(a){
  const T=TT;if(!T||ttOver()||!TMR.live(a))return;const x=TMR.stopAsk(T,a);
  if(await askChoice(x.title,x.text,[['cancel','Keep it',false,true],['tt-stop','Stop it',true,false,true]])==='tt-stop'&&TT===T&&TMR.live(a)){ttAskStop(a);return true;}}

/* window t of a member is wanted: from its button in a card, a notification, or the bar. The group comes, not the window */
function ttLook(t){const T=TT;if(!T?.el||!ttOf(t))return;if(T.mode==='fold'||T.mode==='min')teamMode('open');ttFront();}
/* the group comes to the front. No window of it need show, so then none is the front window (front, part 240), and no other one
   either. The keys stay where they are: ttKeys brings them */
function ttFront(){
  const T=TT;if(!T?.el)return;
  if(front&&(!ttOf(front)||front.el.classList.contains('closing'))){front.el.classList.remove('front');front=null;strip.querySelectorAll('.items button').forEach(b=>b.classList.remove('cur'));}
  teamRaise();railCur();}
/* it is what is in front: with its orchestrator's window, or with none and nothing over it */
const ttUp=(T=TT)=>{
  if(!T?.el||T.mode==='min')return false;if(front&&!front.el.classList.contains('closing'))return!!front.tm;
  return!tiles.some(t=>!t.mz&&!t.tm&&t.kind!=='watch'&&!t.el.classList.contains('closing')&&+t.el.style.zIndex>+T.el.style.zIndex);};
/* the window that stands for the group in the order of the windows (hkOrder, part 390) */
const ttTile=()=>TT?.agents.find(a=>a.t)?.t;
/* m: min, or fill or fold, or back from those. As with a window that is minimized, the next one takes the front */
function ttMode(m){
  const T=TT,up=ttUp();if(!T?.el)return;teamMode(T.mode===m&&m!=='min'?'open':m);
  /* folding hides the orchestrator's window, which gives the front away (minimize, part 240): the group keeps it, so the same key opens it */
  if(m!=='min'){if(up)ttFront();return;}if(front)return;
  const t=tiles.filter(t=>!t.mz&&!t.tm&&t.kind!=='watch'&&!t.el.classList.contains('closing')).sort((a,b)=>(+b.el.style.zIndex||0)-(+a.el.style.zIndex||0))[0];if(t)bringToFront(t);}
/* the keyboard came through the bar of windows: to the field of the card at the end, never to a button of it (a second Enter would
   press that), or to the map, which scrolls with the arrows. under: to that also while the card shows, which takes no keys by itself */
function ttKeys(under){
  const T=TT;if(under!==true&&ttPopKeys())return;const q=s=>T?.el?.querySelector(s),map=q('.tt-map');
  (T?.ui?.open?q('.tt-over .tt-ask')||q('.tt-over'):map&&!map.inert?map:q('.tm-acts button'))?.focus({preventScroll:true});}

/* ---- the place of a window: what the opened agent has between its name and its question, or all under the bar and over the popup or the card ---- */
function ttBody(T,r){
  const p=T.ui.open&&T.ui.at;if(p)return[TT_PAD,TT_BAR+p.y,r.w-2*TT_PAD,Math.max(60,p.h)];
  return[TT_PAD,TT_BAR,r.w-2*TT_PAD,Math.max(60,r.h-TT_BAR-TT_PAD-(T.askH||0))];}
/* the window of a that shows, if one does */
const ttInSight=(T,a)=>(T.mode==='open'||T.mode==='fill')&&(T.ui.open?a.id===T.ui.who&&!ttPicks(T.list?.find(c=>c.id===T.ui.open)):a.role==='orchestrator'&&ttAlone(T));
/* the frame, and everything in its place. A hidden window gets its size when it comes back */
function ttFit(){
  const T=TT;if(!T?.el)return;const el=T.el,q=s=>el.querySelector(s),need=q('.tt-need'),u=T.ui;let r=teamRect();
  el.hidden=T.mode==='min';if(T.mode==='min'){T.askW='';T.drawn=u.need=null;drawLinks();return;}
  el.style.width=r.w+'px';
  /* how high the popup is, and the card under it at the end, and what the question leaves the window over it, depend on the size of the group and of the text: read only when
     one of them, or the words, changed */
  const size=[r.w,T.mode==='fold'||r.h,SET.size,u.open].join();
  if(T.askW!==size){
    T.askW=size;const h=need.hidden?0:need.offsetHeight+TT_PAD,end=ttEndFit(T,r,h);need.style.bottom=end+TT_PAD+'px';T.askH=h+end;r=teamRect();el.style.height=r.h+'px';
    if(u.open){const o=q('.tt-over'),p=o.querySelector('.tt-place');o.style.bottom=T.askH?T.askH+'px':'';u.at={y:p.offsetTop||0,h:p.offsetHeight||0};}
    /* the cards are as high as their text */
    ttLines(T);}
  /* the opened one first: one that comes or goes behind it moves nothing of it. The preview can answer one that is not open (part 470) */
  const l=T.list||[],at=[r.x,r.y,r.w,r.h,SET.size].join(),now=Date.now();
  T.drawn=TMR.fresh(T.drawn,[...l.filter(c=>c.id===u.open),...l.filter(c=>c.id!==u.open)].map(c=>[c.id,T.calls.get(c.id).sig+(c.id===u.open?[at,u.at.y,u.at.h,...c.kind==='mockups'?[T.calls.get(c.id).look,T.calls.get(c.id).wait]:[]].join():'')]),now);
  u.need=TMR.fresh(u.need,need.hidden?[]:[[u.call,[u.words,at,T.mode,T.askH].join('|')]],now);
  const alone=ttAlone(T),[x,y,w,h]=ttBody(T,r),map=q('.tt-map');for(const [k,on] of [['fold',T.mode==='fold'],['fill',T.mode==='fill'],['alone',alone]])el.classList.toggle(k,on);
  /* nothing in it takes the keys while it is out of sight */
  map.inert=T.mode==='fold'||alone||!!u.open;
  el.style.transform=`translate(${r.x}px,${r.y}px)`;el.style.height=r.h+'px';
  /* the buttons of the card at the end moved with it */
  const xy=[at,T.askH].join();if(T.readXY!==xy){T.readXY=xy;T.readAt=T.popAt=now;}
  if(T.mode==='fold'){drawLinks();return;}
  /* one that goes out of sight now goes as it is */
  for(const a of T.agents){const t=a.t;if(!t||t.saved||!t.mz&&!ttInSight(T,a))continue;const big=t.w!==w||t.h!==h;if(big||t.x!==r.x+x||t.y!==r.y+y)ttCard(t,true);
    t.stop.forEach(s=>s());t.stop=[];Object.assign(t,{x:r.x+x,y:r.y+y,w,h});
    if(big){t.el.style.width=w+'px';t.el.style.height=h+'px';}place(t);if(big&&!t.mz)t.onFit();}
  /* the map goes to the edges of the group, so a card that is scrolled away ends there */
  Object.assign(map.style,{left:'2px',top:TT_BAR+'px',width:r.w-4+'px',height:Math.max(60,r.h-TT_BAR-2-T.askH)+'px'});
  ttPopSeen(T);drawLinks();}
/* the cockpit's card in window t of the team: since when its question is there, and the card in its place (ttAt). Like
   Nova's own questions, it takes no answer in the first moment (ckClick) */
function ttCard(t,moved){const k=t.ag?.st==='waiting'?t.ag.askKey||'':'';if(moved||t.ttKey!==k){t.ttKey=k;t.ttAt=Date.now();}}
const ttCardHeld=t=>!!TT&&!!t.tm&&Date.now()-(t.ttAt||0)<TT_TWICE;
/* nothing is drawn while Nova is hidden: what came meanwhile is seen only now */
document.addEventListener('visibilitychange',()=>{const T=TT;if(document.hidden||!T?.el)return;T.drawn=T.ui.need=null;T.readAt=Date.now();for(const a of T.agents)if(a.t)ttCard(a.t,true);ttFit();
  if(T.pop){T.popAt=Date.now();ttPopOwn(T);}ttPopDraw();});
/* one window at most shows: the orchestrator's over all of the group while there is no plan, and that of the opened agent. The orchestrator's comes
   out of its button and shrinks back into it, any other one's out of the card of its task; still: at once, as when the group itself opens or shuts */
const ttOrch=t=>{const T=TT,a=T?.el&&t.tm&&ttOf(t);return!a?null:a.role==='orchestrator'?T.el.querySelector('.tm-acts [data-g=orch]'):T.cards.get('t:'+a.task)?.el||null;};
function ttShow(still){
  const T=TT;if(!T?.el)return;const up=T.mode==='open'||T.mode==='fill',u=T.ui;ttFit();
  const l=T.agents.filter(a=>a.t&&!a.t.el.classList.contains('closing')),was=u.last;u.last=u.open?u.who:'';
  still=!!still||document.hidden||T.el._up!==up;T.el._up=up;
  tmSwap(()=>{
    for(const a of l){const on=!!u.open&&a.id===u.who,c=a.t.el.classList;if(c.contains('tt-in')!==on)c.toggle('tt-in',on);ttLight(a.t,on?ttBackSay(T):'');if(ttInSight(T,a)&&a.t.mz){ttCard(a.t,true);restore(a.t,still||!u.open);}}
    for(const a of l)if(!ttInSight(T,a)&&!a.t.mz){a.t.saved=null;minimize(a.t,still||a.role!=='orchestrator'&&a.id!==was);}});}

/* ---- the draw: only what changed ---- */
function ttNow(still){
  const T=TT;if(!T?.el)return;const el=T.el,q=s=>el.querySelector(s),over=ttOver(),put=(e,x)=>{if(e.textContent!==x)e.textContent=x;};
  const calls=TMR.calls(T),plan=!ttAlone(T),up=T.mode!=='fold',o=ttLead(),u=T.ui,gone=!!u.open&&ttMustShut(T,calls,over),keys=gone&&ttHasKeys(T);if(gone)u.open='';u.paused=T.paused;u.over=over;
  put(q('.tm-num'),TMR.line(T));
  const acts=[up&&plan&&o?.t?'orch':'',T.st==='run'&&!T.starting?T.paused?'go':'pause':'',T.st==='run'?'stop':'',over&&T.put.length?'diff':'',T.mode==='fold'?'open':'fold'].filter(Boolean).join();
  if(T.acts!==acts){T.acts=acts;const b={orch:['orch','Orchestrator'],pause:['pause','Pause'],go:['go','Resume'],stop:['stop','Stop'],diff:['diff','See changes'],open:['fold','Open'],fold:['fold','Fold']},f=document.activeElement,was=q('.tm-acts').contains(f)?f.dataset.g:'';
    q('.tm-acts').innerHTML=acts.split(',').map(k=>`<button class="mini" data-g="${b[k][0]}"${k==='orch'?' data-tip="Show or hide the orchestrator\'s window"':''}>${b[k][1]}</button>`).join('');
    /* the keys stay on the same button, or on the one that took its place */
    if(was)(q(`.tm-acts [data-g=${{pause:'go',go:'pause'}[was]||was}]`)||q('.tm-acts').lastChild).focus({preventScroll:true});}
  q('.tm-acts [data-g=orch]')?.setAttribute('aria-pressed',String(T.ui.open==='o'));
  const need=calls.length>0,met=TMR.won(T)&&!need;el.classList.toggle('need',need);el.classList.toggle('met',met);el.classList.toggle('held',T.paused||over);
  const n=T.tasks.length,far=(n?T.tasks.filter(t=>t.st==='done').length/n:0)+' 1';if(el._far!==far){el._far=far;q('.tt-far').style.setProperty('--far',far);}
  ttCallsDraw(T,calls);if([ttEndDraw(T),ttNeed(T),ttOverDraw(T)].includes(true))T.askW='';
  ttShow(still);ttMap(T);if(keys)ttKeys(true);
  for(const a of T.agents){const t=a.t;if(!t)continue;const c=t.el.classList,ab=t.el.querySelector('.tt-ab'),x=TMR.about(T,a);
    if(ab&&ab.textContent!==x)ab.textContent=ab.dataset.tip=x;c.toggle('tm-need',TMR.asking(a)||calls.some(k=>k.kind==='look'&&k.agent===a.id));
    const s=t.el.querySelector('.tt-stop');if(s)s.hidden=T.st!=='run';
    /* the cockpit's strip in it says the same */
    const g=t.kind==='agent'&&ttWord(t),w=g?g.w+g.st+g.q:'';if((t.ttW||'')!==w){t.ttW=w;ckPaint();}}
  const sb=strip.querySelector('.tm-sb');if(sb){put(sb.lastChild,TMR.brief(T));sb.classList.toggle('waiting',need);}
  T.demoMark?.();}
let ttCardNo=0;
/* the map: every card in its column, in the plan's order. A card that stays is never made again */
function ttMap(T){
  const box=T.el.querySelector('.tt-map'),m=TMR.map(T),ids=new Set(m.cols.flat().map(c=>c.id)),loose=box.lastElementChild,cols=[...box.children].slice(1,-1);let news=false;
  for(const [id,x] of T.cards)if(!ids.has(id)){x.el.remove();T.cards.delete(id);news=true;}
  while(cols.length<m.cols.length){const c=document.createElement('div');c.className='tt-col';box.insertBefore(c,loose);cols.push(c);}
  m.cols.forEach((l,i)=>l.forEach((c,k)=>{
    let x=T.cards.get(c.id);const a=ttAgentOf(c.by),ck=c.st==='run'&&!T.paused&&a?.t?.kind==='agent'?ckOf(a.t):null,did=ck?.st==='working'&&ck.task||'',sig=TMR.sigCard(c)+did;
    if(!x){const el=document.createElement('div');el.setAttribute('role','listitem');el.setAttribute('id','tt-card-'+ ++ttCardNo);el.dataset.id=c.id;
      el.innerHTML='<span class="gl" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg></span><b dir="auto"></b><span class="st"></span><span class="trk" aria-hidden="true"><i></i><i></i><i></i><i></i></span><p class="now"><span></span><span dir="auto"></span></p><p class="said" dir="auto"></p>';
      T.cards.set(c.id,x={el,sig:''});}
    if(cols[i].children[k]!==x.el){cols[i].insertBefore(x.el,cols[i].children[k]||null);news=true;}
    if(x.sig!==sig){x.sig=sig;ttMapCard(T,x.el,c,a,did);news=true;}}));
  for(const c of cols.splice(m.cols.length))c.remove();
  /* a screen reader reads them in the plan's order, not column by column */
  const owns=[...T.tasks.map(t=>T.cards.get('t:'+t.id)?.el.getAttribute('id')).filter(Boolean),'tt-loose'].join(' ');if(box._owns!==owns){box._owns=owns;box.setAttribute('aria-owns',owns);}
  const said=m.loose.join('\n'),lines=JSON.stringify(m.lines);
  if(loose._said!==said){loose._said=said;loose.hidden=!said;loose.replaceChildren();for(const l of m.loose)ttAdd(loose)('p','',l).setAttribute('role','listitem');news=true;}
  if(T.lineSig!==lines){T.lineSig=lines;news=true;}
  if(news){box.style.setProperty('--n',Math.max(1,m.cols.length));ttLines(T);}}
/* one card: its state's mark, the title, the word, how far it is while somebody is at work on it, and who that is. a: the agent it is
   about, did: what the cockpit says that one does */
function ttMapCard(T,el,c,a,did){
  const [,name,st,trk,now,said]=el.children,on=c.st==='run'||c.st==='need',who=c.st==='done'?'':c.now,does=who&&who+(did?'. '+did:'');el.className='tt-task '+c.st;el.dataset.tip=c.tip;
  el.setAttribute('aria-label',[c.title,c.word,on?TMR.part(c.at):'',does,c.said].filter(Boolean).join('. '));
  name.textContent=c.title;st.textContent=c.word;trk.hidden=!on;[...trk.children].forEach((s,i)=>s.className=i<c.at-1||c.at===5?'ok':i===c.at-1?'on':'');
  said.hidden=!c.said;said.textContent=c.said;now.hidden=!who;if(who){now.firstElementChild.innerHTML=aiMark(aiOf(T.who[a?a.role:'reviewer']));now.lastElementChild.textContent=does;}}

/* ---- the lines, drawn from where the cards are: at most once a frame, and only after a card, a line or the size of the map changed ---- */
function ttLines(T){const box=T.el?.querySelector('.tt-map');if(box&&!box._raf)box._raf=requestAnimationFrame(()=>{box._raf=0;if(TT===T&&T.el?.contains(box)&&T.mode!=='min')ttLinesNow(T,box);});}
function ttMapOff(el){const box=el.querySelector('.tt-map');box._ro.disconnect();cancelAnimationFrame(box._raf);}
/* a path that stays is only changed, or its flow would start again */
function ttLinesNow(T,box){
  const l=JSON.parse(T.lineSig||'[]'),svg=box.firstElementChild,was=box._p??=new Map(),cols=[...box.children].slice(1,-1),at=new Map();
  for(const [id,{el}] of T.cards)at.set(id,{l:el.offsetLeft,r:el.offsetLeft+el.offsetWidth,t:el.offsetTop,b:el.offsetTop+el.offsetHeight,col:cols.indexOf(el.parentElement),low:!el.nextElementSibling});
  /* a line that passes a column runs under the lowest card */
  const far=(p,q)=>q.col-p.col>1,floor=Math.max(0,...[...at.values()].map(p=>p.b))+18,seen=new Set();let under=false;
  for(const {from,to,st} of l){
    const p=at.get(from),q=at.get(to);if(!p||!q)continue;const key=from+'>'+to,x=p.r+4,X=q.l-4,Y=(q.t+q.b)/2;let y=(p.t+p.b)/2,d;seen.add(key);
    if(far(p,q)){under=true;y=Math.max(y,p.b-22);const m=(q.l+q.r)/2;
      d=`M${x} ${y}C${x+34} ${y} ${x+20} ${floor} ${x+60} ${floor}`+(q.low?`H${X-70}C${X-24} ${floor} ${m} ${floor} ${m} ${q.b+6}`:`H${X-60}C${X-20} ${floor} ${X-34} ${Y} ${X} ${Y}`);}
    else{const h=(X-x)/2;d=`M${x} ${y}C${x+h} ${y} ${X-h} ${Y} ${X} ${Y}`;}
    let e=was.get(key);if(!e){e=document.createElementNS('http://www.w3.org/2000/svg','path');svg.appendChild(e);was.set(key,e);}
    if(e.getAttribute('d')!==d)e.setAttribute('d',d);if(e.getAttribute('class')!==st)e.setAttribute('class',st);}
  for(const [key,e] of was)if(!seen.has(key)){e.remove();was.delete(key);}
  /* its place under the columns. That moves the cards, so the lines are drawn once more */
  if(box.classList.contains('under')!==under){box.classList.toggle('under',under);ttLines(T);}}
/* a question is drawn again: the field goes along with what is typed in it. Gives what puts the keys back: in the field, or on the card, never on a button */
function ttCarry(was,el){
  const i=was.querySelector('.tt-own'),to=el.querySelector('.tt-own'),keys=was.contains(document.activeElement),own=!!i&&document.activeElement===i,at=own?[i.selectionStart,i.selectionEnd]:[];
  if(i&&to)to.replaceWith(i);
  return()=>{if(own&&to){i.focus({preventScroll:true});i.setSelectionRange(...at);}else if(keys)el.focus({preventScroll:true});};}
/* what waits for the user, the oldest first. A card that was opened before stays as it is, with what is typed in it */
function ttCallsDraw(T,list){
  const say=T.el.querySelector('.tt-say'),news=list.filter(c=>T.calls.get(c.id)?.c.text!==c.text).at(-1);T.list=list;
  for(const id of T.calls.keys())if(!list.some(c=>c.id===id))T.calls.delete(id);
  for(const c of list){
    const {small,...rest}=c,S=c.kind==='push'?T.ship:null,sig=JSON.stringify(S?[rest,S.n,S.msg,S.files,S.top,S.branch,TMR.finished(T)]:rest);let x=T.calls.get(c.id);if(!x)T.calls.set(c.id,x={sig,el:null});
    if(x.sig!==sig){x.sig=sig;if(x.el){const el=ttAskCard(T,c),back=ttCarry(x.el,el);if(x.el.parentElement)x.el.replaceWith(el);x.el=el;back();T.askW='';}}
    x.c=c;}
  /* told once, for who does not see it, and again when it asks something else */
  if(news)say.textContent=news.title+' '+(TMR.parted(news)[0]||news.small);else if(!list.length)say.textContent='';}
/* the popup under the map: the oldest call, and how many wait after it. All of it is one button. true: its words changed. Not while a call is open,
   and not for a push that the card at the end asks about */
function ttNeed(T){
  const u=T.ui,el=T.el.querySelector('.tt-need'),x=u.open&&u.open!=='o'||T.ship?.st==='ask'&&ttPopOn(T)?null:TMR.need(T),c=x?.c,words=x?JSON.stringify([c.title,x.line,x.after,x.go]):'';
  if(u.call===c?.id&&u.words===words)return false;u.call=c?.id;u.words=words;const had=document.activeElement===el;el.hidden=!x;
  if(x){const [mark,text,go]=el.children;mark.innerHTML=aiMark(aiOf(T.who[ttAgentOf(c.agent)?.role||'orchestrator']));[c.title,x.line,x.after].forEach((s,i)=>text.children[i].textContent=s);go.textContent=x.go;el.setAttribute('aria-label',[c.title,x.after&&x.after+'.',x.go].filter(Boolean).join(' '));}
  if(had&&!x&&!u.open)ttKeys(true);return true;}
/* what lies over the map: whose window it is, and the question under that. true: its height can have changed */
function ttOverDraw(T){
  const u=T.ui,el=T.el.querySelector('.tt-over'),on=!!u.open,was=el.querySelector('.tt-ask');let news=el.hidden===on;if(news)el.hidden=!on;
  if(!on){ttPickOff(T);was?.remove();return news;}
  const x=T.calls.get(u.open),c=x?.c,a=ttAgentOf(u.who),t=ttPicks(c)?null:ttWinOf(a),k=a||ttLead(),name=k?TMR.short(k):'Orchestrator',sub=T.tasks.find(t=>t.id===k?.task)?.title||'',head=JSON.stringify([name,sub,ttAlone(T),!t]);
  if(u.head!==head){
    u.head=head;news=true;const [mark,b,s,back]=el.firstElementChild.children;mark.innerHTML=aiMark(aiOf(T.who[k?.role||'orchestrator']));b.textContent=name;s.textContent=s.dataset.tip=sub;back.textContent=ttBackSay(T);
    el.setAttribute('aria-label',name);el.classList.toggle('bare',!t);}
  /* the cockpit's own card in the window has the question of its program */
  const card=!c||c.kind==='look'||c.kind==='program'&&t?.kind==='agent'&&t.ag?.st==='waiting'&&t.ag.ask?null:x.el??=ttAskCard(T,c);
  if(was!==card){if(was&&card)was.replaceWith(card);else if(card)el.append(card);else was.remove();news=true;}
  if(u.pick&&u.pick.el!==card)ttPickOff(T);const host=card?.querySelector('.tt-pk');if(host&&!u.pick)u.pick={el:card,...ttPickMake(host,c)};
  const sm=card?.querySelector('.tt-sm');if(sm&&sm.textContent!==c.small){sm.textContent=c.small;news=true;}
  return news;}
/* the card of call c: what it asks, the choices, one in a row, and the user's own words. With mockups they are between the two, and to Nova's own
   question about them the answers are the one that is looked at, or words for another round. A push has what the team did, and the question of both kinds of team */
function ttAskCard(T,c){
  const el=document.createElement('div');el.className='tt-ask';el.dataset.q=c.id;el.tabIndex=-1;el.setAttribute('role','group');el.setAttribute('aria-label',c.title);const add=ttAdd(el);
  if(c.kind==='push'){
    const x=TMR.finished(T);el.classList.add('tt-push');add('b','',x.title);if(x.text)add('p','',x.text).setAttribute('dir','auto');
    ttParts(el,x.parts,'b');
    teamShipSay(ttAdd(add('div','tt-ship')),T.ship);return el;}
  if(c.kind==='program'){add('p','',c.text||TMR.INSIDE);return el;}
  const [first,rest]=TMR.parted(c),last=c.kind==='mockups'?c.choices.length-1:-1,b=(g,l,cls='',more='',no='')=>`<button class="mini ${cls}" data-g="${g}"${more}${g==='tta'?'':` aria-label="${esc(l)}"`}>${no}${g==='tta'?`<span dir="auto">${esc(l)}</span>`:esc(l)}</button>`;
  const pics=ttPicks(c),say=pics?ttAdd(add('div','tt-pq')):add;say('b','',first).setAttribute('dir','auto');if(rest)say('p','',rest).setAttribute('dir','auto');if(c.miss)say('small','miss',c.miss);say('small','tt-sm',c.small);
  if(pics){el.classList.add('tt-pick');add('div','tt-pk');}
  const acts=add('div','tt-acts');
  if(pics&&last>=0){
    const f=ttPickOne(c),wish=TMR.PICK.wish;
    acts.innerHTML=`<div class="tt-field"><input class="tt-own" type="text" maxlength="4000" autocomplete="off" dir="auto" aria-label="${wish}" placeholder="${wish}">${b('ttsend',TMR.PICK.again)}${b('tta',TMR.PICK.use+ttPickName(c,f),'pri tt-use',` data-i="${ttChoiceOf(c,f)}"`)}</div>`;return el;}
  acts.innerHTML=c.choices.map((x,i)=>i===last?'':b('tta',x,'tt-ch',` data-i="${i}"${c.tips[i]===x?'':` data-tip="${esc(c.tips[i])}"`}`,`<i aria-hidden="true">${i+1}</i>`)).join('')
    +(c.own?`<div class="tt-field"><input class="tt-own" type="text" maxlength="4000" autocomplete="off" dir="auto" aria-label="Your answer" placeholder="Your answer">${b('ttsend','Send')}</div>`+(c.choices.length-(last<0?0:1)>0?'<small>A choice above sends these words too.</small>':''):'');
  return el;}
/* makes elements in el: their words are set as text only */
const ttAdd=el=>(tag,cls,x)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(x!=null)e.textContent=x;el.append(e);return e;};
/* the parts of a result (TMR.finished, TMR.goalMet) in box, each with its head and its lines */
function ttParts(box,l,head='h4'){const add=ttAdd(box);for(const p of l){if(p.head)add(head,'',p.head);for(const x of p.l)add('p','',x).setAttribute('dir','auto');}}
/* ---- the demo: a made-up run (TMR.demo), drawn as a real one. No program, no git, and nothing is kept ---- */
let TT_DEMO_MS=3200;
async function ttDemo(T){
  T.demo=true;/* with a next goal its window is there */const o=ttLead()||ttAgent('orchestrator','',{step:'reading'});if(!o.t&&!await ttWindow(o)){if(TT===T){TT=null;ttUndraw(T);}return null;}
  /* the made-up program in a window would draw over what is told here: it stops, and its first words go */
  const mark=(t,st)=>{if(t?.kind==='agent')Object.assign(ckOf(t),{seen:true,scr:st,st,task:st==='working'?'Working in the team':''});ckPaint();};
  const say=(a,x)=>{const t=a?.t;if(!t?.term)return;
    if(!t.ttQuiet){t.ttQuiet=true;t.sess.onData(()=>{});t.sess.kill();t.sess.write=t.sess.resize=()=>{};t.term.write('\x1b[2J\x1b[3J\x1b[H');T.demoMark();}
    let l=' ';for(const w of x.replace(/\r?\n/g,' \n ').split(' ')){if(w==='\n'||l.length+w.length+1>t.term.cols){t.term.write(l+'\r\n');l=' ';}if(w&&w!=='\n')l+=' '+w;}
    t.term.write(l+'\r\n\r\n');};
  /* the state in each window's bar is the one on its card */
  T.demoMark=()=>{for(const a of T.agents){const t=a.t,st=ttOver()||!steps.length?'idle':TMR.asking(a)?'waiting':'working';if(t?.ttQuiet&&t.ttSt!==st){t.ttSt=st;mark(t,st);}}};
  const steps=TMR.demo();log.info('agents','demo team started',{});
  const step=async()=>{
    /* it waits for the user's answer; without one that the user stopped, the other builder goes on */
    if(TT!==T||ttOver())return;if(T.paused){T.dt=setTimeout(step,TT_DEMO_MS);return;}const s=TMR.demoNext(T,steps);
    if(!(s.hold&&TMR.asks(T).length)){
      steps.shift();const ids=s.f(T)||[];if(T.st==='met')T.took=ttTook(T);for(const id of ids){await ttWindow(ttAgentOf(id));if(TT!==T||ttOver())return;}
      /* the windows have their new size before anything is written in them */
      ttPaint();await new Promise(r=>setTimeout(r,250));if(TT!==T)return;
      for(const [id,x] of s.say)say(ttAgentOf(id),x);for(const id of s.leave||[])ttLeave(ttAgentOf(id));
      if(s.note)tmNote(ttAgentOf(s.note).t,'the team needs you');ttPaint();}
    if(steps.length)T.dt=setTimeout(step,TT_DEMO_MS);};
  T.dt=setTimeout(step,TT_DEMO_MS);ttPaint();return T;}
