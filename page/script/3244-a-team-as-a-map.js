/* ==================== the group of a team with several builders ====================
   Round 103 C (docs/superpowers/specs/2026-12-28-team-map-design.md): the plan as a map. One card for each task, in columns from left
   to right, with a line from each task to the ones that need it. No window of an agent shows by itself: while there is no task yet
   the orchestrator's fills the group, and when the plan comes it shrinks into the button Orchestrator, which brings it back over
   the map. The others run hidden. What waits for the user is one list above all of it, the oldest first.
   The words, the cards, their columns and lines are TMR's (part 323); the engine calls ttDraw (part 3241); the bar has
   Pause, and Resume in its place while the team is paused (ttPause, ttGoOn), before Stop and Fold; the
   group's frame, place and modes are shared with the team of three (part 324). On TT, none of it kept: el, rect, mode and lay
   as there; ui.open, what lies over the map ('o', the orchestrator's window, or ''); cards, the drawn ones by id ({el, sig}); lineSig,
   the lines as drawn; calls, the drawn questions by id; askH, the height of the list, and askW, for what sizes it was read; list, the calls as drawn;
   demoMark, the demo's own step after a draw. The popup at the end is part 3245. The engine and the restart write on the same TT: no name here may be one of theirs
   (FIELDS in e2e/team-engine.test.mjs) */
const TT_BAR=48,TT_PAD=10;
/* what is under the list of questions is never lower than this: the least height of a window (.tile) */
const TT_LEAST=170;
/* the width the group likes, when there is room beside other windows: three columns of cards of about 300 px, with the lines between them */
const TT_WIDE=1010;
const ttBar=T=>T.mode==='min'?TT_BAR:TT_BAR+(T.askH||0);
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
  layRefitSoon();ttNow();if(front===t)teamRaise();else t.el.style.zIndex=TT.el.style.zIndex;renderStrip();};
ttDraw=()=>{
  const T=TT;if(!T)return;if(!T.el){if(T.st!=='back')return;/* the user clicked Go on */ttFrame(T);ttFront();renderStrip();}
  if(!T.raf)T.raf=requestAnimationFrame(()=>{T.raf=0;if(TT===T)ttNow();});};
/* TT is not this team any more. Was it in front, the next window takes that and the keys, however the team was closed */
ttUndraw=T=>{
  cancelAnimationFrame(T.raf);T.raf=0;clearTimeout(T.dt);if(!T.el)return;const up=ttUp(T);ttMapOff(T.el);T.el.remove();T.el=null;T.pop?.remove();T.pop=null;
  for(const t of tiles)if(t.tm){t.tm=null;t.el.classList.remove('tm','ttw','tm-need');}
  for(const t of T.down||[])if(tiles.includes(t))restore(t);T.down=null;renderStrip();drawLinks();layRefitSoon();if(up)hkNext();};
/* no window of T changes: only the orchestrator's is left, and it stays as it is. Its terminal never gets the keys here, or Nova could not
   type its line there (tmKeys) */
ttPass=(T,N)=>{
  cancelAnimationFrame(T.raf);T.raf=0;clearTimeout(T.dt);const el=T.el;if(!el)return;
  const {rect,mode,lay,down}=T,keys=el.contains(document.activeElement)||!!T.pop?.contains(document.activeElement);ttMapOff(el);el.remove();T.pop?.remove();T.el=T.down=T.pop=null;
  ttFrame(N);Object.assign(N,{rect,mode,lay,down});teamRaise();ttNow();if(keys)ttKeys();};

