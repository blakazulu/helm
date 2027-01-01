/* ---- the failure scatter (round 57 B, mockups/round57/b-scatter.html + fx.js; the user, 2026-12-09) ----
   When something Nova AI tried fails, her dots drift outward a little, each by its own amount (NOVA.spread, novaRender),
   and regather into her shape while they turn warm orange (NOVA.tint, NOVA_WARM (255,128,24), never red) and fade back
   to gold; her glow dips a little (NOVA.dip): NOVA_FF_DUR 0.7 s, the same with or without a target. Nothing waits
   for it and nothing is blocked: her answer or the caption says what failed and why, the effect only marks it.
   What counts (the user's list, 2026-12-09):
   - a tool's error answer that Nova AI reports to the user (novaFailed, from novaRunTool): a refusal (busy, app only,
     not allowed), a thing not found, a failed action. Not: an approval request (needs_approval) or the approval's
     own talk (gate: "I did not hear the approval", one approval at a time), an error whose choices ask which one
     (Nova AI asks, nothing failed), a call Rust called off;
   - the session's notices (NOVA_FAIL_NOTICES, novaEvent): offline (Google not answering), failed (something went wrong
     talking to Google), out (today's free limit), refused (Google refused a key) and reconnected (the stall watchdog
     resumed a link that stopped answering; what was said is lost). Not: stepdown and text (the talk goes on with
     another model), device (another microphone or speaker), paused and resumed;
   - a talk that could not start and says why (no microphone or speaker, the microphone not allowed, any other
     error); not a busy start and not the missing key (its Settings open instead).
   It is outside the queue (NOVA.fx, NOVA.fxW): it changes only how Nova AI herself is drawn, so it plays at once, over
   any effect that runs or waits, and holds none up. A failure while one plays joins it in its first NOVA_FF_JOIN s
   (the dots are still out), and starts it again later. Reduced motion: no scatter; the tint fades in and out
   (NOVA_FF_RM 0.9 s) with a small dip of the glow. Nova AI hidden (or in a hide or show flight): the NOVA AI button
   gets a short warm orange ring instead (#nova-ai.fail, a CSS animation; reduced motion: it fades in and out without
   growing). A hide or show, Nova AI off or Nova out of sight ends it at once. It steps in Nova AI's own frame loop
   (novaFailStep before novaRender); no layout read, no allocation. NOVA.ff {t, rm, why, n}; NOVA.ffN, NOVA.ffLast
   {kind:'fail', from:'nova'|'button', rm, why, cut} (NOVA.fxLast stays the queued effects'). */
const NOVA_FF_DUR=.7,NOVA_FF_RM=.9,NOVA_FF_JOIN=.45,NOVA_WARM=[255,128,24];
const NOVA_FAIL_NOTICES=new Set(['offline','failed','out','refused','reconnected']);
/* a tool's answer (raw: the tool's own, r: what Nova AI gets) is a failure Nova AI reports to the user */
const novaFailed=(raw,r,ctx)=>r.error!=null&&!r.needs_approval&&!ctx.cancelled&&raw!==novaOff&&!raw?.gate&&!(Array.isArray(r.choices)&&r.choices.length);
/* something Nova AI tried failed (why: 'tool', 'link' or 'start'): the scatter, or NOVA AI's ring while she is hidden */
function novaFail(why){
  if(SET.nova===false||!NOVA.ready||document.hidden)return null;
  const rm=RM.matches;
  if(!novaVisible()||NOVA.fly){
    if(!novaBtnFail())return null;
    novaFailDone({kind:'fail',from:'button',rm,why,cut:false},0,1);return 'button';}
  const F=NOVA.ff;
  if(F){if(F.t>=NOVA_FF_JOIN)F.t=0;F.n++;return 'nova';}
  NOVA.ff={t:0,rm,why,n:1,t0:performance.now()};novaSync();
  return 'nova';
}
/* one frame: the mockup's B curves (strong ease-out only) */
function novaFailStep(dt){
  const F=NOVA.ff;if(!F)return;
  F.t+=dt;const e=F.t;
  if(F.rm){const v=NOVA_OUT(novaSeg(e,.05,.3))*(1-NOVA_OUT(novaSeg(e,.55,.88)));NOVA.spread=0;NOVA.tint=.6*v;NOVA.dip=.3*v;if(e>=NOVA_FF_RM)novaFailEnd(false);return;}
  NOVA.spread=NOVA_OUT(novaSeg(e,0,.16))*(1-NOVA_OUT(novaSeg(e,.16,.62)));
  NOVA.tint=NOVA_OUT(novaSeg(e,0,.1))*(1-NOVA_OUT(novaSeg(e,.26,.7)));
  NOVA.dip=.25*novaBump(e,0,.1,.5);
  if(e>=NOVA_FF_DUR)novaFailEnd(false);
}
/* it is over (cut: at once, from a flight, Nova AI hidden or off, or Nova out of sight) */
function novaFailEnd(cut){
  const F=NOVA.ff;if(!F)return;
  NOVA.ff=null;NOVA.tint=NOVA.spread=NOVA.dip=0;
  novaFailDone({kind:'fail',from:'nova',rm:F.rm,why:F.why,cut:!!cut},performance.now()-F.t0,F.n);
}
function novaFailDone(o,ms,n){
  NOVA.ffN=(NOVA.ffN||0)+1;NOVA.ffLast=o;
  log.info('nova','effect',{...o,fails:n,ms:Math.round(ms)});
}
/* Nova AI hidden: NOVA AI's short warm ring (restarted when one still shows) */
function novaBtnFail(){
  /* docked, the hub takes the ring (605) */
  const b=novaRingEl();if(!b||b.hidden)return false;
  clearTimeout(NOVA.ffT);b.classList.remove('fail');void b.offsetWidth;b.classList.add('fail');
  NOVA.ffT=setTimeout(()=>b.classList.remove('fail'),(RM.matches?900:650)+80);
  return true;
}
/* ---- Nova AI on the board, continued: the captions' place, states, talks ---- */
/* the captions' place: under Nova AI while it shows, under the NOVA AI button while it is hidden (a talk goes on) */
function novaCapHome(){
  const c=NOVA.cap;if(!c)return;
  const home=novaVisible()?NOVA.el:NOVA.capDock;
  if(c.parentNode!==home){home.appendChild(c);
    /* under NOVA AI the dock's own CSS places them; back in Nova AI they are fitted to the board again */
    c.style.left=c.style.top='';NOVA.capPos='';if(home===NOVA.el)novaCapFit(true);}
  /* the thinking pill goes with them (652) */
  ntkHome();
}
function novaSetState(s){if(!NOVA_STATES.includes(s))return;if(s==='error'){novaSetError();return;}NOVA.state=s;novaSync();ntkState(s);}
function novaLevel(v){NOVA.lvIn=clamp(0,+v||0,1);}
/* a usable key: its secret is there and readable */
const novaUsable=keys=>Array.isArray(keys)&&keys.some(k=>k&&k.missing===false&&!k.unreadable);
/* a session may run: Nova AI switched on and not held by the tour (shown or hidden: a hidden Nova AI talks, round 43 A) */
const novaCanTalk=()=>SET.nova!==false&&!NOVA.held;
/* a Rust error's code ("EBUSY", "ENOMIC", the word before a colon) */
const novaCode=e=>String(e?.message??e).split(':')[0].trim();
/* a click on Nova AI. The demo plays its scripted conversation (a click while it plays stops it). The app: a click while
   a session is live ends it (Esc while she speaks only stops her voice, novaHush); else without a usable key Settings > Nova AI keys and usage opens at its keys; else while a Claude window's
   dictation uses the microphone it says so; else a session starts (nova_start) and its events drive Nova AI.
   wake (true only from novaWakeHeard, the phrase "Hey Nova"): the same talk, but without a usable key it only says
   so (Settings never opens by itself) */
/* A second toggle within NOVA_TAP_MS of the one that started a talk is ignored (the user, 2026-12-07: a click on NOVA
   AI started a talk and a second one 0.5 s later ended it; a double click, or a click a moment after the first while
   the button was not red yet). via ('button', 'key', 'nova', 'wake') goes to the log, so the next such case shows
   where each toggle came from */
