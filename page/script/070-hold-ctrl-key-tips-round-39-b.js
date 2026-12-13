/* ==================== hold Ctrl: key tips (round 39 B) ====================
   Hold Ctrl alone for half a second and every visible control that has a shortcut (data-key with data-tl or data-tip;
   the Settings list's rows and the cockpit's questions have neither) shows a keycap with the last key of its current
   keys (hkKeysOf, so a changed shortcut shows its new key; Enter is the return arrow). Blue: exactly Ctrl+Shift, green:
   Ctrl, purple: anything else. The window lights' tips sit just below the light, tips in the bar and on controls with
   words sit on their top edge, and the bar shows the legend. One fixed overlay (#keytips, no pointer events), built when the tips
   appear from each control's rect, measured again on resize (or a change of the bar's size) while they are up, emptied once they fade.
   Nothing runs while Ctrl is not held: the listeners only start or clear one timer. The timer starts on a Control
   key down with no other modifier, no repeat and no pointer button held; any other key, letting go of Ctrl, a pointer down (a Ctrl+drag in
   the sidebar never shows them), the wheel, leaving the window or hiding it puts them away. Holding Ctrl in a terminal
   is fine: Ctrl alone sends nothing, and no event is stopped here. Off: Settings > Appearance (canvas-terminal-keytips '0'). */
const KT_KEY='canvas-terminal-keytips';
const KT={t:0,on:false,el:null,leg:null,map:new Map(),clr:0,raf:0,down:false,off:String(store.get(KT_KEY))==='0'};
/* an open question, Settings, What's new, the Control center or the Ship sheet covers the rest: only what is inside it */
function ktScope(){
  if(dialogOpen){const d=[...document.querySelectorAll('.dlg')].pop();if(d)return d;}
  return WN.el||PF.el||CC.el||SH.el||document;
}
/* blue only for exactly Ctrl+Shift, green for Ctrl alone, purple for anything else (Alt, Shift, Win, a key alone) */
const ktCap=k=>{const m=k.slice(0,-1),last=k[k.length-1],is=(...x)=>m.length===x.length&&x.every(y=>m.includes(y));
  return{t:last==='Enter'?'↵':last,c:is('Ctrl','Shift')?'':is('Ctrl')?'c':'s'};};
/* the tips for what can be seen now: not hidden, zero-size, off-screen, in a minimized window, or under something else.
   Tips already up are moved in place (a resize), so they never flash; a new one fades in from .9 like the first ones.
   A tip of a control with words on it, or of anything in the bar, sits on the control's top edge so no word is covered
   (on its bottom edge at the top of the screen); the window lights' tips just below the light; others in the middle. */
