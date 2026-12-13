/* ==================== mission control strip ==================== */
function renderStrip(){
  watchSoon();railSoon();
  const box=strip.querySelector('.items'),items=tiles.filter(t=>t.kind!=='file'&&t.kind!=='watch'),files=tiles.filter(t=>t.kind==='file'),wasHidden=strip.hidden;
  strip.hidden=!items.length&&!files.length&&!DR?.on&&!cloneBtnOn();hubApply();if(strip.hidden){box.innerHTML='';return;}
  /* open files: a dropdown at the end of the bar */
  const fb=$('#files-btn');fb.hidden=!files.length;
  if(files.length){const dirty=files.some(t=>t.view?.dirty);
    fb.innerHTML=`<span>Files</span><span class="n">${files.length}</span>${dirty?'<span class="dirty" title="Unsaved changes"></span>':''}<span class="chev">▾</span>`;
    fb.title=files.length+' open file'+(files.length>1?'s':'')+(dirty?', some unsaved':'');}
  const busy=items.filter(t=>t.state==='busy').length;
  box.innerHTML=items.length?`<span class="sum">${busy?busy+' working':'All idle'}</span>`:'';
  const order=hkOrder();
  for(const t of items){const b=document.createElement('button');b.style.setProperty('--c',t.color);if(t===front)b.className='cur';b._tile=t;
    stripHint(b,t,order);
    b.innerHTML=`<span class="state ${t.state}"></span><span class="g">${t.kind==='agent'?'✻':t.kind==='dock'?'◈':t.kind==='preview'?'◐':'&gt;_'}</span><span></span>`;b.lastChild.textContent=t.label||'';
    if(t.mz)b.classList.add('mz');
    b.onclick=()=>jump(t);box.appendChild(b);if(t.ag)ckDot(t);}
  ckSum();
  if(wasHidden)placeStrip();else fitStrip();
  mcSync();
}
/* a resized bar scales its buttons to the height, wrapping into rows when it is tall enough */
function fitStrip(){
  const box=strip.querySelector('.items');
  /* docked: the hub fits its wings (hubFit, at once, so a rebuilt bar never shows a frame unfitted) */
  if(strip.classList.contains('in-hub')){hubFit();return;}
  if(!strip.style.height){strip.style.setProperty('--ss','1');return;}
  const k=SET.size/13,inner=strip.clientHeight-8,base=34*k;
  let ss=clamp(.75,inner/base,1.9);strip.style.setProperty('--ss',ss.toFixed(3));
  for(let i=0;i<14&&box.scrollHeight>box.clientHeight+1&&ss>.7;i++){ss*=.9;strip.style.setProperty('--ss',ss.toFixed(3));}
}
$('#files-btn').addEventListener('click',e=>{
  e.stopPropagation();const fb=e.currentTarget;if(menu&&menu.dataset.from==='files'){closeMenu();return;}
  const files=tiles.filter(t=>t.kind==='file');if(!files.length)return;
  const r=fb.getBoundingClientRect();
  const m=openMenu(r.left,r.top-6,{title:'Open files',noShells:true,groups:[
    {title:'',items:files.map(t=>[fileIcon(baseName(t.path),false),baseName(t.path)+(t.view?.dirty?'  ●':'')+(t.mz?'  (minimized)':''),fileColor(t.path),()=>jump(t),baseName(FS.parent(t.path))])},
    {title:'',items:[['−','Fold all files','#98989D',()=>files.forEach(x=>{if(!x.el.classList.contains('min'))fold(x);})],
      ['×','Close all files','#FF5F57',async()=>{for(const x of files.slice()){await requestClose(x);}}]]}]});
  m.dataset.from='files';fb.setAttribute('aria-expanded','true');
  /* right-click a file in the list: Show, Fold, Close for that window */
  const rows=[...m.querySelectorAll('.mi')];files.forEach((t,i)=>{if(rows[i])rows[i]._tile=t;});
  m.addEventListener('contextmenu',ev=>{const t=ev.target.closest('.mi')?._tile;if(!t)return;ev.preventDefault();ev.stopPropagation();
    /* opens on top of the list; picking an action closes both, Esc or a click elsewhere in the list closes only this one */
    openMenu(ev.clientX,ev.clientY,{sub:true,title:baseName(t.path),noShells:true,groups:[{title:'',items:winItems(t)}]});});
});
/* right-clicking the Files button opens the same list */
$('#files-btn').addEventListener('contextmenu',e=>{e.preventDefault();if(!(menu&&menu.dataset.from==='files'))e.currentTarget.click();});
/* with keys, the bar's menu shows the window shortcuts in its right column, Minimize, Fold and Close only for the front window (the keys act on that one); the Files list's menu shows none */
const winItems=(t,keys)=>{const hs=id=>keys&&t===front?hkSub(id):'',n=hkOrder().indexOf(t)+1;
  return [['◎','Show',t.color,()=>jump(t),keys&&n>=1&&n<=9?hkSub('win.jump',n):''],...(canMin(t)&&!t.mz?[['↓','Minimize',t.color,()=>minimize(t),hs('win.minimize')]]:[]),['−',t.el.classList.contains('min')?'Unfold':'Fold',t.color,()=>fold(t),hs('win.fold')],['×','Close','#FF5F57',()=>requestClose(t),hs('win.close')]];};
