/* ==================== the Fleet Deck's drawer: one project, its folders open in place (round 84) ====================
   deckStep shows a project's root in #tree (renderDir, the 400-row cap, patchDir keep working on it), opens again the
   folders that were open there (DECK.open, kept across restarts) and, with sub, opens the way to that folder. The stage
   slides between the deck and the drawer; going from one project to another changes the rows with a 140 ms fade. Back goes
   to the cards; Forward into the project last left. The mouse's back and forward buttons never navigate Nova's page: one
   capture listener cancels them everywhere and acts as Back and Forward only over the sidebar, and a same-URL history entry
   catches the browser's own back (a swipe, Alt+Left outside the sidebar). A click within DECK_NAV_GUARD_MS of a step, or
   the second click of a double-click, does nothing, so a fast double-click never opens what slid under the pointer. */
const DECK_NAV_GUARD_MS=300,DECK_SPRING_MS=600,DECK_FADE_MS=140,DECK_STRIP_MAX=12,DECK_SLIDE_MS=340;
const deckGuarded=()=>Date.now()-DECK.guard<DECK_NAV_GUARD_MS;
const deckRel=(top,p)=>FS.norm(p)===FS.norm(top)?'':p.slice(top.replace(/[\\/]+$/,'').length+1);
const deckDepthOf=sub=>sub?sub.split(FS.sep).length:0;
const DECK_OPEN_MAX=60,DECK_OPEN_TOPS=40;
/* the folders open in the drawer's project (in sight, relative to it), kept for the next time it shows */
function deckOpenSave(){
  const t=$('#tree');if(!DECK?.on||DECK.view!=='drawer'||!DECK.top||DECK.opening||t.dataset.dir!==FS.norm(DECK.top))return;
  const k=FS.norm(DECK.top),rs=[...t.querySelectorAll('.row.dir.open')].filter(r=>!r.closest('ul[hidden]')).slice(0,DECK_OPEN_MAX).map(r=>deckRel(DECK.top,r.dataset.path));
  /* the project used last goes to the end; the oldest go first */
  DECK.open.delete(k);if(rs.length)DECK.open.set(k,rs);while(DECK.open.size>DECK_OPEN_TOPS)DECK.open.delete(DECK.open.keys().next().value);
  sideSave();
}
/* the folders open last time, a depth at a time (a parent lists its folders first); one that is gone is left out */
async function deckOpenAgain(top,my){
  const rels=(DECK.open.get(FS.norm(top))||[]).slice(),by=new Map();for(const r of rels){const d=deckDepthOf(r);if(!by.has(d))by.set(d,[]);by.get(d).push(r);}
  for(const d of [...by.keys()].sort((a,b)=>a-b)){
    await Promise.all(by.get(d).map(r=>rowFor(top+FS.sep+r)?._open?.(true)));if(my!==DECK.seq)return;}
}
/* opens the way to top's folder sub, sub too: its row, or null when it does not show */
async function deckOpenTo(top,sub,quiet){
  let p=top,row=null;const my=DECK.seq;
  for(const s of sub.split(FS.sep).filter(Boolean)){p+=FS.sep+s;row=rowFor(p);if(!row?.classList.contains('dir'))return null;await row._open?.(quiet);if(my!==DECK.seq)return null;}
  return row;
}
const deckAt=top=>DECK.view==='drawer'&&!!DECK.top&&FS.norm(DECK.top)===FS.norm(top)&&$('#tree').dataset.dir===FS.norm(top);
/* the drawer at project top, with its folder sub open and in view (relative, '' for none). how: click, reveal, follow, fwd, restore */
async function deckStep(top,sub,how='click'){
  if(!DECK.on||!top)return;
  sub=String(sub||'').split(/[\\/]+/).filter(Boolean).join(FS.sep);
  const tree=$('#tree'),same=deckAt(top),slide=DECK.view!=='drawer',had=sideFull.contains(document.activeElement)&&document.activeElement!==document.body;
  if(how!=='fwd'&&how!=='restore')DECK.fwd=[];
  if(how!=='restore')DECK.restored=true;
  if(!same){
    DECK.top=top;DECK.guard=Date.now();DECK.seq=(DECK.seq||0)+1;const my=DECK.seq;
    clearTimeout(DECK.clearT);deckPing(null);selectRow(null);tree.dataset.dir=FS.norm(top);
    deckCrumbPaint();deckStripPaint();
    if(slide)deckViewSet('drawer',how==='restore');
    DECK.opening=my;
    try{await renderDir(top,tree);if(my!==DECK.seq)return;tree.scrollTop=0;await deckOpenAgain(top,my);}
    finally{if(DECK.opening===my)DECK.opening=0;}
    if(my!==DECK.seq)return;
    if(!slide&&how!=='restore'&&!RM.matches)tree.animate([{opacity:0},{opacity:1}],{duration:DECK_FADE_MS,easing:'ease'});
  }
  if(sub){const my=DECK.seq,row=await deckOpenTo(top,sub,true);if(my!==DECK.seq)return;
    /* the folder and what is in it: from the top when it does not fit under where it is */
    if(row){const li=row.parentElement;li.scrollIntoView({block:li.getBoundingClientRect().bottom>tree.getBoundingClientRect().bottom?'start':'nearest'});}}
  if(had&&!sideFull.contains(document.activeElement))(tree.querySelector('.row')||tree).focus({preventScroll:true});
  watchSoon();sideSave();
  log.info('deck','step',{op:how==='fwd'?'forward':'step',depth:deckDepthOf(sub)});
}
/* the cards again: the drawer slides out and its rows go once it has */
function deckToDeck(){
  const top=DECK.top,tree=$('#tree'),had=sideFull.contains(document.activeElement)&&document.activeElement!==document.body;
  DECK.guard=Date.now();DECK.seq=(DECK.seq||0)+1;selectRow(null);deckViewSet('deck');DECK.top=null;
  const c=deckCard(top);if(c){c.scrollIntoView({block:'nearest'});if(had)c.focus({preventScroll:true});}
  clearTimeout(DECK.clearT);DECK.clearT=setTimeout(()=>{if(DECK.view==='deck'){tree.innerHTML='';delete tree.dataset.dir;}},DECK_SLIDE_MS+40);
  watchSoon();sideSave();
}
/* Back: to the cards; false when they show already */
function deckBack(){
  if(!DECK.on||DECK.view!=='drawer'||!DECK.top)return false;
  DECK.fwd=[{top:DECK.top}];deckToDeck();log.info('deck','back',{op:'back',depth:-1});
  return true;
}
/* Forward: into the project last left; false when there is none */
function deckForward(){
  if(!DECK.on)return false;const f=DECK.fwd.pop();if(!f)return false;
  if(!deckTopOf(f.top)){DECK.fwd=[];return false;}
  deckStep(f.top,'','fwd');return true;
}
function deckCrumbPaint(){
  const E=DECK.el;if(!E||!DECK.top)return;const b=E.vDrawer.querySelector('.back-btn'),c=E.vDrawer.querySelector('.crumb-path'),to='Back to the projects';
  b.textContent='← Fleet';b.setAttribute('aria-label',to);b.dataset.tip=to+' (Backspace)';
  c.innerHTML='<bdi>'+esc(baseName(DECK.top))+'</bdi>';c.dataset.tip=DECK.top;
}
/* the changed files of the project, in two boxes (the user, 2026-12-14): Changed files (edited,
   added, deleted) and New files (untracked, never committed); each box shows only with files in it, at most 12 chips,
   then "+N" for the changes popover */
