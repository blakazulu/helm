/* ==================== scrollbars: one quiet overlay for every scroll area ====================
   mockups/round8-media-scroll.html, variant 1 ("Quiet"). Native bars are hidden everywhere (scrollbar-width:none);
   an area that scrolls, or has the pointer at its right or bottom edge, gets a small overlay (.qsb) in its nearest
   positioned ancestor, so it is clipped and stacked with its window. Scroll events only note the area; the work
   happens once per frame: measure that one area, move the thumb with a transform, toggle classes on change.
   Pointer moves are coalesced the same way and skipped while a button is held (window drags); the area under the
   pointer is looked up once per target, and measured only when its edge state changes. Wheel scrolling is the
   browser's own and goes to the area under the pointer; overscroll-behavior keeps it from chaining to the board.
   At the ends the wheel pulls the area's content with resistance (Helm's rubber()) and a spring brings it back:
   only while already at the end, by transform, never under reduced motion. xterm keeps its own scrollbar, styled
   to match; it shows while the terminal scrolls or with the pointer at its edge, like the rest (qsbTerm).
   Windows' "Always show scrollbars" (and forced colors) turn all of this off for thin native bars (bars-always). */
const QSB={bars:new Map(),pending:new Set(),raf:0,no:new WeakMap(),pt:null,praf:0,hover:null,lt:null,lb:null,term:null,off:false};
const QSB_SKIP='.xterm,.rail .chips,.strip .items,.qsb,.mm,.cview,iframe';
const qsbOff=()=>QSB.off||MQ.fc;
/* 1 = scrolls vertically, 2 = horizontally; areas whose style can never scroll are remembered per class name */
function qsbAxes(el){
  if(!(el instanceof Element)||el===document.documentElement||el===document.body)return 0;
  if(QSB.no.get(el)===el.className)return 0;
  const cs=getComputedStyle(el),oy=cs.overflowY,ox=cs.overflowX,sy=oy==='auto'||oy==='scroll',sx=ox==='auto'||ox==='scroll';
  if((!sy&&!sx)||el.closest(QSB_SKIP)){QSB.no.set(el,el.className);return 0;}
  return (sy&&el.scrollHeight>el.clientHeight+1?1:0)|(sx&&el.scrollWidth>el.clientWidth+1?2:0);
}
function qsbFor(sc){
  let b=QSB.bars.get(sc);const host=sc.offsetParent||document.body;
  if(b&&b.el.parentNode===host)return b;
  if(b)qsbDrop(b);
  const el=pvDiv('qsb','<div class="qv"><i></i></div><div class="qh"><i></i></div>');el.setAttribute('aria-hidden','true');host.appendChild(el);
  b={sc,host,el,qv:el.firstChild,qh:el.lastChild,tv:el.firstChild.firstChild,th:el.lastChild.firstChild,on:false,t:0,geo:'',vlen:-1,hlen:-1,m:{},ac:new AbortController()};
  QSB.bars.set(sc,b);qsbWire(b);return b;
}
function qsbCls(b,c,on){if(b.el.classList.contains(c)!==on)b.el.classList.toggle(c,on);}
/* measure the area and place its thumbs: reads first, then writes (one area, once per frame) */
function qsbPlace(b){
  const sc=b.sc,host=b.host;if(!sc.isConnected||!host.isConnected){qsbDrop(b);return;}
  const cs=getComputedStyle(sc),r=sc.getBoundingClientRect(),hr=host.getBoundingClientRect();
  const ch=sc.clientHeight,sh=sc.scrollHeight,cw=sc.clientWidth,sw=sc.scrollWidth,st=sc.scrollTop,sl=sc.scrollLeft;
  const yv=/auto|scroll/.test(cs.overflowY)&&sh>ch+1&&!sc.dataset.mm,xv=/auto|scroll/.test(cs.overflowX)&&sw>cw+1;
  const L=r.left-hr.left-host.clientLeft+host.scrollLeft+sc.clientLeft,T=r.top-hr.top-host.clientTop+host.scrollTop+sc.clientTop;
  const g=`${L|0},${T|0},${cw},${ch}`;
  if(g!==b.geo){b.geo=g;b.el.style.transform=`translate(${L|0}px,${T|0}px)`;b.el.style.width=cw+'px';b.el.style.height=ch+'px';}
  qsbCls(b,'yv',yv);qsbCls(b,'xv',xv);
  const vl=ch-8-(xv?12:0),hl=cw-8-(yv?12:0);
  if(yv){const len=Math.round(Math.max(26,vl*ch/sh));if(len!==b.vlen){b.vlen=len;b.tv.style.height=len+'px';}
    b.tv.style.transform=`translate3d(0,${(st/Math.max(1,sh-ch))*(vl-len)}px,0)`;}
  if(xv){const len=Math.round(Math.max(26,hl*cw/sw));if(len!==b.hlen){b.hlen=len;b.th.style.width=len+'px';}
    b.th.style.transform=`translate3d(${(sl/Math.max(1,sw-cw))*(hl-len)}px,0,0)`;}
  b.m={ch,sh,cw,sw,vl,hl,yv,xv};
}
function qsbDrop(b){clearTimeout(b.t);b.ac.abort();b.rub?.stop();/* stop() also takes any pull off */b.el.remove();QSB.bars.delete(b.sc);if(QSB.hover===b)QSB.hover=null;if(QSB.lb===b){QSB.lt=QSB.lb=null;}}
/* a window closed: its areas' bars go with it at once (not on the next scroll) */
function qsbForget(root){for(const b of [...QSB.bars.values()])if(root.contains(b.sc)||root.contains(b.el))qsbDrop(b);if(QSB.term&&root.contains(QSB.term.host))QSB.term=null;}
function qsbPoke(b){if(!b.on){b.on=true;qsbCls(b,'on',true);}clearTimeout(b.t);b.t=setTimeout(()=>{b.on=false;qsbCls(b,'on',false);},850);}
function qsbKick(){if(!QSB.raf)QSB.raf=requestAnimationFrame(qsbFrame);}
function qsbFrame(){QSB.raf=0;
  if(qsbOff()){QSB.pending.clear();return;}
  for(const sc of QSB.pending){const b=QSB.bars.get(sc)||(qsbAxes(sc)?qsbFor(sc):null);if(!b)continue;qsbPlace(b);if(b.m.yv||b.m.xv)qsbPoke(b);}
  QSB.pending.clear();
  for(const b of QSB.bars.values())if(!b.sc.isConnected)qsbDrop(b);}
