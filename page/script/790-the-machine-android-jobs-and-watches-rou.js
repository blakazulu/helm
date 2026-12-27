/* ==================== the machine, Android, jobs and watches (round 10) ====================
   The user's pick combines all three mockup variants (mockups/round10-machine.html):
   - the strip (variant 1): four live sparklines (CPU, GPU, VRAM, GPU temperature) in the app's top bar, or in
     the sidebar's foot in the demo (two by two, never over a window); a click opens the Machine dropdown (graphs, top processes by VRAM
     or RAM with End, GPU power presets, "Open Control center");
   - the Control center (variant 3): one sheet like Settings with Machine, Android, Scheduled jobs and Watches,
     from the top bar's button (the sidebar header and the rail outside the app) or Ctrl+Shift+M;
   - dock windows (variant 2): each section pops out into a small window on the board, pinnable to a corner;
     closing it puts it back in the Control center. Each watch can also be a tiny tile on the board.
   Data: MC (machine), AD (Android), JB (jobs), WT (watches), each with one backend per world (the app's Rust,
   the demo). Sampling follows mcLevel(): nothing while Nova is in the background or
   minimized; one light sample a second while the strip shows; processes too while the dropdown, the Machine
   section or its window is open. Watches and the Windows tasks' own timers run regardless. Logs carry actions,
   counts, watts and times only: never watch output, task commands, pairing codes or device addresses. */
const MX_IC={
 phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
 clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
 chip:'<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx=".8"/><path d="M9 2.5v3M15 2.5v3M9 18.5v3M15 18.5v3M2.5 9h3M2.5 15h3M18.5 9h3M18.5 15h3"/>',
 eye:'<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
 play:'<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>',
 pause:'<path d="M9 6v12M15 6v12" stroke-width="2.6"/>',
 log:'<path d="M5 6h14M5 10h14M5 14h9M5 18h6"/>',
 x:'<path d="M7 7l10 10M17 7L7 17"/>',
 refresh:'<path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19 4.5V8h-3.5"/>',
 pin:'<path d="M9 3.5h6l-1 5.5 3.5 3.5h-11L10 9z"/><path d="M12 12.5v8"/>',
 down:'<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
 wifi:'<path d="M4 9.5a12 12 0 0 1 16 0M7 13a7.5 7.5 0 0 1 10 0M10 16.4a3 3 0 0 1 4 0"/><path d="M12 19.5h.01" stroke-width="3"/>',
 hammer:'<path d="M13.5 6.5l4 4M3.5 20.5l8.5-8.5M11 5.5l3-3 7.5 7.5-3 3z"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
 term:'<path d="M5 8l4 4-4 4M12 17h7"/>',
 img:'<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-5-5-8 8"/>',
 vid:'<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5l5-3v9l-5-3"/>',
 doc:'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
 shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6l8-3z"/>',
 warn:'<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
 diff:'<path d="M7 4v10M2 9h10M5 19h14"/>',
 popout:'<rect x="3.5" y="7.5" width="13" height="13" rx="2.5"/><path d="M13 3.5h7.5V11M20.5 3.5l-8 8"/>'};
const mxIc=(n,c='')=>`<svg class="ic ${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MX_IC[n]}</svg>`;
const GB=1073741824,MXMIN=60000;
const mxPad=n=>String(n).padStart(2,'0');
const mxHM=t=>{const d=new Date(t);return mxPad(d.getHours())+':'+mxPad(d.getMinutes());};
const MX_WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function mxAbs(t){const d=new Date(t),n=new Date(),same=(a,b)=>a.toDateString()===b.toDateString();if(same(d,n))return 'today '+mxHM(t);
  const tm=new Date(n);tm.setDate(n.getDate()+1);if(same(d,tm))return 'tomorrow '+mxHM(t);
  const y=new Date(n);y.setDate(n.getDate()-1);if(same(d,y))return 'yesterday '+mxHM(t);
  if(Math.abs(t-Date.now())<6*864e5)return MX_WD[d.getDay()]+' '+mxHM(t);
  return d.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' '+mxHM(t);}
function mxIn(ms){const s=Math.max(0,Math.ceil(ms/1000));if(s<600)return Math.floor(s/60)+':'+mxPad(s%60);const m=Math.round(s/60);if(m<60)return m+' min';
  const h=Math.floor(m/60);if(h<24)return h+' h '+(m%60)+' m';return Math.floor(h/24)+' d '+(h%24)+' h';}
function mxAgo(t){const s=Math.max(0,Math.round((Date.now()-t)/1000));if(s<5)return 'just now';if(s<60)return s+' s ago';const m=Math.floor(s/60);if(m<60)return m+' min ago';
  const h=Math.floor(m/60);if(h<24)return h+' h ago';const d=Math.floor(h/24);return d===1?'yesterday':d+' days ago';}
const mxSize=b=>b>=GB?(b/GB).toFixed(1)+' GB':b>=1048576?Math.round(b/1048576)+' MB':Math.max(1,Math.round(b/1024))+' KB';
/* Nova in the background or minimized: nothing samples */
const mxAway=()=>document.hidden||!document.hasFocus();
const mxErr=e=>e?.message||String(e);

/* @cron-start (pure: the next time a 5-field cron expression fires, local time; e2e/tests/machine.spec.ts tests it) */
function cronField(s,lo,hi){
  const set=new Set();
  for(const part of String(s).split(',')){
    const [r,stepS]=part.split('/');const step=stepS==null?1:parseInt(stepS,10);if(!(step>0))return null;
    let a,b;if(r==='*'){a=lo;b=hi;}else if(r.includes('-')){[a,b]=r.split('-').map(x=>parseInt(x,10));}else{a=parseInt(r,10);b=stepS==null?a:hi;}
    if(!Number.isFinite(a)||!Number.isFinite(b)||a<lo||b>hi||a>b)return null;
    for(let v=a;v<=b;v+=step)set.add(v);}
  return set;
}
function cronNext(expr,from=Date.now()){
  const f=String(expr||'').trim().split(/\s+/);if(f.length!==5)return null;
  const mi=cronField(f[0],0,59),ho=cronField(f[1],0,23),dm=cronField(f[2],1,31),mo=cronField(f[3],1,12),dw0=cronField(f[4],0,7);
  if(!mi||!ho||!dm||!mo||!dw0)return null;
  const dw=new Set([...dw0].map(v=>v%7)),dmAll=f[2]==='*',dwAll=f[4]==='*';
  const dayOk=d=>dmAll&&dwAll?true:dmAll?dw.has(d.getDay()):dwAll?dm.has(d.getDate()):dm.has(d.getDate())||dw.has(d.getDay());
  const d=new Date(from);d.setSeconds(0,0);d.setMinutes(d.getMinutes()+1);
  for(let i=0;i<200000;i++){
    if(!mo.has(d.getMonth()+1)){d.setMonth(d.getMonth()+1,1);d.setHours(0,0,0,0);continue;}
    if(!dayOk(d)){d.setDate(d.getDate()+1);d.setHours(0,0,0,0);continue;}
    if(!ho.has(d.getHours())){d.setHours(d.getHours()+1,0,0,0);continue;}
    if(!mi.has(d.getMinutes())){d.setMinutes(d.getMinutes()+1,0,0);continue;}
    return d.getTime();}
  return null;
}
/* @cron-end */

/* ---------------- the machine: data ---------------- */
const MX_MET={cpu:{name:'CPU',c:'#0A84FF',rgb:'10,132,255'},ram:{name:'Memory',c:'#64D2FF',cl:'#1489B8',rgb:'100,210,255'},gpu:{name:'GPU',c:'#30D158',cl:'#1E9E45',rgb:'48,209,88'},
  vram:{name:'VRAM',c:'#BF5AF2',rgb:'191,90,242'},gpuT:{name:'Temps',c:'#FF9F0A',cl:'#D97A00',rgb:'255,159,10'},pw:{name:'Power',c:'#FFD60A',cl:'#B88E00',rgb:'255,214,10'}};
const MS_LBL={cpu:'CPU',gpu:'GPU',vram:'VRAM',gpuT:'GPU TEMP',ram:'MEM'};
const MC={b:null,info:null,cur:{},hist:{cpu:[],ram:[],gpu:[],vram:[],gpuT:[],pw:[]},at:0,timer:0,inFlight:false,calls:0,procCalls:0,procs:null,procAt:0,
  procBy:'vram',limit:null,setting:0,powerErr:null,raf:0,drawn:-1,ms:null,drop:null,err:null};
const mcFmt={cpu:v=>Math.round(v)+'%',gpu:v=>Math.round(v)+'%',ram:v=>v.toFixed(1)+' GB',vram:v=>v.toFixed(1)+' GB',gpuT:v=>Math.round(v)+'°C',pw:v=>Math.round(v)+' W'};
const msFmt={cpu:v=>Math.round(v)+'%',gpu:v=>Math.round(v)+'%',ram:v=>v.toFixed(1)+' GB',vram:v=>v.toFixed(1)+' GB',gpuT:v=>Math.round(v)+'°'};
function mcMax(k){const i=MC.info,g=i?.gpu;
  return {cpu:100,gpu:100,gpuT:100,ram:(i?.ramTotal||GB)/GB,vram:(g?.vramTotal||GB)/GB,pw:Math.max(g?.powerMaxW||0,g?.powerDefaultW||0,MC.limit||0)||300}[k];}
function mcPush(s){
  const c=MC.cur;c.cpu=s.cpu;c.ram=s.ramUsed/GB;
  if(s.gpu){c.gpu=s.gpu.load;c.vram=s.gpu.vramUsed/GB;c.gpuT=s.gpu.temp??null;c.pw=s.gpu.powerW??null;if(s.gpu.limitW)MC.limit=s.gpu.limitW;}
  /* a CPU temperature only where machine.rs reads one (MC.info.cpuTemp; none today), for Nova AI's machine entry */
  c.cpuT=typeof s.cpuTemp==='number'?s.cpuTemp:null;
  for(const k in MC.hist){const v=c[k];if(v==null)continue;const a=MC.hist[k];a.push(v);if(a.length>96)a.shift();}
  MC.at=performance.now();
}
/* 0: nothing, 1: the strip (one light sample a second), 2: processes too (the dropdown, the Machine section or window) */
function mcLevel(){
  if(!MC.b||!MC.info||mxAway())return 0;
  if(MC.drop||(CC.el&&CC.cur==='machine'&&!DK.t.machine)||(DK.t.machine&&!away(DK.t.machine)))return 2;
  return MC.ms&&MC.ms.isConnected&&MC.ms.offsetParent?1:0;
}
function mcSync(){
  const lv=mcLevel();
  if(lv&&!MC.timer&&!MC.inFlight)MC.timer=setTimeout(mcTick,0);
  else if(!lv&&MC.timer){clearTimeout(MC.timer);MC.timer=0;}
  mcAnim();
}
async function mcTick(){
  MC.timer=0;const lv=mcLevel();if(!lv)return;
  MC.inFlight=true;MC.calls++;
  try{mcPush(await MC.b.sample(lv));MC.err=null;}catch(e){if(!MC.err)log.warn('machine','sample failed',{reason:mxErr(e)});MC.err=mxErr(e);}
  /* the level again: the view that wanted processes may have closed while the sample was on its way */
  if(lv===2&&mcLevel()===2&&Date.now()-MC.procAt>=MC.b.procMs){MC.procAt=Date.now();MC.procCalls++;
    try{MC.procs=await MC.b.procs();}catch(e){log.warn('machine','process list failed',{reason:mxErr(e)});}
    mcProcsPaint();}
  MC.inFlight=false;
  mcPaint();
  const nl=mcLevel();if(nl)MC.timer=setTimeout(mcTick,MC.b.rate);
  mcAnim();
}
addEventListener('focus',()=>mxSync());addEventListener('blur',()=>mxSync());document.addEventListener('visibilitychange',()=>mxSync());

