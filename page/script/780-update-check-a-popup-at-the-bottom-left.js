/* ==================== Update check: a popup at the bottom left when a newer Helm exists ====================
   (design: docs/superpowers/specs/2026-12-02-update-check-design.md; look: mockups/round21/3-release.html)
   Rust (update.rs) asks GitHub once at start and keeps the offer it found; this page only draws the popup and
   drives the choices. Update now asks first when agents are working or terminals are open (they end when Helm
   closes), then the unsaved-files question, then downloads and installs (Helm opens again). On next close
   downloads now and installs at quit. Dismiss hides it for this launch only; nothing is saved. The popup never
   takes the focus and is a polite status region. Logs: states and codes only, never the notes or a version. */
var UP={state:'none',offer:null,got:0,err:'',cur:'',busy:false,ready:'',how:'start',then:'now',counts:{working:0,terms:0},run:0,el:null,raf:0};
const upMB=n=>(n/1048576).toFixed(1);
const UP_ERR={checksum:'The download did not match its checksum',size:'The download was not the size GitHub lists',network:'The download did not arrive',disk:'Helm could not save the download',refused:'Helm could not use this download',installer:'The installer could not be started',busy:'Another download is still finishing. Try again in a moment.',missing:'The downloaded file is gone'};
/* the running version, for "0.11.2 -> 0.11.3" and "Helm 0.11.2 keeps working" */
function upVersion(){
  if(UP.cur||!IN_TAURI)return;
  window.__TAURI__.app.getVersion().then(v=>{UP.cur=v;if(UP.state!=='none')upDraw();}).catch(()=>{});
}
/* what ends when Helm closes: agents that are working, and every other open terminal (an idle Claude window counts) */
function upCounts(){
  const live=tiles.filter(t=>(t.kind==='term'||t.kind==='agent')&&t.state!=='dead');
  const working=live.filter(t=>t.kind==='agent'&&t.ag?.st==='working').length;
  return{working,terms:live.length-working};
}
function upCountText(c){
  const p=[];
  if(c.working)p.push(c.working===1?'1 agent is working':c.working+' agents are working');
  if(c.terms)p.push(c.terms===1?'1 terminal is open':c.terms+' terminals are open');
  return p.join(' and ')+'.';
}
function upHTML(){
  const o=UP.offer||{version:'',notes:[],size:0},v=esc(o.version),cur=esc(UP.cur||'this version');
  const btns=(...b)=>`<div class="upd-btns">${b.map(([k,t,c])=>`<button class="ub${c?' '+c:''}" data-up="${k}">${t}</button>`).join('')}</div>`;
  switch(UP.state){
    case 'offer':return `<button class="x" data-up="hide" aria-label="Close">&times;</button>
      <div class="upd-hd"><img class="upd-logo" src="${drawIcon()}" alt=""><h3>A new Helm is ready</h3><p>${UP.how==='manual'?'Found just now.':'Found when Helm started.'}</p></div>
      <div class="upd-ver"><span>${cur}</span><span>&rarr;</span><b>${v}</b><em>${upMB(o.size)} MB</em></div>
      ${o.notes.length?`<ul class="upd-new" aria-label="What changed">${o.notes.slice(0,3).map(n=>`<li>${esc(n)}</li>`).join('')}</ul><button class="upd-more" data-up="changes">Show changes &rarr;</button>`:''}
      ${btns(['now','Update now','pri'],['close','On next close'],['hide','Dismiss','upg'])}
      <div class="upd-foot">It asks again at every launch until you update. Turn the check off in Settings.</div>`;
    case 'confirm':return `<div class="upd-hd"><div class="upd-logo warn">!</div><h3>This closes work in progress</h3><p>${esc(upCountText(UP.counts))} They end when Helm closes, and it opens again after.</p></div>
      ${btns(['go','Close and update','pri warn'],['close','On next close'],['back','Back','upg'])}`;
    case 'down':{const pct=o.size?Math.min(100,UP.got/o.size*100):0;
      return `<h3>Downloading ${v}</h3><div class="upd-bar"><b style="width:${pct}%"></b></div><p class="upd-mb">${upMB(UP.got)} of ${upMB(o.size)} MB, checked against the checksum GitHub publishes</p>
      ${btns(['cancel','Cancel','upg'])}`;}
    case 'sched':return `<div class="upd-hd"><div class="upd-logo ok">&#10003;</div><h3>Ready for when you close Helm</h3><p>${v} is downloaded and checked. It installs when you quit, and Helm does not open again.</p></div>
      ${btns(['now','Update now instead','pri'],['unsched','Cancel','upg'])}`;
    case 'fail':return `<h3>${esc(UP_ERR[UP.err]||'The update did not finish')}</h3><p>Nothing was installed. Helm${UP.cur?' '+cur:''} keeps working.</p>
      ${btns(['retry','Try again','pri'],['hide','Dismiss','upg'])}`;
    case 'install':return `<h3>Closing Helm to install ${v}</h3><p>Helm opens again in a moment.</p>`;
  }
  return '';
}
function upDraw(){if(UP.el)UP.el.innerHTML=upHTML();}
function upBuild(){
  if(UP.el)return UP.el;
  const el=document.createElement('section');el.id='upd';el.className='upd';el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.setAttribute('aria-label','Helm update');
  el.addEventListener('click',e=>{const b=e.target.closest('[data-up]');if(b)upAct(b.dataset.up);});
  document.body.appendChild(el);return UP.el=el;
}
function upShow(state){
  UP.state=state;const el=upBuild();upDraw();
  void el.offsetWidth;el.classList.add('in');
  log.info('update','popup',{state});
}
/* hides it at once (tests too); the words stay until the fade is over, then go so nothing stale is read out */
function upHideNow(){
  UP.state='none';UP.run++;
  if(!UP.el)return;UP.el.classList.remove('in');
  setTimeout(()=>{if(UP.state==='none'&&UP.el)UP.el.innerHTML='';},400);
}
/* an offer from a check: shown unless a download or install is already under way */
function upOffered(offer,how){
  if(UP.offer&&UP.offer.version!==offer.version)UP.ready='';
  UP.offer=offer;UP.how=how||'start';upVersion();
  if(UP.state!=='none'&&UP.state!=='offer')return;
  upShow('offer');
}
async function upCheck(manual){
  if(!IN_TAURI||!desktop.helm?.updateCheck)return{state:'off'};
  let r;
  try{r=await desktop.helm.updateCheck(!!manual);}
  catch(e){log.warn('update','check failed',{reason:e.message||String(e)});return{state:'error'};}
  log.info('update','checked',{state:r.state,manual:!!manual});
  if(r.state==='newer')upOffered(r.offer,manual?'manual':'start');
  return r;
}
function upNow(){
  const c=UP.counts=upCounts();
  if(c.working+c.terms>0&&UP.state!=='confirm'){upShow('confirm');return;}
  return upInstallNow();
}
/* the unsaved-files question comes before anything is downloaded: Cancel there cancels the update */
async function upInstallNow(){
  if(UP.busy)return;
  UP.busy=true;let ok;
  try{ok=await confirmUnsavedAll();}finally{UP.busy=false;}
  if(!ok){upShow('offer');return;}
  return upGet('now');
}
async function upGet(then){
  if(UP.busy)return;
  UP.busy=true;UP.then=then;UP.got=0;UP.err='';const run=++UP.run;
  try{
    if(UP.ready!==UP.offer.version){
      upShow('down');
      try{await desktop.helm.updateDownload(n=>{if(run===UP.run){UP.got=n;upProgress();}});}
      catch(e){
        if(run!==UP.run)return;
        const code=String(e?.message||e);
        if(code==='cancelled'){upShow('offer');return;}
        UP.err=code;log.warn('update','download failed',{code});upShow('fail');return;
      }
      if(run!==UP.run)return;
      UP.ready=UP.offer.version;
    }
    try{
      if(then==='now'){
        /* work may have started while it downloaded: Helm closes next, so ask again about that and about unsaved files */
        const c=upCounts(),was=UP.counts;
        if(c.working+c.terms>was.working+was.terms){UP.counts=c;upShow('confirm');return;}
        if(!(await confirmUnsavedAll())){upShow('offer');return;}
        if(run!==UP.run)return;
        upShow('install');await desktop.helm.updateInstall(true);
      }else{await desktop.helm.updateInstall(false);upShow('sched');}
    }catch(e){UP.ready='';UP.err='installer';log.warn('update','install failed',{reason:e.message||String(e)});upShow('fail');}
  }finally{if(run===UP.run)UP.busy=false;}
}
/* the bar moves without drawing the popup again (at most once a frame) */
function upProgress(){
  if(UP.raf)return;
  UP.raf=requestAnimationFrame(()=>{UP.raf=0;if(UP.state!=='down'||!UP.el)return;
    const o=UP.offer;const b=UP.el.querySelector('.upd-bar b'),t=UP.el.querySelector('.upd-mb');
    if(b)b.style.width=(o.size?Math.min(100,UP.got/o.size*100):0)+'%';
    if(t)t.textContent=upMB(UP.got)+' of '+upMB(o.size)+' MB, checked against the checksum GitHub publishes';});
}
function upAct(k){
  if(UP.busy&&(k==='now'||k==='go'||k==='close'||k==='retry'))return;
  switch(k){
    case 'now':upNow();break;
    case 'go':upInstallNow();break;
    case 'close':upGet('close');break;
    case 'back':upShow('offer');break;
    case 'changes':wnOpen();break;
    case 'hide':upHideNow();break;
    /* back to the offer at once: a stalled download ends on its own (Rust stops waiting after 30 s) and the page has moved on */
    case 'cancel':UP.run++;UP.busy=false;desktop.helm.updateCancel().catch(()=>{});upShow('offer');break;
    case 'unsched':desktop.helm.updateUnschedule().catch(()=>{}).then(()=>upShow('offer'));break;
    case 'retry':UP.then==='now'?upInstallNow():upGet('close');break;
  }
}
/* ---- "What's new": the new release's changes in full, from the popup's Show changes (round 24, variant 1) ---- */
const WN={el:null,sc:null,back:null};
const wnNotes=changes=>`<div class="wn-notes">${changes.map(s=>`<h4 class="${esc(s.title.toLowerCase())}">${esc(s.title)}</h4><ul>${s.items.map(i=>`<li>${esc(i)}</li>`).join('')}</ul>`).join('')}</div>`;
function wnOpen(){
  const o=UP.offer;if(!o||WN.el||dialogOpen)return;
  closePrefs(true);closeMenu(true);
  const changes=o.changes?.length?o.changes:[{title:'Changes',items:o.notes}];
  const sc=document.createElement('div');sc.className='wn-scrim';
  const el=document.createElement('div');el.className='wn';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label',"What's new");
  el.innerHTML=`<div class="wn-hd"><h2>What's new in ${esc(o.version)}</h2><button data-wn="x" aria-label="Close">&times;</button></div><div class="wn-body">${wnNotes(changes)}</div>
    <div class="wn-ft"><button class="ghosted" data-wn="x">Close</button><button data-wn="close">On next close</button><button class="pri" data-wn="now">Update now</button></div>`;
  WN.el=el;WN.sc=sc;WN.back=document.activeElement;
  sc.addEventListener('click',()=>wnClose());
  el.addEventListener('click',e=>{const k=e.target.closest('[data-wn]')?.dataset.wn;if(!k)return;wnClose();if(k!=='x')upAct(k);});
  document.body.append(sc,el);$('#app').inert=true;if(UP.el)UP.el.inert=true;
  addEventListener('keydown',wnKey,true);
  requestAnimationFrame(()=>{if(WN.el!==el)return;sc.classList.add('on');el.classList.add('on');el.querySelector('.pri').focus({preventScroll:true});});
}
/* keys: app.escape */
function wnKey(e){if(e.key!=='Escape'||dialogOpen)return;e.preventDefault();e.stopPropagation();wnClose();}
function wnClose(){
  if(!WN.el)return;
  WN.el.remove();WN.sc.remove();removeEventListener('keydown',wnKey,true);$('#app').inert=!!PF.el;if(UP.el)UP.el.inert=false;
  const back=WN.back;WN.el=WN.sc=WN.back=null;if(back?.isConnected&&back!==document.body)back.focus({preventScroll:true});
}
/* Settings > What's new: every released version, from the changelog built into Helm; the newest one open */
async function pfNews(){
  const out=PF.el?.querySelector('[data-out=news]');if(!out)return;
  try{const all=await desktop.helm.changelog();if(!out.isConnected)return;
    out.innerHTML=all.map((r,i)=>`<details class="wn-ver"${i?'':' open'}><summary>Helm ${esc(r.version)}<small>${esc(r.date)}</small></summary>${wnNotes(r.changes)}</details>`).join('');}
  catch(e){log.warn('update','changelog failed',{reason:e.message||String(e)});out.textContent='The list of changes could not be read.';}
}
/* the start-up check: once per launch, 8 s after the board is ready, only when the switch (kept in Helm's settings file) is on */
var UPS={on:true,msg:''};
function upLoad(){return desktop.helm.updateSettings().then(v=>{UPS.on=!!v;pfSync();}).catch(()=>{});}
async function upStartCheck(){
  if(UP.started||!IN_TAURI)return;UP.started=true;
  await upLoad();if(!UPS.on)return;
  upCheck(false);
}
function upSchedule(){UP.scheduled=true;upLoad();setTimeout(upStartCheck,E2E_ROOT?300:8000);}
function upMsg(s){UPS.msg=s;for(const o of document.querySelectorAll('.prefs [data-out=updMsg]'))o.textContent=s;}
/* Settings > About and logs > Check now: asks whatever the switch says */
async function upCheckNow(){
  upMsg('Checking...');
  const r=await upCheck(true);
  /* the popup is behind Settings: close it, so the offer is in view */
  if(r.state==='newer')closePrefs();
  upMsg(r.state==='newer'?r.offer.version+' is ready. See the popup at the bottom left.':r.state==='same'?'Helm is up to date.':'Could not reach GitHub. Try again later.');
}