/* an area changed shape (a minimap came or went): its bar is measured again */
function qsbRefresh(sc){const b=QSB.bars.get(sc);if(b){QSB.pending.add(sc);qsbKick();}}
document.addEventListener('scroll',e=>{const t=e.target;if(!(t instanceof Element))return;QSB.pending.add(t);qsbKick();},{capture:true,passive:true});
/* terminals: xterm's bar fades by itself; Helm shows it only when the user scrolls that terminal (the wheel over it,
   or Shift+PageUp / PageDown / Home / End in it: qs-on for 850 ms, coalesced to a frame) or with the pointer within
   14 px of its right edge (qs-nv); output scrolling by never shows it */
const QSB_TERMS=new WeakMap();
function qsbTermScrolled(t){if(t.qsRaf||qsbOff()||!(t.term?.buffer.active.baseY>0))return;t.qsRaf=requestAnimationFrame(()=>{t.qsRaf=0;const h=t.body.querySelector('.term');if(!h)return;
  if(!h.classList.contains('qs-on'))h.classList.add('qs-on');clearTimeout(t.qsT);t.qsT=setTimeout(()=>h.classList.remove('qs-on'),850);});}
/* Windows' Always show scrollbars: xterm's bar stays (its "visible" mode) */
function termBarsAlways(t){try{t.term?._core._viewport._scrollableElement.updateOptions({vertical:3});}catch{}}
const QSB_TERM_KEYS=new Set(['PageUp','PageDown','Home','End','ArrowUp','ArrowDown']);
function qsbTermEdge(te,p){const cur=QSB.term;
  if(cur&&cur.host!==te){cur.host.classList.remove('qs-nv');QSB.term=null;}
  if(!te)return;const t=QSB_TERMS.get(te);if(!t)return;
  const r=te.getBoundingClientRect(),near=r.right-p.x<14&&p.x<=r.right&&(t.term?.buffer.active.baseY||0)>0;
  if(te.classList.contains('qs-nv')!==near)te.classList.toggle('qs-nv',near);QSB.term={host:te};}
