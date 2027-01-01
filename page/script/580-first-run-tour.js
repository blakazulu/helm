/* ==================== first-run tour ====================
   The user's pick (mockups/onboarding/a-spotlight-tour.html, variant A): six steps over the real page, a cutout round
   the part being shown, skippable at any step (Skip, Esc), replayed from Settings > About and logs. Started from the first run's setup
   (part 597, Show me around); in the demo shown once, only to a user with no saved layout and no flag (an update never shows it to someone already using Nova), never in the end-to-end
   sandbox or a browser under automation (tests call onbStart(true)). Targets are real elements, and a step whose
   target is not on screen (a folded sidebar) shows its card in the middle. Logs carry step numbers only.
   The Nova AI step (round 36 C, mockups/round36/c-setup-inside.html) spotlights Nova AI's sphere with a round cutout (round:
   the share of its box) and its card to the left (else the right); the card takes the user's Google AI key right there
   (onbNovaSave). The tour shows Nova AI for it (novaHold: hidden under automation, or switched off on the board) and puts
   that back at the end. The same card alone is the one-time card for users who took the tour before Nova AI
   (novaIntroMaybe, below boot). */
const ONB_KEY='canvas-terminal-onboarded';
/* someone already using Nova (the tour's own test for "not a new user"): the tour taken, or a saved layout, also from
   before the tour existed. ONB_OLD is that test read in boot, before the first window saves a layout */
const onbOldUser=()=>!!(store.get(ONB_KEY)||store.get('canvas-terminal-layout'));
let ONB_OLD=false;
const ONB_NOVA={t:['#nova'],round:.62,side:'left',wide:true,later:true,nova:true,n:'Nova AI',h:'Meet Nova AI, your voice assistant',
  p:'Talk to Nova: what needs you, open Claude for a project with instructions, find files, check GitHub. Click Nova AI to talk to it.',art:()=>onbNovaArt()};
const ONB_STEPS=[
 {t:['#surface'],pad:0,side:'center',n:'Welcome to Nova',h:'Your terminals live on a board',p:'Windows float freely. Drag them, resize them, put them side by side. Link two windows and a line flows between them.'},
 {t:['#new-btn','#rail-new'],pad:6,side:'right',n:'Claude windows',h:'Claude tells you what it needs',p:'Press + to open a terminal, or right-click the board or a folder and pick Claude. Each Claude window shows live status, and when it asks a question you answer with one click.'},
 {t:['#tb-cc','#cc-btn','#rail-cc'],pad:6,side:'below',n:'Control center',h:'Your PC, your phone, your tasks',p:'Open it here, or press Ctrl+Shift+M.',
  art:'<div class="onb-grid"><div class="onb-tile"><b>Machine</b>CPU, GPU, memory</div><div class="onb-tile"><b>Android</b>Your phone, apps, logs</div><div class="onb-tile"><b>Scheduled jobs</b>Tasks that run for you</div><div class="onb-tile"><b>Watches</b>Get told when output changes</div></div>'},
 {t:null,side:'center',n:'Previews',h:'Mockups and phone, live',p:'Save an HTML mockup in your project\'s mockups folder and it opens in a preview window. Switch to Phone to see it at phone size, or to Server for your dev server.',
  art:'<div class="onb-pv"><div class="onb-strip"><span class="on">Mockups</span><span>Phone</span><span>Server</span></div><div class="onb-pvb"><div class="onb-mock"><i class="h"></i><i></i><i style="width:70%"></i></div><div class="onb-phone"><i class="h"></i><i></i></div></div></div>'},
 ONB_NOVA,
 {t:null,side:'center',n:'You are ready',h:'That is all you need',p:'Press + to open your first terminal. You can replay this tour any time from Settings > About and logs.'}];
