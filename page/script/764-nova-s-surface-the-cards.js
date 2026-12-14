/* ==================== Nova's surface: the cards (round 65 B) ====================
   A chip opens its card (article.ns-card in the dock's layer, NS.layer): a header (the kind's icon, title and meta,
   then Pin, Fold "Back to the dock" and Close), a scrolling body the kind fills (def.body), eight resize handles. It
   grows out of its chip and folds back into it (nsOpen, nsFold); Close also takes the chip away (nsClose), except for
   a live kind with something in it and a kind whose chip is always there (def.always: pad, time, answer, news, digest), whose Close only folds. A card moved or resized stays exactly there (S.geo, in
   board pixels; nsKeepGeo); the others sit beside the dock in lanes (nsLayout), flowing around the cards the user
   placed and Nova's ball and captions. Every card stays inside the board: a saved one bigger than the board is shrunk
   to fit (Review Focus 1). A press outside the cards, the dock, the tab and menus, Esc at the end of Helm's chain
   (nsEscEnd) and the end of a talk (nsTalkEnded) fold or close what is not pinned (a card the user is in stays,
   NS.held, until the user leaves it). A drag writes one translate per
   frame (nsTrack). Logs fixed words and kind keys only. */
Object.assign(NS_IC,{
  fold:nsSv('<path d="M4 6l4 4 4-4"/>'),
  x:nsSv('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>')});
const NS_RZ=['n','s','e','w','ne','nw','se','sw'];
const nsTitle=def=>String((typeof def.title==='function'?def.title():def.title)??'');
const nsPinned=k=>NS.S.pinned.includes(k);
/* a live kind with something in it (a running timer, a waiting reminder) cannot be closed: its Close folds */
const nsKeeps=k=>nsLive(k)&&!!NS_KINDS[k]?.has?.();
const nsOpenCards=()=>[...NS.chips.values()].filter(c=>c.card);

