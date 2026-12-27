/* ==================== Nova AI check (round 81 B): what Nova AI needs, one row each, with its fix ====================
   Plan .superpowers/sdd/2026-12-19-nova-check (Task 2). nkRows is pure: it turns what nkRun read (the Google AI keys, the
   Tavily key, Rust's nova_check, the wake word state NWK and the picked devices from Nova AI's prefs) into rows
   {id, s, n, t, pct?, fix?:{label, act}}, s one of ok, warn, bad, busy; act one of keys, web, mic, nova, wake, again (nkFix).
   The card (Task 3) draws NK.rows. The demo has no microphone, speaker or wake word: those rows say so, and the run uses
   the demo's check, its key list and WS.demoKey. Text goes into rows as text (the card escapes it); the log gets counts
   and fixed words only, never a device name, a key's last four or a model. Each read fails on its own: the card is never
   blank. A check that failed comes in as NK_FAILED_CHECK (failed:true): the microphone, speaker and use rows then say
   NK_UNCHECKED, the key row does not claim Google refused, and the connection row offers Check again. Keys that could
   not be read with no list loaded before (keysFailed) make the key and use rows NK_UNCHECKED, never "No Google AI key
   yet." (a second key added by mistake); a wake word state Rust never answered (wakeUnknown, the app) makes the Hey Nova
   row NK_UNCHECKED, never "Off.". */
/* w: the callers waiting for the run in flight (nkWait) */
const NK={rows:[],at:0,busy:false,w:[]};
const NK_NAME={key:'Google AI key',web:'Web search',mic:'Microphone',spk:'Speaker',wake:'Hey Nova',use:"Today's Gemini use",net:'Connection'};
const NK_FIX={keys:'Add a key',api:'Open Nova AI keys',search:'Add a search key',win:'Open Windows settings',set:'Open Settings',
  wake:'Try again',second:'Add a second key',again:'Check again'};
const NK_DEMO_CHECK=()=>({mic:'allowed',inputs:[],outputs:[],pick:{kind:'live',model:'Gemini 4 Live'},reset_at:0,net_ms:38});
const NK_IN_APP='In the Nova app.',NK_UNCHECKED='Nova could not check this.';
const NK_FAILED_CHECK=()=>({mic:'allowed',inputs:null,outputs:null,pick:{kind:'none',model:null},reset_at:0,net_ms:null,failed:true});
const NK_MIC_OFF={device_off:'Microphone access is off for this PC in Windows.',apps_off:'Windows blocks apps from using the microphone.',
  desktop_off:'Windows blocks desktop apps from using the microphone.'};