function deckStripPaint(){
  const s=DECK.el?.vDrawer.querySelector('.chg-strip');if(!s)return;
  const r=DECK.top?REPOS.get(FS.norm(DECK.top)):null;
  const files=r?repoChanges(r).sort((a,b)=>(G_ORDER[a.st]??4)-(G_ORDER[b.st]??4)||NAME_CMP.compare(a.path,b.path)):[];
  if(!files.length){s.hidden=true;s._sig='';return;}
  const sig=files.map(f=>f.st+'\u0001'+f.path).join('|');s.hidden=false;if(s._sig===sig)return;s._sig=sig;
  const L={M:'M',A:'A',D:'D',U:'?'},C={M:'m',A:'a',D:'d',U:'q'},rel=p=>p.slice(r.top.length+1).replace(/\\/g,'/');
  const box=(cls,title,fs)=>!fs.length?'':`<div class="chg-sec ${cls}"><div class="chg-strip-h"><span>${title}</span><span>${fs.length}</span></div><div class="chg-chips">`
    +fs.slice(0,DECK_STRIP_MAX).map(f=>`<button type="button" class="chg-file-chip" data-path="${esc(f.path)}" data-tip="${esc(rel(f.path))}"><span class="n">${esc(baseName(f.path))}</span><span class="st st-${C[f.st]||'m'}">${L[f.st]||esc(f.st)}</span></button>`).join('')
    +(fs.length>DECK_STRIP_MAX?`<button type="button" class="chg-file-chip chg-more" data-top="${esc(r.top)}" data-tip="All ${files.length} changed files">+${fs.length-DECK_STRIP_MAX}</button>`:'')+'</div></div>';
  s.innerHTML=box('chg','Changed files',files.filter(f=>f.st!=='U'))+box('new','New files',files.filter(f=>f.st==='U'));
}
/* the drawer's own controls (deckBuild calls it once, when the deck is first built) */
function deckDrawerWire(){
  const dr=DECK.el.vDrawer;
  /* keys: side.back */
  dr.querySelector('.back-btn').addEventListener('click',()=>HK_RUN['side.back']());
  /* a chip peeks the file on its Diff tab after a beat, a double-click pins it; "+N" opens the changes popover; never
     within the step guard (a fast double-click on a card must not open the chip that slid under the pointer) */
  /* keys: file.peek file.window */
  let chipT=0;
  dr.querySelector('.chg-strip').addEventListener('click',e=>{const c=e.target.closest('.chg-file-chip');if(!c)return;
    if(c.classList.contains('chg-more')){if(!deckGuarded()){hideGit();showGit(c);}return;}
    if(e.detail>1||deckGuarded())return;clearTimeout(chipT);const p=c.dataset.path;chipT=setTimeout(()=>{if(c.isConnected)openPeek(p,{tab:'Diff'});},220);});
  /* a folder the filter found deeper in a project: the drawer opens it and the search is over */
  DECK.el.list.addEventListener('click',e=>{const b=e.target.closest('.tf-row');if(!b)return;const top=b.dataset.top,p=b.dataset.path;treeSearch(false);deckStep(top,deckRel(top,p),'reveal');});
  dr.querySelector('.chg-strip').addEventListener('dblclick',e=>{const c=e.target.closest('.chg-file-chip:not(.chg-more)');if(!c||deckGuarded())return;clearTimeout(chipT);
    const p=c.dataset.path;if(peek&&peek.path===p)closePeek(true);openFileTile(p);});
}
/* Backspace or Alt+Left with the keys in the sidebar is Back, Alt+Right Forward (never in a field: a rename keeps its Backspace) */
/* keys: side.back side.forward */
sideFull.addEventListener('keydown',e=>{
  if(!DECK.on||dialogOpen||renaming||menu||e.ctrlKey||e.metaKey||e.target.matches?.('input,textarea,select,[contenteditable]'))return;
  if((e.key==='Backspace'&&!e.altKey&&!e.shiftKey)||(e.altKey&&!e.shiftKey&&e.key==='ArrowLeft')){e.preventDefault();e.stopPropagation();HK_RUN['side.back']();}
  else if(e.altKey&&!e.shiftKey&&e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();HK_RUN['side.forward']();}
});
/* The mouse's back (3) and forward (4) buttons: cancelled everywhere, so Nova's page never goes back; over the sidebar or
   the rail peek they are the sidebar's Back and Forward */
