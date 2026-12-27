/* ---- the move and copy (round 55 B, mockups/round55/b-thread.html + fx.js; the user, 2026-12-09) ----
   When Nova AI moves or copies files (files move and copy), a thread of flowing gold dots (round 52 A's look) grows from
   her and splits in two, one end at the file's row and one at the target folder's row; a copy of the row
   (.nova-ghost.nova-mv, as the black hole's copies) slides along the thread to the folder, shrinking a little, and
   sinks into it: about 1.15 s. A copy slides a translucent twin while the original stays (it glows gold for a moment).
   On a move the row's item is held in its place (li._hole, as round 51 A's; patchDir keeps it marked _gone) and hidden
   while its copy stands in; once the copy is on its way and the move has dropped the item, it goes and the rows under
   it close the gap (novaHoleTake, 220 ms). The folder row glows gold as the row arrives (.nova-mvhl, .nova-mvon, a CSS
   transition) and Nova AI brightens a little (NOVA.bright). Nova's sidebar shows no item counts, so no count goes up
   (the mockup's folders had them).
   The move or copy never waits: novaTransfer calls novaMove (the layout read once) just before it starts transferInto,
   which moves or copies the files at once and opens the target folder as a sidebar drag does, but only once the run
   has brought the rows in (novaMvAfter holds its showPasted until then), so the rows the run read stay in place.
   - Several items: one thread (its file end at the rows' middle), the rows NOVA_MV_STAG apart (closer with many, all
     within NOVA_MV_SPAN), at most NOVA_MV_GHOSTS drawn (the others' rows go with the last), under 1.8 s in all.
   - The target folder closed or open: the row lands on the folder's row (which then opens and lists it). A
     folder inside a closed one: the nearest folder row in sight. The sidebar folder itself: its box at the sidebar's
     top (.root). Scrolled out of the sidebar's view: the thread and the row go to the sidebar's top or bottom edge,
     whichever way the folder is, and a small gold label there names it (.nova-mvedge, an arrow and the folder's
     name); the sidebar never scrolls by itself (round 55's proposal).
   - The file's row not in sight: its copy comes out of the nearest folder row in sight (fading in), or out of the
     sidebar's edge when that is scrolled away.
   - The sidebar hidden or folded to the rail: no run, only the NOVA AI button's short gold ring (round 55's proposal;
     Nova AI's answer says where the file went).
   - Nova AI hidden: the thread starts at the NOVA AI button (over the top bar).
   - Reduced motion: no thread and no sliding; the row fades out of its place (a copy keeps it) and a copy of it fades
     in just under the target folder's row and out again (about 1 s); the folder's glow fades in and out; Nova AI unchanged.
   - A move that fails shows its row again (novaMoveSettle, novaHoleKeep).
   It shares the queue and frame loop with the other effects (novaFxAdd, novaFxStep, novaFxEnd): one run at a time, the
   next waits with its rows held as they are; a hide or show flight, Nova AI hidden or off, or Nova out of sight ends it at
   once (the rows just go). Rects are read once when a run starts; a frame writes only the copies' transform and
   opacity (their style strings) and draws the dots from fixed arrays (NOVA_MV, alpha steps as the close's).
   NOVA.fx {kind:'move'|'copy', from:'nova'|'button'|'row', t, n, rm, gs, to, dur}. */
