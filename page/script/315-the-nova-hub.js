/* ==================== the Nova hub (round 73 C, mockups/round73/c-nova-hub.html) ====================
   The bar, Nova and her chips as one dock seated on the board's bottom edge, centered on the board: the windows on
   the left wing (today's #strip, moved in, so every bar function keeps its element), Nova in the middle (the hub
   button), her chips on the right wing. "Float the bar" (HUB.float) puts #strip back into #surface with today's
   whole layout: placeStrip, fitStrip, canvas-terminal-strip. The dock reserves its height at the board's bottom
   (hubReserve): fill, the layouts and the clamps end at its top. Placement is computed on a change (a
   ResizeObserver on the dock and the surface, renderStrip, applySettings), never per frame.
   HUB is a var: renderStrip, applySettings and the board read it before this part runs. */
var HUB={dragged:false,float:false,size:'m',noted:false,el:null,core:null,wingL:null,wingR:null,h:0,raf:0,ro:null};
var HUB_KEY='canvas-terminal-hub';
function hubLoad(){
  const s=store.get(HUB_KEY);
  HUB.float=!!(s&&s.float);HUB.size=s&&['s','m','l'].includes(s.size)?s.size:'m';HUB.noted=!!(s&&s.noted);
}
function hubSave(){store.set(HUB_KEY,{float:HUB.float,size:HUB.size,noted:HUB.noted});}
function hubMount(){
  if(HUB.el)return HUB.el;
  const el=document.createElement('div');el.id='hub';el.className='hubdock';el.hidden=true;
  el.setAttribute('role','group');el.setAttribute('aria-label','Windows and Nova');
  el.innerHTML='<div class="wing l"></div><span class="gap" aria-hidden="true"></span><div class="wing r"></div>'+
    '<button class="hub" type="button" data-key="nova.talk" data-tl="Talk to Nova" aria-pressed="false"><span class="hl" aria-hidden="true">NOVA</span></button>';
  board.after(el);
  HUB.el=el;HUB.wingL=el.querySelector('.wing.l');HUB.wingR=el.querySelector('.wing.r');HUB.core=el.querySelector('.hub');
  const b=HUB.core;
  /* a click leaves the keyboard focus where it was (the terminal), as NOVA AI does */
  b.addEventListener('mousedown',e=>e.preventDefault());
  /* a drag takes Nova out of the hub onto the board (605, novaHubDown); its release is no click */
  b.addEventListener('pointerdown',e=>novaHubDown(e));
  b.addEventListener('click',()=>{if(HUB.dragged){HUB.dragged=false;return;}novaBtnClick('hub');});
  b.addEventListener('contextmenu',e=>novaMenuAt(e,b,'hub'));
  hubLabel();
  HUB.ro=new ResizeObserver(()=>hubFitSoon());HUB.ro.observe(el);HUB.ro.observe(surface);
  return el;
}
/* the hub button's name says its key as bound */
function hubLabel(){const b=HUB&&HUB.core;if(!b)return;const k=typeof hkSub==='function'?hkSub('nova.talk'):'';
  const n='Nova. Click to talk'+(k?' ('+k+')':'');b.setAttribute('aria-label',n);b.title=n;}
/* docked mode is on and the dock shows: there is a window to list, or Nova to sit in the middle */
function hubOn(){return !!HUB&&!!HUB.el&&!HUB.float&&!HUB.el.hidden;}
/* board px the dock takes at the board's bottom (0 when floating or not shown) */
/* shown but not fitted yet (its first fit waits for a frame): its height as drawn, so the first window of a run (made
   in the same frame) already ends above it */
