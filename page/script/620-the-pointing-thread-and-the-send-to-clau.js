/* ---- the pointing thread and the send to Claude (rounds 52 A and 53 C; the user, 2026-12-08) ----
   mockups/round52/a-thread.html and mockups/round53/c-thread.html (their fx.js). When a tool's answer is about one
   window (NOVA_POINT), a thin thread of flowing gold dots runs from Nova AI to that window's nearest edge and the window's
   edge glows gold (.nova-hl): the thread arrives in 400 ms, holds 900 ms and pulls back into her in 300 ms while the
   glow fades. When Nova AI must ask which window (an answer whose choices are windows), every choice gets a thread, each
   140 ms after the one before, held 1.8 s, with its number (1, 2...) at the thread's end in the order the answer lists
   them (at most NOVA_TH_MAX). send_to_claude plays the send instead: the same thread to the Claude window's input line
   (its lower edge, where Claude Code's input sits) while the text goes in (out in 300 ms, held to 750 ms, back by
   1.05 s), then, when Nova saw Claude start, a short gold working shimmer over its title bar (450 ms, a CSS animation
   of transform and opacity); when it could not see Claude start (the answer's unverified), no shimmer. Claude's own
   working state stays Nova's as before (the cockpit); there is no new busy dot.
   - Nova AI hidden: the threads start from the NOVA AI button (over the top bar).
   - A minimized window, or one (almost) out of the board's view: the thread goes to its button in the bottom bar,
     which glows; no button (the bar hidden): no thread for that window (the builder's call). A folded window points
     to its title bar, which is what shows of it.
   - Reduced motion: no travelling dots and no shimmer; the window's highlight fades in (200 ms), holds and fades out
     (300 ms), with the numbers when Nova AI asks.
   - One run at a time, as the black hole's: one that comes while another plays waits (at most NOVA_TH_WAITS; more
     drop the oldest); a hide or show flight, Nova AI hidden or turned off, or Nova out of sight ends it at once and drops
     the waiting ones. NOVA.fx is the run now ({kind:'thread'|'send', from:'nova'|'button', t, ask, rm, ps}), NOVA.fxW
     the ones waiting, NOVA.fxLast and NOVA.fxN as for the black hole, NOVA.fxShim how many shimmers played.
   Everything moves in Nova AI's own frame loop (the dots on one canvas over the run's area, .nova-thread); rects are read
   once when a run starts, never in a frame; the page only gets class changes (the glow's and the numbers' fades are
   CSS transitions). */
const NOVA_TH_ARR=.4,NOVA_TH_HOLD=.9,NOVA_TH_ASK=1.8,NOVA_TH_FADE=.3,NOVA_TH_STEP=.14,NOVA_TH_MAX=4,NOVA_TH_WAITS=3,
  NOVA_TH_DOTS=72,NOVA_SEND_DOTS=64,NOVA_SEND_DUR=1.05,NOVA_SEND_SHIM=.95,NOVA_SHIM_MS=450;
/* which tool answers point, and at what: name -> (answer, ctx) => the window the answer is about (ctx.win, which the
   tool sets), or null. Asked only for answers that are not errors; an error whose choices are windows points at each
   choice, numbered (novaPointAfter), whatever the tool */
const NOVA_POINT={
  /* an action on the one window the call named (fold, fill, minimize, to the front, a terminal key...); several
     windows, the front one by default, or one it closed: none */
  nova_action:(r,c)=>c.win,
  /* claude_status reports every Claude window: it points only when one is open (the answer is about that one) */
  claude_status:(r,c)=>c.win,
  /* see_app read one window's controls (its where named a window) */
  see_app:(r,c)=>c.win,
  /* use_app pressed, typed in, picked or switched a control inside a window */
  use_app:(r,c)=>c.win,
  /* ship status or run on one project with a window open (hand's new window pings itself) */
  ship:(r,c)=>c.win,
  /* scripts stop and running (one server) and a preview that was already open: that server's window; list, run and a new preview never point (a new window pings itself) */
  scripts:(r,c)=>c.win,
  /* media on one window (the peek, several windows, next's and compare's new windows: none) */
  media:(r,c)=>c.win,
  /* a map entry on one existing window (diff, pin or zoom there); lists and new windows: none */
  nova_tool:(r,c)=>c.win,
  /* send_to_claude plays the send (novaSend, its shimmer by the answer) instead of a thread */
  send_to_claude:()=>null,
  /* list_windows is a list: no thread */
  list_windows:()=>null,
  /* open_claude, open_terminal and resume_claude bring a new window to the front with its own ping: no thread */
  open_claude:()=>null,open_terminal:()=>null,resume_claude:()=>null};
