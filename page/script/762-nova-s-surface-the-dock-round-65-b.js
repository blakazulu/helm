/* ==================== Nova's surface: the dock (round 65 B) ====================
   What Nova shows lives in #surface beside her (spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md,
   the look mockups/round65/b-dock.html): a glass dock of chips, one per kind (NS_KINDS, nsReg), each opening its card.
   This part holds the dock: its parts (grip, chips, the tray of hidden chips, the tab left when the dock hides, the hint,
   the snap slot, the drop line), its saved layout (canvas-terminal-nova-dock, nsLoad / nsSave) and where it sits
   (nsPlaceDock). The dock is built on the first chip (nsChip) and not drawn while there is none. Places are board
   pixels in the board's visible box, as Nova's; clampAll re-places it (nsClampAll). SET.nova off takes it all out of
   view (nsApply). Repaints coalesce in one frame (nsPaintSoon). Logs fixed words and kind keys only. */
const NS_KEY='canvas-terminal-nova-dock';
const NS_DEF=()=>({edge:'right',along:null,fx:.5,fy:.5,orient:'v',hidden:false,order:[],hide:[],geo:{},pinned:[]});
const NS_EDGES=['right','left','top','bottom','free'];
/* at the 16 px text size; they scale with nsK() */
const NS_MINW=250,NS_MAXW=680,NS_MINH=140,NS_DW=60,NS_GAP=6,NS_SNAP=56;
const NS_KINDS={};
const NS={el:null,cs:null,tray:null,tab:null,hint:null,snap:null,drop:null,layer:null,S:NS_DEF(),chips:new Map(),seq:0,z:10,noClick:0,raf:0,dirty:new Set(),saveT:0,skew:0,
  sep:null,tsep:null,db:{l:0,t:0,w:0,h:0}};
/* a kind: {title, icon, color, w, live?, has?, label, tip, meta, body, chip?, line, params, act, nd, maxw?} */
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
  pin:nsSv('<path d="M5.8 2h4.4l-.6 4.2 2.2 2.1v1.2H4.2V8.3l2.2-2.1z"/><path d="M8 9.5V14"/>')};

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
}

