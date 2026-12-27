/* ==================== the group of a team with several builders ====================
   Round 95 A (mockups/round95/a-team-tree.html): the orchestrator's window, the tree of who works for whom, and the window of
   the agent that is chosen there. The others keep running, hidden. On a narrow group there is place for one window beside the
   tree, and the orchestrator is a row like the rest. What waits for the user is one list above all of it, the oldest first.
   The words, the rows, who is chosen and what the end says are TMR's (part 323); the engine calls ttDraw (part 3241); the bar has
   Pause, and Resume in its place while the team is paused (ttPause, ttGoOn), before Stop and Fold; the
   group's frame, place and modes are shared with the team of three (part 324). On TT, none of it kept: el, rect, mode and lay
   as there; ui, what is chosen (TMR.choose); rows and calls, the drawn ones by id; side, what shows beside the tree (an agent's
   id, or '' for text); at, the chosen row's id; askH, the height of the list, and askW, for what sizes it was read; list, the calls as drawn;
   demoMark, the demo's own step after a draw. The popup at the end is part 3245. The engine and the restart write on the same TT: no name here may be one of theirs
   (FIELDS in e2e/team-engine.test.mjs) */
const TT_BAR=48,/* from here on the orchestrator has a place of its own */TT_WIDE=1010,TT_PAD=10;
/* the tree and the windows under the list of questions are never lower than this: the least height of a window (.tile) */
const TT_LEAST=170;
/* while they typed in the shown window this long ago, no other one takes its place (ms) */
const TT_TYPED=15000;
const ttBar=T=>T.mode==='min'?TT_BAR:TT_BAR+(T.askH||0);
const ttAlone=T=>!T.tasks.length&&!ttOver()&&!T.agents.some(a=>a.t&&a.role!=='orchestrator');
const ttWideOn=T=>teamRect().w>=TT_WIDE,ttAgentOf=id=>TT.agents.find(a=>a.id===id);

ttSpot=a=>{
  const T=TT;if(!T.el)ttFrame(T);const r=teamRect(),b=ttBoxes(T,r),[x,y,w,h]=a.role==='orchestrator'?b.lead||b.side:b.side;
  return{x:r.x+x,y:r.y+y,w,h};};
/* a window that is there: into the group, and hidden at once when another one is chosen */
ttSeat=a=>{
  const t=a.t;t.tm=a.id;t.el.classList.add('tm','ttw');tmBadge(t,TMR.short(a));t.el.querySelector('.tm-role').insertAdjacentHTML('beforebegin','<span class="tt-mk"></span>');
  t.el.querySelector('.tm-role').insertAdjacentHTML('afterend','<span class="tt-ab"></span>'+(a.role==='orchestrator'?'':'<button class="mini tt-stop">Stop</button>'));
  /* the bar around it drags the group, and takes the pointer: not from here */
  const stop=t.el.querySelector('.tt-stop');for(const n of ['pointerdown','dblclick'])stop?.addEventListener(n,e=>e.stopPropagation());
  stop?.addEventListener('click',e=>{e.stopPropagation();if(e.isTrusted===true)ttStopOne(a);});
  layRefitSoon();ttNow();teamRaise();renderStrip();};
ttDraw=()=>{
  const T=TT;if(!T)return;if(!T.el){if(T.st!=='back')return;ttFrame(T);renderStrip();}
  if(!T.raf)T.raf=requestAnimationFrame(()=>{T.raf=0;if(TT===T)ttNow();});};
/* TT is not this team any more */
ttUndraw=T=>{
  cancelAnimationFrame(T.raf);T.raf=0;clearTimeout(T.dt);if(!T.el)return;T.el.remove();T.el=null;T.pop?.remove();T.pop=null;
  for(const t of tiles)if(t.tm){t.tm=null;t.el.classList.remove('tm','ttw','tt-at','tm-need');}
  for(const t of T.down||[])if(tiles.includes(t))restore(t);T.down=null;renderStrip();drawLinks();layRefitSoon();};
/* no window of T changes: only the orchestrator's is left, and it stays as it is. Its terminal never gets the keys here, or Nova could not
   type its line there (tmKeys) */