/* ---- backends: the app's Rust, the demo ---- */
function mcBackend(){
  if(IN_TAURI)return{kind:'tauri',rate:1000,procMs:1500,info:()=>desktop.nova.machineInfo(),sample:()=>desktop.nova.machineSample(),
    procs:()=>desktop.nova.machineProcs(12),kill:p=>desktop.nova.machineKill(p.pid,p.name,p.started),power:w=>desktop.nova.machinePower(w)};
  return mcDemoBackend();
}
/* the demo: the machine the mockups show (Ryzen 9 9900X3D, 48 GB, RTX 5070 Ti 16 GB, 300 W), simulated */
function mcDemoBackend(){
  const S={t:0,cap:300,cur:{cpu:12,gpu:5,gpuT:45,pw:40},procs:[
    {pid:18244,name:'python.exe',path:'ComfyUI, main.py --listen',vram:8.9,ram:6.2},{pid:9120,name:'ollama.exe',path:'llama3.2:3b loaded',vram:2.6,ram:.8},
    {pid:6604,name:'chrome.exe',path:'Chrome, 31 tabs',vram:.7,ram:4.8},{pid:1388,name:'dwm.exe',path:'Desktop Window Manager',vram:.5,ram:.2,sys:'Windows needs this process'},
    {pid:14520,name:'Code.exe',path:'VS Code, nebula-app',vram:.3,ram:2.1},{pid:11780,name:'nova.exe',path:'Nova (this app)',vram:.2,ram:.6,sys:'This is Nova'},
    {pid:4412,name:'vmmemWSL',path:'WSL 2: Ubuntu, Docker',vram:0,ram:3.9},{pid:22108,name:'java.exe',path:'Gradle daemon 8.10',vram:0,ram:1.4},
    {pid:20032,name:'node.exe',path:'vite dev server :5173',vram:0,ram:.9},{pid:21456,name:'claude.exe',path:'Claude Code, nebula-app',vram:0,ram:.7}]};
  const sum=k=>S.procs.reduce((a,p)=>a+(p[k]||0),0);
  return{kind:'demo',rate:1000,procMs:1000,
    info:async()=>({cpuName:'AMD Ryzen 9 9900X3D 12-Core Processor',cores:12,threads:24,ramTotal:48*GB,cpuTemp:false,elevated:true,pid:11780,sandbox:false,
      gpu:{name:'NVIDIA GeForce RTX 5070 Ti',vramTotal:16*GB,powerDefaultW:300,powerMinW:150,powerMaxW:350,presets:[180,270,300],source:'demo'},gpuNote:null}),
    async sample(){const t=S.t++,c=S.cur,gen=S.procs.some(p=>p.pid===18244)&&(t%40)<26,ol=S.procs.some(p=>p.pid===9120)&&(t%23===5||t%23===6);
      c.gpu+=((gen?94+Math.random()*5:ol?36+Math.random()*14:2+Math.random()*5)-c.gpu)*.7;
      c.pw=Math.max(16,Math.min(S.cap,22+c.gpu/100*(Math.min(S.cap,292)-22)+(Math.random()*6-3)));c.gpuT+=((33+c.pw*.128)-c.gpuT)*.14;
      c.cpu+=((7+Math.random()*9+(gen?3:0))-c.cpu)*.6;
      return{cpu:c.cpu,ramUsed:(6.1+sum('ram'))*GB,ramTotal:48*GB,gpu:{load:c.gpu,vramUsed:(.3+sum('vram'))*GB,vramTotal:16*GB,temp:c.gpuT,powerW:c.pw,limitW:S.cap}};},
    procs:async()=>({list:S.procs.map(p=>({pid:p.pid,name:p.name,ram:p.ram*GB,vram:p.vram*GB,cpu:p.pid===18244?18:p.pid===6604?3:1,path:p.path,sys:p.sys||null})),total:212,vram:true}),
    kill:async p=>{await new Promise(r=>setTimeout(r,260));S.procs=S.procs.filter(x=>x.pid!==p.pid);return{ended:1};},
    power:async w=>{await new Promise(r=>setTimeout(r,650));S.cap=w;return w;}};
}

/* ---- charts: one canvas per metric; the newest sample slides in over a second in the dropdown and the Control
   center (frac < 1), the strip and dock windows step once per sample ---- */
function mxChart(c,frac){
  const w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;const dpr=devicePixelRatio||1;
  if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);}
  const g=c.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
  const keys=c.dataset.chart.split(','),big=c.hasAttribute('data-big'),spark=c.hasAttribute('data-spark'),n=big?60:28,step=w/(n-1),padT=big?6:2,padB=1;
  if(big){g.strokeStyle=lookLit()?'rgba(20,21,42,.08)':'rgba(255,255,255,.05)';g.lineWidth=1;for(const q of [.25,.5,.75]){const y=Math.round(padT+(h-padT-padB)*q)+.5;g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();}}
  keys.forEach((k,ki)=>{const arr=MC.hist[k],m=MX_MET[k],L=arr.length-1;if(!arr||L<1)return;const mx=mcMax(k);
    const pts=[];for(let j=0;j<=n+1&&L-j>=0;j++){const v=arr[L-j];pts.push([w+(1-frac)*step-j*step-(big?5:1),h-padB-clamp(0,v/mx,1)*(h-padT-padB)]);}
    pts.reverse();if(pts.length<2)return;
    const path=()=>{g.beginPath();g.moveTo(pts[0][0],pts[0][1]);for(let i=1;i<pts.length-1;i++){const x=(pts[i][0]+pts[i+1][0])/2,y=(pts[i][1]+pts[i+1][1])/2;g.quadraticCurveTo(pts[i][0],pts[i][1],x,y);}g.lineTo(pts[pts.length-1][0],pts[pts.length-1][1]);};
    if(ki===0){path();g.lineTo(pts[pts.length-1][0],h);g.lineTo(pts[0][0],h);g.closePath();const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,`rgba(${m.rgb},${big?.32:spark?.35:.4})`);gr.addColorStop(1,`rgba(${m.rgb},0)`);g.fillStyle=gr;g.fill();}
    path();g.strokeStyle=ki?'rgba(255,55,95,.85)':lookLit()&&m.cl||m.c;g.lineWidth=big?1.75:1.4;g.lineJoin='round';g.stroke();
    if(big){const v=L>0?arr[L-1]+(arr[L]-arr[L-1])*frac:arr[L],y=h-padB-clamp(0,v/mx,1)*(h-padT-padB);
      g.fillStyle=`rgba(${m.rgb},.25)`;g.beginPath();g.arc(w-5,y,5,0,7);g.fill();g.fillStyle=m.c;g.beginPath();g.arc(w-5,y,2.4,0,7);g.fill();}});
}
/* the sliding big charts: a frame loop only while the dropdown or the Machine section shows, and only until the
   newest sample has arrived (then it waits for the next one) */
function mcAnim(){
  const on=!RM.matches&&mcLevel()===2&&(MC.drop||(CC.el&&CC.cur==='machine'));
  if(!on){if(MC.raf){cancelAnimationFrame(MC.raf);MC.raf=0;}return;}
  if(MC.raf)return;
  const loop=now=>{MC.raf=0;if(!(!RM.matches&&mcLevel()===2&&(MC.drop||(CC.el&&CC.cur==='machine'))))return;
    const frac=Math.min(1,(now-MC.at)/1000);mcBig(frac);
    /* the newest sample has landed: no frames until the next one (mcTick calls mcAnim again) */
    if(frac<1)MC.raf=requestAnimationFrame(loop);};
  MC.raf=requestAnimationFrame(loop);
}
const mcBigCanvases=()=>[...(MC.drop?MC.drop.querySelectorAll('canvas[data-chart]'):[]),...(CC.el&&CC.cur==='machine'?CC.el.querySelectorAll('.pf-body canvas[data-chart]'):[])];
function mcBig(frac){for(const c of mcBigCanvases())mxChart(c,frac);}
/* values and the charts that step: after each sample */
function mcPaint(){
  const c=MC.cur,hot={cpu:c.cpu>=90,gpu:c.gpu>=95,gpuT:c.gpuT>=80};
  if(MC.ms){for(const el of MC.ms.querySelectorAll('[data-msv]')){const k=el.dataset.msv,v=c[k];const t=v==null?'--':msFmt[k](v);if(el.textContent!==t)el.textContent=t;}
    for(const el of MC.ms.querySelectorAll('.ms-c'))el.classList.toggle('hot',!!hot[el.dataset.k]);
    for(const cv of MC.ms.querySelectorAll('canvas'))mxChart(cv,1);
    MC.ms.dataset.tip=mcStripTitle();}
  for(const el of document.querySelectorAll('.mx [data-mv]')){const k=el.dataset.mv;let t;
    if(k==='cap')t=MC.limit!=null?Math.round(MC.limit)+' W':'--';else{const v=c[k];t=v==null?'--':mcFmt[k](v);}
    if(el.textContent!==t)el.textContent=t;}
  const dk=DK.t.machine;if(dk)for(const cv of dk.body.querySelectorAll('canvas[data-chart]'))mxChart(cv,1);
  if(RM.matches||!MC.drop&&!(CC.el&&CC.cur==='machine'))mcBig(1);
  ccBadges();
}
function mcStripTitle(){const c=MC.cur,g=MC.info?.gpu;
  return 'Machine: CPU '+(c.cpu==null?'--':Math.round(c.cpu)+'%')+(g?', GPU '+(c.gpu==null?'--':Math.round(c.gpu)+'%')+', VRAM '+(c.vram==null?'--':c.vram.toFixed(1)+' GB')+', GPU '+(c.gpuT==null?'--':Math.round(c.gpuT)+'°C'):', memory '+(c.ram==null?'--':c.ram.toFixed(1)+' GB'))+'. Click for the dashboard';}
const mxCpu=n=>String(n||'CPU').replace(/\s+\d+-Core Processor\s*$/i,'').replace(/^AMD |^Intel\(R\) Core\(TM\) /,'').replace(/\s+/g,' ').trim();
const mcHw=()=>{const i=MC.info;if(!i)return '';const g=i.gpu;
  return [mxCpu(i.cpuName)+(i.cores?` (${i.cores} cores, ${i.threads} threads)`:''),g?g.name.replace(/^NVIDIA (GeForce )?/,'')+' '+Math.round(g.vramTotal/GB)+' GB':null,Math.round(i.ramTotal/GB)+' GB memory'].filter(Boolean).join(', ');};

/* ---- the strip ---- */
function msBuild(){
  if(MC.ms)MC.ms.remove();
  const el=document.createElement('button');el.className='ms';el.id='ms';el.type='button';el.setAttribute('aria-haspopup','dialog');el.setAttribute('aria-expanded','false');
  const keys=MC.info.gpu?['cpu','gpu','vram','gpuT']:['cpu','ram'];
  el.innerHTML=keys.map(k=>`<span class="ms-c" data-k="${k}" style="--c:${MX_MET[k==='gpuT'?'gpuT':k].c}"><span class="ms-l"><small>${MS_LBL[k]}</small><b data-msv="${k}">--</b></span><canvas data-chart="${k}" data-spark aria-hidden="true"></canvas></span>`).join('');
  /* with the Control center open (the top bar stays usable), the sheet closes at once and the dropdown opens */
  el.addEventListener('click',()=>{if(CC.el){ccClose(true);mdOpen();return;}MC.drop?mdClose():mdOpen();});
  /* in the sidebar's foot (bottom left), above Drop a folder for Claude, never over a window */
  $('#side-full .side-foot').prepend(el);
  MC.ms=el;el.dataset.tip=mcStripTitle();
}

