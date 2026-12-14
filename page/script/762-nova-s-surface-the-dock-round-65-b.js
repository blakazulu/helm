/* ==================== Nova's surface: the dock (round 65 B) ====================
   What Nova shows lives in #surface beside her (spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md,
   the look mockups/round65/b-dock.html): a glass dock of chips, one per kind (NS_KINDS, nsReg), each opening its card.
   This part holds the dock: its parts (grip, chips, the tray of hidden chips, the tab left when the dock hides, the hint,
   the snap slot, the drop line), its saved layout (canvas-terminal-nova-dock, nsLoad / nsSave) and where it sits
   (nsPlaceDock), how the user moves it and its chips (nsDockDrag, nsChipDrag), hides chips or the whole dock
   (nsHideChip, nsSetHidden, the key nova.dock: nsDockKey), resets it (nsReset) and its menus (nsChipMenu, nsTrayMenu,
   nsDockMenu, Helm's openMenu). The dock is built on the first chip (nsChip) and not drawn while there is none (the
   tab still shows when the user hid it). Places are board pixels in the board's visible box, as Nova's; clampAll
   re-places it (nsClampAll). SET.nova off takes it all out of view (nsApply). Repaints coalesce in one frame
   (nsPaintSoon). Logs fixed words and kind keys only. */
const NS_KEY='canvas-terminal-nova-dock';
const NS_DEF=()=>({edge:'right',along:null,fx:.5,fy:.5,orient:'v',hidden:false,order:[],hide:[],geo:{},pinned:[]});
const NS_EDGES=['right','left','top','bottom','free'];
/* at the 16 px text size; they scale with nsK() */
const NS_MINW=250,NS_MAXW=680,NS_MINH=140,NS_DW=60,NS_GAP=6,NS_SNAP=56;
const NS_KINDS={};
const NS={el:null,cs:null,tray:null,tab:null,hint:null,snap:null,drop:null,layer:null,S:NS_DEF(),chips:new Map(),seq:0,z:10,noClick:0,raf:0,dirty:new Set(),saveT:0,skew:0,
  sep:null,tsep:null,db:{l:0,t:0,w:0,h:0},dockAnim:null,hintT:0,trayShut:0};
/* a kind: {title, icon, color, w, h?, live?, has?, label, tip, meta, body, chip?, line, params, act, nd, maxw?, menu?, open?, init?,
   hand?, ground?, always?} (h: an auto-placed card's height at the 16 px text size; ground(turn): web sources came for that
   reply's turn (novaGrounding), so a card showing it can take them through nsSources; menu: the chip menu's own
   items; open: runs when its card opens; init: runs once from nsInit, after the saved layout is read, so a kind that
   brings its chip back at start lands it in the user's dock; hand: the label of the item that opens its card from
   Nova's menu and the dock's, nsHandItems; always: its chip is always in the dock, made at start (nsInit) and never
   taken away by its card's Close or a talk's end (pad, time, answer, news and digest, the user's 2026-12-14 rulings)). Turn numbers count from 0 in every talk, so a kind that keeps a turn keeps
   the talk too (NOVA.sess) and takes ground(turn) only for its own talk. A show call without args is a read: nsShowTool
   skips the schema check for it, so a kind whose params have required fields must treat {} as a read in its act */
function nsReg(kind,def){NS_KINDS[kind]=def;}
/* the clock the surface goes by; tests move it with NS.skew */
const nsClock=()=>Date.now()+NS.skew;
const nsK=()=>(SET.size||16)/16;
/* a kind's name for the log: a key of NS_KINDS, else 'other' */
const nsKindLog=k=>Object.hasOwn(NS_KINDS,k)?k:'other';
/* a damped spring (stiffness 200, damping 24) as a CSS linear() easing, so it runs off the main thread */
const NS_SP=(()=>{const k=200,c=24,w0=Math.sqrt(k),z=c/(2*w0),dur=Math.min(1.4,-Math.log(.002)/(z*w0)),n=48,wd=w0*Math.sqrt(Math.max(1e-6,1-z*z)),pts=[];
  for(let i=0;i<=n;i++){const t=i/n*dur;pts.push(+(z<1?1-Math.exp(-z*w0*t)*(Math.cos(wd*t)+z*w0/wd*Math.sin(wd*t)):1-Math.exp(-w0*t)*(1+w0*t)).toFixed(4));}
  pts[n]=1;return{easing:`linear(${pts.join(',')})`,dur:Math.round(dur*1000)};})();