const NOVA_TAP_MS=600;
/* Claude's dictation has the microphone in a Claude window (Nova's Talk button in wait, rec or busy): a click on Nova AI
   refuses (novaOnTalk) and the speak-up queue says nothing aloud outside a talk (dgReady, 7693) */
const novaDictating=()=>tiles.some(t=>t.mic&&t.mic.st!=='idle');
async function novaOnTalk(wake,via){
  wake=wake===true;via=wake?'wake':via||'button';
  const now=performance.now();
  /* only while that talk is starting or live: a start that failed at once never blocks the next click */
  if(!wake&&(NOVA.live||NOVA.starting)&&now-(NOVA.tapAt??-1e9)<NOVA_TAP_MS){log.info('nova','second toggle ignored',{via,ms:Math.round(now-NOVA.tapAt)});return;}
  if(!IN_TAURI){if(!NOVA.demo)NOVA.tapAt=now;novaDemo();return;}
  if(NOVA.live){log.info('nova','talk toggle',{via,to:'end'});novaStop();return;}
  if(NOVA.starting)return;
  log.info('nova','talk toggle',{via,to:'start'});
  /* a stop asked for from here until nova_start answers (a second click, hiding Nova AI, the tour) is kept in stopWanted */
  /* the tap counts from here, not from when the keys were read: a double click's second click lands while it starts */
  NOVA.starting=true;NOVA.stopWanted=false;NOVA.tapAt=now;
  try{
    let keys=[];
    try{keys=await desktop.nova.novaKeys();}catch(e){log.warn('nova','keys could not be read',{reason:e?.message??String(e)});}
    /* turned off, held by the tour or stopped while the keys were read: no session */
    if(NOVA.stopWanted||!novaCanTalk())return;
    /* no key at all: NOVA AI (its button, the hub, its key) opens the setup wizard at its Google AI key step (round 71 A:
       "click NOVA AI at the top: it opens the key step again"); a click on Nova AI herself on the board, and keys that are
       missing or unreadable, open Settings > Nova AI keys and usage's keys */
    if(!novaUsable(keys)){if(wake)toast('Hey Nova heard, but Nova AI has no Google AI key yet. Add one in Settings > Nova AI keys and usage.',5000);else if(keys.length||via==='nova'||!nwzOpen({at:1,via:'nova'}))novaKeysOpen();return;}
    /* one microphone at a time: dictation in a Claude window (wait, rec or busy) goes first */
    if(novaDictating()){toast("Claude's dictation is recording. Stop it first, then click Nova AI.");return;}
    const id=++NOVA.sess;
    NOVA.live=true;NOVA.tapAt=now;NOVA.saidDone=true;NOVA.talks={heard:0,said:0,notices:0};fullTalk();
    /* round 82 B: the star flares as the talk starts (also on Hey Nova) */
    novaWake();
    /* she rises out of the hub (605) */
    novaTalkEdge();
    /* the speak-up queue (7693, dgReady) holds Nova's cues while a wake's first turn waits for the user's words */
    NOVA.wakeWait=wake;
    /* the web sources of an earlier talk go (Nova AI's surface, ngReset) */
    ngReset();
    /* Settings > Nova AI open: its strip and bar say a talk runs; a warm-up gives way (Rust stops it) */
    if(PF.el&&PF.cur==='nova')novaPaint();
    novaCapHide();
    log.info('nova','session start',{wake});
    /* the tool catalog goes with the start: Nova AI acts through it (Rust checks it and declares it in the setup) */
    /* wake: the phrase started it, never a click (Rust then plays the chime and ends the talk soon when nobody speaks to Nova AI) */
    /* Nova AI's memory: the switch as it is now (a change applies from the next talk); off declares no memory tools */
    await memFresh();
    try{await desktop.nova.novaStart(m=>novaEvent(id,m),novaTools(),wake);}
    catch(e){
      const code=novaCode(e);
      if(NOVA.sess===id){NOVA.live=false;novaMic(false);}
      log.info('nova','session not started',{reason:code});
      novaStartFail(code,wake);
      return;}
    /* stopped while it was starting (or Nova AI went away meanwhile): end it now that Rust has it */
    if((NOVA.stopWanted||!novaCanTalk())&&NOVA.sess===id&&NOVA.live)novaStop();
  /* a stop wanted for a start that made no talk is spent: it never counts against a later talk's microphone */
  }finally{NOVA.starting=false;if(!NOVA.live)NOVA.stopWanted=false;}
}
/* a start that failed (nova_start's error code; wake: the phrase started it): a missing key opens the keys (not for a
   wake), a busy start does nothing, anything else (no microphone, the microphone not allowed, no speaker, any other
   error) opens the Nova AI check card (round 81 B) in place of the one-line caption, and a card already open checks again
   (nkOpen). Round 57 B: a start that failed and
   says so (not a busy one, not the missing key) scatters Nova AI */
function novaStartFail(code,wake){
  if(code==='ENOKEY'){if(!wake)novaKeysOpen();}
  else if(code!=='EBUSY')nkOpen();
  if(code!=='EBUSY'&&code!=='ENOKEY')novaFail('start');
  /* round 82 B: any start that failed (not a busy one) turns the star to its red error state */
  if(code!=='EBUSY')novaSetError();
}
/* one event of session id (older sessions' late events are dropped). Levels only set NOVA.lvIn (no DOM work);
   captions come at most 10 times a second (Rust's limit). The log gets kinds, reasons and counts, never the text */