/* ---- the Machine renderers: the dropdown, the Control center and the dock window share them ---- */
function mcCards(where){
  const i=MC.info,g=i?.gpu,big=where!=='dock';
  const card=(k,sub,chart=k)=>`<div class="mc" style="--c:${MX_MET[k].c}"><div class="mc-h"><i></i>${MX_MET[k].name}<b data-mv="${k}">--</b></div>${sub!=null&&big?`<div class="mc-s">${sub}</div>`:''}<canvas data-chart="${chart}"${big?' data-big':''} aria-hidden="true"></canvas></div>`;
  const cpuName=esc(mxCpu(i?.cpuName));
  const noTemp='<span data-tip="Windows gives no reliable CPU temperature without an extra driver">CPU temperature not available</span>';
  if(!g)return card('cpu',cpuName)+card('ram',`of ${Math.round((i?.ramTotal||0)/GB)} GB`)+
    `<div class="mc nogpu"><div class="note warn">${mxIc('warn')}<span>${esc(i?.gpuNote||'No NVIDIA GPU found')}. GPU load, VRAM, temperature and power need an NVIDIA card and its driver.</span></div></div>`;
  const gname=esc(g.name.replace(/^NVIDIA (GeForce )?/,''));
  if(where==='dock')return [card('cpu'),card('gpu'),card('ram'),card('vram'),card('gpuT'),card('pw')].join('');
  return [card('cpu',cpuName),card('ram',`of ${Math.round(i.ramTotal/GB)} GB`),card('gpu',`${gname}, <span data-mv="gpuT"></span>`),
    card('vram',`of ${Math.round(g.vramTotal/GB)} GB`),card('pw',`limit <span data-mv="cap"></span>`),card('gpuT','GPU, '+noTemp)].join('');
}
function mcProcsHead(){
  const v=MC.procs&&!MC.procs.vram;const by=v?'ram':MC.procBy;
  return `Top processes<span class="sp"></span><div class="seg" role="group" aria-label="Sort processes by">${v?'':`<button data-mx="procby" data-by="vram" aria-pressed="${by==='vram'}">VRAM</button>`}<button data-mx="procby" data-by="ram" aria-pressed="${by==='ram'}">RAM</button></div>`;
}
function mcProcsList(n){
  const P=MC.procs;if(!P)return null;const by=P.vram?MC.procBy:'ram';
  return{by,list:P.list.filter(p=>p[by]>0).sort((a,b)=>b[by]-a[by]).slice(0,n),max:by==='vram'?(MC.info?.gpu?.vramTotal||GB):(MC.info?.ramTotal||GB),col:by==='vram'?MX_MET.vram.c:MX_MET.ram.c};
}
const mcProcSub=p=>(p.path&&MC.b?.kind==='demo'?p.path+', ':'')+'PID '+p.pid+(p.cpu>=1?', '+Math.round(p.cpu)+'% CPU':'');
function mcProcRow(p,L){return `<div class="pr" data-pid="${p.pid}" style="--c:${L.col}"><div class="pn"><b>${esc(p.name)}</b><small${p.path?` data-tip="${esc(p.path)}"`:''}>${esc(mcProcSub(p))}</small></div>
    <div class="pbar"><i style="--p:${clamp(0,p[L.by]/L.max*2.2,1).toFixed(3)}"></i></div><span class="pv">${mxSize(p[L.by])}</span>
    <button class="kill" data-mx="kill" data-pid="${p.pid}" ${p.sys?`disabled data-tip="${esc(p.sys)}"`:`title="End ${esc(p.name)}"`} aria-label="End ${esc(p.name)}">${mxIc('x')}</button></div>`;}
function mcProcsHTML(n){
  const L=mcProcsList(n);if(!L)return `<div class="empty">Reading processes…</div>`;
  if(!L.list.length)return `<div class="empty">${L.by==='vram'?'No process is using the GPU\'s memory':'No processes'}</div>`;
  return `<div class="procs">${L.list.map(p=>mcProcRow(p,L)).join('')}</div>`;
}
/* the rows are kept by process id and updated in place (values, bars, order), never rebuilt, so a pointer on a
   row or the focus on its End button stays put; a list whose End button has the focus waits for the next round */
function mcProcsPaint(){
  for(const box of document.querySelectorAll('.mx [data-procs]')){
    const L=mcProcsList(+box.dataset.procs||5),ul=box.querySelector(':scope>.procs');
    if(!L||!L.list.length||!ul){const h=mcProcsHTML(+box.dataset.procs||5);if(box.innerHTML!==h)box.innerHTML=h;continue;}
    if(ul.contains(document.activeElement)&&document.activeElement.matches('.kill'))continue;
    const have=new Map([...ul.children].map(r=>[+r.dataset.pid,r]));const keep=new Set(L.list.map(p=>p.pid));
    for(const [pid,r] of have)if(!keep.has(pid)){r.remove();have.delete(pid);}
    L.list.forEach((p,i)=>{let r=have.get(p.pid);
      if(!r){const t=document.createElement('div');t.innerHTML=mcProcRow(p,L);r=t.firstElementChild;}
      else{r.style.setProperty('--c',L.col);const sub=r.querySelector('.pn small'),st=mcProcSub(p);if(sub.textContent!==st)sub.textContent=st;
        const v=mxSize(p[L.by]),pv=r.querySelector('.pv');if(pv.textContent!==v)pv.textContent=v;
        r.querySelector('.pbar i').style.setProperty('--p',clamp(0,p[L.by]/L.max*2.2,1).toFixed(3));
        const k=r.querySelector('.kill'),dis=!!p.sys;if(k.disabled!==dis){k.disabled=dis;k.dataset.tip=p.sys||'End '+p.name;}}
      if(ul.children[i]!==r)ul.insertBefore(r,ul.children[i]||null);});}
  for(const s of document.querySelectorAll('.mx [data-prochead]')){const h=mcProcsHead();if(s.innerHTML!==h)s.innerHTML=h;}
}
const mcCanSet=()=>!!MC.info&&(MC.info.sandbox||MC.info.elevated||MC.b?.kind==='demo');
function mcPowerHTML(style){
  const g=MC.info?.gpu;if(!g)return `<div class="note">${mxIc('warn')}<span>No NVIDIA GPU, so there is no power limit to set.</span></div>`;
  const ps=g.presets||[];if(!ps.length)return `<div class="note">${mxIc('warn')}<span>This card does not report its power limits.</span></div>`;
  /* the card's floor can lift the lower presets (a 5070 Ti takes 250 to 300 W, so 60% is 250 W): the label says what it really is */
  const def=g.powerDefaultW||ps[ps.length-1],nm=i=>i===ps.length-1?'Default':i===0?'Quiet':'Balanced',pct=ps.map((w,i)=>i===ps.length-1?'100%':Math.round(w/def*100)+'%'),can=mcCanSet(),on=w=>MC.limit!=null&&Math.abs(MC.limit-w)<3;
  let h=style==='seg'?`<div class="pw-seg"><div class="seg" role="group" aria-label="GPU power limit">${ps.map((w,i)=>`<button data-mx="power" data-w="${w}" aria-pressed="${on(w)}" ${can&&!MC.setting?'':'disabled'} data-tip="${nm(i)}: ${w} W">${MC.setting===w?'<span class="spin"></span> ':''}${i===ps.length-1?'Default':pct[i]}<span class="n">${w} W</span></button>`).join('')}</div></div>`
    :`<div class="pw-list">${ps.map((w,i)=>`<button class="pw-card" data-mx="power" data-w="${w}" aria-pressed="${on(w)}" ${can&&!MC.setting?'':'disabled'}><b>${pct[i]}</b><span>${nm(i)}, ${w} W</span>${MC.setting===w?'<i class="spin"></i>':on(w)?mxIc('check','ok'):'<i></i>'}</button>`).join('')}</div>`;
  if(MC.powerErr)h+=`<div class="note err pw-note" data-power-err>${mxIc('warn')}<span>${esc(MC.powerErr)}</span></div>`;
  else if(!can)h+=`<div class="note warn pw-note" data-power-err>${mxIc('shield')}<span>Nova is not running as administrator, and changing the GPU power limit needs it. Turn on Settings &gt; General &gt; Start as administrator, then restart Nova.</span></div>`;
  else if(style!=='seg')h+=`<div class="note pw-note">${mxIc('shield')}<span>Sets the card's limit through the NVIDIA driver, as administrator. It goes back to ${Math.round(g.powerDefaultW||ps[2])} W when the PC restarts.</span></div>`;
  return h;
}
function mcPowerPaint(){for(const box of document.querySelectorAll('.mx [data-power]')){const h=mcPowerHTML(box.dataset.power);if(box.innerHTML!==h)box.innerHTML=h;}}
function mcMachineHTML(where){
  if(!MC.b)return `<div class="cc-card pad"><div class="note">${mxIc('warn')}<span>The machine view needs the Nova app.</span></div></div>`;
  if(!MC.info)return `<div class="empty">Reading the machine…</div>`;
  if(where==='dock')return `<div class="mgrid g2">${mcCards('dock')}</div>
    <div class="row-t">GPU power limit<span class="sp"></span><span class="sub" data-mv="cap"></span></div><div data-power="seg"></div>
    <div class="row-t" data-prochead></div><div class="cq" data-procs="5"></div>`;
  return `<div class="mgrid mbig">${mcCards('cc')}</div>
    <div class="cols2"><div><div class="cc-t" data-prochead></div><div class="cc-card cq" data-procs="7"></div></div>
    <div><div class="cc-t">GPU power limit<span class="sp"></span><small>${MC.info.gpu?'drawing <span data-mv="pw"></span> of <span data-mv="cap"></span>':''}</small></div><div class="cc-card pad" data-power="list"></div></div></div>`;
}
/* the heads hold their own row (the seg re-renders in place) */
function mcFill(root){
  for(const s of root.querySelectorAll('[data-prochead]'))s.innerHTML=mcProcsHead();
  for(const b of root.querySelectorAll('[data-procs]'))b.innerHTML=mcProcsHTML(+b.dataset.procs||5);
  for(const b of root.querySelectorAll('[data-power]'))b.innerHTML=mcPowerHTML(b.dataset.power);
}
async function mcKill(pid){
  const p=MC.procs?.list.find(x=>x.pid===pid);if(!p||p.sys)return;
  const frees=[p.vram>0?mxSize(p.vram)+' of VRAM':'',p.ram>0?mxSize(p.ram)+' of memory':''].filter(Boolean).join(' and ');
  const r=await askChoice('End '+p.name+'?','PID '+p.pid+(frees?'. This frees about '+frees:'')+'. Anything it has not saved is lost, and the programs it started end with it.',[['cancel','Cancel',false,true],['end','End process',true]],document.body);
  if(r!=='end')return;
  try{const d=await MC.b.kill(p);log.info('machine','process ended',{name:p.name,ended:d.ended});
    toast('Ended '+p.name+(d.ended>1?' and '+(d.ended-1)+' program'+(d.ended>2?'s':'')+' it started':''));
    if(MC.procs)MC.procs.list=MC.procs.list.filter(x=>x.pid!==pid);mcProcsPaint();MC.procAt=0;}
  catch(e){log.warn('machine','end process failed',{name:p.name,reason:mxErr(e)});toast(mxErr(e),6000);}
}
async function mcPower(w){
  const g=MC.info?.gpu;if(!g||MC.setting)return;const ps=g.presets||[],i=ps.indexOf(w),def=Math.round(g.powerDefaultW||w);
  const r=await askChoice('Set the GPU power limit to '+w+' W?',i===ps.length-1?g.name+' goes back to its default limit, '+w+' W.':
    g.name+' will draw at most '+w+' W ('+Math.round(w/def*100)+'% of its '+def+' W default) until you change it or the PC restarts. Long runs take longer; the PC stays cooler, quieter and usable.',
    [['cancel','Cancel',false,true],['set','Set '+w+' W',true]],document.body);
  if(r!=='set')return;
  MC.setting=w;MC.powerErr=null;mcPowerPaint();
  try{const got=await MC.b.power(w);MC.limit=got;log.info('machine','power limit set',{watts:w});toast('GPU power limit '+Math.round(got)+' W');}
  catch(e){MC.powerErr=mxErr(e);log.warn('machine','power limit failed',{watts:w});toast(MC.powerErr,6000);}
  finally{MC.setting=0;mcPowerPaint();mcPaint();}
}

/* ---- the dropdown under the strip ---- */
function mdOpen(){
  if(MC.drop||!MC.info||dialogOpen)return;closeMenu(true);
  const el=document.createElement('div');el.className='mdrop mx';el.setAttribute('role','dialog');el.setAttribute('aria-label','Machine');
  el.innerHTML=`<div class="md-h"><b>Machine</b><span>${esc(mcHw())}</span></div><div class="mgrid">${mcCards('drop')}</div>
    <div class="md-2"><section><div class="md-t" data-prochead></div><div class="cq" data-procs="5"></div></section>
    <section><div class="md-t">GPU power limit<span class="sp"></span><small>${MC.info.gpu?'<span data-mv="pw"></span> now':''}</small></div><div data-power="list"></div></section></div>
    <div class="md-f"><button class="mini" data-mx="cc-open" data-sec="machine"${hkAttrs('app.control','Open Control center')}>Open Control center</button></div>`;
  document.body.appendChild(el);MC.drop=el;mcFill(el);
  const r=MC.ms.getBoundingClientRect(),up=r.top>innerHeight/2;
  /* from the sidebar foot it grows from the strip's left end */
  el.classList.add('left');el.style.left=Math.max(12,r.left)+'px';
  if(up){el.classList.add('up');el.style.bottom=(innerHeight-r.top+6)+'px';el.style.maxHeight=Math.max(200,r.top-18)+'px';}
  else{el.style.top=(r.bottom+6)+'px';el.style.maxHeight=Math.max(200,innerHeight-r.bottom-18)+'px';}
  MC.ms.setAttribute('aria-expanded','true');
  requestAnimationFrame(()=>{if(MC.drop===el)el.classList.add('on');});
  MC.procAt=0;mcPaint();mcSync();
  log.debug('machine','dashboard opened');
}
function mdClose(now){
  const el=MC.drop;if(!el)return;MC.drop=null;MC.ms?.setAttribute('aria-expanded','false');
  if(now||RM.matches)el.remove();else{el.classList.remove('on');el.classList.add('out');setTimeout(()=>el.remove(),150);}
  mcSync();
}
addEventListener('pointerdown',e=>{if(MC.drop&&!MC.drop.contains(e.target)&&!MC.ms?.contains(e.target)&&!e.target.closest?.('.dlg,.dlg-scrim'))mdClose();},true);

