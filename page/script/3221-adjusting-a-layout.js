/* ==================== adjusting a layout (rounds 114 and 115) ====================
   While a layout is on, where a window is dropped decides. On the target in the middle of another window the two trade
   places, on the target of an empty spot it goes there, anywhere else it stays where it was let go (t.float) and its
   spot stays empty: no other window moves. A window's own edges size only that window; the handle between two windows
   sizes both. Picking the layout again puts every window back; Free (layFree) turns it off. */
const layById=id=>layTiles().find(t=>t.wid===id);
/* who has a spot (also the ones the user moved), and who is in it */
const layHere=()=>{const s=new Set(LAY.order.filter(laySlot).map(t=>t.wid));return id=>s.has(id);};
const laySits=id=>{const t=layById(id);return !!t&&layIn(t);};
const layLineEls=[];let layShown=[];
/* one handle a line, kept while there is one for it (a dragged or focused one stays itself). Only between windows that
   are both in their spots; it is short, so that the rest of an edge sizes just its own window */
function layLines(){
  const on=LAY.mode&&LAY.now&&!LAY.order.some(t=>layIn(t)&&t.saved);
  layShown=on?LT.rects(LAY.now,LAY.area,layHere(),10).lines.filter(l=>l.before.some(laySits)&&l.after.some(laySits)):[];
  while(layLineEls.length>layShown.length)layLineEls.pop().remove();
  layShown.forEach((l,i)=>{let el=layLineEls[i];
    if(!el){el=layLineEls[i]=document.createElement('div');el.tabIndex=0;el.setAttribute('role','separator');el.setAttribute('aria-label','Resize the windows on both sides');board.appendChild(el);layLineBind(el,i);}
    el.className='lline '+l.d+(el.classList.contains('on')?' on':'');el.setAttribute('aria-orientation',l.d==='v'?'vertical':'horizontal');
    const v=l.d==='v',n=Math.min(56,v?l.r.h:l.r.w);
    Object.assign(el.style,{left:(v?l.r.x:l.r.x+(l.r.w-n)/2)+'px',top:(v?l.r.y+(l.r.h-n)/2:l.r.y)+'px',width:(v?l.r.w:n)+'px',height:(v?n:l.r.h)+'px'});});
  layLinesZ();
}
/* over the layout's windows (their resize zones reach into the gap), under any window that lies on top of them */
function layLinesZ(){
  if(!layLineEls.length)return;
  let top=0;for(const t of LAY.order)if(layIn(t))top=Math.max(top,+t.el.style.zIndex||0);
  if(z<top+1)z=top+1;
  for(const el of layLineEls)if(el.style.zIndex!=top+1)el.style.zIndex=top+1;
}
/* from the first move on the places are the user's */
const layAdjust=()=>{LAY.tree||=LAY.now;};
/* the windows at their places at once; terminals whose size changed refit in the same event */
function layPut(){
  const was=new Map(LAY.order.map(t=>[t,t.w+'x'+t.h]));
  layRefit(true);
  const changed=LAY.order.filter(t=>layIn(t)&&was.get(t)!==t.w+'x'+t.h);
  for(const t of changed)t.onFit();
  return changed;
}
function layLineBind(el,i){
  el.addEventListener('pointerdown',e=>{if(e.button!==0||!layShown[i])return;e.preventDefault();e.stopPropagation();try{el.setPointerCapture(e.pointerId);}catch{}
    layLineDrag(e,el,layShown[i]);});
  const set=(l,px)=>{layAdjust();LT.move(l,px);for(const t of layPut())plcNote(t,t.x,t.y);};
  el.addEventListener('dblclick',()=>{const l=layShown[i];if(l)set(l,(l.lenB-l.lenA)/2);});
  /* keys: lay.line */
  el.addEventListener('keydown',e=>{const l=layShown[i];if(!l||e.ctrlKey||e.altKey||e.metaKey)return;
    const px=(l.d==='v'?{ArrowLeft:-24,ArrowRight:24}:{ArrowUp:-24,ArrowDown:24})[e.key];if(!px)return;
    e.preventDefault();e.stopPropagation();set(l,px);});
}
/* a handle dragged; the size of the window before it shows by the pointer */
function layLineDrag(e,el,l){
  const sx=e.clientX,sy=e.clientY,sized=layById(l.before.find(laySits)),changed=new Set();let moved=false;
  el.classList.add('on');if(sized)rzLabel(sized,e);
  const mv=ev=>{const d=l.d==='v'?ev.clientX-sx:ev.clientY-sy;if(!moved&&!d)return;
    if(!moved){moved=true;layAdjust();}
    LT.move(l,d);
    for(const t of layPut())changed.add(t);
    if(sized)rzLabel(sized,ev);};
  const up=()=>{el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up);
    el.classList.remove('on');rzLabel(null);
    if(moved){for(const t of changed)if(layTiles().includes(t))plcNote(t,t.x,t.y);saveLayout();}};
  el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
}
/* the user moved or sized window t by hand: it is out of its spot, which stays empty */
function layOut(t){if(t.float)return;t.float=true;t.lay=null;layLines();}
/* the layout off, every window as it is */
function layFree(){const was=LAY.mode;layEnd();saveLayout();if(was)log.info('layout','free',{was});}
/* window t by its springs to a place outside the layout */
function layTo(t,r){
  /* the place of a small window is too small for a team */
  if(t===TMG){const w=Math.max(LT.TEAMW,r.w),h=Math.max(LT.TEAMH,r.h);r={w,h,x:clamp(0,r.x,Math.max(0,board.clientWidth-w)),y:clamp(0,r.y,Math.max(0,boardH()-h))};}
  t.stop.forEach(s=>s());t.stop=[];t.lay=null;t.w=r.w;t.h=r.h;t.el.style.width=r.w+'px';t.el.style.height=r.h+'px';t.fly=2;
  const end=()=>{t.fly--;t.onFit();fitBoardSoon();saveLayout();};
  t.stop.push(spring(t.x,r.x,0,{response:.42,damping:1},(v,done)=>{t.x=v;place(t);drawLinks();if(done)end();}));
  t.stop.push(spring(t.y,r.y,0,{response:.42,damping:1},(v,done)=>{t.y=v;place(t);drawLinks();if(done)end();}));
}
/* A window with a spot is being dragged by its bar (from makeWindow, once it really moves). Everything is read here once,
   since nothing else moves meanwhile. at(ev): what is under the pointer; drop(ok): true when the window has a new place */