function hubReserve(){return hubOn()?HUB.h||HUB.el.offsetHeight:0;}
/* the dock's rect in board px (the board fills the surface) */
function hubRect(){
  if(!hubOn())return null;const r=HUB.el.getBoundingClientRect(),b=board.getBoundingClientRect();
  return{l:r.left-b.left,t:r.top-b.top,w:r.width,h:r.height};
}
/* the hub button's center on the page */
function hubPt(){
  if(!hubOn()||HUB.core.hidden)return null;const r=HUB.core.getBoundingClientRect();
  return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null;
}
/* where #strip lives and whether the dock shows; cheap, called from renderStrip, applySettings and hubSet */
function hubApply(){
  if(!HUB||!HUB.el)return;
  const docked=!HUB.float,nova=SET.nova!==false;
  if(docked){if(strip.parentNode!==HUB.wingL){HUB.wingL.appendChild(strip);strip.classList.add('in-hub');
      strip.classList.remove('placed','moving');strip.style.left=strip.style.top=strip.style.width=strip.style.height='';strip.style.removeProperty('--cx');}}
  else if(strip.parentNode!==surface){surface.insertBefore(strip,$('#toast'));strip.classList.remove('in-hub');}
  if(HUB.core.hidden===nova)HUB.core.hidden=!nova;
  HUB.el.classList.toggle('no-nova',!nova);
  const show=docked&&(nova||!strip.hidden);
  if(HUB.el.hidden===show){HUB.el.hidden=!show;hubFitSoon();}
  /* Nova rests in the hub only while it is docked (605); her chips sit in the right wing then (763) */
  novaHubSync();
  if(HUB.ns)nsHubSync();
}
function hubFitSoon(){if(!HUB.raf)HUB.raf=requestAnimationFrame(()=>{HUB.raf=0;hubFit();});}
/* a bar text that changed (the summary: "2 working", then "All idle") may fit a fuller step again: the ResizeObserver
   sees the dock grow into a smaller step, but in that step a shorter text changes nothing it can see */
function hubRefit(){if(hubOn()&&(strip.classList.contains('short')||HUB.overList?.length||parseFloat(strip.style.getPropertyValue('--ss'))<(HUB_SS[HUB.size]||1)-.001))hubFitSoon();}
/* refits the dock: its height kept for the board's reserve (a change clamps the windows once) and as --hubh for
   the panels that end above it */
function hubFit(){
  if(!HUB||!HUB.el)return;
  if(hubOn())hubWing();
  const h=hubOn()?HUB.el.offsetHeight:0;
  /* on #app (the cockpit sits outside the surface): --hubh, the dock's height; --hubgap, where the cockpit and What
     Nova did end (12 px above the dock; 0 when floating, their old place) */
  if(h!==HUB.h){HUB.h=h;const a=$('#app');a.style.setProperty('--hubh',h+'px');a.style.setProperty('--hubgap',h?h+12+'px':'0px');if(tiles.length)clampAll();}
}
/* docked or floating; how: 'menu', 'grip' or 'start' */
function hubSet(float,how){
  float=!!float;if(float===HUB.float&&how!=='start')return;
  HUB.float=float;hubSave();hubApply();
  if(float){hubWingClear();strip.style.removeProperty('--ss');placeStrip();}
  else fitStrip();
  hubFit();clampAll();
  log.info('hub',float?'float':'dock',{op:float?'float':'dock',how});
}
/* ---- the windows wing: its tools, how it fits, Dock size, the grip ---- */
/* Dock size: the wings' --ss (Small, Normal, Large) */
var HUB_SS={s:.85,m:1,l:1.15};
function hubSize(sz){if(!HUB_SS[sz])return;HUB.size=sz;hubSave();hubFit();log.info('hub','size',{op:'size'});}
/* the most a wing may take: half the board less half the hub and 8 px (the dock's padding and gaps included) */
function hubWingMax(){const k=SET.size/13;return Math.max(0,(board.clientWidth-16-104*k)/2-8);}
/* buttons the overflow hid come back; the labels too */
function hubWingClear(){
  strip.classList.remove('short');
  for(const b of strip.querySelectorAll('.items button'))if(b._over){b.hidden=false;b._over=false;}
  HUB.overList=[];if(HUB.over)HUB.over.hidden=true;
}
/* fits the windows wing into its room: first the buttons get smaller (--ss down in 0.9 steps to 0.75, as fitStrip),
   then they show the glyph and the number only (the full name in the tooltip), then the last ones go behind "+N".
   Runs on a change only (renderStrip, the ResizeObserver, applySettings); the bar's order (hkOrder) never changes */