/* ==================== Android ==================== */
const AD_PAIRS='canvas-terminal-adb-pairs';
const AD={b:null,state:null,timer:0,loading:false,projects:null,proj:store.get('canvas-terminal-adb-proj'),target:null,pairs:store.get(AD_PAIRS)||null,conn:{},
  files:null,fsel:new Set(),pulling:false,installing:false,tab:'devices',bat:{},batAt:0,pairBusy:false};
function adBackend(){
  if(IN_TAURI)return{kind:'tauri',state:()=>desktop.nova.adbState(),battery:s=>desktop.nova.adbBattery(s),pair:(h,c)=>desktop.nova.adbPair(h,c),connect:h=>desktop.nova.adbConnect(h),
    disconnect:h=>desktop.nova.adbDisconnect(h),install:(s,a,id)=>desktop.nova.adbInstall(s,a,id),files:s=>desktop.nova.adbFiles(s),pull:(s,r,d)=>desktop.nova.adbPull(s,r,d),
    projects:t=>desktop.nova.androidProjects(t)};
  /* the demo: a Pixel on USB, three saved pairings (one fails once), a React Native project */
  const D={devices:[{serial:'3A281FDJH00B3K',state:'device',model:'Pixel 8 Pro',product:'husky',via:'usb'}],failOnce:true,
    files:[{path:'/sdcard/DCIM/Camera/PXL_20261127_101532.jpg',size:3.4e6,date:'2026-11-27 10:15'},{path:'/sdcard/Movies/Screen recordings/Screen_Recording_20261127_134410.mp4',size:41.2e6,date:'2026-11-27 13:44'},
      {path:'/sdcard/Download/crash-report-1127.txt',size:12e3,date:'2026-11-27 12:20'},{path:'/sdcard/Pictures/Screenshots/Screenshot_20261127-115902.png',size:1.1e6,date:'2026-11-27 11:59'}]};
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  return{kind:'demo',state:async()=>({path:'adb',version:'35.0.2',devices:D.devices.slice(),note:null}),battery:async s=>s.includes(':')?64:82,
    pair:async()=>{await wait(1100);},connect:async h=>{await wait(1000);if(h.startsWith('192.168.1.63')&&D.failOnce){D.failOnce=false;throw new Error('adb connect '+h+': no answer. Is the tablet awake with Wireless debugging on?');}
      const p=AD.pairs.find(x=>x.ip+':'+x.port===h);D.devices.push({serial:h,state:'device',model:p?.name.replace(' (Wi-Fi)','')||'Android device',product:'',via:'wifi'});},
    disconnect:async h=>{D.devices=D.devices.filter(d=>d.serial!==h);},install:async()=>{await wait(1600);return true;},files:async()=>D.files,
    pull:async(s,r,d)=>{await wait(700);return d+'\\'+r.split('/').pop();},
    projects:async()=>[{top:DEMO_ROOT,dir:DEMO_ROOT+'/android',name:'nebula-app',appId:'com.nebula.app',apk:{path:DEMO_ROOT+'/android/app/build/outputs/apk/debug/app-debug.apk',size:24.5e6,mtime:Date.now()-2*36e5-14*6e4}}]};
}
const adVisible=()=>!mxAway()&&((CC.el&&CC.cur==='android'&&!DK.t.android)||(DK.t.android&&!away(DK.t.android)));
function adSync(){
  const on=!!AD.b&&adVisible();
  if(on&&!AD.timer){adRefresh();AD.timer=setInterval(adRefresh,4000);}
  else if(!on&&AD.timer){clearInterval(AD.timer);AD.timer=0;}
}
async function adRefresh(full){
  if(!AD.b||AD.loading)return;AD.loading=true;
  try{const s=await AD.b.state();const was=JSON.stringify(AD.state?.devices||[]);AD.state=s;
    if(!AD.projects||full){const tops=[...new Set([...[...REPOS.values()].map(r=>r.top),rootPath])];AD.projects=await AD.b.projects(tops).catch(()=>[]);}
    const devs=s.devices.filter(d=>d.state==='device');
    if(!devs.some(d=>d.serial===AD.target))AD.target=devs[0]?.serial||null;
    if(JSON.stringify(s.devices)!==was||Date.now()-AD.batAt>60000){AD.batAt=Date.now();
      await Promise.all(devs.map(d=>AD.b.battery(d.serial).then(v=>{AD.bat[d.serial]=v;}).catch(()=>{})));}
    if(JSON.stringify(s.devices)!==was||full)adPaint();else adPaintLight();
  }catch(e){AD.state={path:null,devices:[],note:mxErr(e)};adPaint();}
  finally{AD.loading=false;}
}
const adProj=()=>AD.projects?.find(p=>p.top===AD.proj)||AD.projects?.[0]||null;
const adDevs=()=>(AD.state?.devices||[]).filter(d=>d.state==='device');
function adDevicesHTML(){
  const S=AD.state;if(!S)return `<div class="empty"><span class="spin"></span></div>`;
  if(!S.path)return `<div class="note warn" style="padding:10px 0">${mxIc('warn')}<span>${esc(S.note||'adb was not found.')} Android Studio installs it in the Android SDK's platform-tools folder.</span></div>`;
  if(!S.devices.length)return `<div class="empty">No device. Plug one in over USB with USB debugging on, or connect a saved pairing.</div>`;
  return S.devices.map(d=>{const ok=d.state==='device',b=AD.bat[d.serial];
    return `<div class="adev" data-dev="${esc(d.serial)}"><span class="ph" style="--c:${d.via==='usb'?'var(--blue)':'var(--green)'}">${mxIc(d.via==='wifi'?'wifi':'phone')}</span><div class="dn"><b>${esc(d.model||d.serial)}</b><small><code>${esc(d.serial)}</code>${ok?'':esc(d.state==='unauthorized'?'allow USB debugging on the phone':d.state)}</small></div>
    <span class="via ${ok?esc(d.via):'bad'}">${esc(ok?d.via==='usb'?'USB':d.via==='wifi'?'Wi-Fi':'Emulator':d.state)}</span>${b!=null?`<span class="bat" data-tip="Battery ${b}%"><i style="--b:${b/100}"></i>${b}%</span>`:''}
    <span class="cact">${ok?`<button class="mini" data-mx="logcat" data-dev="${esc(d.serial)}">${mxIc('term')}Logcat</button>`:''}${d.via==='wifi'?`<button class="mini" data-mx="adb-disc" data-dev="${esc(d.serial)}">Disconnect</button>`:''}</span></div>`;}).join('');
}
function adPairsHTML(){
  if(!AD.pairs.length)return `<div class="empty">No saved pairings. Pair a phone once over Wi-Fi and it stays here.</div>`;
  const conn=new Set((AD.state?.devices||[]).map(d=>d.serial));
  return AD.pairs.map(p=>{const host=p.ip+':'+p.port,st=AD.conn[p.id];let act;
    if(st==='busy')act=`<span class="busyt"><i class="spin"></i>Connecting</span>`;
    else if(conn.has(host))act=`<span class="okt">${mxIc('check')}Connected</span><button class="mini" data-mx="adb-disc" data-dev="${esc(host)}">Disconnect</button>`;
    else act=`<button class="mini pri" data-mx="adb-conn" data-id="${esc(p.id)}">${mxIc('wifi')}${st?'Retry':'Connect'}</button>`;
    return `<div class="adev" data-pair="${esc(p.id)}"><span class="ph" style="--c:var(--green)">${mxIc('wifi')}</span><div class="dn"><b>${esc(p.name)}</b><small><code>${esc(host)}</code></small>${st&&st!=='busy'?`<small class="err">${esc(st)}</small>`:''}</div>
      <span class="cact">${act}<button class="ib" data-mx="pair-rm" data-id="${esc(p.id)}" data-tip="Forget this pairing" aria-label="Forget ${esc(p.name)}">${mxIc('x')}</button></span></div>`;}).join('');
}
const adPairForm=()=>`<div class="fold${AD.pairOpen?' open':''}" data-fold="pair"><div><form class="pform" data-form="pair" novalidate>
  <p class="hint">On the phone: Developer options, Wireless debugging, Pair device with pairing code. Type what it shows. Nova keeps the name, address and port, never the code.</p>
  <label>Name<input class="inp" name="name" placeholder="Pixel 9" autocomplete="off" spellcheck="false"></label>
  <label>IP address<input class="inp" name="ip" placeholder="192.168.1.71" autocomplete="off" spellcheck="false"></label>
  <label>Pairing port<input class="inp" name="pport" placeholder="42817" inputmode="numeric" autocomplete="off"></label>
  <label>Pairing code<input class="inp" name="code" placeholder="6 digits" inputmode="numeric" autocomplete="off"></label>
  <label class="wide">Connect port <small style="font-weight:400;color:var(--faint)">(shown on the Wireless debugging screen)</small><input class="inp" name="cport" placeholder="39001" inputmode="numeric" autocomplete="off"></label>
  <div class="pacts"><span class="pstat" aria-live="polite"></span><button type="button" class="mini" data-mx="pair-toggle">Cancel</button><button class="mini pri" type="submit">Pair and connect</button></div></form></div></div>`;
