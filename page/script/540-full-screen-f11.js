/* ---- full screen (F11, the board's right-click menu, the strip's restore button, Nova). The app: the window itself goes
   full screen (Tauri's setFullscreen), so Esc never leaves it; Windows puts the window back as it was, maximized or not,
   on the way out, and winstate.rs saves nothing in between. The top strip slides away and comes back, over the board,
   while the pointer rests at the very top edge. The demo: the browser's full screen of the page, with Esc kept for Helm
   where the browser can do that (keyboard lock). ---- */
const FULL={on:false,busy:false,bar:false,inside:false,inT:0,outT:0,awayT:0};
const FULL_TOP=6,FULL_REST=140,FULL_GRACE=320,FULL_AWAY=2500;
const FULL_IC='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const fullMenuItem=()=>[FULL_IC,FULL.on?'Leave full screen':'Full screen','#98989D',()=>HK_RUN['app.fullscreen'](),hkSub('app.fullscreen')];
/* The strip stays while something of its own is open (the Machine dropdown), while the keys are in it, and for the
   whole of a talk with Nova: the NOVA AI button in it is the only sign that the microphone is on, so it is never
   out of sight while it is red (or about to be). */
const fullTalking=()=>!!NOVA.live||!!NOVA.micOn;
const fullHold=()=>!!MC.drop||!!$('#topbar')?.matches(':focus-within')||fullTalking();
function fullBar(show){
  clearTimeout(FULL.inT);clearTimeout(FULL.outT);FULL.inT=FULL.outT=0;
  if(show&&!FULL.on)return;
  /* held: looked at again in a moment; not during a talk, whose end says so itself (fullTalk) */
  if(!show&&FULL.on&&fullHold()){if(!fullTalking())FULL.outT=setTimeout(fullBar,FULL_GRACE,false);return;}
  if(show===FULL.bar)return;FULL.bar=show;document.documentElement.classList.toggle('fscr-bar',show);
}
/* a talk began or ended (novaOnTalk, novaMic): in full screen the strip comes at once and stays, with its own slide,
   and goes a moment after the talk unless the pointer is on it */
function fullTalk(){
  if(!FULL.on||!$('#topbar'))return;
  if(fullTalking())fullBar(true);
  else if(FULL.bar&&!FULL.inside&&!FULL.outT)FULL.outT=setTimeout(fullBar,FULL_GRACE,false);
}
function fullAt(hit){
  if(hit===FULL.inside)return;FULL.inside=hit;
  if(hit){clearTimeout(FULL.outT);FULL.outT=0;if(!FULL.bar&&!FULL.inT)FULL.inT=setTimeout(fullBar,FULL_REST,true);}
  else{clearTimeout(FULL.inT);FULL.inT=0;if(FULL.bar&&!FULL.outT)FULL.outT=setTimeout(fullBar,FULL_GRACE,false);}
}
/* only while the app is in full screen; it compares numbers until the pointer reaches or leaves the top edge or the strip */
function fullMove(e){
  if(FULL.awayT){clearTimeout(FULL.awayT);FULL.awayT=0;}
  fullAt((e.clientY<=FULL_TOP&&e.buttons===0)||(FULL.bar&&!!e.target.closest?.('#topbar,.mdrop,.tip')));
}
/* The pointer left the page. Still inside the window, within its first pixels, it rests at the top edge: the window's
   own resize strip can lie over them, and the page never sees a pointer there. Above the window (a screen above this
   one) it has gone, and that is no rest at the top edge. From outside the page nothing more is heard, so a strip shown
   this way goes by itself after FULL_AWAY unless the pointer came down onto it. */
