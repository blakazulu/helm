/* ==================== Nova AI in the hub (round 73 C) ====================
   Docked (hubOn), a Nova AI that is not on the board rests small in the hub: the same swarm, its two canvases moved into
   the hub button (HUB.core, a 96 px box at the mockup's size, 8 px over the button's edge all round), with a fixed
   share of NOVA_HUB_N dots, under the rest rules (30 frames a second at rest, none while Nova is unfocused at rest,
   none while the page is hidden). Only the hub button takes the mouse (a click talks, a right-click opens Nova AI's
   menu, a drag past NOVA_HUB_DRAG px takes her onto the board: novaHubDown, the user's 2026-12-14 ruling), no wheel. #nova itself stays hidden meanwhile, so for everything else she is hidden (novaVisible):
   her effects play their hidden variants at the hub (novaBtnPt is the hub while docked), her captions sit where a
   hidden Nova AI's do, and her board place and size (NOVA.x, NOVA.y, NOVA.want) stay as they were and are never saved
   over. "Show Nova AI on the board" (SET.novaShow, Ctrl+Shift+Y) flies her between the board and the hub with the
   gather flight. The dock sits at the left, center or right of the board's bottom edge (HUB.pos): wherever it is, she
   rests in it, rises over it and settles back into it (novaHubPosMoved). Under automation she starts out of
   sight as before (NOVA.auto), so a test draws nothing it did not ask for. */
const NOVA_HUB_N=1200;
/* the box she rests in: 96 px at the mockup's size, scaled as the dock */
const novaHubBox=()=>Math.round(96*(SET.size||13)/13);
/* she should rest in the hub: docked, Nova AI on, not on the board, no flight, not the tour's hold or the automation gate */
function novaHubWants(){
  return !!NOVA.ready&&SET.nova!==false&&hubOn()&&!!HUB.core&&!HUB.core.hidden&&!NOVA.auto&&!NOVA.fly&&!NOVA.held&&(!NOVA.el||NOVA.el.hidden);
}
/* puts Nova AI's canvases into the hub (on) or back into #nova (#nova stays hidden; novaApply shows it) */
function novaHubRest(on){
  on=!!on;if(on===!!NOVA.inHub)return;
  if(on){
    novaMount();if(!NOVA.el)return;
    NOVA.drag=null;HUB.core.prepend(NOVA.tv,NOVA.cv);NOVA.inHub=true;
    novaClampAll(true);novaDockKeepBack();
  }else{
    NOVA.inHub=false;NOVA.el.prepend(NOVA.tv,NOVA.cv);
    /* her own size on the board again (the place never changed) */
    novaClampAll(true);NOVA.ease=NOVA.size;
  }
  novaHubPaint();novaSync();
  log.info('hub',on?'nova in':'nova out');
}
/* brings Nova AI's place in line with the dock and her switches: from novaApply, a flight's end, hubApply */
function novaHubSync(){
  if(!NOVA.ready)return;
  /* a settle that landed (or a risen Nova AI hidden some other way): her board place back first */
  novaRiseDone();
  if(NOVA.inHub){if(SET.nova===false||!hubOn()||HUB.core.hidden||NOVA.held||(NOVA.el&&!NOVA.el.hidden))novaHubRest(false);}
  else if(novaHubWants())novaHubRest(true);
  novaHubPaint();
}
/* the hub's look while she is on the board: the gold ring and NOVA with no swarm (.nova-out; never .board, the
   board's own class); the red ring while the microphone is open is .out (novaBtnPaint) */
