/* ==================== sidebar: resize, rail of projects, peek, popovers ====================
   One spring drives the sidebar's width (resize release, fold to the rail, unfold). Each window carries an
   offset spring (t.off, t.ov) that chases the moving board edge, so windows follow the edge with a little lag
   and settle there; springs start from the current value and velocity, so every motion can be interrupted.
   While the width moves, the board's refit (clampAll) waits for the end. Widths are kept at the 16px base size
   (min 220, max 420, default 250, rail 92) and scale with the text size like the rest of Nova. */
const RM=matchMedia('(prefers-reduced-motion: reduce)');
const SIDE_KEY='canvas-terminal-side',SIDE_MIN=220,SIDE_MAX=420,SIDE_DEF=250,RAIL_W=92;
const sideEl=$('#side'),sideFull=$('#side-full'),railEl=$('#rail'),edgeEl=$('#side-edge'),rpeekEl=$('#rpeek'),gpEl=$('#gpop'),cpEl=$('#cpop'),cpInput=cpEl.querySelector('input');
const SIDE=(()=>{const s=store.get(SIDE_KEY)||{},d=s.deck&&typeof s.deck==='object'?s.deck:null;
  return{w:clamp(SIDE_MIN,Number(s.w)||SIDE_DEF,SIDE_MAX),collapsed:!!s.collapsed,hidden:!!s.hidden,
    deck:d&&{view:d.view==='drawer'?'drawer':'deck',top:typeof d.top==='string'?d.top:null,sub:typeof d.sub==='string'?d.sub:'',
      /* the folders open in each project: [project, [folder, ...]] */
      open:(Array.isArray(d.open)?d.open:[]).filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&Array.isArray(x[1])).map(x=>[x[0],x[1].filter(r=>typeof r==='string')])}};})();
const side={dragging:false,moving:false,liveW:0,fromRail:false,pad:12,vis:1,gone:false,fade:false};
const sk=()=>SET.size/16;
const sideW=()=>Math.round(SIDE.w*sk()),railW=()=>Math.round(RAIL_W*sk());
/* Hidden (SIDE.hidden) is a third state beside open and the rail: no sidebar at all. SIDE.collapsed stays what it was,
   so the sidebar comes back as it was left. The slot then closes past nothing by the gap beside it, so the board starts
   where the sidebar did. Not under 720 px, where the sidebar slides over the board anyway. */
const sideGone=()=>SIDE.hidden&&!NARROW.matches;
const sideGap=()=>parseFloat(getComputedStyle(app).columnGap)||12;
const slotFor=()=>sideGone()?-sideGap():SIDE.collapsed?railW():sideW();
const sideSave=()=>{
  if(DECK?.on)SIDE.deck={view:DECK.view,top:DECK.top,open:[...DECK.open]};
  store.set(SIDE_KEY,{w:Math.round(SIDE.w*10)/10,collapsed:SIDE.collapsed,hidden:SIDE.hidden,...(SIDE.deck?{deck:SIDE.deck}:{})});};
const sideBusy=()=>side.moving||side.dragging||!!side.br;
/* under 720 px the sidebar slides over the board (CSS), so the board's edge never moves */
const NARROW=matchMedia('(max-width:720px)');
const tune=(s,resp,damp)=>{s.k=(2*Math.PI/resp)**2;s.c=4*Math.PI*damp/resp;};
const tuneTiles=bouncy=>tiles.forEach((t,i)=>tune(t,.40+Math.min(i,3)*.07,bouncy?.82:1));
const SW={x:slotFor(),v:0,to:0,on:false};tune(SW,.42,1);
let swPrev=SW.x,swRaf=0,swLast=0;
function sideRender(){
  /* under nothing the width stays 0 and the margin takes the rest (the gap to the board closes) */
  sideEl.style.width=Math.max(0,SW.x)+'px';sideEl.style.marginRight=SW.x<0?SW.x.toFixed(1)+'px':'';
  /* on its way to hidden or back (side.fade, from setHidden until the width rests), narrower than the rail, it fades
     with its width and is gone at nothing (important: the sidebar's entrance animation holds its opacity). A fold or
     an edge release that swings a little under the rail's width is not that: it looks as it always did */
  const rw=railW(),vis=!(side.fade||sideGone())||SW.x>=rw?1:Math.max(0,SW.x/rw);
  if(vis!==side.vis){side.vis=vis;if(vis<1)sideEl.style.setProperty('opacity',vis.toFixed(3),'important');else sideEl.style.removeProperty('opacity');}
  sideGoneSync();
  app.style.setProperty('--w',(side.dragging?side.liveW:sideW())+'px');
  app.style.setProperty('--rail',railW()+'px');
  edgeEl.style.transform=`translateX(${(side.pad+SW.x-2).toFixed(1)}px)`;
  let moved=false;for(const t of tiles)if(t.off||t.placedOff){t.placedOff=!!t.off;place(t);moved=true;}
  if(moved)drawLinks();
}
/* gone (not drawn, out of the keys' way) only while it is hidden and has closed; on its way back it is there at once,
   so the keys can go into it before the spring has moved */