/* ---- the card ---- */
function nsCardEl(c){
  const def=NS_KINDS[c.kind],el=document.createElement('article');
  el.className='ns-card';el.dataset.kind=c.kind;el.setAttribute('role','region');el.tabIndex=-1;
  el.style.setProperty('--kc',def.color||'var(--gold)');
  el.innerHTML=`<header class="ns-h"><span class="ns-ic">${def.icon||''}</span><span class="ns-t" dir="auto"></span><span class="ns-m ns-meta" dir="auto"></span>`+
    `<span class="ns-tools"><button class="pin" type="button" title="Pin: keep it after the talk" aria-label="Pin: keep it after the talk" aria-pressed="false">${NS_IC.pin}</button>`+
    `<button class="fold" type="button" title="Back to the dock" aria-label="Back to the dock">${NS_IC.fold}</button>`+
    `<button class="x" type="button">${NS_IC.x}</button></span></header>`+
    '<div class="ns-bw"><div class="ns-bi"><div class="ns-b ns-body"></div></div></div>'+
    NS_RZ.map(d=>`<i class="ns-rz" data-rz="${d}" aria-hidden="true"></i>`).join('');
  /* keys: app.escape nova.approve nova.cancel
     Esc in a card folds it; a pinned card only gives the focus back. Not when Helm's chain took the Esc already.
     A card that waits for the user (def.review(): a plan or command to approve, a step that asks first, part 7697)
     takes Enter and Esc first, only from a real key (isTrusted) with no modifier: Enter, not held (repeat), not in a
     field, on the card, a part of it that is no button, or its primary button, approves (or runs the step); Enter on
     another button is that button's own. Such an Enter that is held or modified does nothing at all (no button click
     either). Esc cancels, but not from a field of the card; when cancel did nothing (false) the fold runs as before.
     approve and cancel get the key event too, so a kind can make the user's ctx of it (nvUserCtx). Nova's hush took an Esc while she
     speaks before it got here (nova.hush, part 070) */
  el.addEventListener('keydown',e=>{
    const def=NS_KINDS[c.kind];
    if(e.isTrusted&&def?.review?.()){
      const mod=e.ctrlKey||e.altKey||e.metaKey||e.shiftKey,tg=e.target;
      const field=!!tg?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])');
      if(e.key==='Enter'&&!e.defaultPrevented&&!e.isComposing){
        if(field)return;
        const btn=tg?.closest?.('button,a[href],[role=button]');
        if(btn&&btn!==def.primary?.())return;
        e.preventDefault();e.stopPropagation();
        if(mod||e.repeat||performance.now()<NV.holdUntil)return;
        /* the event goes with it: a kind builds the user's ctx from it (nvUserCtx(e), ruling P10) */
        def.approve('key',e);return;
      }
      if(e.key==='Escape'&&!mod&&!field&&!e.defaultPrevented&&def.cancel('key',e)!==false){e.preventDefault();e.stopPropagation();return;}
    }
    if(e.key!=='Escape'||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.defaultPrevented)return;
    e.preventDefault();e.stopPropagation();
    if(nsPinned(c.kind)){if(el.contains(document.activeElement))document.activeElement.blur();return;}
    nsFold(c.kind,{refocus:true});
  });
  /* a card held open at the end of a talk (the user was in it, nsTalkEnded) goes once the user leaves it: nsTalkEnded
     runs once more. A focusout alone is not leaving: Helm's window losing the focus (Open in browser, Alt+Tab) fires
     one with relatedTarget null, and so does a focused control the card repaints. So it is judged a moment later: Helm
     has the focus, it is outside the card, and no other talk is live (that talk's own end decides) */
  el.addEventListener('focusout',()=>{
    if(NS.held!==c.kind)return;
    setTimeout(()=>{
      if(NS.held!==c.kind||NOVA.live||!document.hasFocus()||el.contains(document.activeElement))return;
      NS.held=null;nsTalkEnded();
    },0);
  });
  return el;
}
/* the header's words (as text), the tools' state, and the body the kind fills */
function nsCardPaint(c,body=true){
  const def=NS_KINDS[c.kind],el=c.card;if(!def||!el)return;
  const t=nsTitle(def),m=String(def.meta?.()??'');
  el.querySelector('.ns-t').textContent=t;el.querySelector('.ns-meta').textContent=m;
  el.setAttribute('aria-label',m?`${t}, ${m}`:t);
  const pin=nsPinned(c.kind);el.classList.toggle('pinned',pin);
  const pb=el.querySelector('.pin');pb.setAttribute('aria-pressed',String(pin));
  const lab=pin?'Unpin':'Pin: keep it after the talk';pb.title=lab;pb.setAttribute('aria-label',lab);
  const x=el.querySelector('.x'),xl=nsKeeps(c.kind)?'Back to the dock':'Close';x.title=xl;x.setAttribute('aria-label',xl);
  if(body)def.body?.(el.querySelector('.ns-body'));
}
/* what a card grows from and folds into: its chip, the tray while the chip hides, the tab while the dock hides */
/* in the hub (763) with the chips hidden: the hub button stands for them (no tab) */
function nsAnchorEl(c){return NS.S.hidden?(nsInHub()?HUB.core:NS.tab):nsHidden(c.kind)?NS.tray:c.btn;}
/* a box in board pixels from layout values (where it will be once the dock settles, not the frame a spring is on) */
function nsAnchorBox(c){
  const e=nsAnchorEl(c);
  /* in the hub (763): where the chip is in the wing */
  if(nsInHub()&&e!==NS.tab)return nsRel(e);
  if(e===NS.tab)return{l:e.offsetLeft,t:e.offsetTop,r:e.offsetLeft+e.offsetWidth,b:e.offsetTop+e.offsetHeight,w:e.offsetWidth,h:e.offsetHeight};
  const db=NS.db,l=db.l+e.offsetLeft,t=db.t+e.offsetTop;return{l,t,r:l+e.offsetWidth,b:t+e.offsetHeight,w:e.offsetWidth,h:e.offsetHeight};
}
/* the transform that puts a card at its anchor, scaled to s */
function nsToward(c,el,s){
  const a=nsAnchorEl(c).getBoundingClientRect(),er=el.getBoundingClientRect(),ax=a.left+a.width/2,ay=a.top+a.height/2;
  const ox=clamp(0,ax-er.left,er.width),oy=clamp(0,ay-er.top,er.height);el.style.transformOrigin=`${Math.round(ox)}px ${Math.round(oy)}px`;
  let dx=ax-(er.left+ox),dy=ay-(er.top+oy);const L=Math.hypot(dx,dy)||1,m=Math.min(14,L);dx=dx/L*m;dy=dy/L*m;
  return `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) scale(${s})`;
}
function nsSetPos(c,x,y){c.px=x;c.py=y;c.card.style.translate=`${Math.round(x)}px ${Math.round(y)}px`;}
function nsFresh(el){if(!el)return;el.classList.remove('fresh');void el.offsetWidth;el.classList.add('fresh');clearTimeout(el._freshT);el._freshT=setTimeout(()=>el.classList.remove('fresh'),1400);}
function nsFront(card){if(card)card.style.zIndex=++NS.z;}
function nsChipOn(c,on){c.btn.classList.toggle('on',on);c.btn.setAttribute('aria-expanded',String(on));}
/* a card's rows rebuilt (fn) keep the keys where they were: the same control (attr: its data attribute, data-pd or
   data-tm) on the same row (li data-id); a row that went gives them to the row now in its place, else to the card */