function novaHubPaint(){
  const b=HUB&&HUB.core;if(!b)return;
  const on=hubOn()&&novaVisible();if(b.classList.contains('nova-out')!==on)b.classList.toggle('nova-out',on);
}
/* the element a landing or a failure rings: the hub while the dock shows, else NOVA AI */
const novaRingEl=()=>hubOn()&&HUB.core&&!HUB.core.hidden?HUB.core:NOVA.btn;
/* where she is: 'off', 'hub', 'risen' (talking above the dock), 'board' or 'hidden' (the automation gate, the tour) */
function novaHubState(){
  if(SET.nova===false)return 'off';
  if(NOVA.inHub)return 'hub';
  if(NOVA.risen)return 'risen';
  return novaVisible()?'board':'hidden';
}
/* ---- the rise and the settle (round 73 C): a talk (or a line said outside one) rises Nova AI out of the hub to the size
   she wants, centered over the hub, her ball's lowest point a caption's height plus 12 px above the dock, with the
   gather flight from the hub; NOVA_HUB_SETTLE_MS after the talk ended and she rests again she settles back the same way,
   the hub taking the land ring. A second click mid-rise turns the same flight round. While risen the wheel sizes her
   (and keeps the size she wants), a drag makes her the board Nova AI (novaRiseTake), her board place stays kept (NOVA.riseKeep) and the
   captions sit between her and the dock (novaCapFit's floor). Reduced motion: the flight's fade in place. */
const NOVA_HUB_SETTLE_MS=1500;
/* a talk, the demo's talk or a line said outside a talk */
const novaTalking=()=>!!(NOVA.live||NOVA.demo||NOVA.saying);
/* from novaBtnPaint and the talk's start: rises or settles once per change */
function novaTalkEdge(){
  const t=novaTalking();if(t===!!NOVA.talkWas)return;
  NOVA.talkWas=t;novaRise(t);
}
/* the risen box in board px: x, y the center, S the size. Her captions start .34 x S under her center (novaCapFit)
   and end a caption's height plus 12 px above the dock; S is the size she wants, made smaller only while her ball
   and its margin would not fit between the board's top and that line */
/* the dock's top in board px, the hub button's top where it rises over the dock (the floor of the risen Nova AI and her
   captions) */