const NOVA_MV_DUR=1.15,NOVA_MV_RM=.98,NOVA_MV_STAG=.07,NOVA_MV_SPAN=.5,NOVA_MV_GHOSTS=8,NOVA_MV_BRIGHT=.25,NOVA_MV_CAP=256;
/* this frame's thread dots (x, y, r and their alpha step), made on first use */
const NOVA_MV={s:null,b:null,m:0,cap:NOVA_MV_CAP};
/* items ({path, dir}) Nova AI moves (cut) or copies into dest now: the run starts (or waits). Returns the job or null */
function novaMove(items,dest,cut){
  if(SET.nova===false||!NOVA.ready||document.hidden||!items.length)return null;
  const kind=cut?'move':'copy';
  if(!novaMvTree()){novaMvNone(kind);return null;}
  const xs=items.map(it=>{const row=rowFor(it.path),li=row?.parentElement;return{path:it.path,dir:!!it.dir,row,li:li?.tagName==='LI'?li:null,d:0};});
  /* a move: the items stay in their place until the run takes them (patchDir keeps them, marked _gone) */
  const rows=cut?xs.filter(x=>x.li):[];
  for(const x of rows){x.li._hole=true;NOVA_HOLD.set(FS.norm(x.path),x);}
  return novaFxAdd({kind,dest,xs,rows});
}
/* the sidebar's tree box, or null when the sidebar is hidden or folded to the rail (its rows not on screen) */
function novaMvTree(){
  const t=sideListEl();if(SIDE.hidden||!t)return null;
  const r=t.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(t).visibility!=='hidden'?r:null;
}
/* the sidebar is not on screen: the NOVA AI button's short ring only */
function novaMvNone(kind){
  novaBtnLand();
  NOVA.fxN=(NOVA.fxN||0)+1;NOVA.fxLast={kind,from:'button',rows:0,rm:RM.matches,cut:false};
  log.info('nova','effect',{kind,from:'button',rows:0,side:false});
}
/* where path p shows in the sidebar: its row in the tree's view (exact), else the nearest folder row above it that is
   listed and not folded away; one of those scrolled out of view: the edge that way (up); the sidebar folder: its box */
