/* ---- the black hole delete (round 51 A, mockups/round51/a-fly-over.html + fx.js; the user, 2026-12-08) ----
   When Nova AI deletes (files delete, after the spoken approval) she flies to the file's row on a slight arc while
   shrinking to 56%, becomes a dark core with a gold accretion ring of her own dots (NOVA.bh, drawn by novaRender), the
   row spirals into her, and she flies home and reforms: 1.65 s, several rows one after another (NOVA_HOLE_STEP apart,
   under 2 s in all). The delete never waits for it: it starts with the delete and only follows it. A copy of the row
   (.nova-ghost, transform and opacity only) plays it over the page; the real row's item stays in its place, hidden
   (li._hole: patchDir keeps it and only marks it _gone), until the copy is swallowed, then it goes and the rows under it
   close the gap (220 ms, transform only). Nova AI herself is drawn, as she is (her look, state, glow and bloom), from her
   own canvases onto one canvas over the page (.nova-hole) at the flight's place and scale, since #surface clips her at
   the board's edge; her own place, size, captions and click stay where they are, so a talk goes on.
   - A row out of sight (a closed folder, scrolled away, the sidebar hidden or folded): no flight; she becomes the black
     hole where she is for a moment (0.9 s) and the row just goes (the builder's call).
   - Nova AI hidden: a small black hole opens at the NOVA AI button and the rows spiral into it (above the top bar).
   - Reduced motion: no flight and no black hole; the row fades out in 400 ms and the gap closes at once.
   - A second delete while one plays waits for it (its rows stay as they are until their turn); a hide or show flight,
     Nova AI hidden or turned off, or Nova out of sight ends it at once (the rows just go).
   Everything moves in Nova AI's own frame loop (novaTick, novaRun keeps it running); the layout is read once when a run
   starts. NOVA.fx is the run now ({kind:'hole'|'fade', from:'nova'|'button'|'here'|'row', t, rows}), NOVA.fxLast the
   last one, NOVA.fxN how many ran */