function sideGoneSync(){const gone=!side.vis&&sideGone();if(gone!==side.gone){side.gone=gone;sideEl.style.visibility=gone?'hidden':'';}}
function sideTick(now){
  swRaf=0;let dt=Math.min(.064,(now-swLast)/1000);swLast=now;
  for(const t of tiles)if(t.k==null)tune(t,.4,1);
  while(dt>0){const h=Math.min(dt,1/240);
    if(SW.on){SW.v+=(-SW.k*(SW.x-SW.to)-SW.c*SW.v)*h;SW.x+=SW.v*h;}
    for(const t of tiles)if(t.off||t.ov){t.ov=(t.ov||0)+(-t.k*t.off-t.c*(t.ov||0))*h;t.off+=t.ov*h;}
    dt-=h;}
  if(SW.on&&Math.abs(SW.x-SW.to)<.3&&Math.abs(SW.v)<5){SW.x=SW.to;SW.v=0;SW.on=false;side.fade=false;}
  const d=SW.x-swPrev;swPrev=SW.x;
  for(const t of tiles){if(!side.dragging&&d&&!NARROW.matches)t.off=(t.off||0)-d;
    if(Math.abs(t.off||0)<.3&&Math.abs(t.ov||0)<5){t.off=0;t.ov=0;}}
  sideRender();
  if(SW.on||tiles.some(t=>t.off||t.ov))swRaf=requestAnimationFrame(sideTick);else sideSettled();
}
function sideKick(){if(!swRaf){swLast=performance.now();swRaf=requestAnimationFrame(sideTick);}}
/* the width has come to rest: one refit of the board (scrollbars, filled windows, terminals), the bar back on it */
function sideSettled(){if(!side.moving)return;side.moving=false;clampAll();saveLayout();watchSoon();if(ONB)onbPlace();}
/* windows that would end past the board's new right edge are pulled in by their own springs, from where they are */
function pullTiles(to){
  if(NARROW.matches)return;
  if(LAY.mode)layRefit();
  const bw=board.clientWidth-(to-SW.x);
  for(const t of tiles){if(t.saved||t.el.classList.contains('closing')||LAY.mode&&layIn(t))continue;
    const max=Math.max(0,bw-t.el.offsetWidth);if(t.x>max){t.off=(t.off||0)+t.x-max;t.x=max;}}
}
/* critically damped by default; a little bounce only when a fast drag release carried momentum */
function sideAim(to,v0){
  SW.to=to;if(v0!==undefined)SW.v=v0;
  const bouncy=Math.abs(v0||0)>400;tune(SW,.42,bouncy?.85:1);tuneTiles(bouncy);
  side.moving=true;pullTiles(to);
  if(RM.matches){SW.x=to;SW.v=0;SW.on=false;swPrev=to;for(const t of tiles){t.off=0;t.ov=0;}sideRender();for(const t of tiles)place(t);sideSettled();return;}
  SW.on=true;sideKick();
}
function setCollapsed(c){if(c===SIDE.collapsed)return;SIDE.collapsed=c;sideSave();app.classList.toggle('collapsed',c);onCollapse();sideAim(slotFor());}
function onCollapse(){rp.hide(true);closeCPop();hideGit();renderRail();railCur(true);}
const sideToggle=()=>setCollapsed(!SIDE.collapsed);
/* hide the sidebar completely, or bring it back as it was (the same spring; what showed fades as on a fold) */
function setHidden(h){h=!!h;if(h===SIDE.hidden)return;SIDE.hidden=h;side.fade=true;sideSave();app.classList.toggle('side-hidden',h);sideGoneSync();onCollapse();stab.sync();sideAim(slotFor());
  log.info('side',h?'sidebar hidden':'sidebar shown',{rail:SIDE.collapsed});}
