/* ---- the search ripple (round 56 B, mockups/round56/b-ripple.html + fx.js; the user, 2026-12-09) ----
   When Nova AI searches (search_files, by name or text, the tool that opens Nova's search bar: novaShowSearch), a
   thread of flowing gold dots (round 52 A's look, on a curve as the mockup's) reaches from her into the bar's result
   list, and its tip steps down the results as each lands, NOVA_SR_STAG (40 ms) apart, the first at once: the row
   rises 4 px as it fades in (140 ms), its gold ring and wash come and go (--hl on its ::after, .spot.nova-sr; the top
   result's stays a little longer) and one flat ring of dots spreads across it. Then the thread retracts into the last
   result: about 700 ms in all. Nova AI brightens a little meanwhile (NOVA.bright).
   The results never wait: novaShowSearch only notes that Nova AI's search wants the run (NOVA.srWant); the bar searches
   and renders its rows as always, and the run starts in the same task in which the first rows are rendered
   (novaSearchLanded, from spNameRender and the contents' build), so the rows are in the page from their first frame
   and only their opacity and translate (never the layout) change. The rows land only when the run starts within
   NOVA_SR_LAND of them being rendered: a run that waited behind another effect leaves them as they are and draws only
   the thread, the rings and the glow.
   - Up to NOVA_SR_ROWS rows in the list's view, read once (the bar may still be opening: its rects are mapped to where
     they will be once it is open, novaSpotMap). The list scrolls while the run plays: the dots stay where they were.
   - No result, or the user typed in the bar first: no run. The bar closed or switched mode during the run: it ends.
   - Nova AI hidden: the thread starts at the NOVA AI button (over the top bar).
   - Reduced motion: no thread, rings or landing; the top result's highlight fades in and out (0.95 s).
   It shares the queue and frame loop with the other effects (novaFxAdd, novaFxStep, novaFxEnd). A frame writes a row's
   opacity, translate and --hl only while they change and draws the dots from fixed arrays (NOVA_SR, the move's
   alpha-step fills); the thread's curve is one object, changed in place.
   NOVA.fx {kind:'search', from:'nova'|'button'|'row', mode:'names'|'content', t, n, rm, land, rows, dur}. */
const NOVA_SR_DUR=.7,NOVA_SR_RM=.95,NOVA_SR_STAG=.04,NOVA_SR_ROWS=7,NOVA_SR_BRIGHT=.35,NOVA_SR_LATE=4000,NOVA_SR_LAND=120,NOVA_SR_CAP=1024;
/* this frame's dots (x, y, r and their alpha step), made on first use */
const NOVA_SR={s:null,b:null,m:0,cap:NOVA_SR_CAP};
const novaBump=(e,a,b,c)=>NOVA_OUT(novaSeg(e,a,b))*(1-NOVA_OUT(novaSeg(e,b,c)));
/* Nova AI's search opened the bar in mode: its first rows start the run */
function novaSearchWant(mode){NOVA.srWant=SET.nova===false?null:{mode,at:performance.now()};}
/* the bar rendered n result rows in mode (0: none, or a search that failed): Nova AI's search ripples them */
function novaSearchLanded(mode,n){
  const w=NOVA.srWant;if(!w||w.mode!==mode)return;NOVA.srWant=null;
  if(!n||!SP.open||SP.mention||performance.now()-w.at>NOVA_SR_LATE)return;
  try{novaFxAdd({kind:'search',mode,at:performance.now()});}catch(e){log.warn('nova','search effect failed',{reason:novaCode(e)});}
}
/* the search bar may still be opening (its scale and translate eased by CSS): a rect on screen now -> where it will be
   once the bar is open, from the bar's layout box (offset*, which no transform changes) and its box on screen now */