const NOVA_HOLE_STEP=.08,NOVA_HOLE_GHOSTS=8,NOVA_HOLE_FADE_MS=400,NOVA_HOLE_SLIDE_MS=220,NOVA_HOLE_SHRINK=.56,NOVA_HOLE_ARC=60;
/* the animate skill's strong curves (round 51's): ease-out for entries and exits, ease-in-out for moves on screen */
function novaBez(x1,y1,x2,y2){
  const cx=3*x1,bx=3*(x2-x1)-cx,ax=1-cx-bx,cy=3*y1,by=3*(y2-y1)-cy,ay=1-cy-by;
  const X=t=>((ax*t+bx)*t+cx)*t,Y=t=>((ay*t+by)*t+cy)*t,dX=t=>(3*ax*t+2*bx)*t+cx;
  return p=>{if(p<=0)return 0;if(p>=1)return 1;let t=p;for(let i=0;i<8;i++){const d=dX(t);if(Math.abs(d)<1e-6)break;t-=(X(t)-p)/d;t=Math.min(1,Math.max(0,t));}return Y(t);};
}
const NOVA_OUT=novaBez(.23,1,.32,1),NOVA_INOUT=novaBez(.77,0,.175,1);
const novaSeg=(t,a,b)=>t<=a?0:t>=b?1:(t-a)/(b-a);
/* the rows held for a run, by path (novaHoleKeep finds a row whose delete failed) */
const NOVA_HOLD=new Map();
/* paths Nova AI deletes now: the effect starts with the delete. Returns whether anything plays */
function novaHole(paths){
  for(const [k,x] of NOVA_HOLD)if(!x.li.isConnected)NOVA_HOLD.delete(k);
  const rows=[];
  for(const p of topOnly(paths)){
    const row=rowFor(p),li=row?.parentElement;if(!li||li.tagName!=='LI')continue;
    const x={path:p,row,li};li._hole=true;NOVA_HOLD.set(FS.norm(p),x);rows.push(x);
  }
  if(SET.nova===false||!NOVA.ready){novaHoleTake(rows,false);return false;}
  if(!NOVA.el)novaMount();
  /* one at a time: the next waits (its rows as they are) */
  if(NOVA.fx&&NOVA.fx.kind!=='fade'){(NOVA.fxQ||(NOVA.fxQ=[])).push(...rows);return true;}
  return novaHoleStart(rows);
}
function novaHoleStart(rows){
  if(RM.matches)return novaHoleFade(rows);
  const shown=novaVisible()&&!NOVA.fly,B=shown?null:novaBtnPt();
  if((!shown&&!B)||document.hidden){novaHoleTake(rows,false);return false;}
  /* the layout, read once: the tree's box and each row's (and its item's height, the gap it leaves) */
  /* the list that shows (the Fleet Deck's cards or drawer level; the tree): a row of another level is not in sight */
  const tree=sideListEl(),tr=tree?.getBoundingClientRect(),vis=[],gone=[];
  for(const x of rows){
    if(!x.li.isConnected){x.taken=true;continue;}
    const r=x.row.getBoundingClientRect();
    if(tr&&!SIDE.hidden&&r.width>0&&r.height>0&&r.bottom>tr.top+2&&r.top<tr.bottom-2&&r.right>0&&r.left<innerWidth){x.r=r;x.h=x.li.getBoundingClientRect().height;vis.push(x);}
    else gone.push(x);
  }
  /* out of sight: they just go */
  novaHoleTake(gone,false);
  const n=Math.min(vis.length,NOVA_HOLE_GHOSTS),st=n>1?Math.min(NOVA_HOLE_STEP,.3/(n-1)):0;
  const E={kind:'hole',from:shown?(n?'nova':'here'):'button',t:0,rows:vis,n,st,ghosts:[],taken:false,t0:performance.now()};
  if(E.from==='here'){E.dur=.9;NOVA.fx=E;novaSync();return true;}
  const pts=[];
  if(E.from==='nova'){
    if(!NOVA.org)novaOrigin();
    const o=NOVA.org||{x:0,y:0},S=NOVA.cur||NOVA.size;
    E.P={x:Math.max(...vis.slice(0,n).map(x=>x.r.right))+14,y:vis.slice(0,n).reduce((a,x)=>a+x.r.top+x.r.height/2,0)/n};
    E.a=.42;E.b=1.12;E.he=1.15+(n-1)*st;E.dur=E.he+.5;
    const nx=o.x+NOVA.x,ny=o.y+NOVA.y;
    pts.push([nx-S/2,ny-S/2-NOVA_HOLE_ARC],[nx+S/2,ny+S/2],[E.P.x-S/2,E.P.y-S/2-NOVA_HOLE_ARC],[E.P.x+S/2,E.P.y+S/2]);
  }else{
    E.P=B;E.a=.25;E.b=.95;
    E.he=n?E.b+(n-1)*st+.05:.6;E.dur=E.he+.35;
    pts.push([B.x-40,B.y-40],[B.x+40,B.y+40]);
  }
  /* the copies of the rows, where the rows are; the rows themselves wait hidden in their place */
  const top=E.from==='button';
  vis.forEach((x,i)=>{
    x.li.style.visibility='hidden';
    pts.push([x.r.left-20,x.r.top-20],[x.r.right+20,x.r.bottom+20]);
    if(i>=n)return;
    const g=x.row.cloneNode(true),cs=getComputedStyle(x.row);
    g.removeAttribute('tabindex');g.removeAttribute('title');g.removeAttribute('data-tip');g.draggable=false;g.setAttribute('aria-hidden','true');
    g.classList.add('nova-ghost');g.classList.toggle('top',top);
    Object.assign(g.style,{left:x.r.left+'px',top:x.r.top+'px',width:x.r.width+'px',height:x.r.height+'px',font:cs.font});
    const fc=cs.getPropertyValue('--fc');if(fc)g.style.setProperty('--fc',fc);
    document.body.appendChild(g);
    E.ghosts.push({el:g,cx:x.r.left+x.r.width/2,cy:x.r.top+x.r.height/2,a:E.a+i*st,b:E.b+i*st,done:false});
  });
  /* one canvas over the run's area (at most the window), made for it and removed when it ends */
  const L=Math.max(0,Math.floor(Math.min(...pts.map(p=>p[0])))),T=Math.max(0,Math.floor(Math.min(...pts.map(p=>p[1]))));
  const W=Math.min(innerWidth,Math.ceil(Math.max(...pts.map(p=>p[0]))))-L,H=Math.min(innerHeight,Math.ceil(Math.max(...pts.map(p=>p[1]))))-T;
  if(W>0&&H>0){
    const d=Math.max(1,devicePixelRatio||1),cv=document.createElement('canvas');cv.className='nova-hole'+(top?' top':'');cv.setAttribute('aria-hidden','true');
    cv.width=Math.round(W*d);cv.height=Math.round(H*d);Object.assign(cv.style,{left:L+'px',top:T+'px',width:W+'px',height:H+'px'});
    E.ctx=cv.getContext('2d');E.ctx.setTransform(d,0,0,d,-L*d,-T*d);E.cv=cv;document.body.appendChild(cv);
  }
  NOVA.fx=E;novaSync();
  return true;
}
/* reduced motion: the rows fade out in 400 ms, then go (no slide); Nova AI stays as she is */
function novaHoleFade(rows){
  const live=rows.filter(x=>x.li.isConnected);
  for(const x of live){x.li.style.transition=`opacity ${NOVA_HOLE_FADE_MS}ms cubic-bezier(.23,1,.32,1)`;x.li.style.opacity='0';}
  const F={kind:'fade',from:'row',t:0,rows:live,n:live.length,t0:performance.now()};
  if(!NOVA.fx)NOVA.fx=F;
  setTimeout(()=>{novaHoleTake(live,false);if(NOVA.fx===F)NOVA.fx=null;novaHoleDone(F);},NOVA_HOLE_FADE_MS);
  return live.length>0;
}
/* a run's rows are swallowed: an item the delete has taken (patchDir marked it _gone) goes, and the rows under it close
   the gap (slide); one whose delete has not finished stays hidden until the listing drops it, or comes back
   (novaHoleKeep) when its delete failed */