/* the text size changed: the same widths at the new scale, at once */
function sideSized(){if(side.dragging)return;SW.on=false;SW.v=0;side.fade=false;SW.x=SW.to=swPrev=slotFor();sideRender();}
/* drag the edge: 1:1, rubber-banded past min and max, released into a spring carrying the drag's velocity */
{
  let sx=0,sw=0,samples=[],raw=0;
  edgeEl.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;e.preventDefault();try{edgeEl.setPointerCapture(e.pointerId);}catch{}
    side.pad=parseFloat(getComputedStyle(app).paddingLeft)||12;
    side.dragging=true;SW.on=false;sx=e.clientX;sw=SW.x;raw=sw;side.liveW=Math.max(SIDE_MIN*sk(),sw);samples=[[performance.now(),SW.x]];
    side.fromRail=SIDE.collapsed;if(SIDE.collapsed){SIDE.collapsed=false;app.classList.remove('collapsed');}
    app.classList.add('resizing');closeCPop();hideGit();
  });
  /* pointer moves are coalesced: one width (and layout) per frame */
  let moveX=0,moveRaf=0;
  const apply=()=>{moveRaf=0;if(!side.dragging)return;
    const min=SIDE_MIN*sk(),max=SIDE_MAX*sk();raw=sw+(moveX-sx);let w=raw;
    if(w<min)w=min-rubber(min-w,120);else if(w>max)w=max+rubber(w-max,120);
    side.liveW=clamp(min,w,max);SW.x=w;SW.v=0;swPrev=SW.x;
    const now=performance.now();samples.push([now,SW.x]);while(samples.length>2&&now-samples[0][0]>90)samples.shift();
    sideRender();};
  edgeEl.addEventListener('pointermove',e=>{if(!side.dragging)return;moveX=e.clientX;if(!moveRaf)moveRaf=requestAnimationFrame(apply);});
  const end=()=>{
    if(!side.dragging)return;if(moveRaf){cancelAnimationFrame(moveRaf);apply();}side.dragging=false;app.classList.remove('resizing');
    const [t0,x0]=samples[0],[t1,x1]=samples[samples.length-1];const v=t1>t0&&performance.now()-t1<60?(x1-x0)/((t1-t0)/1000):0;
    SIDE.w=clamp(SIDE_MIN,raw/sk(),SIDE_MAX);sideSave();
    if(side.fromRail)onCollapse();
    sideAim(sideW(),v);
  };
  edgeEl.addEventListener('pointerup',end);edgeEl.addEventListener('pointercancel',end);
  /* keys: side.edge */
  edgeEl.addEventListener('dblclick',()=>HK_RUN['side.edge']());
  window.addEventListener('resize',()=>{side.pad=parseFloat(getComputedStyle(app).paddingLeft)||12;sideRender();});
}

/* ---- the rail: one small card per project (REPOS): letters in its color, name, and one line with what matters most
   now (round 104 A, 2026-12-28) ---- */
const railChips=new Map();let curTop=null;
const chipCode=n=>{const parts=n.replace(/([a-z])([A-Z])/g,'$1 $2').split(/[\s_.\-]+/).filter(Boolean);
  const c=parts.length>1?parts[0][0]+parts[1][0]:(n.replace(/[^\p{L}\p{N}]/gu,'')||n).slice(0,2);return c.toUpperCase();};
/* a project's chip: its project color when the path is inside a project (one color per project everywhere) */
const projChip=(n,p)=>`<span class="chip" style="--c:${p?pathColor(p):hashColor(n)}" aria-hidden="true">${esc(chipCode(n))}</span>`;
/* a project's changes as [{path, st}] (the app keeps them per project; the demo has CHG only) */
function repoChanges(r){
  if(REAL)return[...r.chg.entries()].map(([k,o])=>({path:o.path||k,st:o.st}));
  return[...CHG.entries()].filter(([k,o])=>inRepo(r,o.path||k)).map(([k,o])=>({path:o.path||k,st:o.st}));
}
/* ---- project colors: every git project gets one color of the palette, kept (canvas-terminal-project-colors) so it
   never changes; a new project takes the slot its path hashes to, or the next one no other project has, until the
   palette runs out. The rail chip, a dot on the project's row (folders inside it take the color too, through
   --fc; no dot of their own) and the border and scrollbar thumbs of every terminal and Claude window inside it. */