function novaHubTop(){
  const r=hubRect();if(!r)return board.clientHeight;
  const c=HUB.core&&!HUB.core.hidden?HUB.core.getBoundingClientRect():null,b=board.getBoundingClientRect();
  return c&&c.height?Math.min(r.t,c.top-b.top):r.t;
}
/* the captions' height: their box as it is (it keeps a line for each of its three rows), at least 44 px x k */
const novaRiseCapH=()=>Math.max(NOVA.cap?.offsetHeight||0,NOVA.capWH?.h||0,Math.round(44*(SET.size||13)/13));
function novaRisenBox(){
  const r=hubRect();if(!r)return null;
  const W=board.clientWidth,e=novaEdge(),c=novaHubTop()-12-novaRiseCapH();
  const {lo,hi}=novaSizes(W,board.clientHeight);let S=Math.round(clamp(lo,NOVA.want,hi));
  while(S>120&&S*.34+novaBall(S)+e>c)S-=4;
  /* centered over the hub; with the dock at the left or right her ball stays inside the board (novaKeep's margin) */
  const m=novaBall(S)+e,cx=r.l+r.w/2;
  return{x:W<2*m?W/2:clamp(m,cx,W-m),y:c-.34*S,S};
}
/* the dock moved (Dock: Left, Center, Right; hubPosSet): at rest she moved with the hub; risen she stands over it again */
function novaHubPosMoved(){
  if(!NOVA.risen||NOVA.settling||NOVA.fly||!NOVA.el||NOVA.el.hidden)return;
  const b=novaRisenBox();if(!b)return;
  NOVA.x=b.x;NOVA.y=b.y;novaPlace();novaCapHome();
  if(NS.el)nsLayout();
}
function novaRise(up){
  clearTimeout(NOVA.settleT);NOVA.settleT=0;NOVA.restAt=0;
  if(up){
    /* settling: the same flight turns round */
    if(NOVA.risen){if(NOVA.settling){NOVA.settling=false;NOVA.el.hidden=false;NOVA.el.classList.add('fly');if(!novaFlyStart(true))novaFlyEnd();novaCapHome();novaHubPaint();novaSync();}return;}
    if(!NOVA.inHub)return;
    const b=novaRisenBox();if(!b)return;
    const t0=performance.now();
    /* her board place as it was (none yet stays none): out of the hub, novaClampAll would give her a default one */
    const keep={x:NOVA.x,y:NOVA.y};
    novaHubRest(false);
    NOVA.riseKeep=keep;NOVA.x=b.x;NOVA.y=b.y;NOVA.size=NOVA.ease=b.S;NOVA.risen=true;NOVA.settling=false;
    NOVA.el.hidden=false;NOVA.el.classList.add('fly');novaOrigin();novaPlace();
    if(!novaFlyStart(true))novaFlyEnd();
    novaCapHome();novaHubPaint();novaSync();
    /* the cards the lanes placed step out of her way (763) */
    if(NS.el)nsLayout();
    log.info('hub','nova rise',{op:'rise',ms:Math.round(performance.now()-t0)});
    return;
  }
  if(!NOVA.risen)return;
  /* turned round mid-rise: back into the hub at once, along the same flight */
  if(NOVA.fly&&!NOVA.settling){novaHubSettle();return;}
  novaHubSettleWait();
}
/* waits until she has rested for NOVA_HUB_SETTLE_MS with no talk, then settles */
function novaHubSettleWait(){
  NOVA.settleT=0;
  if(!NOVA.risen||NOVA.settling||novaTalking()){NOVA.restAt=0;return;}
  if(NOVA.state!=='resting'||NOVA.drag){NOVA.restAt=0;NOVA.settleT=setTimeout(novaHubSettleWait,250);return;}
  const now=performance.now();if(!NOVA.restAt)NOVA.restAt=now;
  const left=NOVA_HUB_SETTLE_MS-(now-NOVA.restAt);
  if(left>0){NOVA.settleT=setTimeout(novaHubSettleWait,left);return;}
  novaHubSettle();
}
function novaHubSettle(){
  NOVA.restAt=0;if(!NOVA.risen||NOVA.settling||!NOVA.el||NOVA.el.hidden)return;
  NOVA.settling=true;NOVA.el.hidden=true;NOVA.drag=null;NOVA.el.classList.remove('drag');
  if(!novaFlyStart(false))novaFlyEnd();
  novaCapHome();novaHubPaint();novaSync();
  log.info('hub','nova settle',{op:'settle'});
}
/* landed (or cut short) out of sight: no longer risen, her board place back (from novaHubSync) */
function novaRiseDone(){
  if(!NOVA.risen||!NOVA.el||!NOVA.el.hidden||NOVA.fly)return;
  NOVA.risen=NOVA.settling=false;clearTimeout(NOVA.settleT);NOVA.settleT=0;const k=NOVA.riseKeep;NOVA.riseKeep=null;if(k){NOVA.x=k.x;NOVA.y=k.y;}
  /* the cards go back above their chips (763) */
  if(NS.el)nsLayout();
}
/* ---- moving her by hand while docked (the user, 2026-12-14) ----
   A drag out of the hub (past NOVA_HUB_DRAG px, so a click still talks) or on the risen Nova AI makes her the board Nova AI,
   exactly as "Show Nova AI on the board" on (SET.novaShow, novaShow), at the place she is dropped (novaKeep, saved by
   novaPlaceSave). Out of the hub she shows under the pointer with no flight and grows from the hub's box to her board
   size by the size ease. A drop over the dock (novaOverDock) is a hide: the gather flight into the hub, and her saved
   place stays the one from before the drag (NOVA.dockKeep, put back once she rests in the hub). */