const nkFixOf=(label,act)=>({label,act});
function nkRows(i){
  const keys=Array.isArray(i?.keys)?i.keys:[],k0=keys[0]||null,c=i?.check||{},pick=c.pick||{kind:'none',model:null};
  const ins=Array.isArray(c.inputs)?c.inputs:[],outs=Array.isArray(c.outputs)?c.outputs:[];
  const prefs=i?.prefs||{},pMic=prefs.mic||'',pSpk=prefs.speaker||'',demo=!!i?.demo,wake=i?.wake||{},f=wake.fetch||{};
  const none=!keys.length||pick.kind==='none',oneKey=keys.length===1,failed=!!c.failed;
  const keysLost=!!i?.keysFailed&&!keys.length;
  const R=(id,s,t,fix,extra)=>({id,s,n:NK_NAME[id],t,...(extra||{}),...(fix?{fix}:{})});
  const rows=[];
  /* the key */
  if(keysLost)rows.push(R('key','warn',NK_UNCHECKED));
  else if(!keys.length)rows.push(R('key','bad','No Google AI key yet.',nkFixOf(NK_FIX.keys,'keys')));
  else if(k0.missing||k0.unreadable)rows.push(R('key','bad',`Nova cannot read the key ending in ${k0.last4} from Credential Manager.`,nkFixOf(NK_FIX.keys,'keys')));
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
  else if(pMic&&!ins.includes(pMic))rows.push(R('mic','warn',`${pMic} is not connected. Nova AI uses ${ins[0]}.`,nkFixOf(NK_FIX.set,'nova')));
  else rows.push(R('mic','ok',`${pMic||ins[0]}.`));
  /* the speaker */
  if(demo)rows.push(R('spk','ok',NK_IN_APP));
  else if(failed)rows.push(R('spk','warn',NK_UNCHECKED));
  else if(!outs.length)rows.push(R('spk','bad','No speaker found.',nkFixOf(NK_FIX.set,'nova')));
  else if(pSpk&&!outs.includes(pSpk))rows.push(R('spk','warn',`${pSpk} is not connected. Nova AI uses ${outs[0]}.`,nkFixOf(NK_FIX.set,'nova')));
  else rows.push(R('spk','ok',`${pSpk||outs[0]}.`));
  /* Hey Nova */
  if(demo)rows.push(R('wake','ok',NK_IN_APP));
  else if(i?.wakeUnknown)rows.push(R('wake','warn',NK_UNCHECKED));
  else if(!wake.on)rows.push(R('wake','ok','Off.'));
  else if(f.running){const pct=f.total>0?Math.round((f.done||0)/f.total*100):0;rows.push(R('wake','busy',`Downloading the wake word model, ${pct}%.`,null,{pct}));}
  else if(!wake.installed&&f.failed)rows.push(R('wake','warn','The wake word model did not download.',nkFixOf(NK_FIX.wake,'wake')));
  else rows.push(R('wake','ok','Ready. Say "Hey Nova" to start a talk.'));
  /* today's Gemini use */
  const second=oneKey?nkFixOf(NK_FIX.second,'keys'):null;
  if(failed||keysLost)rows.push(R('use','warn',NK_UNCHECKED));
  else if(none)rows.push(R('use','warn','Needs a key first.'));
  else if(pick.kind==='live')rows.push(R('use','ok',`Voice talk on ${pick.model}.`));
  else if(pick.kind==='text')rows.push(R('use','warn','Voice talk is used up on this key for now. Nova AI answers in text mode meanwhile.',second));
  else rows.push(R('use','bad',`Every model is used up on this key until ${timeHm((c.reset_at||0)*1000)}.`,second));
  /* the connection */
  if(c.net_ms==null)rows.push(R('net','bad','Nova cannot reach Google. Check the internet connection.',nkFixOf(NK_FIX.again,'again')));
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
  /* the keys could not be read and the page had no list of them yet: the card cannot say there is none */
  let keysFailed=false;
  const keysFb=e=>{miss.push(['keys',novaCode(e)]);if(Array.isArray(NOVA.keys))return NOVA.keys;keysFailed=true;return [];};
  try{
    const demo=!IN_TAURI;
    const [keys,ws,check,prefs]=await Promise.all([
      demo?Array.isArray(NOVA.keys)?NOVA.keys:NOVA_DEMO_KEYS():desktop.nova.novaKeys().catch(keysFb),
      wsKeyState().catch(fb('web',{has:false})),
      demo?NK_DEMO_CHECK():desktop.nova.novaCheck().catch(fb('check',NK_FAILED_CHECK())),
      demo?null:desktop.nova.novaPrefsGet().catch(fb('prefs',null)),
      !demo&&!NWK.known?novaWakeRead().catch(fb('wake',null)):null]);
    /* novaWakeRead keeps its own failure: a state that is still not known after it is one Nova could not read */
    const rows=nkRows({keys:Array.isArray(keys)?keys:[],keysFailed,tavily:!!ws?.has,check:check||NK_FAILED_CHECK(),wake:NWK,
      wakeUnknown:!demo&&!NWK.known,prefs:{mic:prefs?.mic||'',speaker:prefs?.speaker||''},demo});
    NK.rows=rows;
    if(miss.length)log.warn('nova','check read failed',{what:miss.map(m=>m[0]).join(','),reason:miss.map(m=>m[1]).join(',')});
    log.info('nova','check',{op:'run',n:rows.filter(r=>r.s==='bad'||r.s==='warn').length,failed:miss.length,ms:Math.round(performance.now()-t0)});
    return rows;
  }catch(e){
    log.warn('nova','check',{op:'run',reason:novaCode(e)});
    return NK.rows;
  }finally{NK.at=Date.now();NK.busy=false;
    /* the callers that joined this run get its rows; the open card repaints (Check again, the time) */
    for(const f of NK.w.splice(0))f(NK.rows);
    nkPaintSoon();}
}
/* the run in flight when there is one (its own rows, never the refused call's), else a new run */
function nkWait(){return NK.busy?new Promise(r=>NK.w.push(r)):Promise.resolve(nkRun());}
/* a row's fix, by its act word */
function nkFix(act){
  log.info('nova','check',{op:'fix',act:typeof act==='string'?act:'?'});
  switch(act){
    case 'keys':return novaKeysOpen();
    case 'web':return novaWebOpen();
    case 'mic':if(IN_TAURI&&desktop)return desktop.nova.novaMicPrivacy().catch(e=>log.warn('nova','check',{op:'fix',act,reason:novaCode(e)}));return;
    case 'nova':PF.last='nova';return openPrefs();
    case 'wake':return novaWakeFetch();
    case 'again':return nkRun();
  }
}