function adBuildHTML(){
  if(!AD.projects)return `<div class="empty"><span class="spin"></span></div>`;
  if(!AD.projects.length)return `<div class="note" style="padding:4px 0">${mxIc('hammer')}<span>No Android project in the sidebar's folder (a folder with gradlew and an app module, or an android folder inside a project).</span></div>`;
  const p=adProj(),devs=adDevs(),busy=AD.installing,dis=!devs.length||busy;
  return `<div class="adev" style="padding-top:2px"><span class="ph" style="--c:var(--green)">${mxIc('hammer')}</span><div class="dn">${AD.projects.length>1?`<select class="sel" data-mxch="adb-proj" aria-label="Project">${AD.projects.map(x=>`<option value="${esc(x.top)}"${x===p?' selected':''}>${esc(x.name)}</option>`).join('')}</select>`:`<b>${esc(p.name)}</b>`}<small><code>${esc(baseName(p.dir))}</code>${p.appId?esc(p.appId):''}</small></div></div>
  <div class="apk">${p.apk?`Latest APK <b>${esc(baseName(p.apk.path))}</b> ${mxSize(p.apk.size)}, built <span data-ago="${p.apk.mtime}">${mxAgo(p.apk.mtime)}</span>`:'No APK built yet'}</div>
  <div class="brow"><label>Install on <select class="sel" data-mxch="adb-target" ${devs.length?'':'disabled'} aria-label="Device">${devs.length?devs.map(d=>`<option value="${esc(d.serial)}"${d.serial===AD.target?' selected':''}>${esc(d.model||d.serial)} (${d.via==='usb'?'USB':'Wi-Fi'})</option>`).join(''):'<option>No device connected</option>'}</select></label>
   <button class="mini pri" data-mx="adb-build" ${dis?'disabled':''} data-tip="gradlew installDebug in a terminal window">${mxIc('hammer')}Build and install</button>
   <button class="mini" data-mx="adb-install" ${dis||!p.apk?'disabled':''}>${busy?'<span class="spin"></span>Installing':'Install latest'}</button>
   <button class="mini" data-mx="logcat" ${devs.length?'':'disabled'}>${mxIc('term')}Logcat</button></div>`;
}
function adFilesHTML(){
  const devs=adDevs();if(!devs.length)return `<div class="empty">Connect a device to pull files from it.</div>`;
  const F=AD.files,n=AD.fsel.size;const dest=adDest();
  let h=F==null?`<div class="empty"><button class="mini" data-mx="adb-files">${mxIc('refresh')}List the newest files</button></div>`
    :!F.length?`<div class="empty">No files in Camera, Download, Screenshots or Movies.</div>`
    :`<div>${F.map((f,i)=>{const k=/\.(jpe?g|png|webp|gif|heic)$/i.test(f.path)?'img':/\.(mp4|mkv|webm|3gp|mov)$/i.test(f.path)?'vid':'doc';
      return `<label class="fr"><input type="checkbox" data-mxf="${i}"${AD.fsel.has(i)?' checked':''}><span class="ph" style="--c:${k==='img'?'var(--teal)':k==='vid'?'var(--pink)':'var(--gray)'}">${mxIc(k)}</span><span class="dn"><b>${esc(f.path.split('/').pop())}</b><small><code>${esc(f.path.slice(0,f.path.lastIndexOf('/')+1))}</code></small></span><span class="fs">${mxSize(f.size)}</span><span class="fd">${esc(f.date)}</span></label>`;}).join('')}</div>`;
  h+=`<div class="fbar"><input class="inp" data-pullpath placeholder="/sdcard/Download/report.pdf" aria-label="Path on the phone" spellcheck="false"><button class="mini" data-mx="adb-pullpath" ${AD.pulling?'disabled':''}>Pull path</button>
    <button class="mini pri" data-mx="adb-pull" ${n&&!AD.pulling?'':'disabled'}>${AD.pulling?'<span class="spin"></span>Pulling':mxIc('down')+(n?`Pull ${n} file${n>1?'s':''}`:'Pull')}</button>${F?`<button class="ib" data-mx="adb-files" data-tip="List again" aria-label="List the files again">${mxIc('refresh')}</button>`:''}</div>
    <span class="dest" data-tip="${esc(dest)}">To ${esc(dest)}</span>`;
  return h;
}
const adDest=()=>{const p=adProj();return (p?p.top:rootPath).replace(/[\\/]+$/,'')+FS.sep+'device-pulls';};
function adHTML(where){
  if(!AD.b)return `<div class="cc-card pad"><div class="note">${mxIc('phone')}<span>Android devices need the Nova desktop app.</span></div></div>`;
  if(where==='dock'){const t=AD.tab;
    return `<div class="jt-h"><div class="seg" role="group" aria-label="Android">${[['devices','Devices'],['build','Build'],['files','Files']].map(([k,n])=>`<button data-mx="adb-tab" data-t="${k}" aria-pressed="${t===k}">${n}${k==='devices'?`<span class="n">${adDevs().length}</span>`:''}</button>`).join('')}</div></div>`+
      (t==='devices'?`<div class="cq" data-ad="devices">${adDevicesHTML()}</div><div class="row-t">Saved pairings<span class="sp"></span><button class="mini" data-mx="pair-toggle" aria-expanded="${!!AD.pairOpen}">${mxIc('plus')}Pair</button></div><div class="cq" data-ad="pairs">${adPairsHTML()}</div>${adPairForm()}`
      :t==='build'?`<div class="cq" data-ad="build" style="padding-top:4px">${adBuildHTML()}</div>`:`<div class="cq" data-ad="files">${adFilesHTML()}</div>`);}
  return `<div class="cols2"><div><div class="cc-t">Connected <small>adb devices</small></div><div class="cc-card cq" data-ad="devices">${adDevicesHTML()}</div>
    <div class="cc-t">Saved wireless pairings</div><div class="cc-card cq"><div data-ad="pairs">${adPairsHTML()}</div>${adPairForm()}</div></div>
    <div><div class="cc-t">Build and install</div><div class="cc-card pad cq" data-ad="build">${adBuildHTML()}</div>
    <div class="cc-t">Files from the phone <small>newest first</small></div><div class="cc-card pad cq" data-ad="files">${adFilesHTML()}</div></div></div>`;
}
function adPaint(){
  for(const el of document.querySelectorAll('.mx [data-ad]')){const k=el.dataset.ad,h=k==='devices'?adDevicesHTML():k==='pairs'?adPairsHTML():k==='build'?adBuildHTML():adFilesHTML();
    /* a field being typed in keeps its text */
    if(el.contains(document.activeElement)&&document.activeElement.matches('input'))continue;if(el.innerHTML!==h)el.innerHTML=h;}
  const dk=DK.t.android;if(dk){const s=dk.body.querySelector('.seg [data-t=devices] .n');if(s)s.textContent=adDevs().length;}
  const hx=CC.el&&CC.cur==='android'?CC.el.querySelector('.pf-head .hx [data-adbver]'):null;if(hx)hx.textContent=AD.state?.version?'adb '+AD.state.version:'';
  ccBadges();dockSubs();
}
function adPaintLight(){for(const el of document.querySelectorAll('.mx [data-ago]'))el.textContent=mxAgo(+el.dataset.ago);}
async function adConnect(id){
  const p=AD.pairs.find(x=>x.id===id);if(!p)return;AD.conn[p.id]='busy';adPaint();
  try{await AD.b.connect(p.ip+':'+p.port);delete AD.conn[p.id];log.info('android','connected',{via:'saved pairing'});toast('Connected to '+p.name);}
  catch(e){AD.conn[p.id]=mxErr(e);toast('Could not reach '+p.name,4000);}
  adRefresh();
}
async function adPairSubmit(form){
  const v=k=>form[k].value.trim(),st=form.querySelector('.pstat');
  const checks=[['ip',/^(\d{1,3}\.){3}\d{1,3}$/.test(v('ip'))],['pport',/^\d{2,5}$/.test(v('pport'))],['code',/^\d{6}$/.test(v('code'))],['cport',/^\d{2,5}$/.test(v('cport'))]];
  let bad=null;for(const [k,ok] of checks){form[k].classList.toggle('bad',!ok);if(!ok&&!bad)bad=k;}
  if(bad){st.className='pstat err';st.textContent=bad==='ip'?'Type the IP address the phone shows.':bad==='code'?'The pairing code has 6 digits.':'Ports are numbers, like 42817.';form[bad].focus();return;}
  const name=v('name')||'Android device',ip=v('ip'),pp=v('pport'),code=v('code'),cp=v('cport');
  for(const el of form.querySelectorAll('input,button'))el.disabled=true;
  st.className='pstat';st.innerHTML=`<span class="spin"></span>adb pair ${esc(ip)}:${esc(pp)}`;
  try{await AD.b.pair(ip+':'+pp,code);form.code.value='';
    st.innerHTML=`<span class="spin"></span>adb connect ${esc(ip)}:${esc(cp)}`;
    const p={id:'p'+Date.now().toString(36),name,ip,port:+cp};AD.pairs=[p,...AD.pairs.filter(x=>!(x.ip===ip&&x.port===+cp))];store.set(AD_PAIRS,AD.pairs);
    try{await AD.b.connect(ip+':'+cp);st.className='pstat ok';st.textContent='Paired and connected';toast('Paired '+name+' and saved it');}
    catch(e){st.className='pstat err';st.textContent='Paired and saved, but adb connect failed: '+mxErr(e);}
    log.info('android','paired');
    setTimeout(()=>{form.reset();AD.pairOpen=false;for(const el of form.querySelectorAll('input,button'))el.disabled=false;adRefresh(true);},900);
  }catch(e){form.code.value='';st.className='pstat err';st.textContent=mxErr(e);for(const el of form.querySelectorAll('input,button'))el.disabled=false;log.warn('android','pairing failed');}
}
/* a terminal window that runs a command for the device (logcat, gradlew) in the default shell */
function adTerm(cwd,ps,cmdline,sh){
  const k=shellKind(defaultShell().id),q=s=>quoteFor(k,s);
  const run=k==='ps'?ps:k==='cmd'?cmdline:sh;if(run==null)return toast('That path cannot be typed into the shell safely',4000);
  const W=board.clientWidth,H=board.clientHeight,{w,h}=newSize();
  ccClose(true);mdClose(true);
  const t=createTerm({cwd,x:Math.round((W-w)/2),y:Math.round((H-h)/2),w,h,run});ping(t);return t;
}
/* a device serial as Rust's valid_serial accepts it: letters, digits and . _ : - , not starting with - */
const adSerialOk=s=>typeof s==='string'&&/^[A-Za-z0-9._:-]{1,200}$/.test(s)&&!s.startsWith('-');
function adLogcat(serial){
  const d=adDevs().find(x=>x.serial===serial)||adDevs().find(x=>x.serial===AD.target)||adDevs()[0];if(!d)return toast('Connect a device first');
  if(!REAL)return toast('Logcat opens in a terminal window in the Nova app: adb -s '+d.serial+' logcat',4000);
  if(!adSerialOk(d.serial))return toast('That device name cannot be typed into a shell safely',4000);
  const adb=AD.state.path,k=shellKind(defaultShell().id),qa=quoteFor(k,adb);if(qa==null)return toast('adb\'s path cannot be typed into the shell safely',4000);
  log.info('android','logcat opened');
  /* the serial has only safe characters, and is quoted anyway */
  adTerm(adProj()?.dir||rootPath,`& ${qa} -s '${d.serial}' logcat -v time`,`${qa} -s "${d.serial}" logcat -v time`,`${qa} -s '${d.serial}' logcat -v time`);
}
function adBuild(){
  const p=adProj(),d=adDevs().find(x=>x.serial===AD.target);if(!p||!d)return;
  if(!REAL)return toast('Builds in a terminal window: gradlew installDebug, then installs on '+(d.model||d.serial),4000);
  if(!adSerialOk(d.serial))return toast('That device name cannot be typed into a shell safely',4000);
  log.info('android','build and install');
  adTerm(p.dir,`$env:ANDROID_SERIAL='${d.serial}'; .\\gradlew.bat installDebug`,`set "ANDROID_SERIAL=${d.serial}" && gradlew.bat installDebug`,`ANDROID_SERIAL='${d.serial}' ./gradlew installDebug`);
}
async function adInstall(){
  const p=adProj(),d=adDevs().find(x=>x.serial===AD.target);if(!p?.apk||!d||AD.installing)return;
  AD.installing=true;adPaint();
  try{const launched=await AD.b.install(d.serial,p.apk.path,p.appId||null);toast('Installed '+baseName(p.apk.path)+' on '+(d.model||d.serial)+(launched?' and started it':''));log.info('android','installed',{launched});}
  catch(e){toast(mxErr(e),6000);log.warn('android','install failed',{reason:mxErr(e)});}
  finally{AD.installing=false;adPaint();}
}
async function adPull(paths){
  const d=adDevs().find(x=>x.serial===AD.target)||adDevs()[0];if(!d||AD.pulling||!paths.length)return;
  AD.pulling=true;adPaint();const dest=adDest();let ok=0,last='';
  try{for(const r of paths){try{last=await AD.b.pull(d.serial,r,dest);ok++;}catch(e){toast(mxErr(e),5000);}}
    if(ok){toast('Pulled '+ok+' file'+(ok>1?'s':'')+' to '+baseName(FS.parent(last)||dest));log.info('android','pulled',{files:ok});AD.fsel.clear();}}
  finally{AD.pulling=false;adPaint();}
}

