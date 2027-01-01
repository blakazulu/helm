/* ==================== the Nova AI hub (round 73 C, mockups/round73/c-nova-hub.html) ====================
   The bar, Nova AI and her chips as one dock seated on the board's bottom edge, centered on the window (hubCenter): the windows on
   the left wing (today's #strip, moved in, so every bar function keeps its element), Nova AI in the middle (the hub
   button), Drift and her chips on the right wing. The bar never floats (the user, 2026-12-14): the dock sits at the left, the
   center (the default) or the right of the board's bottom edge (HUB.pos, Dock: Left / Center / Right in the bar's
   menu); a saved float:true from before is docked. The dock reserves its height at the board's bottom (hubReserve):
   fill, the layouts and the clamps end at its top. Placement is computed on a change (a ResizeObserver on the dock
   and the surface, renderStrip, applySettings), never per frame.
   HUB is a var: renderStrip, applySettings and the board read it before this part runs. */
var HUB={dragged:false,pos:'c',size:'m',noted:false,el:null,core:null,wingL:null,wingR:null,h:0,raf:0,ro:null};
var HUB_KEY='canvas-terminal-hub';
/* Dock: Left, Center, Right; the dock keeps its 8 px margin from the board's side (as its max-width) */
var HUB_POS={l:'Left',c:'Center',r:'Right'};
function hubLoad(){
  const s=store.get(HUB_KEY);
  HUB.pos=s&&Object.hasOwn(HUB_POS,s.pos)?s.pos:'c';HUB.size=s&&['s','m','l'].includes(s.size)?s.size:'m';HUB.noted=!!(s&&s.noted);
  /* the floating bar is gone: a saved float:true is docked (and saved without it) */
  if(s&&s.float){hubSave();log.info('hub','float migrated',{op:'dock'});}
}
function hubSave(){store.set(HUB_KEY,{pos:HUB.pos,size:HUB.size,noted:HUB.noted});}
function hubMount(){
  if(HUB.el)return HUB.el;
  const el=document.createElement('div');el.id='hub';el.className='hubdock';el.hidden=true;
  el.setAttribute('role','group');el.setAttribute('aria-label','Windows and Nova AI');
  el.innerHTML='<div class="wing l"></div><span class="gap" aria-hidden="true"></span><div class="wing r"></div>'+
    '<button class="hub" type="button" data-key="nova.talk" data-tl="Talk to Nova AI" aria-pressed="false"><span class="hl" aria-hidden="true">NOVA</span></button>';
  board.after(el);
  HUB.el=el;HUB.wingL=el.querySelector('.wing.l');HUB.wingR=el.querySelector('.wing.r');HUB.core=el.querySelector('.hub');
  /* the windows wing is today's #strip, moved in once (every bar function keeps its element) */
  HUB.wingL.appendChild(strip);strip.classList.add('in-hub');
  HUB.drift=$('#drift-btn');HUB.wingR.appendChild(HUB.drift);
  hubPosApply();
  const b=HUB.core;
  /* a click leaves the keyboard focus where it was (the terminal), as NOVA AI does */
  b.addEventListener('mousedown',e=>e.preventDefault());
  /* a drag takes Nova AI out of the hub onto the board (605, novaHubDown); its release is no click */
  b.addEventListener('pointerdown',e=>novaHubDown(e));
  b.addEventListener('click',()=>{if(HUB.dragged){HUB.dragged=false;return;}novaBtnClick('hub');});
  b.addEventListener('contextmenu',e=>novaMenuAt(e,b,'hub'));
  hubLabel();
  /* the center goes straight from the observer (after layout, before paint), so it never lags the sidebar's spring */
  HUB.ro=new ResizeObserver(()=>{hubCenter();hubFitSoon();});HUB.ro.observe(el);HUB.ro.observe(surface);
  return el;
}
/* the hub button's name says its key as bound */
function hubLabel(){const b=HUB&&HUB.core;if(!b)return;const k=typeof hkSub==='function'?hkSub('nova.talk'):'';
  const n='Nova AI. Click to talk'+(k?' ('+k+')':'');b.setAttribute('aria-label',n);b.dataset.tip=n;}
