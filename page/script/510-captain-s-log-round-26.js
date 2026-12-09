/* ==================== captain's log (round 26): the easter egg ====================
   Three clicks on Helm's name or icon (the app's top bar, the sidebar header): the icon spins like a ship's wheel, a
   ship crosses the bottom of the board while a terminal types a hello, and the terminal grows into the Captain's log.
   CAP only counts (canvas-terminal-captain): windows opened per project, Claude replies and questions, the longest
   reply, pushes, branch switches, prompts per day and hour, most windows at once. Nothing of it is logged. The demo
   shows sample numbers. */
const CAP_KEY='canvas-terminal-captain';
const CAP=Object.assign({v:1,since:'',win:0,rep:0,push:0,sw:0,ask:0,maxWin:0,longest:0,ports:{},days:{},hours:[]},store.get(CAP_KEY)||{});
if(!CAP.since)CAP.since=ymd();
let capSaveT=0;
function capSave(){if(!REAL)return;clearTimeout(capSaveT);capSaveT=setTimeout(()=>{
  const d=Object.keys(CAP.days).sort();for(const k of d.slice(0,Math.max(0,d.length-400)))delete CAP.days[k];
  const p=Object.entries(CAP.ports).sort((a,b)=>b[1]-a[1]);if(p.length>40)CAP.ports=Object.fromEntries(p.slice(0,40));
  store.set(CAP_KEY,CAP);},2000);}
function capAct(){const k=ymd(),h=new Date().getHours();CAP.days[k]=(CAP.days[k]||0)+1;CAP.hours[h]=(CAP.hours[h]||0)+1;capSave();}
function capCount(what){CAP[what]=(CAP[what]||0)+1;capSave();}
function capWin(t){CAP.win++;const p=ckName(t)||'other';CAP.ports[p]=(CAP.ports[p]||0)+1;
  CAP.maxWin=Math.max(CAP.maxWin,tiles.filter(x=>x.kind==='term'||x.kind==='agent').length);capAct();}