function fullLeave(e){
  const top=e.buttons===0&&e.clientY>=0&&e.clientY<=FULL_TOP&&e.clientX>=0&&e.clientX<innerWidth;
  clearTimeout(FULL.awayT);FULL.awayT=top?setTimeout(()=>{FULL.awayT=0;fullAt(false);},FULL_AWAY):0;
  fullAt(top);
}
function fullApply(on){
  on=!!on;if(on===FULL.on)return;FULL.on=on;
  const root=document.documentElement,bar=$('#topbar');
  clearTimeout(FULL.inT);clearTimeout(FULL.outT);clearTimeout(FULL.awayT);FULL.inT=FULL.outT=FULL.awayT=0;FULL.inside=FULL.bar=false;
  root.classList.remove('fscr-bar');root.classList.toggle('fscr',on);
  if(bar){
    /* the strip never drags or maximizes a full screen window (Tauri reads the attribute at each press) */
    if(on)bar.removeAttribute('data-tauri-drag-region');else bar.setAttribute('data-tauri-drag-region','deep');
    const f=on?'addEventListener':'removeEventListener';
    document[f]('pointermove',fullMove,{passive:true});root[f]('mouseleave',fullLeave);
    FRAME.maxSync?.();
    /* entered during a talk: the strip is there from the start */
    if(on)fullTalk();
  }
  if(!IN_TAURI){try{if(on)navigator.keyboard?.lock?.(['Escape'])?.catch?.(()=>{});else navigator.keyboard?.unlock?.();}catch{}}
  if(on)toast('Press F11 to leave full screen',3200);
  log.info('window',on?'full screen on':'full screen off');
}
/* want: true or false, or nothing to switch. One change at a time; the promise ends when the window has changed */
async function fullSet(want){
  if(FULL.busy)return;FULL.busy=true;
  try{
    if(IN_TAURI){
      const win=window.__TAURI__.window.getCurrentWindow(),now=await win.isFullscreen();
      if(want==null)want=!now;
      if(want!==now)await win.setFullscreen(want);
      fullApply(want);
    }else{
      const root=document.documentElement,now=document.fullscreenElement===root;
      if(want==null)want=!now;
      if(want!==now)await(want?root.requestFullscreen():document.exitFullscreen());
      fullApply(document.fullscreenElement===root);
    }
  }catch(e){log.warn('window','full screen failed',{reason:e?.name||'Error'});toast('Full screen is not available here');}
  finally{FULL.busy=false;}
}
/* the demo: the browser can leave full screen by itself (its own Esc, a tab switch) */
document.addEventListener('fullscreenchange',()=>{if(!IN_TAURI)fullApply(document.fullscreenElement===document.documentElement);});
/* keys: app.fullscreen
   F11, anywhere: terminals, fields and open sheets included, so a program inside a terminal never gets F11. Not while a
   shortcut is being recorded in Settings, where the key belongs to the recorder (which refuses it as taken). */