function nsKeepFocus(box,attr,fn){
  const a=document.activeElement,li=a&&a!==box&&box.contains(a)?a.closest('li[data-id]'):null;
  if(!li){fn();return;}
  const id=li.dataset.id,k=a.dataset?.[attr],at=[...box.querySelectorAll('li[data-id]')].indexOf(li);
  fn();
  if(a.isConnected&&document.activeElement===a)return;
  const rows=[...box.querySelectorAll('li[data-id]')],row=box.querySelector(`li[data-id="${CSS.escape(id)}"]`)||rows[Math.min(at,rows.length-1)];
  const to=row&&(k&&row.querySelector(`[data-${attr}="${CSS.escape(k)}"]`)||row.querySelector('button'))||box.closest('.ns-card');
  to?.focus({preventScroll:true});
}

/* opens a kind's card out of its chip (the chip is made first when there is none); an open card comes to the front
   (with the fresh ring when o.fresh). Never takes the focus unless o.focus */
function nsOpen(kind,o={}){
  if(!NS_KINDS[kind])return;
  let c=NS.chips.get(kind);
  if(!c)c=nsChip(kind,{asked:true});
  if(!c)return;
  /* opened again while its Close was shrinking the chip: the chip stays, whole */
  if(c.closing){c.closing=0;c.shrink?.cancel();c.shrink=null;}
  c.btn.classList.remove('new');c.unseen=false;nsTabSync();
  if(c.card){nsFront(c.card);if(o.fresh)nsFresh(c.card);if(o.focus)c.card.focus({preventScroll:true});return;}
  /* in the hub (763, question 9): a loose card closes the other loose one */
  if(nsInHub()&&nsLoose(kind))for(const x of nsOpenCards())if(x.kind!==kind&&nsLoose(x.kind))nsFold(x.kind);
  const el=nsCardEl(c);c.card=el;
  nsCardPaint(c);nsFront(el);
  try{NS_KINDS[kind].open?.();}catch(e){log.warn('nova','surface open failed',{kind:nsKindLog(kind)});}
  NS.layer.append(el);nsChipOn(c,true);nsRender();
  nsLayout();
  if(RM.matches)el.animate([{opacity:0},{opacity:1}],{duration:180});
  else{
    const from=nsToward(c,el,.35);
    el.animate([{transform:from},{transform:'none'}],{duration:NS_SP.dur,easing:NS_SP.easing});
    el.animate([{opacity:0,filter:'blur(6px)'},{opacity:1,filter:'blur(0)'}],{duration:300,easing:NS_OUT});
  }
  if(o.fresh)nsFresh(el);
  requestAnimationFrame(()=>{if(c.card===el)el.classList.add('placed');});
  if(o.focus)el.focus({preventScroll:true});
  log.info('nova','surface',{what:'opened',kind:nsKindLog(kind)});
}
/* folds a card back into its chip; the chip stays. o.refocus: the keys go to the chip (Esc from inside the card) */
function nsFold(kind,o={},then){
  const c=NS.chips.get(kind);
  if(!c?.card){then?.();return;}
  const el=c.card,had=el.contains(document.activeElement);c.card=null;nsChipOn(c,false);
  /* a card held after its talk, folded: the user left it, so the talk's end takes its chip too */
  const left=NS.held===kind;if(left)NS.held=null;
  if(had&&o.refocus&&c.btn.isConnected&&!nsHidden(kind)&&!NS.S.hidden)c.btn.focus({preventScroll:true});
  else if(had)document.activeElement.blur();
  log.info('nova','surface',{what:'folded',kind:nsKindLog(kind)});
  const done=()=>{el.remove();nsLayout();then?.();};
  if(left&&!NOVA.live)nsTalkEnded();
  if(RM.matches||SET.nova===false){done();return;}
  el.classList.remove('placed');
  el.animate([{opacity:1,transform:'none'},{opacity:0,transform:nsToward(c,el,.6)}],{duration:190,easing:NS_OUT,fill:'forwards'}).onfinish=done;
}
/* a card of an always chip with nothing in it (answer, news, digest): one quiet line, the first child of host, in place
   of the elements in hide; on false takes the line away and shows them again */