function novaHoleTake(rows,slide){
  const out=[];
  for(const x of rows){
    if(x.taken)continue;x.taken=true;const li=x.li;li._hole=false;
    if(x.keep){novaHoleShow(x);continue;}
    /* its listing went meanwhile (a folder the move emptied): nothing to show or take, it is no longer held */
    if(!li.isConnected){if(NOVA_HOLD.get(FS.norm(x.path))===x)NOVA_HOLD.delete(FS.norm(x.path));continue;}
    if(li._gone&&li.isConnected)out.push(x);
  }
  if(!out.length)return;
  const set=new Map(out.map(x=>[x.li,x.h||0])),moved=[],tree=document.getElementById('tree');
  if(slide&&tree){
    let off=0;
    for(const r of visRows()){
      let a=r.parentElement,hit=null;for(;a&&a!==tree;a=a.parentElement)if(set.has(a)){hit=a;break;}
      if(hit){if(r.parentElement===hit)off+=set.get(hit);continue;}
      if(off&&moved.length<60)moved.push([r,off]);
    }
  }
  for(const x of out){x.li.remove();NOVA_HOLD.delete(FS.norm(x.path));}
  if(!moved.length)return;
  for(const [r,o] of moved){r.style.transition='none';r.style.transform=`translateY(${o.toFixed(1)}px)`;}
  void tree.offsetHeight;
  for(const [r] of moved){r.style.transition=`transform ${NOVA_HOLE_SLIDE_MS}ms cubic-bezier(.23,1,.32,1)`;r.style.transform='';}
  setTimeout(()=>{for(const [r] of moved)r.style.transition='';},NOVA_HOLE_SLIDE_MS+40);
}
function novaHoleShow(x){NOVA_HOLD.delete(FS.norm(x.path));x.li._hole=false;Object.assign(x.li.style,{visibility:'',opacity:'',transition:''});}
/* the delete is over and these paths are still there (it failed): their rows show again (now, or when their run takes them) */
function novaHoleKeep(paths){
  for(const p of paths){const x=NOVA_HOLD.get(FS.norm(p));if(!x)continue;x.keep=true;if(x.taken)novaHoleShow(x);}
}
/* one frame of the run, before Nova AI is drawn: her place and scale in flight, the black hole's amount, the copies of
   the rows, and the NOVA AI button's small hole */