ttPass=(T,N)=>{
  cancelAnimationFrame(T.raf);T.raf=0;clearTimeout(T.dt);const el=T.el;if(!el)return;
  const {rect,mode,lay,down}=T,keys=el.contains(document.activeElement)||!!T.pop?.contains(document.activeElement);el.remove();T.pop?.remove();T.el=T.down=T.pop=null;
  ttFrame(N);Object.assign(N,{rect,mode,lay,down});teamRaise();ttNow();if(keys)ttKeys();};

function ttFrame(T){
  const el=T.el=document.createElement('section');T.mode='open';T.lay=null;T.askH=0;T.ui={};T.rows=new Map();T.calls=new Map();T.side='';
  el.className='tmg ttg';el.setAttribute('aria-label','Team in '+baseName(T.cwd));
  el.innerHTML=`<div class="tm-bar"><div class="lights"><button class="l-close" data-g="close" aria-label="Close the team" data-tip="Close the team">×</button><button class="l-min" data-g="min" aria-label="Minimize the team" data-tip="Minimize the team">−</button><button class="l-max" data-g="fill" aria-label="Fill the board with the team" data-tip="Fill the board with the team, again to restore">+</button></div><b>Team</b><span class="tt-goal"></span><span class="tm-num" role="status"></span><div class="tm-acts"></div></div><div class="tt-calls" role="group" aria-label="What waits for you" hidden></div><span class="tt-say" role="status"></span><nav class="tt-tree" aria-label="Agents"><ul></ul></nav><div class="tm-read" tabindex="0"></div>`+RZ_DIRS.map(d=>`<div class="wrz" data-d="${d}" aria-hidden="true"></div>`).join('');
  const goal=el.querySelector('.tt-goal');goal.textContent=goal.dataset.tip=T.goal;
  el.addEventListener('click',ttClick);
  /* keys: agent.send app.escape */
  el.addEventListener('keydown',e=>{
    /* a key that is held down presses once: the button that has the keys after that is another one */
    if(e.repeat&&e.key==='Enter'&&e.target.closest('button'))e.preventDefault();
    const f=e.target.closest('.tt-own');if(!f)return;e.stopPropagation();if(e.key==='Enter'&&!e.isComposing&&!e.repeat)ttSendOwn(e,f);else if(e.key==='Escape'){e.preventDefault();ttField(f.closest('.tt-ask'),false);}});
  teamGrip(T,el);}
function ttClick(e){
  const T=TT,b=e.target.closest('[data-g]');if(!T||!b)return;const g=b.dataset.g,call=b.closest('.tt-ask'),c=call&&T.calls.get(call.dataset.q)?.c,pop=!!b.closest('.tt-pop');
  if(pop&&!ttPopTakes(e))return;
  if(g==='row')ttPick(b.dataset.id,b.dataset.id===T.at);
  /* never waits for what it gives: that can take as long as a command that still runs */
  else if(g==='close')ttAskClose(e.isTrusted===true);
  else if(g==='stop')ttAskStop(null,e.isTrusted===true);
  /* the two have one place in the bar: neither takes the second half of a double click. Resume is the user's own click (ttGoOn) */
  else if(g==='pause'){if(!(e.detail>1))ttPause();}else if(g==='go')ttGoOn(e);
  else if(g==='min')teamMode('min');else if(g==='fill')teamMode(T.mode==='fill'?'open':'fill');else if(g==='fold')teamMode(T.mode==='fold'?'open':'fold');
  else if(g==='diff')openShip(T.cwd);
  /* a push is the user's own click on this button, and not one that was on its way to what was there before */
  else if(g==='push'||g==='nopush'){if(e.isTrusted===true&&!(e.detail>1)&&(pop||Date.now()-T.readAt>=TT_TWICE))ttPush(g==='push');}
  /* only opens the popup. The other two are in it */
  else if(g==='next'){if(!(e.detail>1))ttPopOpen(e.isTrusted===true);}else if(g==='stay')ttPopStay();else if(g==='nextsend')ttPopSend(e);
  else if(g==='putin'){if(!(e.detail>1)&&Date.now()-T.readAt>=TT_TWICE)ttPutNow(e);}
  else if(!c)return;
  /* with what the user wrote beside it. An agent's own program takes one of the two */
  else if(g==='tta'){const f=call.querySelector('.tt-field');ttAnswer(e,c.id,{pick:+b.dataset.i,text:f&&!f.hidden&&c.kind!=='program'?f.querySelector('input').value:''});}
  else if(g==='ttsend')ttSendOwn(e,call.querySelector('.tt-own'));
  else if(g==='own')ttField(call,true);
  else if(g==='mock'){const p=[T.cwd,...c.open.split('/')].join(FS.sep);svMockOpen(T.cwd,svMockRoot(p),p).catch(()=>{});}
  else if(g==='goto'){if(c.kind==='push'){if(T.mode==='fold')teamMode('open');ttPick('end');if(ttPopOn(T))ttPopShip(T,true);else ttToShip(T.el.querySelector('.tm-read'));}else{const t=ttAgentOf(c.agent)?.t;if(t)ttLook(t,true);}}}