const PROJ_KEY='canvas-terminal-project-colors';
const PROJ_C=(()=>{const v=store.get(PROJ_KEY);return v&&typeof v==='object'&&!Array.isArray(v)?v:{};})();
/* the store stays under 300 projects; never one that is known now or has a window open */
function projTrim(){const keys=Object.keys(PROJ_C);if(keys.length<=300)return;
  const live=new Set([...REPOS.values()].map(r=>FS.norm(r.top))),open=k=>tiles.some(t=>t.cwd&&(FS.norm(t.cwd)===k||FS.norm(t.cwd).startsWith(k+FS.sep)));
  for(const k of keys){if(Object.keys(PROJ_C).length<=300)break;if(!live.has(k)&&!open(k))delete PROJ_C[k];}}
const projHash=s=>{let h=2166136261;for(const ch of s){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)>>>0;}return h;};
function projColor(top){const k=FS.norm(top);let i=PROJ_C[k];
  if(!Number.isInteger(i)||!PALETTE[i]){const used=new Set();for(const r of REPOS.values()){const o=FS.norm(r.top);if(o!==k&&Number.isInteger(PROJ_C[o]))used.add(PROJ_C[o]);}
    const N=PALETTE.length,h=projHash(k)%N;i=h;for(let d=0;d<N;d++)if(!used.has((h+d)%N)){i=(h+d)%N;break;}
    PROJ_C[k]=i;projTrim();store.set(PROJ_KEY,PROJ_C);}
  return PALETTE[i];}
const projOf=p=>p?repoFor(p):null;
/* the color for anything at a path: its project's, else the old color from the name */
const pathColor=p=>{const r=projOf(p);return r?projColor(r.top):hashColor(baseName(p||''));};
/* the border ring color: each palette color brought to at least 3:1 against the window glass (#1c1c24), first by
   opacity, then (the dark indigo) by mixing in white */
const PROJ_RING=new Map();
function projRing(c){let v=PROJ_RING.get(c);if(!v){v=`light-dark(${projRingOn(c,'#ffffff','black')},${projRingOn(c,'#1c1c24','white')})`;PROJ_RING.set(c,v);}return v;}
function projRingOn(c,on,to){
  const lin=x=>{x/=255;return x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4);},rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
  const bg=rgb(on),far=to==='white'?255:0,L=a=>.2126*lin(a[0])+.7152*lin(a[1])+.0722*lin(a[2]),lb=L(bg),cr=a=>{const l=L(a);return(Math.max(l,lb)+.05)/(Math.min(l,lb)+.05);};
  const col=rgb(c),mix=(a,t)=>a.map((x,i)=>x*t+bg[i]*(1-t)),white=(a,t)=>a.map(x=>x+(far-x)*t);
  let alpha=.6;while(alpha<1&&cr(mix(col,alpha))<3)alpha+=.05;alpha=Math.min(1,alpha);
  let w=0;while(w<.6&&cr(white(col,w))<3)w+=.05;
  return w>0?`color-mix(in srgb,${c} ${Math.round((1-w)*100)}%,${to})`:`color-mix(in srgb,${c} ${Math.round(alpha*100)}%,transparent)`;}
/* a terminal or Claude window inside a project: the project's color on its border and its scrollbars */
function tileProj(t){if(t.kind!=='term'&&t.kind!=='agent')return;const r=projOf(t.cwd),c=r?projColor(r.top):'';
  if(t.el.classList.contains('proj')!==!!r)t.el.classList.toggle('proj',!!r);
  if(r){if(t.el.style.getPropertyValue('--pc')!==c){t.el.style.setProperty('--pc',c);t.el.style.setProperty('--pb',projRing(c));}}
  else{t.el.style.removeProperty('--pc');t.el.style.removeProperty('--pb');}
  /* a terminal's own accent (title, link line, ping, drop highlight) is its project's color too; Claude windows keep theirs */
  if(t.kind==='term'&&!t.ai){const a=c||t.color0||t.color;t.color0??=t.color;if(t.color!==a){t.color=a;t.el.style.setProperty('--c',a);drawLinks();}}}