function novaEvent(id,m){
  /* every tool call gets an answer, also one that comes after the page let its session go */
  if(m?.t==='tool'&&(id!==NOVA.sess||!NOVA.live)){novaToolAnswer(m.id,{error:'Nova AI stopped.'});return;}
  if(id!==NOVA.sess||!m||!NOVA.live)return;
  switch(m.t){
    case 'tool':novaToolCall(m);break;
    case 'toolcancel':for(const i of m.ids||[]){const c=NOVA_CALLS.get(i);if(c){c.cancelled=true;NOVA_CALLS.delete(i);}ndToolDone(i,null);}break;
    case 'level':novaLevel(m.v);break;
    /* a stop asked for while it started: the button never turns red for a talk that is ending */
    case 'mic':novaMic(m.on&&!NOVA.stopWanted);break;
    case 'state':novaSpoke(m.s);novaSetState(m.s);break;
    case 'heard':
      /* the user spoke: the speak-up queue waits DG_QUIET_USER from here (dgReady), and a wake's first turn is answered */
      NOVA.heardAt=nsClock();NOVA.wakeWait=false;
      /* What Nova AI did (memory only): the same turn rule, read before it changes */
      ndHeard(m.text,!!m.done,!!(NOVA.saidDone&&NOVA.talks.said));
      /* your words after Nova AI's finished answer start a new turn */
      if(NOVA.saidDone&&NOVA.talks.said){novaTurn();NOVA.saidDone=false;}
      if(m.done)NOVA.talks.heard++;
      /* a spoken approval Nova AI waits for (never shown or logged as such) */
      novaHeard(m.text,!!m.done);
      novaCaption(m.text,'You');break;
    /* her first finished reply also ends a wake's wait for words (the speak-up queue's hold) */
    case 'said':if(m.done){NOVA.wakeWait=false;NOVA.endErr=false;}NOVA.saidDone=!!m.done;if(m.done)NOVA.talks.said++;ndSaid(m.text,!!m.done);novaCaption(m.text,'Nova AI');break;
    case 'notice':NOVA.talks.notices++;log.info('nova','notice',{kind:m.kind});
      /* the focus pause shows beside the NOVA AI button, never as a caption */
      if(m.kind==='paused'||m.kind==='resumed')novaMicNote(m.kind==='paused');
      /* the stall watchdog resumed a link that stopped answering: the note in the same place, and a line in What Nova AI did */
      else if(m.kind==='reconnected'){novaMicNote(false,m.text);ndLink();}
      else novaCaption(m.text);
      /* round 57 B: Google not answering, refusing the key or out for today, or a link the watchdog had to resume */
      if(NOVA_FAIL_NOTICES.has(m.kind))novaFail('link');
      /* round 82 B: offline, a refused key, out for today or failed: the talk ends in the red error state */
      if(m.kind!=='reconnected'&&NOVA_FAIL_NOTICES.has(m.kind))NOVA.endErr=true;
      /* a link that came back, or a refused key replaced by the next one (a finished reply clears it too): no red end */
      if(m.kind==='reconnected')NOVA.endErr=false;
      /* Nova out of focus paused the talk's microphone, and it listens again: a line in What Nova AI did */
      if(m.kind==='paused'||m.kind==='resumed')ndPause(m.kind==='paused');break;
    /* Rust's missed-action guard nudged her once to call the tool for this turn (What Nova AI did marks it) */
    case 'nudged':ndNudged();break;
    /* a voice or style saved mid-talk is in use now (Nova AI says one line in it) */
    case 'restyled':log.info('nova','restyled',{changed:m.changed!==false});break;
    /* what Google Search found for a reply (kept per turn for Nova AI's cards, nsSources) */
    case 'grounding':novaGrounding(m);break;
    /* a typed line that waited for the talk's setup went or is gone (its field, nsTypeField) */
    case 'typed':nsTypedDone(m.outcome);break;
    case 'ended':novaMicNote(null);novaEnded(m.reason);break;
  }
}
/* the session is over: not live, the button grey, resting, the captions fade */
function novaEnded(reason){
  /* calls still running are off: Rust answers none of them any more */
  for(const c of NOVA_CALLS.values())c.cancelled=true;NOVA_CALLS.clear();
  /* an approval Nova AI waited for goes with the talk (also after a goodbye, reason bye) */
  NAP.apr=null;NAP.cap=null;
  /* so does Nova AI's memory question and the talk's last heard turn (part 7695) */
  memEnded();
  NOVA.live=false;NOVA.stopWanted=false;NOVA.wakeWait=false;novaMic(false);novaLevel(0);if(NOVA.endErr)novaSetError();else novaSetState('resting');novaCapFade();
  /* What Nova AI did: the talk's last line (its calls still running are called off) */
  ndEnd(reason);
  /* Nova AI's surface: the chips of kinds that are neither live nor pinned go with the talk */
  nsTalkEnded();
  /* the talk's web sources go; a typed line still waiting gets its text back */
  ngReset();
  /* Settings > Nova AI open: its strip and bar no longer say a talk runs */
  if(PF.el&&PF.cur==='nova')novaPaint();
  log.info('nova','session ended',{reason,...NOVA.talks});
  /* Settings > Nova AI keys and usage open: today's use shows this talk (Rust counted it before it sent ended); Settings > Nova AI: the strip's minutes */
  if(PF.el&&(PF.cur==='novaapi'||PF.cur==='nova'))novaUsageRead();
  /* an approval belongs to its talk; the tour asked for in it starts now that Nova AI is quiet */
  const tour=NAP.tourAfter;Object.assign(NAP,{apr:null,cap:null,talking:false,talkEnd:-1e9,tourAfter:false});
  /* never over a race, or in the next talk: it waits for the board */
  const go=()=>{if(DR?.up||NOVA.live||NOVA.starting)setTimeout(go,1000);else if(!dialogOpen&&!ONB)HK_RUN['app.tour']();};
  if(tour)setTimeout(go,400);
}
/* ends the running session (or a sample): NOVA.live goes false with its ended event. Rust answers whether anything
   ran: false while the page still shows a session (not one still starting) means no ended will come, so the page
   clears itself */
function novaStop(){
  if(!IN_TAURI||!desktop)return;
  if(NOVA.starting)NOVA.stopWanted=true;
  const id=NOVA.sess;
  desktop.nova.novaStop().then(ran=>{
    if(ran===false&&NOVA.live&&!NOVA.starting&&NOVA.sess===id){log.warn('nova','stop found no session',{});novaEnded('gone');}
  }).catch(()=>{});
}
/* the app's voice talk is live and Nova AI speaks (Rust's speaking state) */
const novaSpeaking=()=>IN_TAURI&&!!NOVA.live&&NOVA.state==='speaking';
/* Esc while she speaks: Rust stops her voice and drops the rest of that reply (nova_hush); the talk goes on and Rust's
   listening state follows. Answers whether there was a voice to cut */
function novaHush(){
  if(!IN_TAURI||!desktop)return Promise.resolve(false);
  return desktop.nova.novaHush().then(c=>{c=!!c;log.info('nova','hush',{cut:c});return c;},()=>false);
}
/* an Esc taken for Nova AI when there was nothing left to cut goes on: a terminal gets it through xterm (as typed), anything
   else a copy of the key on the element it was for (or what has the keys now) */