function capReply(ms){CAP.rep++;if(ms>0&&ms<864e5)CAP.longest=Math.max(CAP.longest,ms);capSave();}
const capDate=s=>new Date(s+'T12:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const capDur=ms=>{const m=Math.round(ms/6e4);return ms<6e4?Math.round(ms/1e3)+'s':m<60?m+'m':Math.floor(m/60)+'h '+(m%60)+'m';};
const capHour=h=>String(h).padStart(2,'0')+':00';
const CAP_DEMO={since:'Nov 2, 2026',win:1284,rep:3402,push:211,days:31,ports:[['orbit-api',46],['pixel-notes',24],['site',12],['tools',9],['docs',6],['other',3]],
  recs:[['Longest Claude reply','14m'],['Busiest day','Nov 27 · 212 actions'],['Favorite hour','23:00'],['Branches switched','148'],['Claude questions','96'],['Most windows at once','14']]};
function capData(){
  if(!REAL)return CAP_DEMO;
  const days=Math.max(1,Math.floor((Date.now()-new Date(CAP.since+'T00:00').getTime())/864e5)+1);
  const all=Object.entries(CAP.ports).sort((a,b)=>b[1]-a[1]),tot=all.reduce((n,p)=>n+p[1],0)||1,top=all.slice(0,5),rest=all.slice(5).reduce((n,p)=>n+p[1],0);
  const ports=top.map(([n,c])=>[n,Math.round(c*100/tot)]);if(rest)ports.push(['other',Math.round(rest*100/tot)]);
  const bd=Object.entries(CAP.days).sort((a,b)=>b[1]-a[1])[0];
  let hi=-1,hn=0;CAP.hours.forEach((n,h)=>{if((n||0)>hn){hn=n;hi=h;}});
  const none='not yet';
  return{since:capDate(CAP.since),win:CAP.win,rep:CAP.rep,push:CAP.push,days,ports,
    recs:[['Longest Claude reply',CAP.longest?capDur(CAP.longest):none],['Busiest day',bd?new Date(bd[0]+'T12:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})+' · '+bd[1]+' actions':none],
      ['Favorite hour',hi>=0&&CAP.hours.reduce((a,b)=>a+(b||0),0)>=10?capHour(hi):none],['Branches switched',String(CAP.sw)],['Claude questions',String(CAP.ask)],['Most windows at once',String(CAP.maxWin)]]};
}

/* three clicks within 650 ms of each other; the first two turn the wheel a notch */
const CAPX={on:false,timers:[],raf:0,clicks:0,last:0,notch:0,idle:0};
function capBind(el){if(!el)return;el.addEventListener('click',e=>{const now=performance.now(),ic=document.getElementById('tb-icon');
  CAPX.clicks=now-CAPX.last<650?CAPX.clicks+1:1;CAPX.last=now;clearTimeout(CAPX.idle);
  if(CAPX.clicks>=3){CAPX.clicks=0;CAPX.notch=0;if(ic)ic.style.rotate='';capOpen();return;}
  if(ic){CAPX.notch+=30;ic.classList.add('cap-notch');ic.style.rotate=CAPX.notch+'deg';}
  CAPX.idle=setTimeout(()=>{CAPX.notch=0;if(ic)ic.style.rotate='';},700);});}
capBind(document.querySelector('.side-head b'));
const capLater=(ms,f)=>CAPX.timers.push(setTimeout(f,ms));
const capReduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;

function capOpen(){
  if(CAPX.on)return;CAPX.on=true;log.info('egg','captain\'s log opened');
  const rm=capReduce(),d=capData(),ic=document.getElementById('tb-icon');
  if(ic&&!rm){ic.classList.remove('cap-spin');void ic.offsetWidth;ic.classList.add('cap-spin');capLater(1150,()=>ic.classList.remove('cap-spin'));}
  const scrim=document.createElement('div');scrim.className='cap-scrim';scrim.onclick=capClose;
  const sea=document.createElement('canvas');sea.className='cap-sea';
  const w=document.createElement('div');w.className='cap-win in';w.setAttribute('role','dialog');w.setAttribute('aria-label',"Captain's log");
  w.innerHTML=`<div class="cap-bar"><i></i><i></i><i></i><b>captain's quarters</b></div><div class="cap-term"></div>${capLogHTML(d)}`;
  w.querySelector('.x').onclick=capClose;
  document.body.append(scrim,sea,w);CAPX.els=[scrim,sea,w];
  requestAnimationFrame(()=>scrim.classList.add('on'));
  if(!rm)capLater(250,()=>capSail(sea));
  capLater(rm?0:450,()=>capType(w,d,rm));
}
function capLogHTML(d){
  const cols=['#0A84FF','#30D158','#FFD60A','#FF9F0A','#FF375F','#BF5AF2'];
  const ports=d.ports.length?d.ports.map((p,i)=>`<div class="cap-port"><span class="nm">${esc(p[0])}</span><span class="tr"><i data-w="${Math.max(1,p[1])}" style="background:${cols[i%6]}"></i></span><span class="pc">${p[1]}%</span></div>`).join(''):'<div class="cap-none">No ports yet. Open a window in a project.</div>';
  const st=[[d.win,'windows opened'],[d.rep,'Claude replies'],[d.push,'pushes'],[d.days,d.days===1?'day at sea':'days at sea']];
  return `<div class="cap-lg"><button class="x" aria-label="Close">&#10005;</button>
    <div class="hd"><img src="${drawIcon()}" alt=""><div><h2>Captain's log</h2><div class="sub">${esc(pfVersion())} · at the helm since ${esc(d.since)}</div></div></div>
    <div class="cap-st">${st.map(s=>`<div><div class="n" data-n="${s[0]}">0</div><div class="l">${s[1]}</div></div>`).join('')}</div>
    <div class="cap-cols"><div><h4>Ports of call</h4>${ports}</div><div><h4>Ship's records</h4>${d.recs.map(r=>`<div class="cap-rec"><span>${r[0]}</span><b>${esc(r[1])}</b></div>`).join('')}</div></div>
    <div class="ft"><span>Fair winds, captain.</span><i>Esc or click outside to close</i></div></div>`;
}
/* the terminal types its lines: [shown at once, typed, pause after, whole line at once] */
function capType(w,d,rm){
  const body=w.querySelector('.cap-term'),n=x=>Number(x).toLocaleString('en-US'),np=d.ports.filter(p=>p[0]!=='other').length;
  const lines=[['<span class="d">PS ~&gt;</span> ','helm --captain',420],['','',0],['<span class="g">Ahoy, captain!</span> ','You found the hidden deck.',300],['','',0],
    ['<span class="d">checking the hull    </span>','<span class="g">ok</span>',120,1],['<span class="d">counting windows     </span>',`<span class="b">${n(d.win)}</span>`,120,1],
    ['<span class="d">reading Claude\'s log </span>',`<span class="c">${n(d.rep)} replies</span>`,120,1],['<span class="d">charting ports       </span>',`<span class="y">${np?np+(np>1?' projects':' project'):'none yet'}</span>`,260,1],['','',0],
    ['<span class="p">opening the captain\'s log</span> ','#prog',0]];
  let li=0,ci=0,html='';
  const paint=()=>{body.innerHTML=html+'<span class="cap-cur"></span>';};
  const step=()=>{
    if(!CAPX.on||li>=lines.length)return;
    const [pre,txt,pause,whole]=lines[li];
    if(ci===0)html+=pre;
    if(txt==='#prog'){html+='<span class="cap-prog"><i></i></span>';body.innerHTML=html;const bar=body.querySelector('.cap-prog i'),t0=performance.now(),ms=rm?1:1100;
      const fill=t=>{const k=Math.min(1,(t-t0)/ms);bar.style.width=(k*100)+'%';if(k<1)CAPX.raf2=requestAnimationFrame(fill);else capLater(250,()=>capToLog(w,rm));};CAPX.raf2=requestAnimationFrame(fill);return;}
    if(whole||rm){html+=txt+'\n';li++;ci=0;paint();capLater(rm?0:pause+(whole?160:0),step);return;}
    if(ci<txt.length){html+=txt[ci++];paint();capLater(48,step);}
    else{html+='\n';li++;ci=0;paint();capLater(pause||60,step);}};
  capLater(rm?0:500,step);
}
function capToLog(w,rm){
  w.classList.remove('in');w.classList.add('log');
  const count=(el,to)=>{const t0=performance.now(),ms=rm?1:1000;const f=t=>{if(!CAPX.on)return;const k=Math.min(1,(t-t0)/ms),e=1-Math.pow(1-k,3);el.textContent=Math.round(to*e).toLocaleString('en-US');if(k<1)requestAnimationFrame(f);};requestAnimationFrame(f);};
  w.querySelectorAll('[data-n]').forEach((el,i)=>capLater(rm?0:380+i*110,()=>count(el,+el.dataset.n)));
  const max=Math.max(1,...[...w.querySelectorAll('[data-w]')].map(b=>+b.dataset.w));
  w.querySelectorAll('[data-w]').forEach((b,i)=>capLater(rm?0:560+i*80,()=>{b.style.width=(b.dataset.w/max*100)+'%';}));
}
function capClose(){
  if(!CAPX.on)return;CAPX.on=false;CAPX.timers.forEach(clearTimeout);CAPX.timers=[];cancelAnimationFrame(CAPX.raf);cancelAnimationFrame(CAPX.raf2);
  const [scrim,sea,w]=CAPX.els||[];CAPX.els=null;
  scrim?.classList.remove('on');w?.classList.remove('in','log');w?.classList.add('out');sea?.remove();
  setTimeout(()=>{scrim?.remove();w?.remove();},300);
}
/* keys: app.escape */
document.addEventListener('keydown',e=>{if(CAPX.on&&e.key==='Escape'){e.preventDefault();e.stopPropagation();capClose();}},true);

/* the ship: a boat in Helm's colors, a V wake, foam and ripples, along the bottom of the board */
const CAP_COLS=['#0A84FF','#30D158','#FFD60A','#FF9F0A','#FF375F','#BF5AF2'];
function capBoat(g,t,ghost){
  const hull=g.createLinearGradient(0,-4,0,16);hull.addColorStop(0,ghost?'#3a3650':'#4a4566');hull.addColorStop(1,'#16141f');
  g.beginPath();g.moveTo(-40,-3);g.lineTo(44,-3);g.bezierCurveTo(38,6,30,13,18,14);g.lineTo(-30,14);g.bezierCurveTo(-36,12,-39,6,-40,-3);g.closePath();g.fillStyle=hull;g.fill();
  if(!ghost){g.strokeStyle='rgba(255,255,255,.28)';g.lineWidth=1;g.beginPath();g.moveTo(-40,-3);g.lineTo(44,-3);g.stroke();}
  const st=g.createLinearGradient(-36,0,40,0);CAP_COLS.forEach((c,i)=>st.addColorStop(i/5,c));
  g.fillStyle=st;g.beginPath();g.moveTo(-38,2);g.lineTo(40,2);g.lineTo(37,5);g.lineTo(-37,5);g.closePath();g.fill();
  g.strokeStyle='#e6e6ee';g.lineWidth=2.2;g.lineCap='round';g.beginPath();g.moveTo(2,-3);g.lineTo(2,-72);g.stroke();
  g.lineWidth=1.6;g.beginPath();g.moveTo(2,-10);g.lineTo(-30,-8);g.stroke();
  const b=Math.sin(t/420)*2.5;
  const ms=g.createLinearGradient(-30,-70,0,-8);ms.addColorStop(0,'#ffffff');ms.addColorStop(1,'#cfe6ff');
  g.fillStyle=ms;g.beginPath();g.moveTo(0,-68);g.quadraticCurveTo(-20-b,-36,-28,-11);g.lineTo(0,-11);g.closePath();g.fill();
  g.strokeStyle='rgba(10,132,255,.35)';g.lineWidth=1;g.beginPath();g.moveTo(-6,-52);g.quadraticCurveTo(-12-b*.5,-36,-14,-12);g.stroke();
  const js=g.createLinearGradient(4,-62,36,-6);js.addColorStop(0,'rgba(255,255,255,.95)');js.addColorStop(1,'rgba(191,90,242,.55)');
  g.fillStyle=js;g.beginPath();g.moveTo(5,-64);g.quadraticCurveTo(24+b,-36,40,-6);g.lineTo(5,-6);g.closePath();g.fill();
  for(let i=0;i<6;i++){const x0=2+i*3.2,x1=x0+3.2,w0=Math.sin(t/140-i*.7)*1.6,w1=Math.sin(t/140-(i+1)*.7)*1.6,h0=4.4*(1-i/6),h1=4.4*(1-(i+1)/6);
    g.fillStyle=CAP_COLS[i];g.beginPath();g.moveTo(x0,-76+w0-h0);g.lineTo(x1,-76+w1-h1);g.lineTo(x1,-76+w1+h1);g.lineTo(x0,-76+w0+h0);g.closePath();g.fill();}
}
function capSail(cv){
  const W=innerWidth,H=innerHeight,dpr=devicePixelRatio||1;cv.width=W*dpr;cv.height=H*dpr;const g=cv.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);
  const y0=H-100,dur=6200,t0=performance.now(),trail=[],ripples=[],foam=[];let lastR=0;
  const pos=k=>({x:-80+(W+160)*k,y:y0+Math.sin(k*Math.PI*3)*10});
  const frame=t=>{if(!CAPX.on)return;
    const k=Math.min(1,(t-t0)/dur),e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2,ke=k*.7+e*.3,{x,y}=pos(ke),nx=pos(Math.min(1,ke+.002)),ang=Math.atan2(nx.y-y,nx.x-x);
    const sx=x-48*Math.cos(ang),sy=y+4;
    if(k<1){trail.push({x:sx,y:sy,t});if(t-lastR>240){lastR=t;ripples.push({x:sx,y:sy,t});}
      for(let i=0;i<2;i++)foam.push({x:sx+Math.random()*6,y:sy+(Math.random()-.5)*4,vx:-(.3+Math.random()*.6),vy:(Math.random()-.5)*.5,t});}
    while(trail.length&&t-trail[0].t>2200)trail.shift();
    g.clearRect(0,0,W,H);
    const wl=g.createLinearGradient(0,0,W,0);wl.addColorStop(0,'rgba(100,210,255,0)');wl.addColorStop(Math.max(.01,Math.min(.99,x/W)),'rgba(100,210,255,.10)');wl.addColorStop(1,'rgba(100,210,255,0)');
    g.fillStyle=wl;g.fillRect(0,y0-1,W,2);
    for(let i=ripples.length-1;i>=0;i--){const r=ripples[i],a=(t-r.t)/1800;if(a>=1){ripples.splice(i,1);continue;}
      g.strokeStyle=`rgba(100,210,255,${.28*(1-a)})`;g.lineWidth=1.2;g.beginPath();g.ellipse(r.x,r.y,6+a*46,1.5+a*9,0,0,7);g.stroke();}
    for(const side of [-1,1])for(let i=1;i<trail.length;i++){const p=trail[i-1],q=trail[i],ap=(t-p.t)/2200,aq=(t-q.t)/2200;
      g.strokeStyle=`rgba(160,225,255,${.55*(1-ap)*(1-ap)})`;g.lineWidth=1.8*(1-ap)+.4;g.beginPath();g.moveTo(p.x,p.y+side*ap*30);g.lineTo(q.x,q.y+side*aq*30);g.stroke();}
    for(let i=1;i<trail.length;i++){const p=trail[i-1],q=trail[i],a=(t-p.t)/900;if(a>=1)continue;
      g.strokeStyle=`rgba(255,255,255,${.5*(1-a)})`;g.lineWidth=3*(1-a);g.beginPath();g.moveTo(p.x,p.y);g.lineTo(q.x,q.y);g.stroke();}
    for(let i=foam.length-1;i>=0;i--){const f=foam[i],a=(t-f.t)/900;if(a>=1){foam.splice(i,1);continue;}f.x+=f.vx;f.y+=f.vy;
      g.fillStyle=`rgba(255,255,255,${.6*(1-a)})`;g.beginPath();g.arc(f.x,f.y,1.3*(1-a)+.3,0,7);g.fill();}
    if(k<1){const gl=g.createRadialGradient(x,y+4,2,x,y+4,70);gl.addColorStop(0,'rgba(100,210,255,.22)');gl.addColorStop(1,'rgba(100,210,255,0)');
      g.fillStyle=gl;g.beginPath();g.ellipse(x,y+4,70,16,0,0,7);g.fill();
      const bob=Math.sin(t/300)*1.6,tilt=ang+Math.sin(t/380)*.04;
      g.save();g.translate(x,y+2);g.scale(1.35,-.6);g.rotate(-tilt);g.globalAlpha=.14;capBoat(g,t,true);g.restore();
      g.save();g.translate(x,y+bob);g.rotate(tilt);g.scale(1.35,1.35);capBoat(g,t,false);g.restore();}
    if(k<1||ripples.length||foam.length||trail.length)CAPX.raf=requestAnimationFrame(frame);else g.clearRect(0,0,W,H);};
  CAPX.raf=requestAnimationFrame(frame);
}