/* the project rows: a dot in the project's color, and --fc for the folders inside */
function projPaint(){const tops=new Set(),rows=new Map();
  for(const row of document.querySelectorAll('#tree .row'))rows.set(FS.norm(row.dataset.path),row);
  for(const r of REPOS.values()){const k=FS.norm(r.top),c=projColor(r.top);tops.add(k);
    if(k===FS.norm(rootPath)){$('#tree').style.setProperty('--fc',c);continue;}
    const row=rows.get(k);if(!row)continue;const li=row.parentElement;if(li.style.getPropertyValue('--fc')!==c)li.style.setProperty('--fc',c);
    let d=row.querySelector('.pdot');if(!d){d=document.createElement('span');d.className='pdot';d.setAttribute('aria-hidden','true');row.querySelector('.nm').after(d);}
    if(d.style.getPropertyValue('--pc')!==c)d.style.setProperty('--pc',c);rmMarks(row,r);}
  if(!tops.has(FS.norm(rootPath)))$('#tree').style.removeProperty('--fc');
  /* the Fleet Deck's drawer shows one project: its folders wear that project's color */
  if(DECK?.on){const r=DECK.top&&REPOS.get(FS.norm(DECK.top));if(r)$('#tree').style.setProperty('--fc',projColor(r.top));else if(!tops.has(FS.norm(rootPath)))$('#tree').style.removeProperty('--fc');}
  for(const d of document.querySelectorAll('#tree .pdot')){const row=d.closest('.row');if(!tops.has(FS.norm(row.dataset.path))){d.remove();row.parentElement.style.removeProperty('--fc');}}
  for(const m of document.querySelectorAll('#tree .row>.rmk')){const row=m.parentElement;if(!tops.has(FS.norm(row.dataset.path))){m.remove();row._rmk='';}}
  /* the marks' column (see .rm-col) */
  let rn=0;for(const m of document.querySelectorAll('#tree .row>.rmk'))rn=Math.max(rn,m.childElementCount);
  $('#tree').style.setProperty('--rn',rn);$('#tree').classList.toggle('rm-col',rn>0);
  tiles.forEach(tileProj);}
/* the rail lists the projects in use (one with a window, an unsaved edit, changes not committed or commits not pushed) and
   the favorites, always. Order, as in the deck: those with a window, then the favorites, then the rest, each by name.
   A git project inside another card's folder (C:\Code\Tools\qwen holds runtime) is that card's business: it shows only
   while it has a window, as that card (qwen) (the user, 2027-01-02). railIts: the deck's cards at the last renderRail */
let railIts=[];
/* the rail card git project r belongs to: the deck's card that holds it, else itself */
const railOwn=r=>deckBestOf(r.top)||r.top,railNested=r=>FS.norm(railOwn(r))!==FS.norm(r.top);
const deckBestOf=p=>railIts.length?deckBest(p,railIts):null;
/* the cards a path counts for, as keys with their tops: its favorite (a plain folder too) first, then its project's */
function railTopsAt(p){const out=new Map();if(!p)return out;
  const f=deckBestOf(p),r=projOf(p);if(f&&deckIsFav(f))out.set(FS.norm(f),f);
  if(r){const o=railOwn(r);out.set(FS.norm(o),o);}
  return out;}
function railCards(){const cards=new Map(),put=(k,top)=>{let c=cards.get(k);if(!c)cards.set(k,c={k,top,name:baseName(top),rank:2});return c;};
  for(const it of railIts)if(deckIsFav(it.top))put(FS.norm(it.top),it.top).rank=1;
  for(const t of tiles)for(const [k,top] of railTopsAt(t.cwd||t.path))put(k,top).rank=0;
  const own=r=>{if(!railNested(r))put(FS.norm(r.top),railOwn(r));};
  if(peek?.v?.dirty){const r=projOf(peek.path);if(r)own(r);}
  for(const r of REPOS.values())if((REAL?r.chg.size:repoChanges(r).length)>0||(r.ahead||0)>0)own(r);
  return[...cards.values()].sort((a,b)=>a.rank-b.rank||NAME_CMP.compare(a.name,b.name));}
let railQ=0;const railSoon=()=>{if(!railQ)railQ=requestAnimationFrame(()=>{railQ=0;renderRail();});};
function renderRail(){
  railIts=DECK?.on&&DECK.ents?deckProjects().groups.flatMap(g=>g.items):[];
  const box=$('#rail-chips'),want=new Set();let prev=null;
  for(const {k,top,name:n} of railCards()){want.add(k);let b=railChips.get(k);
    if(!b||b.dataset.top!==top){b?.remove();b=document.createElement('button');b.className='chip';b.dataset.top=top;b.innerHTML=`<span class="rm">${esc(chipCode(n))}</span><span class="rn">${esc(n)}</span><span class="rs"><i></i><span class="rt"></span></span>`;railChips.set(k,b);}
    const pc=projColor(top);if(b.style.getPropertyValue('--c')!==pc)b.style.setProperty('--c',pc);
    const next=prev?prev.nextSibling:box.firstChild;if(b!==next)box.insertBefore(b,next);prev=b;}
  for(const [k,b] of railChips)if(!want.has(k)){b.remove();railChips.delete(k);}
  /* the safety net for projects that went without a trace (repoSweep) */
  repoSweep();
  projPaint();
  railCur(true);
  if(gA&&gA.isConnected&&gpEl.classList.contains('on'))showGit(gA,true);else if(gA&&!gA.isConnected)hideGit();
  svPaintRail(svState());
  deckPaint();
}
/* what a card's line says, as [kind, text]: an agent that needs the user, a failure, one at work, one that finished,
   the dev server, then changed files, open windows, commits to push; a favorite may have nothing to say. r: the card's git
   project, null for a favorite that is a plain folder */