function nsEmpty(host,hide,on,text){
  if(!host)return;let e=host.querySelector(':scope>.ns-empty');
  if(on&&!e){e=document.createElement('p');e.className='ns-empty';host.prepend(e);}
  if(e){e.hidden=!on;if(on&&e.textContent!==text)e.textContent=text;}
  for(const h of hide)if(h)h.style.display=on?'none':'';
}
/* folds the card, then the chip shrinks away and leaves the dock until the kind is shown again; a live kind with
   something in it, and a kind whose chip is always there (def.always), only folds */
function nsClose(kind){
  const c=NS.chips.get(kind);if(!c)return;
  if(NS.held===kind)NS.held=null;
  if(nsKeeps(kind)||NS_KINDS[kind]?.always){nsFold(kind);return;}
  const tok=c.closing=++NS.seq;
  nsFold(kind,{},()=>{
    if(NS.chips.get(kind)!==c||c.closing!==tok)return;
    const go=()=>{
      if(NS.chips.get(kind)!==c||c.closing!==tok)return;
      c.shrink=null;nsFlip(()=>{NS.chips.delete(kind);c.btn.remove();nsRender();});nsTabSync();
      log.info('nova','surface',{what:'closed',kind:nsKindLog(kind)});
    };
    if(RM.matches||nsHidden(kind)||NS.S.hidden||!c.btn.isConnected){go();return;}
    c.shrink=c.btn.animate([{transform:'none',opacity:1},{transform:'scale(.3)',opacity:0}],{duration:180,easing:NS_OUT,fill:'forwards'});
    c.shrink.onfinish=go;
  });
}
/* pins (keeps it after the talk and on a click outside) or unpins; on: the state wanted, else it flips */
function nsPin(kind,on){
  if(!NS_KINDS[kind])return;
  const S=NS.S,now=on??!S.pinned.includes(kind);
  S.pinned=S.pinned.filter(k=>k!==kind);if(now)S.pinned.push(kind);
  const c=NS.chips.get(kind);
  if(c){nsPaintChip(c);if(c.card)nsCardPaint(c,false);}
  nsSave();
  log.info('nova','surface',{what:'pinned',kind:nsKindLog(kind),n:now?1:0});
}
/* the end of a talk: the chips of kinds that are neither live nor pinned go (their data stays). A card the user is in
   (it holds the focus: reading a story) stays open as NS.held until the user leaves it (its focusout, nsCardEl; a fold) */