/* after a tool's answer (novaRunTool): the send's shimmer by its answer, then the threads. raw is the tool's own
   answer (its vals: what each choice stands for), r the one Nova AI gets */
function novaPointAfter(name,raw,r,ctx){
  if(ctx.send)novaSendSeen(ctx.send,r.error==null&&!r.unverified);
  if(r.error!=null){
    const v=Array.isArray(raw?.vals)&&Array.isArray(r.choices)?raw.vals.slice(0,r.choices.length):[];
    if(v.length>1&&v.every(x=>tiles.includes(x)))novaPoint(v,true);
    return;}
  const f=Object.hasOwn(NOVA_POINT,name)?NOVA_POINT[name]:null,t=f?f(r,ctx):null;
  if(t)novaPoint([t],false);
}
/* threads to windows ts (ask: Nova AI asks which one; numbered as listed). Returns the run (now or waiting) or null */
function novaPoint(ts,ask){
  const ps=[...new Set(ts)].slice(0,NOVA_TH_MAX).map((t,i)=>({t,n:ask?i+1:0})).filter(p=>hkLive(p.t));
  return ps.length?novaFxAdd({kind:'thread',ps,ask:!!ask}):null;
}
/* the send to Claude window t, as the text goes in; novaSendSeen settles whether Claude started (ok) */
function novaSend(t){return hkLive(t)?novaFxAdd({kind:'send',ps:[{t,n:0}],ask:false,ok:null,at:performance.now()}):null;}
function novaSendSeen(J,ok){
  if(!J||J.ok!=null)return;J.ok=!!ok;
  /* the thread is back already: the shimmer now, while it still reads as the send's (Nova's wait to see it start) */
  if(J.ok&&J.late&&performance.now()-J.at<NOVA_SENT_WAIT+2000)novaShim(J);
}
/* the working shimmer over the Claude window's title bar */
function novaShim(J){
  const t=J.ps[0].t;
  if(J.shim||J.dead||SET.nova===false||!hkLive(t)||away(t)||RM.matches||document.hidden)return;
  J.shim=true;NOVA.fxShim=(NOVA.fxShim||0)+1;
  t.el.querySelector(':scope>.nova-shim')?.remove();
  const s=document.createElement('div');s.className='nova-shim';s.setAttribute('aria-hidden','true');t.el.appendChild(s);
  setTimeout(()=>s.remove(),NOVA_SHIM_MS+60);
}
function novaFxAdd(J){
  if(SET.nova===false||!NOVA.ready||document.hidden)return null;
  if(!NOVA.el)novaMount();
  /* round 54 A: windows closed while a close plays join it (70 ms after the last), or the close that waits */
  if(J.kind==='close'){
    if(NOVA.fx?.kind==='close'){novaCloseMore(NOVA.fx,J.ws);return NOVA.fx.job;}
    const w=NOVA.fxW?.find(x=>x.kind==='close');if(w){w.ws.push(...J.ws);return w;}}
  /* one at a time: it waits (a reduced-motion fade of rows never holds anything up) */
  if(NOVA.fx&&NOVA.fx.kind!=='fade'){const W=NOVA.fxW||(NOVA.fxW=[]);W.push(J);if(W.length>NOVA_TH_WAITS)novaJobDrop(W.shift());return J;}
  return novaFxStart(J)?J:null;
}
const novaFxStart=J=>J.kind==='close'?novaCloseStart(J):J.kind==='move'||J.kind==='copy'?novaMoveStart(J):J.kind==='search'?novaSearchStart(J):novaThreadStart(J);
/* a waiting job that will not run: a move's held rows just go, its target folder opens (round 55 B) */
function novaJobDrop(J){if(!J)return;J.dead=true;if(J.rows?.length)novaHoleTake(J.rows,false);novaJobAfter(J);}
/* where a thread to window t ends: {end (the rect it ends at), glow (the rect that glows), btn (its bar button)} or null */
function novaAim(t,send,br){
  if(!hkLive(t))return null;
  const viaBtn=()=>{const b=mzButton(t),r=b?.getBoundingClientRect();if(!r||!r.width)return null;
    const R={l:r.left,t:r.top,r:r.right,b:r.bottom};return{end:R,glow:R,btn:true};};
  if(t.mz)return viaBtn();
  const r=t.el.getBoundingClientRect(),R={l:Math.max(r.left,br.left),t:Math.max(r.top,br.top),r:Math.min(r.right,br.right),b:Math.min(r.bottom,br.bottom)};
  if(R.r-R.l<40||R.b-R.t<20)return viaBtn();
  const fold=t.el.classList.contains('min');
  return{end:send&&!fold?{l:R.l+14,r:R.r-14,t:Math.max(R.t,R.b-48),b:Math.max(R.t,R.b-12)}:R,glow:R,btn:false};
}
function novaThreadStart(J){
  const shown=novaVisible()&&!NOVA.fly,Bt=shown?null:novaBtnPt();
  if((!shown&&!Bt)||document.hidden){J.dead=true;return false;}
  const rm=RM.matches,send=J.kind==='send';
  let N;
  if(shown){if(!NOVA.org)novaOrigin();const o=NOVA.org||{x:0,y:0};N={x:o.x+NOVA.x,y:o.y+NOVA.y,r:(NOVA.cur||NOVA.size)*.17};}
  else N={x:Bt.x,y:Bt.y,r:12};
  /* the layout, read once: the board's box and each window's (or its bar button's) */
  const br=board.getBoundingClientRect(),top=!shown,ps=[],pts=[[N.x-24,N.y-24],[N.x+24,N.y+24]];
  const hold=send?(rm?.5:0):J.ask?NOVA_TH_ASK:NOVA_TH_HOLD;
  for(const p of J.ps){
    const g=novaAim(p.t,send,br);if(!g)continue;
    const R=g.end,X={x:Math.min(R.r,Math.max(R.l,N.x)),y:Math.min(R.b,Math.max(R.t,N.y))};
    const dx=X.x-N.x,dy=X.y-N.y,L=Math.hypot(dx,dy)||1,ux=dx/L,uy=dy/L;
    const A={x:N.x+ux*N.r,y:N.y+uy*N.r},B={x:X.x-ux*3,y:X.y-uy*3};
    const q={t:p.t,n:p.n,btn:g.btn,G:g.glow,A,B,ux,uy,len:L>N.r+10?Math.hypot(B.x-A.x,B.y-A.y):0,d:ps.length*NOVA_TH_STEP,
      dur:send&&!rm?NOVA_SEND_DUR:rm?.2+hold+NOVA_TH_FADE:NOVA_TH_ARR+hold+NOVA_TH_FADE,
      /* the window's own edge glows (not the send's, unless reduced motion stands in for its thread) */
      hl:!g.btn&&(!send||rm)};
    if(q.hl){p.t.el.style.setProperty('--nhl',rm?'200ms':'300ms');p.t.el.classList.add('nova-hl');}
    if(p.n){
      /* the number: just inside the window at the thread's end; on the thread before a bar button; on the window's
         top right corner when Nova AI is over the window (no thread to end at) */
      const k=g.btn?-16:15,el=document.createElement('div');el.className='nova-num'+(top?' top':'');el.setAttribute('aria-hidden','true');
      const nx=q.len?B.x+ux*k:q.G.r,ny=q.len?B.y+uy*k:q.G.t;
      el.textContent=p.n;el.style.setProperty('--x',nx.toFixed(1)+'px');el.style.setProperty('--y',ny.toFixed(1)+'px');
      document.body.appendChild(el);q.num=el;}
    pts.push([A.x,A.y],[B.x,B.y],[q.G.l-20,q.G.t-20],[q.G.r+20,q.G.b+20]);
    ps.push(q);
  }
  if(!ps.length){J.dead=true;return false;}
  const E={kind:J.kind,from:shown?'nova':'button',t:0,ask:J.ask,rm,ps,job:J,dur:Math.max(...ps.map(q=>q.d+q.dur)),t0:performance.now()};
  /* one canvas over the run's area (at most the window), only when something is drawn on it: the dots, a bar button's glow */
  if(ps.some(q=>(!rm&&q.len)||q.btn||(!rm&&q.hl))){
    const L=Math.max(0,Math.floor(Math.min(...pts.map(p=>p[0])))),T=Math.max(0,Math.floor(Math.min(...pts.map(p=>p[1]))));
    const W=Math.min(innerWidth,Math.ceil(Math.max(...pts.map(p=>p[0]))))-L,H=Math.min(innerHeight,Math.ceil(Math.max(...pts.map(p=>p[1]))))-T;
    if(W>0&&H>0){
      const d=Math.max(1,devicePixelRatio||1),cv=document.createElement('canvas');cv.className='nova-thread'+(top?' top':'');cv.setAttribute('aria-hidden','true');
      cv.width=Math.round(W*d);cv.height=Math.round(H*d);Object.assign(cv.style,{left:L+'px',top:T+'px',width:W+'px',height:H+'px'});
      E.ctx=cv.getContext('2d');E.ctx.setTransform(d,0,0,d,-L*d,-T*d);E.cv=cv;Object.assign(E,{L,T,W,H});document.body.appendChild(cv);}
  }
  NOVA.fx=E;novaSync();
  return true;
}
/* one frame of a thread or send run */
function novaThreadStep(dt){
  const E=NOVA.fx;if(!E||(E.kind!=='thread'&&E.kind!=='send'))return;
  E.t+=dt;const c=E.ctx;
  if(c){c.clearRect(E.L,E.T,E.W,E.H);c.globalCompositeOperation=novaBlend();}
  for(const q of E.ps){
    const t=E.t-q.d;if(t<0||q.over)continue;
    if(t>=q.dur){novaThreadOff(q);q.over=true;continue;}
    novaThreadFrame(E,q,t,c);
  }
  if(c)c.globalCompositeOperation='source-over';
  /* the send: the thread is on its way back; Claude started (shimmer), or not yet known (it plays if the answer says so soon) */
  if(E.kind==='send'&&!E.rm&&!E.shimAt&&E.t>=NOVA_SEND_SHIM){E.shimAt=true;const J=E.job;if(J.ok===true)novaShim(J);else if(J.ok==null)J.late=true;}
  if(E.t>=E.dur)novaThreadEnd(false);
}
const novaDot=(c,x,y,r,a)=>{c.fillStyle=`rgba(${novaGold()},${Math.max(0,Math.min(1,a)).toFixed(3)})`;c.beginPath();c.arc(x,y,r,0,NOVA_TAU);c.fill();};
function novaThreadFrame(E,q,t,c){
  const rm=E.rm,send=E.kind==='send',A=NOVA_TH_ARR,F=NOVA_TH_FADE,el=q.t.el;
  /* the glow and the number: in once the thread is half way (reduced motion: at once), out over the last 300 ms */
  const out=t>=q.dur-F;
  if(q.hl){
    if(!q.on&&!out&&t>=(rm?0:A*.55)){q.on=true;el.classList.add('nova-on');}
    if(q.on&&out){q.on=false;el.style.setProperty('--nhl','300ms');el.classList.remove('nova-on');}}
  if(q.num){
    if(!q.numOn&&!out&&t>=(rm?0:A*.7)){q.numOn=true;q.num.classList.add('on');}
    if(q.numOn&&out){q.numOn=false;q.num.classList.remove('on');}}
  if(!c)return;
  const glow=NOVA_OUT(novaSeg(t,rm?0:A*.55,rm?.2:A+.12))*(1-NOVA_OUT(novaSeg(t,q.dur-F,q.dur)));
  /* the soft outer glow: round the window (a few wide soft strokes), or a ring round its bar button */
  if(glow>.01&&(q.btn?!send||rm:q.hl&&!rm)){
    const G=q.G,rad=q.btn?8:14;
    for(const [w,a] of [[14,.05],[8,.09],[3,.16]]){c.strokeStyle=`rgba(255,200,60,${(a*glow*(q.btn?2:1)).toFixed(3)})`;c.lineWidth=w;
      c.beginPath();c.roundRect(G.l-w/3,G.t-w/3,G.r-G.l+w*.66,G.b-G.t+w*.66,rad+w/3);c.stroke();}}
  if(rm||!q.len)return;
  /* the thread: dots flowing out along a nearly straight line with a faint travelling ripple; it pulls back into Nova AI */
  const head=send?(t<.3?NOVA_OUT(t/.3):t<.75?1:1-NOVA_OUT(novaSeg(t,.75,NOVA_SEND_DUR)))
    :(t<A?NOVA_OUT(t/A):t<q.dur-F?1:1-NOVA_OUT(novaSeg(t,q.dur-F,q.dur)));
  if(head<=.002)return;
  const n=send?NOVA_SEND_DOTS:NOVA_TH_DOTS,dx=q.B.x-q.A.x,dy=q.B.y-q.A.y;
  for(let i=0;i<n;i++){
    const s=(i/n+t*.9)%1;if(s>head)continue;
    const w=Math.sin(s*Math.PI)*Math.sin(s*13-t*7)*3.2,a=Math.min(1,s*9,(head-s)*9)*.8;
    novaDot(c,q.A.x+dx*s-q.uy*w,q.A.y+dy*s+q.ux*w,1.15+.5*Math.sin(s*NOVA_TAU*3+t*5),a*(.65+.35*Math.sin(i*1.7+t*9)));
  }
  if(head<1)novaDot(c,q.A.x+dx*head,q.A.y+dy*head,2.4,.95);
}
/* a thread's marks go: the window's glow class and its number */
function novaThreadOff(q){
  q.t.el.classList.remove('nova-hl','nova-on');q.t.el.style.removeProperty('--nhl');q.num?.remove();q.num=null;
}
/* the run is over (cut: at once, from a flight, Nova AI hidden or off, or Nova out of sight); the next waiting one starts */
function novaThreadEnd(cut){
  const E=NOVA.fx;if(!E||(E.kind!=='thread'&&E.kind!=='send'))return;
  NOVA.fx=null;E.cv?.remove();for(const q of E.ps)novaThreadOff(q);
  if(cut)E.job.dead=true;
  NOVA.fxN=(NOVA.fxN||0)+1;NOVA.fxLast={kind:E.kind,from:E.from,wins:E.ps.length,ask:E.ask,rm:E.rm,cut:!!cut};
  log.info('nova','effect',{kind:E.kind,from:E.from,wins:E.ps.length,ask:E.ask,ms:Math.round(performance.now()-E.t0),cut:!!cut});
  novaFxNext(cut);
}
/* after a run: the black hole's waiting rows first, then the waiting threads; cut: the rows just go, the threads drop */
function novaFxNext(cut){
  const Q=NOVA.fxQ,W=NOVA.fxW;NOVA.fxQ=null;
  if(cut){NOVA.fxW=null;if(W)for(const J of W)novaJobDrop(J);if(Q)novaHoleTake(Q,false);return;}
  if(Q)novaHoleStart(Q);
  if(NOVA.fx&&NOVA.fx.kind!=='fade')return;
  while(NOVA.fxW?.length)if(novaFxStart(NOVA.fxW.shift()))break;
  if(!NOVA.fxW?.length)NOVA.fxW=null;
}
/* the run now, whatever its kind: one frame; ended at once */
function novaFxStep(dt){const k=NOVA.fx?.kind;if(k==='hole')novaHoleStep(dt);else if(k==='close')novaCloseStep(dt);else if(k==='move'||k==='copy')novaMoveStep(dt);else if(k==='search')novaSearchStep(dt);else novaThreadStep(dt);}
function novaFxEnd(cut){
  const k=NOVA.fx?.kind;
  if(k==='hole')novaHoleEnd(cut);else if(k==='thread'||k==='send')novaThreadEnd(cut);else if(k==='close')novaCloseEnd(cut);
  else if(k==='move'||k==='copy')novaMoveEnd(cut);else if(k==='search')novaSearchEnd(cut);
  else if(cut&&(NOVA.fxW||NOVA.fxQ))novaFxNext(true);
}
/* ---- the close into Nova AI (round 54 A, mockups/round54/a-dots.html + fx.js; the user, 2026-12-08) ----
   When Nova AI closes windows (nova_action win.close, close all included, a window whose question the user answers
   Close, and a close light or menu Close that use_app presses), each window breaks into gold dots that fly in gentle
   arcs into her heart, shrinking as they land; she brightens a little as they arrive (NOVA.bright, novaRender) and
   eases back. About 780 ms a window; several start 70 ms apart (closer with many, so a close-all ends within about
   1.2 s). The close never waits: closeTile reads the window's rect (clipped to the board; a minimized window's bar
   button) and closes it as always, and the dots are drawn from that rect. Nothing of the window is copied: the window
   itself fades (180 ms) and shrinks to 97% while the dots appear (a WAAPI animation of opacity and scale only, ended
   by the window's removal at 190 ms). Nova's own close of the user's click is left exactly as it is.
   - Nova AI hidden: the dots fly into the NOVA AI button (over the top bar), whose short gold ring plays as they land.
   - Reduced motion: no dots; the window only fades out (190 ms); Nova AI unchanged (no run, NOVA.fxLast says rm).
   - Shares the queue with the black hole and the threads: a close while another run plays waits (closes that wait
     are one job); windows closed while a close plays join it. A hide or show flight, Nova AI hidden or off, or Nova out of
     sight ends it at once.
   Everything moves in Nova AI's own frame loop on one canvas over the board (.nova-close): rects are read once per
   window when it closes, never in a frame; the dots live in fixed arrays (NOVA_CL_DOTS a window, NOVA_CL_CAP in all;
   with more windows each gets its share, a window past the cap only fades), drawn as NOVA_CL_NB alpha steps, one path
   each; no allocation in a frame. */