function railSay(top,r,s,wins){
  const is=st=>wins.some(t=>t.kind==='agent'?t.ag?.st===st&&!(st==='waiting'&&ckKeeper(t)):t.ai&&t.state!=='dead'&&t.aiSt===st),n=r?repoChanges(r).length:0;
  if(is('waiting'))return['need','Needs you'];
  if(is('failed'))return['fail','Failed'];
  if(r&&rmOf(r)?.ci?.state==='fail')return['fail','CI failed'];
  if(is('working'))return['work','Working'];
  if(is('done'))return['done','Finished'];
  if(s)return['srv',s.port?':'+s.port:'Starting'];
  if(n)return['chg',n+' changed'];
  if(wins.length)return['idle',wins.length+' open'];
  if(r?.ahead)return['idle',r.ahead+' to push'];
  if(peek?.v?.dirty&&railTopsAt(peek.path).has(FS.norm(top)))return['idle','Unsaved'];
  return['idle',r?'Clean':'Folder'];}
/* the cards' lines, from svPaintRail (best: each project's dev server); the DOM is touched only when a line changed. A
   server the line does not name keeps a dot in the card's corner, so its card and preview stay one move away */
function railPaint(best){
  const by=new Map();for(const t of tiles)for(const k of railTopsAt(t.cwd||t.path).keys()){if(by.has(k))by.get(k).push(t);else by.set(k,[t]);}
  for(const [k,b] of railChips){const top=b.dataset.top,r=REPOS.get(k)||null;
    const s=best.get(k),[st,say]=railSay(top,r,s,by.get(k)||[]),sig=[st,say,s?.k,s?.st,s?.port].join('\u0001');if(b._sig===sig)continue;b._sig=sig;
    const l=b.querySelector('.rs'),tx=l.querySelector('.rt'),own=st==='srv';let d=b.querySelector(':scope>.sv-dot');
    const tip=s?(s.st==='running'?'Dev server on '+svHostPort(s.url):'Dev server starting')+'. Rest here for its card, click to preview':'';
    l.className='rs '+st;l.firstChild.className=own?'sv-dot '+s.st:'';tx.textContent=say;
    if(own){l.dataset.svk=s.k;l.dataset.tip=tip;}else{delete l.dataset.svk;delete l.dataset.tip;}
    if(s&&!own){if(!d){d=document.createElement('span');d.setAttribute('aria-hidden','true');b.appendChild(d);}d.className='sv-dot '+s.st;d.dataset.svk=s.k;d.dataset.tip=tip;}else d?.remove();
    b.setAttribute('aria-label',baseName(top)+', '+(own?'dev server '+say:say));}
}
/* the current project (the front window's, its favorite folder first, else the sidebar root's) gets the ring on its card */
function railCur(force){
  const p=front&&(front.cwd||front.path),at=p?[...railTopsAt(p).keys()][0]:null,r=at?null:repoFor(rootPath),k=at||(r?FS.norm(r.top):null);
  if(k===curTop&&!force)return;curTop=k;for(const [kk,b] of railChips)b.classList.toggle('cur',kk===k);
}

/* ---- rail peek: a chip click shows the whole sidebar as glass over the board, at that project (resting on the
   rail does not: only a click opens it). The sidebar's own contents move into the overlay while it shows (same
   rows, same state) and back once it has faded. ---- */
let peekDrag=false;
const sideBtn=$('#side-btn');
const SIDE_ICON=sideBtn.innerHTML,SIDE_ON_ICON=SIDE_ICON.replace('</svg>','<path d="M3.9 6.2a2.6 2.6 0 0 1 2.6-1.7h3v15h-3a2.6 2.6 0 0 1-2.6-1.7z" fill="currentColor" stroke="none" opacity=".55"/></svg>');
function sideBtnState(){const inPeek=sideFull.parentElement===rpeekEl;sideBtn.innerHTML=inPeek?SIDE_ON_ICON:SIDE_ICON;
  sideBtn.dataset.tl=inPeek?'Keep the sidebar open':'Collapse to rail';hkHint(sideBtn);sideBtn.setAttribute('aria-label',sideBtn.dataset.tl);}