let ONB=null;
/* intro: the one-time Nova AI card instead of the tour (only the Nova AI step, no pips, Back, Skip or Next) */
function onbStart(force,intro){
  if(ONB||(dialogOpen&&!force))return;
  /* it points at things on the board: a race that is up goes on hold first */
  drHold('tour');
  const steps=intro?[ONB_NOVA]:ONB_STEPS;
  ONB={i:0,back:document.activeElement,steps,intro:!!intro,held:false};
  const el=document.createElement('div');el.className='onb now'+(intro?' intro':'');el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label',intro?'Meet Nova AI':'Welcome to Nova');
  el.innerHTML=`<div class="onb-hole none"></div><div class="onb-card"><div class="onb-n"></div><h3></h3><p></p><div class="onb-art"></div>`+
    `<div class="onb-foot"><div class="onb-pips">${intro?'':steps.map(()=>'<i></i>').join('')}</div><button class="skip" data-o="skip">Skip tour</button><button data-o="back">Back</button><button data-o="later">Later</button><button class="pri" data-o="next">Next</button></div></div>`;
  ONB.el=el;document.body.appendChild(el);
  el.addEventListener('click',e=>{
    /* the AI Studio link: in the app through the same path as Settings (the system browser), never in Nova's page */
    if(e.target.closest('a[data-o=studio]')){if(IN_TAURI){e.preventDefault();desktop.nova.openLink(NOVA_AISTUDIO).catch(er=>toast('Could not open: '+er.message));}return;}
    const b=e.target.closest('button[data-o]');if(!b)return;const o=b.dataset.o;
    if(o==='skip')onbEnd('skipped');else if(o==='back')onbGo(ONB.i-1);else if(o==='nova-save'){if(e.isTrusted)onbNovaSave();}
    else if(o==='later'&&ONB.intro)onbEnd(ONB.saved?'done':'later');else onbGo(ONB.i+1);});
  el.addEventListener('auxclick',e=>{if(IN_TAURI&&e.target.closest('a[data-o=studio]'))e.preventDefault();});
  /* keys: app.tour app.escape */
  ONB.key=e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onbEnd('skipped');return;}
    if(e.key==='Tab'){const bs=[...el.querySelectorAll('.onb-card button,.onb-card input,.onb-card a[href]')].filter(b=>b.offsetParent);if(!bs.length)return;
      const at=bs.indexOf(document.activeElement),n=e.shiftKey?(at<=0?bs.length-1:at-1):(at+1)%bs.length;e.preventDefault();e.stopPropagation();bs[n].focus();return;}
    /* the key field types as any field does (arrows move the caret, Ctrl+V pastes, Enter saves); its keys go no further */
    if(el.contains(e.target)&&e.target.matches?.('[data-onb-key]')){e.stopPropagation();if(e.key==='Enter'){e.preventDefault();if(e.isTrusted)onbNovaSave();}return;}
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();if(!ONB.intro)onbGo(ONB.i+(e.key==='ArrowRight'?1:-1));return;}
    /* nothing else reaches the page behind (a terminal must not get keys typed during the tour) */
    if(!el.contains(e.target)||!(e.key==='Enter'||e.key===' ')){e.stopPropagation();e.preventDefault();}
  };
  /* again a frame later: Nova AI is put back inside the resized board by then */
  ONB.rsz=()=>{onbPlace();requestAnimationFrame(onbPlace);};
  document.addEventListener('keydown',ONB.key,true);addEventListener('resize',ONB.rsz);
  if(intro)log.info('nova','intro card shown');else log.info('onboarding','shown');
  onbGo(0,true);
  requestAnimationFrame(()=>requestAnimationFrame(()=>ONB?.el.classList.remove('now')));
}
function onbTarget(s){
  for(const q of s.t||[]){const e=document.querySelector(q);if(!e)continue;const r=e.getBoundingClientRect();if(r.width<=4||r.height<=4)continue;
    /* in the sidebar, only what its width shows: hidden or folded to the rail, the open sidebar's buttons keep their
       boxes, out of sight, and are no target */
    const sr=e.closest('#side')?.getBoundingClientRect();if(sr&&(r.left<sr.left-1||r.right>sr.right+1))continue;
    return r;}
  return null;
}
function onbGo(k,first){
  if(!ONB)return;
  const S=ONB.steps;
  if(k>=S.length){onbEnd('done');return;}
  k=Math.max(0,k);ONB.i=k;const s=S[k],el=ONB.el,last=k===S.length-1,intro=ONB.intro,btn=o=>el.querySelector(`[data-o=${o}]`);
  /* the Nova AI step shows Nova AI (until the tour ends); having seen it, the one-time card never comes */
  if(s.nova&&!ONB.held){ONB.held=true;novaHold(true);if(!intro)store.set(NOVA_INTRO_KEY,1);}
  el.querySelector('.onb-n').textContent=s.n;el.querySelector('h3').textContent=s.h;el.querySelector('p').textContent=s.p;
  el.querySelector('.onb-art').innerHTML=typeof s.art==='function'?s.art():s.art||'';
  el.querySelector('.onb-card').classList.toggle('wide',!!s.wide);
  [...el.querySelectorAll('.onb-pips i')].forEach((d,j)=>d.classList.toggle('on',j===k));
  btn('back').style.visibility=k?'visible':'hidden';btn('back').style.display=s.later||intro?'none':'';
  btn('later').style.display=s.later?'':'none';btn('later').textContent='Later';btn('later').classList.remove('pri');
  btn('next').textContent=last?'Start using Nova':'Next';btn('next').style.display=intro?'none':'';
  btn('skip').style.display=last||intro?'none':'';
  /* a step that points at something in the sidebar (the + button) and finds nothing to point at because the sidebar
     is hidden brings it back, as it was; the hole is placed again when it has arrived (sideSettled) */
  if(sideGone()&&!onbTarget(s)&&(s.t||[]).some(q=>document.querySelector(q)?.closest('#side')))setHidden(false);
  onbPlace();
  if(first||!el.contains(document.activeElement)||document.activeElement.offsetParent===null)(intro?el.querySelector('[data-onb-key]')||btn('later'):btn('next')).focus({preventScroll:true});
  if(!first)log.debug('onboarding','step',{step:k+1});
}
function onbPlace(){
  if(!ONB)return;
  const s=ONB.steps[ONB.i],hole=ONB.el.querySelector('.onb-hole'),card=ONB.el.querySelector('.onb-card');
  const W=innerWidth,H=innerHeight,cw=card.offsetWidth,ch=card.offsetHeight,r=onbTarget(s),p=s.pad||0;
  let x,y;
  hole.style.borderRadius=r&&s.round?'50%':'';
  if(!r){hole.classList.add('none');hole.style.left=W/2+'px';hole.style.top=H/2+'px';hole.style.width='0px';hole.style.height='0px';x=(W-cw)/2;y=(H-ch)/2;}
  else if(s.round){
    /* a round cutout on the middle of the target, the card beside it: left when it fits, else right */
    const d=r.width*s.round,cx=r.left+r.width/2,cy=r.top+r.height/2;
    hole.classList.remove('none');hole.style.left=cx-d/2+'px';hole.style.top=cy-d/2+'px';hole.style.width=d+'px';hole.style.height=d+'px';
    x=cx-d/2-cw-24;if(s.side!=='left'||x<12)x=cx+d/2+24;y=cy-ch/2;}
  else{hole.classList.remove('none');hole.style.left=r.left-p+'px';hole.style.top=r.top-p+'px';hole.style.width=r.width+2*p+'px';hole.style.height=r.height+2*p+'px';
    if(s.side==='right'){x=r.right+p+16;y=r.top-p;}else if(s.side==='below'){x=r.left+(r.width-cw)/2;y=r.bottom+p+14;}else{x=r.left+(r.width-cw)/2;y=r.top+(r.height-ch)/2;}}
  card.style.left=clamp(12,x,Math.max(12,W-cw-12))+'px';card.style.top=clamp(12,y,Math.max(12,H-ch-12))+'px';
}
function onbEnd(how){
  if(!ONB)return;
  const o=ONB;ONB=null;document.removeEventListener('keydown',o.key,true);removeEventListener('resize',o.rsz);o.el.remove();
  if(o.held)novaHold(false);
  if(o.intro){store.set(NOVA_INTRO_KEY,1);log.info('nova','intro card '+how);}
  else{store.set(ONB_KEY,1);log.info('onboarding',how,{step:o.i+1});}
  if(front?.term)front.term.focus();else if(o.back?.isConnected)o.back.focus?.({preventScroll:true});
}
async function boot(){
  /* a new user: no flag and no saved layout (read before the first window saves one) */
  ONB_OLD=onbOldUser();
  const onbNew=!ONB_OLD&&!navigator.webdriver;
  const onbLater=()=>{if(!E2E_ROOT&&!navigator.webdriver)setTimeout(()=>{if(IN_TAURI)suMaybe(onbNew);else if(onbNew)onbStart();},1200);};
  /* the Nova desktop app: no install banner, access gate or window options, straight to real mode */
  if(IN_TAURI){
    E2E_ROOT=(await window.__TAURI__.core.invoke('nova_e2e').catch(()=>null))?.root??null;
    desktop=tauriDesktop();
    /* Start as administrator was settled before the window opened; the page only reports it */
    ADMIN.app=await desktop.nova.adminState().catch(e=>{log.error('admin','admin state failed',{reason:e.message});return null;});
    if(ADMIN.app){ADMIN.start=ADMIN.app.start_admin;ADMIN.launched=ADMIN.app.launched_admin;ADMIN.mode=ADMIN.app.elevated?'elevated':'none';
      if(ADMIN.app.elevated)desktop.nova.setTitle('Nova (admin)').catch(e=>log.error('admin','could not set the window title',{reason:e.message||String(e)}));
      if(ADMIN.app.declined)toast('Running without admin');
      else if(ADMIN.app.deelevate_failed)toast('Could not start without admin, so Nova is still running as admin');}
    else ADMIN.mode='none';
    /* Rust reloads the page when WebView2's page process died (lib.rs, page_recovers): say so once */
    if(location.hash==='#recovered'){history.replaceState(null,'',location.pathname+location.search);log.warn('app','page reloaded after its process stopped');
      setTimeout(()=>toast('Nova\'s window stopped working and was reloaded. Its terminals started again; any unsaved edits were lost.',7000),600);}
    frameAdmin();
    phase('boot',{script:Math.round(performance.now()-T0),mode:'tauri',sandbox:!!E2E_ROOT});
    return startReal().then(novaInit).then(onbLater).then(()=>{hkResetNote();setTimeout(()=>novaIntroMaybe(),1500);}).then(upSchedule).catch(realFailed);
  }
  /* anywhere else (a browser, a preview): the demo, with a pointer to the Nova app */
  startDemo();phase('boot',{script:Math.round(performance.now()-T0),mode:'demo'});novaInit();
  const bn=document.createElement('div');bn.className='banner';
  bn.innerHTML=`<span>Demo with sample files. <a href="${NOVA_REPO}" target="_blank" rel="noopener">Get the Nova app</a> for your real shells.</span>`;
  surface.appendChild(bn);
  onbLater();hkResetNote();
}