function novaMvAnchor(p,tr){
  /* the Fleet Deck's drawer: a path above or outside this level lands on the crumb's back button (spec 1.8) */
  const lv=DECK?.on&&DECK.view==='drawer'?deckLevelPath():null;
  for(let q=p,i=0;q&&i<64;i++){
    if(lv&&(!within(q,lv)||FS.norm(q)===FS.norm(lv))){const el=DECK.el.vDrawer.querySelector('.back-btn'),r=el.getBoundingClientRect();
      return r.width?{k:'root',el,r,exact:false,back:true}:{k:'edge',up:true,exact:false};}
    if(isRoot(q)){const el=DECK?.on?DECK.el.pill:document.querySelector('#side-full>.root:not(.tsearch)'),r=el?.getBoundingClientRect();
      return r&&r.width?{k:'root',el,r,exact:q===p}:{k:'edge',up:true,exact:false};}
    const row=rowFor(q);
    if(row&&!row.closest('ul[hidden],.tf-off')){const r=row.getBoundingClientRect();
      if(r.height>0&&r.bottom>tr.top+2&&r.top<tr.bottom-2)return{k:'row',el:row,r,exact:q===p};
      return{k:'edge',up:r.bottom<=tr.top+2,exact:false};}
    const up=FS.parent(q);if(!up||FS.norm(up).length>=FS.norm(q).length)break;q=up;
  }
  return{k:'edge',up:true,exact:false};
}
function novaMoveStart(J){
  const rm=RM.matches,shown=novaVisible()&&!NOVA.fly,Bt=shown||rm?null:novaBtnPt();
  if(document.hidden||(!rm&&!shown&&!Bt)){novaJobDrop(J);return false;}
  const tr=novaMvTree();if(!tr){novaJobDrop(J);novaMvNone(J.kind);return false;}
  if(!NOVA_MV.s){NOVA_MV.s=new Float32Array(NOVA_MV_CAP*3);NOVA_MV.b=new Uint8Array(NOVA_MV_CAP);}
  const copy=J.kind==='copy',top=!rm&&!shown;
  /* the layout, read once: where each item and the folder show, the rows' boxes and items' heights */
  const D=novaMvAnchor(J.dest,tr),src=J.xs.map(x=>novaMvAnchor(x.path,tr));
  J.xs.forEach((x,i)=>{const a=src[i];x.r=null;
    if(a.k==='row'&&a.exact&&(!x.li||a.el.parentElement===x.li)){x.row=a.el;x.r=a.r;x.h=x.li?x.li.getBoundingClientRect().height:a.r.height;}});
  const ref=D.k==='row'?D.el:J.xs.find(x=>x.r)?.row||visRows()[0],rh=ref?.getBoundingClientRect().height||26,cs=ref?getComputedStyle(ref):null;
  /* a move closes the gaps above the folder's row, so the row lands where the folder will be */
  const sh=!copy&&D.k==='row'?J.xs.reduce((s,x)=>s+(x.r&&x.li&&x.r.top<D.r.top?x.h:0),0):0;
  let B,land;
  if(D.k==='row'){B={x:D.r.right,y:(D.r.top+D.r.bottom)/2-sh};land={l:D.r.left+14,t:D.r.bottom-sh,w:D.r.width-14,dy:rh};}
  else if(D.k==='root'){B={x:D.r.right,y:(D.r.top+D.r.bottom)/2};land={l:tr.left+8,t:tr.top,w:tr.width-16,dy:rh};}
  else{B={x:tr.right-8,y:D.up?tr.top+rh/2:tr.bottom-rh/2};land={l:tr.left+8,t:D.up?tr.top:tr.bottom-rh,w:tr.width-16,dy:D.up?rh:-rh};}
  /* the copies of the rows: where they are (a move's own row hidden behind its copy), out of the folder row or edge in
     sight (fading in), or, with reduced motion, just under the target */
  const n=Math.min(J.xs.length,NOVA_MV_GHOSTS),st=n>1?Math.min(NOVA_MV_STAG,NOVA_MV_SPAN/(n-1)):0,dl=(n-1)*st,gs=[];
  J.xs.forEach((x,i)=>{x.d=i<n?i*st:dl;});
  for(let i=0;i<n;i++){
    const x=J.xs[i],a=src[i];let el,r,fin=false;
    if(x.r){el=x.row.cloneNode(true);r=x.r;}
    else{
      el=(x.row||entryLi({name:baseName(x.path),dir:x.dir,path:x.path}).firstChild).cloneNode(true);fin=true;
      r=a.k==='row'?{left:a.r.left+14,top:a.r.top,width:a.r.width-14,height:a.r.height}
        :{left:tr.left+8,top:a.k==='edge'&&!a.up?tr.bottom-rh:tr.top,width:tr.width-16,height:rh};}
    el.classList.remove('sel','over','glow','nova-mvhl','nova-mvon','nova-mvsrc');
    el.removeAttribute('tabindex');el.removeAttribute('title');el.removeAttribute('data-tip');el.draggable=false;el.setAttribute('aria-hidden','true');
    el.classList.add('nova-ghost','nova-mv');
    const ecs=x.r?getComputedStyle(x.row):cs,fc=ecs?.getPropertyValue('--fc');
    const R=rm?{left:land.l,top:land.t+land.dy*i,width:land.w,height:rh}:r;
    Object.assign(el.style,{left:R.left+'px',top:R.top+'px',width:Math.max(40,R.width)+'px',height:R.height+'px',font:ecs?.font||'',opacity:rm||fin||(copy&&i)?'0':copy?'.55':'1'});
    if(fc)el.style.setProperty('--fc',fc);
    document.body.appendChild(el);
    const sr=copy&&x.r?x.row:null;if(sr)sr.classList.add('nova-mvhl','nova-mvsrc');
    gs.push({el,ax:r.left+r.width,ay:r.top+r.height/2,d:i*st,fin,src:sr,on:false,done:false});
  }
  /* a move: its rows in sight are hidden behind their copies (reduced motion: they fade out) */
  for(const x of J.rows){if(!x.r||!x.li.isConnected)continue;
    if(rm)Object.assign(x.li.style,{transition:'opacity 200ms cubic-bezier(.23,1,.32,1)',opacity:'0'});else x.li.style.visibility='hidden';}
  const glow=D.k!=='edge'?D.el:null;glow?.classList.add('nova-mvhl');
  let edge=null;
  if(D.k==='edge'){edge=document.createElement('div');edge.className='nova-mvedge';edge.setAttribute('aria-hidden','true');
    edge.textContent=(D.up?'↑ ':'↓ ')+baseName(J.dest.replace(/[\\/]+$/,''));
    Object.assign(edge.style,D.up?{left:tr.left+10+'px',top:tr.top+4+'px'}:{left:tr.left+10+'px',bottom:innerHeight-tr.bottom+4+'px'});
    edge.style.setProperty('--dy',(D.up?-6:6)+'px');edge.style.maxWidth=Math.max(60,tr.width-20)+'px';document.body.appendChild(edge);}
  const E={kind:J.kind,from:rm?'row':shown?'nova':'button',t:0,n,st,dl,rm,gs,rows:J.rows,to:D.k==='edge'?'edge':D.back?'back':D.k==='root'?'root':D.exact?'folder':'parent',
    glow,edge,gOn:false,eOn:false,rang:false,dur:rm?NOVA_MV_RM:NOVA_MV_DUR+dl,job:J,drew:false,t0:performance.now()};
  if(!rm){
    /* the thread: from Nova AI's edge (or NOVA AI) to a joint between the rows and the folder, pulled toward her, where it
       splits along one curve from the rows (A) to the folder (B) that passes through the joint (the mockup's B) */
    let N;
    if(shown){if(!NOVA.org)novaOrigin();const o=NOVA.org||{x:0,y:0};N={x:o.x+NOVA.x,y:o.y+NOVA.y,r:(NOVA.cur||NOVA.size)*.12};}
    else N={x:Bt.x,y:Bt.y,r:10};
    const A={x:Math.max(...gs.map(g=>g.ax)),y:gs.reduce((s,g)=>s+g.ay,0)/n};
    const mx=(A.x+B.x)/2,my=(A.y+B.y)/2,jx=mx+Math.max(50,Math.min(110,(N.x-mx)*.18)),jy=my;
    const dx=jx-N.x,dy=jy-N.y,L=Math.hypot(dx,dy)||1,sx=N.x+dx/L*N.r,sy=N.y+dy/L*N.r;
    E.q={ax:A.x,ay:A.y,cx:2*jx-mx,cy:2*jy-my,bx:B.x,by:B.y};
    E.tq={ax:sx,ay:sy,cx:(sx+jx)/2-(jy-sy)*.1,cy:(sy+jy)/2+(jx-sx)*.1,bx:jx,by:jy};
    /* one canvas over the run's area (at most the window) */
    const xs=[N.x-24,N.x+24,E.q.ax,E.q.cx,E.q.bx,E.tq.cx],ys=[N.y-24,N.y+24,E.q.ay,E.q.cy,E.q.by,E.tq.cy];
    const Lx=Math.max(0,Math.floor(Math.min(...xs)-12)),Ty=Math.max(0,Math.floor(Math.min(...ys)-12));
    const W=Math.min(innerWidth,Math.ceil(Math.max(...xs)+12))-Lx,H=Math.min(innerHeight,Math.ceil(Math.max(...ys)+12))-Ty;
    if(W>0&&H>0){
      const d=Math.max(1,devicePixelRatio||1),cv=document.createElement('canvas');cv.className='nova-move'+(top?' top':'');cv.setAttribute('aria-hidden','true');
      cv.width=Math.round(W*d);cv.height=Math.round(H*d);Object.assign(cv.style,{left:Lx+'px',top:Ty+'px',width:W+'px',height:H+'px'});
      E.ctx=cv.getContext('2d');E.ctx.setTransform(d,0,0,d,-Lx*d,-Ty*d);E.cv=cv;Object.assign(E,{L:Lx,T:Ty,W,H});document.body.appendChild(cv);}
  }
  NOVA.fx=E;novaSync();
  return true;
}
/* one frame of a move or copy run */
function novaMoveStep(dt){
  const E=NOVA.fx;if(!E||(E.kind!=='move'&&E.kind!=='copy'))return;
  E.t+=dt;const e=E.t,rm=E.rm,copy=E.kind==='copy',dl=E.dl;
  /* a moved row's place goes (the rows under it slide up) once its copy is on its way and the move dropped its item */
  let due=null;
  for(const x of E.rows)if(!x.taken&&x.li._gone&&e>=(rm?.2:.3+x.d))(due||(due=[])).push(x);
  if(due)novaHoleTake(due,!rm);
  for(const g of E.gs){
    const ei=e-g.d;
    if(g.src){if(!g.on&&ei>=0&&ei<.1){g.on=true;g.src.classList.add('nova-mvon');}else if(g.on&&ei>=.1){g.on=false;g.src.classList.remove('nova-mvon');}}
    if(g.done)continue;
    const el=g.el;
    if(rm){el.style.opacity=(NOVA_OUT(novaSeg(e,.12,.34))*(1-NOVA_OUT(novaSeg(e,.72,.96)))).toFixed(3);if(e>=.96){el.style.opacity='0';g.done=true;}continue;}
    if(ei<0)continue;
    /* along the curve from its own place to the folder, shrinking a little, sinking in as it arrives */
    const q=E.q,s=NOVA_OUT(novaSeg(ei,.18,.78)),o=1-s,arrv=NOVA_OUT(novaSeg(ei,.76,.96));
    const px=o*o*g.ax+2*o*s*q.cx+s*s*q.bx,py=o*o*g.ay+2*o*s*q.cy+s*s*q.by;
    const op=(copy?.55:1)*(1-arrv)*(g.fin?NOVA_OUT(novaSeg(ei,0,.15)):1);
    el.style.transform=`translate(${(px-g.ax).toFixed(1)}px,${(py-g.ay).toFixed(1)}px) scale(${(1-.1*novaSeg(ei,.18,.5)-.06*arrv).toFixed(4)})`;
    el.style.opacity=op.toFixed(3);
    if(ei>=.96){el.style.opacity='0';g.done=true;}
  }
  /* the folder's ring and wash as the rows arrive; the edge label while they go there */
  const gOn=rm?e>=.3&&e<.8:e>=.7&&e<.8+dl;
  if(gOn!==E.gOn){E.gOn=gOn;E.glow?.classList.toggle('nova-mvon',gOn);}
  const eOn=rm?e>=.3&&e<.8:e>=.55&&e<E.dur-.25;
  if(eOn!==E.eOn){E.eOn=eOn;E.edge?.classList.toggle('on',eOn);}
  /* the last row is in: the folder opens and lists it (novaMvAfter) */
  if(e>=(rm?.9:.96+dl)&&E.job.after)novaJobAfter(E.job);
  if(rm){if(e>=E.dur)novaMoveEnd(false);return;}
  if(E.from==='nova')NOVA.bright=NOVA_MV_BRIGHT*NOVA_OUT(novaSeg(e,.6,.8))*(1-NOVA_OUT(novaSeg(e,.85+dl,1.1+dl)));
  else if(!E.rang&&e>=.78){E.rang=true;novaBtnLand();}
  const c=E.ctx;
  if(c){
    if(E.drew){c.clearRect(E.L,E.T,E.W,E.H);E.drew=false;}
    const env=1-NOVA_OUT(novaSeg(e,.78+dl,1.05+dl));
    if(env>.003){
      /* the thread grows from Nova AI to the joint, then splits to the rows and to the folder */
      const e1=NOVA_OUT(novaSeg(e,0,.3)),e2=NOVA_OUT(novaSeg(e,.1,.4));NOVA_MV.m=0;
      novaMvLine(E.tq,0,e1,e,env,0);novaMvLine(E.q,.5,.5-.5*e2,e,env,1);novaMvLine(E.q,.5,.5+.5*e2,e,env,2);
      novaMvPut(E.tq.bx,E.tq.by,2.6,.85*env*e1);
      if(NOVA_MV.m){novaMvFill(c);E.drew=true;}
    }
  }
  if(e>=E.dur)novaMoveEnd(false);
}
/* a thread of flowing dots along the curve q from s=a to s=b, with a faint travelling ripple (round 52 A's look, on a
   curve as the mockup's); into the frame's dots */
