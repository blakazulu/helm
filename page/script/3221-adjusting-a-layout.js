
/* ==================== adjusting a layout (round 114) ====================
   While a layout is on: the lines between its windows can be dragged, a window dragged by its bar shrinks to a card and
   the others make way, a strip takes it out of the layout (or Alt where it is let go) and takes it back. */
const layById=id=>tiles.find(t=>t.wid===id);
const layHere=(more,less)=>{const s=new Set(LAY.order.filter(t=>layIn(t)&&t!==less).map(t=>t.wid));if(more)s.add(more.wid);return id=>s.has(id);};
const layLineEls=[];let layShown=[];
/* one element a line, kept while there is one for it (a dragged or focused line stays itself) */
function layLines(){
  const on=LAY.mode&&LAY.now&&!LAY.drag&&!LAY.order.some(t=>layIn(t)&&t.saved);
  layShown=on?LT.rects(LAY.now,LAY.area,layHere(),10).lines:[];
  while(layLineEls.length>layShown.length)layLineEls.pop().remove();
  layShown.forEach((l,i)=>{let el=layLineEls[i];
    if(!el){el=layLineEls[i]=document.createElement('div');el.tabIndex=0;el.setAttribute('role','separator');el.setAttribute('aria-label','Move the line between the windows');board.appendChild(el);layLineBind(el,i);}
    el.className='lline '+l.d+(el.classList.contains('on')?' on':'');el.setAttribute('aria-orientation',l.d==='v'?'vertical':'horizontal');
    Object.assign(el.style,{left:l.r.x+'px',top:l.r.y+'px',width:l.r.w+'px',height:l.r.h+'px'});});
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
    layLineDrag(e,el,[layShown[i]],layById(layShown[i].before.find(id=>layHere()(id))));});
  const set=(l,px)=>{layAdjust();LT.move(l,px);for(const t of layPut())plcNote(t,t.x,t.y);};
  el.addEventListener('dblclick',()=>{const l=layShown[i];if(l)set(l,(l.lenB-l.lenA)/2);});
  /* keys: lay.line */
  el.addEventListener('keydown',e=>{const l=layShown[i];if(!l||e.ctrlKey||e.altKey||e.metaKey)return;
    const px=(l.d==='v'?{ArrowLeft:-24,ArrowRight:24}:{ArrowUp:-24,ArrowDown:24})[e.key];if(!px)return;
    e.preventDefault();e.stopPropagation();set(l,px);});
}
/* the lines next to the edges d (n, s, w, e, or a corner) of window t's place */
function layEdges(t,d){
  if(!layShown.length)return[];
  const s=LT.rects(LAY.now,LAY.area,layHere(),10).slots[t.wid];if(!s)return[];
  const near=(a,b)=>Math.abs(a-b)<3;
  return layShown.filter(l=>l.d==='v'
    ?d.includes('e')&&l.before.includes(t.wid)&&near(l.r.x,s.x+s.w)||d.includes('w')&&l.after.includes(t.wid)&&near(l.r.x+l.r.w,s.x)
    :d.includes('s')&&l.before.includes(t.wid)&&near(l.r.y,s.y+s.h)||d.includes('n')&&l.after.includes(t.wid)&&near(l.r.y+l.r.h,s.y));
}
/* one line, or the two at a window's corner; sized: the window whose size shows by the pointer */
function layLineDrag(e,on,lines,sized){
  const sx=e.clientX,sy=e.clientY,els=lines.map(l=>layLineEls[layShown.indexOf(l)]),changed=new Set();let moved=false;
  els.forEach(el=>el?.classList.add('on'));if(sized)rzLabel(sized,e);
  const mv=ev=>{const dx=ev.clientX-sx,dy=ev.clientY-sy;if(!moved&&!dx&&!dy)return;
    if(!moved){moved=true;layAdjust();}
    for(const l of lines)LT.move(l,l.d==='v'?dx:dy);
    for(const t of layPut())changed.add(t);
    if(sized)rzLabel(sized,ev);};
  const up=()=>{on.removeEventListener('pointermove',mv);on.removeEventListener('pointerup',up);on.removeEventListener('pointercancel',up);
    els.forEach(el=>el?.classList.remove('on'));rzLabel(null);
    if(moved){for(const t of changed)if(tiles.includes(t))plcNote(t,t.x,t.y);saveLayout();}};
  on.addEventListener('pointermove',mv);on.addEventListener('pointerup',up);on.addEventListener('pointercancel',up);
}
/* window t leaves the layout: its room goes to the others */
function layOut(t){t.float=true;if(LAY.tree)LAY.tree=LT.prune(LAY.tree,id=>id!==t.wid);}
/* the places as they would be with window t among them, or without it */
function layWith(t,inIt){
  if(!LAY.tree)return LT.build(LAY.mode,LAY.order.filter(x=>x===t?inIt:layIn(x)).map(x=>x.wid),LAY.area,10);
  const tree=LT.copy(LAY.tree);
  if(!inIt)return LT.prune(tree,id=>id!==t.wid);
  return LT.ids(tree).includes(t.wid)?tree:LT.add(tree,t.wid,LT.rects(tree,LAY.area,layHere(null,t),10).slots,10);
}
/* a preview while a window is in the hand: the others go to tree's places by their springs. Their terminals refit only
   once it is let go */