/* "Look at it": the question about the push, under the result. Its buttons move, so they take no click at once */
function ttToShip(el){const h=el.querySelectorAll('h3');TT.readAt=Date.now();if(h.length>1)el.scrollTop=h[h.length-1].offsetTop-12;el.focus({preventScroll:true});}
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

/* the rows and the questions of this moment, and the row that shows after them */
const ttSee=T=>({rows:TMR.flat(TMR.tree(T,!ttWideOn(T))),asks:TMR.asks(T)});
/* keys: whether the window gets the keys (the second click on its row), or the popup that lies over it */
function ttPick(id,keys){
  const T=TT;T.ui=TMR.click(T.ui,id,ttSee(T));ttNow();const t=ttAgentOf(T.side)?.t;if(keys&&t&&!ttPopKeys(t))t.term?.focus();}
/* window t of a member is wanted: from its button in a card, a notification, or the bar */
function ttLook(t,keys){
  const T=TT,a=ttOf(t);if(!T?.el||!a)return;if(T.mode==='fold'||T.mode==='min')teamMode('open');
  const r=ttSee(T).rows.find(r=>r.agent===a.id);if(r)ttPick(r.id);teamRaise();if(!t.mz)ping(t);if(keys&&!ttPopKeys(t))t.term?.focus();}
/* the keyboard came through the bar of windows: to the field of the popup at the end, never to a button of it (a second Enter would
   press that), or the chosen row. row: to that also under the popup, which takes no keys by itself */
function ttKeys(row){const T=TT;if(row!==true&&ttPopKeys())return;(T?.rows.get(T.at)?.b||T?.el?.querySelector('.ag:not(:disabled)')||T?.el?.querySelector('.tm-acts button'))?.focus({preventScroll:true});}

/* ---- the places in the group: lead, the orchestrator's (null while it is a row), tree, and side, the chosen one's ---- */
function ttBoxes(T,r){
  const G=TM_GAP,P=TT_PAD,y=ttBar(T),W=r.w-2*P,H=Math.max(60,r.h-y-P),all=[P,y,W,H];
  if(ttAlone(T))return{lead:all,tree:all,side:all,alone:true};
  if(r.w<TT_WIDE){const w=Math.round(clamp(230,W*.42,380));return{lead:null,tree:[P,y,w,H],side:[P+w+G,y,W-w-G,H]};}
  /* 1 to 1.25 to 1.35, and never under 270, 380 and 320 */
  const u=(W-2*G)/3.6,a=Math.round(Math.max(270,u)),b=Math.round(Math.max(380,Math.min(u*1.25,W-2*G-a-320)));
  return{lead:[P,y,a,H],tree:[P+a+G,y,b,H],side:[P+a+b+2*G,y,W-a-b-2*G,H]};}