function novaEscOn(tg){
  const el=tg?.isConnected&&tg!==document.body?tg:(document.activeElement||document.body);
  const t=el.closest?.('.xterm')&&tiles.find(x=>x.term&&x.el.contains(el));
  if(t){t.term.input('\x1b');return;}
  el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true,composed:true}));
}
function novaDemo(){
  if(NOVA.demo){NOVA.demo=null;NOVA.state='resting';ntkState('resting');novaCaption('');ndEnd('stopped');}
  else{NOVA.demo={i:-1,end:0};ND.demoN++;novaCapHide();novaWake();log.info('nova','demo conversation');}
  novaBtnPaint();novaSync();
}
function novaMount(){
  if(NOVA.el)return;
  const el=document.createElement('div');el.id='nova';el.hidden=true;
  el.innerHTML='<canvas aria-hidden="true"></canvas><canvas aria-hidden="true"></canvas><div class="nova-hit" aria-hidden="true"></div>'+
    '<div class="nova-cap" aria-live="polite"><div class="nova-you off" dir="auto"></div><div class="nova-say off" dir="auto"></div><div class="nova-ntc off" dir="auto"></div></div>';
  el.querySelector('.nova-cap').classList.toggle('nocap',SET.novaCaps===false);
  /* the captions' place while Nova AI is hidden and a talk goes on: under the NOVA AI button (novaCapHome) */
  const dock=document.createElement('div');dock.className='nova-capdock';document.body.appendChild(dock);
  const [tv,cv]=el.querySelectorAll('canvas');
  Object.assign(NOVA,{el,tv,cv,hit:el.querySelector('.nova-hit'),cap:el.querySelector('.nova-cap'),capDock:dock,
    capYou:el.querySelector('.nova-you'),capSay:el.querySelector('.nova-say'),capNtc:el.querySelector('.nova-ntc'),
    ctx:cv.getContext('2d'),tctx:tv.getContext('2d'),geo:novaGeo(),mic:novaFakeVoice(),tts:novaFakeVoice()});
  /* no canvas filter: no bloom (the dots stay as they are) */
  NOVA.blur='filter' in NOVA.tctx;
  const hit=NOVA.hit;
  /* Nova AI says what a click and the wheel do, and the key that minimizes her (Minimize / Break NOVA out, the user, 2026-12-14) */
  hit.dataset.key='nova.talk';hit.dataset.tl='Nova AI: click or {k} to talk, drag to move, scroll to resize. {k:app.nova} minimizes it';hkHint(hit);
  /* the press never moves the focus: typing stays with the terminal */
  hit.addEventListener('mousedown',e=>e.preventDefault());
  hit.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;e.preventDefault();e.stopPropagation();
    hit.setPointerCapture(e.pointerId);NOVA.drag={x:e.clientX,y:e.clientY,cx:NOVA.x,cy:NOVA.y,moved:false};novaSync();});
  hit.addEventListener('pointermove',e=>{
    const d=NOVA.drag;if(!d)return;
    const dx=e.clientX-d.x,dy=e.clientY-d.y;
    if(!d.moved&&Math.hypot(dx,dy)>4){
      /* risen out of the hub (605): the drag makes her the board Nova AI (the user, 2026-12-14) */
      if(NOVA.risen){if(NOVA.settling)return;d.keep=novaRiseTake();}
      d.moved=true;el.classList.add('drag');}
    if(!d.moved)return;
    const p=novaKeep(d.cx+dx,d.cy+dy,NOVA.size,board.clientWidth,board.clientHeight);NOVA.x=p.x;NOVA.y=p.y;novaPlace();});
  /* docked, a drop over the dock rests her in the hub (605, novaDockDrop) with her place from before the drag kept */
  const end=(talk,e)=>{const d=NOVA.drag;if(!d)return;NOVA.drag=null;el.classList.remove('drag');
    if(d.moved){if(!(talk&&e&&novaDockDrop(e.clientX,e.clientY,d.keep||{x:d.cx,y:d.cy})))novaPlaceSave();}
    else if(talk)novaOnTalk(false,'nova');novaSync();};
  /* a right-click opens Nova AI's menu (before 2026-12-07 it did nothing) */
  hit.addEventListener('contextmenu',e=>novaMenuAt(e,hit,'nova'));
  hit.addEventListener('pointerup',e=>end(true,e));
  hit.addEventListener('pointercancel',()=>end(false));hit.addEventListener('lostpointercapture',()=>end(false));
  /* the wheel over Nova AI sizes it, and never scrolls the board or a terminal under it */
  hit.addEventListener('wheel',e=>{
    e.preventDefault();e.stopPropagation();
    /* from the size picked (unrounded, so small touchpad steps add up), or from the size the board allowed */
    const from=Math.abs(NOVA.want-NOVA.size)<1?NOVA.want:NOVA.size;
    NOVA.want=clamp(NOVA_MIN,from*Math.exp(-e.deltaY*.0012),NOVA_MAX);novaClampAll();
    novaPlaceSave();novaSync();},{passive:false});
  board.after(el);novaCapHome();
}
/* shows or hides Nova AI by SET.nova and SET.novaShow (from applySettings, novaShow, novaInit) */
function novaApply(){
  if(!NOVA.ready)return;
  const sig=(SET.nova!==false)+'|'+(SET.novaShow!==false);
  if(sig!==NOVA.sig){NOVA.sig=sig;NOVA.auto=false;}
  /* own: what the user's switches and the automation gate say; NOVA.held (the tour's Nova AI step) shows it too */
  /* risen out of the hub for a talk (605) counts as shown while docked */
  const own=SET.nova!==false&&SET.novaShow!==false&&!NOVA.auto,on=own||(SET.nova!==false&&(!!NOVA.held||(!!NOVA.risen&&!NOVA.settling&&hubOn())));
  /* shown on the board while risen: she stays where she is, now her place on the board */
  if(own&&NOVA.risen&&!NOVA.settling){clearTimeout(NOVA.settleT);NOVA.settleT=0;NOVA.risen=false;NOVA.riseKeep=null;}
  /* shown again before a drop on the dock landed in the hub: the place she shows at is hers */
  if(own)NOVA.dockKeep=null;
  /* Nova AI turned off: the voice session (and the demo's talk) ends, and a flight lands at once (the button goes).
     Hidden, it talks on (round 43 A) */
  if(SET.nova===false){if(NOVA.fx||NOVA.fxW)novaFxEnd(true);if(NOVA.ff)novaFailEnd(true);if(NOVA.live||NOVA.starting)novaStop();if(NOVA.demo){NOVA.demo=null;NOVA.state='resting';novaCaption('');ndEnd('stopped');}novaFlyEnd();}
  novaBtnPaint();
  if(on&&!NOVA.el)novaMount();
  /* out of the hub first (605): shown, she flies from the hub; off, she just goes */
  if(NOVA.inHub&&(on||SET.nova===false))novaHubRest(false);
  if(NOVA.el&&NOVA.el.hidden===on){
    /* a change the user asked for (the key, the Settings switch, Nova AI's own tool) flies into the button or out of
       it; the start, the automation gate, the tour's hold and turning Nova AI off change at once */
    const fly=NOVA.inited&&SET.nova!==false&&!NOVA.auto&&own===on&&!NOVA.byHold&&!NOVA.held&&!NOVA.byHand;
    /* a black hole delete or a thread playing ends at once (its rows just go); a failure's scatter too */
    if(NOVA.fx)novaFxEnd(true);
    if(NOVA.ff)novaFailEnd(true);
    NOVA.el.hidden=!on;
    if(on){if(fly)NOVA.el.classList.add('fly');novaClampAll(true);NOVA.ease=NOVA.size;}
    else{NOVA.drag=null;NOVA.el.classList.remove('drag');if(!NOVA.live&&!NOVA.demo)novaCaption('');}
    if(!fly||!novaFlyStart(on))novaFlyEnd();
    novaCapHome();
    log.info('nova',on?'shown':'hidden');
    /* shown only for the tour, or hidden again after it: nothing the user picked changed, so nothing is kept */
    if(!NOVA.byHold&&own===on)novaPlaceSave();
  }
  if(NOVA.el){NOVA.byHold=!NOVA.el.hidden&&!own;
    /* Settings > Nova AI "Show what you and Nova AI say": applies at once, also mid-talk */
    NOVA.cap.classList.toggle('nocap',SET.novaCaps===false);
    /* the captions switched or the text size changed: their size is read again */
    if(!NOVA.el.hidden)novaCapFit(true);}
  /* docked and not on the board: she rests in the hub (605; after a flight, once it lands) */
  novaHubSync();
  novaSync();
  /* Nova AI switched off or held by the tour: the wake word listener holds too */
  novaWakeHold();
  /* Nova AI's dock, its tab and cards follow SET.nova */
  nsApply();
}
/* shows or hides Nova AI and keeps Settings' switch in step; the dots fly into the NOVA AI button or out of it */
function novaShow(on){
  on=!!on;NOVA.auto=false;
  /* hidden while risen (605): she settles into the hub now, the talk goes on */
  if(!on&&NOVA.risen&&!NOVA.settling)novaHubSettle();
  if((SET.novaShow!==false)!==on){SET.novaShow=on;store.set('canvas-terminal-settings',SET);pfSync();}
  novaApply();
}
/* Nova AI's menu (the user, 2026-12-07): a right-click on Nova AI (from 'nova') or on NOVA AI (from 'btn'), or the menu key
   or Shift+F10 on NOVA AI, opens Nova's usual menu at that spot: start or end a talk, Minimize or Break NOVA out (by her state, from every place the menu opens; the user, 2026-12-14), the captions
   and the wake word as checked items (the wake word only once its model is installed), her cards by
   hand (To-dos, Timers and reminders: nsHandItems), Check Nova AI (the Nova AI check card, round 81 B), her dock (show or hide it, reset its layout) and Settings > Nova AI (its voice and
   listening; the keys and today's use are in Settings > Nova AI keys and usage). The key hints are nova.talk's, app.nova's and nova.dock's; the menu adds no
   key of its own. The keys move through it as in every menu */
function novaMenu(x,y,from){
  if(ONB||SET.nova===false)return;
  const live=NOVA.live||NOVA.starting||!!NOVA.demo,shown=novaVisible(),C='#BF5AF2',G='#98989D';
  /* the item does what its label said, by the state at the click: a talk that ended meanwhile is not started again
     from "End the talk", nor a second one from "Start a talk" */
  const talk=()=>{if((NOVA.live||NOVA.starting||!!NOVA.demo)===live)novaBtnClick('menu');else log.info('nova','menu talk item out of date');};
  /* what shows on the board puts a race that is up on hold first, or it would open under it */
  const seen=f=>e=>{drHold('menu');f(e);};
  const items=[[live?'■':'●',live?'End the talk':'Start a talk',live?'#FF5F57':C,talk,hkSub('nova.talk'),'nova.talk'],
    ['◐',shown?'Minimize':'Break NOVA out',G,seen(()=>novaKey()),hkSub('app.nova')]];
  const checks=[['❝','Show what you and Nova AI say',SET.novaCaps!==false,()=>{SET.novaCaps=SET.novaCaps===false;store.set('canvas-terminal-settings',SET);pfSync();novaApply();
    log.info('nova','captions',{on:SET.novaCaps!==false,from:'menu'});}]];
  /* the chime is in Settings > Nova AI (Tell me when it is done) and on its key, nova.chime (slice 3, ruling 8) */
  if(IN_TAURI&&NWK.known&&NWK.installed)checks.push(['◉',NWK_LABEL,NWK.on,()=>novaWakeSet(!NWK.on)]);
  /* What Nova AI did (round 47 A): the activity list beside her, its hint this talk's turns */
  /* Nova AI's dock (the visual surface): show or hide it, and put its layout back */
  const dock=[[NS_IC.dock,'Dock: show or hide',G,seen(()=>nsSetHidden(!NS.S.hidden,'nova')),hkSub('nova.dock')],[NS_IC.reset,'Reset the dock layout',G,seen(()=>nsReset())]];
  /* her cards by hand (To-dos, Timers and reminders): no talk needed to reach them */
  const hand=nsHandItems().map(([g,l,c,f])=>[g,l,c,seen(f)]);
  const m=openMenu(x,y,{title:'Nova AI',noShells:true,groups:[{items},{items:checks.map(([g,l,on,fn])=>[g,l,G,fn,on?'✓':''])},...(hand.length?[{items:hand}]:[]),{items:dock},
    {items:[['◷','What Nova AI did',G,seen(()=>ndOpen()),ndSub()],[NK_IC.pulse,'Check Nova AI',G,seen(e=>nkOpen({focus:e?.detail===0&&!NOVA.pressing})),'','nova.check'],['☰','Nova AI settings',G,()=>{PF.last='nova';openPrefs();}]]},...(from==='hub'?[{items:hubBarItems()}]:[])]});
  m.dataset.from='nova-'+from;hubMenuWire(m);
  /* the checked items say so to a screen reader too */
  const on=new Map(checks.map(([,l,v])=>[l,v]));
  for(const b of m.querySelectorAll('.mi')){const l=b.querySelector('.nm')?.textContent;if(on.has(l)){b.setAttribute('role','menuitemcheckbox');b.setAttribute('aria-checked',String(on.get(l)));}}
  return m;
}
/* the menu from the keyboard (the menu key, Shift+F10) opens under the button, not at the screen's corner */
function novaMenuAt(e,el,from){
  e.preventDefault();e.stopPropagation();
  let x=e.clientX,y=e.clientY;if(!x&&!y){const r=el.getBoundingClientRect();x=r.left+r.width/2;y=r.bottom+4;}
  novaMenu(x,y,from);
}
function novaKey(){
  /* the tour and the one-time card hold Nova AI on screen and put it back after: the switch waits until they end */
  if(ONB)return;
  if(SET.nova===false){toast('Nova AI is off. Turn it on in Settings > Nova AI');return;}
  novaShow(!novaVisible());
}
/* Talk to Nova AI from the keyboard: a click on NOVA AI (the demo's scripted talk too); a hidden Nova AI stays hidden and
   talks (round 43 A). The same turns as a click: a live session ends, Claude's dictation keeps the microphone */