const NS_OUT='cubic-bezier(.23,1,.32,1)';
const nsSv=p=>`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const NS_IC={chev:nsSv('<path d="M6 3.5l4.5 4.5L6 12.5"/>'),
  dots:'<svg viewBox="0 0 16 10" fill="currentColor" aria-hidden="true"><circle cx="3" cy="2.5" r="1.3"/><circle cx="8" cy="2.5" r="1.3"/><circle cx="13" cy="2.5" r="1.3"/><circle cx="3" cy="7.5" r="1.3"/><circle cx="8" cy="7.5" r="1.3"/><circle cx="13" cy="7.5" r="1.3"/></svg>',
  eyeoff:nsSv('<path d="M2 8s2.2-4.5 6-4.5S14 8 14 8s-2.2 4.5-6 4.5S2 8 2 8z"/><circle cx="8" cy="8" r="1.8"/><path d="M2.5 13.5l11-11"/>'),
  pin:nsSv('<path d="M5.8 2h4.4l-.6 4.2 2.2 2.1v1.2H4.2V8.3l2.2-2.1z"/><path d="M8 9.5V14"/>'),
  eye:nsSv('<path d="M2 8s2.2-4.5 6-4.5S14 8 14 8s-2.2 4.5-6 4.5S2 8 2 8z"/><circle cx="8" cy="8" r="1.8"/>'),
  reset:nsSv('<path d="M3.2 8a4.8 4.8 0 1 0 1.4-3.4M3.2 2.6v2.6h2.6"/>'),
  dock:nsSv('<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M10.5 2.5v11"/>'),
  open:nsSv('<rect x="2.5" y="3.5" width="11" height="9" rx="2"/><path d="M2.5 6.5h11"/>'),
  fit:nsSv('<path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3"/>'),
  sun:nsSv('<circle cx="8" cy="8" r="2.6"/><path d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M3.5 12.5l1.1-1.1M11.4 4.6l1.1-1.1"/>'),
  /* the plans family's mark (round 68 D and E: the plan and command cards) */
  plan:nsSv('<path d="M6.5 4h7M6.5 8h7M6.5 12h7"/><path d="M2.3 4l1 1 1.7-2M2.3 8l1 1 1.7-2"/><circle cx="3.3" cy="12" r="1"/>')};

/* ---- the saved layout: every field checked by type, a bad one falls back to its default (Review Focus 4) ---- */
function nsLoad(){
  const d=NS_DEF(),r=store.get(NS_KEY);
  if(r==null)return d;
  const reset=()=>log.info('nova','surface',{what:'reset store'});
  if(typeof r!=='object'||Array.isArray(r)){reset();return d;}
  const fin=v=>typeof v==='number'&&isFinite(v),strs=v=>Array.isArray(v)&&v.every(s=>typeof s==='string');
  let bad=false;
  const take=(k,ok,fix=v=>v)=>{if(!(k in r))return;if(ok(r[k]))d[k]=fix(r[k]);else bad=true;};
  take('edge',v=>NS_EDGES.includes(v));
  take('along',v=>v===null||fin(v),v=>v===null?null:clamp(0,v,1));
  take('fx',fin,v=>clamp(0,v,1));take('fy',fin,v=>clamp(0,v,1));
  take('orient',v=>v==='v'||v==='h');
  take('hidden',v=>typeof v==='boolean');
  take('order',strs,v=>[...new Set(v)]);take('hide',strs,v=>[...new Set(v)]);take('pinned',strs,v=>[...new Set(v)]);
  if('geo' in r){
    const g=r.geo;
    if(g&&typeof g==='object'&&!Array.isArray(g)){
      for(const [k,v] of Object.entries(g)){
        if(v&&typeof v==='object'&&fin(v.x)&&fin(v.y)&&fin(v.w)&&(v.h==null||fin(v.h)))d.geo[k]={x:v.x,y:v.y,w:v.w,h:v.h??null};
        else bad=true;
      }
    }else bad=true;
  }
  if(bad)reset();
  return d;
}
function nsWrite(){clearTimeout(NS.saveT);NS.saveT=0;store.set(NS_KEY,NS.S);}
/* written 300 ms after the last change, and on pagehide */
function nsSave(){clearTimeout(NS.saveT);NS.saveT=setTimeout(nsWrite,300);}
/* from novaInit: the kept layout; nothing is built until a chip exists */
function nsInit(){
  try{NS.S=nsLoad();}catch(e){NS.S=NS_DEF();log.error('nova','surface could not start',{reason:e?.message??String(e)});}
  addEventListener('pagehide',()=>{if(NS.saveT)nsWrite();});
  /* the user hid the dock: its tab shows from the start, also before any chip */
  if(NS.S.hidden){try{nsMount();}catch(e){log.error('nova','surface could not start',{reason:e?.message??String(e)});}}
  for(const [k,def] of Object.entries(NS_KINDS))if(def.init){try{def.init();}catch(e){log.error('nova','surface could not start',{kind:nsKindLog(k),reason:e?.message??String(e)});}}
  /* a pinned kind with no init of its own (the pad) gets its chip back at start, with no voice session and no gold
     dot (nothing new: quiet); a kind with nothing in it (has() false) gets none. The digest has an init (the demo's
     night) and its ring starts empty in the app, so a pinned digest brings no chip back there */
  for(const k of NS.S.pinned){
    const def=Object.hasOwn(NS_KINDS,k)?NS_KINDS[k]:null;if(!def||def.init||NS.chips.has(k))continue;
    if(def.has&&!def.has())continue;
    try{nsChip(k,{quiet:true});}
    catch(e){log.error('nova','surface could not start',{kind:nsKindLog(k),reason:e?.message??String(e)});}
  }
  /* the chips that are always there (To-dos, Time, Answer, News, Digest: the user, 2026-12-14), quiet, also with nothing in them */
  for(const [k,def] of Object.entries(NS_KINDS)){
    if(!def.always||NS.chips.has(k))continue;
    try{nsChip(k,{quiet:true});}
    catch(e){log.error('nova','surface could not start',{kind:nsKindLog(k),reason:e?.message??String(e)});}
  }
  nsTabSync();
}
/* the tab's gold dot goes once no chip is unseen */
function nsTabSync(){if(NS.tab&&![...NS.chips.values()].some(c=>c.unseen))NS.tab.classList.remove('new');}

/* ---- the elements ---- */
function nsMount(){
  if(NS.el)return;
  const dock=document.createElement('nav');dock.className='ns-dock ns-none';dock.setAttribute('aria-label','What Nova shows');
  dock.innerHTML=`<div class="ns-grip"><span class="ns-dots" title="Drag to move the dock">${NS_IC.dots}</span><button class="ns-hide" type="button" aria-label="Hide the dock" data-key="nova.dock" data-tip="Hide the dock">${NS_IC.chev}<span class="ns-tip">Hide the dock<kbd></kbd></span></button></div>`+
    `<span class="ns-sep"></span><div class="ns-cs"></div><span class="ns-sep" data-tray hidden></span>`+
    `<button class="ns-tray" type="button" hidden aria-label="Hidden chips" aria-haspopup="menu"><span class="ns-i">${NS_IC.eyeoff}</span><span class="ns-l">0 hidden</span><span class="dot"></span><span class="ns-tip">Hidden chips</span></button><i class="ns-drop"></i>`;
  NS.el=dock;NS.cs=dock.querySelector('.ns-cs');NS.tray=dock.querySelector('.ns-tray');NS.tsep=dock.querySelector('[data-tray]');NS.drop=dock.querySelector('.ns-drop');
  NS.sep=document.createElement('span');NS.sep.className='ns-sep';
  NS.layer=document.createElement('div');NS.layer.className='ns-layer';
  NS.snap=document.createElement('div');NS.snap.className='ns-snap';
  NS.tab=document.createElement('button');NS.tab.type='button';NS.tab.className='ns-tab';NS.tab.setAttribute('aria-label','Show the dock');
  NS.tab.dataset.key='nova.dock';NS.tab.dataset.tip='Show the dock';
  NS.tab.innerHTML=`${NS_IC.chev}<span class="dot"></span><span class="ns-tip">Show the dock<kbd></kbd></span>`;
  NS.hint=document.createElement('div');NS.hint.className='ns-hint';NS.hint.setAttribute('role','status');
  NS.hint.dataset.key='nova.dock';NS.hint.dataset.tl="Dock hidden. Bring it back from this tab, {k} or Nova's right-click menu.";
  surface.append(NS.layer,NS.snap,dock,NS.tab,NS.hint);
  for(const e of [dock.querySelector('.ns-hide'),NS.tab,NS.hint])hkHint(e);
  nsWire();nsWireDock();
  nsApply();
}
function nsChipEl(kind){
  const def=NS_KINDS[kind],b=document.createElement('button');
  b.type='button';b.className=nsInHub()?'ns-chip sm':'ns-chip';b.dataset.kind=kind;b.style.setProperty('--kc',def.color||'var(--gold)');
  b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded','false');
  b.innerHTML=`<span class="ns-i">${def.icon||''}</span><span class="ns-l" dir="auto"></span><span class="dot"></span><span class="pinmark">${NS_IC.pin}</span><span class="ns-tip"></span>`;
  return b;
}
/* the chip's label, tip and the kind's own touches (text from the kind goes in as text) */
function nsPaintChip(c){
  const def=NS_KINDS[c.kind];if(!def)return;
  const tip=String(def.tip()??'');
  c.btn.querySelector('.ns-l').textContent=String(def.label()??'');
  c.btn.querySelector('.ns-tip').textContent=tip;c.btn.setAttribute('aria-label',tip);
  c.btn.classList.toggle('pinned',NS.S.pinned.includes(c.kind));
  def.chip?.(c.btn);
}
/* the gold ring, twice; none with reduced motion */
function nsPing(el){
  if(!el||RM.matches)return;
  el.classList.remove('ping');void el.offsetWidth;el.classList.add('ping');setTimeout(()=>el.classList.remove('ping'),3100);
}
const nsHidden=k=>NS.S.hide.includes(k);
/* a kind's live hook: true or false, or a function asked each time (the plan, command and task cards are live only while
   something runs or waits on them) */
const nsLive=k=>{const v=NS_KINDS[k]?.live;if(typeof v!=='function')return !!v;try{return !!v();}catch{return false;}};
/* FLIP: the dock glides from where it was to its new place, and every chip inside it from where it was in the dock
   to where it now sits (its own move less the dock's, so nothing moves twice and the chips stay on the glass) */
function nsFlip(change){
  const d=NS.el,d0=d?d.getBoundingClientRect():null;
  const els=d?[...d.querySelectorAll('.ns-chip,.ns-tray,.ns-sep,.ns-grip')]:[],before=new Map(els.map(e=>[e,e.getBoundingClientRect()]));
  change();nsPlaceDock();nsLayout();
  if(RM.matches||!d)return;
  const o={duration:NS_SP.dur,easing:NS_SP.easing},d1=d.getBoundingClientRect();
  /* a dock that was not drawn (the first chip) or is not drawn now only appears or goes */
  const shown=d0.width>0&&d1.width>0,ddx=shown?d0.left-d1.left:0,ddy=shown?d0.top-d1.top:0;
  /* every new rect is read before anything animates (the dock's own move would show in its children's rects) */
  const moves=[];
  for(const [e,r] of before){
    if(!e.isConnected||e.hidden||!r.width)continue;
    const n=e.getBoundingClientRect(),dx=r.left-n.left-ddx,dy=r.top-n.top-ddy;
    if(Math.abs(dx)>.5||Math.abs(dy)>.5)moves.push([e,dx,dy]);
  }
  if(Math.abs(ddx)>.5||Math.abs(ddy)>.5)d.animate([{transform:`translate(${ddx}px,${ddy}px)`},{transform:'none'}],o);
  for(const [e,dx,dy] of moves)e.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],o);
}
/* the chips in the user's order; a leading live group (timers, reminders) keeps a separator after it while it leads;
   the tray "N hidden" at the end while any chip is hidden */
function nsRender(){
  if(!NS.el)return;
  const S=NS.S,at=k=>{const i=S.order.indexOf(k);return i<0?1e9:i;};
  const all=[...NS.chips.values()].sort((a,b)=>at(a.kind)-at(b.kind)||a.seq-b.seq);
  const vis=all.filter(c=>!nsHidden(c.kind));let k=0;while(k<vis.length&&nsLive(vis[k].kind))k++;
  const lead=k>0&&k<vis.length&&!vis.slice(k).some(c=>nsLive(c.kind)),nodes=[];
  vis.forEach((c,i)=>{if(i===k&&lead)nodes.push(NS.sep);nodes.push(c.btn);});
  NS.cs.replaceChildren(...nodes);
  const hid=all.filter(c=>nsHidden(c.kind));
  NS.tray.hidden=NS.tsep.hidden=!hid.length;
  NS.tray.querySelector('.ns-l').textContent=`${hid.length} hidden`;
  NS.tray.classList.toggle('new',hid.some(c=>c.unseen));
  NS.el.classList.toggle('ns-none',!NS.chips.size);
}
/* a kind's chip: made or refreshed; a new kind goes in after the live group; asked for, a hidden chip comes back. It
   springs in and pings; one the user did not ask for gets the gold dot (and the tab pings while the dock hides).
   o.quiet (a chip brought back at start: nothing new): no gold dot, nothing unseen, no ping, the tab untouched */
function nsChip(kind,o={}){
  const def=NS_KINDS[kind];if(!def)return null;
  nsMount();
  const S=NS.S,asked=!!o.asked,quiet=!!o.quiet;let c=NS.chips.get(kind);const fresh=!c;
  if(!c){c={kind,btn:nsChipEl(kind),card:null,unseen:false,seq:0,px:0,py:0,closing:0,shrink:null};NS.chips.set(kind,c);}
  /* shown again while its Close was taking it away: it stays */
  if(c.closing){c.closing=0;c.shrink?.cancel();c.shrink=null;}
  c.seq=++NS.seq;
  let changed=false;
  if(!S.order.includes(kind)){let k=0;while(k<S.order.length&&nsLive(S.order[k]))k++;S.order.splice(k,0,kind);changed=true;}
  const wasHidden=nsHidden(kind);
  if(asked&&wasHidden){S.hide=S.hide.filter(k=>k!==kind);changed=true;}
  nsPaintChip(c);
  nsFlip(()=>nsRender());
  if(nsHidden(kind)){if(!quiet){c.unseen=true;nsRender();nsPing(NS.tray);}}
  else{
    if((fresh||wasHidden)&&!RM.matches&&!S.hidden)c.btn.animate([{transform:'scale(.2)',opacity:0},{transform:'none',opacity:1}],{duration:NS_SP.dur,easing:NS_SP.easing});
    else if((fresh||wasHidden)&&RM.matches)c.btn.animate([{opacity:0},{opacity:1}],{duration:180});
    if(!quiet)nsPing(c.btn);
  }
  if(asked){c.btn.classList.remove('new');c.unseen=false;nsTabSync();}
  else if(!quiet){c.btn.classList.add('new');c.unseen=true;if(S.hidden&&NS.tab){NS.tab.classList.add('new');nsPing(NS.tab);}}
  nsRender();
  if(changed)nsSave();
  log.info('nova','surface',{what:'shown',kind:nsKindLog(kind),asked});
  return c;
}

/* ---- where the dock sits ---- */
const nsDims=()=>({w:board.clientWidth,h:board.clientHeight});
const nsIsH=()=>nsInHub()||NS.S.edge==='top'||NS.S.edge==='bottom'||(NS.S.edge==='free'&&NS.S.orient==='h');
function nsSide(){
  /* in the hub (763) the cards open above it */
  if(nsInHub())return 'above';
  const e=NS.S.edge;
  if(e==='right')return 'left';if(e==='left')return 'right';if(e==='top')return 'below';if(e==='bottom')return 'above';
  const {w,h}=nsDims(),d=NS.el;
  return nsIsH()?(d.offsetTop+d.offsetHeight/2>h/2?'above':'below'):(d.offsetLeft+d.offsetWidth/2>w/2?'left':'right');
}
/* a rect of an element in board pixels */
function nsRel(el){const r=el.getBoundingClientRect(),b=board.getBoundingClientRect();return{l:r.left-b.left,t:r.top-b.top,r:r.right-b.left,b:r.bottom-b.top,w:r.width,h:r.height};}
/* Nova's ball, when she is shown: {x, y, r} in board pixels */
function nsNova(){
  if(typeof novaVisible!=='function'||!novaVisible()||NOVA.x==null||NOVA.y==null)return null;
  return{x:NOVA.x,y:NOVA.y,r:novaBall(NOVA.cur||NOVA.size)};
}
/* along an edge: the range the dock may slide in, its default spot and its place across. The right edge starts below
   Nova's ball when she sits at that edge; the top stays left of her and her captions; the bottom sits above the bar
   of windows when the bar is down there */
function nsRange(ed,dw,dh){
  const {w,h}=nsDims(),g=NS_GAP*nsK(),nv=nsNova();
  if(ed==='right'){
    const lo=nv&&w-nv.x<=1.5*nv.r?Math.round(nv.y+nv.r+24):8,hi=h-8;
    return{lo,hi,size:dh,def:Math.max(lo,lo+(hi-lo-dh)/2),cross:w-dw-g};
  }
  if(ed==='left')return{lo:8,hi:h-8,size:dh,def:(h-dh)/2,cross:g};
  if(ed==='top'){
    let r=w-8;
    if(nv){r=Math.min(r,nv.x-nv.r);const cap=NOVA.cap;if(cap?.isConnected&&cap.offsetWidth){const c=nsRel(cap);if(c.t<h/2)r=Math.min(r,c.l);}}
    const hi=Math.max(8+dw,r-12);return{lo:8,hi,size:dw,def:8+(hi-8-dw)/2,cross:g};
  }
  let cross=h-dh-g;
  if(!strip.hidden){const s=nsRel(strip);if(s.t>h/2)cross=Math.min(cross,s.t-dh-g);}
  return{lo:8,hi:w-8,size:dw,def:(w-dw)/2,cross:Math.max(g,cross)};
}
/* the spot on an edge for a dock of dw x dh; along (0 to 1) within the range, null for the default */
function nsSlot(ed,dw,dh,along){
  const R=nsRange(ed,dw,dh),v=ed==='left'||ed==='right',{w,h}=nsDims();
  const a=clamp(6,along==null?R.def:R.lo+along*Math.max(0,R.hi-R.lo-R.size),Math.max(6,(v?h-dh:w-dw)-6));
  return v?{x:R.cross,y:a}:{x:a,y:R.cross};
}
function nsPlaceDock(){
  if(!NS.el)return;
  const d=NS.el,S=NS.S;
  /* in the hub's right wing (763): a flex child, nothing to place; its box for the cards, the side above */
  if(nsInHub()){d.classList.remove('h','gone');d.dataset.edge='hub';const r=nsRel(S.hidden?HUB.core:d);NS.db={l:r.l,t:r.t,w:r.w,h:r.h};d.dataset.side=NS.layer.dataset.side='above';nsPlaceTab();return;}
  /* while the dock slides away (nsSetHidden) it turns gone when the slide ends */
  d.classList.toggle('h',nsIsH());d.dataset.edge=S.edge;if(!NS.dockAnim)d.classList.toggle('gone',S.hidden);
  /* with no chip the dock is not drawn: the tab goes where a small dock would sit */
  const on=NS.chips.size>0,{w,h}=nsDims(),k=nsK(),dw=on?d.offsetWidth:(nsIsH()?120*k:NS_DW*k),dh=on?d.offsetHeight:(nsIsH()?NS_DW*k:120*k);
  const p=S.edge==='free'?{x:clamp(0,S.fx,1)*Math.max(0,w-dw),y:clamp(0,S.fy,1)*Math.max(0,h-dh)}:nsSlot(S.edge,dw,dh,S.along);
  const x=Math.round(p.x),y=Math.round(p.y);
  if(on){d.style.left=x+'px';d.style.top=y+'px';}
  NS.db={l:x,t:y,w:dw,h:dh};
  const sd=nsSide();d.dataset.side=sd;NS.layer.dataset.side=sd;
  nsPlaceTab();
}
/* the edge the tab sits at: the dock's, or for a free dock the nearest */
function nsTabEdge(){
  if(NS.S.edge!=='free')return NS.S.edge;
  const {w,h}=nsDims(),db=NS.db,cx=db.l+db.w/2,cy=db.t+db.h/2;
  const m={right:w-cx,left:cx,bottom:h-cy,top:cy};return Object.keys(m).reduce((a,b)=>m[a]<=m[b]?a:b);
}
const NS_ROT={right:0,bottom:90,left:180,top:-90};
function nsPlaceTab(){
  /* in the hub (763) there is no tab */
  if(nsInHub()){NS.tab.classList.remove('on');NS.tab.tabIndex=-1;NS.tab.setAttribute('aria-hidden','true');return;}
  const tab=NS.tab,ed=nsTabEdge(),{w,h}=nsDims(),v=ed==='left'||ed==='right',d=NS.el,k=nsK();
  tab.dataset.edge=ed;tab.classList.toggle('v',v);tab.classList.toggle('hz',!v);tab.classList.toggle('on',NS.S.hidden);
  /* out of the keys' way while the dock is shown */
  tab.tabIndex=NS.S.hidden?0:-1;if(NS.S.hidden)tab.removeAttribute('aria-hidden');else tab.setAttribute('aria-hidden','true');
  /* the tips name the key as it is bound now */
  const key=hkSub('nova.dock');for(const kb of [tab.querySelector('kbd'),d.querySelector('.ns-hide kbd')])if(kb.textContent!==key){kb.textContent=key;kb.hidden=!key;}
  const db=NS.db,cx=db.l+db.w/2,cy=db.t+db.h/2,half=28*k;
  tab.style.left=tab.style.right=tab.style.top=tab.style.bottom='';
  if(v)tab.style.top=Math.round(clamp(4,cy-half,Math.max(4,h-2*half-4)))+'px';else tab.style.left=Math.round(clamp(4,cx-half,Math.max(4,w-2*half-4)))+'px';
  tab.style[ed]='2px';
  tab.querySelector('svg').style.transform=`rotate(${NS_ROT[ed]+180}deg)`;
  d.querySelector('.ns-hide svg').style.transform=`rotate(${NS_ROT[ed]}deg)`;
}

/* ---- repaints: one frame for every kind that changed (the chip's label, tip and touches; the open card's meta and
   body), then one layout of the cards ---- */
function nsPaintSoon(kind){
  NS.dirty.add(kind);
  if(NS.raf)return;
  NS.raf=requestAnimationFrame(()=>{
    NS.raf=0;const ks=[...NS.dirty];NS.dirty.clear();
    let cards=false;
    for(const k of ks){
      const c=NS.chips.get(k),def=NS_KINDS[k];if(!c||!def)continue;
      nsPaintChip(c);
      if(c.card){nsCardPaint(c);cards=true;}
    }
    /* a card whose content grew or shrank: placed again, so it stays inside the board (Review Focus 1) */
    if(cards)nsLayout();
  });
}

/* ---- Nova's switch and the board's size ---- */
/* SET.nova off takes the dock, the tab, the hint and the cards out of view; on brings them back in place */
function nsApply(){
  if(!NS.el)return;
  const off=SET.nova===false;
  for(const e of [NS.el,NS.tab,NS.hint,NS.layer])e.classList.toggle('ns-off',off);
  /* into the hub's right wing or out of it (763) */
  nsHubSync();
  if(!off){nsPlaceDock();nsLayout();}
}
/* from clampAll: the board changed size */
function nsClampAll(){
  if(!NS.el||SET.nova===false)return;
  nsPlaceDock();
  nsLayout();
}

/* ---- moving the chips and the dock (round 65 B) ---- */
/* the kinds in the dock as it shows them now */
const nsVisKinds=()=>[...NS.cs.querySelectorAll('.ns-chip')].map(b=>b.dataset.kind);
/* the shown chips in a new sequence: they take the places the shown kinds had in S.order, so hidden kinds and kinds
   with no chip now keep theirs */
function nsReorder(vis){
  const S=NS.S;for(const k of vis)if(!S.order.includes(k))S.order.push(k);
  const at=[];S.order.forEach((k,i)=>{if(vis.includes(k))at.push(i);});
  at.forEach((p,j)=>{S.order[p]=vis[j];});
}
/* a chip dragged along the dock (past 5 px): it lifts and follows the pointer along the dock, a gold line shows where it
   lands, the others glide to their places on the drop (FLIP) */
function nsChipDrag(c,e){
  const ch=c.btn;let others=[],v=true,idx=null,from=0;
  nsTrack(e,{th:5,
    start(){v=!nsIsH();const all=[...NS.cs.querySelectorAll('.ns-chip')];from=all.indexOf(ch);
      others=all.filter(o=>o!==ch).map(o=>({o,r:o.getBoundingClientRect()}));
      ch.classList.add('lift');NS.el.classList.add('drag');},
    move(dx,dy,ev){
      if(!ch.isConnected)return;
      ch.style.transform=v?`translate(0,${Math.round(dy)}px) scale(1.06)`:`translate(${Math.round(dx)}px,0) scale(1.06)`;
      if(!others.length){NS.drop.classList.remove('on');return;}
      const p=v?ev.clientY:ev.clientX;idx=others.filter(({r})=>(v?r.top+r.height/2:r.left+r.width/2)<p).length;
      const dk=NS.el.getBoundingClientRect();let at;
      if(idx===0){const r=others[0].r;at=(v?r.top-dk.top:r.left-dk.left)-4;}
      else{const r=others[idx-1].r;at=(v?r.bottom-dk.top:r.right-dk.left)+2;}
      const dr=NS.drop;
      dr.style.translate=v?`${Math.round((NS.el.clientWidth-dr.offsetWidth)/2)}px ${Math.round(at)}px`:`${Math.round(at)}px ${Math.round((NS.el.clientHeight-dr.offsetHeight)/2)}px`;
      dr.classList.toggle('on',idx!==from);},
    end(){
      NS.drop.classList.remove('on');NS.el.classList.remove('drag');
      const moved=idx!=null&&idx!==from&&NS.chips.get(c.kind)===c&&ch.isConnected;
      nsFlip(()=>{
        ch.style.transform='';ch.classList.remove('lift');
        if(moved){const vis=others.filter(x=>x.o.isConnected).map(x=>x.o.dataset.kind);vis.splice(Math.min(idx,vis.length),0,c.kind);nsReorder(vis);nsRender();}
      });
      if(moved){nsSave();log.info('nova','surface',{what:'chip moved',kind:nsKindLog(c.kind)});}}});
}
/* the keyboard's way to reorder (the chip menu's Move up / Move down, left / right in a row) */
function nsMoveChip(kind,dir){
  const vis=nsVisKinds(),i=vis.indexOf(kind),j=i+dir;if(i<0||j<0||j>=vis.length)return;
  [vis[i],vis[j]]=[vis[j],vis[i]];
  nsFlip(()=>{nsReorder(vis);nsRender();});nsSave();
  NS.chips.get(kind)?.btn.focus({preventScroll:true});
  log.info('nova','surface',{what:'chip moved',kind:nsKindLog(kind)});
}
/* the dock's size as a column (v) and as a row (h), for the slot it will take on an edge: one class switch, read,
   switched back, all before the next paint */
function nsDockSizes(){
  const d=NS.el,was=d.classList.contains('h');
  d.classList.add('h');const h={w:d.offsetWidth,h:d.offsetHeight};
  d.classList.remove('h');const v={w:d.offsetWidth,h:d.offsetHeight};
  d.classList.toggle('h',was);return{v,h};
}
/* along (0 to 1) on an edge for a dock of dw x dh whose middle is at center: nsSlot's inverse */
function nsAlongFor(ed,dw,dh,center){const R=nsRange(ed,dw,dh),span=R.hi-R.lo-R.size;return span<=0?0:clamp(0,(center-R.size/2-R.lo)/span,1);}
/* the edge within the snap distance of a dock at x, y of dw x dh, else null */
function nsNearEdge(x,y,dw,dh){
  const {w,h}=nsDims(),m={left:x,right:w-x-dw,top:y,bottom:h-y-dh};let best=null,bv=NS_SNAP*nsK();
  for(const k in m)if(m[k]<bv){bv=m[k];best=k;}return best;
}
/* the dock follows its dots (past 3 px, one translate a frame); within 56 px of an edge a dashed gold slot shows where it
   snaps, sized as the dock will be there (a column on the sides, a row on top and bottom), and the drop lands in that
   very slot; anywhere else it stays where it was let go (edge 'free') */
function nsDockDrag(e){
  const d=NS.el;let r0,ed=null,sz,slot=null,x=0,y=0;
  nsTrack(e,{th:3,
    start(){r0={l:NS.db.l,t:NS.db.t,w:d.offsetWidth,h:d.offsetHeight};sz=nsDockSizes();x=r0.l;y=r0.t;d.classList.add('moving');closeMenu(true);},
    move(dx,dy){
      const {w,h}=nsDims();x=clamp(0,r0.l+dx,Math.max(0,w-r0.w));y=clamp(0,r0.t+dy,Math.max(0,h-r0.h));
      d.style.translate=`${Math.round(x-r0.l)}px ${Math.round(y-r0.t)}px`;
      ed=nsNearEdge(x,y,r0.w,r0.h);const sn=NS.snap;
      if(!ed){slot=null;sn.classList.remove('on');return;}
      const v=ed==='left'||ed==='right',g=v?sz.v:sz.h,along=nsAlongFor(ed,g.w,g.h,v?y+r0.h/2:x+r0.w/2),p=nsSlot(ed,g.w,g.h,along);
      slot={ed,along,v};
      /* the first showing appears in place; later ones glide */
      const first=!sn.classList.contains('on');if(first)sn.style.transition='opacity 160ms var(--out)';
      sn.style.translate=`${Math.round(p.x)}px ${Math.round(p.y)}px`;sn.style.width=g.w+'px';sn.style.height=g.h+'px';
      if(first){void sn.offsetWidth;sn.style.transition='';}
      sn.classList.add('on');},
    end(){
      NS.snap.classList.remove('on');d.classList.remove('moving');
      const S=NS.S,{w,h}=nsDims();
      nsFlip(()=>{
        d.style.translate='';
        if(slot){S.edge=slot.ed;S.orient=slot.v?'v':'h';S.along=slot.along;}
        else{S.edge='free';S.fx=w>r0.w?x/(w-r0.w):0;S.fy=h>r0.h?y/(h-r0.h):0;}
      });
      nsSave();
      log.info('nova','surface',{what:'dock moved',edge:S.edge});}});
}

/* ---- hiding: one chip into the tray, or the whole dock behind its tab ---- */
/* a chip shrinks into the tray (its card folds first); the tray pings */
function nsHideChip(kind){
  const c=NS.chips.get(kind);if(!c||nsHidden(kind))return;
  nsFold(kind,{},()=>{
    if(NS.chips.get(kind)!==c||nsHidden(kind))return;
    let a=null;
    const go=()=>{a?.cancel();if(NS.chips.get(kind)!==c||nsHidden(kind))return;
      nsFlip(()=>{NS.S.hide.push(kind);nsRender();});nsPing(NS.tray);nsSave();
      log.info('nova','surface',{what:'chip hidden',kind:nsKindLog(kind)});};
    if(RM.matches||NS.S.hidden||!c.btn.isConnected){go();return;}
    a=c.btn.animate([{transform:'none',opacity:1},{transform:'scale(.3)',opacity:0}],{duration:180,easing:NS_OUT,fill:'forwards'});
    a.onfinish=go;
  });
}
/* a chip springs back into the dock where its order puts it */
function nsSpringIn(c){
  if(NS.S.hidden||!c.btn.isConnected)return;
  if(RM.matches)c.btn.animate([{opacity:0},{opacity:1}],{duration:180});
  else{c.btn.animate([{transform:'scale(.2)',opacity:0},{transform:'none',opacity:1}],{duration:NS_SP.dur,easing:NS_SP.easing});nsPing(c.btn);}
}
function nsShowChip(kind){
  const c=NS.chips.get(kind);if(!c||!nsHidden(kind))return;
  nsFlip(()=>{NS.S.hide=NS.S.hide.filter(k=>k!==kind);nsRender();});
  nsSpringIn(c);nsSave();
  log.info('nova','surface',{what:'chip shown',kind:nsKindLog(kind)});
}
function nsShowAll(){
  const back=[...NS.chips.values()].filter(c=>nsHidden(c.kind));
  nsFlip(()=>{NS.S.hide=[];nsRender();});
  for(const c of back)nsSpringIn(c);nsSave();
  log.info('nova','surface',{what:'chips shown',n:back.length});
}
const NS_VEC={right:[1,0],left:[-1,0],top:[0,-1],bottom:[0,1]};
/* hides or shows the whole dock (from the grip's arrow, the tab, the key, a menu or Nova). Hiding folds the cards that
   are not pinned, leaves the gold tab at the nearest edge and shows the hint once; showing brings it back from there */
function nsSetHidden(on,from){
  on=!!on;nsMount();
  const S=NS.S;if(S.hidden===on)return;
  S.hidden=on;nsSave();
  /* in the hub (763): the right wing collapses, no tab and no hint */
  if(nsInHub()){nsHubHide(on);log.info('nova','surface',{what:on?'dock hidden':'dock shown',edge:'hub'});return;}
  const d=NS.el,ed=nsTabEdge(),[ex,ey]=NS_VEC[ed],had=d.contains(document.activeElement),k=nsK();
  NS.dockAnim?.cancel();NS.dockAnim=null;
  d.style.transformOrigin=`${50+ex*50}% ${50+ey*50}%`;
  const away=`translate(${ex*24*k}px,${ey*24*k}px) scale(.8)`;
  if(on){
    for(const c of nsOpenCards())if(!nsPinned(c.kind))nsFold(c.kind);
    nsPlaceTab();
    if(RM.matches||!NS.chips.size)d.classList.add('gone');
    else{const a=NS.dockAnim=d.animate([{transform:'none',opacity:1},{transform:away,opacity:0}],{duration:200,easing:NS_OUT});
      a.onfinish=()=>{if(NS.dockAnim!==a)return;NS.dockAnim=null;if(NS.S.hidden)d.classList.add('gone');};}
    nsLayout();nsHintShow();
    if(had)NS.tab.focus({preventScroll:true});
  }else{
    d.classList.remove('gone');NS.tab.classList.remove('new');nsPlaceTab();nsHintHide();
    if(NS.chips.size){
      if(RM.matches)d.animate([{opacity:0},{opacity:1}],{duration:180});
      else{NS.dockAnim=d.animate([{transform:away},{transform:'none'}],{duration:NS_SP.dur,easing:NS_SP.easing});
        const a=NS.dockAnim;a.onfinish=()=>{if(NS.dockAnim===a)NS.dockAnim=null;};
        d.animate([{opacity:0},{opacity:1}],{duration:220,easing:NS_OUT});}
    }
    nsLayout();
    if(from==='tab'&&NS.chips.size)d.querySelector('.ns-hide').focus({preventScroll:true});
  }
  log.info('nova','surface',{what:on?'dock hidden':'dock shown',edge:ed});
}
/* the key (nova.dock) and Nova's helm_action */
function nsDockKey(){
  if(SET.nova===false){toast('Nova is off. Turn it on in Settings > Nova');return;}
  /* the tour holds the board as it is */
  if(ONB)return;
  nsSetHidden(!NS.S.hidden,'key');
}
/* the hint: what it says, with the key as it is bound now (as text) */
function nsHintText(){
  const h=NS.hint,key=hkSub('nova.dock');h.textContent='';
  if(!key){h.append("Dock hidden. Bring it back from this tab or Nova's right-click menu.");return;}
  const b=document.createElement('b');b.textContent=key;
  h.append('Dock hidden. Bring it back from this tab, ',b," or Nova's right-click menu.");
}
/* where the hint goes: beside the tab, else above or below it (left or right of a tab on the top or bottom edge);
   never over the tab or an open card's title bar, inside the board. False when no place is free */
function nsHintPlace(){
  const h=NS.hint,tab=NS.tab,{w,h:H}=nsDims(),k=nsK(),g=10,grow=(26-12)*k,ed=tab.dataset.edge;
  const hw=h.offsetWidth,hh=h.offsetHeight;
  /* the tab as wide as it grows under the pointer */
  const t={l:tab.offsetLeft,t:tab.offsetTop,r:tab.offsetLeft+tab.offsetWidth,b:tab.offsetTop+tab.offsetHeight};
  if(ed==='right')t.l-=grow;else if(ed==='left')t.r+=grow;else if(ed==='top')t.b+=grow;else t.t-=grow;
  const cx=(t.l+t.r)/2,cy=(t.t+t.b)/2;
  const spots=ed==='right'?[[t.l-g-hw,cy-hh/2],[t.r-hw,t.t-g-hh],[t.r-hw,t.b+g]]:
    ed==='left'?[[t.r+g,cy-hh/2],[t.l,t.t-g-hh],[t.l,t.b+g]]:
    ed==='top'?[[cx-hw/2,t.b+g],[t.l-g-hw,t.t],[t.r+g,t.t]]:
    [[cx-hw/2,t.t-g-hh],[t.l-g-hw,t.b-hh],[t.r+g,t.b-hh]];
  /* every open card's title bar, where the layout puts it */
  const heads=nsOpenCards().map(c=>{const e=c.card.querySelector('.ns-h');return{l:c.px,t:c.py+e.offsetTop,r:c.px+c.card.offsetWidth,b:c.py+e.offsetTop+e.offsetHeight};});
  if(hw+8>w||hh+8>H)return false;
  for(const [sx,sy] of spots){
    const x=Math.round(clamp(4,sx,w-hw-4)),y=Math.round(clamp(4,sy,H-hh-4)),r={l:x,t:y,r:x+hw,b:y+hh};
    if(nsHit(r,t,2)||heads.some(o=>nsHit(r,o,4)))continue;
    h.style.translate=`${x}px ${y}px`;return true;
  }
  return false;
}
/* once per hide, for 5 s; skipped when no place is free */
function nsHintShow(){
  clearTimeout(NS.hintT);nsHintText();hkHint(NS.hint);
  if(!nsHintPlace()){NS.hint.classList.remove('on');return;}
  NS.hint.classList.add('on');NS.hintT=setTimeout(nsHintHide,5000);
}
function nsHintHide(){clearTimeout(NS.hintT);NS.hintT=0;NS.hint?.classList.remove('on');}
/* the cards moved while the hint shows (a card Nova brings, a pinned card placed again): it moves or goes */
function nsHintKeep(){if(NS.hint?.classList.contains('on')&&!nsHintPlace())nsHintHide();}

/* ---- reset ---- */
/* the default order of the chips there are: live kinds by arrival, then the rest newest first */
function nsDefOrder(){
  const all=[...NS.chips.values()];
  return [...all.filter(c=>nsLive(c.kind)).sort((a,b)=>a.seq-b.seq),...all.filter(c=>!nsLive(c.kind)).sort((a,b)=>b.seq-a.seq)].map(c=>c.kind);
}
/* sizes glide too: each open card from the size it had to the one change() gave it */
function nsSizeFlip(change){
  const before=new Map(nsOpenCards().map(c=>[c,[c.card,c.card.offsetWidth,c.card.offsetHeight]]));
  change();
  if(RM.matches)return;
  for(const [c,[el,w0,h0]] of before){
    if(c.card!==el)continue;const w1=el.offsetWidth,h1=el.offsetHeight;
    if(Math.abs(w1-w0)>1||Math.abs(h1-h0)>1)el.animate([{width:w0+'px',height:h0+'px'},{width:w1+'px',height:h1+'px'}],{duration:NS_SP.dur,easing:NS_SP.easing});
  }
}
/* edge, place, order, hidden chips and every card's place and size back to the defaults; whether the dock hides and
   what is pinned stay. Everything glides there */
function nsReset(){
  const old=NS.S;
  if(!NS.el){NS.S=Object.assign(NS_DEF(),{hidden:old.hidden,pinned:old.pinned});nsSave();log.info('nova','surface',{what:'reset'});return;}
  const back=[...NS.chips.values()].filter(c=>nsHidden(c.kind));
  nsSizeFlip(()=>nsFlip(()=>{NS.S=Object.assign(NS_DEF(),{hidden:old.hidden,pinned:old.pinned});NS.S.order=nsDefOrder();nsRender();}));
  for(const c of back)nsSpringIn(c);
  nsHintKeep();nsSave();
  log.info('nova','surface',{what:'reset',n:NS.chips.size});
}
/* a card the user placed goes back to where the dock puts it */
function nsUnplace(kind){
  if(!NS.S.geo[kind])return;
  nsSizeFlip(()=>{delete NS.S.geo[kind];nsLayout();});nsSave();
  log.info('nova','surface',{what:'unplaced',kind:nsKindLog(kind)});
}

/* ---- menus (Helm's openMenu) ---- */
const NS_G='#98989D';
/* a menu from the keyboard (the menu key, Shift+F10) opens under the element, not at the screen's corner */
function nsMenuAt(e,el){let x=e.clientX,y=e.clientY;if(!x&&!y){const r=el.getBoundingClientRect();x=r.left+r.width/2;y=r.bottom+4;}return[x,y];}
const nsDockItems=()=>[[NS_IC.dock,NS.S.hidden?'Show the dock':'Hide the dock',NS_G,()=>nsSetHidden(!NS.S.hidden,'menu'),hkSub('nova.dock')],
  [NS_IC.reset,'Reset layout',NS_G,()=>nsReset()]];
/* the way by hand to a kind's card (Nova's menu and the dock's): the kinds with a hand label (To-dos, Timers and
   reminders); nsOpen makes the chip first when there is none, so no voice session is needed. An item pressed by
   keyboard (renderMenu passes the click: detail 0, and not Nova's use_helm press) hands the card the keys */
const nsHandItems=()=>Object.entries(NS_KINDS).filter(([,d])=>d.hand).map(([k,d])=>[d.icon||'●',d.hand,d.color||NS_G,e=>{if(SET.nova!==false)nsOpen(k,{focus:e?.detail===0&&!NOVA.pressing});}]);
function nsChipMenu(kind,x,y){
  const c=NS.chips.get(kind),def=NS_KINDS[kind];if(!c||!def)return null;
  const items=[[NS_IC.open,c.card?'Fold the card':'Open the card',NS_G,e=>{const o=NS.chips.get(kind);if(!o)return;if(o.card)nsFold(kind);else nsOpen(kind,{focus:e?.detail===0&&!NOVA.pressing});}],
    [NS_IC.pin,nsPinned(kind)?'Unpin':'Pin: keep it after the talk',NS_G,()=>nsPin(kind)],
    [NS_IC.eyeoff,'Hide this chip',NS_G,()=>nsHideChip(kind)]];
  if(NS.S.geo[kind])items.push([NS_IC.fit,'Card back to its spot',NS_G,()=>nsUnplace(kind)]);
  const vis=nsVisKinds(),i=vis.indexOf(kind),row=nsIsH(),mv=[];
  if(i>0)mv.push([row?'←':'↑',row?'Move left':'Move up',NS_G,()=>nsMoveChip(kind,-1)]);
  if(i>=0&&i<vis.length-1)mv.push([row?'→':'↓',row?'Move right':'Move down',NS_G,()=>nsMoveChip(kind,1)]);
  /* the kind's own items (the pad's Keep in a file...) */
  const own=def.menu?.()||[];
  const groups=[{items}];if(own.length)groups.push({items:own});if(mv.length)groups.push({items:mv});groups.push({items:nsDockItems()});
  const m=openMenu(x,y,{title:String(def.tip?.()??nsTitle(def)),noShells:true,groups});m.dataset.from='ns-chip';
  /* Esc gives the keys back to the chip */
  m._back=c.btn;
  return m;
}
function nsDockMenu(x,y){const h=nsHandItems(),m=openMenu(x,y,{title:'Dock',noShells:true,groups:[...(h.length?[{items:h}]:[]),{items:nsDockItems()}]});m.dataset.from='ns-dock';return m;}
/* the hidden chips (a click shows one: "new" when Nova brought it while hidden) and Show all, beside the tray on the
   side the cards open on */
function nsTrayMenu(){
  const S=NS.S,at=k=>{const i=S.order.indexOf(k);return i<0?1e9:i;};
  const hid=[...NS.chips.values()].filter(c=>nsHidden(c.kind)).sort((a,b)=>at(a.kind)-at(b.kind));
  if(!hid.length)return null;
  const items=hid.map(c=>{const def=NS_KINDS[c.kind];return[def.icon||'●',String(def.tip?.()??''),def.color||'var(--gold)',()=>nsShowChip(c.kind),c.unseen?'new':'Show'];});
  const groups=[{items}];if(hid.length>1)groups.push({items:[[NS_IC.eye,'Show all',NS_G,()=>nsShowAll()]]});
  const r=NS.tray.getBoundingClientRect(),m=openMenu(r.left,r.top,{title:'Hidden chips',noShells:true,groups});m.dataset.from='ns-tray';
  const ar=$('#app').getBoundingClientRect(),mw=m.offsetWidth,mh=m.offsetHeight,sd=NS.el.dataset.side;
  let x,y,o;
  if(sd==='left'){x=r.left-mw-8;y=r.bottom-mh;o='bottom right';}
  else if(sd==='right'){x=r.right+8;y=r.bottom-mh;o='bottom left';}
  else if(sd==='below'){x=r.right-mw;y=r.bottom+8;o='top right';}
  else{x=r.right-mw;y=r.top-mh-8;o='bottom right';}
  m.style.left=Math.round(clamp(8,x-ar.left,Math.max(8,ar.width-mw-8)))+'px';m.style.top=Math.round(clamp(8,y-ar.top,Math.max(8,ar.height-mh-8)))+'px';m.style.transformOrigin=o;
  NS.tray.setAttribute('aria-expanded','true');m._back=NS.tray;
  m._closed=()=>{NS.tray.setAttribute('aria-expanded','false');NS.trayShut=performance.now();};
  return m;
}

/* ---- the dock's input: from nsMount ---- */
function nsWireDock(){
  const d=NS.el;
  d.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    if(e.target.closest('.ns-dots')){e.preventDefault();nsDockDrag(e);return;}
    const b=e.target.closest('.ns-chip'),c=b&&NS.chips.get(b.dataset.kind);
    if(c&&c.btn===b)nsChipDrag(c,e);
  });
  d.addEventListener('click',e=>{
    if(performance.now()<NS.noClick)return;
    if(e.target.closest('.ns-hide')){nsSetHidden(true,'grip');return;}
    /* a press on the tray while its menu was open closed it: that press does not open it again */
    if(e.target.closest('.ns-tray')&&performance.now()-NS.trayShut>400)nsTrayMenu();
  });
  /* right-click, the menu key or Shift+F10: a chip's menu, the tray's, or the dock's */
  d.addEventListener('contextmenu',e=>{
    e.preventDefault();e.stopPropagation();
    const b=e.target.closest('.ns-chip'),c=b&&NS.chips.get(b.dataset.kind),[x,y]=nsMenuAt(e,b||e.target);
    if(c&&c.btn===b)nsChipMenu(c.kind,x,y);
    else if(e.target.closest('.ns-tray'))nsTrayMenu();
    else nsDockMenu(x,y);
  });
  NS.tab.addEventListener('click',()=>nsSetHidden(false,'tab'));
  NS.tab.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();const [x,y]=nsMenuAt(e,NS.tab);nsDockMenu(x,y);});
}