function ttFrame(T){
  const el=T.el=document.createElement('section');T.mode='open';T.lay=null;T.askH=0;T.ui={open:''};T.cards=new Map();T.lineSig='';T.calls=new Map();
  el.className='tmg ttg';el.setAttribute('aria-label','Team in '+baseName(T.cwd));
  el.innerHTML=`<div class="tm-bar"><div class="lights"><button class="l-close" data-g="close" aria-label="Close the team" data-tip="Close the team">×</button><button class="l-min" data-g="min" aria-label="Minimize the team" data-tip="Minimize the team">−</button><button class="l-max" data-g="fill" aria-label="Fill the board with the team" data-tip="Fill the board with the team, again to restore">+</button></div><b>Team</b><span class="tt-goal"></span><span class="tm-num" role="status"></span><div class="tm-acts"></div></div><div class="tt-calls" role="group" aria-label="What waits for you" hidden></div><span class="tt-say" role="status"></span><i class="tt-far" aria-hidden="true"></i><div class="tt-map" role="list" aria-label="The plan" tabindex="0"><svg class="tt-lines" aria-hidden="true"></svg><div class="tt-loose" id="tt-loose" hidden></div></div>`+RZ_DIRS.map(d=>`<div class="wrz" data-d="${d}" aria-hidden="true"></div>`).join('');
  const goal=el.querySelector('.tt-goal');goal.textContent=goal.dataset.tip=T.goal;
  el.addEventListener('click',ttClick);
  /* keys: agent.send app.escape */
  el.addEventListener('keydown',e=>{
    /* a key that is held down presses once: the button that has the keys after that is another one */
    if(e.repeat&&e.key==='Enter'&&e.target.closest('button'))e.preventDefault();
    const f=e.target.closest('.tt-own');if(!f)return;e.stopPropagation();if(e.key==='Enter'&&!e.isComposing&&!e.repeat)ttSendOwn(e,f);else if(e.key==='Escape'){e.preventDefault();ttField(f.closest('.tt-ask'),false);}});
  const map=el.querySelector('.tt-map');map._ro=new ResizeObserver(()=>ttLines(T));map._ro.observe(map);
  teamGrip(T,el);el.addEventListener('pointerdown',ttFront,true);}
function ttClick(e){
  const T=TT,b=e.target.closest('[data-g]');if(!T||!b)return;const g=b.dataset.g,call=b.closest('.tt-ask'),c=call&&T.calls.get(call.dataset.q)?.c,pop=!!b.closest('.tt-pop');
  if(pop&&!ttPopTakes(e))return;
  /* its window over the map, and away again. A key does it at once, and a double click counts once */
  if(g==='orch'){if(e.detail>1)return;T.ui.open=T.ui.open==='o'?'':'o';ttNow(!e.detail);const t=ttLead()?.t;if(T.ui.open&&t)bringToFront(t);}
  /* never waits for what it gives: that can take as long as a command that still runs */
  else if(g==='close')ttAskClose(e.isTrusted===true);
  else if(g==='stop')ttAskStop(null,e.isTrusted===true);
  /* the two have one place in the bar: neither takes the second half of a double click. Resume is the user's own click (ttGoOn) */
  else if(g==='pause'){if(!(e.detail>1))ttPause();}else if(g==='go')ttGoOn(e);
  else if(g==='min'||g==='fill'||g==='fold')ttMode(g);
  else if(g==='diff')openShip(T.cwd);
  /* only in the popup, which took this click as the user's own (ttPopTakes) */
  else if(g==='push'||g==='nopush'){if(pop)ttPush(g==='push');}
  /* only opens the popup. The other two are in it */
  else if(g==='next'){if(!(e.detail>1))ttPopOpen(e.isTrusted===true);}else if(g==='stay')ttPopStay();else if(g==='nextsend')ttPopSend(e);
  else if(g==='putin'){if(!(e.detail>1)&&Date.now()-T.readAt>=TT_TWICE)ttPutNow(e);}
  else if(!c)return;
  /* with what the user wrote beside it. An agent's own program takes one of the two */
  else if(g==='tta'){const f=call.querySelector('.tt-field');ttAnswer(e,c.id,{pick:+b.dataset.i,text:f&&!f.hidden&&c.kind!=='program'?f.querySelector('input').value:''});}
  else if(g==='ttsend')ttSendOwn(e,call.querySelector('.tt-own'));
  else if(g==='own')ttField(call,true);
  else if(g==='mock'){const p=[T.cwd,...c.open.split('/')].join(FS.sep);svMockOpen(T.cwd,svMockRoot(p),p).catch(()=>{});}
  else if(g==='goto'){if(c.kind==='push'){if(T.mode==='fold')teamMode('open');if(!ttPopOn(T))ttPopOpen();if(ttPopOn(T))ttPopShip(T,true);}else{const t=ttAgentOf(c.agent)?.t;if(t)ttLook(t);}}}