/* ==================== scheduled jobs ==================== */
const JB={b:null,data:null,loading:false,f:'all',open:new Set(),logs:{},timer:0,busy:{}};
const JB_SRC={cron:{n:'Claude cron',c:'#D97757'},loop:{n:'Claude /loop',c:'#D97757'},win:{n:'Windows task',c:'#0A84FF'},bot:{n:'Project bot',c:'#30D158'}};
function jbBackend(){
  if(IN_TAURI)return{kind:'tauri',list:t=>desktop.nova.jobsList(t),run:id=>desktop.nova.jobsRun(id),enable:(id,on)=>desktop.nova.jobsEnable(id,on),log:id=>desktop.nova.jobsLog(id)};
  const now=Date.now(),at=(h,m,d=0)=>{const x=new Date();x.setHours(h,m,0,0);if(x.getTime()<=Date.now()+(d?0:0))x.setDate(x.getDate()+1);x.setDate(x.getDate()+d);return x;},iso=d=>new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,19);
  const L={'\\claude-config capture':['capture.ps1: copying settings, hooks, mods, skills','robocopy: 3 files changed','git push origin main: a1b9e04','Done in 4 s, exit 0.'],
    '\\Clean Downloads':['clean-downloads.ps1 -OlderThan 30','Scanning %USERPROFILE%\\Downloads','43 files older than 30 days (2.4 GB)','Remove-Item: setup.tmp is in use by another process','Exit 1 after 6 s.'],
    '\\job-hunter\\LinkedIn scan':['scan.mjs --source linkedin','Fetched 118 posts (3 pages)','14 new since the last scan','3 match your filters','Saved to data/matches.json']};
  const J=[{id:'claude:demo#1',src:'cron',name:'Weekly dependency audit',sched:'0 9 * * 1',cron:'0 9 * * 1',project:'nebula-app',lastAt:null,lastResult:null,enabled:true,running:false,hasLog:false,command:''},
    {id:'\\claude-config capture',src:'win',name:'claude-config capture',sched:'Daily 22:30',nextAt:iso(at(22,30)),lastAt:iso(new Date(at(22,30).getTime()-864e5)),lastResult:0,enabled:true,running:false,hasLog:true,command:'pwsh -File C:\\Code\\Personal\\claude-config\\capture.ps1'},
    {id:'\\Clean Downloads',src:'win',name:'Clean Downloads',sched:'Sundays 03:00',nextAt:iso(new Date(now+(1*864e5+15*36e5))),lastAt:iso(new Date(now-5*864e5)),lastResult:1,enabled:true,running:false,hasLog:true,command:'pwsh -File C:\\Scripts\\clean-downloads.ps1 -OlderThan 30'},
    {id:'\\job-hunter\\LinkedIn scan',src:'bot',name:'job-hunter: LinkedIn scan',project:'job-hunter',sched:'Every 2 h',nextAt:iso(new Date(now+72*6e4)),lastAt:iso(new Date(now-48*6e4)),lastResult:0,enabled:true,running:false,hasLog:true,command:'node C:\\Code\\Personal\\job-hunter\\scan.mjs --source linkedin'},
    {id:'\\job-hunter\\morning digest',src:'bot',name:'job-hunter: morning digest',project:'job-hunter',sched:'Daily 08:00',nextAt:null,lastAt:iso(new Date(now-30*36e5)),lastResult:0,enabled:false,running:false,hasLog:false,command:'node C:\\Code\\Personal\\job-hunter\\digest.mjs --email'}];
  return{kind:'demo',list:async()=>({list:J.map(j=>({...j})),notes:['Claude /loop tasks live inside their Claude session, so Nova cannot list them. Durable Claude cron tasks show here (from .claude/scheduled_tasks.json).']}),
    run:async id=>{const j=J.find(x=>x.id===id);j.running=true;setTimeout(()=>{j.running=false;j.lastAt=iso(new Date());j.lastResult=0;jbRefresh();},2600);},
    enable:async(id,on)=>{const j=J.find(x=>x.id===id);j.enabled=on;j.nextAt=on?iso(new Date(Date.now()+2*36e5)):null;},
    log:async id=>L[id]||['No log']};
}
const jbVisible=()=>!mxAway()&&((CC.el&&CC.cur==='jobs'&&!DK.t.jobs)||(DK.t.jobs&&!away(DK.t.jobs)));
function jbSync(){
  const on=!!JB.b&&jbVisible();
  if(on&&!JB.timer){jbRefresh();JB.timer=setInterval(jbRefresh,30000);}
  else if(!on&&JB.timer){clearInterval(JB.timer);JB.timer=0;}
}
async function jbRefresh(){
  if(!JB.b||JB.loading)return;JB.loading=true;
  try{const tops=[...new Set([...[...REPOS.values()].map(r=>r.top),rootPath])];const prev=JB.data?.list,next=await JB.b.list(tops);JB.data=next;dgJobs(prev,next?.list);}
  catch(e){JB.data={list:[],notes:['Could not read the scheduled tasks: '+mxErr(e)]};}
  finally{JB.loading=false;jbPaint();}
}
/* the next run in ms (a Claude cron from its expression); a schtasks date Nova cannot read stays text */
function jbNext(j){if(!j.enabled)return null;if(j.cron)return cronNext(j.cron);if(!j.nextAt)return null;const t=Date.parse(j.nextAt);return Number.isFinite(t)?t:j.nextAt;}
const jbLast=j=>{if(!j.lastAt)return null;const t=Date.parse(j.lastAt);return Number.isFinite(t)?t:null;};
const jbCode=c=>c<0||c>255?'0x'+(c>>>0).toString(16).toUpperCase():String(c);
function jbNextText(j){if(j.running)return 'Running';if(!j.enabled)return 'Paused';const n=jbNext(j);if(n==null)return 'Not scheduled';if(typeof n==='string')return n;return 'in '+mxIn(n-Date.now());}
function jbList(){const L=JB.data?.list||[],f=JB.f;return L.filter(j=>f==='all'||(f==='claude'?j.src==='cron'||j.src==='loop':j.src===f));}
function jbFilterHTML(){const L=JB.data?.list||[],c=k=>L.filter(j=>k==='all'||(k==='claude'?j.src==='cron'||j.src==='loop':j.src===k)).length;
  return `<div class="seg" role="group" aria-label="Show">${[['all','All'],['claude','Claude'],['win','Windows'],['bot','Bots']].map(([k,n])=>`<button data-mx="jb-f" data-f="${k}" aria-pressed="${JB.f===k}">${n}<span class="n">${c(k)}</span></button>`).join('')}</div>`;}
function jbRowsHTML(){
  if(!JB.b)return `<div class="note" style="padding:10px 0">${mxIc('clock')}<span>Scheduled jobs need the Nova desktop app.</span></div>`;
  if(!JB.data)return `<div class="empty"><span class="spin"></span></div>`;
  const list=jbList();
  const rows=list.length?list.map(j=>{
    const last=jbLast(j),failed=!j.stopped&&j.lastResult!=null&&j.lastResult!==0,st=j.running||JB.busy[j.id]==='run'?'run':!j.enabled?'paused':j.lastResult==null?'none':failed?'bad':'ok';
    const src=JB_SRC[j.src]||JB_SRC.win,open=JB.open.has(j.id),n=jbNext(j),claude=j.src==='cron'||j.src==='loop',busy=!!JB.busy[j.id];
    const lastTxt=j.stopped?'Stopped':j.lastResult==null?(last?'Ran':'Has not run yet'):failed?'Failed':'Succeeded';
    const logH=open?(JB.logs[j.id]==null?'<span class="hd">Reading the log…</span>':JB.logs[j.id].map(l=>`<span class="${/error|fail|exit [1-9]|in use|denied|exception/i.test(l)?'er':''}">${esc(l)}</span>`).join('\n')):'';
    return `<div class="job${!j.enabled?' paused':''}${st==='run'?' running':''}" data-job="${esc(j.id)}">
    <span class="jst ${st}" data-tip="${st==='bad'?'Last run failed':st==='ok'?'Last run succeeded':st==='run'?'Running':st==='none'?'Has not run yet':'Paused'}"></span>
    <div class="jn"><b data-tip="${esc(j.command||j.name)}">${esc(j.name)}</b><small><span class="src" style="--c:${src.c}">${src.n}</span>${esc((j.project&&j.src!=='win'?j.project+', ':'')+j.sched)}</small></div>
    <div class="jnext"><b data-jnext="${esc(j.id)}">${esc(jbNextText(j))}</b><small>${typeof n==='number'?mxAbs(n):!j.enabled?'not scheduled':''}</small></div>
    <div class="jlast ${failed?'bad':j.stopped||j.lastResult==null?'none':'ok'}"><b>${lastTxt}${last?` <span data-ago="${last}">${mxAgo(last)}</span>`:''}</b><small>${[failed?'exit '+jbCode(j.lastResult):'',last?mxAbs(last):''].filter(Boolean).join(', ')}</small></div>
    <div class="jact"><button class="ib wl" data-mx="jb-run" data-id="${esc(j.id)}" ${claude||st==='run'||busy?'disabled':''} data-tip="${claude?'Claude tasks run inside Claude Code':'Run now'}" aria-label="Run ${esc(j.name)} now">${mxIc('play')}<span class="lbl">Run now</span></button>
     <button class="ib" data-mx="jb-pause" data-id="${esc(j.id)}" ${claude||busy?'disabled':''} aria-pressed="${!j.enabled}" data-tip="${claude?'Pause Claude tasks in Claude Code':j.enabled?'Pause':'Resume'}" aria-label="${j.enabled?'Pause':'Resume'} ${esc(j.name)}">${mxIc(j.enabled?'pause':'play')}</button>
     <button class="ib" data-mx="jb-log" data-id="${esc(j.id)}" ${j.hasLog?'':'disabled'} aria-expanded="${open}" data-tip="${j.hasLog?'Log of the last run':'This task names no log file'}" aria-label="Log of the last run">${mxIc('log')}</button></div>
    <div class="jlogw${open?' open':''}"><div><pre class="jlog">${logH}</pre></div></div></div>`;}).join(''):`<div class="empty">Nothing scheduled here.</div>`;
  return `<div class="jobs">${rows}</div>`+(JB.data.notes||[]).map(n=>`<p class="note" style="margin:10px 4px 2px">${mxIc('clock')}<span>${esc(n)}</span></p>`).join('');
}
function jbHTML(where){
  if(where==='dock')return `<div class="jt-h" data-jb="filter">${JB.b?jbFilterHTML():''}<span class="sp"></span><button class="ib" data-mx="jb-refresh" data-tip="Read again" aria-label="Read the scheduled tasks again">${mxIc('refresh')}</button></div><div class="cq" data-jb="rows">${jbRowsHTML()}</div>`;
  return `<div class="cc-card cq" data-jb="rows">${jbRowsHTML()}</div><p class="note" style="margin:12px 2px 0">${mxIc('clock')}<span>Your Windows scheduled tasks (not Windows' or other vendors' own), project bots among them, and Claude Code's durable cron tasks, in one list. Windows runs its tasks on its own, with Nova closed too.</span></p>`;
}
function jbPaint(){
  for(const el of document.querySelectorAll('.mx [data-jb]')){const h=el.dataset.jb==='rows'?jbRowsHTML():JB.b?jbFilterHTML():'';if(el.innerHTML!==h)el.innerHTML=h;}
  if(CC.el&&CC.cur==='jobs'){const hx=CC.el.querySelector('.pf-head [data-jbf]');if(hx){const h=jbFilterHTML();if(hx.innerHTML!==h)hx.innerHTML=h;}}
  ccBadges();dockSubs();
}
async function jbRun(id){
  const j=JB.data?.list.find(x=>x.id===id);if(!j)return;
  const r=await askChoice('Run '+j.name+' now?',(j.command?'Windows runs '+j.command:'Windows runs this task')+' now, outside its schedule.',[['cancel','Cancel',false,true],['run','Run now',true]],document.body);
  if(r!=='run')return;JB.busy[id]='run';jbPaint();
  try{await JB.b.run(id);toast('Started '+j.name);log.info('jobs','run now');setTimeout(jbRefresh,2000);setTimeout(jbRefresh,8000);}
  catch(e){toast(mxErr(e),6000);}finally{delete JB.busy[id];jbPaint();}
}
async function jbPause(id){
  const j=JB.data?.list.find(x=>x.id===id);if(!j)return;const on=!j.enabled;
  const r=await askChoice((on?'Resume ':'Pause ')+j.name+'?',on?'Windows runs it on its schedule again ('+j.sched+').':'Windows will not run it until you resume it. Nothing else about the task changes.',[['cancel','Cancel'],['ok',on?'Resume':'Pause',true]],document.body);
  if(r!=='ok')return;JB.busy[id]='pause';jbPaint();
  try{await JB.b.enable(id,on);j.enabled=on;toast((on?'Resumed ':'Paused ')+j.name);log.info('jobs',on?'resumed':'paused');jbRefresh();}
  catch(e){toast(mxErr(e),6000);}finally{delete JB.busy[id];jbPaint();}
}
async function jbLog(id){
  if(JB.open.has(id)){JB.open.delete(id);jbPaint();return;}
  JB.open.add(id);JB.logs[id]=null;jbPaint();
  try{JB.logs[id]=await JB.b.log(id);}catch(e){JB.logs[id]=['Could not read the log: '+mxErr(e)];}
  jbPaint();
}

