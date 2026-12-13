/* ==================== the Fleet Deck's drawer: one project, one folder level at a time ====================
   deckStep shows a folder level of a project in #tree (renderDir, the 400-row cap, patchDir keep working on it): the
   stage slides only between the deck and the drawer, a step inside the drawer changes the rows in place with a 140 ms
   fade. Back goes up a level, then to the cards; Forward steps back into the folder last stepped out of (cleared by a new
   step in, Q16). The mouse's back and forward buttons never navigate Helm's page: one capture listener cancels them
   everywhere and acts as Back and Forward only over the sidebar, and a same-URL history entry catches the browser's own
   back (a swipe, Alt+Left outside the sidebar). A click within DECK_NAV_GUARD_MS of a step, or the second click of a
   double-click, does nothing, so a fast double-click never opens what slid under the pointer. Selection is per level. */
const DECK_NAV_GUARD_MS=300,DECK_SPRING_MS=600,DECK_FADE_MS=140,DECK_STRIP_MAX=12,DECK_SLIDE_MS=340;
const deckGuarded=()=>Date.now()-DECK.guard<DECK_NAV_GUARD_MS;
const deckRel=(top,p)=>FS.norm(p)===FS.norm(top)?'':p.slice(top.replace(/[\\/]+$/,'').length+1);
const deckDepthOf=sub=>sub?sub.split(FS.sep).length:0;
/* the drawer at top's folder sub (relative, '' for the project's root). how: click, key, reveal, drag, follow, back, fwd, restore */
async function deckStep(top,sub,how='click'){
  if(!DECK.on||!top)return;
  sub=String(sub||'').split(/[\\/]+/).filter(Boolean).join(FS.sep);
  const tree=$('#tree'),slide=DECK.view!=='drawer',had=sideFull.contains(document.activeElement)&&document.activeElement!==document.body;
  if(how==='restore'){try{await FS.list(sub?top+FS.sep+sub:top);}catch{sub='';}}
  if(how!=='back'&&how!=='fwd'&&how!=='restore')DECK.fwd=[];
  if(how!=='restore')DECK.restored=true;
  DECK.top=top;DECK.sub=sub;DECK.guard=Date.now();DECK.seq=(DECK.seq||0)+1;const my=DECK.seq;
  clearTimeout(DECK.clearT);deckPing(null);selectRow(null);
  const lv=deckLevelPath();tree.dataset.dir=FS.norm(lv);
  deckCrumbPaint();deckStripPaint();
  if(slide)deckViewSet('drawer',how==='restore');
  await renderDir(lv,tree);
  if(my!==DECK.seq)return;
  if(!slide&&how!=='restore'&&!RM.matches)tree.animate([{opacity:0},{opacity:1}],{duration:DECK_FADE_MS,easing:'ease'});
  if(had&&!sideFull.contains(document.activeElement))(tree.querySelector('.row')||tree).focus({preventScroll:true});
  watchSoon();sideSave();
  log.info('deck','step',{op:how==='back'?'back':how==='fwd'?'forward':'step',depth:deckDepthOf(sub)});
}
/* into a folder of the drawer's project (a row's path) */
function deckStepInto(p,how){const top=DECK.top;if(!top||!within(p,top))return;return deckStep(top,deckRel(top,p),how);}
/* the cards again: the drawer slides out and its rows go once it has */
function deckToDeck(){
  const top=DECK.top,tree=$('#tree'),had=sideFull.contains(document.activeElement)&&document.activeElement!==document.body;
  DECK.guard=Date.now();DECK.seq=(DECK.seq||0)+1;selectRow(null);deckViewSet('deck');DECK.top=null;DECK.sub='';
  const c=deckCard(top);if(c){c.scrollIntoView({block:'nearest'});if(had)c.focus({preventScroll:true});}
  clearTimeout(DECK.clearT);DECK.clearT=setTimeout(()=>{if(DECK.view==='deck'){tree.innerHTML='';delete tree.dataset.dir;}},DECK_SLIDE_MS+40);
  watchSoon();sideSave();
}
/* Back: up a folder, then to the cards; false when the cards show already */
function deckBack(){
  if(!DECK.on||DECK.view!=='drawer'||!DECK.top)return false;
  DECK.fwd.push({top:DECK.top,sub:DECK.sub});if(DECK.fwd.length>40)DECK.fwd.shift();
  if(DECK.sub){const parts=DECK.sub.split(FS.sep);parts.pop();deckStep(DECK.top,parts.join(FS.sep),'back');}
  else{deckToDeck();log.info('deck','back',{op:'back',depth:-1});}
  return true;
}
/* Forward: into the folder last stepped out of; false when there is none */
function deckForward(){
  if(!DECK.on)return false;const f=DECK.fwd.pop();if(!f)return false;
  if(!deckTopOf(f.top)){DECK.fwd=[];return false;}
  deckStep(f.top,f.sub,'fwd');return true;
}
function deckCrumbPaint(){
  const E=DECK.el;if(!E||!DECK.top)return;const b=E.vDrawer.querySelector('.back-btn'),c=E.vDrawer.querySelector('.crumb-path'),parts=DECK.sub?DECK.sub.split(FS.sep):[];
  b.textContent=parts.length?'← Up':'← Fleet';
  const to=parts.length?'Up to '+(parts.length>1?parts.at(-2):baseName(DECK.top)):'Back to the projects';b.setAttribute('aria-label',to);b.title=to+' (Backspace)';
  c.innerHTML='<bdi>'+[baseName(DECK.top),...parts].map((n,i)=>`<span class="crumb-seg" data-i="${i}">${esc(n)}</span>`).join('<span class="crumb-sep">/</span>')+'</bdi>';
  c.title=deckLevelPath();
}
/* the changed files of the project, at its root only: at most 12 chips, then "+N" for the changes popover */
function deckStripPaint(){
  const s=DECK.el?.vDrawer.querySelector('.chg-strip');if(!s)return;
  const r=DECK.top&&!DECK.sub?REPOS.get(FS.norm(DECK.top)):null;
  const files=r?repoChanges(r).sort((a,b)=>(G_ORDER[a.st]??4)-(G_ORDER[b.st]??4)||NAME_CMP.compare(a.path,b.path)):[];
  if(!files.length){s.hidden=true;s._sig='';return;}
  const sig=files.map(f=>f.st+'\u0001'+f.path).join('|');s.hidden=false;if(s._sig===sig)return;s._sig=sig;
  const L={M:'M',A:'A',D:'D',U:'?'},C={M:'m',A:'a',D:'d',U:'q'},rel=p=>p.slice(r.top.length+1).replace(/\\/g,'/');
  s.innerHTML=`<div class="chg-strip-h"><span>Changed files</span><span>${files.length}</span></div><div class="chg-chips">`
    +files.slice(0,DECK_STRIP_MAX).map(f=>`<button type="button" class="chg-file-chip" data-path="${esc(f.path)}" title="${esc(rel(f.path))}"><span class="n">${esc(baseName(f.path))}</span><span class="st st-${C[f.st]||'m'}">${L[f.st]||esc(f.st)}</span></button>`).join('')
    +(files.length>DECK_STRIP_MAX?`<button type="button" class="chg-file-chip chg-more" data-top="${esc(r.top)}" title="All ${files.length} changed files">+${files.length-DECK_STRIP_MAX}</button>`:'')+'</div>';
}
/* the drawer's own controls (deckBuild calls it once, when the deck is first built) */
function deckDrawerWire(){
  const dr=DECK.el.vDrawer;
  /* keys: side.back */
  dr.querySelector('.back-btn').addEventListener('click',()=>HK_RUN['side.back']());
  dr.querySelector('.crumb-path').addEventListener('click',e=>{const s=e.target.closest('.crumb-seg');if(!s||!DECK.top)return;
    const i=+s.dataset.i,parts=DECK.sub?DECK.sub.split(FS.sep):[];if(i>=parts.length)return;deckStep(DECK.top,parts.slice(0,i).join(FS.sep),'click');});
  /* a chip peeks the file on its Diff tab after a beat, a double-click pins it; "+N" opens the changes popover */
  /* keys: file.peek file.window */
  let chipT=0;
  dr.querySelector('.chg-strip').addEventListener('click',e=>{const c=e.target.closest('.chg-file-chip');if(!c)return;
    if(c.classList.contains('chg-more')){hideGit();showGit(c);return;}
    if(e.detail>1)return;clearTimeout(chipT);const p=c.dataset.path;chipT=setTimeout(()=>{if(c.isConnected)openPeek(p,{tab:'Diff'});},220);});
  dr.querySelector('.chg-strip').addEventListener('dblclick',e=>{const c=e.target.closest('.chg-file-chip:not(.chg-more)');if(!c)return;clearTimeout(chipT);
    const p=c.dataset.path;if(peek&&peek.path===p)closePeek(true);openFileTile(p);});
}
/* Backspace or Alt+Left with the keys in the sidebar is Back, Alt+Right Forward (never in a field: a rename keeps its Backspace) */
/* keys: side.back side.forward */
sideFull.addEventListener('keydown',e=>{
  if(!DECK.on||dialogOpen||renaming||menu||e.ctrlKey||e.metaKey||e.target.matches?.('input,textarea,select,[contenteditable]'))return;
  if((e.key==='Backspace'&&!e.altKey&&!e.shiftKey)||(e.altKey&&!e.shiftKey&&e.key==='ArrowLeft')){e.preventDefault();e.stopPropagation();HK_RUN['side.back']();}
  else if(e.altKey&&!e.shiftKey&&e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();HK_RUN['side.forward']();}
});
/* The mouse's back (3) and forward (4) buttons: cancelled everywhere, so Helm's page never goes back; over the sidebar or
   the rail peek they are the sidebar's Back and Forward */