/* the user's own words. In a list of mockups they are its last choice, "Something else" */
function ttSendOwn(e,f){const c=TT.calls.get(f.closest('.tt-ask').dataset.q).c;if(!f.value.trim()){f.focus();return;}ttAnswer(e,c.id,{pick:c.kind==='mockups'?c.tips.length-1:null,text:f.value});}
function ttField(el,on){
  const f=el.querySelector('.tt-field');f.hidden=!on;el.querySelector('[data-g=own]').setAttribute('aria-expanded',String(on));TT.askW='';ttNow();
  (on?f.querySelector('input'):el.querySelector('[data-g=own]')).focus({preventScroll:true});
  /* in a low group the field can be under the edge of the list; then the others move */
  const box=el.parentElement,top=box.scrollTop;if(on)f.scrollIntoView({block:'nearest'});if(box.scrollTop!==top){TT.drawn=null;ttFit();}}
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
/* the keyboard came through the bar of windows: to the field of the popup at the end, never to a button of it (a second Enter would
   press that), or to the map, which scrolls with the arrows. under: to that also under the popup, which takes no keys by itself */
function ttKeys(under){
  const T=TT;if(under!==true&&ttPopKeys())return;const q=s=>T?.el?.querySelector(s),map=q('.tt-map');
  (map&&!map.inert?map:q('.tm-acts button'))?.focus({preventScroll:true});}

/* ---- the place under the bar and the list, for the map and for the window that lies over it ---- */
function ttBody(T,r){const y=ttBar(T);return[TT_PAD,y,r.w-2*TT_PAD,Math.max(60,r.h-y-TT_PAD)];}
/* the frame, and everything in its place. A hidden window gets its size when it comes back */
function ttFit(){
  const T=TT;if(!T?.el)return;const el=T.el,q=s=>el.querySelector(s),calls=q('.tt-calls');let r=teamRect();
  el.hidden=T.mode==='min';if(T.mode==='min'){T.askW='';T.drawn=null;ttPopFit(r);drawLinks();return;}
  el.style.width=r.w+'px';
  /* how high the list of questions is, and where its buttons are, depend on the size of the group and of the text: read only when
     one of them, or the list, changed. It takes less than half of the group, and leaves the map its place */
  const full=T.mode==='fold'?(LAY.mode&&T.lay||T.rect).h:r.h,size=[r.w,full,SET.size].join();
  if(T.askW!==size){
    T.askW=size;calls.style.maxHeight=Math.max(60,Math.min(Math.round(full*.45),full-TT_BAR-2*TT_PAD-TT_LEAST))+'px';T.askH=calls.hidden?0:calls.offsetHeight+TT_PAD;r=teamRect();
    for(const x of T.calls.values()){const b=x.el.querySelector('.tt-acts');x.at=[b.offsetLeft,b.offsetTop].join();}
    if(T.askTop!=null&&T.askTop!==calls.scrollTop)T.drawn=null;T.askTop=null;
    /* the cards are as high as their text */
    ttLines(T);}
  T.drawn=TMR.fresh(T.drawn,(T.list||[]).map(c=>{const x=T.calls.get(c.id);return[c.id,[x.sig,x.at,r.x,r.y].join('|')];}),Date.now());
  const alone=ttAlone(T),[x,y,w,h]=ttBody(T,r),map=q('.tt-map');for(const [k,on] of [['fold',T.mode==='fold'],['fill',T.mode==='fill'],['alone',alone]])el.classList.toggle(k,on);
  /* nothing in it takes the keys while it is out of sight */
  map.inert=T.mode==='fold'||alone||T.ui.open==='o';
  el.style.transform=`translate(${r.x}px,${r.y}px)`;el.style.height=r.h+'px';
  /* the buttons of the bar moved with it */
  const at=[r.x,r.y,r.w].join();if(T.readXY!==at){T.readXY=at;T.readAt=Date.now();}
  ttPopFit(r);if(T.mode==='fold'){drawLinks();return;}
  for(const a of T.agents){const t=a.t;if(!t||t.saved)continue;const big=t.w!==w||t.h!==h;if(big||t.x!==r.x+x||t.y!==r.y+y)ttCard(t,true);
    t.stop.forEach(s=>s());t.stop=[];Object.assign(t,{x:r.x+x,y:r.y+y,w,h});
    if(big){t.el.style.width=w+'px';t.el.style.height=h+'px';}place(t);if(big&&!t.mz)t.onFit();}
  /* the map goes to the edges of the group, so a card that is scrolled away ends there */
  Object.assign(map.style,{left:'2px',top:y+'px',width:r.w-4+'px',height:Math.max(60,r.h-y-2)+'px'});
  drawLinks();}
