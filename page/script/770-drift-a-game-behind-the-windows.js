/* ==================== Drift: a game behind the windows (round 19) ====================
   A boat on open water behind every window (design: mockups/round19/1-drift.html; spec:
   docs/superpowers/specs/2026-12-01-drift-design.md). Every window that is not away(t) is an island. Mouse only:
   it never takes the keys. Nothing exists while it is off; the loop runs only while it is on, not paused and
   Nova has the focus (mxAway). A Claude window waiting on the user pauses it (ckWaiting, from ckRender); only
   a click on Resume goes on. The best score is kept in canvas-terminal-drift; on/off never is. */
/* var, not const: applySettings, renderStrip, ckRender and the board's right-click read DR before this runs */
var DR={on:false,paused:false,why:'',ask:null,answered:false,k:1,w:0,h:0,canvas:null,ctx:null,hud:null,card:null,ro:null,
  boat:null,lights:[],fx:[],wake:[],isl:[],score:0,best:+(store.get('canvas-terminal-drift')?.best)||0,left:60,over:false,steer:null,
  frames:0,raf:0,last:0,retry:0,folded:false,own:false,sl:-1,st:-1,hudSig:''};
const DR_ROUND=60,DR_LIGHTS=5;
function drIslands(){
  const sl=board.scrollLeft,st=board.scrollTop,out=[];
  for(const t of tiles)if(!away(t)&&!t.el.classList.contains('closing'))out.push({x:t.x+(t.off||0)-sl,y:t.y-st,w:t.el.offsetWidth,h:t.el.offsetHeight,t});
  return out;
}
const drIn=(x,y,m)=>DR.isl.some(r=>x>r.x-m&&x<r.x+r.w+m&&y>r.y-m&&y<r.y+r.h+m);
/* the water ends at the Nova AI hub's top while the bar is docked (the dock covers the board's bottom edge) */
const drBot=()=>DR.h-hubReserve();
const drOpen=(x,y,m)=>{const k=DR.k;return x>20*k&&y>56*k&&x<DR.w-20*k&&y<Math.min(DR.h-64*k,drBot()-14*k)&&!drIn(x,y,m);};
function drSpawn(){
  const b=DR.boat,k=DR.k;
  for(let i=0;i<40;i++){const x=Math.random()*DR.w,y=Math.random()*DR.h;
    if(drOpen(x,y,26*k)&&Math.hypot(x-b.x,y-b.y)>90*k){DR.lights.push({x,y,t:Math.random()*6});return true;}}
  DR.retry=1;return false;
}
/* the boat starts on the open water nearest the bottom center */
function drStartSpot(){
  const cx=DR.w/2,cy=DR.h*.82,k=DR.k;
  for(let r=0;r<Math.max(DR.w,DR.h);r+=24*k)for(let a=0;a<12;a++){const x=cx+Math.cos(a/12*6.283)*r,y=cy+Math.sin(a/12*6.283)*r;if(drOpen(x,y,14*k))return{x,y};if(!r)break;}
  return{x:cx,y:cy};
}
function drReset(){
  DR.isl=drIslands();const p=drStartSpot();
  DR.boat={x:p.x,y:p.y,vx:0,vy:0,a:-Math.PI/2};DR.lights=[];DR.fx=[];DR.wake=[];DR.score=0;DR.left=DR_ROUND;DR.over=false;DR.retry=0;
  for(let i=0;i<DR_LIGHTS;i++)drSpawn();
  drHud();
}
function drHud(){
  if(!DR.hud)return;
  const s=Math.ceil(DR.left),sig=[DR.over,DR.score,s,DR.best].join();if(sig===DR.hudSig)return;DR.hudSig=sig;
  DR.hud.innerHTML=DR.over
    ?`<b>Drift</b><span>Round over: <b>${DR.score}</b> lights</span><span class="k">best ${DR.best}</span><button data-dr="again">Play again</button>`
    :`<b>Drift</b><span><b>${DR.score}</b> lights</span><span>${Math.floor(s/60)}:${String(s%60).padStart(2,'0')} left</span><span class="k">best ${DR.best}</span><span class="hint">hold the mouse on open water to steer</span><button data-dr="pause">Pause</button>`;
}
function drCard(){
  const c=DR.card;if(!c)return;
  c.innerHTML=DR.why==='need'&&!DR.answered
    ?`<b>Paused</b><span>Claude in ${esc(DR.ask?ckName(DR.ask):'a window')} is asking you something.</span><button class="go" data-dr="go">Go to it</button>`
    :DR.why==='need'?`<b>Answered</b><span>The game waited for you.</span><button data-dr="resume">Resume</button>`
    :`<b>Paused</b><button data-dr="resume">Resume</button>`;
}
function drPause(why){
  if(!DR.on)return;
  DR.paused=true;DR.why=why;DR.steer=null;if(why!=='need'){DR.ask=null;DR.answered=false;}
  DR.hud.hidden=true;DR.card.hidden=false;drCard();drSync();
}
function drResume(){
  if(!DR.on||!DR.paused)return;
  DR.paused=false;DR.why='';DR.ask=null;DR.answered=false;DR.card.hidden=true;DR.hud.hidden=false;DR.hudSig='';drHud();drSync();
}
/* from ckRender: a Claude window waiting on the user pauses the game; once nothing waits, the card says so */
function drNeed(){
  if(!DR?.on)return;
  const w=ckWaiting()[0];
  if(w){if(DR.why!=='need')drPause('need');if(DR.ask!==w||DR.answered){DR.ask=w;DR.answered=false;drCard();}}
  else if(DR.why==='need'&&!DR.answered){DR.answered=true;drCard();}
}
function drSize(){
  if(!DR.on)return;
  DR.k=SET.size/16;
  const w=board.clientWidth,h=board.clientHeight,d=devicePixelRatio||1,c=DR.canvas;
  /* a new size clears the canvas, so it is drawn again at once (no empty frame while the sidebar folds) */
  if(w!==DR.w||h!==DR.h||d!==DR.d){DR.w=w;DR.h=h;DR.d=d;c.width=Math.round(w*d);c.height=Math.round(h*d);c.style.width=w+'px';c.style.height=h+'px';DR.ctx.setTransform(d,0,0,d,0,0);}
  DR.sl=DR.st=-1;drScroll();DR.isl=drIslands();
  drDraw(performance.now()/1000);
}
/* the canvas covers the visible part of the board, also while the board scrolls */
function drScroll(){
  const l=board.scrollLeft,t=board.scrollTop;
  if(l!==DR.sl||t!==DR.st){DR.sl=l;DR.st=t;DR.canvas.style.transform=`translate(${l}px,${t}px)`;}
}
function drSync(){
  if(!DR?.on)return;
  const run=!DR.paused&&!mxAway();
  if(run&&!DR.raf){DR.last=0;DR.raf=requestAnimationFrame(drFrame);}
  else if(!run&&DR.raf){cancelAnimationFrame(DR.raf);DR.raf=0;}
  if(DR.paused&&!document.hidden)drDraw(performance.now()/1000);
}
function drFrame(ts){
  DR.raf=0;if(!DR.on||DR.paused||mxAway())return;
  DR.raf=requestAnimationFrame(drFrame);
  const dt=DR.last?Math.min(.05,(ts-DR.last)/1000):0;DR.last=ts;DR.frames++;
  drScroll();DR.isl=drIslands();drStep(dt);drDraw(ts/1000,dt);
}
function drStep(dt){
  const B=DR.boat,k=DR.k;if(!dt)return;
  /* an island pushes the boat out every frame: also a window dropped or resized over it */
  const m=12*k;
  for(const r of DR.isl){const x0=r.x-m,y0=r.y-m,x1=r.x+r.w+m,y1=r.y+r.h+m;
    if(B.x>x0&&B.x<x1&&B.y>y0&&B.y<y1){
      /* out the nearest side that is on the board (a window against the edge leaves no water on that side) */
      const e=12*k,p=[x0>=e?B.x-x0:1e9,x1<=DR.w-e?x1-B.x:1e9,y0>=e?B.y-y0:1e9,y1<=drBot()-e?y1-B.y:1e9],i=p.indexOf(Math.min(...p));
      if(i===0){B.x=x0;B.vx=-Math.abs(B.vx)*.5;}else if(i===1){B.x=x1;B.vx=Math.abs(B.vx)*.5;}
      else if(i===2){B.y=y0;B.vy=-Math.abs(B.vy)*.5;}else{B.y=y1;B.vy=Math.abs(B.vy)*.5;}
      if(!DR.over)for(let n=0;n<6;n++)DR.fx.push({x:B.x,y:B.y,vx:(Math.random()-.5)*90*k,vy:(Math.random()-.5)*90*k,l:.6,foam:1});}}
  if(DR.over)return;
  DR.left-=dt;
  if(DR.left<=0){DR.left=0;DR.over=true;DR.steer=null;
    if(DR.score>DR.best){DR.best=DR.score;store.set('canvas-terminal-drift',{best:DR.best});}
    log.info('drift','round',{score:DR.score});drHud();return;}
  if(DR.steer){const dx=DR.steer.x-B.x,dy=DR.steer.y-B.y,d=Math.hypot(dx,dy)||1,f=Math.min(1,d/(120*k))*520*k;B.vx+=dx/d*f*dt;B.vy+=dy/d*f*dt;}
  const fr=Math.pow(.35,dt);B.vx*=fr;B.vy*=fr;B.x+=B.vx*dt;B.y+=B.vy*dt;
  const sp=Math.hypot(B.vx,B.vy);if(sp>8*k)B.a=Math.atan2(B.vy,B.vx);
  if(sp>30*k&&Math.random()<.7)DR.wake.push({x:B.x-Math.cos(B.a)*12*k,y:B.y-Math.sin(B.a)*12*k,l:1});
  const e=12*k;
  if(B.x<e){B.x=e;B.vx=Math.abs(B.vx)*.5;}if(B.x>DR.w-e){B.x=DR.w-e;B.vx=-Math.abs(B.vx)*.5;}
  if(B.y<e){B.y=e;B.vy=Math.abs(B.vy)*.5;}if(B.y>drBot()-e){B.y=drBot()-e;B.vy=-Math.abs(B.vy)*.5;}
  for(let i=DR.lights.length-1;i>=0;i--){const L=DR.lights[i];
    if(Math.hypot(L.x-B.x,L.y-B.y)<22*k){DR.lights.splice(i,1);DR.score++;drSpawn();
      for(let n=0;n<14;n++){const a=n/14*6.283;DR.fx.push({x:L.x,y:L.y,vx:Math.cos(a)*110*k,vy:Math.sin(a)*110*k,l:.7});}}
    else if(drIn(L.x,L.y,18*k)){DR.lights.splice(i,1);drSpawn();}}
  if(DR.retry>0&&(DR.retry-=dt)<=0){DR.retry=0;while(DR.lights.length<DR_LIGHTS&&drSpawn());}
  drHud();
}
function drDraw(now,dt=0){
  const g=DR.ctx,W=DR.w,H=DR.h,k=DR.k,t=RM.matches?0:now,B=DR.boat;if(!g||!B)return;
  g.clearRect(0,0,W,H);
  const bg=g.createLinearGradient(0,0,0,H);bg.addColorStop(0,'rgba(8,30,56,.88)');bg.addColorStop(1,'rgba(4,16,34,.94)');g.fillStyle=bg;g.fillRect(0,0,W,H);
  g.strokeStyle='rgba(120,190,255,.10)';g.lineWidth=1.5*k;
  for(let row=0;row<14;row++)for(let col=0;col<9;col++){const x=((col*173*k+row*61*k+t*14*k)%(W+80*k))-40*k,y=(row+.5)*H/14+Math.sin(t+col)*4*k;
    g.beginPath();g.arc(x,y,10*k,Math.PI*1.15,Math.PI*1.85);g.stroke();}
  for(const r of DR.isl){
    g.strokeStyle='rgba(255,214,140,.10)';g.lineWidth=14*k;g.beginPath();g.roundRect(r.x-9*k,r.y-9*k,r.w+18*k,r.h+18*k,22*k);g.stroke();
    g.strokeStyle=`rgba(200,235,255,${.12+Math.sin(t*1.6)*.05})`;g.lineWidth=1.5*k;g.beginPath();g.roundRect(r.x-17*k,r.y-17*k,r.w+34*k,r.h+34*k,28*k);g.stroke();}
  for(const w of DR.wake){w.l-=dt*.9;g.fillStyle=`rgba(200,235,255,${Math.max(0,w.l)*.35})`;g.beginPath();g.arc(w.x,w.y,(2+(1-w.l)*5)*k,0,7);g.fill();}
  DR.wake=DR.wake.filter(w=>w.l>0);
  for(const L of DR.lights){L.t+=dt;const p=1+Math.sin(L.t*3)*.15,R=22*k*p,rg=g.createRadialGradient(L.x,L.y,0,L.x,L.y,R);
    rg.addColorStop(0,'rgba(255,226,120,.95)');rg.addColorStop(.3,'rgba(255,197,61,.45)');rg.addColorStop(1,'rgba(255,197,61,0)');g.fillStyle=rg;g.beginPath();g.arc(L.x,L.y,R,0,7);g.fill();}
  for(const f of DR.fx){f.l-=dt;f.x+=f.vx*dt;f.y+=f.vy*dt;g.fillStyle=f.foam?`rgba(230,245,255,${Math.max(0,f.l)})`:`rgba(255,214,90,${Math.max(0,f.l)})`;g.beginPath();g.arc(f.x,f.y,2.2*k,0,7);g.fill();}
  DR.fx=DR.fx.filter(f=>f.l>0);
  g.save();g.translate(B.x,B.y);g.rotate(B.a);g.scale(k,k);
  g.fillStyle='#e8e2d4';g.beginPath();g.moveTo(15,0);g.quadraticCurveTo(4,-8,-11,-6);g.lineTo(-11,6);g.quadraticCurveTo(4,8,15,0);g.fill();
  g.fillStyle='#0A84FF';g.globalAlpha=.9;g.beginPath();g.moveTo(5,0);g.lineTo(-7,-11);g.lineTo(-7,11);g.closePath();g.fill();
  g.restore();
  if(DR.steer){g.strokeStyle='rgba(255,255,255,.25)';g.lineWidth=1;g.setLineDash([4*k,6*k]);g.beginPath();g.moveTo(B.x,B.y);g.lineTo(DR.steer.x,DR.steer.y);g.stroke();g.setLineDash([]);}
  /* paused: the water dims; the windows above it stay as they are */
  if(DR.paused){g.fillStyle='rgba(8,8,14,.45)';g.fillRect(0,0,W,H);}
}
const drPt=e=>{const r=DR.canvas.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};};
function drStart(){
  if(DR.on)return;
  DR.on=true;DR.hudSig='';DR.paused=false;DR.why='';DR.ask=null;DR.answered=false;DR.w=DR.h=DR.d=0;
  const c=DR.canvas=document.createElement('canvas');c.className='drift';c.setAttribute('aria-hidden','true');
  DR.ctx=c.getContext('2d');board.prepend(c);
  /* the press never moves the focus: typing stays with the terminal */
  c.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();if(DR.paused||DR.over)return;c.setPointerCapture(e.pointerId);DR.steer=drPt(e);});
  c.addEventListener('pointermove',e=>{if(DR.steer)DR.steer=drPt(e);});
  const up=()=>{DR.steer=null;};c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);c.addEventListener('lostpointercapture',up);
  const surf=$('#surface');
  DR.hud=document.createElement('div');DR.hud.className='dr-hud';DR.hud.id='dr-hud';
  DR.card=document.createElement('div');DR.card.className='dr-card';DR.card.id='dr-card';DR.card.hidden=true;DR.card.setAttribute('role','status');
  for(const el of [DR.hud,DR.card]){surf.appendChild(el);el.addEventListener('mousedown',e=>e.preventDefault());el.addEventListener('click',drClick);}
  DR.ro=new ResizeObserver(()=>drSize());DR.ro.observe(board);
  drSize();drReset();
  /* the sidebar hides completely for the water (the user, 2026-12-14; it folded to the rail before); stopping brings it
     back only if Drift hid it and nobody changed it since */
  if(!SIDE.hidden){DR.folded=true;DR.own=true;setHidden(true);DR.own=false;}else DR.folded=false;
  drBtn();renderStrip();log.info('drift','on');
  drNeed();drSync();
}
function drStop(){
  if(!DR.on)return;
  DR.on=false;cancelAnimationFrame(DR.raf);DR.raf=0;DR.steer=null;DR.paused=false;DR.why='';DR.ask=null;
  DR.ro?.disconnect();DR.ro=null;
  DR.canvas?.remove();DR.hud?.remove();DR.card?.remove();DR.canvas=DR.ctx=DR.hud=DR.card=null;
  if(DR.folded&&SIDE.hidden){DR.own=true;setHidden(false);DR.own=false;}DR.folded=false;
  drBtn();renderStrip();log.info('drift','off');
}
const drToggle=()=>DR.on?drStop():drStart();
function drBtn(){const b=$('#drift-btn');b.classList.toggle('on',DR.on);b.setAttribute('aria-pressed',String(DR.on));}
function drClick(e){
  const a=e.target.closest('[data-dr]')?.dataset.dr;if(!a)return;
  if(a==='pause')drPause('user');
  else if(a==='resume')drResume();
  else if(a==='again'){drReset();drSync();}
  else if(a==='go'){const t=DR.ask;if(t&&tiles.includes(t))jump(t);}
}
$('#drift-btn').addEventListener('mousedown',e=>e.preventDefault());
$('#drift-btn').addEventListener('click',drToggle);
board.addEventListener('scroll',()=>{if(DR.on&&DR.paused)requestAnimationFrame(()=>{if(DR.on){drScroll();drDraw(performance.now()/1000);}});},{passive:true});
addEventListener('focus',drSync);addEventListener('blur',drSync);document.addEventListener('visibilitychange',drSync);


