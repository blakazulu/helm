/* ==================== Nova AI in the tour and the one-time card (round 36 C) ====================
   The card's body (the two steps, the key field, the disclosure) for the tour's Nova AI step and the one-time card.
   In the app the key goes from the password field to Rust on Save through Settings' own novaAddKey and novaTestKey
   (same checks, same sentences), and the field is emptied at once: the key is never kept, shown or logged. The demo
   has no field: it says keys are added in the Nova app. The one-time card (novaIntroMaybe, 1.5 s after boot) is for
   someone already using Nova when Nova AI came (ONB_OLD: the tour taken or a saved layout, read at boot, so a new user
   who skipped the tour's Nova AI step never gets it): the app only, no key saved, never seen (NOVA_INTRO_KEY), Nova AI not
   switched off, and never under automation unless forced (as the tour). It never covers anything (novaIntroBusy: the
   tour, a dialog such as "Open your last windows?", Settings, Ship, the control center, a menu, a popover, Spotlight,
   the captain's log): then it tries again every NOVA_INTRO_WAIT ms, at most NOVA_INTRO_TRIES times (a minute), and
   gives up for this run. Later, Escape or a key that works set NOVA_INTRO_KEY. Logs: shown, how it ended, the save's
   outcome, gave up. */
const NOVA_INTRO_KEY='canvas-terminal-nova-intro';
function onbNovaArt(){
  const link=`<a href="${NOVA_AISTUDIO}" data-o="studio"${IN_TAURI?'':' target="_blank" rel="noopener"'}>aistudio.google.com/apikey</a>`;
  return `<ol class="onb-steps"><li>Get a free key at ${link}</li><li>${IN_TAURI?'Paste it here.':'Paste it in the Nova app.'} It is kept in Windows Credential Manager.</li></ol>`+
    (IN_TAURI?'<div class="onb-kf"><input type="password" data-onb-key placeholder="Paste your Google AI key" aria-label="Google AI key" spellcheck="false" autocomplete="off"><button data-o="nova-save">Save</button></div><div class="onb-ok" role="status"></div>'
      :'<div class="onb-demo">Keys are added in the Nova app, in Settings &gt; Nova AI keys and usage. This demo has none.</div>')+
    '<div class="onb-disc">Nova AI uses your own free Google AI key. On the free tier Google may use what you say to improve its products.</div>';
}
/* Save in the card: add, then test; a key that works says so and (one-time card) is not asked about again */
async function onbNovaSave(){
  const o=ONB,kf=o?.el.querySelector('[data-onb-key]'),out=o?.el.querySelector('.onb-ok');if(!kf||!out||NOVA.busy)return;
  let key=kf.value;kf.value='';
  const say=(t,c)=>{if(ONB!==o)return;out.textContent=t;out.className='onb-ok'+(c?' '+c:'');onbPlace();};
  NOVA.busy=true;let outcome='not saved';
  try{
    say('Saving...','wait');const r=await novaAddTested('',key,()=>say('Testing...','wait'));key='';
    if(r.ok){outcome='works';o.saved=true;say('Key saved. Click Nova AI to try it.');
      const l=o.el.querySelector('[data-o=later]');
      if(o.intro){store.set(NOVA_INTRO_KEY,1);l.textContent='Done';l.classList.add('pri');}else l.style.display='none';}
    else{outcome=r.removed?'refused':'test failed';say(r.txt,'bad');}
  }catch(e){say(e.message,'bad');}
  key='';NOVA.busy=false;
  log.info('nova','card key',{outcome});
}
/* the tour shows Nova AI for its step without changing what the user picked (see novaApply) */
function novaHold(on){NOVA.held=!!on;if(on&&(NOVA.live||NOVA.starting))novaStop();novaApply();}
const NOVA_INTRO_WAIT=3000,NOVA_INTRO_TRIES=20;
/* something open that the card must not cover, or a race */
const novaIntroBusy=()=>!!(ONB||DR?.up||dialogOpen||menu||MC.drop||UG.card||document.querySelector('.prefs,.dlg,.menu,.gpop.on,.cpop.on,.rpeek.on,.spot.on,.cap-win'));
/* true when it showed the card; tries counts the waits so far (a later try is scheduled while something is open) */
async function novaIntroMaybe(force,tries=0){
  clearTimeout(NOVA.introT);NOVA.introT=0;
  if(!IN_TAURI||(!force&&(E2E_ROOT||navigator.webdriver)))return false;
  if(!ONB_OLD||store.get(NOVA_INTRO_KEY)||SET.nova===false)return false;
  const later=()=>{
    if(tries<NOVA_INTRO_TRIES)NOVA.introT=setTimeout(()=>{NOVA.introT=0;novaIntroMaybe(force,tries+1);},NOVA_INTRO_WAIT);
    else log.info('nova','intro card gave up',{tries});
    return false;};
  if(novaIntroBusy())return later();
  let keys;
  try{keys=await desktop.nova.novaKeys();}catch(e){log.warn('nova','intro card: keys could not be read',{reason:e?.message??String(e)});return false;}
  if(!Array.isArray(keys)||keys.length)return false;
  if(novaIntroBusy())return later();
  onbStart(false,true);
  return !!ONB?.intro;
}