/* ---- the card (Task 3, round 81 B: mockups/round81/b-nova-card.html) ----
   The kind 'check' (nsReg): problems first (ul.nk-bad; none: one "Nova AI is ready" row), the rows that are fine folded
   under "N things are fine" (button.nk-fold, ul.nk-good hidden until it is clicked), and a footer with "Checked HH:MM"
   and Check again (disabled, "Checking...", while a run is in flight; the second click of a double click does nothing,
   and nkRun's own guard stays). Opening the card runs the check (nkWait: it joins a run in flight, so a refused call
   never paints); the card paints once that run answers, and nkOpen (a failed start, the menu) checks again on a card
   already open. In the app the Hey Nova row always follows NWK once it is known (novaWakeFetchEvent and novaWakeTake ->
   nkPaintSoon, once a frame). A row that turned ok since the last paint settles green for
   420 ms (nk-done; none with reduced motion), the busy tile spins (CSS). Rows are text (textContent, dir="auto"), the
   body is .ns-q (see_app names its controls by label only). A Fix acts only on the user's own click (e.isTrusted), and
   Nova AI's use_app refuses it (NOVA_PRESS_NEVER, part 690). It opens from a talk that cannot start (novaStartFail, part
   650), from Nova AI's menu (Check Nova AI, data-mid="nova.check") and from Nova AI's show tool (act: the short version said,
   the card holds the rest). */
