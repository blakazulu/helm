/* ==================== the Fleet Deck sidebar (the user's mock, sidebar-mock/fleet-deck.html) ====================
   Behind SET.deck: #side-full holds a head (collapse, the root pill, follow, find, new terminal; in the demo also
   "Nova", Settings, Keyboard shortcuts and Control center), a stage with two views that slide (the deck: one card per
   project, grouping folders as section headers, loose files under the cards; the drawer: one project, its folders open in
   place in #tree) and the Claude dock footer (today's #claude-drop). The existing elements are moved, not copied, so their
   ids, listeners and tests stay; turning the flag off moves them back. Cards are .row.dir elements in #deck-list, so
   the file manager's selection, menus, drag and keys work on them as on rows. Cards are patched in place by a
   signature (deckPaint, from renderRail and ckRender), never rebuilt per change. Logs: fixed words and counts only. */
var DECK={on:false,view:'deck',top:null,open:new Map(SIDE.deck?.open||[]),opening:0,fwd:[],el:null,ents:null,root:null,cards:new Map(),hov:null,hlT:0,pinged:null,moved:[],cdHtml:'',loadSeq:0,raf:0,guard:0};
const DECK_HL_MS=150;
const deckView=()=>DECK.on?DECK.view:'tree';
/* the list the sidebar shows now: the cards, or the drawer's rows (#tree; the old tree with the flag off) */
const sideListEl=()=>DECK.on&&DECK.view==='deck'&&DECK.el?DECK.el.list:$('#tree');
/* the folder the sidebar's current view stands for (empty space, Paste and New folder with nothing highlighted) */
const sideDir=()=>DECK.on&&DECK.view==='drawer'&&DECK.top?deckLevelPath():rootPath;
const deckLevelPath=()=>DECK.top||null;
/* the folder a list element stands for: the deck is the root, #tree the drawer's project (or the root, as a tree) */
const listDir=el=>el?.id==='deck-list'?rootPath:DECK.on&&DECK.top?deckLevelPath():rootPath;
const DECK_IC={star:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.85-4.2 4.1 1 5.8-5.2-2.75-5.2 2.75 1-5.8-4.2-4.1 5.8-.85z"/></svg>',
  folder:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'};
function deckBuild(){
  if(DECK.el)return DECK.el;
  const head=document.createElement('div');head.className='deck-head';
  if(!IN_TAURI){const b=document.createElement('div');b.className='deck-brand';head.appendChild(b);}
  const pill=document.createElement('div');pill.className='root-pill';pill.tabIndex=0;pill.setAttribute('role','button');
  pill.dataset.tip='Folder shown in the sidebar. Click to change it';pill.setAttribute('aria-label','Folder shown in the sidebar. Click to change it');
  pill.innerHTML=DECK_IC.folder+'<span class="rp-t"><bdi></bdi></span>';head.appendChild(pill);
  const stage=document.createElement('div');stage.className='deck-stage';
  stage.innerHTML='<div class="deck-view" id="view-deck" role="region" aria-label="Projects"><div class="deck-meta"><span class="dm-n">Projects</span></div><ul class="deck-list" id="deck-list" role="list" aria-label="Projects" tabindex="-1"></ul></div>'
    +'<div class="deck-view off-r" id="view-drawer" role="region" aria-label="Project" inert><div class="crumb-bar"><button class="back-btn" type="button"></button><div class="crumb-path"></div></div><div class="chg-strip" hidden></div><div class="deck-lbl">Browse folder</div></div>';
  DECK.el={head,pill,stage,list:stage.querySelector('#deck-list'),vDeck:stage.querySelector('#view-deck'),vDrawer:stage.querySelector('#view-drawer'),meta:stage.querySelector('.deck-meta')};
  deckWire();deckDrawerWire();return DECK.el;
}
/* moves an element into the deck, remembering where it was (deckUnmount puts it back) */
function deckMove(el,to,before){if(!el)return;DECK.moved.push([el,el.parentNode,el.nextSibling]);to.insertBefore(el,before||null);}
function deckMount(){
  const E=deckBuild(),cd=$('#claude-drop');DECK.on=true;DECK.moved=[];
  sideFull.classList.add('deck');
  const brand=E.head.querySelector('.deck-brand');
  if(brand){deckMove($('#side-btn'),brand);deckMove($('#side-hide-btn'),brand);deckMove(document.querySelector('.side-head b'),brand);for(const id of ['set-btn','keys-btn','cc-btn'])deckMove($('#'+id),brand);}
  else{deckMove($('#side-btn'),E.head,E.pill);deckMove($('#side-hide-btn'),E.head,E.pill);}
  deckMove($('#root-in'),E.pill);
  /* the search field and + on one line, the root pill and the rest under them */
  deckMove($('#tsearch'),E.head,E.pill);deckMove($('#new-btn'),E.head,E.pill);
  for(const id of [...(IN_TAURI?[]:['web-btn']),'follow-btn'])deckMove($('#'+id),E.head);
  deckMove($('#chg-count'),E.meta);
  const foot=sideFull.querySelector('.side-foot');
  sideFull.insertBefore(E.head,foot);sideFull.insertBefore(E.stage,foot);
  deckMove($('#tree'),E.vDrawer);
  DECK.cdHtml=cd.innerHTML;cd.innerHTML='<span class="spark">✻</span><span class="cd-txt"><b>Drop a folder for Claude</b><span class="cd-sub"></span></span>';
  $('#tree').innerHTML='';DECK.view='deck';DECK.top=null;DECK.fwd=[];
  E.vDeck.classList.remove('off-l');E.vDeck.inert=false;E.vDrawer.classList.add('off-r');E.vDrawer.inert=true;
  deckHeadPaint();deckFootPaint();deckLoad();
  /* back where it was left: the drawer's project and level (a folder gone since falls back to the project, a project gone to the cards) */
  deckRestore();
  log.info('deck','on',{});
}
function deckUnmount(){
  const E=DECK.el,cd=$('#claude-drop');if(!E)return;
  deckPing(null);DECK.on=false;DECK.restored=false;
  for(let i=DECK.moved.length-1;i>=0;i--){const [el,par,next]=DECK.moved[i];par.insertBefore(el,next&&next.parentNode===par?next:null);}
  DECK.moved=[];E.head.remove();E.stage.remove();sideFull.classList.remove('deck');
  if(DECK.cdHtml)cd.innerHTML=DECK.cdHtml;
  E.list.innerHTML='';DECK.cards.clear();DECK.ents=null;DECK.glist=null;
  $('#tree').innerHTML='';renderDir(rootPath,$('#tree'));
  log.info('deck','off',{});
}
function deckApply(){if(!DECK)return;const want=!!SET.deck;if(want===DECK.on)return;if(want)deckMount();else deckUnmount();}
/* the root's listing (the cards come from it and from the projects Nova knows under the root) */
async function deckLoad(){
  if(!DECK.on)return;const my=++DECK.loadSeq,root=rootPath;let es;
  try{es=sortEntries(await FS.list(root));}catch{es=[];}
  if(my!==DECK.loadSeq||!DECK.on||root!==rootPath)return;
  DECK.ents=es;DECK.root=root;DECK.gsig=new Map();DECK.glist=new Map();DECK.fresh=new Map();updateBadges();
  /* projects at the top, then inside the folders that are not projects, 3 levels at most (40 folders a level; the app's
     name index, IDX.repos, adds what it knows); the group folders' listings are kept (their own folders are cards too)
     and as signatures for deckSync */
  if(!await deckScan(es,()=>my===DECK.loadSeq&&DECK.on,(g,l)=>{DECK.gsig.set(FS.norm(g.path),deckGSig(l));DECK.glist.set(FS.norm(g.path),l);}))return;
  /* the rail's cards come from the deck's; renderRail paints the deck too */
  renderRail();
}
const deckSig=a=>a.slice(0,400).map(x=>entryKey(x.name,x.dir)).join('|');
/* a group folder's listing as a signature in any order (its first 400 names) */
const deckGSig=a=>a.slice(0,400).map(x=>entryKey(x.name,x.dir)).sort().join('|');
/* the folders of a listing the deck looks into for projects: not a project, a dot or a build folder (40 at most) */
const deckGroupsOf=es=>es.filter(e=>e.dir&&!e.name.startsWith('.')&&!SP_SKIP.has(e.name.toLowerCase())&&!REPOS.has(FS.norm(e.path))).slice(0,40);
/* the projects in es, then inside its folders that are not projects, 3 levels at most; false when ok() turned false on
   the way (a newer listing, the deck off). onList(folder, entries) hears the first level's listings. */
async function deckScan(es,ok,onList){
  await findRepos(es);if(!ok())return false;
  let level=es;
  for(let d=0;d<3;d++){
    const groups=deckGroupsOf(level);
    if(!groups.length)break;
    const lists=await Promise.all(groups.map(g=>FS.list(g.path).catch(()=>[])));
    if(!ok())return false;
    if(!d&&onList)groups.forEach((g,i)=>onList(g,lists[i]));
    level=lists.flat();await findRepos(level);if(!ok())return false;}
  return true;
}
/* the root's listing again when it changed on disk (syncListings), and the listings of its group folders: a folder new
   in the root or in a group (a project made, cloned or unzipped there outside Nova) is looked into for projects, and
   again on each sync for DECK_FRESH_MS while it may still be filling (git init, a clone), until a project shows in it */
const DECK_FRESH_MS=15000;
async function deckSync(){
  if(!DECK.on||!DECK.ents)return;let es;try{es=sortEntries(await FS.list(rootPath));}catch{return;}
  if(!DECK.on||!DECK.ents)return;
  const now=Date.now(),fr=DECK.fresh||(DECK.fresh=new Map()),gs=DECK.gsig||(DECK.gsig=new Map()),gl=DECK.glist||(DECK.glist=new Map());
  const fresh=e=>{if(e.dir&&!e.name.startsWith('.')&&!REPOS.has(FS.norm(e.path)))fr.set(FS.norm(e.path),{e,until:now+DECK_FRESH_MS});};
  let paint=false;
  if(deckSig(es)!==deckSig(DECK.ents)){
    /* a root folder that went may have been a project, or held some: they leave the rail once really gone (patchDir's) */
    const keep=new Set(es.map(e=>entryKey(e.name,e.dir))),old=new Set(DECK.ents.map(e=>entryKey(e.name,e.dir)));
    for(const e of DECK.ents)if(e.dir&&!keep.has(entryKey(e.name,e.dir))){selDrop(e.path);reposGoneUnder(e.path);gs.delete(FS.norm(e.path));gl.delete(FS.norm(e.path));}
    DECK.ents=es;await findRepos(es);if(!DECK.on||DECK.ents!==es)return;
    for(const e of es)if(!old.has(entryKey(e.name,e.dir)))fresh(e);
    paint=true;
    /* the open drawer's project (a folder of the root) went away outside Nova: back to the cards */
    if(DECK.top&&FS.norm(FS.parent(DECK.top))===FS.norm(rootPath)&&!es.some(e=>FS.norm(e.path)===FS.norm(DECK.top)))deckToDeck();}
  const cur=DECK.ents,ok=()=>DECK.on&&DECK.ents===cur;
  /* the group folders: a listing that changed since the last look marks its new folders */
  const groups=deckGroupsOf(cur),lists=await Promise.all(groups.map(g=>FS.list(g.path).catch(()=>null)));
  if(!ok())return;
  groups.forEach((g,i)=>{const l=lists[i];if(!l)return;const k=FS.norm(g.path),sg=deckGSig(l),was=gs.get(k);
    if(was!=null&&was!==sg){const before=new Set(was.split('|'));for(const e of l.slice(0,400))if(!before.has(entryKey(e.name,e.dir)))fresh(e);paint=true;}
    gs.set(k,sg);gl.set(k,l);});
  for(const [k,f] of fr)if(now>f.until||REPOS.has(k)||deckTops().some(t=>within(t,f.e.path)))fr.delete(k);
  if(fr.size){await deckScan([...fr.values()].map(f=>f.e),ok);if(!ok())return;paint=true;}
  if(paint)renderRail();
}
/* the projects Nova knows under the root (REPOS and the name index) */
function deckTops(){const out=new Map(),root=rootPath;
  for(const r of REPOS.values())if(within(r.top,root)&&!isRoot(r.top))out.set(FS.norm(r.top),r.top);
  for(const p of IDX.repos||[])if(within(p,root)&&!isRoot(p))out.set(FS.norm(p),p);
  return [...out.values()];}
const deckDepth=(p,under)=>FS.norm(p).slice(FS.norm(under).length).split(FS.sep).filter(Boolean).length;
/* {groups:[{name, path, items:[{top, name, git}]}], loose:[path], list:[{it}|{g}]}: the first group (name null) holds the
   root's own folders; a folder that is no project and holds projects (3 levels at most, never a build or dot folder) is a
   group of its own (Q1); its cards are its own folders (as the root's own folders are cards), a project deeper down
   being the card of the folder that holds it (C:\Code\Tools\qwen holds runtime: the card is qwen, 2026-12-14); loose files of the root are listed under the cards (Q2). list is
   the root's folders in the old tree's order (folders by name, sortEntries): a card or a group, the group among the
   projects by its name (2026-12-14); a group's cards by name (Q3) */
function deckProjects(){
  const groups=[{name:null,path:rootPath,items:[]}],loose=[],list=[],tops=deckTops(),gl=DECK.glist;
  const byName=(a,b)=>NAME_CMP.compare(a.name,b.name);
  for(const e of DECK.ents||[]){
    if(!e.dir){loose.push(e.path);continue;}
    /* a hidden (dot) folder is no project card (Nova's own sandbox data, .git, .vscode) */
    if(e.name.startsWith('.'))continue;
    const k=FS.norm(e.path),git=REPOS.has(k);
    let inner=[];
    if(!git&&!SP_SKIP.has(e.name.toLowerCase())){
      inner=tops.filter(t=>FS.norm(t)!==k&&within(t,e.path)&&deckDepth(t,e.path)<=3);
      /* a project inside another project is that project's business, not the group's */
      inner=inner.filter(t=>!inner.some(o=>o!==t&&within(t,o)));}
    if(inner.length){
      /* a group's cards are its own folders: a project deeper down is the card of the group's folder that holds it
         (C:\Code\Tools\qwen holds the git project runtime: the card is qwen, 2026-12-14) */
      const items=[],seen=new Set(),add=(top,name)=>{const n=FS.norm(top);if(seen.has(n))return;seen.add(n);items.push({top,name,git:REPOS.has(n)||tops.some(t=>FS.norm(t)===n)});};
      for(const t of inner){const seg=t.slice(e.path.length).split(/[\\/]/).filter(Boolean)[0];
        if(seg)add(e.path.replace(/[\\/]+$/,'')+FS.sep+seg,seg);}
      for(const c of gl?.get(k)||[])if(c.dir&&!c.name.startsWith('.')&&!SP_SKIP.has(c.name.toLowerCase()))add(c.path,c.name);
      const g={name:e.name,path:e.path,items:items.sort(byName)};groups.push(g);list.push({g});}
    else{const it={top:e.path,name:e.name,git};groups[0].items.push(it);list.push({it});}
  }
  return{groups,loose,list};
}
/* the project (a card's top) a path is in, or null */
function deckTopOf(p){if(!p||!DECK.on)return null;let best=null;
  for(const g of deckProjects().groups)for(const it of g.items)if(within(p,it.top)&&(!best||it.top.length>best.length))best=it.top;return best;}
function deckCard(top){if(!top||!DECK.el)return null;const k=FS.norm(top);for(const r of DECK.el.list.querySelectorAll('.pcard'))if(FS.norm(r.dataset.path)===k)return r;return null;}
function deckSoon(){if(!DECK.on||DECK.raf)return;DECK.raf=requestAnimationFrame(()=>{DECK.raf=0;deckPaint();});}
/* the card (of items) a path is in: the deepest top holding it */
const deckBest=(p,items)=>{let best=null;for(const it of items)if(within(p,it.top)&&(!best||it.top.length>best.length))best=it.top;return best;};
/* the windows on the board per project: shells, Claude windows not waiting, Claude windows waiting, file windows */
function deckWins(items){
  const by=new Map(items.map(it=>[FS.norm(it.top),{sh:0,cl:0,wait:0,fl:0,ai:{}}])),wait=new Set(ckWaiting());
  for(const t of tiles){const p=t.kind==='term'||t.kind==='agent'?t.cwd:t.kind==='file'?t.path:null;if(!p)continue;
    const best=deckBest(p,items);if(!best)continue;const w=by.get(FS.norm(best));
    if(t.kind==='file')w.fl++;else if(t.ai)w.ai[t.ai]=(w.ai[t.ai]||0)+1;else if(t.kind==='term')w.sh++;else if(wait.has(t))w.wait++;else w.cl++;}
  return by;}
/* the groups the user folded (canvas-terminal-deck-folds: their paths as FS.norm has them, 200 at most) */
const DECK_FOLD_KEY='canvas-terminal-deck-folds';
const deckFolds=()=>DECK.folds||(DECK.folds=new Set((Array.isArray(store.get(DECK_FOLD_KEY))?store.get(DECK_FOLD_KEY):[]).filter(x=>typeof x==='string')));
/* folds or unfolds a group (fold null: the other way) */
function deckFold(path,fold){
  const s=deckFolds(),k=FS.norm(path);if(fold==null)fold=!s.has(k);if(fold===s.has(k))return;
  if(fold)s.add(k);else s.delete(k);store.set(DECK_FOLD_KEY,[...s].slice(-200));
  deckPaint();log.info('deck','fold',{op:fold?'fold':'unfold',n:s.size});}
/* the favorites (canvas-terminal-deck-favs: their paths as FS.norm has them, 200 at most): a card's star or its right-click
   menu adds and removes one. One whose folder is not there just does not show, so a folder that comes back is a favorite again */
const DECK_FAV_KEY='canvas-terminal-deck-favs';
const deckFavs=()=>DECK.favs||(DECK.favs=new Set((Array.isArray(store.get(DECK_FAV_KEY))?store.get(DECK_FAV_KEY):[]).filter(x=>typeof x==='string')));
const deckIsFav=p=>deckFavs().has(FS.norm(p));
const deckFavSave=()=>store.set(DECK_FAV_KEY,[...deckFavs()].slice(-200));
function deckFav(path){
  const s=deckFavs(),k=FS.norm(path),on=!s.has(k);if(on)s.add(k);else s.delete(k);deckFavSave();
  /* the card may have gone from under the pointer: a fast second click never acts on the one that took its place */
  DECK.guard=Date.now();hideGit();renderRail();
  toast(baseName(path)+(on?' added to favorites':' removed from favorites'));log.info('deck','favorite',{op:on?'add':'remove',n:s.size});}
/* a favorite that is renamed or moved (or a folder above it) stays one (moveRepos) */
function deckFavMoved(from,to){
  const s=deckFavs(),f=FS.norm(from),hit=[...s].filter(k=>within(k,from));if(!hit.length)return;
  for(const k of hit){s.delete(k);s.add(FS.norm(to)+k.slice(f.length));}deckFavSave();}
const deckFavItem=p=>[DECK_IC.star,deckIsFav(p)?'Remove from favorites':'Add to favorites','#FFC53D',()=>deckFav(p)];
function deckCardHTML(it,r,chg,sv,w){
  const n=it.name,sub=r?.branch?'⎇ '+r.branch:it.git?'⎇':'folder';
  /* what goes without saying: a one-line row leaves it out */
  const plain=/^(folder|⎇( (main|master))?)$/.test(sub);
  const right=(sv?`<span class="sv-badge ${esc(sv.st)}" data-svk="${esc(sv.k)}" data-tip="${sv.st==='running'?'Dev server on '+esc(svHostPort(sv.url)):'Dev server starting'}. Rest here for its card, click to preview">${esc(String(sv.port||'…'))}</span>`:'')
    +(chg?`<span class="chg-pill" data-top="${esc(it.top)}" data-tip="${chg} changed file${chg>1?'s':''}">${chg} chg</span>`:'');
  const ais=Object.entries(w.ai).map(([k,n])=>`<span class="mini-stat ais"><i class="dot" style="background:${aiOf(k).c}"></i>${n} ${aiOf(k).s}</span>`).join('');
  const foot=(w.wait?'<span class="mini-stat wait">✻ Needs you</span>':'')+(w.sh?`<span class="mini-stat sh"><i class="dot"></i>${w.sh} shell</span>`:'')
    +(w.cl?`<span class="mini-stat cl"><i class="dot"></i>✻ ${w.cl} Claude</span>`:'')+ais;
  return `<div class="pcard-top"><div class="pchip" aria-hidden="true">${esc(chipCode(n))}</div><div class="pcard-title"><div class="pcard-name"><span class="nm">${esc(n)}</span></div><div class="pcard-sub${plain?' plain':''}">${esc(sub)}</div></div>`
    +`<div class="pcard-right">${right}</div></div><div class="pcard-foot"><span class="pcard-stats">${foot}</span><span class="pcard-actions"><button class="qa-btn fav${deckIsFav(it.top)?' on':''}" type="button" tabindex="-1" data-tip="${deckIsFav(it.top)?'Remove from favorites':'Add to favorites'}" aria-label="${deckIsFav(it.top)?`Remove ${esc(n)} from favorites`:`Add ${esc(n)} to favorites`}">${DECK_IC.star}</button>${aiOn().map(a=>`<button class="qa-btn ai${a.id==='claude'?' cl':''}" data-aiq="${a.id}" style="--ac:${a.c}" type="button" tabindex="-1" data-tip="${a.s} in ${esc(n)}" aria-label="${a.s} in ${esc(n)}">${aiSvg(a)}</button>`).join('')}<button class="qa-btn sh" type="button" tabindex="-1" data-tip="New terminal in ${esc(n)}" aria-label="New terminal in ${esc(n)}">&gt;_</button></span></div>`;
}
/* patches the deck in place: each card's markup changes only when its signature does. Order (2026-12-14): the projects
   with a window open under "Open" (by name), then the favorites with none under "Favorites" (by name, 2027-01-02), then the root's folders in the old tree's order (a group among the projects
   by its name, its cards under its header, hidden while it is folded; a group with every card up there shows
   no header), then the loose files. A card moves between Open, Favorites and its place as the same element. */
function deckPaint(){
  if(!DECK.on||!DECK.el||!DECK.ents)return;
  const P=deckProjects(),ul=DECK.el.list,best=svBest(svState()),all=P.groups.flatMap(g=>g.items),wins=deckWins(all),folds=deckFolds(),want=[];
  const isOpen=it=>{const w=wins.get(FS.norm(it.top));return !!(w.sh||w.cl||w.wait||w.fl||Object.keys(w.ai).length);};
  const card=(it,gk,off)=>({key:'c:'+FS.norm(it.top),it,gk:gk||'',off:!!off});
  const open=all.filter(isOpen).sort((a,b)=>NAME_CMP.compare(a.name,b.name));
  if(open.length){want.push({key:'g:#open',grp:'Open · '+open.length});for(const it of open)want.push(card(it));}
  const fav=all.filter(it=>deckIsFav(it.top)&&!isOpen(it)).sort((a,b)=>NAME_CMP.compare(a.name,b.name)),up=new Set([...open,...fav]);
  if(fav.length){want.push({key:'g:#favs',grp:'Favorites · '+fav.length});for(const it of fav)want.push(card(it));}
  /* the rows under it look like the favorites: a heading of their own, unless a group's header comes first */
  let rest=fav.length>0;
  for(const x of P.list){
    if(x.it){if(up.has(x.it))continue;if(rest){rest=false;want.push({key:'g:#rest',grp:'Other projects'});}want.push(card(x.it));continue;}
    const g=x.g,gk=FS.norm(g.path),left=g.items.filter(it=>!up.has(it));if(!left.length)continue;
    rest=false;const shut=folds.has(gk);want.push({key:'g:'+gk,grp:g.name+' · '+left.length,fold:g.path,shut});
    for(const it of left)want.push(card(it,gk,shut));}
  if(P.loose.length){want.push({key:'g:#files',grp:'Files · '+P.loose.length});for(const p of P.loose)want.push({key:'f:'+FS.norm(p),file:p});}
  const keep=new Set(want.map(x=>x.key));
  for(const [k,li] of DECK.cards)if(!keep.has(k)){li.remove();DECK.cards.delete(k);}
  let prev=null;
  for(const x of want){let li=DECK.cards.get(x.key);
    if(!li){
      if(x.grp!=null){li=document.createElement('li');li.className='deck-grp';
        /* a group's header folds its cards (a click, Enter or Space, Left and Right) */
        if(x.fold!=null){li.classList.add('fold');li.tabIndex=0;li.setAttribute('role','button');li.dataset.g=x.fold;}
        else li.setAttribute('role','presentation');}
      else if(x.file){li=entryLi({name:baseName(x.file),dir:false,path:x.file});li.querySelector('.row').dataset.name=baseName(x.file);}
      else{li=document.createElement('li');const row=document.createElement('div');row.className='row dir pcard';row.tabIndex=0;row.draggable=true;row.setAttribute('role','button');
        row.dataset.path=x.it.top;row.dataset.name=x.it.name;li.appendChild(row);}
      DECK.cards.set(x.key,li);}
    if(x.grp!=null){if(li.textContent!==x.grp)li.textContent=x.grp;
      if(x.fold!=null){const ex=String(!x.shut);if(li.getAttribute('aria-expanded')!==ex){li.setAttribute('aria-expanded',ex);li.classList.toggle('shut',x.shut);}
        const t=(x.shut?'Show':'Hide')+' the projects in '+x.grp.split(' · ')[0];if(li.dataset.tip!==t)li.dataset.tip=t;}}
    else if(x.it){const row=li.firstChild,it=x.it,r=REPOS.get(FS.norm(it.top)),chg=r?repoChanges(r).length:0,sv=best.get(FS.norm(it.top)),w=wins.get(FS.norm(it.top)),pc=projColor(it.top);
      const sig=[it.name,r?.branch||'',it.git,chg,sv?sv.k+sv.st+sv.port:'',w.sh,w.cl,w.wait,JSON.stringify(w.ai),aiOn().map(a=>a.id).join(),deckIsFav(it.top)].join('\u0001');
      if(row._sig!==sig){row._sig=sig;row.innerHTML=deckCardHTML(it,r,chg,sv,w);row._rmk='';
        row.setAttribute('aria-label',it.name+(r?.branch?', branch '+r.branch:', folder')+(chg?', '+chg+' changed':'')+(w.wait?', needs you':'')+(deckIsFav(it.top)?', favorite':''));}
      if(row.style.getPropertyValue('--pc')!==pc)row.style.setProperty('--pc',pc);
      row.classList.toggle('repo',!!r);row.classList.toggle('has-win',!!(w.sh||w.cl||w.wait||Object.keys(w.ai).length));
      if(li.dataset.g!==x.gk)li.dataset.g=x.gk;if(li.classList.contains('fold-off')!==x.off)li.classList.toggle('fold-off',x.off);
      const nl=row.querySelector('.pcard-name');if(r)rmMarks(nl,r);else nl.querySelector(':scope>.rmk')?.remove();}
    const next=prev?prev.nextSibling:ul.firstChild;if(li!==next)ul.insertBefore(li,next);prev=li;}
  const n=all.length,dm=DECK.el.meta.querySelector('.dm-n'),t='Projects · '+n;if(dm.textContent!==t)dm.textContent=t;
  paintSel();deckFootPaint();deckHeadPaint();if(DECK.view==='drawer')deckStripPaint();
  if($('#tsearch-in').value.trim())tfPaint();
}
function deckHeadPaint(){if(!DECK.el)return;const b=DECK.el.pill.querySelector('bdi');if(b.textContent!==rootPath)b.textContent=rootPath;}
/* the Claude dock's subtitle: the last list's session count (never a fetch of its own) and the key of what a click does (Q14) */
function deckFootPaint(){
  const s=document.querySelector('#claude-drop .cd-sub');if(!s)return;
  const put=n=>{const t=(n?n+' recent session'+(n>1?'s':''):'Recent sessions and folders')+' · '+hkSub('claude.list');if(s.textContent!==t)s.textContent=t;};
  put(DECK.recentN||0);
  if(typeof cRecent!=='undefined'&&cRecent?.p&&cRecent.p!==DECK.recentP)(DECK.recentP=cRecent.p).then(d=>{DECK.recentN=d?.sessions?.length||0;put(DECK.recentN);},()=>{});
}
/* resting on a card rings that project's windows and dims the others (Q4); only classes, after a 150 ms rest.
   Only an open project (one with a window on the board) does it: a card with no window dims nothing (the user, 2026-12-16) */
const deckTileOf=(t,top)=>{const p=t.cwd||t.path||t.pvTop||'';return !!p&&within(p,top);};
function deckPing(top){
  if(top&&!tiles.some(t=>deckTileOf(t,top)))top=null;
  const k=top?FS.norm(top):null;if(k===DECK.pinged)return;DECK.pinged=k;const c=top?projColor(top):'';
  for(const t of tiles){const mine=!!k&&deckTileOf(t,top);
    t.el.classList.toggle('deck-hl',mine);t.el.classList.toggle('deck-dim',!!k&&!mine);
    if(mine)t.el.style.setProperty('--dk',c);}
}
function deckWire(){
  const E=DECK.el,ul=E.list;
  ul.addEventListener('pointerover',e=>{const c=e.target.closest('.pcard');if(c===DECK.hov)return;DECK.hov=c;clearTimeout(DECK.hlT);
    if(!c){deckPing(null);return;}if(DECK.pinged)deckPing(null);DECK.hlT=setTimeout(()=>{if(DECK.hov===c&&c.isConnected)deckPing(c.dataset.path);},DECK_HL_MS);});
  ul.addEventListener('pointerleave',()=>{DECK.hov=null;clearTimeout(DECK.hlT);deckPing(null);});
  /* a click on the list's own empty space selects nothing (the root), as on #tree, and keeps the keys there */
  ul.addEventListener('mousedown',e=>{if(!SIDE_FILES())return;const own=e.target===ul||e.target.matches?.('#deck-list>li.deck-grp,#deck-list>li.note');
    if(!own||e.offsetX>=ul.clientWidth||e.offsetY>=ul.clientHeight)return;selectRow(null);ul.focus({preventScroll:true});});
  /* a group's header folds or unfolds its cards; never within the step guard, never the second click of a double-click */
  ul.addEventListener('click',e=>{const h=e.target.closest?.('#deck-list>li.deck-grp.fold');if(!h||e.detail>1||deckGuarded())return;deckFold(h.dataset.g);});
  /* keys: side.fold side.move */
  ul.addEventListener('keydown',e=>{const h=e.target.closest?.('#deck-list>li.deck-grp.fold');if(!h||dialogOpen||renaming||e.ctrlKey||e.altKey||e.metaKey)return;
    const k=e.key,shut=h.classList.contains('shut');
    if(k==='Enter'||k===' '){e.preventDefault();e.stopImmediatePropagation();if(!deckGuarded())deckFold(h.dataset.g);}
    else if(k==='ArrowLeft'||k==='ArrowRight'){e.preventDefault();e.stopImmediatePropagation();if((k==='ArrowLeft')!==shut)deckFold(h.dataset.g,k==='ArrowLeft');}
    else if(k==='ArrowDown'||k==='ArrowUp'){
      /* from a header: the nearest card or row below (above) it */
      const rs=visRows(),r=k==='ArrowDown'?rs.find(r=>h.compareDocumentPosition(r)&Node.DOCUMENT_POSITION_FOLLOWING):rs.findLast(r=>h.compareDocumentPosition(r)&Node.DOCUMENT_POSITION_PRECEDING);
      e.preventDefault();e.stopImmediatePropagation();if(!r)return;r.focus();r.scrollIntoView({block:'nearest'});if(!e.shiftKey)selectRow(r.dataset.path);}});
  /* keys: side.toggle side.range side.open */
  ul.addEventListener('click',e=>{
    const c=e.target.closest('.pcard');if(!c)return;const top=c.dataset.path;
    if(e.target.closest('[data-svk]'))return;
    const qa=e.target.closest('.qa-btn');
    if(qa){e.stopPropagation();if(qa.classList.contains('fav')){if(e.detail<2&&!deckGuarded())deckFav(top);}else if(qa.dataset.aiq)aiFront(aiOpen(qa.dataset.aiq,top));else createTerm({cwd:top,x:40+tiles.length*28,y:56+tiles.length*28,link:front,type:REAL?null:'ls'});return;}
    if(e.detail>1||deckGuarded())return;
    if(selClick(e,top))return;
    deckCardClick(c,e);});
  ul.addEventListener('keydown',e=>{if(dialogOpen||renaming)return;const c=e.target.closest?.('.pcard');
    if(c&&(e.key==='Enter'||e.key===' ')&&!e.ctrlKey&&!e.altKey){e.preventDefault();deckCardClick(c,e);}});
  ul.addEventListener('keydown',sideNavKey);
  ul.addEventListener('contextmenu',sideCtxMenu);
  /* a card drags as a row does (the selection, or the card alone) */
  ul.addEventListener('dragstart',e=>{const c=e.target.closest?.('.pcard');if(!c)return;const p=c.dataset.path;if(!isSel(p))selectRow(p);
    const its=selItems(c),dt=e.dataTransfer;dt.setData('application/x-canvas-path',p);dt.setData('application/x-canvas-dir','1');
    dt.setData('application/x-canvas-paths',JSON.stringify(its));dt.setData('text/plain',its.length>1?its.map(x=>'"'+x.path+'"').join(' '):p);
    dt.effectAllowed='copyMove';sideDrag={path:p,dir:true,items:its};app.classList.add('armed');deckPing(null);});
  sideDropOn(ul);
  /* empty deck space selects nothing (the root), as empty sidebar space does */
  ul.addEventListener('mousedown',e=>{if(e.target!==ul&&!e.target.matches?.('#deck-list>li.deck-grp'))return;selectRow(null);ul.focus({preventScroll:true});});
  /* the root pill turns into the root input */
  const pill=E.pill;
  const edit=on=>{pill.classList.toggle('editing',on);const inp=$('#root-in');if(on){inp.value=rootPath;inp.focus();inp.select();}};
  pill.addEventListener('click',e=>{if(!pill.classList.contains('editing'))edit(true);});
  pill.addEventListener('keydown',e=>{if(e.target===pill&&(e.key==='Enter'||e.key===' ')){e.preventDefault();edit(true);}});
  /* keys: app.escape side.root */
  $('#root-in').addEventListener('keydown',e=>{if(!DECK.on)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();e.target.value=rootPath;edit(false);pill.focus();}
    else if(e.key==='Enter')setTimeout(()=>{if(document.activeElement!==e.target||e.target.value===rootPath){edit(false);deckHeadPaint();}},0);});
  $('#root-in').addEventListener('blur',()=>{if(DECK.on)setTimeout(()=>{if(document.activeElement!==$('#root-in'))edit(false);},0);});
}
/* a new root: the deck starts over at its cards */
/* once a run: the drawer as it was left, when its project is under the sidebar's folder (the app's real root comes after the mount) */
function deckRestore(){
  const was=SIDE.deck;if(DECK.restored||!DECK.on||was?.view!=='drawer'||!was.top||!rootPath||!within(was.top,rootPath)||isRoot(was.top))return;
  DECK.restored=true;FS.list(was.top).then(()=>{if(DECK.on&&DECK.view==='deck'&&!DECK.top)deckStep(was.top,was.sub||'','restore');},()=>{});
}
function deckRootSet(){DECK.view='deck';DECK.top=null;DECK.fwd=[];DECK.ents=null;DECK.fresh=null;DECK.gsig=null;DECK.glist=null;DECK.cards.clear();if(DECK.el){DECK.el.list.innerHTML='';deckViewSet('deck',true);}
  $('#tree').innerHTML='';delete $('#tree').dataset.dir;deckHeadPaint();deckLoad();deckRestore();}
/* which view shows: the deck (cards) or the drawer; the hidden one is inert */
function deckViewSet(v,instant){const E=DECK.el;DECK.view=v;if(!E)return;
  for(const el of [E.vDeck,E.vDrawer])if(instant)el.style.transition='none';
  E.vDeck.classList.toggle('off-l',v!=='deck');E.vDeck.inert=v!=='deck';E.vDrawer.classList.toggle('off-r',v!=='drawer');E.vDrawer.inert=v!=='drawer';
  if(instant){void E.stage.offsetWidth;for(const el of [E.vDeck,E.vDrawer])el.style.transition='';}}
/* a plain click or Enter on a card: its drawer, at the project's root */
function deckCardClick(c){treeSearchDone();deckStep(c.dataset.path,'','click');}
/* the deck mounts from applySettings at start (part 050's call runs once the page's globals exist) */