function novaMvLine(q,a,b,e,env,part,M=NOVA_MV){
  const len=Math.hypot(q.bx-q.ax,q.by-q.ay)*Math.abs(b-a);if(len<4)return;
  const m=Math.max(6,Math.min(64,Math.round(len/11)));
  for(let k=0;k<m;k++){
    const f=(k/m+e*1.1)%1,s=a+(b-a)*f,o=1-s;
    const x=o*o*q.ax+2*o*s*q.cx+s*s*q.bx,y=o*o*q.ay+2*o*s*q.cy+s*s*q.by;
    const tx=2*o*(q.cx-q.ax)+2*s*(q.bx-q.cx),ty=2*o*(q.cy-q.ay)+2*s*(q.by-q.cy),L=Math.hypot(tx,ty)||1;
    const w=Math.sin(s*Math.PI)*Math.sin(s*13-e*7+part)*3.2;
    novaMvPut(x-ty/L*w,y+tx/L*w,1.15+.5*Math.sin(s*NOVA_TAU*3+e*5),Math.min(1,f*9,(1-f)*5)*.8*env*(.65+.35*Math.sin(k*1.7+e*9)),M);
  }
}
/* one dot into the frame's dots M (the move's NOVA_MV, the search's NOVA_SR) */
function novaMvPut(x,y,r,a,M=NOVA_MV){
  if(a<=.01||M.m>=M.cap)return;
  const i=M.m*3;M.s[i]=x;M.s[i+1]=y;M.s[i+2]=r;M.b[M.m]=Math.min(NOVA_CL_NB-1,(a*NOVA_CL_NB)|0);M.m++;
}
/* the frame's dots, one path per alpha step (the close's fills) */
function novaMvFill(c,M=NOVA_MV){
  const S=M.s,SB=M.b,m=M.m;
  c.globalCompositeOperation=novaBlend();
  for(let b=0;b<NOVA_CL_NB;b++){
    let any=false;c.beginPath();
    for(let i=0;i<m;i++)if(SB[i]===b){const j=i*3,x=S[j],y=S[j+1],r=S[j+2];c.moveTo(x+r,y);c.arc(x,y,r,0,NOVA_TAU);any=true;}
    if(any){c.fillStyle=(lookLit()?NOVA_CL.lit:NOVA_CL.fill)[b];c.fill();}
  }
  c.globalCompositeOperation='source-over';
}
/* the run is over (cut: at once, from a flight, Nova AI hidden or off, or Nova out of sight; its rows just go) */
function novaMoveEnd(cut){
  const E=NOVA.fx;if(!E||(E.kind!=='move'&&E.kind!=='copy'))return;
  NOVA.fx=null;if(E.from==='nova')NOVA.bright=0;
  E.cv?.remove();E.edge?.remove();novaJobAfter(E.job);
  for(const g of E.gs){g.el.remove();g.src?.classList.remove('nova-mvhl','nova-mvsrc','nova-mvon');}
  E.glow?.classList.remove('nova-mvhl','nova-mvon');
  novaHoleTake(E.rows,!cut&&!E.rm);
  if(cut)E.job.dead=true;
  NOVA.fxN=(NOVA.fxN||0)+1;NOVA.fxLast={kind:E.kind,from:E.from,rows:E.n,rm:E.rm,cut:!!cut};
  log.info('nova','effect',{kind:E.kind,from:E.from,rows:E.n,to:E.to,rm:E.rm,ms:Math.round(performance.now()-E.t0),cut:!!cut});
  novaFxNext(cut);
}
/* Nova AI's move or copy into dir lists and opens the folder (showPasted, fn) only once its run has brought the rows in,
   so the rows the run reads stay where they are meanwhile; false when no run for dir plays or waits (fn now) */
function novaMvAfter(dir,fn){
  const k=FS.norm(dir),J=[NOVA.fx?.job,...(NOVA.fxW||[])].find(j=>j&&(j.kind==='move'||j.kind==='copy')&&!j.dead&&FS.norm(j.dest)===k);
  if(!J)return false;(J.after||(J.after=[])).push(fn);return true;
}
function novaJobAfter(J){const a=J?.after;if(!a)return;J.after=null;for(const f of a)try{f();}catch(e){log.warn('nova','move effect failed',{reason:novaCode(e)});}}
/* after a move: items still where they were (it failed, or part of it) show their rows again */
async function novaMoveSettle(paths){
  const left=await Promise.all(paths.map(p=>novaEntry(p).catch(()=>null)));
  novaHoleKeep(paths.filter((p,i)=>left[i]));
}