function novaTalkKey(){novaBtnClick('key');}
/* from boot, once the world is up: the kept place and size, then shown or not */
function novaInit(){
  try{
    const r=store.get(NOVA_KEY),num=v=>typeof v==='number'&&isFinite(v);
    if(r&&typeof r==='object'){
      if(num(r.size))NOVA.want=Math.round(clamp(NOVA_MIN,r.size,NOVA_MAX));
      if(num(r.x)&&num(r.y)){NOVA.x=r.x;NOVA.y=r.y;}}
    NOVA.auto=(!!E2E_ROOT||!!navigator.webdriver)&&!r;
    NOVA.sig=(SET.nova!==false)+'|'+(SET.novaShow!==false);NOVA.ready=true;
    novaBtnMount();
    novaApply();
    novaWakeInit();
  }catch(e){log.error('nova','could not start',{reason:e?.message??String(e)});}
  /* from now on a change of shown flies */
  NOVA.inited=true;
  /* Nova AI's dock and cards: the kept layout (nothing is drawn until a chip comes) */
  nsInit();
}
addEventListener('focus',novaSync);addEventListener('blur',novaSync);document.addEventListener('visibilitychange',novaSync);
/* back in Nova with Settings > Nova AI open: the wake word's model files may have been put in their folder meanwhile */
addEventListener('focus',()=>{if(PF.el&&PF.cur==='nova')novaWakeRead();});
/* reduced motion turned on: one frame at once, which puts the swarm back on the globe even at rest (no loop then) */
RM.addEventListener('change',()=>{if(RM.matches&&novaVisible()&&NOVA.geo&&!document.hidden)novaTick(performance.now()/1000,0);novaSync();});
addEventListener('pagehide',()=>{if(NOVA.placeT)novaWrite();});

/* ==================== What Nova AI did: the activity list (round 47 A) ====================
   The user, 2026-12-08: picked round 47 A (mockups/round47/a-beside.html). "What Nova AI did" in Nova AI's right-click menu
   (on Nova AI and on NOVA AI) opens a glass panel on the right side of the board, in the cockpit's place and size (the
   user, 2026-12-13: it must not open where Nova AI is; CSS only, no JS placement; beside the cockpit when both are open).
   It slides in from the right with the round's own motion. Per user turn:
   what she heard, her reply (short), each tool call in plain words (ndWords) with its result (done, needs your
   approval with the phrase, failed with the answer's error) and the marks "Nudged to act" (Rust's missed-action
   guard, the 'nudged' event) and "Mic paused" (the 'paused' and 'resumed' notices of Nova out of focus). This talk
   and the last one; Copy puts the shown talk on the clipboard as plain text for a bug report; Clear asks first; Undo
   shows on a move, copy, rename or delete that worked, dashed and "later" (it comes with "Undo that").
   MEMORY ONLY (ND): never written to disk, localStorage, settings or the log, gone when Nova closes; at most two
   talks of ND_TURNS turns each. Events only change ND and mark the row they touched; the open panel patches the
   marked rows once a frame (ndPaint), never per audio chunk. The demo fills it from its scripted talk (ndDemo).
   Logs: opened, copied, cleared, with counts only; never what was heard or said, labels, arguments or errors. */
const ND_TURNS=60,ND_TOOLS=12,ND_HEARD=400,ND_SAID=300,ND_WHY=200,ND_GAP=14;
/* a var (as DR): novaClampAll and novaPlace may run before this block does */
var ND={talks:[],seq:0,demoN:0,el:null,cur:0,raf:0,dirty:new Set(),full:false,head:''};
const ND_IC={
  ok:'<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5.3 4.1 7.4 8 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  fail:'<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2.6 2.6l4.8 4.8M7.4 2.6 2.6 7.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  ask:'<svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 3v2.2l1.3.9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  run:'<svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="1.6" fill="currentColor"/></svg>',
  nudge:'<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5h5M5 2.5 7.5 5 5 7.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sent:'<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5h5M5 2.5 7.5 5 5 7.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pause:'<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M3.4 2.5v5M6.6 2.5v5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  undo:'<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2.5 1.8 4.7 4 6.9M2 4.7h5a3 3 0 0 1 0 6H5.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy:'<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="3.8" y="3.8" width="6.4" height="6.4" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 2.4V2.2A1 1 0 0 0 7 1.4H2.4a1 1 0 0 0-1 1V7a1 1 0 0 0 1 1h.2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
  clear:'<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 3.2h8M4.6 3.2V2h2.8v1.2M3.2 3.2l.5 6.8h4.6l.5-6.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  mem:'<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="5.2" width="8" height="5.4" rx="1.3" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4 5.2V3.8a2 2 0 0 1 4 0v1.4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  x:'<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3 3 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'};
const ND_RS={ok:'Done',sent:'Sent, not confirmed',fail:'Failed',ask:'Needs your approval',run:'Running'};
/* the tools whose success "Undo that" will reverse (shown now as a dashed, inactive "Undo later"): the sidebar's file
   actions (files; only its delete is approved, and the button shows on an approved success) */
const ND_UNDO=new Set(['files']);
/* why a talk ended, in plain words (Rust's end reasons; 'demo' is the demo's script running out) */
const ND_END={bye:'You said goodbye',goodbye:'You said goodbye',stopped:'You ended it',quiet:'Nobody spoke for a while',lost:'The connection dropped',
  limit:"Today's free use ran out",refused:'Google refused the key',mic:'The microphone stopped',speaker:'The speaker stopped',failed:'Nova AI could not go on',demo:'The demo talk ended'};