/* the pointer at an area's right or bottom edge shows its bar, wider */
function qsbHover(){QSB.praf=0;const p=QSB.pt;if(!p||qsbOff())return;
  const te=p.target?.closest?.('.term');qsbTermEdge(te,p);
  let b=null;const own=p.target?.closest?.('.qsb');
  if(p.target===QSB.lt&&(!QSB.lb||QSB.bars.has(QSB.lb.sc)))b=QSB.lb;
  else{if(own){for(const x of QSB.bars.values())if(x.el===own){b=x;break;}}
    else if(!te){for(let el=p.target;el&&el!==document.body;el=el.parentElement){const ax=qsbAxes(el);if(ax){b=qsbFor(el);break;}}}
    QSB.lt=p.target;QSB.lb=b;}
  if(QSB.hover&&QSB.hover!==b&&!QSB.hover.drag){qsbCls(QSB.hover,'nv',false);qsbCls(QSB.hover,'nh',false);}
  QSB.hover=b;if(!b||b.drag)return;
  if(!b.m.ch)qsbPlace(b);
  const r=b.sc.getBoundingClientRect(),m=b.m,wasV=b.el.classList.contains('nv'),wasH=b.el.classList.contains('nh');
  const nv=own?wasV:!!m.yv&&r.right-p.x<14&&p.x<=r.right&&p.y>=r.top&&p.y<=r.bottom;
  const nh=own?wasH:!!m.xv&&r.bottom-p.y<14&&p.y<=r.bottom&&p.x>=r.left&&p.x<=r.right;
  /* measured again only when the bar is about to show */
  if((nv&&!wasV)||(nh&&!wasH)){qsbPlace(b);}
  qsbCls(b,'nv',nv&&!!b.m.yv);qsbCls(b,'nh',nh&&!!b.m.xv);}
document.addEventListener('pointermove',e=>{if(e.buttons||e.pointerType==='touch')return;QSB.pt={x:e.clientX,y:e.clientY,target:e.target};if(!QSB.praf)QSB.praf=requestAnimationFrame(qsbHover);},{capture:true,passive:true});
document.addEventListener('pointerleave',()=>{QSB.pt=null;const b=QSB.hover;if(b&&!b.drag){qsbCls(b,'nv',false);qsbCls(b,'nh',false);}QSB.hover=null;qsbTermEdge(null);});
/* the pull: approaches `cap` (PULL_MAX of the area's height) and never passes it; pullInv is how far the wheel went */
const PULL_MAX=.09;
const pull=(o,cap)=>cap*(1-Math.exp(-o/(cap*2.2)));
const pullInv=(d,cap)=>-cap*2.2*Math.log(Math.max(1e-6,1-Math.min(d,cap*.999)/cap));
/* can a scroll area around `el` still scroll in the wheel's direction? (only asked at an end) */
function qsbCanScroll(el,wy){for(;el&&el!==document.body;el=el.parentElement){if(el===board)return false;
    if(el.scrollHeight<=el.clientHeight+1)continue;const oy=getComputedStyle(el).overflowY;if(oy!=='auto'&&oy!=='scroll')continue;
    if(wy<0?el.scrollTop>0:el.scrollTop<el.scrollHeight-el.clientHeight-1)return true;}
  return false;}