function layShow(tree,here,held){
  const{slots}=LT.rects(tree,LAY.area,here,10);
  for(const t of LAY.order){const r=slots[t.wid];if(!r||t===held||t.saved||!layIn(t))continue;
    const w=Math.max(300,Math.round(r.w)),h=Math.max(170,Math.round(r.h));
    if(t.lay&&t.lay.x===r.x&&t.lay.y===r.y&&t.w===w&&t.h===h)continue;
    t.stop.forEach(s=>s());t.stop=[];t.fly=0;t.w=w;t.h=h;t.el.style.width=w+'px';t.el.style.height=h+'px';t.lay={x:r.x,y:r.y,n:0,stop:t.stop};
    t.stop.push(spring(t.x,r.x,0,{response:.32,damping:1},v=>{t.x=v;place(t);drawLinks();}));
    t.stop.push(spring(t.y,r.y,0,{response:.32,damping:1},v=>{t.y=v;place(t);drawLinks();}));}
  return slots;
}
/* the outline of where the window lands, with what happens there */
let layGhostEl=null;
function layGhost(r,text){
  if(!r){layGhostEl?.remove();layGhostEl=null;return;}
  if(!layGhostEl){layGhostEl=document.createElement('div');layGhostEl.className='lghost';layGhostEl.setAttribute('aria-hidden','true');layGhostEl.appendChild(document.createElement('span'));board.appendChild(layGhostEl);}
  Object.assign(layGhostEl.style,{transform:`translate(${r.x}px,${r.y}px)`,width:r.w+'px',height:r.h+'px',zIndex:z});
  layGhostEl.firstChild.textContent=text;
}
/* the strip at the board's top; over() says whether the pointer is on it (with some slack) */
let layStripEl=null;
function layStrip(text){
  if(!layStripEl){if(!text)return;layStripEl=document.createElement('div');layStripEl.className='lstrip';surface.appendChild(layStripEl);layStripEl.offsetWidth;}
  if(text)layStripEl.textContent=text;layStripEl.classList.toggle('on',!!text);if(!text)layStripEl.classList.remove('hot');
}
function layOver(e){
  const r=layStripEl.getBoundingClientRect(),hot=e.clientX>r.left-20&&e.clientX<r.right+20&&e.clientY<r.bottom+16&&e.clientY>r.top-24;
  layStripEl.classList.toggle('hot',hot);return hot;
}
const layWord=()=>LAY.mode==='grid'?'grid':'layout';
/* a window of the layout dragged by its bar */
function layDrag(e,t,bar){
  const el=t.el,sx=e.clientX,sy=e.clientY;
  let on=false,p=0,pt=null,key='',target=null,hot=false,k=1,w=0,h=0,x0=0,y0=0,gx=0,gy=0,slots=null,stop=null;
  try{bar.setPointerCapture(e.pointerId);}catch{}
  /* the card beside the pointer, p of the way from the window as it was */
  const card=()=>({x:x0+(pt.x+16-x0)*p,y:y0+(pt.y+16-y0)*p,s:1+(k-1)*p});
  const paint=()=>{if(!pt)return;const c=card();el.style.transform=`translate(${c.x}px,${c.y}px) scale(${c.s})`;
    /* its link ends at the card's middle */
    t.x=c.x+w*c.s/2-w/2;t.y=c.y+h*c.s/2-h/2;drawLinks();};
  const start=()=>{
    on=true;t.stop.forEach(s=>s());t.stop=[];plcStop(t);
    w=el.offsetWidth;h=el.offsetHeight;x0=t.x+(t.off||0);y0=t.y;k=Math.min(1,240/w,150/h);
    const b=boardPoint({clientX:sx,clientY:sy});gx=b.x-x0;gy=b.y-y0;
    t.saved=null;el.classList.add('lift','lcard');el.style.transformOrigin='0 0';LAY.drag=t;layLines();
    slots=LT.rects(LAY.now,LAY.area,layHere(t),10).slots;
    layStrip('Drop here to float it');
    stop=spring(0,1,0,{response:.28,damping:1},v=>{p=v;paint();});
  };
  const mv=ev=>{
    if(!on){if(Math.hypot(ev.clientX-sx,ev.clientY-sy)<5)return;start();}
    pt=boardPoint(ev);paint();
    hot=layOver(ev);
    /* found against the places as they were, so that nothing flickers while the others move */
    target=hot?null:Object.keys(slots).find(id=>{const r=slots[id];return id!==t.wid&&pt.x>=r.x&&pt.x<r.x+r.w&&pt.y>=r.y&&pt.y<r.y+r.h;})||null;
    const next=hot?'float':target||'';if(next===key)return;key=next;
    if(hot){layShow(layWith(t,false),layHere(null,t),t);layGhost(null);return;}
    const tree=target?LT.swap(LT.copy(LAY.now),t.wid,target):LAY.now,to=layShow(tree,layHere(t),t);
    layGhost(target?to[t.wid]:null,target?'Swap with '+(layById(target)?.el.querySelector('.bar b')?.textContent||'this window'):'');
  };
  const up=ev=>{
    bar.removeEventListener('pointermove',mv);bar.removeEventListener('pointerup',up);bar.removeEventListener('pointercancel',up);
    if(!on)return;
    stop?.();layGhost(null);layStrip('');LAY.drag=null;el.classList.remove('lcard');
    if(!tiles.includes(t)||el.classList.contains('closing')){layRefit();return;}
    const c=pt?card():{x:x0,y:y0,s:1},from={x:c.x,y:c.y,w:w*c.s,h:h*c.s},ok=ev.type==='pointerup';
    let to=null;
    if(ok&&hot){const a=LAY.area,fw=Math.max(300,Math.round(a.w*.44)),fh=Math.max(170,Math.round(a.h*.5));layOut(t);to={x:a.x+(a.w-fw)/2,y:a.y+(a.h-fh)/2,w:fw,h:fh};}
    else if(ok&&ev.altKey&&pt){layOut(t);to={x:clamp(0,pt.x-gx,Math.max(0,board.clientWidth-w)),y:clamp(0,pt.y-gy,Math.max(0,boardH()-h)),w,h};}
    else if(ok&&target){const o=LAY.order,i=o.indexOf(t),j=o.indexOf(layById(target));if(j>=0){[o[i],o[j]]=[o[j],o[i]];LT.swap(LAY.tree,t.wid,target);}}
    /* the others first (t still lifted, so the refit leaves it), then t from the card to its place */
    layRefit();layLines();
    if(!to&&LAY.mode)to=LT.rects(LAY.now,LAY.area,layHere(),10).slots[t.wid];
    if(!to){el.classList.remove('lift');el.style.transformOrigin='';place(t);return;}
    for(const x of LAY.order)if(x!==t&&layIn(x))x.onFit();
    layLand(t,from,to);
    if(ok&&(t.float||target)){bringToFront(t);for(const x of[t,target&&layById(target)])if(x&&x.lay)plcNote(x,x===t?to.x:x.lay.x,x===t?to.y:x.lay.y);}
    if(t.float||target&&ok)log.info('layout',t.float?'window taken out':'windows swapped',{mode:LAY.mode});
  };
  bar.addEventListener('pointermove',mv);bar.addEventListener('pointerup',up);bar.addEventListener('pointercancel',up);
}
/* from the card (from) to the window's new place and size (to); the terminal refits once it is there */
function layLand(t,from,to){
  const el=t.el,w=Math.max(300,Math.round(to.w)),h=Math.max(170,Math.round(to.h));
  t.stop.forEach(s=>s());t.stop=[];t.w=w;t.h=h;el.style.width=w+'px';el.style.height=h+'px';el.classList.add('lift');el.style.transformOrigin='0 0';
  t.lay=t.float?null:{x:to.x,y:to.y,n:0,stop:t.stop};t.x=to.x;t.y=to.y;
  const done=()=>{el.classList.remove('lift');el.style.transformOrigin='';place(t);drawLinks();};
  /* taken over by another move before it lands: the class and the origin go all the same */
  let landed=false;t.stop.push(()=>{if(!landed){landed=true;done();}});
  t.stop.push(spring(0,1,0,{response:.36,damping:1},(v,end)=>{if(landed)return;
    el.style.transform=`translate(${from.x+(to.x-from.x)*v}px,${from.y+(to.y-from.y)*v}px) scale(${from.w/w+(1-from.w/w)*v},${from.h/h+(1-from.h/h)*v})`;drawLinks();
    if(end){landed=true;done();t.onFit();fitBoardSoon();saveLayout();}}));
}
/* a window that was taken out, dragged again: over the strip it goes back in */
function layBack(t){
  let hot=false;layStrip('Drop here to put it back in the '+layWord());
  return{
    at(ev){const h=layOver(ev);if(h===hot)return;hot=h;
      const tree=h?layWith(t,true):LAY.now,slots=layShow(tree,h?layHere(t):layHere(),t);layGhost(h?slots[t.wid]:null,'Goes back here');},
    drop(){
      layGhost(null);layStrip('');if(!hot)return false;
      t.float=false;layRefit();
      for(const x of LAY.order)if(layIn(x))x.onFit();
      if(t.lay)plcNote(t,t.lay.x,t.lay.y);
      log.info('layout','window put back',{mode:LAY.mode});return true;}
  };
}
