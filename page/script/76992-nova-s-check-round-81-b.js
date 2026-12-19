/* ==================== Nova check (round 81 B): what Nova needs, one row each, with its fix ====================
   Plan .superpowers/sdd/2026-12-19-nova-check (Task 2). nkRows is pure: it turns what nkRun read (the Google AI keys, the
   Tavily key, Rust's nova_check, the wake word state NWK and the picked devices from Nova's prefs) into rows
   {id, s, n, t, pct?, fix?:{label, act}}, s one of ok, warn, bad, busy; act one of keys, web, mic, nova, wake, again (nkFix).
   The card (Task 3) draws NK.rows. The demo has no microphone, speaker or wake word: those rows say so, and the run uses
   the demo's check, its key list and WS.demoKey. Text goes into rows as text (the card escapes it); the log gets counts
   and fixed words only, never a device name, a key's last four or a model. Each read fails on its own: the card is never
   blank. A check that failed comes in as NK_FAILED_CHECK (failed:true): the microphone, speaker and use rows then say
   NK_UNCHECKED, the key row does not claim Google refused, and the connection row offers Check again. */
const NK={rows:[],at:0,busy:false};
const NK_NAME={key:'Google AI key',web:'Web search',mic:'Microphone',spk:'Speaker',wake:'Hey Nova',use:"Today's Gemini use",net:'Connection'};
const NK_FIX={keys:'Add a key',api:'Open Nova API',search:'Add a search key',win:'Open Windows settings',set:'Open Settings',
  wake:'Try again',second:'Add a second key',again:'Check again'};
const NK_DEMO_CHECK=()=>({mic:'allowed',inputs:[],outputs:[],pick:{kind:'live',model:'Gemini 4 Live'},reset_at:0,net_ms:38});
const NK_IN_APP='In the Helm app.',NK_UNCHECKED='Helm could not check this.';
const NK_FAILED_CHECK=()=>({mic:'allowed',inputs:null,outputs:null,pick:{kind:'none',model:null},reset_at:0,net_ms:null,failed:true});
const NK_MIC_OFF={device_off:'Microphone access is off for this PC in Windows.',apps_off:'Windows blocks apps from using the microphone.',
  desktop_off:'Windows blocks desktop apps from using the microphone.'};
const nkFixOf=(label,act)=>({label,act});
function nkRows(i){
  const keys=Array.isArray(i?.keys)?i.keys:[],k0=keys[0]||null,c=i?.check||{},pick=c.pick||{kind:'none',model:null};
  const ins=Array.isArray(c.inputs)?c.inputs:[],outs=Array.isArray(c.outputs)?c.outputs:[];
  const prefs=i?.prefs||{},pMic=prefs.mic||'',pSpk=prefs.speaker||'',demo=!!i?.demo,wake=i?.wake||{},f=wake.fetch||{};
  const none=!keys.length||pick.kind==='none',oneKey=keys.length===1,failed=!!c.failed;
  const R=(id,s,t,fix,extra)=>({id,s,n:NK_NAME[id],t,...(extra||{}),...(fix?{fix}:{})});
  const rows=[];
  /* the key */
  if(!keys.length)rows.push(R('key','bad','No Google AI key yet.',nkFixOf(NK_FIX.keys,'keys')));
  else if(k0.missing||k0.unreadable)rows.push(R('key','bad',`Helm cannot read the key ending in ${k0.last4} from Credential Manager.`,nkFixOf(NK_FIX.keys,'keys')));
  else if(failed)rows.push(R('key','warn',NK_UNCHECKED));
  else if(pick.kind==='none')rows.push(R('key','bad','Google refused every key.',nkFixOf(NK_FIX.api,'keys')));
  else rows.push(R('key','ok',`Works. Ending in ${k0.last4}.`));
  /* web search: Google Search on the first key, else Tavily */
  const srch=k0?k0.search:null;
  if(k0&&srch===true)rows.push(R('web','ok','Through Google Search on your key.'));
  else if(k0&&i?.tavily)rows.push(R('web','ok','Through Tavily, since this key cannot search.'));
  else if(k0&&srch===false)rows.push(R('web','warn','This key cannot search the web, and there is no Tavily key.',nkFixOf(NK_FIX.search,'web')));
  else rows.push(R('web','warn','Not checked yet.',nkFixOf(NK_FIX.api,'keys')));
  /* the microphone: Windows privacy first, then the devices */
  if(demo)rows.push(R('mic','ok',NK_IN_APP));
  else if(failed)rows.push(R('mic','warn',NK_UNCHECKED));
  else if(NK_MIC_OFF[c.mic])rows.push(R('mic','bad',NK_MIC_OFF[c.mic],nkFixOf(NK_FIX.win,'mic')));
  else if(!ins.length)rows.push(R('mic','bad','No microphone found.',nkFixOf(NK_FIX.set,'nova')));
  else if(pMic&&!ins.includes(pMic))rows.push(R('mic','warn',`${pMic} is not connected. Nova uses ${ins[0]}.`,nkFixOf(NK_FIX.set,'nova')));
  else rows.push(R('mic','ok',`${pMic||ins[0]}.`));
  /* the speaker */
  if(demo)rows.push(R('spk','ok',NK_IN_APP));
  else if(failed)rows.push(R('spk','warn',NK_UNCHECKED));
  else if(!outs.length)rows.push(R('spk','bad','No speaker found.',nkFixOf(NK_FIX.set,'nova')));
  else if(pSpk&&!outs.includes(pSpk))rows.push(R('spk','warn',`${pSpk} is not connected. Nova uses ${outs[0]}.`,nkFixOf(NK_FIX.set,'nova')));
  else rows.push(R('spk','ok',`${pSpk||outs[0]}.`));
  /* Hey Nova */
  if(demo)rows.push(R('wake','ok',NK_IN_APP));
  else if(!wake.on)rows.push(R('wake','ok','Off.'));
  else if(f.running){const pct=f.total>0?Math.round((f.done||0)/f.total*100):0;rows.push(R('wake','busy',`Downloading the wake word model, ${pct}%.`,null,{pct}));}
  else if(!wake.installed&&f.failed)rows.push(R('wake','warn','The wake word model did not download.',nkFixOf(NK_FIX.wake,'wake')));
  else rows.push(R('wake','ok','Ready. Say "Hey Nova" to start a talk.'));
  /* today's Gemini use */
  const second=oneKey?nkFixOf(NK_FIX.second,'keys'):null;
  if(failed)rows.push(R('use','warn',NK_UNCHECKED));
  else if(none)rows.push(R('use','warn','Needs a key first.'));
  else if(pick.kind==='live')rows.push(R('use','ok',`Voice talk on ${pick.model}.`));
  else if(pick.kind==='text')rows.push(R('use','warn','Voice talk is used up on this key for now. Nova answers in text mode meanwhile.',second));
  else rows.push(R('use','bad',`Every model is used up on this key until ${timeHm((c.reset_at||0)*1000)}.`,second));
  /* the connection */
  if(c.net_ms==null)rows.push(R('net','bad','Helm cannot reach Google. Check the internet connection.',nkFixOf(NK_FIX.again,'again')));
  else rows.push(R('net','ok',`Google answers in ${c.net_ms} ms.`));
  return rows;
}
/* reads everything at once and fills NK; a second call while one runs gets the rows as they are. Each read has its own
   fallback, so a failed one never blanks the card: keys the last list the page had (else none), prefs the Windows
   defaults, the check NK_FAILED_CHECK. In the app the wake word state is read first when Rust has not answered yet. */