const NOVA_CL_DOTS=380,NOVA_CL_CAP=1520,NOVA_CL_STAG=.07,NOVA_CL_SPAN=.34,NOVA_CL_WIN=.86,NOVA_CL_BRIGHT=.7,NOVA_CL_RM_MS=190,
  NOVA_CL_NB=10,NOVA_CL_W=8;
/* the dots (x0, y0, start, duration, sideways curve, radius, landing offset x and y), and this frame's drawn ones
   (x, y, r and their alpha step), made once on first use */
const NOVA_CL={d:null,s:null,b:null,lit:Array.from({length:NOVA_CL_NB},(_,i)=>`rgba(178,118,0,${((i+.5)/NOVA_CL_NB*.9).toFixed(3)})`),fill:Array.from({length:NOVA_CL_NB},(_,i)=>`rgba(255,200,60,${((i+.5)/NOVA_CL_NB*.9).toFixed(3)})`)};
/* a window Nova AI closes (from closeTile, before it closes): its fade, and its rect for the dots */
function novaClose(t){
  if(SET.nova===false||!NOVA.ready||document.hidden||!t?.el?.isConnected)return;
  const rm=RM.matches;
  try{t.el.animate(rm?[{opacity:1},{opacity:0}]:[{opacity:1,scale:'1'},{opacity:0,scale:'.97'}],{duration:rm?NOVA_CL_RM_MS:180,easing:'cubic-bezier(.23,1,.32,1)',fill:'forwards'});}catch{}
  if(rm)NOVA.clRm++;
  else{
    /* the board's box once for the windows closed in this task */
    const P=NOVA.clP||(NOVA.clP={br:board.getBoundingClientRect(),rs:[]}),R=novaCloseRect(t,P.br);
    if(R)P.rs.push(R);}
  if(!NOVA.clT){NOVA.clT=true;queueMicrotask(novaCloseFlush);}
}
/* where its dots start: the window's rect inside the board, or a minimized one's bar button; none when out of view */
function novaCloseRect(t,br){
  if(t.mz){const r=mzButton(t)?.getBoundingClientRect();return r&&r.width?{l:r.left,t:r.top,r:r.right,b:r.bottom}:null;}
  const r=t.el.getBoundingClientRect(),R={l:Math.max(r.left,br.left),t:Math.max(r.top,br.top),r:Math.min(r.right,br.right),b:Math.min(r.bottom,br.bottom)};
  return R.r-R.l>=8&&R.b-R.t>=8?R:null;
}
/* the windows closed in one task (nova_action's close all is one loop) start as one run */
function novaCloseFlush(){
  const P=NOVA.clP,rm=NOVA.clRm;NOVA.clT=false;NOVA.clP=null;NOVA.clRm=0;
  if(rm){NOVA.fxN=(NOVA.fxN||0)+1;NOVA.fxLast={kind:'close',from:'window',wins:rm,rm:true,cut:false};
    log.info('nova','effect',{kind:'close',from:'window',wins:rm,rm:true});}
  if(P?.rs.length)novaFxAdd({kind:'close',ws:P.rs});
}
function novaCloseStart(J){
  const shown=novaVisible()&&!NOVA.fly,Bt=shown?null:novaBtnPt();
  if((!shown&&!Bt)||document.hidden){J.dead=true;return false;}
  if(!NOVA_CL.d){NOVA_CL.d=new Float32Array(NOVA_CL_CAP*NOVA_CL_W);NOVA_CL.s=new Float32Array(NOVA_CL_CAP*6);NOVA_CL.b=new Uint8Array(NOVA_CL_CAP*2);}
  if(shown&&!NOVA.org)novaOrigin();
  const o=NOVA.org||{x:0,y:0},N=shown?{x:o.x+NOVA.x,y:o.y+NOVA.y}:Bt;
  /* one canvas over the board, the windows and where the dots land (at most the window) */
  const br=board.getBoundingClientRect(),xs=[br.left,br.right,N.x-40,N.x+40],ys=[br.top,br.bottom,N.y-40,N.y+40];
  for(const R of J.ws){xs.push(R.l,R.r);ys.push(R.t,R.b);}
  const L=Math.max(0,Math.floor(Math.min(...xs))),T=Math.max(0,Math.floor(Math.min(...ys)));
  const W=Math.min(innerWidth,Math.ceil(Math.max(...xs)))-L,H=Math.min(innerHeight,Math.ceil(Math.max(...ys)))-T;
  if(W<=0||H<=0){J.dead=true;return false;}
  const top=!shown,d=Math.max(1,devicePixelRatio||1),cv=document.createElement('canvas');cv.className='nova-close'+(top?' top':'');cv.setAttribute('aria-hidden','true');
  cv.width=Math.round(W*d);cv.height=Math.round(H*d);Object.assign(cv.style,{left:L+'px',top:T+'px',width:W+'px',height:H+'px'});
  const ctx=cv.getContext('2d');ctx.setTransform(d,0,0,d,-L*d,-T*d);document.body.appendChild(cv);
  /* where the dots land: within a tenth of her size round her heart, or a few px round NOVA AI's middle */
  const E={kind:'close',from:shown?'nova':'button',t:0,ws:[],used:0,last:-1,dur:0,job:J,ctx,cv,L,T,W,H,N,land:shown?(NOVA.cur||NOVA.size)*.1:5,
    rm:false,drew:false,rang:false,t0:performance.now()};
  const ws=J.ws;J.ws=[];
  NOVA.fx=E;novaCloseMore(E,ws);novaSync();
  return true;
}
/* windows into the run: each starts 70 ms after the one before (all of one batch within NOVA_CL_SPAN), with its share
   of the dots */