/* keys: side.back side.forward */
{
  const nav=e=>{if(e.button!==3&&e.button!==4)return;e.preventDefault();
    if(e.type==='pointerup'&&e.target.closest?.('#side,#rpeek')){DECK.navAt=Date.now();HK_RUN[e.button===3?'side.back':'side.forward']();}};
  for(const t of ['pointerdown','pointerup','mousedown','mouseup','auxclick'])document.addEventListener(t,nav,true);
  /* the browser's own back (a touchpad swipe, the BrowserBack key) lands on this same-page entry and is put back */
  let over=false;for(const el of [sideEl,rpeekEl]){el.addEventListener('pointerenter',()=>{over=true;});el.addEventListener('pointerleave',()=>{over=false;});}
  try{if(!history.state?.nova)history.pushState({nova:1},'');}catch{}
  addEventListener('popstate',()=>{try{history.pushState({nova:1},'');}catch{}
    if(over&&Date.now()-(DECK.navAt||0)>500)HK_RUN['side.back']();});
}
/* spring-loaded folders: a drag resting 600 ms on a folder row opens it, on the crumb's back button goes to the cards */
{
  let at=null,t=0;const clear=()=>{clearTimeout(t);t=0;at=null;};
  sideFull.addEventListener('dragover',e=>{
    if(!DECK.on||!sideDrag||DECK.view!=='drawer'){if(at)clear();return;}
    const row=e.target.closest?.('#tree .row.dir'),back=e.target.closest?.('#view-drawer .back-btn'),el=row||back;
    if(el===at)return;clear();if(!el)return;at=el;
    t=setTimeout(()=>{t=0;at=null;if(!sideDrag||!el.isConnected)return;if(back)deckBack();else row._open?.();},DECK_SPRING_MS);},true);
  sideFull.addEventListener('dragleave',e=>{if(!sideFull.contains(e.relatedTarget))clear();});
  for(const ev of ['dragend','drop'])document.addEventListener(ev,clear,true);
}
/* ---- what reaches into the sidebar (Show in sidebar, follow, a project from a popover or the rail, renames) ---- */
/* the drawer at p's project with the folders down to p open and p's row selected; a project itself is its card (the deck
   view). follow: a window's folder; in the deck view only its card's ring (Q7), with a drawer open it is shown there */
