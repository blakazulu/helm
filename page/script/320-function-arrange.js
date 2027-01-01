/* the user's layout of every window stays on (part 322); one of a few windows (only) ends it. refit and jump: Nova fits
   the windows of the layout that is on (layRefit) */
function arrange(mode,only,{refit=false,jump=false}={}){
  /* the user picking a layout takes its windows into it again, also one taken out by hand */
  if(!refit)for(const t of only||layTiles())t.float=false;
  /* a team that is folded or fills the board opens again, as the windows do below; those it had sent to the bar come back first */
  if(!refit&&!only&&['fold','fill'].includes(teamOn()?.mode))teamMode('open');
  const ts=(only||layTiles()).filter(layIn),spots=refit?LAY.order.filter(laySlot):ts;if(!spots.length)return;
  /* laid out for the board without scrollbars: they go away once the windows settle */
  if(!refit){board.scrollLeft=board.scrollTop=0;board.classList.remove('scroll');}
  if(mode==='focus'&&!refit){const f=front?.tm||!front&&TT&&ttUp()?TMG:front;if(f)ts.sort((a,b)=>(a===f?-1:b===f?1:0));}
  if(!refit){if(only)layEnd();else laySet(mode,ts);}
  const W=refit?layWide():board.clientWidth,H=refit?board.offsetHeight:board.clientHeight,m=12,g=10,n=spots.length;
  const bottomFree=hubOn()?hubReserve()+m:m;
  const AX=m,AY=m,AW=W-2*m,AH=Math.max(200,H-m-bottomFree);let rects;
  if(mode==='cascade'){const w=AW*.62,h=AH*.62,step=Math.min(36,(AH-h)/Math.max(1,n-1));rects=ts.map((_,i)=>({x:AX+i*step*1.2,y:AY+i*step,w,h}));}
  else{
    /* a tree of places (part 321): even ones, or those the user dragged the lines to. One the user moved keeps its spot in it */
    const area={x:AX,y:AY,w:AW,h:AH},tree=refit&&LAY.tree&&layFit(spots,area,g)||layEven(mode,spots.map(t=>t.wid),area,g),here=new Set(spots.map(t=>t.wid));
    const{slots}=LT.rects(tree,area,id=>here.has(id),g);rects=ts.map(t=>slots[t.wid]);
    if(refit||!only){LAY.now=tree;LAY.area=area;}
  }
  let moved=false;
  ts.forEach((t,i)=>{const r=rects[i],w=Math.max(t===TMG?LT.TEAMW:300,Math.round(r.w)),h=Math.max(t===TMG?LT.TEAMH:170,Math.round(r.h));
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
    else{t.saved=null;t.el.classList.remove('min');if(t===TMG)teamRaise();else t.el.style.zIndex=++z;t.fly=2;plcNote(t,r.x,r.y);}
    t.stop.push(spring(t.x,r.x,0,{response:.42,damping:1},(v,done)=>{t.x=v;place(t);drawLinks();if(done){t.fly--;L.n--;}}));
    t.stop.push(spring(t.y,r.y,0,{response:.42,damping:1},(v,done)=>{t.y=v;place(t);drawLinks();if(done){t.fly--;L.n--;t.onFit();fitBoardSoon();saveLayout();}}));});
  if(refit){if(moved){drawLinks();fitBoardSoon();saveLayout();}return;}
  if(mode==='focus'&&front)bringToFront(front);
  layLines();
  requestAnimationFrame(()=>ts.forEach(t=>t.onFit()));
}