/* ---- the elements ---- */
function nsMount(){
  if(NS.el)return;
  const dock=document.createElement('nav');dock.className='ns-dock ns-none';dock.setAttribute('aria-label','What Nova shows');
  dock.innerHTML=`<div class="ns-grip"><span class="ns-dots" title="Drag to move the dock">${NS_IC.dots}</span><button class="ns-hide" type="button" aria-label="Hide the dock">${NS_IC.chev}<span class="ns-tip">Hide the dock</span></button></div>`+
    `<span class="ns-sep"></span><div class="ns-cs"></div><span class="ns-sep" data-tray hidden></span>`+
    `<button class="ns-tray" type="button" hidden aria-label="Hidden chips" aria-haspopup="menu"><span class="ns-i">${NS_IC.eyeoff}</span><span class="ns-l">0 hidden</span><span class="dot"></span><span class="ns-tip">Hidden chips</span></button><i class="ns-drop"></i>`;
  NS.el=dock;NS.cs=dock.querySelector('.ns-cs');NS.tray=dock.querySelector('.ns-tray');NS.tsep=dock.querySelector('[data-tray]');NS.drop=dock.querySelector('.ns-drop');
  NS.sep=document.createElement('span');NS.sep.className='ns-sep';
  NS.layer=document.createElement('div');NS.layer.className='ns-layer';
  NS.snap=document.createElement('div');NS.snap.className='ns-snap';
  NS.tab=document.createElement('button');NS.tab.type='button';NS.tab.className='ns-tab';NS.tab.setAttribute('aria-label','Show the dock');
  NS.tab.innerHTML=`${NS_IC.chev}<span class="dot"></span><span class="ns-tip">Show the dock</span>`;
  NS.hint=document.createElement('div');NS.hint.className='ns-hint';NS.hint.setAttribute('role','status');
  surface.append(NS.layer,NS.snap,dock,NS.tab,NS.hint);
  nsWire();
  nsApply();
}
function nsChipEl(kind){
  const def=NS_KINDS[kind],b=document.createElement('button');
  b.type='button';b.className='ns-chip';b.dataset.kind=kind;b.style.setProperty('--kc',def.color||'var(--gold)');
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
const nsLive=k=>!!NS_KINDS[k]?.live;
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
   springs in and pings; one the user did not ask for gets the gold dot (and the tab pings while the dock hides) */
function nsChip(kind,o={}){
  const def=NS_KINDS[kind];if(!def)return null;
  nsMount();
  const S=NS.S,asked=!!o.asked;let c=NS.chips.get(kind);const fresh=!c;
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
  if(nsHidden(kind)){c.unseen=true;nsRender();nsPing(NS.tray);}
  else{
    if((fresh||wasHidden)&&!RM.matches&&!S.hidden)c.btn.animate([{transform:'scale(.2)',opacity:0},{transform:'none',opacity:1}],{duration:NS_SP.dur,easing:NS_SP.easing});
    else if((fresh||wasHidden)&&RM.matches)c.btn.animate([{opacity:0},{opacity:1}],{duration:180});
    nsPing(c.btn);
  }
  if(asked){c.btn.classList.remove('new');c.unseen=false;}
  else{c.btn.classList.add('new');c.unseen=true;if(S.hidden&&NS.tab){NS.tab.classList.add('new');nsPing(NS.tab);}}
  nsRender();
  if(changed)nsSave();
  log.info('nova','surface',{what:'shown',kind:nsKindLog(kind),asked});
  return c;
}

/* ---- where the dock sits ---- */
const nsDims=()=>({w:board.clientWidth,h:board.clientHeight});
const nsIsH=()=>NS.S.edge==='top'||NS.S.edge==='bottom'||(NS.S.edge==='free'&&NS.S.orient==='h');
function nsSide(){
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
  d.classList.toggle('h',nsIsH());d.dataset.edge=S.edge;d.classList.toggle('gone',S.hidden);
  if(NS.chips.size){
    const {w,h}=nsDims(),dw=d.offsetWidth,dh=d.offsetHeight;
    const p=S.edge==='free'?{x:clamp(0,S.fx,1)*Math.max(0,w-dw),y:clamp(0,S.fy,1)*Math.max(0,h-dh)}:nsSlot(S.edge,dw,dh,S.along);
    const x=Math.round(p.x),y=Math.round(p.y);
    d.style.left=x+'px';d.style.top=y+'px';NS.db={l:x,t:y,w:dw,h:dh};
  }
  const sd=nsSide();d.dataset.side=sd;NS.layer.dataset.side=sd;
  nsPlaceTab();
}
/* the edge the tab sits at: the dock's, or for a free dock the nearest */
function nsTabEdge(){
  if(NS.S.edge!=='free')return NS.S.edge;
  const {w,h}=nsDims(),d=NS.el,cx=d.offsetLeft+d.offsetWidth/2,cy=d.offsetTop+d.offsetHeight/2;
  const m={right:w-cx,left:cx,bottom:h-cy,top:cy};return Object.keys(m).reduce((a,b)=>m[a]<=m[b]?a:b);
}
const NS_ROT={right:0,bottom:90,left:180,top:-90};
function nsPlaceTab(){
  const tab=NS.tab,ed=nsTabEdge(),{w,h}=nsDims(),v=ed==='left'||ed==='right',d=NS.el,k=nsK();
  tab.dataset.edge=ed;tab.classList.toggle('v',v);tab.classList.toggle('hz',!v);tab.classList.toggle('on',NS.S.hidden);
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
  if(!off){nsPlaceDock();nsLayout();}
}
/* from clampAll: the board changed size */
function nsClampAll(){
  if(!NS.el||SET.nova===false)return;
  nsPlaceDock();
  nsLayout();
}