function hubWing(){
  hubWingClear();
  const max=hubWingMax(),need=()=>strip.offsetWidth;
  let ss=HUB_SS[HUB.size]||1;strip.style.setProperty('--ss',ss.toFixed(3));
  for(let i=0;i<14&&need()>max+.5&&ss>.75;i++){ss=Math.max(.75,ss*.9);strip.style.setProperty('--ss',ss.toFixed(3));}
  if(need()<=max+.5)return;
  strip.classList.add('short');
  if(need()<=max+.5)return;
  const btns=[...strip.querySelectorAll('.items button')],over=hubOverBtn();over.hidden=false;
  for(let i=btns.length-1;i>=0&&need()>max+.5;i--){const b=btns[i];b.hidden=true;b._over=true;HUB.overList.unshift(b._tile);over.textContent='+'+HUB.overList.length;}
  over.setAttribute('aria-label',HUB.overList.length+' more windows');over.title=over.getAttribute('aria-label');
}
/* "+N": the windows the wing has no room for, as a menu (each row as its button) */
function hubOverBtn(){
  if(HUB.over)return HUB.over;
  const b=document.createElement('button');b.className='files-btn hub-over';b.type='button';b.hidden=true;b.setAttribute('aria-haspopup','menu');
  b.addEventListener('click',e=>{e.stopPropagation();if(menu&&menu.dataset.from==='hub-over'){closeMenu();return;}
    const order=hkOrder(),r=b.getBoundingClientRect();
    const items=HUB.overList.filter(t=>tiles.includes(t)).map(t=>{const n=order.indexOf(t)+1;
      return[t.kind==='agent'?'✻':t.kind==='dock'?'◈':t.kind==='preview'?'◐':'>_',t.label||'',t.color,()=>jump(t),n>=1&&n<=9?hkSub('win.jump',n):''];});
    const m=openMenu(r.left,r.top-6,{title:'More windows',noShells:true,groups:[{title:'',items}]});m.dataset.from='hub-over';});
  strip.querySelector('.items').after(b);HUB.over=b;return b;
}
/* Layouts as an icon (its name in the tooltip): the five layouts, upward */
function hubLayouts(b){
  if(menu&&menu.dataset.from==='layouts'){closeMenu();return;}
  const r=b.getBoundingClientRect(),m=openMenu(r.left,r.top-6,{title:'Layouts',noShells:true,groups:[{title:'',items:layoutItems()}]});
  m.dataset.from='layouts';b.setAttribute('aria-expanded','true');
}
function hubTools(){
  const lay=document.createElement('button');lay.className='files-btn lay-btn';lay.type='button';lay.setAttribute('aria-haspopup','menu');
  lay.title='Layouts';lay.setAttribute('aria-label','Layouts');
  lay.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="5" height="5" rx="1"/><rect x="9" y="2.5" width="5" height="5" rx="1"/><rect x="2" y="9.5" width="5" height="4" rx="1"/><rect x="9" y="9.5" width="5" height="4" rx="1"/></svg>';
  lay.addEventListener('click',e=>{e.stopPropagation();hubLayouts(lay);});
  $('#files-btn').after(lay);
  const sep=document.createElement('span');sep.className='hub-sep';sep.setAttribute('aria-hidden','true');strip.querySelector('.items').after(sep);
}
/* the grip: dragged up past 24 px it floats the bar, which then sits under the pointer */
function hubGripDown(e){
  const h=e.currentTarget;e.preventDefault();try{h.setPointerCapture(e.pointerId);}catch{}
  const sy=e.clientY;
  const end=()=>{h.removeEventListener('pointermove',mv);h.removeEventListener('pointerup',end);h.removeEventListener('pointercancel',end);};
  const mv=ev=>{if(sy-ev.clientY<=24)return;end();
    const sr=surface.getBoundingClientRect();store.set(STRIP_KEY,{x:Math.round(ev.clientX-sr.left-10),y:Math.round(ev.clientY-sr.top-16),w:0,h:0});hubSet(true,'grip');};
  h.addEventListener('pointermove',mv);h.addEventListener('pointerup',end);h.addEventListener('pointercancel',end);
}
/* the first start after the update: docked once, and one toast for people who used Helm before (new users start
   with the dock and need no news of it) */
function hubNote(){
  if(HUB.noted)return;HUB.noted=true;hubSave();
  if(!HUB.float&&ONB_OLD)toast('The bar, Nova and her chips are now one dock at the bottom. Right-click it to float the bar.',7000);
}
hubLoad();hubMount();hubTools();hubApply();
strip.querySelector('.handle').addEventListener('pointerdown',e=>{if(e.button===0&&strip.classList.contains('in-hub'))hubGripDown(e);});
setTimeout(hubNote,1500);