/* drag a thumb, click the track to page, the wheel on the bar scrolls its area; rubber-banding at the ends */
function qsbWire(b){
  const sig={signal:b.ac.signal};
  for(const [track,thumb,ax] of [[b.qv,b.tv,'y'],[b.qh,b.th,'x']]){
    track.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();const sc=b.sc,m=b.m;
      if(e.target!==thumb){const r=thumb.getBoundingClientRect(),before=ax==='y'?e.clientY<r.top:e.clientX<r.left,amt=(ax==='y'?m.ch:m.cw)*.9*(before?-1:1);
        sc.scrollBy({[ax==='y'?'top':'left']:amt,behavior:pvBeh()});return;}
      track.setPointerCapture(e.pointerId);const cl=ax==='y'?'dv':'dh';qsbCls(b,cl,true);b.drag=true;
      const p0=ax==='y'?e.clientY:e.clientX,s0=ax==='y'?sc.scrollTop:sc.scrollLeft;
      const k=ax==='y'?(m.sh-m.ch)/Math.max(1,m.vl-b.vlen):(m.sw-m.cw)/Math.max(1,m.hl-b.hlen);
      const mv=ev=>{const d=((ax==='y'?ev.clientY:ev.clientX)-p0)*k;if(ax==='y')sc.scrollTop=s0+d;else sc.scrollLeft=s0+d;};
      const up=()=>{b.drag=false;qsbCls(b,cl,false);qsbPoke(b);track.removeEventListener('pointermove',mv);track.removeEventListener('pointerup',up);track.removeEventListener('pointercancel',up);};
      track.addEventListener('pointermove',mv);track.addEventListener('pointerup',up);track.addEventListener('pointercancel',up);});}
  b.el.addEventListener('wheel',e=>{e.preventDefault();const k=e.deltaMode===1?16:e.deltaMode===2?b.sc.clientHeight:1;b.sc.scrollBy(e.deltaX*k,e.deltaY*k);},{passive:false});
  /* the pull at the ends (vertical): only when the area is already at that end and no scroll area around it can
     still go that way (nested lists hand the wheel on as before); never when the event cannot be cancelled. The
     content (the whole editor for a textarea) moves by transform, at most PULL_MAX of the area's height however
     long a trackpad's inertia runs, and springs back 140 ms after the last wheel event. A wheel the other way
     while pulled unwinds it with the spring and is used up by that, so nothing moves twice. Not on the board. */
  const sc=b.sc;if(sc===board)return;
  const tgt=sc.closest('.ed')||sc;let oy=0,dy=0,rt=0;
  const apply=()=>{tgt.style.transform=Math.abs(dy)>.2?`translate3d(0,${-dy}px,0)`:'';};
  const S=sval(0,x=>{dy=x;apply();},{response:.42,eps:.15});
  b.rub={stop(){S.stop();clearTimeout(rt);oy=dy=0;tgt.style.transform='';}};
  const back=()=>{oy=0;S.jump(dy);S.to(0);};
  sc.addEventListener('wheel',e=>{
    const wy=e.deltaY;if(!wy||e.ctrlKey||!e.cancelable||e.defaultPrevented||MQ.rm||QSB.off||MQ.fc)return;
    const pulled=oy!==0||S.moving;
    /* the common case costs two reads: not pulled and not at the end it is the browser's scroll */
    if(!pulled){const st=sc.scrollTop;if(wy<0?st>0:st<sc.scrollHeight-sc.clientHeight-1)return;
      if(Math.abs(e.deltaX)>Math.abs(wy)||sc.scrollHeight-sc.clientHeight<=1||qsbCanScroll(sc.parentElement,wy))return;}
    const h=sc.clientHeight,cap=h*PULL_MAX,k=e.deltaMode===1?16:e.deltaMode===2?h:1,d=wy*k,dir=Math.sign(dy||oy);
    e.preventDefault();clearTimeout(rt);
    /* the other way while pulled: unwind with the spring */
    if(pulled&&dir&&Math.sign(d)!==dir){oy=0;if(!S.moving||S.target!==0){S.jump(dy);S.to(0);}return;}
    if(S.moving){S.stop();oy=dy?Math.sign(dy)*pullInv(Math.abs(dy),cap):0;}
    oy+=d;dy=Math.sign(oy)*pull(Math.abs(oy),cap);apply();qsbPoke(b);rt=setTimeout(back,140);},{passive:false,...sig});
}

/* ---- the minimap: long content drawn small beside it; the outlined window is the thumb (drag it, or click to jump).
   Shown when the content is more than twice the view's height (hidden again under 1.6x) and the view is at least
   320px wide. Drawn on a canvas only when the content or the size changes (debounced); scrolling moves the window
   with a transform once per frame. `box` is the element that makes room (has-mm), `sc` the one that scrolls. */