/* the dock shows: there is a window to list, or Nova AI to sit in the middle */
function hubOn(){return !!HUB&&!!HUB.el&&!HUB.el.hidden;}
/* board px the dock takes at the board's bottom (0 while it is not shown) */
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
/* whether the dock shows and Nova AI's part of it; cheap, called from renderStrip and applySettings */
function hubApply(){
  if(!HUB||!HUB.el)return;
  const nova=SET.nova!==false;
  if(HUB.core.hidden===nova)HUB.core.hidden=!nova;
  HUB.el.classList.toggle('no-nova',!nova);
  const show=nova||!strip.hidden;
  if(HUB.el.hidden===show){HUB.el.hidden=!show;hubFitSoon();}
  /* Nova AI rests in the hub while the dock shows (605); her chips sit in the right wing then (763) */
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
  if(hubOn()){hubWing();hubDrift();}
  /* the chips' wing: the Memory chip steps out when the wing has no room for it (76951) */
  if(typeof memChipFit==='function')memChipFit();
  const h=hubOn()?HUB.el.offsetHeight:0;
  /* on #app (the cockpit sits outside the surface): --hubh, the dock's height; --hubgap, where the cockpit and What
     Nova AI did end (12 px above the dock's top at every Dock place; 0 while the dock is not shown) */
  if(h!==HUB.h){HUB.h=h;const a=$('#app');a.style.setProperty('--hubh',h+'px');a.style.setProperty('--hubgap',h?h+12+'px':'0px');if(tiles.length)clampAll();}
  hubCenter();
}
/* Dock: Center sits on the middle of the window, not of the board (the user, 2026-12-16): --hubx is the window's
   middle in the surface's px, kept so the dock stays 8 px inside the board's sides (a wide sidebar or a narrow window
   moves it right of the window's middle rather than over the sidebar). Run from the surface's and the dock's
   ResizeObserver and hubFit only (the sidebar's width spring resizes the surface), never per frame of its own */
function hubCenter(){
  if(!hubOn())return;
  /* a race moves the board out of view (DR.away, part 770): its place without that */
  const s=DR?.away?{left:surface.offsetLeft,width:surface.offsetWidth}:surface.getBoundingClientRect(),w=HUB.el.offsetWidth,lo=8+w/2,hi=s.width-8-w/2;
  const x=lo>hi?s.width/2:Math.min(hi,Math.max(lo,innerWidth/2-s.left)),v=Math.round(x*2)/2+'px';
  if(HUB.cx!==v){HUB.cx=v;HUB.el.style.setProperty('--hubx',v);
    /* the open cards stay above their chips */
    if(typeof nsClampAll==='function'&&!HUB.cards)HUB.cards=requestAnimationFrame(()=>{HUB.cards=0;nsClampAll();});}
}
/* the dock's place on the board's bottom edge: its class (none for the center) */
function hubPosApply(){if(!HUB.el)return;HUB.el.classList.toggle('pos-l',HUB.pos==='l');HUB.el.classList.toggle('pos-r',HUB.pos==='r');}
/* Dock: Left, Center or Right (p: 'l', 'c', 'r'; how: 'menu'). An instant move, as Dock size is (no motion of its own);
   whatever stands on the dock follows: Nova AI at rest in the hub moves with it, the cards above their chips and the
   risen Nova AI are placed again (hubPt, hubRect and novaBtnPt read the dock where it is) */