function layAim(t){
  const el=t.el,was=!!t.float,from={x:t.x,y:t.y,w:t.w,h:t.h},slots=LT.rects(LAY.now,LAY.area,layHere(),10).slots;
  const over=layTiles().filter(x=>x!==t&&!x.mz&&!x.tm&&!x.el.classList.contains('closing')).map(x=>({t:x,k:'swap',z:+x.el.style.zIndex||0,r:{x:x.x+(x.off||0),y:x.y,w:x.el.offsetWidth,h:x.el.offsetHeight}})).sort((a,b)=>b.z-a.z);
  const free=LAY.order.filter(x=>laySlot(x)&&(x.float||x===t)&&slots[x.wid]).map(x=>({t:x,k:'spot',r:slots[x.wid]}));
  const box=(cls,r)=>{const b=document.createElement('div');b.className=cls;b.setAttribute('aria-hidden','true');if(r)Object.assign(b.style,{left:r.x+'px',top:r.y+'px',width:r.w+'px',height:r.h+'px'});board.appendChild(b);return b;};
  const spots=free.map(s=>box('lspot',s.r));
  let hot=null,cur=null,btn=null,ghost=null;
  layOut(t);
  const inside=(r,p)=>p.x>=r.x&&p.x<r.x+r.w&&p.y>=r.y&&p.y<r.y+r.h;
  /* the window on top, when it is one of the layout (a filled one has no middle to aim at), else an empty spot */
  const find=p=>{const o=over.find(o=>inside(o.r,p));if(o)return laySlot(o.t)&&!o.t.saved?o:null;return free.find(s=>(s.t!==t||was)&&inside(s.r,p))||null;};
  const clear=()=>{btn?.remove();ghost?.remove();btn=ghost=cur=null;};
  return{
    at(ev){
      const p=boardPoint(ev),f=find(p);
      if(f!==cur){clear();cur=f;
        if(f){btn=box('laim');btn.textContent=f.k==='swap'?'Swap':'Put it here';Object.assign(btn.style,{left:f.r.x+f.r.w/2+'px',top:f.r.y+f.r.h/2+'px',zIndex:z+2});}}
      hot=f&&Math.abs(p.x-f.r.x-f.r.w/2)<72&&Math.abs(p.y-f.r.y-f.r.h/2)<36?f:null;
      btn?.classList.toggle('hot',!!hot);el.classList.toggle('aim',!!hot);
      if(hot&&!ghost){ghost=box('lghost',hot.r);ghost.style.zIndex=z+1;}else if(!hot&&ghost){ghost.remove();ghost=null;}},
    drop(ok){
      const h=hot;clear();spots.forEach(s=>s.remove());el.classList.remove('aim');
      if(!layTiles().includes(t)||el.classList.contains('closing'))return true;
      /* the layout was turned off meanwhile */
      if(!LAY.mode)return false;
      /* called off: as it was */
      if(!ok){if(was)layTo(t,from);else{t.float=false;t.lay=null;t.w=from.w;t.h=from.h;layRefit();}return true;}
      if(!h||!layTiles().includes(h.t))return false;
      const o=h.t;
      if(o!==t){const l=LAY.order,i=l.indexOf(t),j=l.indexOf(o);if(j<0)return false;
        [l[i],l[j]]=[l[j],l[i]];
        /* a team's place is not of the order alone (layEven), so the places are the user's from here on */
        if(t===TMG||o===TMG){layAdjust();LT.trade(LAY.tree,t.wid,o.wid);}else LT.swap(LAY.tree,t.wid,o.wid);}
      /* a swap trades exact places, also one the user gave by hand */
      const his=o.float&&h.k==='swap'?{x:o.x,y:o.y,w:o.w,h:o.h}:null;
      t.float=!!his;t.lay=null;if(his)layTo(t,his);
      if(h.k==='swap'){o.float=was;o.lay=null;if(was)layTo(o,from);}
      layRefit();bringToFront(t);
      for(const x of[t,o]){const r=x.float?x===t?his:h.k==='swap'?from:null:x.lay;if(r)plcNote(x,r.x,r.y);}
      saveLayout();log.info('layout',h.k==='swap'?'windows swapped':'window put in a spot',{mode:LAY.mode});return true;}
  };
}