/* The empty board: when no window is open (and Drift is off) a quiet note says so and points at Drift. Painted from
   renderStrip, which runs on every window change; one element, text only, never per frame. The strip (and its Drift
   button) is hidden while nothing is open, so the note names the key. */
var EB={el:null,sig:''};
function ebPaint(){
  if(!EB)return; /* renderStrip can run before this part's var is set */
  const empty=!tiles.length&&!DR?.on;
  if(!empty){if(EB.el)EB.el.hidden=true;return;}
  if(!EB.el){EB.el=document.createElement('div');EB.el.className='board-empty';EB.el.setAttribute('aria-hidden','true');$('#surface').appendChild(EB.el);}
  const cap=id=>{const k=hkKeysOf(id);return k.length?k.join('+'):'';};
  const nw=cap('win.new'),dr=cap('app.drift'),
    sig=nw+'|'+dr;
  if(sig!==EB.sig){EB.sig=sig;
    EB.el.innerHTML='<b>Nothing is open</b>'+(nw?`<span>${esc(nw)} opens a terminal, or right-click the board</span>`:'<span>Right-click the board to open a terminal</span>')
      +(dr?`<span class="dr">Bored? ${esc(dr)} starts Drift, a game behind the windows</span>`:'');}
  EB.el.hidden=false;
}
/* Nova can start with nothing open: renderStrip already ran before this part, so paint the empty board and bar once more */
setTimeout(()=>{ebPaint();renderStrip();},0);