function novaHoleStep(dt){
  const E=NOVA.fx;if(!E||E.kind!=='hole')return;
  E.t+=dt;const t=Math.min(E.t,E.dur);
  if(E.from==='here')NOVA.bh=t<.5?NOVA_OUT(novaSeg(t,0,.3)):1-NOVA_OUT(novaSeg(t,.5,.9));
  else if(E.from==='nova'){
    /* home is where she is now (a resize or the wheel meanwhile is followed) */
    const o=NOVA.org||{x:0,y:0},nx=o.x+NOVA.x,ny=o.y+NOVA.y,P=E.P,he=E.he,K=NOVA_HOLE_SHRINK;let p;
    if(t<.45){p=NOVA_INOUT(t/.45);E.k=1+(K-1)*p;}
    else if(t<he){p=1;E.k=K;}
    else{p=1-NOVA_INOUT(novaSeg(t,he,E.dur));E.k=1+(K-1)*p;}
    E.x=nx+(P.x-nx)*p;E.y=ny+(P.y-ny)*p-Math.sin(p*Math.PI)*NOVA_HOLE_ARC;
    NOVA.bh=t<he?NOVA_OUT(novaSeg(t,.1,.45)):1-NOVA_OUT(novaSeg(t,he,he+.45));
  }
  let all=true;
  for(const g of E.ghosts){if(!g.done)novaGhost(g,t,E.P,E.from==='nova');if(!g.done)all=false;}
  if(all&&!E.taken){E.taken=true;for(const g of E.ghosts)g.el.remove();novaHoleTake(E.rows,true);}
  if(E.from==='button')novaHoleBtn(E,t);
  if(E.t>=E.dur)novaHoleEnd(false);
}
/* a copy of a row: a small nudge while Nova AI comes, then it stretches and spirals into the hole (fx.js's A) */
function novaGhost(g,t,P,nudge){
  const el=g.el,mv=(x,y,rot,sx,sy,op)=>{el.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${rot.toFixed(3)}rad) scale(${Math.max(.04,sx).toFixed(3)},${Math.max(.04,sy).toFixed(3)})`;el.style.opacity=op.toFixed(3);};
  if(t<g.a){if(nudge)mv(6*NOVA_OUT(t/g.a),0,0,1,1,1);return;}
  const p=NOVA_INOUT(novaSeg(t,g.a,g.b)),sp=Math.sin(p*Math.PI);
  const vx=g.cx-P.x,vy=g.cy-P.y,r0=Math.hypot(vx,vy),th0=Math.atan2(vy,vx),th=th0+p*NOVA_TAU*1.1,r=r0*(1-p);
  const x=P.x+Math.cos(th)*r,y=P.y+Math.sin(th)*r*(1-.7*p),s=1-.9*p;
  mv(x-g.cx,y-g.cy,(th-th0)*.6,s*(1+.8*sp),s*(1-.4*sp),p<.6?1:1-NOVA_OUT(novaSeg(p,.6,1)));
  if(t>=g.b){el.style.opacity='0';g.done=true;}
}
/* Nova AI, as drawn this frame on her own canvases (the bloom under the dots), onto the run's canvas at her flight's place
   and scale; her own canvases wait hidden meanwhile (#nova.hole) */
function novaHoleDraw(){
  const E=NOVA.fx;if(!E||E.kind!=='hole'||E.from!=='nova'||!E.ctx||!NOVA.cur||E.k==null)return;
  if(!E.on){E.on=true;NOVA.el.classList.add('hole');}
  const c=E.ctx,d=E.dr;if(d)c.clearRect(d[0],d[1],d[2],d[3]);
  const s=NOVA.cur*E.k,x=E.x-s/2,y=E.y-s/2;
  if(NOVA.blur)c.drawImage(NOVA.tv,x,y,s,s);
  c.drawImage(NOVA.cv,x,y,s,s);E.dr=[x-2,y-2,s+4,s+4];
}
/* Nova AI hidden: the small black hole at the NOVA AI button (a ring of her gold dots round a dark core with a thin
   photon ring), opening from a third of its size and closing the same way (fx.js's C hole) */
function novaHoleBtn(E,t){
  const c=E.ctx;if(!c)return;const P=E.P;
  c.clearRect(P.x-34,P.y-34,68,68);
  const o=t<E.he?NOVA_OUT(novaSeg(t,0,.3)):1-NOVA_OUT(novaSeg(t,E.he,E.dur)),hs=.3+.7*o;if(o<=.001)return;
  c.globalCompositeOperation=novaBlend();
  for(let i=0;i<44;i++){const f=(i*.618)%1,ro=(13+8*f)*hs,th=i*2.39996+t*7/(.6+f);
    c.fillStyle=`rgba(${lookLit()?'178,118,0':`255,${(200+40*(1-f))|0},${(60+60*(1-f))|0}`},${(o*(.5+.5*Math.sin(th))*.9+.1*o).toFixed(3)})`;
    c.beginPath();c.arc(P.x+Math.cos(th)*ro,P.y+Math.sin(th)*ro*.45,1.2,0,NOVA_TAU);c.fill();}
  c.globalCompositeOperation='source-over';
  const R=10*hs,g=c.createRadialGradient(P.x,P.y,0,P.x,P.y,R*1.5);
  g.addColorStop(0,`rgba(0,0,0,${o.toFixed(3)})`);g.addColorStop(.62,`rgba(0,0,0,${o.toFixed(3)})`);g.addColorStop(1,'rgba(0,0,0,0)');
  c.fillStyle=g;c.beginPath();c.arc(P.x,P.y,R*1.5,0,NOVA_TAU);c.fill();
  c.globalCompositeOperation=novaBlend();
  c.strokeStyle=`rgba(255,234,128,${(.6*o).toFixed(3)})`;c.lineWidth=1;c.beginPath();c.arc(P.x,P.y,R*.96,0,NOVA_TAU);c.stroke();
  c.globalCompositeOperation='source-over';
}
/* the run is over (cut: at once, from a flight, Nova AI hidden or off, or Nova out of sight): Nova AI as she was, the canvas
   and the copies gone, the rows taken; the next waiting run starts (or, cut, its rows just go) */
function novaHoleEnd(cut){
  const E=NOVA.fx;if(!E||E.kind!=='hole')return;
  NOVA.fx=null;NOVA.bh=0;E.cv?.remove();for(const g of E.ghosts)g.el.remove();NOVA.el?.classList.remove('hole');
  if(!E.taken){E.taken=true;novaHoleTake(E.rows,!cut);}
  novaHoleDone(E,cut);
  /* the next: waiting rows, then waiting threads (cut: the rows just go, the threads drop) */
  novaFxNext(cut);
}
function novaHoleDone(E,cut){
  NOVA.fxN=(NOVA.fxN||0)+1;NOVA.fxLast={kind:E.kind,from:E.from,rows:E.n||0,cut:!!cut};
  log.info('nova','effect',{kind:E.kind,from:E.from,rows:E.n||0,ms:Math.round(performance.now()-E.t0),cut:!!cut});
}
/* a test hook (the demo and sandbox mode only): plays the effect for paths; in the demo it also takes the fake files
   away, as a delete would (the demo has no delete) */
function novaHoleHook(paths){
  if(IN_TAURI&&!E2E_ROOT)return false;
  paths=(Array.isArray(paths)?paths:[paths]).map(String);
  const ok=novaHole(paths);
  if(!IN_TAURI)for(const p of paths){const s=drel(p);for(const k of Object.keys(FILES))if(k===s||k.startsWith(s+'/')){delete FILES[k];delete ORIG[k];}
    for(const k of DEMO_DIRS)if(k===s||k.startsWith(s+'/'))DEMO_DIRS.delete(k);}
  if(!IN_TAURI)for(const d of new Set(paths.map(p=>FS.parent(p))))reloadDir(d);
  return ok;
}