/* keys: side.back side.forward */
{
  const nav=e=>{if(e.button!==3&&e.button!==4)return;e.preventDefault();
    if(e.type==='pointerup'&&e.target.closest?.('#side,#rpeek')){DECK.navAt=Date.now();HK_RUN[e.button===3?'side.back':'side.forward']();}};
  for(const t of ['pointerdown','pointerup','mousedown','mouseup','auxclick'])document.addEventListener(t,nav,true);
  /* the browser's own back (a touchpad swipe, the BrowserBack key) lands on this same-page entry and is put back */
  let over=false;for(const el of [sideEl,rpeekEl]){el.addEventListener('pointerenter',()=>{over=true;});el.addEventListener('pointerleave',()=>{over=false;});}
  try{if(!history.state?.helm)history.pushState({helm:1},'');}catch{}
  addEventListener('popstate',()=>{try{history.pushState({helm:1},'');}catch{}
    if(over&&Date.now()-(DECK.navAt||0)>500)HK_RUN['side.back']();});
}
/* spring-loaded folders: a drag resting 600 ms on a folder row steps into it, on the crumb's back button steps out */
{
  let at=null,t=0;const clear=()=>{clearTimeout(t);t=0;at=null;};
  sideFull.addEventListener('dragover',e=>{
    if(!DECK.on||!sideDrag||DECK.view!=='drawer'){if(at)clear();return;}
    const row=e.target.closest?.('#tree .row.dir'),back=e.target.closest?.('#view-drawer .back-btn'),el=row||back;
    if(el===at)return;clear();if(!el)return;at=el;
    t=setTimeout(()=>{t=0;at=null;if(!sideDrag||!el.isConnected)return;if(back)deckBack();else deckStepInto(row.dataset.path,'drag');},DECK_SPRING_MS);},true);
  sideFull.addEventListener('dragleave',e=>{if(!sideFull.contains(e.relatedTarget))clear();});
  for(const ev of ['dragend','drop'])document.addEventListener(ev,clear,true);
}