const NOVA_HUB_DRAG=6;
/* page point (x, y) is over the dock or the hub button (docked only) */
function novaOverDock(x,y){
  if(!hubOn())return false;
  const inR=r=>r.width>0&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
  return inR(HUB.el.getBoundingClientRect())||(!HUB.core.hidden&&inR(HUB.core.getBoundingClientRect()));
}
/* her center under page point (x, y), kept inside the board */
function novaDragTo(x,y){
  const r=board.getBoundingClientRect(),p=novaKeep(x-r.left,y-r.top,NOVA.size,board.clientWidth,board.clientHeight);
  NOVA.x=p.x;NOVA.y=p.y;novaPlace();
}
/* the end of a drag of the board Nova AI: over the dock she rests in the hub (true), keep is the place to save then */
function novaDockDrop(x,y,keep){
  if(!novaOverDock(x,y))return false;
  NOVA.dockKeep=keep||{x:NOVA.x,y:NOVA.y};novaShow(false);
  log.info('hub','nova dropped on the dock',{op:'drop'});
  return true;
}
/* from novaHubRest(true): a drop on the dock put her saved place back */
function novaDockKeepBack(){
  const k=NOVA.dockKeep;if(!k)return;NOVA.dockKeep=null;NOVA.x=k.x;NOVA.y=k.y;novaPlaceSave();
}
/* shown on the board by the user's drag: no flight (novaApply reads NOVA.byHand) */
function novaShowByHand(){NOVA.byHand=true;try{novaShow(true);}finally{NOVA.byHand=false;}}
/* the risen Nova AI dragged (650's hit): she stops settling back and is the board Nova AI where she is; returns her board
   place from before the rise (a drop on the dock saves that one) */
function novaRiseTake(){
  const k=NOVA.riseKeep||{x:null,y:null};
  novaShowByHand();
  if(NS.el)nsLayout();
  log.info('hub','nova taken from the rise',{op:'drag'});
  return k;
}
/* the hub button's pointerdown: a press that moves past NOVA_HUB_DRAG px takes her out of the hub and drags her */
function novaHubDown(e){
  if(e.button!==0||!NOVA.inHub||ONB||SET.nova===false||NOVA.fly)return;
  const b=HUB.core,d={x:e.clientX,y:e.clientY,out:false,keep:{x:NOVA.x,y:NOVA.y}};
  HUB.dragged=false;try{b.setPointerCapture(e.pointerId);}catch{}
  const off=()=>{b.removeEventListener('pointermove',mv);b.removeEventListener('pointerup',up);b.removeEventListener('pointercancel',cancel);};
  const mv=ev=>{
    if(!d.out){
      if(Math.hypot(ev.clientX-d.x,ev.clientY-d.y)<=NOVA_HUB_DRAG)return;
      if(!NOVA.inHub){off();return;}
      d.out=true;HUB.dragged=true;
      const r=board.getBoundingClientRect();NOVA.x=ev.clientX-r.left;NOVA.y=ev.clientY-r.top;
      novaShowByHand();
      if(!NOVA.el||NOVA.el.hidden){off();HUB.dragged=false;return;}
      /* she grows from the hub's box to her board size under the pointer (the size ease) */
      NOVA.ease=Math.min(NOVA.ease,novaHubBox());novaFit();
      NOVA.drag={x:ev.clientX,y:ev.clientY,cx:NOVA.x,cy:NOVA.y,moved:true};NOVA.el.classList.add('drag');
      log.info('hub','nova taken out',{op:'drag'});
    }
    novaDragTo(ev.clientX,ev.clientY);novaSync();
  };
  const fin=(ev,drop)=>{off();
    /* the click that follows this release is not a talk */
    if(d.out)setTimeout(()=>{HUB.dragged=false;});
    if(!d.out||!NOVA.drag)return;
    NOVA.drag=null;NOVA.el.classList.remove('drag');
    if(!(drop&&novaDockDrop(ev.clientX,ev.clientY,d.keep)))novaPlaceSave();
    novaSync();
  };
  const up=ev=>fin(ev,true),cancel=ev=>fin(ev,false);
  b.addEventListener('pointermove',mv);b.addEventListener('pointerup',up);b.addEventListener('pointercancel',cancel);
}