/* ==================== watches ==================== */
const WT_KEY='canvas-terminal-watches';
const WT={list:null,st:{},timer:0,sent:[]};
function wtSave(){store.set(WT_KEY,WT.list.map(w=>({id:w.id,name:w.name,cmd:w.cmd,cwd:w.cwd||'',every:w.every,paused:!!w.paused})));}
function wtStart(){
  const saved=store.get(WT_KEY);
  WT.list=Array.isArray(saved)?saved:REAL?[]:[
    {id:'w1',name:'PR #42 review',cmd:'gh pr view 42 --json reviewDecision -q .reviewDecision',cwd:'',every:5},
    {id:'w2',name:'Play Console review',cmd:'node scripts/play-status.mjs --track production',cwd:'',every:15},
    {id:'w3',name:'Netlify deploy',cmd:'netlify api listSiteDeploys -q ".[0].state"',cwd:'',every:2}];
  WT.list.forEach((w,i)=>{WT.st[w.id]={out:null,prev:null,since:0,fresh:false,checking:false,err:false,nextAt:Date.now()+(REAL?2000+i*1500:4000+i*9000),showDiff:false,roll:false,demo:0};});
  wtSchedule();
}
function wtSchedule(){
  clearTimeout(WT.timer);WT.timer=0;
  const act=WT.list.filter(w=>!w.paused);if(!act.length)return;
  const next=Math.min(...act.map(w=>WT.st[w.id].nextAt));
  WT.timer=setTimeout(()=>{const now=Date.now();for(const w of WT.list)if(!w.paused&&!WT.st[w.id].checking&&WT.st[w.id].nextAt<=now+250)wtCheck(w,false);wtSchedule();},clamp(250,next-Date.now(),2**31-1));
}
const wtNorm=s=>String(s||'').replace(/\r\n?/g,'\n').split('\n').map(l=>l.replace(/\s+$/,'')).join('\n').trim().slice(0,4000);
/* the demo: outputs that change now and then */
const WT_DEMO={w1:['REVIEW_REQUIRED','REVIEW_REQUIRED','APPROVED'],w2:['In review, 2 days'],w3:['building','ready']};
async function wtRun(w){
  if(!REAL){await new Promise(r=>setTimeout(r,700));const s=WT.st[w.id],seq=WT_DEMO[w.id]||['ok'];const v=seq[Math.min(s.demo,seq.length-1)];s.demo++;return{out:v,err:false};}
  const t0=performance.now();
  try{const r=await desktop.childProcess.exec(w.cmd,{cwd:w.cwd||rootPath,timeout:60000});
    log.debug('watches','checked',{ms:Math.round(performance.now()-t0),code:r.code??'none'});
    if(r.signal)return{out:'No answer within 60 s',err:true};
    const out=wtNorm(r.stdout)||wtNorm(r.stderr);return{out:out||(r.code?'exit '+r.code:'(no output)'),err:r.code!==0};}
  catch(e){return{out:'Could not run: '+mxErr(e),err:true};}
}
async function wtCheck(w,manual){
  const s=WT.st[w.id];if(!s||s.checking)return;s.checking=true;s.nextAt=Date.now()+w.every*MXMIN;wtPaint(w.id);
  const r=await wtRun(w);
  if(!WT.list.includes(w))return;
  s.checking=false;s.nextAt=Date.now()+w.every*MXMIN;s.err=r.err;
  if(s.out==null){s.out=r.out;s.since=Date.now();}
  else if(r.out!==s.out){s.prev=s.out;s.out=r.out;s.since=Date.now();s.fresh=true;s.roll=true;wtChanged(w);}
  else if(manual)toast(w.name+': no change');
  wtPaint(w.id);s.roll=false;wtSchedule();ccBadges();
}
/* a change: the watch's card and tile ping, the Control center button pings and shows a badge, and when Nova is
   in the background a notification says so (the output only with Settings > General > Show the message) */
function wtChanged(w){
  log.info('watches','output changed',{every:w.every});
  for(const el of document.querySelectorAll(`[data-watch="${CSS.escape(w.id)}"]`)){el.classList.remove('ping');void el.offsetWidth;el.classList.add('ping');setTimeout(()=>el.classList.remove('ping'),720);}
  const t=DK.w[w.id];if(t)ping(t);
  for(const b of document.querySelectorAll('.ccbtn')){b.classList.remove('ping');void b.offsetWidth;b.classList.add('ping');setTimeout(()=>b.classList.remove('ping'),720);}
  if(!mxAway()||SET.notify===false)return;
  const title=w.name+' changed',body=SET.notifyText?String(WT.st[w.id].out||'').split('\n')[0].slice(0,180):'';
  const rec={kind:'watch',title,at:Date.now()};WT.sent.push(rec);if(WT.sent.length>50)WT.sent.shift();
  if(IN_TAURI)desktop.nova.notify('watch',title,body).then(v=>{rec.shown=v;}).catch(e=>log.warn('watches','notification failed',{reason:mxErr(e)}));
  else wtNote(title,body);
}
function wtNote(title,body){
  const box=$('#ck-notes');if(!box)return;const n=document.createElement('button');n.className='ck-note done';n.type='button';
  n.innerHTML='<span class="nd"></span><span class="nm"><b></b><span></span></span>';n.querySelector('b').textContent=title;n.querySelector('.nm span').textContent=body;
  const go=()=>{n.classList.add('out');setTimeout(()=>n.remove(),240);};n.onclick=()=>{go();ccOpen('watches');};
  box.appendChild(n);while(box.children.length>4)box.firstChild.remove();requestAnimationFrame(()=>n.classList.add('on'));setTimeout(go,5200);
}
const wtTone=(o,err)=>err?'r':/APPROVED|ready|live|^ok$|^200$|published|success|passed|merged/i.test(o)?'g':/REVIEW|building|review|pending|queued|OPEN|progress|running/i.test(o)?'o':/fail|error|CHANGES_REQUESTED|rejected/i.test(o)?'r':'n';
function wtNext(w){const s=WT.st[w.id];if(s.checking)return 'checking';if(w.paused)return 'paused';return 'next '+mxIn(s.nextAt-Date.now());}
function wtDiffHTML(s){
  const a=String(s.prev??'').split('\n'),b=String(s.out??'').split('\n'),sa=new Set(a),sb=new Set(b);
  return a.filter(l=>!sb.has(l)).slice(0,20).map(l=>`<span class="del">- ${esc(l)}</span>`).concat(b.filter(l=>!sa.has(l)).slice(0,20).map(l=>`<span class="add">+ ${esc(l)}</span>`)).join('\n')||'<span>Only whitespace changed</span>';
}
function wtInner(w,tiny){
  const s=WT.st[w.id];const first=s.out==null;const line=first?'':s.out.split('\n')[0];
  return `${tiny?'':`<div class="wh"><b>${esc(w.name)}</b>${s.fresh?'<span class="newb">Changed</span>':''}<span class="ev">every ${w.every} min</span></div><code class="wcmd" data-tip="${esc(w.cmd)}">${esc(w.cmd)}</code>`}
  <div class="wout${s.roll?' roll':''}">${first?`<span class="t-f">${s.checking?'checking…':'waiting for the first check'}</span>`:`<span class="t-${wtTone(s.out,s.err)}" data-tip="${esc(s.out.slice(0,600))}">${esc(line)}</span>`}</div>
  ${!tiny&&s.showDiff&&s.prev!=null?`<pre class="wdiff">${wtDiffHTML(s)}</pre>`:''}
  <div class="wtf"><span class="wn" data-wnext="${esc(w.id)}">${wtNext(w)}</span><span class="ws">${s.since?(s.fresh?'changed <span data-ago="'+s.since+'">'+mxAgo(s.since)+'</span>':'same since '+mxAbs(s.since)):''}</span><span class="sp"></span>
   <button class="ib" data-mx="wt-check" data-id="${esc(w.id)}" ${s.checking?'disabled':''} data-tip="Check now" aria-label="Check ${esc(w.name)} now">${s.checking?'<span class="spin"></span>':mxIc('refresh')}</button>
   <button class="ib" data-mx="wt-pause" data-id="${esc(w.id)}" aria-pressed="${!!w.paused}" data-tip="${w.paused?'Resume':'Pause'}" aria-label="${w.paused?'Resume':'Pause'} ${esc(w.name)}">${mxIc(w.paused?'play':'pause')}</button>
   ${tiny?'':`${s.prev!=null?`<button class="ib" data-mx="wt-diff" data-id="${esc(w.id)}" aria-pressed="${!!s.showDiff}" data-tip="What changed" aria-label="What changed in ${esc(w.name)}">${mxIc('diff')}</button>`:''}
   <button class="ib" data-mx="wt-tile" data-id="${esc(w.id)}" aria-pressed="${!!DK.w[w.id]}" data-tip="${DK.w[w.id]?'Remove its tile from the board':'Show as a tile on the board'}" aria-label="Tile for ${esc(w.name)}">${mxIc('popout')}</button>
   <button class="ib" data-mx="wt-rm" data-id="${esc(w.id)}" data-tip="Remove" aria-label="Remove ${esc(w.name)}">${mxIc('x')}</button>`}</div>`;
}
const wtForm=()=>`<form class="wform" data-form="watch" novalidate>
  <label>Name<input class="inp" name="name" placeholder="vite release" autocomplete="off" spellcheck="false"></label>
  <label>Every<select class="sel inp" name="every" style="font-family:var(--ui)">${[1,2,5,10,15,30,60].map(n=>`<option value="${n}"${n===5?' selected':''}>${n} min</option>`).join('')}</select></label>
  <label class="wide">Command<input class="inp" name="cmd" placeholder="npm view vite version" autocomplete="off" spellcheck="false"></label>
  <label class="wide">In folder<input class="inp" name="cwd" value="${esc(front?.cwd||rootPath||'')}" autocomplete="off" spellcheck="false"></label>
  <p class="hint">Nova keeps the command in plain text in its settings: do not put passwords or tokens in it.</p>
  <div class="pacts"><span class="pstat"></span><button type="button" class="mini" data-mx="wt-form">Cancel</button><button class="mini pri" type="submit">${mxIc('eye')}Add watch</button></div></form>`;