function minimap({box,sc,draw,watch=true}){
  const mm=pvDiv('mm'),cv=document.createElement('canvas'),win=pvDiv('mm-w');mm.append(cv,win);mm.setAttribute('aria-hidden','true');mm.hidden=true;
  let on=false,sy=1,raf=0,lraf=0,drawT=0,dead=false,geo='';
  function layout(){
    if(dead||!box.isConnected||!sc.isConnected)return;
    const ch=sc.clientHeight,ratio=sc.scrollHeight/Math.max(1,ch),w=box.clientWidth+(on?mm.offsetWidth:0);
    const want=ch>40&&w>=320&&(on?ratio>1.6:ratio>2);
    if(want!==on){on=want;box.classList.toggle('has-mm',on);mm.hidden=!on;if(on)sc.dataset.mm='1';else delete sc.dataset.mm;qsbRefresh(sc);}
    if(!on)return;
    const host=box.offsetParent;if(host&&mm.parentNode!==host)host.appendChild(mm);
    const L=box.offsetLeft+box.offsetWidth,T=box.offsetTop,H=box.offsetHeight,g=`${L},${T},${H}`;
    if(g!==geo){geo=g;mm.style.transform=`translate(${L}px,${T}px)`;mm.style.height=H+'px';}
  }
  function paint(){
    if(dead||!on)return;const W=mm.clientWidth,H=mm.clientHeight,sh=sc.scrollHeight;if(!W||!H||!sh)return;
    sy=Math.min(H/sh,.16);const d=devicePixelRatio||1;cv.width=Math.round(W*d);cv.height=Math.round(H*d);cv.style.width=W+'px';cv.style.height=H+'px';
    const x=cv.getContext('2d');x.setTransform(d,0,0,d,0,0);x.clearRect(0,0,W,H);
    try{draw(x,{W,H,sy,sc});}catch(e){log.debug('scroll','minimap not drawn',{reason:e?.name||'Error'});}
    win.style.height=Math.max(10,sc.clientHeight*sy)+'px';place();
  }
  function place(){raf=0;if(on)win.style.transform=`translate3d(0,${sc.scrollTop*sy}px,0)`;}
  const redraw=(ms=250)=>{clearTimeout(drawT);drawT=setTimeout(()=>{layout();paint();},ms);};
  const onScroll=()=>{if(on&&!raf)raf=requestAnimationFrame(place);};
  sc.addEventListener('scroll',onScroll,{passive:true});
  const ro=new ResizeObserver(()=>{if(!lraf)lraf=requestAnimationFrame(()=>{lraf=0;const was=on;layout();if(on)redraw(was?120:0);});});
  ro.observe(box);ro.observe(sc);if(sc.firstElementChild)ro.observe(sc.firstElementChild);
  const mo=watch?new MutationObserver(()=>redraw(300)):null;mo?.observe(sc,{childList:true,subtree:true,characterData:true});
  mm.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();mm.setPointerCapture(e.pointerId);mm.classList.add('drag');
    const r=mm.getBoundingClientRect(),wr=win.getBoundingClientRect(),inside=e.clientY>=wr.top&&e.clientY<=wr.bottom,oy=inside?e.clientY-wr.top:wr.height/2;
    const go=ev=>{sc.scrollTop=(ev.clientY-r.top-oy)/sy;};
    if(!inside){if(pvRM())go(e);else sc.scrollTo({top:(e.clientY-r.top-oy)/sy,behavior:'smooth'});}
    const mv=ev=>go(ev),up=()=>{mm.classList.remove('drag');mm.removeEventListener('pointermove',mv);mm.removeEventListener('pointerup',up);mm.removeEventListener('pointercancel',up);};
    mm.addEventListener('pointermove',mv);mm.addEventListener('pointerup',up);mm.addEventListener('pointercancel',up);});
  mm.addEventListener('wheel',e=>{e.preventDefault();sc.scrollBy(0,e.deltaY*(e.deltaMode===1?16:1));},{passive:false});
  requestAnimationFrame(()=>{layout();paint();});
  addEventListener('helm-look',redraw);
  return{el:mm,get on(){return on;},redraw,
    destroy(){removeEventListener('helm-look',redraw);dead=true;ro.disconnect();mo?.disconnect();clearTimeout(drawT);cancelAnimationFrame(raf);cancelAnimationFrame(lraf);sc.removeEventListener('scroll',onScroll);
      mm.remove();box.classList.remove('has-mm');delete sc.dataset.mm;}};
}
/* what the minimap draws: text (the editor), blocks of a page (Markdown, Word, diff, PDF), table rows (sheets) */
const mmInk=a=>lookLit()?`rgba(20,21,42,${a})`:`rgba(255,255,255,${a})`,mmText0=()=>lookLit()?'rgba(40,42,62,.5)':'rgba(230,230,238,.5)',mmDim0=()=>lookLit()?'rgba(110,112,124,.5)':'rgba(142,142,147,.55)';
/* rowsOf: the blocks of a wrapped editor's lines (or null): a line is then drawn where it is, as many rows as it takes */
const mmText=(getText,ta,rowsOf)=>(x,{W,sy})=>{
  const cs=getComputedStyle(ta),lh=parseFloat(cs.lineHeight)||20,top=parseFloat(cs.paddingTop)||0,cw=Math.min(1.1,(W-6)/90),R=rowsOf?.();
  /* past 40,000 lines every k-th line is drawn, so the whole file is still covered */
  const lines=getText().split('\n'),n=lines.length,step=Math.ceil(n/40000),h=Math.max(1,lh*sy*.62*Math.min(step,3));
  for(let i=0;i<n;i+=step){const l=lines[i],e=R?.[i],y=(e?e.offsetTop:top+i*lh)*sy;if(!l)continue;const t=l.trimStart();
    x.fillStyle=/^(\/\/|#|\/\*|\*|<!--|--)/.test(t)?mmDim0():mmText0();
    /* the rows a wrapped line runs on to: full ones, then what is left */
    if(e){const rc=Math.round(e.offsetHeight/lh);for(let k=1;k<rc&&k<200;k++)x.fillRect(4,y+k*lh*sy,k<rc-1?W-8:Math.max(.6,(W-8)*.45),h);}
    if(n>6000){const a=l.length-t.length;x.fillRect(4+a*cw,y,Math.max(.6,Math.min(W-6,(t.trimEnd().length)*cw)),h);continue;}
    let c=0,s=-1;for(let k=0;k<=l.length;k++){const ch=l[k];const sp=ch===undefined||ch===' '||ch==='\t';
      if(!sp&&s<0)s=c;if(sp&&s>=0){const x0=4+s*cw;if(x0<W)x.fillRect(x0,y,Math.max(.6,(c-s)*cw),h);s=-1;}c+=ch==='\t'?4:1;}}};
const mmBlocks=(sel,paint)=>(x,{W,sy,sc})=>{
  const sr=sc.getBoundingClientRect(),oy=sr.top-sc.scrollTop,ox=sr.left,sw=Math.max(1,sc.clientWidth);
  const els=sc.querySelectorAll(sel),n=els.length,step=Math.ceil(n/6000);
  for(let i=0;i<n;i+=step){const e=els[i],r=e.getBoundingClientRect();if(!r.height)continue;
    paint(x,e,{y:(r.top-oy)*sy,h:Math.max(1,r.height*sy),x0:Math.max(2,(r.left-ox)/sw*W),w:Math.max(2,r.width/sw*W),W,sy});}};
const mmPage=(x,e,{y,h,x0,w,W})=>{const t=e.tagName;
  if(t==='PRE'){x.fillStyle=lookLit()?'rgba(20,21,42,.08)':'rgba(0,0,0,.45)';x.fillRect(4,y,W-8,h);x.fillStyle='rgba(103,183,164,.6)';for(let k=1;k<h-1;k+=2.2)x.fillRect(7,y+k,(W-16)*(.35+.5*((k*7)%10)/10),1);return;}
  if(/^H[1-6]$/.test(t)){x.fillStyle=t==='H1'?mmInk(.95):mmInk(.75);x.fillRect(x0+1,y+h*.2,Math.min(w-2,e.textContent.length*(t==='H1'?1.4:1.1)),Math.max(1.5,h*.6));return;}
  if(t==='TR'){x.fillStyle=mmInk(.22);x.fillRect(x0+1,y+h*.3,w-2,Math.max(1,h*.4));return;}
  if(t==='P'&&e.parentElement?.closest('li,blockquote,td'))return;
  const lines=Math.max(1,Math.round(h/Math.max(1.4,20*sy))),lh=h/lines;x.fillStyle=t==='BLOCKQUOTE'?'rgba(218,143,255,.5)':mmInk(.3);
  for(let k=0;k<lines;k++)x.fillRect(x0+1+(t==='LI'?3:0),y+k*lh+lh*.25,(w-4)*(k===lines-1?.35+((e.textContent.length*13)%50)/100:.92),Math.max(.8,lh*.5));};
const MM_MD=mmBlocks('h1,h2,h3,h4,p,li,pre,tr,blockquote',mmPage);
const MM_DOC=mmBlocks('.dpage h1,.dpage h2,.dpage h3,.dpage p,.dpage li,.dpage tr',mmPage);
const MM_PDF=mmBlocks('.pg',(x,e,{y,h,x0,w})=>{x.fillStyle=mmInk(lookLit()?.12:.62);x.fillRect(x0,y,w,h);x.fillStyle='rgba(0,0,0,.28)';
  for(let k=h*.1;k<h*.9;k+=Math.max(2,h/22))x.fillRect(x0+w*.12,y+k,w*(.5+.26*((k*13)%10)/10),Math.max(.6,h/90));});
const MM_DIFF=mmBlocks('.sr',(x,e,{y,h,W})=>{const add=e.querySelector('.add'),del=e.querySelector('.del');
  if(e.classList.contains('gap')){x.fillStyle=mmInk(.08);x.fillRect(2,y,W-4,h);return;}
  const tx=e.querySelectorAll('.tx'),half=(W-6)/2;
  tx.forEach((c,i)=>{const len=c.textContent.trimEnd().length;if(!len)return;x.fillStyle=c.classList.contains('add')?'rgba(48,209,88,.8)':c.classList.contains('del')?'rgba(255,69,58,.8)':mmText0();
    x.fillRect(3+i*(half+1),y,Math.max(.8,Math.min(half,len*.5)),Math.max(1,h*.7));});
  if(!add&&!del)return;});
const MM_SHEET=(x,{W,sy,sc})=>{const t=sc.querySelector('table.sheet');if(!t)return;const sr=sc.getBoundingClientRect(),oy=sr.top-sc.scrollTop,tw=t.offsetWidth||1,sx=(W-4)/tw;
  const cols=[...t.querySelectorAll('col')].map(c=>c.offsetWidth||parseFloat(c.style.width)||80);
  const head=t.tHead?.getBoundingClientRect();if(head){x.fillStyle=mmInk(.14);x.fillRect(0,(head.top-oy)*sy,W,Math.max(1,head.height*sy));}
  const rows=t.tBodies[0]?.rows||[],n=rows.length,step=Math.ceil(n/5000);if(!n)return;
  const r0=rows[0].getBoundingClientRect(),rh=r0.height,y0=r0.top-oy;
  for(let i=0;i<n;i+=step){const cells=rows[i].cells,y=(y0+i*rh)*sy+rh*sy*.2,h=Math.max(.6,rh*sy*.6*Math.min(step,3));let cx=0;
    /* only the columns that land on the minimap */
    for(let c=0;c<cells.length&&c<500&&cx*sx<W;c++){const cw=cols[c]||80,len=cells[c].textContent.length;
      if(len&&c>0){x.fillStyle=cells[c].classList.contains('n')?'rgba(100,210,255,.5)':mmInk(.28);const L=Math.min(cw-12,len*6.4)*sx;x.fillRect(2+(cells[c].classList.contains('n')?cx+cw-6:cx+6)*sx-(cells[c].classList.contains('n')?L:0),y,Math.max(.5,L),h);}
      cx+=cw;}}};