NS.held=null;
function nsTalkEnded(){
  NS.held=null;
  for(const k of [...NS.chips.keys()]){
    if(nsLive(k)||nsPinned(k))continue;
    const c=NS.chips.get(k);
    if(c?.card&&!c.closing&&c.card.contains(document.activeElement)){NS.held=k;continue;}
    nsClose(k);
  }
}
/* folds every open card that is not pinned */
function nsFoldLoose(){for(const c of nsOpenCards())if(!nsPinned(c.kind))nsFold(c.kind);}

/* ---- where the cards go ---- */
const nsHit=(a,b,m=0)=>a.l<b.r+m&&a.r+m>b.l&&a.t<b.b+m&&a.b+m>b.t;
/* Nova's ball and her captions, as boxes in board pixels */
function nsNovaBoxes(){
  const out=[],nv=nsNova();if(!nv)return out;
  out.push({l:nv.x-nv.r,t:nv.y-nv.r,r:nv.x+nv.r,b:nv.y+nv.r});
  const cap=NOVA.cap;if(cap?.isConnected&&cap.offsetWidth){const r=nsRel(cap);
    /* risen over the hub (605): the captions' whole column down to the hub, so a card stays clear of them as they grow */
    if(NOVA.risen)out.push({l:r.l,t:Math.min(r.t,nv.y),r:r.r,b:novaHubTop()});else out.push({l:r.l,t:r.t,r:r.r,b:r.b});}
  return out;
}
/* the mockup's pack: along one lane, each near where it wants to be, pushed apart, kept within lo to hi */
function nsPack(ps,lo,hi){
  let y=lo;for(const p of ps){p.a=Math.max(p.a,y);y=p.a+p.s+10;}
  let b=hi;for(let i=ps.length-1;i>=0;i--){const p=ps[i];if(p.a+p.s>b)p.a=b-p.s;b=p.a-10;}
  for(const p of ps)p.a=Math.max(lo,p.a);
}
/* the cards' layout, then the hide hint keeps clear of their title bars (it moves or goes) */
function nsLayout(){nsLayoutCards();nsHintKeep();}
function nsLayoutCards(){
  if(!NS.el||!NS.layer)return;
  const open=nsOpenCards();if(!open.length)return;
  const {w,h}=nsDims(),k=nsK(),S=NS.S,minW=NS_MINW*k,minH=NS_MINH*k,maxH=Math.max(40,h-16);
  const maxW=c=>Math.max(40,Math.min((NS_KINDS[c.kind]?.maxw||NS_MAXW)*k,w-16));
  const sd=NS.el.dataset.side||nsSide(),vert=sd==='left'||sd==='right',dir=sd==='right'||sd==='below'?1:-1;
  const fr={left:-90,right:90,below:180,above:0}[sd];
  const obst=nsNovaBoxes(),auto=[];
  /* the user's cards go exactly where they put them, shrunk and clamped to the board */
  for(const c of open){
    const el=c.card,g=S.geo[c.kind];el.querySelector('.fold svg').style.transform=`rotate(${fr}deg)`;
    /* a card being moved or resized stays under the pointer: only an obstacle */
    if(el.classList.contains('lift')||el.classList.contains('sizing')){obst.push({l:c.px,t:c.py,r:c.px+el.offsetWidth,b:c.py+el.offsetHeight});continue;}
    /* a kind with h (the news reader) has that height (at the 16 px size) unless the user sized it, capped to the board */
    const dh=NS_KINDS[c.kind].h?Math.round(Math.min(NS_KINDS[c.kind].h*k,maxH))+'px':'';
    if(!g){el.style.width=Math.round(Math.min(Math.max((NS_KINDS[c.kind].w||300)*k,minW),maxW(c)))+'px';el.style.height=dh;auto.push(c);continue;}
    el.style.width=Math.round(Math.min(Math.max(g.w,minW),maxW(c)))+'px';
    if(g.h){el.style.height=Math.round(Math.min(Math.max(g.h,minH),maxH))+'px';el.style.maxHeight='none';}
    else{el.style.height=dh;el.style.maxHeight=maxH+'px';}
    const x=clamp(0,g.x,Math.max(0,w-el.offsetWidth)),y=clamp(0,g.y,Math.max(0,h-el.offsetHeight));
    nsSetPos(c,x,y);obst.push({l:x,t:y,r:x+el.offsetWidth,b:y+el.offsetHeight});
  }
  if(!auto.length)return;
  const db=NS.S.hidden&&!nsInHub()?nsAnchorBox({kind:'',btn:NS.tab}):{l:NS.db.l,t:NS.db.t,r:NS.db.l+NS.db.w,b:NS.db.t+NS.db.h};
  /* in the hub (763): the first lane's cards end NS_HUB_UP px over the dock's top (nsAboveChip) */
  const hubUp=nsInHub()?(hubRect()?.t??h)-NS_HUB_UP:null;
  /* across: the side the cards open on, lane after lane away from the dock; along: the dock's length */
  const ALONG=vert?h:w,ACROSS=vert?w:h;
  if(vert)for(const c of auto)c.card.style.maxHeight=maxH+'px';
  else{const room=hubUp!=null?hubUp-8:dir>0?h-(db.b+10)-8:(db.t-10)-8;for(const c of auto)c.card.style.maxHeight=Math.round(Math.min(maxH,Math.max(minH,room)))+'px';}
  const rect=(acr,al,ca,sa)=>vert?{l:acr,t:al,r:acr+ca,b:al+sa}:{l:al,t:acr,r:al+sa,b:acr+ca};
  let queue=auto.map(c=>{
    const a=nsAnchorBox(c),ow=c.card.offsetWidth,oh=c.card.offsetHeight,s=vert?oh:ow,ca=vert?ow:oh;
    return{c,want:vert?a.t-14:a.l+a.w/2-ow/2,s,ca};
  }).sort((p,q)=>p.want-q.want);
  const lo=8,hi=ALONG-8;
  let edge=hubUp!=null?hubUp:dir>0?(vert?db.r:db.b)+10:(vert?db.l:db.t)-10,lanes=0;
  const put=(p,acr,a)=>{
    const r=rect(acr,a,p.ca,p.s),el=p.c.card;
    const x=clamp(0,r.l,Math.max(0,w-el.offsetWidth)),y=clamp(0,r.t,Math.max(0,h-el.offsetHeight));
    nsSetPos(p.c,x,y);obst.push({l:x,t:y,r:x+el.offsetWidth,b:y+el.offsetHeight});
  };
  while(queue.length){
    lanes++;
    /* a lane takes what fits in its length (at least one card), packed as the mockup does */
    const lane=[];let used=0;
    for(const p of queue){if(lane.length&&used+p.s>hi-lo)break;lane.push(p);used+=p.s+10;}
    const rest=queue.slice(lane.length);
    for(const p of lane)p.a=p.want;
    nsPack(lane,lo,hi);
    const laneCa=Math.max(...lane.map(p=>p.ca));
    /* no room across the board for another lane: what is left goes in clamped inside it, never off the board */
    if(lanes>12||(lanes>1&&(dir>0?edge+laneCa>ACROSS:edge-laneCa<0))){
      for(const p of [...lane,...rest])put(p,dir>0?edge:edge-p.ca,clamp(lo,p.a??p.want,Math.max(lo,hi-p.s)));
      break;
    }
    /* then past the user's cards and Nova: a slot that meets one moves past it; what no longer fits waits for the next lane */
    const later=[];let cur=lo,wide=0;
    for(const p of lane){
      if(later.length){later.push(p);continue;}
      const acr=dir>0?edge:edge-p.ca;let a=Math.max(p.a,cur);
      for(let i=0;i<40;i++){const ob=obst.find(o=>nsHit(rect(acr,a,p.ca,p.s),o,6));if(!ob)break;a=(vert?ob.b:ob.r)+10;}
      /* a card longer than the lane itself goes at its start when nothing is in the way */
      if(a+p.s>hi&&!(a===lo&&cur===lo)){later.push(p);continue;}
      put(p,acr,a);cur=a+p.s+10;wide=Math.max(wide,p.ca);
    }
    queue=later.concat(rest);
    edge+=dir*((wide||laneCa)+12);
  }
}