function novaSpotMap(){
  const s=SP.el,b=s.getBoundingClientRect(),p=s.offsetParent,pr=p?.getBoundingClientRect(),w=s.offsetWidth,f=b.width>0&&w>0?w/b.width:1;
  const L=pr?pr.left+p.clientLeft+s.offsetLeft-w/2:b.left,T=pr?pr.top+p.clientTop+s.offsetTop:b.top;
  return r=>({x:L+(r.left-b.left)*f,y:T+(r.top-b.top)*f,w:r.width*f,h:r.height*f});
}
function novaSearchStart(J){
  const rm=RM.matches,shown=novaVisible()&&!NOVA.fly,Bt=shown||rm?null:novaBtnPt();
  if(document.hidden||!SP.open||SP.mention||SP.mode!==J.mode||(!rm&&!shown&&!Bt)){J.dead=true;return false;}
  /* the layout, read once: the list's box and its rows in view */
  const names=J.mode==='names',box=names?SP.nl:SP.vs,map=novaSpotMap(),lb=map(box.getBoundingClientRect());
  const els=[...box.querySelectorAll(names?'.sp-nr':'.sp-vr')];if(!names)els.sort((a,b)=>a.dataset.i-b.dataset.i);
  const rows=[];
  for(const el of els){
    const r=map(el.getBoundingClientRect());if(r.h<=0||r.y+r.h<=lb.y+2||r.y>=lb.y+lb.h-2)continue;
    rows.push({el,x:r.x,y:r.y,w:r.w,h:r.h,my:r.y+r.h/2,hk:-1,op:-1,landed:false});if(rows.length>=NOVA_SR_ROWS)break;}
  if(!rows.length){J.dead=true;return false;}
  const n=rows.length,land=!rm&&performance.now()-J.at<NOVA_SR_LAND,top=!rm&&!shown;
  const E={kind:'search',from:rm?'row':shown?'nova':'button',mode:J.mode,t:0,n,rm,land,rows,dur:rm?NOVA_SR_RM:NOVA_SR_DUR,job:J,drew:false,t0:performance.now()};
  SP.el.classList.add('nova-sr');
  if(!rm){
    if(!NOVA_SR.s){NOVA_SR.s=new Float32Array(NOVA_SR_CAP*3);NOVA_SR.b=new Uint8Array(NOVA_SR_CAP);}
    if(land)for(const r of rows){r.el.style.opacity='0';r.el.style.translate='0 4px';r.op=0;}
    /* the thread: from Nova AI's edge (or NOVA AI) toward the first result's tip, near the list's right edge */
    let N;
    if(shown){if(!NOVA.org)novaOrigin();const o=NOVA.org||{x:0,y:0};N={x:o.x+NOVA.x,y:o.y+NOVA.y,r:(NOVA.cur||NOVA.size)*.17};}
    else N={x:Bt.x,y:Bt.y,r:10};
    const tx=lb.x+lb.w-34,dx=tx-N.x,dy=rows[0].my-N.y,L=Math.hypot(dx,dy)||1;
    E.tip=tx;E.q={ax:N.x+dx/L*N.r,ay:N.y+dy/L*N.r,cx:0,cy:0,bx:tx,by:rows[0].my};
    /* one canvas over the run's area (at most the window): Nova AI, the list, and the curve's bend for the first and
       last tips (the bend moves along a line between them as the tip steps down) */
    const xs=[N.x-24,N.x+24,lb.x,lb.x+lb.w],ys=[N.y-24,N.y+24,lb.y,lb.y+lb.h];
    for(const y of [rows[0].my,rows[n-1].my]){const ex=tx-E.q.ax,ey=y-E.q.ay;xs.push((E.q.ax+tx)/2-ey*.14);ys.push((E.q.ay+y)/2+ex*.14);}
    const Lx=Math.max(0,Math.floor(Math.min(...xs)-12)),Ty=Math.max(0,Math.floor(Math.min(...ys)-12));
    const W=Math.min(innerWidth,Math.ceil(Math.max(...xs)+12))-Lx,H=Math.min(innerHeight,Math.ceil(Math.max(...ys)+12))-Ty;
    if(W>0&&H>0){
      const d=Math.max(1,devicePixelRatio||1),cv=document.createElement('canvas');cv.className='nova-search'+(top?' top':'');cv.setAttribute('aria-hidden','true');
      cv.width=Math.round(W*d);cv.height=Math.round(H*d);Object.assign(cv.style,{left:Lx+'px',top:Ty+'px',width:W+'px',height:H+'px'});
      E.ctx=cv.getContext('2d');E.ctx.setTransform(d,0,0,d,-Lx*d,-Ty*d);E.cv=cv;Object.assign(E,{L:Lx,T:Ty,W,H});document.body.appendChild(cv);}
  }
  NOVA.fx=E;novaSync();
  return true;
}
/* a result's gold ring and wash (0 to 1), written only when it changes */
function novaSrHl(r,v){const k=Math.round(Math.max(0,Math.min(1,v))*1000);if(k===r.hk)return;r.hk=k;r.el.style.setProperty('--hl',(k/1000).toFixed(3));}
/* one frame of a search run */
function novaSearchStep(dt){
  const E=NOVA.fx;if(!E||E.kind!=='search')return;
  E.t+=dt;const e=E.t,rows=E.rows,n=E.n;
  /* the bar closed or shows another list: its rows are gone */
  if(!SP.open||SP.mode!==E.mode){novaSearchEnd(false);return;}
  if(E.rm){novaSrHl(rows[0],NOVA_OUT(novaSeg(e,.05,.3))*(1-NOVA_OUT(novaSeg(e,.62,.92)))*.9);if(e>=E.dur)novaSearchEnd(false);return;}
  const c=E.ctx,M=NOVA_SR;M.m=0;
  if(c&&E.drew){c.clearRect(E.L,E.T,E.W,E.H);E.drew=false;}
  for(let i=0;i<n;i++){
    const r=rows[i],ti=.04+i*NOVA_SR_STAG;
    /* the row lands: it rises 4 px as it fades in */
    if(E.land&&!r.landed){const p=NOVA_OUT(novaSeg(e,ti,ti+.14));
      if(p>=1){r.landed=true;r.el.style.opacity='';r.el.style.translate='';}
      else if(p!==r.op){r.op=p;r.el.style.opacity=p.toFixed(3);r.el.style.translate=`0 ${((1-p)*4).toFixed(2)}px`;}}
    novaSrHl(r,novaBump(e,ti,ti+.08,ti+.4)*.38+(i===0?novaBump(e,ti,ti+.2,ti+.6)*.5:0));
    /* one flat ring of dots across the row as it lands */
    const q=novaSeg(e,ti,ti+.3);
    if(c&&q>0&&q<1){const u=NOVA_OUT(q),cx=r.x+r.w*.5,rx=r.w*.5*u,ry=r.h*.34*u+2,m=Math.max(14,Math.round(rx/6)),a=(1-q)*(1-q)*.8;
      for(let k=0;k<m;k++){const an=k/m*NOVA_TAU+i;novaMvPut(cx+Math.cos(an)*rx,r.my+Math.sin(an)*ry,1.2,a,M);}}
  }
  /* the thread: from Nova AI to a tip that steps down the rows as they land, then it retracts into the tip */
  const g=NOVA_OUT(novaSeg(e,0,.2)),rt=NOVA_OUT(novaSeg(e,.46,.68)),env=1-NOVA_OUT(novaSeg(e,.6,.7));
  if(c&&env>.003&&rt<.995){
    const last=.04+(n-1)*NOVA_SR_STAG+.1,ti=(n-1)*novaSeg(e,.04,last),i0=ti|0,i1=Math.min(n-1,i0+1),f=NOVA_OUT(ti-i0),q=E.q;
    q.by=rows[i0].my+(rows[i1].my-rows[i0].my)*f;
    const dx=q.bx-q.ax,dy=q.by-q.ay;q.cx=(q.ax+q.bx)/2-dy*.14;q.cy=(q.ay+q.by)/2+dx*.14;
    novaMvLine(q,rt,g,e,env,0,M);novaMvPut(q.bx,q.by,2.6,.85*env*g*(1-rt),M);
  }
  if(c&&M.m){novaMvFill(c,M);E.drew=true;}
  /* Nova AI brightens a little while the thread is out (hidden: the thread starts at NOVA AI, nothing else) */
  if(E.from==='nova'){const want=NOVA_SR_BRIGHT*env*g,b0=NOVA.bright;NOVA.bright=b0+(want-b0)*(1-Math.exp(-dt/(want>b0?.06:.22)));}
  if((e>=E.dur&&(E.from!=='nova'||NOVA.bright<.01))||e>=E.dur+.6)novaSearchEnd(false);
}
/* the run is over (cut: at once, from a flight, Nova AI hidden or off, or Nova out of sight) */
function novaSearchEnd(cut){
  const E=NOVA.fx;if(!E||E.kind!=='search')return;
  NOVA.fx=null;if(E.from==='nova')NOVA.bright=0;E.cv?.remove();
  for(const r of E.rows){const st=r.el.style;st.removeProperty('--hl');if(E.land){st.opacity='';st.translate='';}}
  SP.el?.classList.remove('nova-sr');
  if(cut)E.job.dead=true;
  NOVA.fxN=(NOVA.fxN||0)+1;NOVA.fxLast={kind:'search',from:E.from,mode:E.mode,rows:E.n,rm:E.rm,cut:!!cut};
  log.info('nova','effect',{kind:'search',from:E.from,mode:E.mode,rows:E.n,land:E.land,rm:E.rm,ms:Math.round(performance.now()-E.t0),cut:!!cut});
  novaFxNext(cut);
}
