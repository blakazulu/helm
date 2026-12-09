/* ==================== dock windows: a section as a small window on the board ==================== */
const DK_KEY='canvas-terminal-dock';
const DK={t:{},w:{},st:store.get(DK_KEY)||{},order:0};
const DK_DEF={machine:{w:360,h:440,c:'#30D158',title:'Machine'},android:{w:390,h:460,c:'#64D2FF',title:'Android'},jobs:{w:460,h:380,c:'#FF9F0A',title:'Jobs'},watches:{w:420,h:340,c:'#BF5AF2',title:'Watches'}};
const DK_CORNERS={tl:'top left',tr:'top right',bl:'bottom left',br:'bottom right'};
function dockSave(){
  const st={};
  for(const [sec,d] of Object.entries(DK_DEF)){const t=DK.t[sec],o=DK.st[sec]||{};
    st[sec]=t?{open:true,x:Math.round(t.x),y:Math.round(t.y),w:Math.round(t.el.offsetWidth)||d.w,h:Math.round(t.el.offsetHeight)||d.h,corner:t.corner||null,order:t.cornerOrder||0}:{...o,open:false};}
  st.tiles=Object.fromEntries(Object.entries(DK.w).map(([id,t])=>[id,{x:Math.round(t.x),y:Math.round(t.y)}]));
  DK.st=st;store.set(DK_KEY,st);
}
function dockSub(sec){return sec==='machine'?(MC.info?.gpu?MC.info.gpu.name.replace(/^NVIDIA (GeForce )?/,''):MC.info?.cpuName||''):sec==='android'?(AD.state?.version?'adb '+AD.state.version:'adb'):sec==='jobs'?((JB.data?.list.length??'')+' scheduled'):(WT.list?.length||0)+' watches';}
function dockOut(sec,restore){
  if(DK.t[sec]){jump(DK.t[sec]);return DK.t[sec];}
  const d=DK_DEF[sec],s=DK.st[sec]||{},W=board.clientWidth,H=board.clientHeight;
  const w=Math.min(s.w||Math.round(d.w*SET.size/16),W-24),h=Math.min(s.h||Math.round(d.h*SET.size/16),H-24);
  /* first time: Machine top right, Android top middle, Jobs bottom right, Watches bottom left (as in the mockup) */
  const def={machine:[W-w-12,12],android:[Math.round(W*.34),16],jobs:[W-w-12,H-h-90],watches:[16,H-h-90]}[sec];
  const t=makeWindow({kind:'dock',title:d.title,sub:dockSub(sec),color:d.c,x:s.x??Math.max(0,def[0]),y:s.y??Math.max(0,def[1]),w,h});
  t.sec=sec;t.label=d.title;
  t.body.innerHTML=`<div class="mx dk-body" data-dock="${sec}"></div>`;
  const pb=document.createElement('button');pb.className='dk-pin';pb.type='button';pb.title='Pin to a corner';pb.setAttribute('aria-label','Pin '+d.title+' to a corner');pb.setAttribute('aria-haspopup','menu');pb.innerHTML=mxIc('pin');
  pb.addEventListener('pointerdown',e=>e.stopPropagation());pb.addEventListener('click',e=>{e.stopPropagation();pinMenu(t,pb);});
  t.el.querySelector('.bar').appendChild(pb);t.pinBtn=pb;
  /* dragging a pinned window unpins it */
  t.el.querySelector('.bar').addEventListener('pointerdown',e=>{if(e.button||!t.corner||e.target.closest('.lights,button'))return;t.corner=null;t.pinBtn.setAttribute('aria-pressed','false');dockPins();dockSave();toast('Unpinned: drag it anywhere');},true);
  t.onClose=()=>{delete DK.t[sec];dockSave();mxSync();renderStrip();if(CC.el&&CC.cur===sec)ccShow(sec,false);toast(d.title+' is back in the Control center');};
  t.onFit=()=>{if(sec==='machine')for(const cv of t.body.querySelectorAll('canvas[data-chart]'))mxChart(cv,1);};
  if(s.corner){t.corner=s.corner;t.cornerOrder=s.order||++DK.order;pb.setAttribute('aria-pressed','true');}else pb.setAttribute('aria-pressed','false');
  DK.t[sec]=t;dockPaint(sec);dockSave();renderStrip();
  if(CC.el&&CC.cur===sec)ccShow(sec,false);
  if(t.corner)dockPins(true);
  if(!restore){ping(t);log.info('control center','section on the board',{section:sec});}
  mxSync();return t;
}
/* the dock windows' title bars say what is inside (6 scheduled, adb 35.0.2, 3 watches) */
function dockSubs(){for(const [sec,t] of Object.entries(DK.t)){const b=t.el.querySelector('.path bdi'),v=dockSub(sec);if(b&&b.textContent!==v){b.textContent=v;b.parentElement.title=v;}}}
function dockPaint(sec){
  const t=DK.t[sec];if(!t)return;const box=t.body.querySelector('.dk-body');
  box.innerHTML={machine:()=>mcMachineHTML('dock'),android:()=>adHTML('dock'),jobs:()=>jbHTML('dock'),watches:()=>wtHTML('dock')}[sec]();
  if(sec==='machine'){mcFill(box);requestAnimationFrame(()=>{for(const cv of box.querySelectorAll('canvas[data-chart]'))mxChart(cv,1);});mcPaint();}
  dockSubs();
}
/* pinned windows sit in their corner, stacked in the order they were pinned; the bottom corners stay clear of the bar */
function dockPins(instant){
  const pinned=Object.values(DK.t).filter(t=>t.corner&&!t.mz&&!t.el.classList.contains('closing')).sort((a,b)=>(a.cornerOrder||0)-(b.cornerOrder||0));if(!pinned.length)return;
  const m=12,g=10,BW=board.clientWidth,BH=board.clientHeight;
  let sb=m;if(!strip.hidden){const r=stripRect();if(r.y>BH*.6)sb=Math.max(m,BH-r.y+8);}
  const acc={tl:m,tr:m,bl:sb,br:sb};
  for(const t of pinned){const c=t.corner,w=t.el.offsetWidth,h=t.el.offsetHeight;
    const x=c[1]==='l'?m:Math.max(0,BW-w-m),y=c[0]==='t'?acc[c]:Math.max(0,BH-h-acc[c]);acc[c]+=h+g;
    t.stop.forEach(s=>s());t.stop=[];t.saved=null;
    if(instant||RM.matches){t.x=x;t.y=y;place(t);}
    else{t.stop.push(spring(t.x,x,0,{response:.42,damping:1},v=>{t.x=v;place(t);drawLinks();}));
      t.stop.push(spring(t.y,y,0,{response:.42,damping:1},(v,done)=>{t.y=v;place(t);drawLinks();if(done)dockSave();}));}}
}
function pinMenu(t,btn){
  const ex=$('.pinpop');if(ex){const same=ex._t===t;pinClose();if(same)return;}
  const pop=document.createElement('div');pop.className='pinpop mx';pop.setAttribute('role','menu');pop.setAttribute('aria-label','Pin to a corner');pop._t=t;
  pop.innerHTML=`<div class="pp-t">Pin to a corner</div><div class="pp-g">${Object.keys(DK_CORNERS).map(c=>`<button data-mx="pin-to" data-corner="${c}" role="menuitemradio" aria-checked="${t.corner===c}" aria-pressed="${t.corner===c}" aria-label="${DK_CORNERS[c]}" title="${DK_CORNERS[c][0].toUpperCase()+DK_CORNERS[c].slice(1)}"></button>`).join('')}</div><button class="mini" data-mx="pin-to" data-corner="" ${t.corner?'':'disabled'}>Unpin</button>`;
  document.body.appendChild(pop);const r=btn.getBoundingClientRect();
  pop.style.left=clamp(8,r.right-pop.offsetWidth,innerWidth-pop.offsetWidth-8)+'px';pop.style.top=Math.min(r.bottom+6,innerHeight-pop.offsetHeight-8)+'px';
  btn.setAttribute('aria-expanded','true');requestAnimationFrame(()=>pop.classList.add('on'));pop.querySelector('.pp-g button')?.focus({preventScroll:true});
}
function pinClose(){const p=$('.pinpop');if(!p)return;p._t?.pinBtn?.setAttribute('aria-expanded','false');p.remove();}
addEventListener('pointerdown',e=>{const p=$('.pinpop');if(p&&!p.contains(e.target)&&!e.target.closest?.('.dk-pin'))pinClose();},true);
function pinTo(t,corner){
  pinClose();if(!t||!DK.t[t.sec])return;
  if(corner){t.corner=corner;t.cornerOrder=++DK.order+Date.now()%1e6;t.el.classList.remove('min');}else t.corner=null;
  t.pinBtn.setAttribute('aria-pressed',String(!!corner));dockPins();dockSave();
  toast(corner?'Pinned '+t.label+' to the '+DK_CORNERS[corner]+' corner':'Unpinned '+t.label);
}
function dockRestore(){
  for(const sec of Object.keys(DK_DEF))if(DK.st[sec]?.open)dockOut(sec,true);
  for(const [id,p] of Object.entries(DK.st.tiles||{})){const w=WT.list.find(x=>x.id===id);if(w)wtTile(w,p);}
}