/* ---- moving and resizing ---- */
/* one drag: starts past th pixels, one move per frame, clicks ignored for 120 ms after */
function nsTrack(e,o){
  const x0=e.clientX,y0=e.clientY,th=o.th??4;let on=false,raf=0,last=e;
  const step=()=>{raf=0;o.move(last.clientX-x0,last.clientY-y0,last);};
  const mv=ev=>{last=ev;
    if(!on){if(Math.hypot(ev.clientX-x0,ev.clientY-y0)<th)return;on=true;document.body.classList.add('dragging');o.start?.(ev);}
    if(!raf)raf=requestAnimationFrame(step);};
  const up=ev=>{removeEventListener('pointermove',mv);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);
    if(!on)return;cancelAnimationFrame(raf);step();document.body.classList.remove('dragging');NS.noClick=performance.now()+120;o.end?.(ev);};
  addEventListener('pointermove',mv);addEventListener('pointerup',up);addEventListener('pointercancel',up);
}
/* a card's place and size, kept per kind (board pixels) */
function nsKeepGeo(kind,patch){
  const c=NS.chips.get(kind);if(!c?.card)return;
  const g=Object.assign({x:c.px,y:c.py,w:c.card.offsetWidth,h:null},NS.S.geo[kind],patch);
  for(const f of ['x','y','w','h'])if(g[f]!=null)g[f]=Math.round(g[f]);
  NS.S.geo[kind]=g;nsSave();
}
function nsMove(c,e){
  const el=c.card;let x0,y0;
  nsTrack(e,{start(){el.classList.remove('placed');el.classList.add('lift');x0=c.px;y0=c.py;},
    /* a card folded or closed during the drag (the talk ended, Nova, an Esc) ends it quietly */
    move(dx,dy){if(c.card!==el)return;const {w,h}=nsDims();nsSetPos(c,clamp(0,x0+dx,Math.max(0,w-el.offsetWidth)),clamp(0,y0+dy,Math.max(0,h-el.offsetHeight)));},
    end(){el.classList.remove('lift');if(c.card!==el)return;el.classList.add('placed');nsKeepGeo(c.kind,{x:c.px,y:c.py,w:el.offsetWidth});nsLayout();
      log.info('nova','surface',{what:'moved',kind:nsKindLog(c.kind)});}});
}
/* from any edge or corner, within 250 to 680 (the kind's maximum) by at least 140, never past the board: a card
   that grows into the board's edge slides back from it */