/* moving the sidebar's contents (into the peek or back) keeps the tree's scroll and the focus inside it */
function moveSideFull(to,before){
  const tree=$('#tree'),top=tree.scrollTop,left=tree.scrollLeft,a=document.activeElement,had=sideFull.contains(a)&&a!==document.body;
  to.insertBefore(sideFull,before||null);tree.scrollTop=top;tree.scrollLeft=left;
  if(had&&a.isConnected)a.focus({preventScroll:true});sideBtnState();
}
const rp=(()=>{let hideT=0,backT=0;const p={on:false};
  const back=()=>{if(!p.on&&sideFull.parentElement!==sideEl)moveSideFull(sideEl,railEl);};
  /* a field being typed in (or anything reached with the keyboard) inside the peek keeps it open too */
  const typing=()=>{const a=document.activeElement;return !!a&&rpeekEl.contains(a)&&(a.matches('input,textarea,select')||a.matches(':focus-visible'));};
  p.hold=()=>!!cpAnchor||(!!gA&&rpeekEl.contains(gA))||!!menu||dialogOpen||!!renaming||peekDrag||typing();
  p.show=focus=>{clearTimeout(hideT);clearTimeout(backT);stab.hide();
    if(sideFull.parentElement!==rpeekEl)moveSideFull(rpeekEl);
    if(!p.on){p.on=true;rpeekEl.classList.add('on');if(gA&&!rpeekEl.contains(gA))hideGit();watchSoon();}
    if(focus)focusProject(focus);};
  p.hide=instant=>{clearTimeout(hideT);if(!p.on){if(instant)back();return;}p.on=false;rpeekEl.classList.remove('on');
    if(gA&&rpeekEl.contains(gA))hideGit();clearTimeout(backT);if(instant)back();else backT=setTimeout(back,220);};
  /* the pointer left and nothing holds it open: close after the grace delay */
  p.release=()=>{clearTimeout(hideT);if(!p.on||p.hold()||rpeekEl.matches(':hover'))return;hideT=setTimeout(()=>{if(!p.hold()&&!rpeekEl.matches(':hover'))p.hide();},220);};
  rpeekEl.addEventListener('pointerenter',()=>clearTimeout(hideT));
  rpeekEl.addEventListener('pointerleave',()=>p.release());
  return p;})();
/* a menu, a rename or a dialog (which held the peek open) has closed */
function peekRelease(){if(rp.on)rp.release();}
/* a project row brought into view: opened, glowing, scrolled to */
function focusProject(top){
  /* the Fleet Deck: the project's drawer (a project inside another: that one's drawer at its folder) */
  if(DECK?.on){const c=deckTopOf(top);if(c)deckStep(c,deckRel(c,top),'reveal');return;}
  const row=rowFor(top);if(!row)return;
  if(row.classList.contains('dir')&&!row.classList.contains('open'))row._open?.();
  row.classList.remove('glow');void row.offsetWidth;row.classList.add('glow');
  const tree=$('#tree'),r=row.getBoundingClientRect(),tr=tree.getBoundingClientRect();
  if(r.top<tr.top||r.bottom>tr.bottom)tree.scrollTop+=r.top-tr.top-tr.height/3;
}
/* a project from a popover: the peek (rail) or its row (open sidebar) */
function openProject(top){if(SIDE.collapsed||sideGone())rp.show(top);else focusProject(top);}
railEl.addEventListener('click',e=>{const c=e.target.closest('.chip');if(c){hideGit();rp.show(c.dataset.top);}});
/* the peek opens under the pointer; a pointer that leaves the rail without ever crossing the peek lets it go too */
railEl.addEventListener('pointerleave',e=>{if(rp.on&&!rpeekEl.contains(e.relatedTarget))rp.release();});
$('#rail-show').addEventListener('click',()=>{closeCPop();hideGit();setCollapsed(false);});
sideBtn.addEventListener('click',()=>{closeCPop();hideGit();if(sideFull.parentElement===rpeekEl){rp.hide(true);setHidden(false);setCollapsed(false);}else sideToggle();});
/* a drag out of the peek keeps it open until the drop */
rpeekEl.addEventListener('dragstart',()=>{peekDrag=true;});
document.addEventListener('dragend',()=>{if(peekDrag){peekDrag=false;rp.release();}});
document.addEventListener('drop',()=>{if(peekDrag){peekDrag=false;setTimeout(()=>rp.release(),0);}},true);
/* a press anywhere else closes the peek (after a menu from it, say) */
document.addEventListener('pointerdown',e=>{if(!rp.on)return;const t=e.target;
  if(rpeekEl.contains(t)||railEl.contains(t)||gpEl.contains(t)||cpEl.contains(t)||menu?.contains(t)||subMenu?.contains(t)||t.closest?.('.dlg,.dlg-scrim'))return;rp.hide();},true);