function fullKey(e){
  if(e.key!=='F11'||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||(PF.el&&PF.rec))return false;
  e.preventDefault();e.stopPropagation();if(!e.repeat)HK_RUN['app.fullscreen']();return true;
}
function buildTopbar(){
  const bar=document.createElement('div');bar.className='topbar';bar.id='topbar';
  /* "deep": the whole strip drags the window except the buttons (Tauri skips clickable elements) */
  bar.setAttribute('data-tauri-drag-region','deep');
  bar.innerHTML=`<span class="tb-brand" id="tb-brand" data-tauri-drag-region="false"><canvas class="tb-icon" id="tb-icon" aria-hidden="true"></canvas><span class="tb-name">Helm</span></span><span class="tb-adm" id="tb-admin" hidden>ADMIN</span><span class="tb-sep" aria-hidden="true"></span>`+
    `<button class="tb-btn" id="tb-set" aria-label="Settings" aria-keyshortcuts="Control+Comma" aria-haspopup="dialog" aria-expanded="false" data-key="app.settings" data-tip="Settings" data-kbd="Ctrl+,">${PF_IC.gear}</button>`+
    `<button class="tb-btn" id="tb-keys" aria-label="Keyboard shortcuts" aria-keyshortcuts="Control+Slash" aria-haspopup="dialog" aria-expanded="false" data-key="app.shortcuts" data-tip="Keyboard shortcuts" data-kbd="Ctrl+/">${PF_IC.keys}</button>`+
    `<button class="tb-btn ccbtn" id="tb-cc" aria-label="Control center" aria-keyshortcuts="Control+Shift+M" aria-haspopup="dialog" aria-expanded="false" data-key="app.control" data-tip="Control center" data-kbd="Ctrl+Shift+M"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="M12 13l4-4.5"/><circle cx="12" cy="13" r="1.2" fill="currentColor"/></svg><span class="cc-badge"></span></button>`+
    /* round 43 A: NOVA AI in the middle (novaBtnMount binds it; hidden while Nova is off); its tip shows nova.talk's
       keys now (hkHint keeps them current after a change) */
    `<button id="nova-ai" aria-pressed="false" aria-label="NOVA AI: talk to Nova" data-key="nova.talk" data-tip="Talk to Nova" data-kbd="${esc(hkSub('nova.talk'))}"><i aria-hidden="true"></i><span>NOVA AI</span></button><div class="tb-ctl">`+
    `<button id="tb-min" tabindex="-1" title="Minimize" aria-label="Minimize">${FRAME_ICONS.min}</button>`+
    `<button id="tb-max" tabindex="-1" title="Maximize" aria-label="Maximize">${FRAME_ICONS.max}</button>`+
    `<button id="tb-close" class="x" tabindex="-1" title="Close" aria-label="Close">${FRAME_ICONS.close}</button></div>`;
  document.body.appendChild(bar);hkHints(bar);
  const win=window.__TAURI__.window.getCurrentWindow();
  const act=(what,fn)=>()=>fn().catch(e=>log.error('window',what+' failed',{reason:e?.message??String(e)}));
  /* like Windows' own caption buttons, a click leaves the keyboard focus where it was (the terminal) */
  for(const b of bar.querySelectorAll('button'))b.addEventListener('mousedown',e=>e.preventDefault());
  bar.querySelector('#tb-min').onclick=act('minimize',()=>win.minimize());
  /* in full screen the button leaves it (the window then is as it was before, maximized or not) */
  bar.querySelector('#tb-max').onclick=act('maximize',()=>FULL.on?fullSet(false):win.toggleMaximize());
  bar.querySelector('#tb-close').onclick=act('close',()=>win.close());
  bar.querySelector('#tb-set').onclick=()=>togglePrefs('settings');
  bar.querySelector('#tb-keys').onclick=()=>togglePrefs('keys');
  bar.querySelector('#tb-cc').onclick=()=>ccToggle();
  capBind(bar.querySelector('#tb-brand'));
  tbIcon();watchDpr();
  /* their tooltip with the key: after 500 ms the first time, at once while moving from one to the other, and at once on keyboard focus */
  const tip=document.createElement('div');tip.className='tip';tip.setAttribute('aria-hidden','true');document.body.appendChild(tip);
  let tt=0,warm=-1e9;
  for(const b of bar.querySelectorAll('.tb-btn,#nova-ai')){
    const show=()=>{const r=b.getBoundingClientRect();tip.innerHTML=esc(b.dataset.tip)+b.dataset.kbd.split('+').map(k=>'<kbd>'+esc(k)+'</kbd>').join('');
      tip.style.left=r.left+'px';tip.style.top=(r.bottom+6)+'px';tip.classList.add('on');};
    b.addEventListener('pointerenter',()=>{clearTimeout(tt);if(performance.now()-warm<400)show();else tt=setTimeout(show,500);});
    b.addEventListener('pointerleave',()=>{clearTimeout(tt);warm=performance.now();tip.classList.remove('on');});
    b.addEventListener('pointerdown',()=>{clearTimeout(tt);tip.classList.remove('on');});
    b.addEventListener('focus',()=>{if(b.matches(':focus-visible')){clearTimeout(tt);show();}});
    b.addEventListener('blur',()=>{clearTimeout(tt);tip.classList.remove('on');});
  }
  /* maximize or restore icon, kept in step with the window (button, double-click, Win+Up, snapping) */
  const mx=bar.querySelector('#tb-max');
  const sync=()=>win.isMaximized().then(m=>{const st=FULL.on?'full':String(m);if(mx.dataset.max===st)return;mx.dataset.max=st;
    mx.innerHTML=FULL.on||m?FRAME_ICONS.restore:FRAME_ICONS.max;mx.title=FULL.on?'Leave full screen (F11)':m?'Restore':'Maximize';mx.setAttribute('aria-label',mx.title);}).catch(()=>{});
  FRAME.maxSync=sync;
  /* the window is asked, so the page follows a full screen it did not start itself (the page loaded again in it) */
  const fsync=()=>win.isFullscreen().then(f=>{if(!FULL.busy)fullApply(f);}).catch(()=>{});
  let t=0;sync();fsync();win.onResized(()=>{clearTimeout(t);t=setTimeout(()=>{sync();fsync();},60);}).catch(e=>log.warn('window','resize events unavailable',{reason:e?.message??String(e)}));
}
/* the ADMIN badge in the strip: Helm itself runs elevated (Start as administrator) */
function frameAdmin(){const b=$('#tb-admin');if(b)b.hidden=ADMIN.mode!=='elevated';}
/* Reduce effects turns Mica off as well as the blur (a solid backdrop); turning it back off restores Mica.
   Calls run one after another, so quick toggles end in the last state asked for. */
function frameEffects(){
  FRAME.chain=FRAME.chain.then(async()=>{const want=SET.lite?'none':'mica';if(FRAME.fx===want)return;
    const win=window.__TAURI__.window.getCurrentWindow(),t0=performance.now();
    try{if(want==='mica')await win.setEffects({effects:['mica']});else await win.clearEffects();
      FRAME.fx=want;document.documentElement.dataset.backdrop=want;log.info('window','backdrop '+want,{ms:Math.round(performance.now()-t0)});}
    catch(e){log.error('window','backdrop failed',{effect:want,reason:e?.message??String(e)});}});
  return FRAME.chain;
}
/* closing Helm (the strip's close, Alt+F4, the taskbar, any other close request): unsaved files get
   the save prompt first, as when closing a file window. Cancel (or a failed save) keeps Helm open;
   otherwise Tauri destroys the window, which does not ask again, and the kill-on-close job ends
   every process Helm started. Each request is acknowledged to Rust at once (close_ack, with the
   unsaved paths): if the page cannot answer (stuck or crashed), Rust closes Helm on the next request
   after 3 s (closing.rs). While a prompt or another dialog is up, a request only brings Helm to the
   front; three deliberate requests while it is up close Helm anyway (a save that never finishes cannot
   trap it): a request counts only 1 s or more after the last one counted, and all three within 5 s, so a
   held Alt+F4 or a triple click counts once. */