function nsResize(c,d,e){
  const el=c.card;let r0;
  nsTrack(e,{th:1,start(){el.classList.remove('placed');el.classList.add('sizing');r0={x:c.px,y:c.py,w:el.offsetWidth,h:el.offsetHeight};},
    move(dx,dy){
      if(c.card!==el)return;
      const W=nsDims(),k=nsK(),maxW=Math.max(40,Math.min((NS_KINDS[c.kind]?.maxw||NS_MAXW)*k,W.w-16)),maxH=Math.max(40,W.h-16);
      const minW=Math.min(NS_MINW*k,maxW),minH=Math.min(NS_MINH*k,maxH);let {x,y,w,h}=r0;
      if(d.includes('e')){w=clamp(minW,r0.w+dx,maxW);x=Math.min(r0.x,W.w-w);}
      if(d.includes('w')){w=clamp(minW,r0.w-dx,Math.min(maxW,r0.x+r0.w));x=r0.x+r0.w-w;}
      if(d.includes('s')){h=clamp(minH,r0.h+dy,maxH);y=Math.min(r0.y,W.h-h);}
      if(d.includes('n')){h=clamp(minH,r0.h-dy,Math.min(maxH,r0.y+r0.h));y=r0.y+r0.h-h;}
      el.style.width=Math.round(w)+'px';
      if(/[ns]/.test(d)){el.style.height=Math.round(h)+'px';el.style.maxHeight='none';}
      nsSetPos(c,Math.max(0,x),Math.max(0,y));},
    end(){el.classList.remove('sizing');if(c.card!==el)return;el.classList.add('placed');
      nsKeepGeo(c.kind,{x:c.px,y:c.py,w:el.offsetWidth,...(/[ns]/.test(d)?{h:el.offsetHeight}:{})});nsLayout();
      log.info('nova','surface',{what:'resized',kind:nsKindLog(c.kind)});}});
}
const nsCardOf=el=>{const k=el?.dataset.kind,c=k&&NS.chips.get(k);return c&&c.card===el?c:null;};