function hubPosSet(p,how){
  if(!Object.hasOwn(HUB_POS,p)||p===HUB.pos)return;
  HUB.pos=p;hubSave();hubPosApply();hubFit();
  if(typeof nsClampAll==='function')nsClampAll();
  if(typeof novaHubPosMoved==='function')novaHubPosMoved();
  log.info('hub','pos',{op:'pos',pos:p,how});
}
/* ---- the windows wing: its tools, how it fits, Dock size ---- */
/* Dock size: the wings' --ss (Small, Normal, Large) */
var HUB_SS={s:.85,m:1,l:1.15};
function hubSize(sz){if(!HUB_SS[sz])return;HUB.size=sz;hubSave();hubFit();log.info('hub','size',{op:'size'});}
/* the most a wing may take: half the board less half the hub and 8 px (the dock's padding and gaps included) */
function hubWingMax(){const k=SET.size/13;return Math.max(0,(board.clientWidth-16-104*k)/2-8);}
/* buttons the overflow hid come back; the demo's pills and the summary too */
function hubWingClear(){
  strip.classList.remove('short','tight','tiny');
  for(const b of strip.querySelectorAll('.items button'))if(b._over){b.hidden=false;b._over=false;}
  HUB.overList=[];if(HUB.over)HUB.over.hidden=true;
}
/* the steps --ss takes down when the wing is crowded: one ladder for every Dock size, so Large never ends below Normal */
var HUB_SS_STEPS=[1.15,1,.9];
/* fits the windows wing into its room. A window's button always has its name (the user, round 120 A): first the buttons get
   a little smaller (--ss down HUB_SS_STEPS), then the demo's pills drop their words, then the summary goes, then the last windows go
   behind one button with a windows icon, never the first one (the window in front).
   Runs on a change only (renderStrip, the ResizeObserver, applySettings); the bar's order (hkOrder) never changes */
function hubWing(){
  /* measured at its natural width (the bar fills its wing and keeps the windows at the left); never painted so */
  strip.classList.add('fit');
  try{hubWingRun();}finally{strip.classList.remove('fit');}
}
function hubWingRun(){
  hubWingClear();
  const max=hubWingMax(),full=()=>strip.offsetWidth>max+.5;
  let ss=HUB_SS[HUB.size]||1;const size=v=>{ss=v;strip.style.setProperty('--ss',v.toFixed(3));};size(ss);
  for(const v of HUB_SS_STEPS)if(v<ss&&full())size(v);
  if(full())strip.classList.add('short');
  if(!full())return;
  strip.classList.add('tight');if(!full())return;
  /* smaller still, when that leaves every window its button */
  const was=ss;size(.8);if(!full())return;size(was);
  const btns=[...strip.querySelectorAll('.items button')].filter(b=>b._tile);hubOverBtn();
  for(let i=btns.length-1;i>0&&full();i--){const b=btns[i];b.hidden=true;b._over=true;HUB.overList.unshift(b._tile);HUB.over.hidden=false;hubOverMark();}
  /* a narrow window: smaller still, so the window in front keeps its name */
  if(full())size(.8);
  if(full())strip.classList.add('tiny');
}
/* what the windows button says: how many it holds, with a dot while one of them waits for the user (also from ckDot) */
const hubWaits=t=>(t.ag?.st||t.aiSt)==='waiting'||!!t.tmWait;
function hubOverMark(){
  const b=HUB?.over,l=HUB?.overList;if(!b||!l?.length)return;const n=l.length,w=l.filter(hubWaits).length;
  b.querySelector('.n').innerHTML=n+'<span> more</span>';b.classList.toggle('waiting',w>0);
  b.dataset.tip=n+(n===1?' more window':' more windows')+(w?', '+w+(w===1?' waits':' wait')+' for you':'');b.setAttribute('aria-label',b.dataset.tip);
}
/* the windows the wing has no room for, as a menu: each row as its button, with what the window does now */
function hubOverBtn(){
  if(HUB.over)return HUB.over;
  const b=document.createElement('button');b.className='files-btn hub-over';b.type='button';b.hidden=true;b.setAttribute('aria-haspopup','menu');
  b.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M5 5V3.2A1.2 1.2 0 0 1 6.2 2h6.6A1.2 1.2 0 0 1 14 3.2v5.6a1.2 1.2 0 0 1-1.2 1.2H11"/><rect x="2" y="5" width="9" height="8.5" rx="1.2"/></svg><span class="n"></span><i class="wt" aria-hidden="true"></i><span class="chev" aria-hidden="true">▾</span>';
  b.addEventListener('click',e=>{e.stopPropagation();if(menu&&menu.dataset.from==='hub-over'){closeMenu();return;}
    const r=b.getBoundingClientRect(),says=t=>hubWaits(t)?'Waits for you':t.state==='dead'?'Ended':t.state==='busy'||t.ag?.st==='working'?'Working':t.mz?'Minimized':'Idle';
    const items=HUB.overList.filter(t=>tiles.includes(t)).map(t=>[t.kind==='agent'?'✻':t.ai?aiSvg(aiOf(t.ai)):t.kind==='dock'?'◈':t.kind==='preview'?'◐':'>_',t.label||'',t.color,()=>jump(t),says(t)]);
    const m=openMenu(r.left,r.top-6,{title:'More windows',noShells:true,groups:[{title:'',items}]});m.dataset.from='hub-over';b.setAttribute('aria-expanded','true');});
  strip.querySelector('.items').after(b);HUB.over=b;return b;
}
/* Drift's button, the first thing at Nova AI's right (the user, round 120). Nothing open: a large pill with words, when the
   wing has room for it beside her chips */