/* the cockpit's card in window t of the team: since when its question is there, and the card in its place (ttAt). Like the
   questions in the list, it takes no answer in the first moment (ckClick) */
function ttCard(t,moved){const k=t.ag?.st==='waiting'?t.ag.askKey||'':'';if(moved||t.ttKey!==k){t.ttKey=k;t.ttAt=Date.now();}}
const ttCardHeld=t=>!!TT&&!!t.tm&&Date.now()-(t.ttAt||0)<TT_TWICE;
/* nothing is drawn while Nova is hidden: what came meanwhile is seen only now */
document.addEventListener('visibilitychange',()=>{const T=TT;if(document.hidden||!T?.el)return;T.drawn=null;T.readAt=Date.now();for(const a of T.agents)if(a.t)ttCard(a.t,true);ttFit();
  if(T.pop){T.popAt=Date.now();ttPopOwn(T);}ttPopDraw();});
/* the one window that can show is the orchestrator's: over all of the group while there is no plan, and over the map after a click on its
   button. It shrinks into that button and comes back out of it (ttOrch); still: at once, as when the group itself opens or shuts */
const ttOrch=t=>TT?.el&&t.tm&&ttOf(t)?.role==='orchestrator'?TT.el.querySelector('.tm-acts [data-g=orch]'):null;
function ttShow(still){
  const T=TT;if(!T?.el)return;const up=T.mode==='open'||T.mode==='fill',alone=ttAlone(T);ttFit();
  const on=a=>up&&a.role==='orchestrator'&&(alone||T.ui.open==='o'),l=T.agents.filter(a=>a.t&&!a.t.el.classList.contains('closing'));
  still=!!still||document.hidden||T.el._up!==up;T.el._up=up;
  tmSwap(()=>{
    for(const a of l)if(on(a)&&a.t.mz){ttCard(a.t,true);restore(a.t,still||alone);}
    for(const a of l)if(!on(a)&&!a.t.mz){a.t.saved=null;minimize(a.t,still||a.role!=='orchestrator');}});}