function novaCloseMore(E,rs){
  if(!rs.length)return;
  const n=rs.length,st=n>1?Math.min(NOVA_CL_STAG,NOVA_CL_SPAN/(n-1)):NOVA_CL_STAG,each=Math.min(NOVA_CL_DOTS,Math.floor(NOVA_CL_CAP/n)),D=NOVA_CL.d,rnd=Math.random;
  const Pn=novaClTarget(E),nx=Pn.x,ny=Pn.y;
  /* every dot so far has landed (only her brightness is easing back): their places are free again */
  if(E.used&&E.t>=E.dur)E.used=0;
  for(const R of rs){
    const at=E.last<0?E.t:Math.max(E.t,E.last+st);E.last=at;
    const k=Math.min(each,NOVA_CL_CAP-E.used),w=R.r-R.l,h=R.b-R.t;
    for(let j=0;j<k;j++){
      const o=(E.used+j)*NOVA_CL_W,x=R.l+rnd()*w,y=R.t+rnd()*h,a=rnd()*NOVA_TAU,rr=Math.sqrt(rnd())*E.land;
      D[o]=x;D[o+1]=y;D[o+2]=at+rnd()*.2+Math.min(1,Math.hypot(x-nx,y-ny)/1400)*.1;D[o+3]=.4+rnd()*.14;
      D[o+4]=(rnd()-.5)*.55;D[o+5]=.9+rnd()*1.2;D[o+6]=Math.cos(a)*rr;D[o+7]=Math.sin(a)*rr;
    }
    E.used+=k;E.ws.push({n:k,at});E.dur=Math.max(E.dur,at+NOVA_CL_WIN);
  }
}
/* where the dots land now: her heart (followed if she moves), or NOVA AI's middle */
function novaClTarget(E){
  if(E.from!=='nova')return E.N;
  const o=NOVA.org||{x:0,y:0};E.N.x=o.x+NOVA.x;E.N.y=o.y+NOVA.y;return E.N;
}
/* one frame: every dot on its arc (its own start and duration, strong ease-out), a faint trail dot behind it early on;
   Nova AI brightens with how many are landing */