async function nkRun(){
  if(NK.busy)return NK.rows;
  NK.busy=true;
  const t0=performance.now(),miss=[];
  /* one warn per run names every read that failed (the log folds repeats of one message) */
  const fb=(what,v)=>e=>{miss.push([what,novaCode(e)]);return v;};
  try{
    const demo=!IN_TAURI;
    const [keys,ws,check,prefs]=await Promise.all([
      demo?Array.isArray(NOVA.keys)?NOVA.keys:NOVA_DEMO_KEYS():desktop.helm.novaKeys().catch(fb('keys',Array.isArray(NOVA.keys)?NOVA.keys:[])),
      wsKeyState().catch(fb('web',{has:false})),
      demo?NK_DEMO_CHECK():desktop.helm.novaCheck().catch(fb('check',NK_FAILED_CHECK())),
      demo?null:desktop.helm.novaPrefsGet().catch(fb('prefs',null)),
      !demo&&!NWK.known?novaWakeRead().catch(fb('wake',null)):null]);
    const rows=nkRows({keys:Array.isArray(keys)?keys:[],tavily:!!ws?.has,check:check||NK_FAILED_CHECK(),wake:NWK,
      prefs:{mic:prefs?.mic||'',speaker:prefs?.speaker||''},demo});
    NK.rows=rows;
    if(miss.length)log.warn('nova','check read failed',{what:miss.map(m=>m[0]).join(','),reason:miss.map(m=>m[1]).join(',')});
    log.info('nova','check',{op:'run',n:rows.filter(r=>r.s==='bad'||r.s==='warn').length,failed:miss.length,ms:Math.round(performance.now()-t0)});
    return rows;
  }catch(e){
    log.warn('nova','check',{op:'run',reason:novaCode(e)});
    return NK.rows;
  }finally{NK.at=Date.now();NK.busy=false;}
}
/* a row's fix, by its act word */
function nkFix(act){
  log.info('nova','check',{op:'fix',act:typeof act==='string'?act:'?'});
  switch(act){
    case 'keys':return novaKeysOpen();
    case 'web':return novaWebOpen();
    case 'mic':if(IN_TAURI&&desktop)return desktop.helm.novaMicPrivacy().catch(e=>log.warn('nova','check',{op:'fix',act,reason:novaCode(e)}));return;
    case 'nova':PF.last='nova';return openPrefs();
    case 'wake':return novaWakeFetch();
    case 'again':return nkRun();
  }
}