function hubDrift(){
  const el=HUB.el,b=HUB.drift,c=typeof NS!=='undefined'&&NS.chips?.get('memory')?.btn,off=c?.classList.contains('mem-fit');
  b.style.setProperty('--ss',HUB_SS[HUB.size]||1);el.classList.toggle('idle',strip.classList.contains('empty'));if(!el.classList.contains('idle'))return;
  c?.classList.remove('mem-fit');if(hubRightW()>hubWingMax()+.5)el.classList.remove('idle');c?.classList.toggle('mem-fit',!!off);
}
/* how wide the right wing is: Drift, and her chips while they show */
const hubRightW=()=>HUB.drift.offsetWidth+(typeof NS!=='undefined'&&NS.el&&NS.el.parentNode===HUB.wingR?NS.el.offsetWidth+3:0);
/* Layouts as an icon (its name in the tooltip): the five layouts, upward */
function hubLayouts(b){
  if(menu&&menu.dataset.from==='layouts'){closeMenu();return;}
  const r=b.getBoundingClientRect(),m=openMenu(r.left,r.top-6,{title:'Layouts',noShells:true,groups:[{title:'',items:layoutItems()}]});
  m.dataset.from='layouts';b.setAttribute('aria-expanded','true');
}
function hubTools(){
  const lay=document.createElement('button');lay.className='files-btn lay-btn';lay.type='button';lay.setAttribute('aria-haspopup','menu');
  lay.dataset.tip='Layouts';lay.setAttribute('aria-label','Layouts');
  lay.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="5" height="5" rx="1"/><rect x="9" y="2.5" width="5" height="5" rx="1"/><rect x="2" y="9.5" width="5" height="4" rx="1"/><rect x="9" y="9.5" width="5" height="4" rx="1"/></svg>';
  lay.addEventListener('click',e=>{e.stopPropagation();hubLayouts(lay);});
  $('#files-btn').after(lay);
  const sep=document.createElement('span');sep.className='hub-sep';sep.setAttribute('aria-hidden','true');strip.querySelector('.items').after(sep);
}
/* the first start after the update: docked once, and one toast for people who used Nova before (new users start
   with the dock and need no news of it) */
function hubNote(){
  if(HUB.noted)return;HUB.noted=true;hubSave();
  if(ONB_OLD)toast('The bar, Nova AI and her chips are now one dock at the bottom. Right-click it to move it left, center or right.',7000);
}
hubLoad();hubMount();hubTools();hubApply();
setTimeout(hubNote,1500);