/* ==================== one click handler and the timers ==================== */
document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-mx]');if(!b||b.disabled||!b.closest('.mx'))return;
  const a=b.dataset.mx,id=b.dataset.id;e.preventDefault();
  const tileOf=()=>tiles.find(t=>t.el.contains(b));
  switch(a){
    case 'cc-close':ccClose();break;
    case 'cc-sec':if(b.dataset.sec!==CC.cur)ccShow(b.dataset.sec,e.detail>0);break;
    case 'cc-open':mdClose(true);ccOpen(b.dataset.sec||null);break;
    case 'dock':{const s=b.dataset.sec;ccClose();dockOut(s);break;}
    case 'dock-show':{const t=DK.t[b.dataset.sec];ccClose();if(t)jump(t);break;}
    case 'dock-back':{const t=DK.t[b.dataset.sec];if(t)closeTile(t);break;}
    case 'pin-to':pinTo(b.closest('.pinpop')?._t,b.dataset.corner);break;
    case 'procby':MC.procBy=b.dataset.by;mcProcsPaint();break;
    case 'kill':mcKill(+b.dataset.pid);break;
    case 'power':mcPower(+b.dataset.w);break;
    case 'adb-tab':AD.tab=b.dataset.t;dockPaint('android');break;
    case 'adb-conn':adConnect(id);break;
    case 'adb-disc':{const h=b.dataset.dev;AD.b.disconnect(h).then(()=>{toast('Disconnected');adRefresh();}).catch(err=>toast(mxErr(err),5000));break;}
    case 'pair-toggle':{AD.pairOpen=!AD.pairOpen;for(const f of document.querySelectorAll('.mx [data-fold=pair]'))f.classList.toggle('open',AD.pairOpen);
      for(const x of document.querySelectorAll('.mx [data-mx=pair-toggle][aria-expanded]'))x.setAttribute('aria-expanded',String(AD.pairOpen));
      if(AD.pairOpen){if(AD.tab!=='devices'&&tileOf()?.sec==='android'){AD.tab='devices';dockPaint('android');}
        setTimeout(()=>(b.closest('.ccs,.tile')||document).querySelector('[data-fold=pair].open input[name=name]')?.focus(),RM.matches?0:200);}
      break;}
    case 'pair-rm':{AD.pairs=AD.pairs.filter(p=>p.id!==id);store.set(AD_PAIRS,AD.pairs);adPaint();break;}
    case 'logcat':adLogcat(b.dataset.dev);break;
    case 'adb-build':adBuild();break;
    case 'adb-install':adInstall();break;
    case 'adb-files':{const d=adDevs().find(x=>x.serial===AD.target)||adDevs()[0];if(!d)break;AD.files=null;AD.fsel.clear();adPaint();
      AD.b.files(d.serial).then(f=>{AD.files=f;}).catch(err=>{AD.files=[];toast(mxErr(err),5000);}).finally(adPaint);break;}
    case 'adb-pull':adPull([...AD.fsel].map(i=>AD.files[i]?.path).filter(Boolean));break;
    case 'adb-pullpath':{const inp=b.parentElement.querySelector('[data-pullpath]'),v=inp.value.trim();
      if(!/^\/[^\n\r\0]+$/.test(v)){inp.classList.add('bad');inp.focus();toast('Type a path on the phone, like /sdcard/Download/report.pdf');break;}
      inp.classList.remove('bad');adPull([v]);break;}
    case 'jb-f':JB.f=b.dataset.f;jbPaint();break;
    case 'jb-refresh':jbRefresh();break;
    case 'jb-run':jbRun(id);break;
    case 'jb-pause':jbPause(id);break;
    case 'jb-log':jbLog(id);break;
    case 'wt-check':{const w=WT.list.find(x=>x.id===id);if(w)wtCheck(w,true);break;}
    case 'wt-pause':{const w=WT.list.find(x=>x.id===id);if(!w)break;w.paused=!w.paused;if(!w.paused)WT.st[id].nextAt=Math.max(WT.st[id].nextAt,Date.now()+3000);wtSave();wtSchedule();wtPaint(id);toast((w.paused?'Paused ':'Resumed ')+w.name);break;}
    case 'wt-diff':{const s=WT.st[id];if(s){s.showDiff=!s.showDiff;wtPaint(id);}break;}
    case 'wt-tile':{const w=WT.list.find(x=>x.id===id);if(!w)break;if(DK.w[id])closeTile(DK.w[id]);else{ccClose();const t=wtTile(w);ping(t);}break;}
    case 'wt-rm':wtRemove(id);break;
    case 'wt-form':{WT.formOpen=!WT.formOpen;for(const f of document.querySelectorAll('.mx [data-fold=watch]'))f.classList.toggle('open',WT.formOpen);
      for(const x of document.querySelectorAll('.mx [data-mx=wt-form][aria-expanded]'))x.setAttribute('aria-expanded',String(WT.formOpen));
      if(WT.formOpen)setTimeout(()=>(b.closest('.ccs,.tile')||document).querySelector('[data-fold=watch].open input[name=name]')?.focus(),RM.matches?0:200);break;}
  }
});
document.addEventListener('change',e=>{
  const t=e.target;if(!t.closest?.('.mx'))return;
  if(t.matches('[data-mxf]')){const i=+t.dataset.mxf;t.checked?AD.fsel.add(i):AD.fsel.delete(i);
    for(const b of document.querySelectorAll('.mx [data-mx=adb-pull]')){const n=AD.fsel.size;b.disabled=!n||AD.pulling;b.innerHTML=mxIc('down')+(n?`Pull ${n} file${n>1?'s':''}`:'Pull');}}
  else if(t.matches('[data-mxch=adb-target]')){AD.target=t.value;}
  else if(t.matches('[data-mxch=adb-proj]')){AD.proj=t.value;store.set('canvas-terminal-adb-proj',t.value);adPaint();}
});
document.addEventListener('submit',e=>{
  const f=e.target;if(!f.closest?.('.mx'))return;e.preventDefault();
  if(f.dataset.form==='pair')adPairSubmit(f);
  else if(f.dataset.form==='watch'){const w=wtAdd(f);if(!w)return;f.reset();f.cwd.value=front?.cwd||rootPath||'';WT.formOpen=false;
    for(const x of document.querySelectorAll('.mx [data-fold=watch]'))x.classList.remove('open');
    for(const x of document.querySelectorAll('.mx [data-mx=wt-form][aria-expanded]'))x.setAttribute('aria-expanded','false');
    wtPaint();toast('Watching '+w.name+' every '+w.every+' min');}
});
/* the countdowns ("in 2 d 21 h", "next 4:56", "2 min ago") tick once a second while one shows and Helm has the focus */
let mxTicker=0;
function mxTickSync(){
  const need=!mxAway()&&((CC.el&&(CC.cur==='jobs'||CC.cur==='watches'||CC.cur==='android'))||DK.t.jobs||DK.t.watches||Object.keys(DK.w).length);
  if(need&&!mxTicker)mxTicker=setInterval(()=>{
    for(const el of document.querySelectorAll('.mx [data-jnext]')){const j=JB.data?.list.find(x=>x.id===el.dataset.jnext);if(j){const t=jbNextText(j);if(el.textContent!==t)el.textContent=t;}}
    for(const el of document.querySelectorAll('.mx [data-wnext]')){const w=WT.list?.find(x=>x.id===el.dataset.wnext);if(w){const t=wtNext(w);if(el.textContent!==t)el.textContent=t;}}
    for(const el of document.querySelectorAll('.mx [data-ago]')){const t=mxAgo(+el.dataset.ago);if(el.textContent!==t)el.textContent=t;}},1000);
  else if(!need&&mxTicker){clearInterval(mxTicker);mxTicker=0;}
}
function mxSync(){mcSync();adSync();jbSync();mxTickSync();}
/* starts once the world is known (startDemo / startReal): the backends, the strip, saved watches and dock windows */
async function mxStart(){
  MC.b=mcBackend();AD.b=adBackend();JB.b=jbBackend();svInit();rmStart();
  /* the demo's saved pairings, as in the mockup (never a pairing code) */
  if(!AD.pairs)AD.pairs=REAL?[]:[{id:'p1',name:'Galaxy S23',ip:'192.168.1.57',port:40211},{id:'p2',name:'Lenovo Tab P12',ip:'192.168.1.63',port:35567},{id:'p3',name:'Pixel 8 Pro (Wi-Fi)',ip:'192.168.1.42',port:41239}];
  wtStart();
  requestAnimationFrame(()=>requestAnimationFrame(()=>{dockRestore();mxSync();}));
  if(!MC.b){log.info('machine','not available here');return;}
  const t0=performance.now();
  try{MC.info=await MC.b.info();}catch(e){log.warn('machine','info failed',{reason:mxErr(e)});return;}
  log.info('machine','ready',{ms:Math.round(performance.now()-t0),gpu:MC.info.gpu?MC.info.gpu.source:'none',elevated:!!MC.info.elevated});
  msBuild();
  for(const s of Object.keys(DK.t))dockPaint(s);
  mxSync();
}
/* the Control center buttons outside the app: the sidebar header and the rail (the app has its top bar's) */
for(const id of ['cc-btn','rail-cc'])document.getElementById(id)?.addEventListener('click',()=>ccToggle());
applySettings();
ckPills();ckTimerSync();
boot();