/* show a window: back from the bar, unfolded, in front, a ping around it (amber while its agent waits on you; not
   after a restore, which already shows where it went). instant: from a key, no restore animation */
function jump(t,instant){const back=!!t.mz;restore(t,instant);if(t.el.classList.contains('min'))fold(t);t.el.classList.toggle('pa',t.ag?.st==='waiting');bringToFront(t);if(!back)ping(t);t.term?.focus();}

/* the bar: drag the dotted handle to move it, the right edge to resize it; it stays where you put it */
const STRIP_KEY='canvas-terminal-strip';
function placeStrip(){
  if(strip.classList.contains('in-hub')){hubFitSoon();return;}
  const s=store.get(STRIP_KEY);
  if(!s){strip.classList.remove('placed');strip.style.left=strip.style.top=strip.style.width=strip.style.height='';fitStrip();stripCenter();return;}
  strip.classList.add('placed');const W=surface.clientWidth,H=surface.clientHeight;
  strip.style.width=s.w?Math.min(s.w,W-16)+'px':'';strip.style.height=s.h?Math.min(s.h,H-16)+'px':'';fitStrip();
  const w=strip.offsetWidth,h=strip.offsetHeight;
  strip.style.left=clamp(8,s.x,Math.max(8,W-w-8))+'px';strip.style.top=clamp(8,s.y,Math.max(8,H-h-8))+'px';
}
/* a bar nobody moved sits in the middle of the window, not of the board beside the sidebar; a wide one stays on the board.
   A translate, so the bar's own size and wrapping never depend on it. */