/* ---- the arrow tab of a hidden sidebar. It fades in on the window's left edge while the pointer rests there (a strip
   14 px wide over the middle 40% of the height) and a click brings the sidebar back as it was. The strip is no element,
   so nothing covers a window's edge there, and a held button (a window being moved or resized) or a dragged file never
   shows the tab. The pointer listener exists only while the sidebar is hidden, and it only compares numbers until the
   pointer enters or leaves the strip. ---- */
const stab=(()=>{const el=$('#side-tab'),REST=140,GRACE=220,STRIP=14;let on=false,inside=false,armed=false,inT=0,outT=0;
  const show=()=>{inT=0;if(!inside||!sideGone()||rp.on||dialogOpen)return;on=true;el.classList.add('on');};
  const hide=()=>{clearTimeout(inT);clearTimeout(outT);inT=outT=0;inside=false;if(on){on=false;el.classList.remove('on');}};
  const out=()=>{inside=false;clearTimeout(inT);inT=0;if(on&&!outT)outT=setTimeout(hide,GRACE);};
  const move=e=>{
    const onTab=on&&el.contains(e.target);
    /* not from a window that stands at the board's left edge, nor from its resize edge (which reaches into the
       strip): there the pointer is the window's. The few pixels left of it are the strip's */
    const hit=onTab||(e.buttons===0&&e.clientX<=STRIP&&Math.abs(e.clientY-innerHeight/2)<=innerHeight*.2&&!e.target.closest?.('.tile'));
    if(hit===inside)return;
    if(!hit){out();return;}
    inside=true;clearTimeout(outT);outT=0;if(!on&&!inT)inT=setTimeout(show,REST);
  };
  const sync=()=>{const want=sideGone();if(!want)hide();if(want===armed)return;armed=want;
    const f=want?'addEventListener':'removeEventListener';
    document[f]('pointermove',move,{passive:true});document.documentElement[f]('pointerleave',out);document[f]('dragstart',hide,true);};
  /* keys: app.side-hide */
  el.addEventListener('click',()=>{hide();HK_RUN['app.side-hide']();});
  NARROW.addEventListener('change',()=>{if(SIDE.hidden){sideSized();sync();}});
  /* pending: the rest timer runs (the tab is about to show); leaving: the leave timer runs (it is about to go) */
  return{sync,hide,get on(){return on;},get pending(){return !!inT;},get leaving(){return !!outT;}};})();
/* the sidebar's own right-click menu (its header and other parts with no menu of their own, the rail, the peek): fold or
   unfold, and hide. The app's empty-space menu ends with Hide sidebar too. */
const SIDE_MENU_IC={fold:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3.5"/><path d="M9.5 4.5v15"/></svg>',
  hide:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3.5"/><path d="M13.5 9l-3 3 3 3"/></svg>'};
/* the header's own button (round 112 C); a hidden sidebar comes back from the edge tab or the shortcut */
/* keys: app.side-hide */
$('#side-hide-btn').addEventListener('click',()=>HK_RUN['app.side-hide']());
const sideHideItem=()=>[SIDE_MENU_IC.hide,'Hide sidebar','#98989D',()=>HK_RUN['app.side-hide'](),hkSub('app.side-hide')];
function sideMenu(x,y){
  const peek=rp.on,fold=[SIDE_MENU_IC.fold,peek?'Keep the sidebar open':SIDE.collapsed?'Show sidebar':'Collapse to rail','#98989D',()=>HK_RUN['app.sidebar'](),hkSub('app.sidebar')];
  openMenu(x,y,{title:'Sidebar',noShells:true,groups:[{items:sideGone()?[fold]:[fold,sideHideItem()]}]});
}
for(const el of [sideEl,rpeekEl])el.addEventListener('contextmenu',e=>{
  if(e.defaultPrevented||e.target.closest('input,textarea,.row'))return;e.preventDefault();sideMenu(e.clientX,e.clientY);});