async function deckReveal(p,how='reveal'){
  if(!DECK.on||!p||!rootPath||!within(p,rootPath)||isRoot(p))return false;
  const top=deckTopOf(p),follow=how==='follow';
  if(follow&&DECK.view==='deck'){deckFollowRing(top);return !!top;}
  if(!top||FS.norm(top)===FS.norm(p)){
    /* a window at the project's own folder: the drawer goes to the project */
    if(follow){if(top&&!deckAt(top))await deckStep(top,'',how);return !!top;}
    if(DECK.view!=='deck')deckToDeck();
    /* a card in a folded group: the group unfolds to show it */
    const f=rowFor(p)?.closest('li.fold-off');if(f?.dataset.g)deckFold(f.dataset.g,false);
    const r=rowFor(p);if(!r||r.closest('.tf-off'))return false;selectRow(p);r.scrollIntoView({block:'nearest'});return true;}
  const sub=deckRel(top,FS.parent(p)).split(/[\\/]+/).filter(Boolean).join(FS.sep);
  if(!deckAt(top))await deckStep(top,'',how);
  if(!DECK.on||!deckAt(top)||(sub&&!await deckOpenTo(top,sub,true)))return false;
  const r=rowFor(p);if(!r||r.closest('.tf-off'))return false;
  selectRow(p);r.scrollIntoView({block:'nearest'});return true;
}
/* the followed window's card: a quiet ring, scrolled into view (nothing selected or opened) */
function deckFollowRing(top){
  const c=top?deckCard(top):null;for(const x of DECK.el?.list.querySelectorAll('.pcard.fol')||[])if(x!==c)x.classList.remove('fol');
  if(c){c.classList.add('fol');c.scrollIntoView({block:'nearest'});}
}
/* a rename, move or delete at from (to null: gone) that holds the drawer's project: the drawer follows it, its open folders
   too, or goes back to the cards (a folder inside the project is only a row) */
function deckMoved(from,to){
  if(!DECK.on||!DECK.top)return;
  const top=DECK.top;DECK.fwd=DECK.fwd.filter(f=>!within(f.top,from));
  if(!within(top,from))return;
  if(!to||!within(to,rootPath)||isRoot(to)){deckToDeck();return;}
  const nt=to+top.slice(from.length),was=DECK.open.get(FS.norm(top));if(was){DECK.open.delete(FS.norm(top));DECK.open.set(FS.norm(nt),was);}
  /* a name that differs only in case is the same place to deckAt */
  delete $('#tree').dataset.dir;deckStep(nt,'','reveal');
}
/* ---- the folder filter in the deck (Q5): cards and group headers by name, then folders deeper inside the projects
   (listed from disk when the filter opens, 3 levels, the same caps as the tree's), each a row that steps there; in
   the drawer it filters the rows listed, in open folders too ---- */