/* the frame, and everything in its place. A hidden window gets its size when it comes back */
function ttFit(){
  const T=TT;if(!T?.el)return;const el=T.el,q=s=>el.querySelector(s),calls=q('.tt-calls');let r=teamRect();
  el.hidden=T.mode==='min';if(T.mode==='min'){T.askW='';T.drawn=null;ttPopFit(r);drawLinks();return;}
  el.style.width=r.w+'px';
  /* how high the list of questions is, and where its buttons are, depend on the size of the group and of the text: read only when
     one of them, or the list, changed. It takes less than half of the group, and leaves the tree its place */
  const full=T.mode==='fold'?(LAY.mode&&T.lay||T.rect).h:r.h,size=[r.w,full,SET.size].join();
  if(T.askW!==size){
    T.askW=size;calls.style.maxHeight=Math.max(60,Math.min(Math.round(full*.45),full-TT_BAR-2*TT_PAD-TT_LEAST))+'px';T.askH=calls.hidden?0:calls.offsetHeight+TT_PAD;r=teamRect();
    for(const x of T.calls.values()){const b=x.el.querySelector('.tt-acts');x.at=[b.offsetLeft,b.offsetTop].join();}
    if(T.askTop!=null&&T.askTop!==calls.scrollTop)T.drawn=null;T.askTop=null;}
  T.drawn=TMR.fresh(T.drawn,(T.list||[]).map(c=>{const x=T.calls.get(c.id);return[c.id,[x.sig,x.at,r.x,r.y].join('|')];}),Date.now());
  const b=ttBoxes(T,r),wide=r.w>=TT_WIDE;for(const [k,on] of [['fold',T.mode==='fold'],['fill',T.mode==='fill'],['alone',!!b.alone],['slim',!wide]])el.classList.toggle(k,on);
  el.style.transform=`translate(${r.x}px,${r.y}px)`;el.style.height=r.h+'px';if(T.wide!==wide){T.wide=wide;ttDraw();}
  ttPopFit(r);if(T.mode==='fold'){drawLinks();return;}
  for(const a of T.agents){const t=a.t;if(!t||t.saved)continue;const [x,y,w,h]=a.role==='orchestrator'&&b.lead||b.side,big=t.w!==w||t.h!==h;if(big||t.x!==r.x+x||t.y!==r.y+y)ttCard(t,true);
    t.stop.forEach(s=>s());t.stop=[];Object.assign(t,{x:r.x+x,y:r.y+y,w,h});
    if(big){t.el.style.width=w+'px';t.el.style.height=h+'px';}place(t);if(big&&!t.mz)t.onFit();}
  for(const [s,k] of [['.tt-tree','tree'],['.tm-read','side']]){const [x,y,w,h]=b[k],c=q(s).style;c.left=x+'px';c.top=y+'px';c.width=w+'px';c.height=h+'px';}
  const at=[r.x+b.side[0],r.y+b.side[1]].join();if(T.readXY!==at){T.readXY=at;T.readAt=Date.now();}
  drawLinks();}
/* the cockpit's card in window t of the team: since when its question is there, and the card in its place (ttAt). Like the
   questions in the list, it takes no answer in the first moment (ckClick) */
function ttCard(t,moved){const k=t.ag?.st==='waiting'?t.ag.askKey||'':'';if(moved||t.ttKey!==k){t.ttKey=k;t.ttAt=Date.now();}}
const ttCardHeld=t=>!!TT&&!!t.tm&&Date.now()-(t.ttAt||0)<TT_TWICE;
/* nothing is drawn while Nova is hidden: what came meanwhile is seen only now */
document.addEventListener('visibilitychange',()=>{const T=TT;if(document.hidden||!T?.el)return;T.drawn=null;T.readAt=Date.now();for(const a of T.agents)if(a.t)ttCard(a.t,true);ttFit();
  if(T.pop){T.popAt=Date.now();ttPopOwn(T);}ttPopDraw();});
