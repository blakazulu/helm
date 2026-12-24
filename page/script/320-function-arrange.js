/* the user's layout of every window stays on (part 322); one of a few windows (only) ends it. refit and jump: Helm fits
   the windows of the layout that is on (layRefit) */
function arrange(mode,only,{refit=false,jump=false}={}){
  const ts=(only||tiles).filter(layIn);if(!ts.length)return;
  /* laid out for the board without scrollbars: they go away once the windows settle */
  if(!refit){board.scrollLeft=board.scrollTop=0;board.classList.remove('scroll');}
  if(mode==='focus'&&front&&!refit)ts.sort((a,b)=>(a===front?-1:b===front?1:0));
  if(!refit){if(only)layEnd();else laySet(mode,ts);}
  const W=refit?layWide():board.clientWidth,H=refit?board.offsetHeight:board.clientHeight,m=12,g=10,n=ts.length;
  const bottomFree=hubOn()?hubReserve()+m:m;
  /* a team takes its part first (part 324) */
  const all={x:m,y:m,w:W-2*m,h:Math.max(200,H-m-bottomFree)},{x:AX,y:AY,w:AW,h:AH}=only&&!refit||mode==='cascade'?all:teamRoom(all,n);let rects;
  /* where the i-th of k windows starts: side by side, or evenly overlapped when they are at their smallest and do not fit */
  const slot=(i,k,all,s,min)=>i*(s<min&&k>1?Math.max(0,all-min)/(k-1):s+g);
  if(mode==='cols')rects=ts.map((_,i)=>{const w=(AW-(n-1)*g)/n;return{x:AX+slot(i,n,AW,w,300),y:AY,w,h:AH};});
  else if(mode==='rows')rects=ts.map((_,i)=>{const h=(AH-(n-1)*g)/n;return{x:AX,y:AY+slot(i,n,AH,h,170),w:AW,h};});
  else if(mode==='cascade'){const w=AW*.62,h=AH*.62,step=Math.min(36,(AH-h)/Math.max(1,n-1));rects=ts.map((_,i)=>({x:AX+i*step*1.2,y:AY+i*step,w,h}));}
  else if(mode==='focus'){const mw=n>1?AW*.62:AW;rects=ts.map((_,i)=>{if(!i)return{x:AX,y:AY,w:mw,h:AH};const k=n-1,h=(AH-(k-1)*g)/k;return{x:AX+mw+g,y:AY+slot(i-1,k,AH,h,170),w:AW-mw-g,h};});}
  else{const cols=clamp(1,Math.round(Math.sqrt(n*AW/AH/1.3)),n),rows=Math.ceil(n/cols),w=(AW-(cols-1)*g)/cols,h=(AH-(rows-1)*g)/rows;
    rects=ts.map((_,i)=>({x:AX+slot(i%cols,cols,AW,w,300),y:AY+slot(Math.floor(i/cols),rows,AH,h,170),w,h}));}
  let moved=false;
  ts.forEach((t,i)=>{const r=rects[i],w=Math.max(300,Math.round(r.w)),h=Math.max(170,Math.round(r.h));
    if(refit){
      /* in the user's hand: its release fits it again */
      if(t.el.classList.contains('lift'))return;
      /* a filled window stays filled; its green button gives it this place */
      if(t.saved){t.saved={x:r.x,y:r.y,w,h};return;}
      /* there already, or on its way there */
      const L=t.lay;
      if(L&&L.x===r.x&&L.y===r.y&&t.w===w&&t.h===h&&(t.x===r.x&&t.y===r.y||L.n>0&&L.stop===t.stop))return;}
    moved=true;t.stop.forEach(s=>s());t.stop=[];t.w=w;t.h=h;t.el.style.width=w+'px';t.el.style.height=h+'px';
    const L=t.lay={x:r.x,y:r.y,n:2,stop:t.stop};
    if(refit){t.fly=0;if(jump===true||jump===t){L.n=0;t.x=r.x;t.y=r.y;place(t);return;}}
    else{t.saved=null;t.el.classList.remove('min');t.el.style.zIndex=++z;t.fly=2;plcNote(t,r.x,r.y);}
    t.stop.push(spring(t.x,r.x,0,{response:.42,damping:1},(v,done)=>{t.x=v;place(t);drawLinks();if(done){t.fly--;L.n--;}}));
    t.stop.push(spring(t.y,r.y,0,{response:.42,damping:1},(v,done)=>{t.y=v;place(t);drawLinks();if(done){t.fly--;L.n--;t.onFit();fitBoardSoon();saveLayout();}}));});
  if(refit){if(moved){drawLinks();fitBoardSoon();saveLayout();}return;}
  if(mode==='focus'&&front)bringToFront(front);
  requestAnimationFrame(()=>ts.forEach(t=>t.onFit()));
}