/* ---- input: from nsMount, once the dock and the layer exist ---- */
function nsWire(){
  /* a chip opens its card and folds it on the next click (a pinned card shows the fresh ring instead) */
  NS.el.addEventListener('click',e=>{
    if(performance.now()<NS.noClick)return;
    const b=e.target.closest('.ns-chip');if(!b)return;const c=NS.chips.get(b.dataset.kind);if(!c||c.btn!==b)return;
    if(c.card){if(nsPinned(c.kind)){nsFront(c.card);nsFresh(c.card);}else nsFold(c.kind);}
    else nsOpen(c.kind);
  });
  NS.layer.addEventListener('pointerdown',e=>{
    const el=e.target.closest('.ns-card'),c=nsCardOf(el);if(!c)return;
    nsFront(el);
    if(e.button!==0)return;
    const rz=e.target.closest('.ns-rz');
    if(rz){e.preventDefault();nsResize(c,rz.dataset.rz,e);return;}
    if(e.target.closest('.ns-h')&&!e.target.closest('button')){e.preventDefault();nsMove(c,e);}
  });
  NS.layer.addEventListener('click',e=>{
    if(performance.now()<NS.noClick)return;
    const c=nsCardOf(e.target.closest('.ns-card'));if(!c)return;
    if(e.target.closest('.ns-tools .x'))nsClose(c.kind);
    else if(e.target.closest('.ns-tools .fold'))nsFold(c.kind,{refocus:true});
    else if(e.target.closest('.ns-tools .pin'))nsPin(c.kind);
  });
}
/* a press (the main button) anywhere else folds the open cards that are not pinned; a right-click (a menu) does not */
document.addEventListener('pointerdown',e=>{
  if(e.button!==0||!NS.layer||!nsOpenCards().some(c=>!nsPinned(c.kind)))return;
  if(e.target.closest?.('.ns-card,.ns-dock,.ns-tab,.menu,#nova .nova-hit'))return;
  nsFoldLoose();
},true);
/* the end of Helm's Esc chain: nothing before took the Esc and neither a terminal, the editor nor a text field (nor a
   card, which has its own) has the keys. The folding waits for the Esc to reach the window, so a handler further on
   that takes it (stops it or prevents its default) keeps the cards open */
function nsEscEnd(e){
  if(e.key!=='Escape'||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.defaultPrevented)return false;
  if(e.target?.closest?.('.xterm,input,textarea,[contenteditable]:not([contenteditable=false]),.ns-card'))return false;
  if(!nsOpenCards().some(c=>!nsPinned(c.kind)))return false;
  const ev=e,h=x=>{removeEventListener('keydown',h);if(x!==ev||x.defaultPrevented)return;x.preventDefault();nsFoldLoose();};
  addEventListener('keydown',h);
  return true;
}