function stripCenter(){
  if(strip.hidden||strip.classList.contains('placed')||strip.classList.contains('in-hub'))return;
  const w=surface.offsetWidth,win=surface.parentElement.clientWidth/2-surface.offsetLeft-w/2,room=Math.max(0,w/2-strip.offsetWidth/2-8);
  strip.style.setProperty('--cx',clamp(-room,win,room).toFixed(1)+'px');
}
{const ro=new ResizeObserver(stripCenter);ro.observe(surface);ro.observe(strip);}
function stripRect(){const r=strip.getBoundingClientRect(),sr=surface.getBoundingClientRect();return{x:r.left-sr.left,y:r.top-sr.top,w:r.width,h:r.height};}
function saveStrip(){const r=stripRect();store.set(STRIP_KEY,{x:Math.round(r.x),y:Math.round(r.y),w:strip.style.width?Math.round(r.w):0,h:strip.style.height?Math.round(r.h):0});}
{
  const handle=strip.querySelector('.handle'),rs=strip.querySelector('.rs');
  handle.addEventListener('pointerdown',e=>{if(e.button!==0||strip.classList.contains('in-hub'))return;e.preventDefault();try{handle.setPointerCapture(e.pointerId);}catch{}
    const r=stripRect();strip.classList.add('placed','moving');strip.style.left=r.x+'px';strip.style.top=r.y+'px';
    const ox=e.clientX-r.x,oy=e.clientY-r.y;
    const mv=ev=>{const W=surface.clientWidth,H=surface.clientHeight;
      strip.style.left=clamp(8,ev.clientX-ox,W-r.w-8)+'px';strip.style.top=clamp(8,ev.clientY-oy,H-r.h-8)+'px';};
    const up=()=>{strip.classList.remove('moving');handle.removeEventListener('pointermove',mv);handle.removeEventListener('pointerup',up);handle.removeEventListener('pointercancel',up);saveStrip();};
    handle.addEventListener('pointermove',mv);handle.addEventListener('pointerup',up);handle.addEventListener('pointercancel',up);});
  rs.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();try{rs.setPointerCapture(e.pointerId);}catch{}
    const r=stripRect();strip.classList.add('placed');strip.style.left=r.x+'px';strip.style.top=r.y+'px';const sx=e.clientX;
    let raf=0;const mv=ev=>{strip.style.width=clamp(180,r.w+ev.clientX-sx,surface.clientWidth-r.x-8)+'px';cancelAnimationFrame(raf);raf=requestAnimationFrame(fitStrip);};
    const up=()=>{rs.removeEventListener('pointermove',mv);rs.removeEventListener('pointerup',up);rs.removeEventListener('pointercancel',up);fitStrip();saveStrip();};
    rs.addEventListener('pointermove',mv);rs.addEventListener('pointerup',up);rs.addEventListener('pointercancel',up);});
  /* top-right corner: width to the right, height upward (the bottom edge stays put) */
  const rc=strip.querySelector('.rc');
  rc.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();try{rc.setPointerCapture(e.pointerId);}catch{}
    const r=stripRect();strip.classList.add('placed');strip.style.left=r.x+'px';strip.style.top=r.y+'px';const sx=e.clientX,sy=e.clientY,bottom=r.y+r.h,minH=Math.round(38*SET.size/13);
    let raf=0;const mv=ev=>{const w=clamp(180,r.w+ev.clientX-sx,surface.clientWidth-r.x-8),h=clamp(minH,r.h-(ev.clientY-sy),Math.min(420,bottom-8));
      strip.style.width=w+'px';strip.style.height=h+'px';strip.style.top=(bottom-h)+'px';cancelAnimationFrame(raf);raf=requestAnimationFrame(fitStrip);};
    const up=()=>{rc.removeEventListener('pointermove',mv);rc.removeEventListener('pointerup',up);rc.removeEventListener('pointercancel',up);fitStrip();saveStrip();};
    rc.addEventListener('pointermove',mv);rc.addEventListener('pointerup',up);rc.addEventListener('pointercancel',up);});
  /* right-click the bar: this window's actions, then layouts for every window */
  /* keys: win.layouts */
  strip.addEventListener('contextmenu',e=>{e.preventDefault();stripMenu(e.target.closest('.items button')?._tile,e.clientX,e.clientY);});
}
/* the five layouts, for the bar's menu and the hub's Layouts button */
const layoutItems=()=>{const L='#64D2FF';return[['▦','Grid',L,()=>arrange('grid'),hkSub('win.grid')],['▥','Side by side',L,()=>arrange('cols'),hkSub('win.cols')],['▤','Stacked',L,()=>arrange('rows'),hkSub('win.rows')],['❐','Cascade',L,()=>arrange('cascade'),hkSub('win.cascade')],['◧','Focus front window',L,()=>arrange('focus'),hkSub('win.focus')]];};
/* the hub's items: docked, Float the bar and the three dock sizes (the one in use checked); floating, Dock to the edge.
   Float the bar is data-mid hub.float, which Nova never presses (NOVA_PRESS_NEVER) */
const hubBarItems=()=>{const G='#98989D';if(HUB.float)return[['⇲','Dock to the edge',G,()=>hubSet(false,'menu')]];
  return[['⇱','Float the bar',G,()=>hubSet(true,'menu'),'','hub.float'],...[['s','Small'],['m','Normal'],['l','Large']].map(([k,n])=>['◫','Dock size: '+n,G,()=>hubSize(k),HUB.size===k?'✓':''])];};
/* the bar's menu: window t's actions (none: no window), then layouts for every window. Without a place (Nova's
   win.layouts) it opens over the bar, or the middle of the board while the bar is hidden */
function stripMenu(t,x,y){
  if(x==null){const r=(strip.hidden?surface:strip).getBoundingClientRect();x=r.left+r.width/2;y=strip.hidden?r.top+r.height/2:r.top;}
  const groups=[];
  if(t)groups.push({title:t.label,items:winItems(t,true)});
  groups.push({title:'Arrange windows',items:layoutItems()});
  const all=[['−','Fold all','#98989D',()=>tiles.forEach(x=>{if(!x.mz&&!x.el.classList.contains('min'))fold(x);}),hkSub('win.foldall')],
    ['+','Unfold all','#98989D',()=>tiles.forEach(x=>{if(!x.mz&&x.el.classList.contains('min'))fold(x);}),hkSub('win.foldall')]];
  const dead=tiles.filter(x=>x.state==='dead');if(dead.length)all.push(['×','Close ended windows ('+dead.length+')','#FF5F57',()=>dead.forEach(x=>closeTile(x))]);
  if(HUB.float)all.push(['↺','Reset bar position','#98989D',()=>{store.set(STRIP_KEY,null);placeStrip();}]);
  groups.push({title:'All windows',items:all});
  /* the Nova hub: docked, Float the bar and Dock size; floating, Dock to the edge */
  groups.push({title:'',items:hubBarItems()});
  openMenu(x,y,{title:t?'Window':'Windows',noShells:true,groups});
}
/* lay every window out again; sizes jump, positions glide on a critically damped spring. only (Nova's media compare):
   just those windows, in the mode's rects for them; every other window stays where it is */
