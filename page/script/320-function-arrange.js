function arrange(mode,only){
  const ts=(only||tiles).filter(t=>tiles.includes(t)&&!t.mz&&!t.el.classList.contains('closing')&&t.kind!=='watch'&&!t.corner);if(!ts.length)return;
  /* laid out for the board without scrollbars: they go away once the windows settle */
  board.scrollLeft=board.scrollTop=0;board.classList.remove('scroll');
  if(mode==='focus'&&front)ts.sort((a,b)=>(a===front?-1:b===front?1:0));
  const W=board.clientWidth,H=board.clientHeight,m=12,g=10,n=ts.length;
  const sr=strip.hidden||hubOn()?null:stripRect(),bottomFree=hubOn()?hubReserve()+m:sr&&sr.y>H*.6?H-sr.y+8:m;
  const AX=m,AY=m,AW=W-2*m,AH=Math.max(200,H-m-bottomFree);let rects;
  if(mode==='cols')rects=ts.map((_,i)=>{const w=(AW-(n-1)*g)/n;return{x:AX+i*(w+g),y:AY,w,h:AH};});
  else if(mode==='rows')rects=ts.map((_,i)=>{const h=(AH-(n-1)*g)/n;return{x:AX,y:AY+i*(h+g),w:AW,h};});
  else if(mode==='cascade'){const w=AW*.62,h=AH*.62,step=Math.min(36,(AH-h)/Math.max(1,n-1));rects=ts.map((_,i)=>({x:AX+i*step*1.2,y:AY+i*step,w,h}));}
  else if(mode==='focus'){const mw=n>1?AW*.62:AW;rects=ts.map((_,i)=>{if(!i)return{x:AX,y:AY,w:mw,h:AH};const k=n-1,h=(AH-(k-1)*g)/k;return{x:AX+mw+g,y:AY+(i-1)*(h+g),w:AW-mw-g,h};});}
  else{const cols=clamp(1,Math.round(Math.sqrt(n*AW/AH/1.3)),n),rows=Math.ceil(n/cols),w=(AW-(cols-1)*g)/cols,h=(AH-(rows-1)*g)/rows;
    rects=ts.map((_,i)=>({x:AX+(i%cols)*(w+g),y:AY+Math.floor(i/cols)*(h+g),w,h}));}
  ts.forEach((t,i)=>{const r=rects[i];t.stop.forEach(s=>s());t.stop=[];t.saved=null;t.el.classList.remove('min');
    t.w=Math.max(300,Math.round(r.w));t.h=Math.max(170,Math.round(r.h));t.el.style.width=t.w+'px';t.el.style.height=t.h+'px';t.el.style.zIndex=++z;
    t.fly=2;plcNote(t,r.x,r.y);
    t.stop.push(spring(t.x,r.x,0,{response:.42,damping:1},(v,done)=>{t.x=v;place(t);drawLinks();if(done)t.fly--;}));
    t.stop.push(spring(t.y,r.y,0,{response:.42,damping:1},(v,done)=>{t.y=v;place(t);drawLinks();if(done){t.fly--;t.onFit();fitBoardSoon();saveLayout();}}));});
  if(mode==='focus'&&front)bringToFront(front);
  requestAnimationFrame(()=>ts.forEach(t=>t.onFit()));
}