/* the windows that show: the chosen one and, where it has its own place, the orchestrator's. The change is at once */
function ttShow(){
  const T=TT;if(!T?.el)return;const up=T.mode==='open'||T.mode==='fill';ttFit();const lead=T.wide||ttAlone(T);
  const on=a=>up&&(a.id===T.side||lead&&a.role==='orchestrator'),l=T.agents.filter(a=>a.t&&!a.t.el.classList.contains('closing'));
  const had=l.some(a=>!on(a)&&a.t===front);
  tmSwap(()=>{
    for(const a of l)if(on(a)&&a.t.mz){ttCard(a.t,true);restore(a.t,true);if(had)bringToFront(a.t);}
    for(const a of l)if(!on(a)&&!a.t.mz){a.t.saved=null;minimize(a.t,true);}});}

/* ---- the draw: only what changed ---- */
function ttNow(){
  const T=TT;if(!T?.el)return;const el=T.el,q=s=>el.querySelector(s),over=ttOver(),put=(e,x)=>{if(e.textContent!==x)e.textContent=x;};
  const calls=TMR.calls(T),wide=ttWideOn(T),tree=TMR.tree(T,!wide),rows=TMR.flat(tree);
  put(q('.tm-num'),TMR.line(T));
  const acts=[T.st==='run'&&!T.starting?T.paused?'go':'pause':'',T.st==='run'?'stop':'',over&&T.put.length?'diff':'',T.mode==='fold'?'open':'fold'].filter(Boolean).join();
  if(T.acts!==acts){T.acts=acts;const b={pause:['pause','Pause'],go:['go','Resume'],stop:['stop','Stop'],diff:['diff','See changes'],open:['fold','Open'],fold:['fold','Fold']},f=document.activeElement,was=q('.tm-acts').contains(f)?f.dataset.g:'';
    q('.tm-acts').innerHTML=acts.split(',').map(k=>`<button class="mini" data-g="${b[k][0]}">${b[k][1]}</button>`).join('');
    /* the keys stay on the same button, or on the one that took its place */
    if(was)(q(`.tm-acts [data-g=${{pause:'go',go:'pause'}[was]||was}]`)||q('.tm-acts').lastChild).focus({preventScroll:true});}
  const need=calls.length>0,met=TMR.won(T)&&!need;el.classList.toggle('need',need);el.classList.toggle('met',met);
  if(ttCallsDraw(T,calls))T.askW='';
  /* a push to say yes to comes to the front once */
  if(T.ship?.st==='ask'&&T.shipOn!==T.ship){T.shipOn=T.ship;T.ui={...T.ui,pick:'',hand:false};}
  const now=ttAgentOf(T.side)?.t,f=document.activeElement,typing=!!f?.closest?.('.tt-own')&&el.contains(f)||!!now&&now.el.contains(f)&&Date.now()-(now.tmKeyAt||0)<TT_TYPED;
  T.ui=TMR.choose(T.ui,{rows,asks:TMR.asks(T),typing,over});T.at=T.ui.pick||(over?'end':'');
  const it=rows.find(r=>r.id===T.at),side=it?.open?it.agent:'';T.side=side;
  ttRows(T,q('.tt-tree>ul'),tree,new Set(rows.map(r=>r.id)));
  ttShow();ttAside(T,!side);
  for(const a of T.agents){const t=a.t;if(!t)continue;const c=t.el.classList,ab=t.el.querySelector('.tt-ab'),x=TMR.about(T,a);
    if(ab&&ab.textContent!==x)ab.textContent=ab.dataset.tip=x;c.toggle('tt-at',a.id===side);c.toggle('tm-need',a.waits==='user'||calls.some(k=>k.kind==='look'&&k.agent===a.id));
    const s=t.el.querySelector('.tt-stop');if(s)s.hidden=T.st!=='run';
    /* the cockpit's strip in it says the same */
    const g=t.kind==='agent'&&ttWord(t),w=g?g.w+g.st+g.q:'';if((t.ttW||'')!==w){t.ttW=w;ckPaint();}}
  const sb=strip.querySelector('.tm-sb');if(sb){put(sb.lastChild,TMR.brief(T));sb.classList.toggle('waiting',need);}
  T.demoMark?.();ttPopDraw();}