function ktBuild(){
  const ov=KT.el,scope=ktScope(),W=innerWidth,H=innerHeight,old=KT.map,map=new Map(),up=ov.classList.contains('on'),fresh=[],found=[];let purple=false;
  /* first every read (rects, hit tests, the legend's place), then every write, so moving tips that are up (a resize)
     never makes the browser lay the page out again between two reads */
  for(const el of scope.querySelectorAll('[data-key][data-tl],[data-key][data-tip]')){
    const k=hkKeysOf(el.dataset.key,el.dataset.keyN);if(!k.length||k.includes('1-9'))continue;
    const r=el.getBoundingClientRect();
    if(r.width<2||r.height<2||r.right<=0||r.bottom<=0||r.left>=W||r.top>=H)continue;
    if(el.checkVisibility&&!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
    const cx=r.left+r.width/2,cy=r.top+r.height/2,hit=document.elementFromPoint(cx,cy);
    if(!hit||!(hit===el||el.contains(hit)))continue;
    const cap=ktCap(k),lt=!!el.closest('.lights');
    let y=cy;
    if(lt)y=r.bottom+11;
    else if(el.closest('#strip')||el.textContent.trim().length>1)y=r.top<16?r.bottom:r.top;
    found.push({el,cap,lt,x:cx,y});if(cap.c==='s')purple=true;
  }
  /* the legend: above the Nova hub while it is docked (315), on top of the bar (under it when the bar sits at the top),
     else at the bottom of the board or the open sheet */
  let lx=0,ly=0,below=false;
  if(found.length){
    if(scope===document&&hubOn()){const s=HUB.el.getBoundingClientRect(),c=HUB.core.hidden?null:HUB.core.getBoundingClientRect();lx=s.left+s.width/2;
      /* over the hub button, which rises above the dock, clear of its tip */
      ly=Math.min(s.top,c&&c.height?c.top:s.top)-16;}
    else if(scope===document&&!strip.hidden){const s=strip.getBoundingClientRect();lx=s.left+s.width/2;
      /* clear of the tips on the bar's buttons, which stand half above its top edge */
      if(s.top<60){ly=s.bottom+14;below=true;}else ly=s.top-16;}
    else{const s=(scope===document?surface:scope).getBoundingClientRect();lx=s.left+s.width/2;ly=s.bottom-12;}
  }
  for(const {el,cap,lt,x,y} of found){
    let tip=old.get(el);
    if(tip)old.delete(el);else{tip=document.createElement('span');fresh.push(tip);}
    const cls='keytip'+(cap.c?' '+cap.c:'')+(lt?' lt':'');if(tip.className!==cls)tip.className=cls;if(tip.textContent!==cap.t)tip.textContent=cap.t;
    tip.dataset.k=el.dataset.key;if(el.dataset.keyN)tip.dataset.n=el.dataset.keyN;else delete tip.dataset.n;
    tip.style.left=x+'px';tip.style.top=y+'px';map.set(el,tip);
  }
  for(const t of old.values())t.remove();KT.map=map;
  if(map.size){
    let lg=KT.leg;if(!lg){lg=KT.leg=document.createElement('div');lg.className='kt-leg';fresh.push(lg);}
    const html='<i></i>Blue Ctrl+Shift, <i class="c"></i>green Ctrl'+(purple?', <i class="s"></i>purple other keys':'');if(lg.innerHTML!==html)lg.innerHTML=html;
    lg.classList.toggle('below',below);lg.style.left=lx+'px';lg.style.top=ly+'px';
  }else if(KT.leg){KT.leg.remove();KT.leg=null;}
  if(fresh.length){
    /* new ones while the tips are up start small and clear, then grow in (one style pass) */
    if(up)fresh.forEach(t=>t.classList.add('kt-new'));
    ov.append(...fresh);
    if(up){void ov.offsetWidth;fresh.forEach(t=>t.classList.remove('kt-new'));}
  }
  return map.size;
}
/* the overlay is on only while it has a tip: no tips (everything covered) shows nothing, no legend either */
function ktPaint(){
  const n=ktBuild(),ov=KT.el;
  if(n&&!ov.classList.contains('on')){void ov.offsetWidth;ov.classList.add('on');}
  else if(!n)ov.classList.remove('on');
  return n;
}
function keyTipsShow(){
  clearTimeout(KT.t);KT.t=0;if(KT.off||document.hidden)return;
  if(!KT.el){KT.el=document.createElement('div');KT.el.id='keytips';KT.el.setAttribute('aria-hidden','true');document.body.appendChild(KT.el);}
  clearTimeout(KT.clr);KT.clr=0;KT.on=true;
  /* the tips start at .9 and transparent: one style pass, then they grow in (ones still fading out turn back) */
  const n=ktPaint();KT.ro.observe(strip);
  log.debug('keys','key tips shown',{count:n});
}
const ktClear=()=>{KT.el.textContent='';KT.map=new Map();KT.leg=null;};
/* now: gone at once (the switch turned off); else they fade and the overlay is emptied after */
function keyTipsHide(now){
  clearTimeout(KT.t);KT.t=0;if(!KT.on)return;KT.on=false;KT.ro.disconnect();
  KT.el.classList.remove('on');clearTimeout(KT.clr);KT.clr=0;
  if(now)ktClear();else KT.clr=setTimeout(()=>{KT.clr=0;if(!KT.on)ktClear();},160);
}
const ktStop=()=>{if(KT.t||KT.on)keyTipsHide();};
/* keys: app.keytips */
addEventListener('keydown',e=>{
  if(e.key==='Control'&&!e.shiftKey&&!e.altKey&&!e.metaKey){
    if(e.repeat||KT.t||KT.on)return;
    /* not while a pointer button is held (a Ctrl+drag, a Ctrl pressed mid-drag) */
    if(!KT.off&&!KT.down&&!PF.rec&&!ONB&&!document.hidden)KT.t=setTimeout(keyTipsShow,500);
    return;}
  ktStop();},true);
addEventListener('keyup',e=>{if(e.key==='Control')ktStop();},true);
/* keys: nova.hush
   Esc while Nova speaks (the app's voice talk) stops her voice at once and the talk goes on (novaHush). It comes before
   every other Esc (a terminal, a menu, a peek, a question keep theirs for the next one), and never while Settings
   records a shortcut. A held Esc stops her once. Rust answers whether there was a voice to cut: when there was not
   (it had just ended), the Esc goes on to where it was going (novaEscOn). Only a real key: that copy is not taken again */
addEventListener('keydown',e=>{
  if(e.key!=='Escape'||!e.isTrusted||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||e.isComposing||PF.rec||!novaSpeaking())return;
  e.preventDefault();e.stopPropagation();if(e.repeat)return;
  const tg=e.target;novaHush().then(cut=>{if(!cut)novaEscOn(tg);});},true);
addEventListener('pointerdown',e=>{KT.down=!!e.buttons;ktStop();},true);
/* the buttons still held after this one is let go. A release outside the window, or after a drag (a native drag
   cancels the pointer and ends with no pointerup), is noticed on the next move with no button down */
addEventListener('pointerup',e=>{KT.down=!!e.buttons;},true);
addEventListener('pointermove',e=>{if(KT.down&&!e.buttons)KT.down=false;},{capture:true,passive:true});
addEventListener('wheel',ktStop,{capture:true,passive:true});
addEventListener('blur',()=>{KT.down=false;ktStop();});
document.addEventListener('visibilitychange',ktStop);
/* a resize while they are up moves them in place: once per frame however many resize events come. The bar is
   centered, so a state that changes its width (All idle, 1 working) moves every button: it is watched only while
   the tips are up */
const ktResized=()=>{if(KT.on&&!KT.raf)KT.raf=requestAnimationFrame(()=>{KT.raf=0;if(KT.on)ktPaint();});};
addEventListener('resize',ktResized);
KT.ro=new ResizeObserver(ktResized);