function wtGridHTML(){return WT.list?.length?`<div class="wgrid">${WT.list.map(w=>`<div class="wc${WT.st[w.id].fresh?' fresh':''}${w.paused?' paused':''}" data-watch="${esc(w.id)}">${wtInner(w)}</div>`).join('')}</div>`:`<div class="empty">No watches yet. A watch runs a command every few minutes (a PR's review state, a store review, a deploy) and pings when its output changes.</div>`;}
function wtHTML(where){
  const form=`<div class="fold${WT.formOpen?' open':''}" data-fold="watch"><div><div class="${where==='dock'?'':'cc-card pad'}" style="margin-top:${where==='dock'?0:12}px">${wtForm()}</div></div></div>`;
  if(where==='dock')return `<div class="jt-h"><button class="mini" data-mx="wt-form" aria-expanded="${!!WT.formOpen}">${mxIc('plus')}New watch</button></div>${form}<div data-wt="grid">${wtGridHTML()}</div>`;
  return `${form}<div style="margin-top:12px" data-wt="grid">${wtGridHTML()}</div><p class="note" style="margin:12px 2px 0">${mxIc('eye')}<span>A watch runs its command on a timer while Nova is open, even in the background, and pings when the output changes. Its output stays in Nova (never in the log).</span></p>`;
}
function wtPaint(id){
  if(id){for(const el of document.querySelectorAll(`[data-watch="${CSS.escape(id)}"]`)){const w=WT.list.find(x=>x.id===id);if(!w)continue;const tiny=el.classList.contains('wbody');
      const h=wtInner(w,tiny);if(el.innerHTML!==h)el.innerHTML=h;if(!tiny){el.classList.toggle('fresh',WT.st[id].fresh);el.classList.toggle('paused',!!w.paused);}}
    const t=DK.w[id];if(t){const w=WT.list.find(x=>x.id===id);t.el.querySelector('.bar b').textContent=w.name;}}
  else for(const el of document.querySelectorAll('.mx [data-wt=grid]'))el.innerHTML=wtGridHTML();
  ccBadges();dockSubs();
}
function wtSeen(){let ch=false;for(const w of WT.list){const s=WT.st[w.id];if(s.fresh){s.fresh=false;ch=true;}}if(ch){wtPaint();ccBadges();}}
function wtAdd(form){
  const name=form.name.value.trim(),cmd=form.cmd.value.trim(),every=+form.every.value||5,cwd=form.cwd.value.trim();
  form.cmd.classList.toggle('bad',!cmd);if(!cmd){form.cmd.focus();form.querySelector('.pstat').textContent='Type the command to run';return null;}
  const w={id:'w'+Date.now().toString(36),name:name||cmd.split(/\s+/).slice(0,3).join(' '),cmd,cwd,every};
  WT.list.push(w);WT.st[w.id]={out:null,prev:null,since:0,fresh:false,checking:false,err:false,nextAt:Date.now()+500,showDiff:false,roll:false,demo:0};
  wtSave();wtSchedule();log.info('watches','added',{every});return w;
}
async function wtRemove(id){
  const w=WT.list.find(x=>x.id===id);if(!w)return;
  const r=await askChoice('Stop watching '+w.name+'?','Nova forgets this watch and stops running its command.',[['cancel','Cancel'],['rm','Remove',true]],document.body);if(r!=='rm')return;
  WT.list=WT.list.filter(x=>x!==w);delete WT.st[id];wtSave();wtSchedule();
  const t=DK.w[id];if(t)closeTile(t);wtPaint();toast('Stopped watching '+w.name);
}
/* a watch as a tiny window on the board */
function wtTile(w,pos){
  if(DK.w[w.id]){jump(DK.w[w.id]);return DK.w[w.id];}
  const W=board.clientWidth,H=board.clientHeight,n=Object.keys(DK.w).length,tw=Math.round(220*SET.size/16),th=Math.round(100*SET.size/16);
  const t=makeWindow({kind:'watch',title:w.name,sub:w.cmd,color:'#BF5AF2',x:pos?.x??clamp(0,16+n*(tw+10),W-tw),y:pos?.y??Math.max(0,H-th-90),w:tw,h:th});
  /* t.wid stays the window's own id (Nova AI's list_windows and nova_action name windows by it); DK.w maps the watch */
  t.label=w.name;t.el.dataset.tip=w.cmd;t.el.style.height='auto';
  t.body.innerHTML=`<div class="mx wbody" data-watch="${esc(w.id)}">${wtInner(w,true)}</div>`;
  t.el.addEventListener('pointerdown',()=>{const s=WT.st[w.id];if(s?.fresh){s.fresh=false;wtPaint(w.id);}});
  t.onClose=()=>{delete DK.w[w.id];dockSave();wtPaint(w.id);mxTickSync();};
  DK.w[w.id]=t;dockSave();wtPaint(w.id);renderStrip();mxTickSync();return t;
}

/* ==================== the Control center ==================== */
const CC={el:null,scrim:null,cur:'machine',back:null,seenT:0,fading:null};
const CC_SECTIONS=[{id:'machine',name:'Machine',c:'#30D158',ic:'chip'},{id:'android',name:'Android',c:'#64D2FF',ic:'phone'},{id:'jobs',name:'Scheduled jobs',c:'#FF9F0A',ic:'clock'},{id:'watches',name:'Watches',c:'#BF5AF2',ic:'eye'}];
function ccToggle(){if(CC.el)ccClose();else ccOpen();}
function ccOpen(sec,now){
  if(dialogOpen)return;
  const fresh=WT.list?.some(w=>WT.st[w.id]?.fresh);
  const id=sec||(fresh?'watches':CC.cur);
  if(CC.el){ccShow(id,!now);return;}
  /* one still fading out goes at once (no second sheet) */
  if(CC.fading){clearTimeout(CC.fading.t);CC.fading.el.remove();CC.fading.sc.remove();CC.fading=null;}
  closeMenu(true);closeCPop();hideGit();closePrefs(true);closeShip(true);ckPanel(false,true);mdClose(true);ugClose(true);
  CC.back=document.activeElement;
  const scrim=document.createElement('div');scrim.className='pf-scrim';
  const el=document.createElement('div');el.className='prefs ccs mx';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Control center');
  const i=MC.info,g=i?.gpu;
  el.innerHTML=`<nav class="pf-nav" aria-label="Control center sections"><div class="pf-lights"><button class="x" data-mx="cc-close" data-tip="Close (Esc)" aria-label="Close the Control center"></button><span></span><span></span></div>`+
    `<div class="pf-card-t" style="margin:0 8px 8px;text-transform:uppercase;letter-spacing:.04em;font-size:calc(11px*var(--k));color:var(--faint);font-weight:700">Control center</div>`+
    CC_SECTIONS.map(s=>`<button class="pf-it" data-mx="cc-sec" data-sec="${s.id}" aria-current="false" style="--c:${s.c}"><span class="sq">${mxIc(s.ic)}</span>${s.name}<span class="nb" data-nb="${s.id}"></span></button>`).join('')+
    `<div class="cc-foot">${i?`<b>${esc(mxCpu(i.cpuName))}</b><br>${g?esc(g.name.replace(/^NVIDIA (GeForce )?/,''))+', '+Math.round(g.vramTotal/GB)+' GB<br>':''}${Math.round(i.ramTotal/GB)} GB memory`:'Watches run while Nova is open.'}</div></nav>`+
    `<div class="pf-main"><div class="pf-head"><h2></h2><div class="hx"></div></div><div class="pf-body"></div><div class="toast" role="status"></div></div>`;
  CC.el=el;CC.scrim=scrim;
  scrim.addEventListener('click',()=>ccClose());
  document.body.append(scrim,el);$('#app').inert=true;
  ccShow(id,false);
  const focus=()=>CC.el===el&&el.querySelector('.pf-it[aria-current=true]')?.focus({preventScroll:true});
  if(now||RM.matches){scrim.classList.add('now','on');el.classList.add('now','on');focus();requestAnimationFrame(()=>{scrim.classList.remove('now');el.classList.remove('now');});}
  else requestAnimationFrame(()=>{if(CC.el!==el)return;scrim.classList.add('on');el.classList.add('on');focus();});
  ccButtons();log.debug('control center','opened',{section:id,from:now?'key':'click'});
}
function ccClose(now){
  if(!CC.el)return false;
  const el=CC.el,sc=CC.scrim,back=CC.back;CC.el=CC.scrim=CC.back=null;clearTimeout(CC.seenT);
  if(!PF.el)$('#app').inert=false;
  if(now)  {el.remove();sc.remove();}
  else{el.classList.add('out');el.classList.remove('on');sc.classList.remove('on');CC.fading={el,sc,t:setTimeout(()=>{el.remove();sc.remove();if(CC.fading?.el===el)CC.fading=null;},220)};}
  ccButtons();mxSync();
  if(back?.isConnected&&back!==document.body)back.focus({preventScroll:true});
  return true;
}
function ccButtons(){for(const b of document.querySelectorAll('.ccbtn'))b.setAttribute('aria-expanded',String(!!CC.el));}
function ccShow(id,anim){
  const el=CC.el;if(!el)return;const sec=CC_SECTIONS.find(s=>s.id===id)||CC_SECTIONS[0];CC.cur=sec.id;
  for(const b of el.querySelectorAll('.pf-it'))b.setAttribute('aria-current',String(b.dataset.sec===sec.id));
  el.querySelector('.pf-head h2').textContent=sec.name;
  const docked=!!DK.t[sec.id],pop=docked?'':`<button class="mini" data-mx="dock" data-sec="${sec.id}" data-tip="Open ${sec.name} as a window on the board">${mxIc('popout')}Window</button>`;
  const hx={machine:()=>`<span>${esc(mcHw())}</span>`,android:()=>AD.b?`<span data-adbver>${AD.state?.version?'adb '+esc(AD.state.version):''}</span><button class="mini" data-mx="pair-toggle" aria-expanded="${!!AD.pairOpen}">${mxIc('plus')}Pair new device</button>`:'',
    jobs:()=>JB.b?`<span data-jbf>${jbFilterHTML()}</span><button class="ib" data-mx="jb-refresh" data-tip="Read again" aria-label="Read the scheduled tasks again">${mxIc('refresh')}</button>`:'',
    watches:()=>`<button class="mini pri" data-mx="wt-form" aria-expanded="${!!WT.formOpen}">${mxIc('plus')}New watch</button>`}[sec.id]();
  el.querySelector('.pf-head .hx').innerHTML=(docked?'':hx)+pop;
  const body=el.querySelector('.pf-body');
  body.innerHTML=`<div class="pf-pane${anim?' in':''}">`+(docked?`<div class="docked">${mxIc(sec.ic)}<span>${sec.name} is a window on the board.</span><div class="row2"><button class="mini pri" data-mx="dock-show" data-sec="${sec.id}">Show it</button><button class="mini" data-mx="dock-back" data-sec="${sec.id}">Put it back here</button></div></div>`
    :{machine:()=>mcMachineHTML('cc'),android:()=>adHTML('cc'),jobs:()=>jbHTML('cc'),watches:()=>wtHTML('cc')}[sec.id]())+'</div>';
  body.scrollTop=0;
  if(!docked&&sec.id==='machine'){mcFill(body);MC.procAt=0;mcPaint();}
  clearTimeout(CC.seenT);if(sec.id==='watches')CC.seenT=setTimeout(()=>{if(CC.el&&CC.cur==='watches')wtSeen();},1200);
  ccBadges();mxSync();
}
function ccBadges(){
  const fresh=WT.list?WT.list.filter(w=>WT.st[w.id]?.fresh).length:0;
  for(const b of document.querySelectorAll('.ccbtn .cc-badge')){const t=fresh?String(fresh):'';if(b.textContent!==t)b.textContent=t;}
  if(!CC.el)return;
  const failed=(JB.data?.list||[]).filter(j=>j.enabled&&j.lastResult!=null&&j.lastResult!==0&&!j.running).length;
  const v={machine:MC.info?.gpu&&MC.cur.gpu!=null?Math.round(MC.cur.gpu)+'%':MC.cur.cpu!=null?Math.round(MC.cur.cpu)+'%':'',android:AD.b&&AD.state?String(adDevs().length):'',
    jobs:failed?`<span class="pp r" data-tip="${failed} failed">${failed}</span>`:JB.data?String(JB.data.list.length):'',
    watches:fresh?`<span class="pp p" data-tip="${fresh} changed">${fresh}</span>`:String(WT.list?.length||0)};
  for(const n of CC.el.querySelectorAll('[data-nb]')){const h=v[n.dataset.nb]??'';if(n.innerHTML!==h)n.innerHTML=h;}
}
/* keys: app.control
   Ctrl+Shift+M (by the key's position, so on the Hebrew layout too) opens the Control center at once and closes
   it again, from a terminal too (shells and Claude Code have no use for it); never while a question is up. While
   it is open it holds Escape (closes it) and Tab (stays inside). Escape also closes the Machine dropdown. */
function ccKey(e){
  if(e.ctrlKey&&e.shiftKey&&!e.altKey&&!e.metaKey&&(e.code==='KeyM'||((!e.code||e.code==='Unidentified')&&(e.key==='m'||e.key==='M')))){
    e.preventDefault();e.stopPropagation();if(e.repeat)return true;
    HK_RUN['app.control']();return true;}
  if(e.key==='Escape'&&$('.pinpop')){e.preventDefault();e.stopPropagation();pinClose();return true;}
  if(e.key==='Escape'&&UG.card&&!CC.el){e.preventDefault();e.stopPropagation();ugClose(true);return true;}
  if(e.key==='Escape'&&MC.drop&&!CC.el){e.preventDefault();e.stopPropagation();mdClose(true);MC.ms?.focus({preventScroll:true});return true;}
  if(!CC.el)return false;
  if(secKey(CC.el,e,id=>ccShow(id,false)))return true;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();ccClose(true);return true;}
  if(e.key==='Tab'){
    const f=[...CC.el.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]')].filter(x=>x.getClientRects().length),i=f.indexOf(document.activeElement);
    if(i<0||(!e.shiftKey&&i===f.length-1)||(e.shiftKey&&i===0)){e.preventDefault();(e.shiftKey?f[f.length-1]:f[0])?.focus();}
    return true;}
  if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&(e.key==='='||e.key==='+'||e.key==='-'||e.key==='0'))return false;
  return !!e.target?.closest?.('.ccs');
}