/* the rows, each in its place under the one that opened it. A row that stays is never made again, so it keeps the keys */
function ttRows(T,ul,list,ids){
  if(ids)for(const [id,x] of T.rows)if(!ids.has(id)){x.li.remove();T.rows.delete(id);}
  list.forEach((r,i)=>{
    let x=T.rows.get(r.id);
    if(!x){const li=document.createElement('li');li.innerHTML='<button class="ag" data-g="row"><span class="mk"></span><b></b><span class="st"></span><small></small><span class="trk" role="img"><s></s><s></s><s></s><s></s><s></s></span></button><ul></ul>';
      T.rows.set(r.id,x={li,b:li.firstChild,ul:li.lastChild,sig:''});x.b.dataset.id=r.id;}
    if(ul.children[i]!==x.li)ul.insertBefore(x.li,ul.children[i]||null);
    const on=r.id===T.at,sig=TMR.sig(r,on);
    if(x.sig!==sig){x.sig=sig;const b=x.b,a=ttAgentOf(r.agent),[mk,n,st,sm,trk]=b.children;
      b.disabled=!a&&r.dim;b.setAttribute('aria-pressed',String(on));b.className='ag'+(r.user?' wait':'')+(r.dim?' q':'');
      b.style.setProperty('--c',a?aiOf(T.who[a.role]).c:r.at===5||r.id==='end'&&TMR.won(T)?'var(--green)':'var(--i140)');
      mk.classList.toggle('live',r.busy);n.textContent=r.name;st.textContent=r.step;sm.textContent=r.small;sm.hidden=!r.small;
      trk.hidden=r.at==null;if(r.at!=null){trk.setAttribute('aria-label','Step '+r.at+' of 5');[...trk.children].forEach((s,i)=>s.className=i<r.at-1||r.at===5?'d':i===r.at-1?'n':'');}}
    x.ul.hidden=!r.kids.length;ttRows(T,x.ul,r.kids);});}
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
  /* the keys were in one that is gone: they go to the chosen row, not to the next question */
  if(had&&!box.contains(document.activeElement))requestAnimationFrame(()=>ttKeys(true));
  /* told once, for who does not see it */
  if(news){T.askTop=top;const c=list.at(-1),say=T.el.querySelector('.tt-say');say.textContent=c?c.title+' '+c.text:'';}
  return news;}
/* makes elements in el: their words are set as text only */
const ttAdd=el=>(tag,cls,x)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(x!=null)e.textContent=x;el.append(e);return e;};
/* the text beside the tree: the result, or a row whose window is not there. The words are the agents': set as text only */
function ttAside(T,on){
  const el=T.el.querySelector('.tm-read');on=on&&!ttAlone(T);if(on&&!el.classList.contains('on'))T.readAt=Date.now();el.classList.toggle('on',on);el.inert=!on;if(!on)return;
  /* a push to say yes to comes under the result, which stays there to read before and after the answer */
  const S=T.ship&&T.ship.st!=='wait'&&!T.ui.pick?T.ship:null,x=T.ui.pick?TMR.detail(T,T.ui.pick):ttOver()?TMR.finished(T):null;
  const text=JSON.stringify(x),key=text+(S?'ship'+S.st+S.n:'');if(T.read===key)return;const top=x&&T.readX===text?el.scrollTop:0;T.read=key;T.readX=text;T.readAt=Date.now();const had=el.contains(document.activeElement);el.replaceChildren();
  const add=ttAdd(el);
  if(x){add('h3','',x.title);if(x.step)add('p','dim',x.step);if(x.text)add('p','',x.text);
    for(const p of x.parts){if(p.head)add('b','',p.head);for(const l of p.l)add('p',p.head?'dim':'',l);}
    if(TMR.won(T)&&!T.ui.pick)add('div','tm-b').innerHTML='<button class="mini pri" data-g="next">What is next?</button>';
    if(!T.ui.pick&&T.how==='keep'&&ttLoose(T))add('div','tm-b').innerHTML='<button class="mini pri" data-g="putin">Put it in the project</button>';}
  if(S)teamShipSay(add,S);
  el.scrollTop=top;if(had)el.focus({preventScroll:true});}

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
  /* the state in each window's bar is the one in the tree */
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