/* ---- the draw: only what changed ---- */
function ttNow(still){
  const T=TT;if(!T?.el)return;const el=T.el,q=s=>el.querySelector(s),over=ttOver(),put=(e,x)=>{if(e.textContent!==x)e.textContent=x;};
  const calls=TMR.calls(T),plan=!ttAlone(T),up=T.mode!=='fold',o=ttLead();if(!plan||!o?.t)T.ui.open='';
  put(q('.tm-num'),TMR.line(T));
  /* "What is next?" after the popup was put away, and what a team that was stopped kept */
  const acts=[up&&plan&&o?.t?'orch':'',T.st==='run'&&!T.starting?T.paused?'go':'pause':'',T.st==='run'?'stop':'',over&&T.put.length?'diff':'',up&&TMR.won(T)&&T.popOff?'next':'',up&&T.how==='keep'&&ttLoose(T)?'putin':'',T.mode==='fold'?'open':'fold'].filter(Boolean).join();
  if(T.acts!==acts){T.acts=acts;T.readAt=Date.now();const b={orch:['orch','Orchestrator'],next:['next','What is next?','pri'],putin:['putin','Put it in the project','pri'],pause:['pause','Pause'],go:['go','Resume'],stop:['stop','Stop'],diff:['diff','See changes'],open:['fold','Open'],fold:['fold','Fold']},f=document.activeElement,was=q('.tm-acts').contains(f)?f.dataset.g:'';
    q('.tm-acts').innerHTML=acts.split(',').map(k=>`<button class="mini ${b[k][2]||''}" data-g="${b[k][0]}"${k==='orch'?' data-tip="Show or hide the orchestrator\'s window"':''}>${b[k][1]}</button>`).join('');
    /* the keys stay on the same button, or on the one that took its place */
    if(was)(q(`.tm-acts [data-g=${{pause:'go',go:'pause'}[was]||was}]`)||q('.tm-acts').lastChild).focus({preventScroll:true});}
  q('.tm-acts [data-g=orch]')?.setAttribute('aria-pressed',String(T.ui.open==='o'));
  const need=calls.length>0,met=TMR.won(T)&&!need;el.classList.toggle('need',need);el.classList.toggle('met',met);el.classList.toggle('held',T.paused||over);
  const n=T.tasks.length,far=(n?T.tasks.filter(t=>t.st==='done').length/n:0)+' 1';if(el._far!==far){el._far=far;q('.tt-far').style.setProperty('--far',far);}
  if(ttCallsDraw(T,calls))T.askW='';
  ttShow(still);ttMap(T);
  for(const a of T.agents){const t=a.t;if(!t)continue;const c=t.el.classList,ab=t.el.querySelector('.tt-ab'),x=TMR.about(T,a);
    if(ab&&ab.textContent!==x)ab.textContent=ab.dataset.tip=x;c.toggle('tm-need',a.waits==='user'||calls.some(k=>k.kind==='look'&&k.agent===a.id));
    const s=t.el.querySelector('.tt-stop');if(s)s.hidden=T.st!=='run';
    /* the cockpit's strip in it says the same */
    const g=t.kind==='agent'&&ttWord(t),w=g?g.w+g.st+g.q:'';if((t.ttW||'')!==w){t.ttW=w;ckPaint();}}
  const sb=strip.querySelector('.tm-sb');if(sb){put(sb.lastChild,TMR.brief(T));sb.classList.toggle('waiting',need);}
  T.demoMark?.();ttPopDraw();}