function novaCloseStep(dt){
  const E=NOVA.fx;if(!E||E.kind!=='close')return;
  E.t+=dt;const t=E.t,D=NOVA_CL.d,S=NOVA_CL.s,SB=NOVA_CL.b,NB=NOVA_CL_NB,c=E.ctx,P=novaClTarget(E),PI=Math.PI;
  let m=0,arr=0;
  for(let k=0;k<E.used;k++){
    const o=k*NOVA_CL_W,p=(t-D[o+2])/D[o+3];if(p<=0||p>=1)continue;
    const u=NOVA_OUT(p),x0=D[o],y0=D[o+1],tx=P.x+D[o+6],ty=P.y+D[o+7];
    const dx=tx-x0,dy=ty-y0,L=Math.hypot(dx,dy)||1,px=-dy/L,py=dx/L,off=D[o+4]*L;
    const a=Math.min(1,p*14)*(1-NOVA_OUT(novaSeg(p,.8,1))),r=D[o+5]*(1-.45*u),sw=off*Math.sin(PI*u);
    if(a>.01){const i=m*3;S[i]=x0+dx*u+px*sw;S[i+1]=y0+dy*u+py*sw;S[i+2]=r;SB[m]=Math.min(NB-1,(a*NB)|0);m++;}
    if(p<.7){const u2=NOVA_OUT(Math.max(0,p-.05)),s2=off*Math.sin(PI*u2),a2=a*.39;
      if(a2>.01){const i=m*3;S[i]=x0+dx*u2+px*s2;S[i+1]=y0+dy*u2+py*s2;S[i+2]=r*.7;SB[m]=Math.min(NB-1,(a2*NB)|0);m++;}}
    if(p>.72)arr++;
  }
  if(E.drew){c.clearRect(E.L,E.T,E.W,E.H);E.drew=false;}
  if(m){
    c.globalCompositeOperation=novaBlend();
    for(let b=0;b<NB;b++){
      let any=false;c.beginPath();
      for(let i=0;i<m;i++)if(SB[i]===b){const j=i*3,x=S[j],y=S[j+1],r=S[j+2];c.moveTo(x+r,y);c.arc(x,y,r,0,NOVA_TAU);any=true;}
      if(any){c.fillStyle=(lookLit()?NOVA_CL.lit:NOVA_CL.fill)[b];c.fill();}
    }
    c.globalCompositeOperation='source-over';E.drew=true;
  }
  if(E.from==='nova'){
    /* she brightens a little while they land, then eases back */
    const want=Math.min(1,arr/70)*NOVA_CL_BRIGHT,b0=NOVA.bright;
    NOVA.bright=b0+(want-b0)*(1-Math.exp(-dt/(want>b0?.06:.22)));
  }else if(arr&&!E.rang){E.rang=true;novaBtnLand();}
  if((t>=E.dur&&(E.from!=='nova'||NOVA.bright<.01))||t>=E.dur+1.5)novaCloseEnd(false);
}
/* the run is over (cut: at once, from a flight, Nova AI hidden or off, or Nova out of sight); the next waiting one starts */
function novaCloseEnd(cut){
  const E=NOVA.fx;if(!E||E.kind!=='close')return;
  NOVA.fx=null;NOVA.bright=0;E.cv.remove();
  if(cut)E.job.dead=true;
  NOVA.fxN=(NOVA.fxN||0)+1;NOVA.fxLast={kind:'close',from:E.from,wins:E.ws.length,rm:false,cut:!!cut};
  log.info('nova','effect',{kind:'close',from:E.from,wins:E.ws.length,dots:E.used,ms:Math.round(performance.now()-E.t0),cut:!!cut});
  novaFxNext(cut);
}
/* the demo's scripted talk sends to Claude in nova: the send, as Claude started, when that window is open */
function novaDemoSend(a){
  const c=novaWinCands();if(!c.length)return;
  const p=novaPick(novaStr(a?.target),c),t=p.item||(c.length===1?c[0].v:null);
  if(t)novaSendSeen(novaSend(t),true);
}
/* test hooks (the demo and sandbox mode only): threads to the windows with these ids (ask: numbered), and the send to
   one (ok: as Nova saw Claude start or not, after ms; none: never settled) */
function novaPointHook(ids,ask){
  if(IN_TAURI&&!E2E_ROOT)return false;
  const ts=(Array.isArray(ids)?ids:[ids]).map(w=>tiles.find(t=>t.wid===String(w))).filter(Boolean);
  return !!novaPoint(ts,!!ask);
}
function novaSendHook(id,ok,ms){
  if(IN_TAURI&&!E2E_ROOT)return false;
  const J=novaSend(tiles.find(t=>t.wid===String(id)));
  if(J&&ok!=null)setTimeout(()=>novaSendSeen(J,!!ok),ms||0);
  return !!J;
}