const ndKey=()=>IN_TAURI?'a'+NOVA.sess:'d'+ND.demoN;
const ndClock=(ms,sec)=>{const d=new Date(ms),p=n=>String(n).padStart(2,'0');return p(d.getHours())+':'+p(d.getMinutes())+(sec?':'+p(d.getSeconds()):'');};
const ndCut=(s,n)=>{s=String(s??'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1).trimEnd()+'…':s;};
const ndJoin=(a,b)=>[a,b].filter(Boolean).join(' ');
const ndDur=ms=>{const s=Math.max(1,Math.round(ms/1000)),m=Math.floor(s/60);return m?`${m} min ${s%60} s`:`${s} s`;};
const ndTurns=T=>T?T.items.filter(x=>!x.ev):[];
/* the talk of the running session (key): a new key starts one, and the one before becomes the last talk */
function ndTalk(key){
  let T=ND.talks[0];
  if(T&&T.key===key)return T;
  if(T&&T.live)ndEndOf(T,'');
  T={key,start:Date.now(),end:null,live:true,items:[]};
  ND.talks.unshift(T);ND.talks.length=Math.min(ND.talks.length,2);ND.cur=0;ndFull();
  return T;
}
function ndLastTurn(T){for(let i=T.items.length-1;i>=0;i--)if(!T.items[i].ev)return T.items[i];return null;}
function ndNewTurn(T){
  const u={id:++ND.seq,t:Date.now(),hd:'',hp:'',hdone:false,sd:'',sp:'',tools:[],nudge:false};T.items.push(u);
  /* the oldest turns go (with the lines before them) */
  let n=ndTurns(T).length;
  while(n>ND_TURNS){const i=T.items.findIndex(x=>!x.ev);T.items.splice(0,i+1);n--;ndFull();}
  return u;
}
/* what the user said: pieces of one sentence replace each other, a finished sentence stays and the next adds to it.
   turnEnd: the page's own turn rule (words after Nova AI's finished answer, novaEvent); a turn also ends when its words
   were finished and something came since (a reply or a call), or a line (a mic pause) came after it */
function ndHeard(text,done,turnEnd){
  text=String(text??'');if(!text.trim()&&!done)return;
  const T=ndTalk(ndKey());let u=ndLastTurn(T);const last=T.items[T.items.length-1];
  if(!u||turnEnd||(last!==u&&(u.hd||u.hp))||(u.hdone&&(u.sd||u.sp||u.tools.length)))u=ndNewTurn(T);
  if(text.trim())u.hp=ndCut(text,ND_HEARD);
  if(done){u.hd=ndCut(ndJoin(u.hd,u.hp),ND_HEARD);u.hp='';}
  u.hdone=!!done;ndMark(T,u);
}
/* what Nova AI said: one reply's pieces replace each other; a second reply in the turn (after a nudge) adds to it. An
   empty piece (a cut reply) only ends the one going */
function ndSaid(text,done){
  text=String(text??'');
  /* an empty piece with no reply going (no talk or turn yet) makes nothing */
  if(!text.trim()){const T0=ND.talks[0];if(!done||!T0||T0.key!==ndKey()||!ndLastTurn(T0))return;}
  const T=ndTalk(ndKey()),u=ndLastTurn(T)||ndNewTurn(T);
  if(text.trim())u.sp=text;
  if(done){if(u.sp)u.sd=ndCut(ndJoin(u.sd,u.sp),ND_SAID);u.sp='';}
  ndMark(T,u);
}
/* a tool call arrived (Rust's id), and its answer (null: called off) */
function ndTool(m){
  const T=ndTalk(ndKey()),u=ndLastTurn(T)||ndNewTurn(T);if(u.tools.length>=ND_TOOLS)return;
  const w=ndWords(String(m?.name??''),m?.args);
  u.tools.push({call:String(m?.id??''),id:String(m?.name??''),label:w.label,arg:w.arg,st:'run',why:'',undo:false});ndMark(T,u);
}
function ndToolDone(call,r){
  call=String(call);
  for(const T of ND.talks)for(const u of T.items){
    if(u.ev)continue;const x=u.tools.find(y=>y.call===call&&y.st==='run');if(!x)continue;
    if(!r||typeof r!=='object'){x.st='fail';x.why='Called off';}
    else if(r.needs_yes){x.st='ask';x.why='Waiting for your yes';}
    else if(r.needs_approval){x.st='ask';x.why=r.phrase?`Waiting for you to say "${ndCut(r.phrase,ND_WHY)}"`:'Waiting for your approval';}
    else if(r.error!=null){x.st='fail';x.why=ndCut(r.error,ND_WHY)||'It did not work';}
    /* done, but Nova could not see it take effect (novaResult's unverified) */
    else if(r.unverified){x.st='sent';x.why='Nova could not see it take effect';}
    else{x.st='ok';const a=ndAsked(T,x);if(a){a.used=true;x.why='Approved by you';x.undo=ND_UNDO.has(x.id);}}
    ndMark(T,u);return;
  }
}
/* the request this success answered: the latest approval asked for the same action, not used yet */
function ndAsked(T,x){
  for(let i=T.items.length-1;i>=0;i--){const u=T.items[i];if(u.ev)continue;
    for(let j=u.tools.length-1;j>=0;j--){const y=u.tools[j];if(y!==x&&y.id===x.id&&y.label===x.label&&y.st==='ask'&&!y.used)return y;}}
  return null;
}
/* Rust's missed-action guard reminded Nova AI once to act on this turn */
function ndNudged(){const T=ndTalk(ndKey()),u=ndLastTurn(T);if(u){u.nudge=true;ndMark(T,u);}}
/* the talk's microphone paused while Nova was not in front, and listening again (the line gets the paused time) */
function ndPause(on){
  const T=ndTalk(ndKey());
  if(on){const it={id:++ND.seq,ev:'pause',t:Date.now(),text:'Mic paused',why:'Nova was not in front',open:true};T.items.push(it);ndMark(T,it);return;}
  for(let i=T.items.length-1;i>=0;i--){const it=T.items[i];if(it.ev==='pause'&&it.open){it.open=false;it.text='Mic paused for '+ndDur(Date.now()-it.t);ndMark(T,it);return;}}
}
/* the link stopped answering and was resumed (the stall watchdog): the words before it were lost */
function ndLink(){const T=ndTalk(ndKey()),it={id:++ND.seq,ev:'link',t:Date.now(),text:'Reconnected',why:'Google stopped answering; say it again'};T.items.push(it);ndMark(T,it);}
/* the talk ended (reason: Rust's word, or the demo's) */
function ndEnd(reason){const T=ND.talks[0];if(T&&T.live&&T.key===ndKey())ndEndOf(T,reason);}
function ndEndOf(T,reason){
  for(const u of T.items)if(!u.ev)for(const x of u.tools)if(x.st==='run'){x.st='fail';x.why='Called off: the talk ended';}
  for(const it of T.items)if(it.ev==='pause'&&it.open){it.open=false;it.text='Mic paused for '+ndDur(Date.now()-it.t);}
  T.live=false;T.end=Date.now();
  if(reason)T.items.push({id:++ND.seq,ev:'end',t:T.end,text:'Talk ended',why:ND_END[reason]||'It stopped'});
  ndFull();
}
/* the demo's scripted talk (NOVA_DEMO, novaTick): your lines start a turn, Nova AI's are her reply, a step's tool is a
   call with its answer */
function ndDemo(s){
  if(s.w==='You')ndHeard(s.c,true,true);
  else if(s.w==='Nova AI')ndSaid(s.c,true);
  if(s.tool){const id='demo-'+(++ND.seq);ndTool({id,name:s.tool.name,args:s.tool.args});ndToolDone(id,s.tool.r||{ok:true});}
}
/* a tool call in plain words: a label and what it acted on */
const ndItems=v=>{const l=(Array.isArray(v)?v:v!=null?[v]:[]).map(x=>baseName(String(x)));return l.length>3?l.length+' items':l.join(', ');};
function ndWords(name,a){
  a=a&&typeof a==='object'&&!Array.isArray(a)?a:{};const s=v=>v==null?'':ndCut(v,80);
  switch(name){
    case 'nova_action':{const it=KEYS.flatMap(g=>g.items).find(x=>x.id===a.id);const w=Array.isArray(a.window)?a.window.join(', '):'';
      return{label:it?it.d:'Nova action',arg:s(w||(a.n!=null?a.n:a.direction||a.option||''))};}
    case 'list_windows':return{label:'List the windows',arg:''};
    case 'list_projects':return{label:'List the projects',arg:''};
    case 'recent_sessions':return{label:'Recent Claude sessions',arg:s(a.project)};
    case 'open_claude':return{label:'Open Claude',arg:s(a.project)+(a.instructions?', with a request':'')};
    case 'open_terminal':return{label:'Open terminal',arg:s(a.project)};
    case 'resume_claude':return{label:'Resume Claude',arg:s([a.project,Array.isArray(a.which)?a.which.join(', '):'',a.count?a.count+' newest':''].filter(Boolean).join(', '))};
    case 'send_to_claude':return{label:'Send to Claude',arg:s(a.target)};
    case 'claude_status':return{label:'Claude status',arg:''};
    case 'search_files':{const k=novaStr(a.kind).toLowerCase();
      return k==='text'||(!k&&!novaStr(a.query)&&novaStr(a.text))?{label:'Search in files',arg:s(a.query||a.text)}:{label:k==='folder'?'Find folders':'Find files',arg:s(a.query)};}
    case 'open_file':return{label:'Open file',arg:s(a.path_or_name)};
    case 'project_status':return{label:'Project status',arg:s(a.project)};
    /* the sidebar's file actions, each in its own words (one tool, files, since 2026-12-10) */
    case 'files':{const its=a.items??a.item,to=a.to??a.parent,nm=a.name??a.new_name;
      switch(novaStr(a.action).toLowerCase().replace(/[\s-]+/g,'_')){
        case 'move':return{label:'Move to '+(to?baseName(String(to)):'a folder'),arg:ndItems(its)};
        case 'copy':return{label:'Copy to '+(to?baseName(String(to)):'a folder'),arg:ndItems(its)};
        case 'rename':{const it=[its].flat()[0];return{label:'Rename',arg:s(it!=null&&nm!=null?baseName(String(it))+' to '+nm:it)};}
        case 'new_folder':return{label:'New folder',arg:s(nm)};
        case 'delete':return{label:'Delete to Recycle Bin',arg:ndItems(its)};}
      return{label:'Files',arg:ndItems(its)};}
    case 'close_panel':return{label:'Close',arg:s(NOVA_PANELS[a.what]?.name||a.what)};
    case 'nova_settings':{const k=Object.keys(a);return{label:k.length?'Change Nova AI':"Read Nova AI's settings",arg:k.join(', ')};}
    case 'nova_usage':return{label:"Today's Gemini use",arg:''};
    case 'ship':return{label:{run:'Ship: commit',push:'Ship: push',hand:'Ship: hand to Claude'}[String(a.action??'').toLowerCase()]||'Ship: status',arg:s(a.project)};
    case 'scripts':return{label:{run:'Scripts: run',stop:'Scripts: stop',running:'Scripts: running',preview:'Scripts: preview'}[String(a.action??'').toLowerCase()]||'Scripts: list',arg:s([a.project,a.script].filter(Boolean).join(', '))};
    case 'media':{const w=Array.isArray(a.window)?a.window.join(', '):a.window;
      return{label:'Media: '+(novaStr(a.action).toLowerCase()||'play'),arg:s(w||a.to||(a.rate!=null?a.rate+'x':''))};}
    /* Nova AI's cards: the kind's own words for what its args did ("Pad: added 2"), else "Showed the pad" */
    case 'show':{const k=novaStr(a.kind),def=k&&Object.hasOwn(NS_KINDS,k)?NS_KINDS[k]:null;if(!def)return{label:'Show a card',arg:s(k)};
      let x={};try{x=typeof a.args==='string'&&a.args.trim()?JSON.parse(a.args):a.args&&typeof a.args==='object'?a.args:{};}catch{x={};}
      const has=x&&typeof x==='object'&&!Array.isArray(x)&&Object.values(x).some(v=>v!=null);let w='';
      if(has)try{w=String(def.nd?.(x)??'');}catch{w='';}
      return{label:w?ndCut(w,80):'Showed the '+nsTitle(def).toLowerCase(),arg:''};}
    case 'see_app':return{label:'Look at Nova',arg:s(a.where)};
    /* Nova AI's memory (part 7695): What Nova AI did is memory only */
    case 'recall':return{label:'Check my notes',arg:s(a.query)};
    case 'remember':return{label:a.section?'Change the profile':'Save a note',arg:s(a.section||a.title||a.text)};
    case 'forget':return{label:'Forget a note',arg:s(a.id||a.query)};
    case 'use_app':return{label:{press:'Press',type:'Type into',pick:'Pick in',toggle:'Switch',scroll:'Scroll',menu:'Right-click'}[String(a.action??'').toLowerCase()]||'Use Nova',
      arg:s([a.name||a.ref,a.where?'in '+a.where:''].filter(Boolean).join(' ')+(a.text!=null&&a.text!==''?': '+a.text:a.option?': '+a.option:a.on!=null?(a.on===true||a.on==='true'?': on':': off'):
        a.item!=null&&a.item!==''?': '+[a.item].flat().join(' > '):''))};
    /* the map's calls under the entry's own label; its main argument (main, else the first required one) or details */
    case 'nova_tool':{const k=typeof a.tool==='string'?a.tool.trim():'',e=Object.hasOwn(NOVA_MAP,k)?NOVA_MAP[k]:null;
      if(novaBool(a.details)===true)return{label:e?.nd||'Nova tool',arg:'details'};
      let x={};try{x=typeof a.args==='string'?JSON.parse(a.args):a.args;}catch{}
      const m=e?.main||e?.decl?.parameters?.required?.[0],v=m&&x&&typeof x==='object'?x[m]:null;
      return{label:e?.nd||'Nova tool',arg:s(v!=null&&v!==''?[v].flat().join(', '):e?'':k)};}
  }
  return{label:ndCut(String(name||'tool').replace(/_/g,' '),60),arg:''};
}
/* ---- the panel ---- */
const ND_NUDGE=`<span class="rs nudge" data-tip="She answered without acting; Nova reminded her once to call the tool">${ND_IC.nudge}Nudged to act</span>`;
const ND_UNDO_BTN=`<button class="undo" aria-disabled="true" tabindex="-1" data-tip="Undo comes with &quot;Undo that&quot; (on the roadmap). Shown here so you can see where it goes">${ND_IC.undo}Undo <em>later</em></button>`;
const ndChip=(st,txt)=>`<span class="rs ${st}">${ND_IC[st]||''}${esc(txt??ND_RS[st])}</span>`;
function ndRow(i,anim){
  const cls=anim?' new':'';
  if(i.ev)return `<div class="nd-ev${cls}" data-nd="${i.id}">${i.ev==='pause'?ndChip('pause',i.text):`<span>${esc(i.text)}</span>`}<span>${esc(i.why)}</span><time>${ndClock(i.t,true)}</time></div>`;
  const heard=ndJoin(i.hd,i.hp),said=ndCut(ndJoin(i.sd,i.sp),ND_SAID);
  const tools=i.tools.map(x=>`<div class="nd-tool ${x.st}"><span class="ic">${ND_IC[x.st]}</span><span class="nm" dir="auto">${esc(x.label)}${x.arg?`<span>: ${esc(x.arg)}</span>`:''}</span>${ndChip(x.st)}`+
    ((x.why||x.undo)?`<span class="ex"><span class="why ${x.st==='fail'?'':x.st}" dir="auto">${esc(x.why||'')}</span>${x.undo?ND_UNDO_BTN:''}</span>`:'')+'</div>').join('');
  return `<article class="nd-turn${cls}" data-nd="${i.id}"><div class="tm"><time>${ndClock(i.t,true)}</time>${i.nudge?ND_NUDGE:''}</div>`+
    (heard?`<div class="nd-you" dir="auto"><b dir="ltr">YOU</b><span class="q">${esc(heard)}</span></div>`:'')+
    (tools?`<div class="nd-tools">${tools}</div>`:'<div class="nd-no">No action, just talk</div>')+
    (said?`<div class="nd-say" dir="auto"><b dir="ltr">NOVA</b>${esc(said)}</div>`:'')+'</article>';
}
/* the menu item's hint: this talk's turns */
function ndSub(){const n=ndTurns(ND.talks[0]).length;return n?n+(n===1?' turn':' turns'):'';}
function ndOpen(){
  if(ND.el){ND.el.focus({preventScroll:true});return;}
  const host=document.getElementById('surface');if(!host)return;
  const p=document.createElement('aside');p.className='nd pre';p.tabIndex=-1;p.setAttribute('role','dialog');p.setAttribute('aria-label','What Nova AI did');
  p.innerHTML=`<div class="nd-h"><h2>What Nova AI did</h2><button class="x" aria-label="Close" data-tip="Close (Esc)" data-nd-a="x">${ND_IC.x}</button></div>`+
    '<div class="nd-sw"><div class="nd-seg" role="tablist" aria-label="Talk"></div><span class="nd-sum"></span></div>'+
    '<div class="nd-b" tabindex="0" aria-label="Turns"></div>'+
    `<div class="nd-f"><span class="mem">${ND_IC.mem}Kept in memory only: never written to disk or the log, and gone when Nova closes.</span>`+
    '<span class="confirm">Clear both talks? <button class="mini warn" data-nd-a="yes">Clear</button><button class="mini" data-nd-a="no">Keep</button></span>'+
    `<span class="acts"><button class="mini" data-nd-a="copy">${ND_IC.copy}<span class="lbl">Copy this talk</span></button><button class="mini nd-line" data-nd-a="clear">${ND_IC.clear}<span class="lbl">Clear</span></button></span></div>`;
  p.addEventListener('click',ndClick);
  /* keys: app.escape */
  p.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey){e.preventDefault();e.stopPropagation();ndClose();}});
  host.appendChild(p);ND.el=p;ND.cur=0;ND.head='';
  ndDraw(true);
  /* slides out of Nova AI (or drops from NOVA AI): the mockup's 220 ms fade and 320 ms move, strong ease-out */
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(ND.el===p)p.classList.remove('pre');}));
  /* the keys come with it (Esc closes it), without a focus ring on the panel itself */
  p.focus({preventScroll:true});
  log.info('nova','activity opened',{turns:ndTurns(ND.talks[0]).length,talks:ND.talks.length});
}
function ndClose(){
  const p=ND.el;if(!p)return;
  ND.el=null;cancelAnimationFrame(ND.raf);ND.raf=0;ND.dirty.clear();ND.full=false;
  if(p.contains(document.activeElement))document.activeElement.blur();
  p.style.pointerEvents='none';p.classList.add('pre');setTimeout(()=>p.remove(),340);
}
/* a row changed: the open panel patches it in the next frame (only the shown talk's rows) */
function ndMark(T,it){if(!ND.el||ND.talks[ND.cur]!==T)return;ND.dirty.add(it.id);ndSoon();}
function ndFull(){if(!ND.el)return;ND.full=true;ndSoon();}
function ndSoon(){if(ND.el&&!ND.raf)ND.raf=requestAnimationFrame(ndPaint);}
function ndPaint(){
  ND.raf=0;const p=ND.el;if(!p)return;
  if(ND.full){ndDraw(false);return;}
  const T=ND.talks[ND.cur],list=p.querySelector('.nd-b');if(!T){ndDraw(false);return;}
  if(list.querySelector('.nd-empty'))list.textContent='';
  /* new rows keep the list at its end when it was there */
  const stick=list.scrollTop+list.clientHeight>=list.scrollHeight-24;
  for(const i of T.items){
    if(!ND.dirty.has(i.id))continue;
    const old=list.querySelector(`[data-nd="${i.id}"]`);
    if(old)old.outerHTML=ndRow(i,false);else list.insertAdjacentHTML('beforeend',ndRow(i,true));
  }
  ND.dirty.clear();ndHead();
  if(stick&&ND.cur===0)list.scrollTop=list.scrollHeight;
}
/* the whole shown talk (on open with the rows' entrance, a switch, a new talk, Clear) */
function ndDraw(anim){
  const p=ND.el;if(!p)return;
  ND.dirty.clear();ND.full=false;if(ND.cur>=ND.talks.length)ND.cur=0;
  const T=ND.talks[ND.cur],list=p.querySelector('.nd-b');
  ndHead();
  if(!T||!T.items.length){list.innerHTML='<div class="nd-empty"><div><b>Nothing here yet</b>What Nova AI hears and does in a talk shows here.</div></div>';return;}
  list.innerHTML=T.items.map(i=>ndRow(i,anim)).join('');
  if(anim){const rows=list.children;for(let x=0;x<rows.length;x++)rows[x].style.animationDelay=Math.min(x,6)*35+'ms';}
  list.scrollTop=ND.cur===0?list.scrollHeight:0;
}
/* the talk switch and the summary; written only when they change */
function ndHead(){
  const p=ND.el;if(!p)return;
  const T=ND.talks[ND.cur],turns=ndTurns(T),tl=turns.flatMap(u=>u.tools),fail=tl.filter(x=>x.st==='fail').length,ask=tl.filter(x=>x.st==='ask').length;
  const seg=ND.talks.map((t,i)=>`<button role="tab" aria-selected="${i===ND.cur}" data-nd-t="${i}">${t.live?'<span class="live" data-tip="Still on"></span>':''}${i?'Last talk':'This talk'} <span class="n">${ndClock(t.start)}</span></button>`).join('');
  const sum=T&&T.items.length?`${turns.length} turn${turns.length===1?'':'s'}${fail?`, <b>${fail} failed</b>`:''}${ask?`, <i>${ask} asked approval</i>`:''}`:'';
  const empty=!T||!T.items.length,sig=seg+'|'+sum+'|'+empty;if(sig===ND.head)return;ND.head=sig;
  p.querySelector('.nd-seg').innerHTML=seg;p.querySelector('.nd-sum').innerHTML=sum;
  const acts=p.querySelector('.acts');if(!p.querySelector('.confirm.on'))acts.style.display=empty?'none':'';
}
function ndClick(e){
  const tb=e.target.closest('[data-nd-t]');
  if(tb){ND.cur=+tb.dataset.ndT;ndConfirm(false);ndDraw(false);return;}
  const b=e.target.closest('[data-nd-a]'),a=b?.dataset.ndA;
  if(a==='x')ndClose();
  else if(a==='copy')ndCopy(b);
  else if(a==='clear')ndConfirm(true);
  else if(a==='no')ndConfirm(false);
  else if(a==='yes'){ndConfirm(false);ndClear();}
}
/* Clear asks first, in the panel's foot */
function ndConfirm(on){
  const p=ND.el;if(!p)return;
  p.querySelector('.confirm').classList.toggle('on',on);
  const T=ND.talks[ND.cur];p.querySelector('.acts').style.display=on||!T||!T.items.length?'none':'';
  if(on)p.querySelector('[data-nd-a=no]').focus({preventScroll:true});
}
/* both talks go; a talk still on keeps going, empty */
function ndClear(){
  const n=ND.talks.length;
  ND.talks=ND.talks.filter(t=>t.live);for(const t of ND.talks)t.items=[];
  ND.cur=0;ND.head='';ndDraw(false);
  log.info('nova','activity cleared',{talks:n});
}
/* plain text for a bug report: heard, each tool with its result (and the tool's id, for the developer), said */
function ndText(T,i){
  const L=[`Nova AI, ${i?'last talk':'this talk'} (started ${ndClock(T.start)}${T.live?', still on':', ended '+ndClock(T.end||Date.now())})`],pad='          ';
  for(const x of T.items){
    if(x.ev){L.push(`${ndClock(x.t,true)}  [${x.text}: ${x.why}]`);continue;}
    const heard=ndJoin(x.hd,x.hp),said=ndJoin(x.sd,x.sp);
    L.push(`${ndClock(x.t,true)}  Heard: "${heard}"`);
    for(const y of x.tools)L.push(`${pad}${y.label}${y.arg?': '+y.arg:''} (${y.id}) - ${ND_RS[y.st].toLowerCase()}${y.why?': '+y.why:''}`);
    if(!x.tools.length)L.push(pad+'(no action)');
    if(x.nudge)L.push(pad+'[nudged to act]');
    if(said)L.push(`${pad}Said: "${said}"`);
  }
  return L.join('\n');
}
/* Copy: the label blurs into "Copied" and back (a crossfade with a 2px blur, about 1.4 s; the mockup's) */
function ndCopy(btn){
  const T=ND.talks[ND.cur];if(!T)return;
  const done=()=>{
    const l=btn.querySelector('.lbl'),was='Copy this talk';
    btn.classList.add('swap');
    setTimeout(()=>{l.textContent='Copied';btn.classList.remove('swap');btn.classList.add('done');},120);
    clearTimeout(btn._t);btn._t=setTimeout(()=>{btn.classList.add('swap');setTimeout(()=>{l.textContent=was;btn.classList.remove('swap','done');},120);},1500);};
  (navigator.clipboard?navigator.clipboard.writeText(ndText(T,ND.cur)):Promise.reject(new Error('no clipboard')))
    .then(done,()=>toast('Copy was blocked'));
  log.info('nova','activity copied',{turns:ndTurns(T).length});
}