const DECK_TF={dirs:null,root:'',seq:0};
async function deckTfList(){
  const tops=deckProjects().groups.flatMap(g=>g.items.map(it=>it.top)),out=[];let level=tops.map(t=>({top:t,p:t}));
  for(let d=0;d<TF_DEPTH&&level.length&&out.length<TF_MAX;d++){
    const lists=await Promise.all(level.map(x=>FS.list(x.p).then(es=>es.map(e=>({...e,top:x.top})),()=>[])));
    const kids=lists.flat().filter(e=>e.dir&&!e.name.startsWith('.')&&!SP_SKIP.has(e.name.toLowerCase())).slice(0,TF_MAX-out.length);
    out.push(...kids.map(e=>({path:e.path,top:e.top,name:e.name.toLowerCase()})));level=kids.map(e=>({top:e.top,p:e.path}));}
  return out;
}
async function deckFilter(){
  const my=++DECK_TF.seq,q=$('#tsearch-in').value.trim().toLowerCase(),on=!!q,E=DECK.el;if(!E)return;
  E.list.querySelector(':scope>.tf-none')?.remove();$('#tree').querySelector(':scope>.tf-none')?.remove();
  /* while the deck is filtered, folded groups show their matching cards too */
  E.list.classList.toggle('filtering',on&&DECK.view!=='drawer');
  for(const li of E.list.querySelectorAll(':scope>.deck-tf'))li.remove();
  if(DECK.view==='drawer'){
    /* a folder that matches shows all it lists; one that does not stays while something open in it matches */
    const walk=(ul,all)=>{let any=false;for(const li of ul.children){const r=li.querySelector(':scope>.row'),sub=li.querySelector(':scope>ul:not([hidden])');
      const hit=all||!on||!!(r&&baseName(r.dataset.path).toLowerCase().includes(q)),show=(sub?walk(sub,hit):false)||hit;li.classList.toggle('tf-off',!show);any=any||show;}return any;};
    walk($('#tree'),false);
    if(on&&![...$('#tree').children].some(li=>!li.classList.contains('tf-off')))$('#tree').insertAdjacentHTML('beforeend','<li class="note tf-none">Nothing here with that name</li>');
    return;}
  /* the deck: a group header shows when its name or one of its cards matches; a card when its name or its group's does
     (the Open, Favorites and Other projects headings are no names to match) */
  let shown=0;const lis=[...E.list.children],hitG=new Map();
  for(const li of lis)if(li.classList.contains('deck-grp'))hitG.set(li,on&&!['g:#open','g:#favs','g:#rest'].some(k=>DECK.cards.get(k)===li)&&li.textContent.toLowerCase().split(' · ')[0].includes(q));
  /* a card's group is its data-g (the root's cards and those under Open and Favorites have none: groups sit among them), a file's the Files header */
  const grpOf=new Map();for(const li of lis){if(li.classList.contains('deck-grp'))continue;
    const g=li.dataset.g?DECK.cards.get('g:'+li.dataset.g):li.querySelector(':scope>.row.file')?DECK.cards.get('g:#files'):null;grpOf.set(li,[g||null,!!g&&!!hitG.get(g)]);}
  const keepG=new Set();
  for(const li of lis){if(li.classList.contains('deck-grp'))continue;const r=li.querySelector('.row'),[g,gh]=grpOf.get(li)||[null,false];
    const hit=!on||gh||(r&&(r.dataset.name||baseName(r.dataset.path)).toLowerCase().includes(q));li.classList.toggle('tf-off',!hit);if(hit){shown++;if(g)keepG.add(g);}}
  for(const li of lis)if(li.classList.contains('deck-grp'))li.classList.toggle('tf-off',on&&!keepG.has(li));
  if(!on)return;
  if(DECK_TF.root!==rootPath||!DECK_TF.dirs){const dirs=await deckTfList();if(my!==DECK_TF.seq)return;DECK_TF.dirs=dirs;DECK_TF.root=rootPath;}
  const found=DECK_TF.dirs.filter(d=>d.name.includes(q)).slice(0,TF_SHOW);
  if(found.length){const h=document.createElement('li');h.className='deck-grp deck-tf';h.textContent='Folders · '+found.length;E.list.appendChild(h);
    for(const d of found){const li=document.createElement('li');li.className='deck-tf';
      const b=document.createElement('button');b.type='button';b.className='tf-row';b.dataset.path=d.path;b.dataset.top=d.top;
      b.innerHTML='<span class="ic">'+fileIcon(baseName(d.path),true)+'</span><span class="nm"><bdi></bdi></span>';
      b.querySelector('bdi').textContent=baseName(d.top)+'/'+deckRel(d.top,d.path).replace(/\\/g,'/');b.dataset.tip=d.path;li.appendChild(b);E.list.appendChild(li);}}
  if(!shown&&!found.length)E.list.insertAdjacentHTML('beforeend','<li class="note tf-none">No project or folder with that name</li>');
}
