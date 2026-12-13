/* ==================== Nova in the hub (round 73 C) ====================
   Docked (hubOn), a Nova that is not on the board rests small in the hub: the same swarm, its two canvases moved into
   the hub button (HUB.core, a 96 px box at the mockup's size, 8 px over the button's edge all round), with a fixed
   share of NOVA_HUB_N dots, under the rest rules (30 frames a second at rest, none while Helm is unfocused at rest,
   none while the page is hidden). Only the hub button takes the mouse (a click talks, a right-click opens Nova's
   menu): no drag, no wheel. #nova itself stays hidden meanwhile, so for everything else she is hidden (novaVisible):
   her effects play their hidden variants at the hub (novaBtnPt is the hub while docked), her captions sit where a
   hidden Nova's do, and her board place and size (NOVA.x, NOVA.y, NOVA.want) stay as they were and are never saved
   over. "Show Nova on the board" (SET.novaShow, Ctrl+Shift+Y) flies her between the board and the hub with the
   gather flight. Floating mode keeps today's meaning: off hides her into NOVA AI. Under automation she starts out of
   sight as before (NOVA.auto), so a test draws nothing it did not ask for. */
const NOVA_HUB_N=1200;
/* the box she rests in: 96 px at the mockup's size, scaled as the dock */
const novaHubBox=()=>Math.round(96*(SET.size||13)/13);
/* she should rest in the hub: docked, Nova on, not on the board, no flight, not the tour's hold or the automation gate */
function novaHubWants(){
  return !!NOVA.ready&&SET.nova!==false&&hubOn()&&!!HUB.core&&!HUB.core.hidden&&!NOVA.auto&&!NOVA.fly&&!NOVA.held&&(!NOVA.el||NOVA.el.hidden);
}
/* puts Nova's canvases into the hub (on) or back into #nova (#nova stays hidden; novaApply shows it) */
function novaHubRest(on){
  on=!!on;if(on===!!NOVA.inHub)return;
  if(on){
    novaMount();if(!NOVA.el)return;
    NOVA.drag=null;HUB.core.prepend(NOVA.tv,NOVA.cv);NOVA.inHub=true;
    novaClampAll(true);
  }else{
    NOVA.inHub=false;NOVA.el.prepend(NOVA.tv,NOVA.cv);
    /* her own size on the board again (the place never changed) */
    novaClampAll(true);NOVA.ease=NOVA.size;
  }
  novaHubPaint();novaSync();
  log.info('hub',on?'nova in':'nova out');
}
/* brings Nova's place in line with the dock and her switches: from novaApply, a flight's end, hubApply */
function novaHubSync(){
  if(!NOVA.ready)return;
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
/* the element a landing or a failure rings: the hub while docked, else NOVA AI */
const novaRingEl=()=>hubOn()&&HUB.core&&!HUB.core.hidden?HUB.core:NOVA.btn;
/* where she is: 'off', 'hub', 'risen' (talking above the dock), 'board' or 'hidden' (floating mode, the automation gate) */
function novaHubState(){
  if(SET.nova===false)return 'off';
  if(NOVA.inHub)return 'hub';
  if(NOVA.risen)return 'risen';
  return novaVisible()?'board':'hidden';
}