let ttCardNo=0;
/* the map: every card in its column, in the plan's order. A card that stays is never made again */
function ttMap(T){
  const box=T.el.querySelector('.tt-map'),m=TMR.map(T),ids=new Set(m.cols.flat().map(c=>c.id)),loose=box.lastElementChild,cols=[...box.children].slice(1,-1);let news=false;
  for(const [id,x] of T.cards)if(!ids.has(id)){x.el.remove();T.cards.delete(id);news=true;}
  while(cols.length<m.cols.length){const c=document.createElement('div');c.className='tt-col';box.insertBefore(c,loose);cols.push(c);}
  m.cols.forEach((l,i)=>l.forEach((c,k)=>{
    let x=T.cards.get(c.id);const a=ttAgentOf(c.by),ck=c.st==='run'&&!T.paused&&a?.t?.kind==='agent'?ckOf(a.t):null,did=ck?.st==='working'&&ck.task||'',sig=TMR.sigCard(c)+did;
    if(!x){const el=document.createElement('div');el.setAttribute('role','listitem');el.setAttribute('id','tt-card-'+ ++ttCardNo);el.dataset.id=c.id;
      el.innerHTML='<span class="gl" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg></span><b dir="auto"></b><span class="st"></span><span class="trk" aria-hidden="true"><i></i><i></i><i></i><i></i></span><p class="now"><span></span><span dir="auto"></span></p>';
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
  const [,name,st,trk,now]=el.children,on=c.st==='run'||c.st==='need',who=c.st==='done'?'':c.now,does=who&&who+(did?'. '+did:'');el.className='tt-task '+c.st;el.dataset.tip=c.tip;
  el.setAttribute('aria-label',[c.title,c.word,on?TMR.part(c.at):'',does].filter(Boolean).join('. '));
  name.textContent=c.title;st.textContent=c.word;trk.hidden=!on;[...trk.children].forEach((s,i)=>s.className=i<c.at-1||c.at===5?'ok':i===c.at-1?'on':'');
  now.hidden=!who;if(who){now.firstElementChild.innerHTML=aiMark(aiOf(T.who[a?a.role:'reviewer']));now.lastElementChild.textContent=does;}}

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
/* a question is drawn again: the field goes along as it is, open or not, with what is typed in it. Gives what puts the keys back */
function ttCarry(was,el){
  const f=was.querySelector('.tt-field'),to=el.querySelector('.tt-field');if(!f||!to)return()=>{};
  const i=f.querySelector('.tt-own'),keys=document.activeElement===i,at=[i.selectionStart,i.selectionEnd];
  to.replaceWith(f);el.querySelector('[data-g=own]').setAttribute('aria-expanded',String(!f.hidden));
  return()=>{if(keys){i.focus({preventScroll:true});i.setSelectionRange(...at);}};}
/* what waits for the user. One that is there stays as it is, with what is typed in it. true: the list changed */
function ttCallsDraw(T,list){
  const box=T.el.querySelector('.tt-calls'),ids=new Set(list.map(c=>c.id)),had=box.contains(document.activeElement),top=T.calls.size?box.scrollTop:0;let news=false;T.list=list;
  for(const [id,x] of T.calls)if(!ids.has(id)){x.el.remove();T.calls.delete(id);news=true;}
  list.forEach((c,i)=>{
    const {small,...rest}=c,sig=JSON.stringify(rest);let x=T.calls.get(c.id);
    if(x?.sig!==sig){
      const el=document.createElement('div'),b=(g,l,cls='',more='')=>`<button class="mini ${cls}" data-g="${g}"${more}${g==='tta'?'':` aria-label="${esc(l)}"`}>${esc(l)}</button>`,last=c.kind==='mockups'?c.choices.length-1:-1;
      el.className='tt-ask';el.dataset.q=c.id;el.setAttribute('role','group');el.setAttribute('aria-label',c.title);
      el.innerHTML='<p><b></b> <span></span><small class="miss"></small><small></small></p><div class="tt-acts">'+(c.open?b('mock','Open the mockups','pri'):'')
        +c.choices.map((x,i)=>i===last?'':b('tta',x,'',` data-i="${i}" data-tip="${esc(c.tips[i])}"`)).join('')+(c.own?b('own','Write an answer','',' aria-expanded="false"'):'')+(c.go?b('goto',c.kind==='push'?'Look at it':'Go to its window',c.choices.length?'':'pri'):'')
        +'</div>'+(c.own?`<div class="tt-field" hidden><input class="tt-own" type="text" maxlength="4000" autocomplete="off" aria-label="Your answer" placeholder="Your answer">${b('ttsend','Send')}${c.choices.length&&c.kind!=='program'?'<small>A choice above sends these words too.</small>':''}</div>`:'');
      const [t,s,m]=[el.querySelector('p b'),el.querySelector('p span'),el.querySelector('.miss')];t.textContent=c.title;s.textContent=c.text;m.textContent=c.miss;m.hidden=!c.miss;
      const back=x&&ttCarry(x.el,el);if(x)x.el.replaceWith(el);back?.();T.calls.set(c.id,x={el,sig,c});news=true;}
    x.c=c;const sm=x.el.querySelector('p small:last-child');if(sm.textContent!==small){sm.textContent=small;news=true;}
    if(box.children[i]!==x.el)box.insertBefore(x.el,box.children[i]||null);});
  box.hidden=!list.length;
  /* the keys were in one that is gone: they go to the map, not to the next question */
  if(had&&!box.contains(document.activeElement))requestAnimationFrame(()=>ttKeys(true));
  /* told once, for who does not see it */
  if(news){T.askTop=top;const c=list.at(-1),say=T.el.querySelector('.tt-say');say.textContent=c?c.title+' '+c.text:'';}
  return news;}
/* makes elements in el: their words are set as text only */
const ttAdd=el=>(tag,cls,x)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(x!=null)e.textContent=x;el.append(e);return e;};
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
  T.demoMark=()=>{for(const a of T.agents){const t=a.t,st=ttOver()||!steps.length?'idle':a.waits==='user'?'waiting':'working';if(t?.ttQuiet&&t.ttSt!==st){t.ttSt=st;mark(t,st);}}};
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