const nkSv=p=>`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const NK_IC={pulse:nkSv('<path d="M2 8h2.7l1.3-3.3 2.7 6.6 1.3-3.3h4"/>'),
  ok:nkSv('<path d="m3.3 8 3.4 3.4 6-6.7"/>'),warn:nkSv('<path d="M8 5.3v3.4M8 11v.3"/><circle cx="8" cy="8" r="6"/>'),
  bad:nkSv('<path d="M4.7 4.7l6.6 6.6M11.3 4.7l-6.6 6.6"/>'),busy:nkSv('<path d="M8 2a6 6 0 1 0 6 6"/>'),
  again:nkSv('<path d="M13.3 7.3a5.3 5.3 0 1 0-1.5 3.8M13.3 2.7v4.6H8.7"/>'),chev:nkSv('<path d="m6 4 4 4-4 4"/>')};
const NK_READY={id:'ready',s:'ok',n:'Nova AI is ready',t:'Everything she needs works.'};
const NK_CHECKING={id:'checking',s:'busy',n:'Checking',t:'Nova is checking what Nova AI needs.'};
const nkProb=r=>r.s!=='ok';
const nkEl=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
/* the rows as the card shows them: NK.rows, with the Hey Nova row always as NWK says now in the app once NWK is known
   (a download that ends, a retry, the switch in Settings: the row follows, and settles green when it turns ok) */
function nkView(){
  const rows=Array.isArray(NK.rows)?NK.rows:[];
  if(!IN_TAURI||!NWK.known)return rows;
  return rows.map(r=>r.id==='wake'?nkRows({wake:NWK}).find(x=>x.id==='wake')||r:r);
}
const nkMeta=()=>{const v=nkView();if(!v.length)return NK.busy?'checking':'';const n=v.filter(nkProb).length;return n?n+' to look at':'all good';};
/* one row: the status tile, the name, the text, the bar (pct), the Fix (gold on a bad row) */
function nkLi(r,done){
  const li=nkEl('li',done?'nk-done':'');li.dataset.s=r.s;li.dataset.id=r.id;
  const st=nkEl('span','nk-st');st.innerHTML=NK_IC[r.s]||'';
  const tx=nkEl('div','nk-tx'),t=nkEl('small','',r.t);t.setAttribute('dir','auto');
  tx.append(nkEl('b','',r.n),t);
  if(typeof r.pct==='number'){
    const p=Math.round(clamp(0,r.pct,100)),bar=nkEl('div','nk-bar'),i=nkEl('i');i.style.width=p+'%';
    bar.setAttribute('role','progressbar');bar.setAttribute('aria-label',r.n);bar.setAttribute('aria-valuenow',String(p));bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');
    bar.append(i);tx.append(bar);}
  let fx;
  if(r.fix){fx=nkEl('button','nk-btn nk-fix'+(r.s==='bad'?' nk-gold':''),r.fix.label);fx.type='button';fx.dataset.nkFix=r.fix.act;fx.setAttribute('aria-label',r.fix.label);}
  else fx=nkEl('span');
  li.append(st,tx,fx);
  return li;
}
/* a row's text and bar, in place (only what changed is written) */
function nkLiSet(li,r){
  if(!li)return;
  const t=li.querySelector('.nk-tx small');if(t&&t.textContent!==r.t)t.textContent=r.t;
  const bar=li.querySelector('.nk-bar');
  if(bar&&typeof r.pct==='number'){const p=Math.round(clamp(0,r.pct,100));if(bar.getAttribute('aria-valuenow')!==String(p)){bar.setAttribute('aria-valuenow',String(p));bar.firstChild.style.width=p+'%';}}
}
function nkBody(b){
  if(!b._nk){
    b._nk=true;b._seen=new Map();b._open=false;b.classList.add('ns-q');
    b.innerHTML=`<div class="nk"><div class="nk-sc"><ul class="nk-ck nk-bad" aria-label="To look at"></ul>`+
      `<button type="button" class="nk-fold" aria-expanded="false">${NK_IC.chev}<span></span></button>`+
      `<ul class="nk-ck nk-good" aria-label="Fine" hidden></ul></div>`+
      `<div class="nk-ft"><span data-nk-at></span><button type="button" class="nk-again" data-nk-again aria-label="Check again">${NK_IC.again}<span>Check again</span></button></div></div>`;
    b.addEventListener('click',e=>nkClick(e,b));
  }
  nkDraw(b);
}
/* the lists (rebuilt only when what they show changed), the fold, the footer */
function nkDraw(b){
  const root=b.querySelector('.nk');if(!root)return;
  const v=nkView(),good=v.filter(r=>!nkProb(r)),bad=v.filter(nkProb);
  const top=!v.length?[NK_CHECKING]:bad.length?bad:[NK_READY];
  /* the lists are rebuilt only when the rows or their states change (which rows, their state, name, Fix, whether they
     have a bar); a new text or percent (the wake word's download, every percent) is written into the row in place, so a
     focused Fix keeps the keys and a settle on another row runs to its end */
  const sig=JSON.stringify([top,good].map(l=>l.map(r=>[r.id,r.s,r.n,r.fix?.label??'',r.fix?.act??'',typeof r.pct==='number'])));
  if(b._sig!==sig){
    b._sig=sig;
    /* a row that was not ok at the last paint and is ok now settles green */
    const was=b._seen,done=r=>!RM.matches&&was.has(r.id)&&was.get(r.id)!=='ok'&&r.s==='ok';
    root.querySelector('.nk-bad').replaceChildren(...top.map(r=>nkLi(r,done(r))));
    root.querySelector('.nk-good').replaceChildren(...good.map(r=>nkLi(r,done(r))));
    b._seen=new Map(v.map(r=>[r.id,r.s]));
  }else for(const r of [...top,...good])nkLiSet(root.querySelector(`li[data-id="${CSS.escape(r.id)}"]`),r);
  const fold=root.querySelector('.nk-fold'),gl=root.querySelector('.nk-good');
  const ft=good.length===1?'1 thing is fine':good.length+' things are fine';
  fold.hidden=!good.length;fold.querySelector('span').textContent=ft;fold.setAttribute('aria-label',ft);
  fold.classList.toggle('open',b._open);fold.setAttribute('aria-expanded',String(b._open));gl.hidden=!b._open||!good.length;
  root.querySelector('[data-nk-at]').textContent=NK.at?'Checked '+timeHm(NK.at):'';
  const ag=root.querySelector('[data-nk-again]'),al=NK.busy?'Checking...':'Check again';
  ag.disabled=NK.busy;ag.querySelector('span').textContent=al;ag.setAttribute('aria-label',al);
}
function nkClick(e,b){
  const fx=e.target.closest('[data-nk-fix]');
  if(fx&&b.contains(fx)){
    /* only the user's own click (Nova AI's use_app is refused before it gets here) */
    if(!e.isTrusted)return;
    const r=nkFix(fx.dataset.nkFix);nkPaint();
    Promise.resolve(r).then(()=>nkPaint(),()=>{});return;}
  if(e.target.closest('.nk-fold')){b._open=!b._open;nkDraw(b);return;}
  if(e.target.closest('[data-nk-again]')){
    /* the second click of a double click, or a run in flight: nothing */
    if(e.detail>1||NK.busy)return;
    const p=nkRun();nkPaint();
    Promise.resolve(p).then(()=>nkPaint(),()=>{});}
}
/* the chip and the open card now (the card placed again when its size changed); nkPaintSoon once a frame */
function nkPaint(){
  const c=typeof NS!=='undefined'&&NS.chips?.get('check');if(!c)return;
  nsPaintChip(c);
  if(c.card){nsCardPaint(c);if(c.card.isConnected)nsLayout();}
}
function nkPaintSoon(){if(typeof NS!=='undefined'&&NS.chips?.has('check'))nsPaintSoon('check');}
/* Nova AI's show {kind:'check'}: the card opens (its open runs the check, or a run starts for a card already open), and
   she gets the short version */
async function nkAct(){
  nsOpen('check');
  await nkWait();
  nkPaint();
  const p=nkView().filter(nkProb);
  if(!p.length)return{ok:true,said:'Everything is set up.'};
  return{ok:true,said:`${p.length} ${p.length===1?'thing':'things'} to look at: ${p[0].n}. ${nkSayText(p[0])}`.slice(0,160)};
}
/* what Nova AI may say of a row: the microphone and speaker rows only in Nova's fixed words, never a device name (the
   controller's ruling, 2026-12-19) and the key row without a key's last four; a text that names either becomes a plain
   line */
const NK_SAY_FIXED=()=>[...Object.values(NK_MIC_OFF),'No microphone found.','No speaker found.',NK_UNCHECKED,NK_IN_APP];
const NK_SAY_KEY=()=>['No Google AI key yet.','Google refused every key.',NK_UNCHECKED];
function nkSayText(r){
  /* the key row: never a key's last four */
  if(r.id==='key')return NK_SAY_KEY().includes(r.t)?r.t:'Nova cannot read the key from Credential Manager.';
  if(r.id!=='mic'&&r.id!=='spk')return r.t;
  return NK_SAY_FIXED().includes(r.t)?r.t:'The one you picked is not connected.';
}
/* opens the card from a failed start or Nova AI's menu: a card already open checks again (nsOpen only brings it to the
   front, its open hook does not run) and paints that run's rows */
function nkOpen(o){
  const had=!!(typeof NS!=='undefined'&&NS.chips?.get('check')?.card);
  nsOpen('check',o);
  if(had)nkWait().then(()=>nkPaint(),e=>log.warn('nova','check',{op:'open',reason:novaCode(e)}));
}
nsReg('check',{title:'Nova AI check',icon:NK_IC.pulse,color:'var(--gold)',w:420,
  label:()=>'Check',tip:()=>{const m=nkMeta();return m?'Nova AI check, '+m:'Nova AI check';},
  meta:()=>nkMeta(),body:b=>nkBody(b),
  /* the card shows the last rows (and "Checking...") at once, then paints the run's own answer */
  open:()=>{const p=nkWait();nkPaint();p.then(()=>nkPaint(),e=>log.warn('nova','check',{op:'open',reason:novaCode(e)}));},
  line:"check whether Nova AI has everything she needs (key, web search, microphone, speaker, wake word, today's use, connection), when the user asks if everything is set up or why Nova AI cannot hear or answer",
  params:{type:'object',properties:{}},act:()=>nkAct(),nd:()=>'Nova AI check'});
