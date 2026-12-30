/* behind: it does not come to the front, as a team's agent that opens while the user works elsewhere */
function makeWindow({kind,title,sub,color,x,y,w,h,link=null,behind=false}){
  const t={wid:'w'+(++tileIds),kind,x,y,w,h,link,color,stop:[],state:'idle',onFit:()=>{},onClose:()=>{}};
  const el=document.createElement('section');t.el=el;el.className='tile k-'+kind;el.style.setProperty('--c',color);
  el.style.width=w+'px';el.style.height=h+'px';el.setAttribute('aria-label',title);
  el.innerHTML=`<div class="bar"><div class="lights"><button class="l-close" aria-label="Close">×</button><button class="l-min" aria-label="Fold">−</button><button class="l-max" aria-label="Fill board">+</button></div><b></b><span class="path"><bdi></bdi></span><span class="state"></span></div><div class="body"></div><div class="grip" aria-hidden="true"></div>${RZ_DIRS.map(d=>`<span class="wrz" data-d="${d}" aria-hidden="true"></span>`).join('')}`;
  el.querySelector('.bar b').textContent=title;el.querySelector('.path bdi').textContent=sub;el.querySelector('.path').dataset.tip=sub;
  t.body=el.querySelector('.body');
  board.appendChild(el);tiles.push(t);
  const maxX=()=>Math.max(0,board.clientWidth-el.offsetWidth),maxY=()=>Math.max(0,boardH()-el.offsetHeight);
  /* a new window lands in the part of the board you can see (scrolled in, when the board scrolls) */
  const sx=board.scrollLeft,sy=board.scrollTop;t.x=clamp(sx,t.x,sx+maxX());t.y=clamp(sy,t.y,sy+maxY());place(t);if(!behind)bringToFront(t);
  el.addEventListener('pointerdown',()=>bringToFront(t),true);
  el.querySelector('.l-close').addEventListener('click',e=>{e.stopPropagation();requestClose(t);});
  /* the orange light minimizes to the bar; a watch window has no button there, so it still folds */
  const lm=el.querySelector('.l-min');if(canMin(t)){lm.setAttribute('aria-label','Minimize');}
  /* the lights say what they do and the keys that do it (kept current by hkApply) */
  for(const [b,id,tl] of [[el.querySelector('.l-close'),'win.close','Close'],[lm,canMin(t)?'win.minimize':'win.fold',canMin(t)?'Minimize':'Fold'],[el.querySelector('.l-max'),'win.max','Fill the board']]){
    b.dataset.key=id;b.dataset.tl=tl;hkHint(b);}
  lm.addEventListener('click',e=>{e.stopPropagation();if(canMin(t))minimize(t);else fold(t);});
  el.querySelector('.l-max').addEventListener('click',e=>{e.stopPropagation();
    /* a double-click on the bar also ends a tiny move whose settle spring would put the window back */
    t.stop.forEach(s=>s());t.stop=[];plcStop(t);el.classList.remove('min');
    if(t.saved){Object.assign(t,t.saved);t.saved=null;el.style.width=t.w+'px';el.style.height=t.h+'px';pullIn(t);}
    else{t.saved={x:t.x,y:t.y,w:t.w,h:t.h};board.scrollLeft=board.scrollTop=0;fillBoard(t);}
    plcNote(t);requestAnimationFrame(()=>{t.onFit();drawLinks();});fitBoardSoon();saveLayout();layRefitSoon();});
  /* move: 1:1 with the grab offset, rubber-banded edges, then momentum + spring on release */
  const bar=el.querySelector('.bar');
  bar.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('.lights,.tprob'))return;if(t.tm&&!t.saved){teamDrag(e);return;}
    t.stop.forEach(s=>s());t.stop=[];plcStop(t);try{bar.setPointerCapture(e.pointerId);}catch{}el.classList.add('lift');
    let ox=e.clientX-t.x,oy=e.clientY-t.y;const hist=[];
    /* on a scrolling board a window may go anywhere in what can be scrolled to */
    const scr=board.classList.contains('scroll'),bw=board.scrollWidth,bh=board.scrollHeight;
    const maxX=()=>Math.max(0,(scr?Math.max(bw,board.clientWidth):board.clientWidth)-el.offsetWidth),maxY=()=>Math.max(0,(scr?Math.max(bh,boardH()):boardH())-el.offsetHeight);
    /* a real move (not the presses of a double-click) unfills a filled window, like Windows does */
    const px=e.clientX,py=e.clientY,gx=boardPoint(e).x-t.x;let moved=false,aim=null;
    const mv=ev=>{
      /* in a layout that is on, where it is dropped decides (part 3221). A filled one takes its own size again under the pointer */
      if(!aim&&LAY.mode&&LAY.now&&laySlot(t)){if(Math.hypot(ev.clientX-px,ev.clientY-py)<=5)return;
        if(t.saved){const s=t.saved;t.saved=null;ox=px-(t.x+gx*(1-s.w/el.offsetWidth));t.w=s.w;t.h=s.h;el.style.width=s.w+'px';el.style.height=s.h+'px';}
        aim=layAim(t);addEventListener('keydown',esc,true);addEventListener('pointerup',gone,true);}
      moved||=ev.clientX!==px||ev.clientY!==py;if(t.saved&&Math.hypot(ev.clientX-px,ev.clientY-py)>3)t.saved=null;
      let nx=ev.clientX-ox,ny=ev.clientY-oy;const mx=maxX(),my=maxY();
      if(nx<0)nx=-rubber(-nx,board.clientWidth);else if(nx>mx)nx=mx+rubber(nx-mx,board.clientWidth);
      if(ny<0)ny=-rubber(-ny,board.clientHeight);else if(ny>my)ny=my+rubber(ny-my,board.clientHeight);
      t.x=nx;t.y=ny;place(t);drawLinks();aim?.at(ev);hist.push({x:ev.clientX,y:ev.clientY,t:performance.now()});if(hist.length>6)hist.shift();};
    /* the window closed in the hand: its bar hears no release */
    const gone=()=>{if(!bar.isConnected)up({type:'pointercancel'});};
    /* keys: lay.cancel */
    const esc=ev=>{if(!bar.isConnected){gone();return;}if(ev.key!=='Escape')return;ev.preventDefault();ev.stopImmediatePropagation();up({type:'pointercancel'});};
    const up=ev=>{removeEventListener('keydown',esc,true);removeEventListener('pointerup',gone,true);el.classList.remove('lift');bar.removeEventListener('pointermove',mv);bar.removeEventListener('pointerup',up);bar.removeEventListener('pointercancel',up);
      if(aim?.drop(ev.type!=='pointercancel'))return;
      /* only pressed: it goes on to its spot */
      if(!aim&&LAY.mode&&layIn(t)){layRefitSoon();return;}
      let vx=0,vy=0;const now=performance.now(),r=hist.filter(h=>now-h.t<100);
      /* in a layout it stays exactly where it was let go */
      if(!aim&&r.length>1){const a=r[0],b=r[r.length-1],dt=Math.max(.001,(b.t-a.t)/1000);vx=(b.x-a.x)/dt;vy=(b.y-a.y)/dt;}
      const opt={response:.45,damping:Math.hypot(vx,vy)>400?.8:1};
      const tx=clamp(0,t.x+project(vx),maxX()),ty=clamp(0,t.y+project(vy),maxY());
      if(moved){t.fly=2;plcNote(t,tx,ty);}
      t.stop.push(spring(t.x,tx,vx,opt,(v,done)=>{t.x=v;place(t);drawLinks();if(done){t.fly--;saveLayout();fitBoardSoon();}}));
      t.stop.push(spring(t.y,ty,vy,opt,(v,done)=>{t.y=v;place(t);drawLinks();if(done){t.fly--;saveLayout();fitBoardSoon();}}));layRefitSoon();};
    bar.addEventListener('pointermove',mv);bar.addEventListener('pointerup',up);bar.addEventListener('pointercancel',up);});
  /* the window of an agent of a team with several builders fills the team, as the team's own bar does: filled by itself it would cover the way back */
  /* keys: win.fill */
  bar.addEventListener('dblclick',e=>{if(e.target.closest('.lights,.tprob'))return;if(el.classList.contains('ttw'))ttMode('fill');else el.querySelector('.l-max').click();});
  /* resize from any edge or corner (the grip is the bottom-right one): 1:1 with the pointer, clamped as the grip
     always was (300 x 170 at least, the right and bottom edges no further than the board unless already past it);
     the left and top edges move the window, so the opposite edges stay put. The terminal refits in the pointer event itself (one per frame), not in a later frame: xterm repaints in the
     next animation frame after a refit, so a refit made inside a frame showed a cleared canvas for one frame. */
  const resize=(h,d)=>h.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();try{h.setPointerCapture(e.pointerId);}catch{}
    t.stop.forEach(s=>s());t.stop=[];plcStop(t);
    const sx=e.clientX,sy=e.clientY,x0=t.x,y0=t.y,sw=el.offsetWidth,sh=el.offsetHeight,R=x0+sw,B=y0+sh,W=d.includes('w'),E=d.includes('e'),N=d[0]==='n',S=d[0]==='s';let raf=0,moved=false;
    t.w=sw;t.h=sh;rzLabel(t,e);
    /* in a layout only this window changes (the handle between two sizes both, part 3221) */
    const mv=ev=>{t.saved=null;moved=true;if(LAY.mode&&layIn(t))layOut(t);const dx=ev.clientX-sx,dy=ev.clientY-sy;
      if(E)t.w=clamp(300,sw+dx,Math.max(board.clientWidth-t.x,sw));
      if(W){t.x=clamp(Math.min(0,x0),x0+dx,R-300);t.w=R-t.x;}
      if(S)t.h=clamp(170,sh+dy,Math.max(boardH()-t.y,sh));
      if(N){t.y=clamp(Math.min(0,y0),y0+dy,B-170);t.h=B-t.y;}
      el.style.width=t.w+'px';el.style.height=t.h+'px';place(t);drawLinks();rzLabel(t,ev);t.onFit();};
    const up=()=>{h.removeEventListener('pointermove',mv);h.removeEventListener('pointerup',up);h.removeEventListener('pointercancel',up);rzLabel(null);
      if(moved)plcNote(t,t.x,t.y);t.onFit();fitBoardSoon();saveLayout();layRefitSoon();if(t.corner)dockPins();};
    h.addEventListener('pointermove',mv);h.addEventListener('pointerup',up);h.addEventListener('pointercancel',up);});
  resize(el.querySelector('.grip'),'se');for(const z of el.querySelectorAll('.wrz'))resize(z,z.dataset.d);
  requestAnimationFrame(drawLinks);fitBoardSoon();layRefitSoon();
  return t;
}
/* GPU drawing for terminals (xterm WebGL), far cheaper for heavy output. Browsers cap WebGL contexts,
   so at most 12 terminals use it; a lost context or any failure falls back to the normal renderer. */
function useGpu(t){
  if(!window.WebglAddon||tiles.filter(x=>x.gpu).length>=12)return;
  try{const gl=new WebglAddon.WebglAddon();gl.onContextLoss(()=>{try{gl.dispose();}catch{}t.gpu=null;});t.term.loadAddon(gl);t.gpu=gl;gpuNoDefaultBoxes(gl);}catch{t.gpu=null;}
}
/* xterm's WebGL renderer (addon-webgl 0.19) draws a box for every run of cells whose background word is not zero,
   and that word also holds flags: dim, italic, a link, a curly underline. A run with the default background is then
   painted in the theme background at full opacity, and Nova's is transparent, so it came out as a black box (Claude
   Code's dim prompt placeholder and status rows, its /rc link). The canvas is already cleared to the theme
   background, so such a run needs no box at all: it gets an empty one. Explicit backgrounds, inverse video and the
   selection keep their boxes. Patched once on the renderer's prototype; a missing hook leaves xterm as it is. */
function gpuNoDefaultBoxes(gl){
  if(gpuNoDefaultBoxes.on)return;
  const r=gl._renderer?._rectangleRenderer?.value,p=r&&Object.getPrototypeOf(r),up=p?._updateRectangle;
  if(typeof up!=='function'){gpuNoDefaultBoxes.on=true;log.warn('term','WebGL default-background fix not applied: renderer shape changed');return;}
  gpuNoDefaultBoxes.on=true;
  /* fg bit 0x4000000 = inverse; bg & 0x3000000 = color mode (0 = default) */
  p._updateRectangle=function(v,o,fg,bg,x0,x1,y){return up.call(this,v,o,fg,bg,x0,(fg&0x4000000)||(bg&0x3000000)?x1:x0,y);};
}
/* state changes touch only the window's dot and its button in the bar; going quiet refreshes git for its project */
function setState(t,s){if(t.state==='dead'||t.state===s)return;const prev=t.state;t.state=s;t.el.querySelector('.bar .state').className='state '+s;stripState(t);
  if(prev==='busy'&&s==='idle'&&t.cwd)refreshSoon(t.cwd);
  /* the cockpit reads the screen once per edge (never per output chunk) */
  ckEdge(t,prev,s);
  /* Nova AI's command block reads a command's output on its terminal's edges (part 7699) */
  cmEdge(t,prev,s);}
function stripState(t){
  const b=[...strip.querySelectorAll('.items button')].find(x=>x._tile===t);if(!b)return renderStrip();
  stripHint(b,t);ckDot(t);ckSum();
}
/* a bar button's tooltip: what the window is, then the keys of Window 1 to 9 that show it (the first nine in the bar's order) */
function stripHint(b,t,order=hkOrder()){
  const i=order.indexOf(t)+1;b.dataset.tl=stripTitle(t);
  if(i>=1&&i<=9){b.dataset.key='win.jump';b.dataset.keyN=i;hkHint(b);}
  else{delete b.dataset.key;delete b.dataset.keyN;b.dataset.tip=b.dataset.tl;}
}
const stripTitle=t=>t.kind==='agent'?'':t.ai?aiOf(t.ai).s+' in '+t.cwd+'. Right-click for more.':t.kind==='preview'?t.label+' ('+(t.pv?.mock?'mockups':svHostPort(t.pv?.url||'')||'no server')+'). Right-click for more.':t.kind==='dock'?t.label+' (Control center window). Right-click for more.':'Terminal in '+t.cwd+': '+(t.state==='busy'?'working':t.state==='dead'?'ended':'idle')+'. Right-click for more.';
/* the windows closed in this run, newest first (REOPEN_MAX): kind, folder, file, session id, preview and rect. Memory
   only, never store and never the log; Nova AI's reopen takes them (novaMapReopen). Never a helper's or a team's window: it
   would come back as the user's own, and start without asking (agFree) */
const REOPEN=[],REOPEN_MAX=10;
function reopenNote(t){
  if(t.tmRole||!['term','agent','file','preview'].includes(t.kind))return;
  const e={kind:t.kind,x:t.x,y:t.y,w:t.w,h:t.h};
  if(t.kind==='term'){e.cwd=t.cwd;e.shell=t.shellId;if(t.ai){e.ai=t.ai;e.sid=t.sid;}}
  else if(t.kind==='agent'){e.cwd=t.cwd;if(plcOk(t.sid))e.sid=t.sid;}
  else if(t.kind==='file')e.path=t.path;
  else{if(!t.pv)return;e.pv={k:t.pv.k,url:t.pv.url,top:t.pv.top};if(t.pv.mock&&t.pv.mockDir)e.pv.mock=t.pv.mockDir;}
  REOPEN.unshift(e);REOPEN.length=Math.min(REOPEN.length,REOPEN_MAX);
}
/* nova: Nova AI closes it (round 54 A, novaClose: its rect is read now, its dots fly into her, the close never waits);
   a press Nova AI makes through use_app (NOVA.pressing) counts as hers */
function closeTile(t,nova){
  /* Nova AI's reopen (nova_tool reopen): what it takes to bring it back, in memory only */
  if(!t.el.classList.contains('closing'))reopenNote(t);
  if(nova||NOVA.pressing)novaClose(t);
  t.stop.forEach(s=>s());if(t.mzA){t.mzA.onfinish=null;t.mzA.cancel();t.mzA=null;}t.onClose();t.el.classList.add('closing');tmGone(t);cxaGone(t);layRefitSoon();
  if(t.aid&&IN_TAURI)desktop?.nova?.agentsForget?.(t.aid).catch(()=>{});if(CK.hc===t)ckCardHide(true);
  setTimeout(()=>{t.el.remove();qsbForget(t.el);const i=tiles.indexOf(t);if(i>=0)tiles.splice(i,1);tiles.forEach(o=>{if(o.link===t)o.link=t.link;});if(front===t)front=null;drawLinks();fitBoardSoon();renderStrip();saveLayout();ckPaint();ckTickSync();dgGone(t);tkGone(t);},190);
}
let ckIds=0;
/* a new window (terminal, Claude, text file) opens at 800 x 600 board px; on a smaller board it takes the board's
   size (never under the 300 x 170 minimum). makeWindow then keeps it inside the board as before. */
/* new windows (board px, never bigger than the board): terminals and Claude windows 1024 x 768, files 1280 x 1024 (the user's sizes) */
const WSIZE={w:1024,h:768,fw:1280,fh:1024};
function newSize(file){return{w:Math.round(clamp(300,file?WSIZE.fw:WSIZE.w,board.clientWidth)),h:Math.round(clamp(170,file?WSIZE.fh:WSIZE.h,boardH()))};}
/* A problem while a terminal runs (Rust could not read, write or resize it): an amber Problem badge in the window's
   title bar (round 12, mockups/round12-terminal-notice.html, variant 2 "Badge"). A click opens what happened, the raw
   error, Copy and Dismiss; it stays until dismissed. Never written into the terminal: ConPTY owns that screen and its
   next repaint would erase or garble a line Nova put there. The message itself is logged where it arrives. */
const TP_IC='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2 14.3 13.2H1.7z"/><path d="M8 6.4v3.1"/><circle cx="8" cy="11.5" r=".4" fill="currentColor"/></svg>';
function tpText(msg){
  const m=String(msg).match(/^could not (read|write to|resize) the terminal:\s*(.*)$/i),v=m?m[1].toLowerCase():'';
  const head=v==='resize'?'Nova could not resize this terminal':v==='write to'?'Nova could not send keys to this terminal':v==='read'?'Nova could not read this terminal':'A problem in this terminal';
  const body=v==='resize'?'The shell is still running, and what you type still reaches it. The window may show the wrong number of columns until the next resize.'
    :v==='write to'?'The shell is still running, but what you typed just now may not have reached it.'
    :v==='read'?'Nova could not read what the shell printed, so some output may be missing from this window.'
    :'The shell is still running.';
  return{head,body};}
function termProblem(t,msg){
  if(!t.el.isConnected)return;
  (t.probs??=[]).push(String(msg));
  let w=t.el.querySelector('.tprob');
  if(!w){w=document.createElement('span');w.className='tprob';
    w.innerHTML=`<button class="tp-badge" aria-haspopup="dialog" aria-expanded="false">${TP_IC}<span></span></button>`;
    const anchor=t.el.querySelector('.bar .adm')||t.el.querySelector('.bar .sh')||t.el.querySelector('.bar b');anchor.after(w);
    w.querySelector('.tp-badge').addEventListener('click',e=>{e.stopPropagation();tpToggle(t);});}
  const n=t.probs.length;w.querySelector('.tp-badge span').textContent=n>1?n+' problems':'Problem';
  w.querySelector('.tp-badge').dataset.tip=tpText(t.probs[n-1]).head;
  if(w.querySelector('.tp-pop'))tpToggle(t,true);
}
function tpToggle(t,reopen){
  const w=t.el.querySelector('.tprob');if(!w)return;
  const b=w.querySelector('.tp-badge'),old=w.querySelector('.tp-pop');
  if(old){old.remove();b.setAttribute('aria-expanded','false');document.removeEventListener('pointerdown',t.tpOut,true);document.removeEventListener('keydown',t.tpKey,true);if(!reopen)return;}
  const last=t.probs[t.probs.length-1],{head,body}=tpText(last),more=t.probs.length>1?`<p class="tp-more">${t.probs.length-1} earlier in this window.</p>`:'';
  const pop=document.createElement('div');pop.className='tp-pop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',head);
  pop.innerHTML=`<h4>${esc(head)}</h4><p>${esc(body)}</p><code>${esc(last)}</code>${more}<div class="tp-row"><button class="tp-btn" data-tp="copy">Copy</button><button class="tp-btn pri" data-tp="dismiss">Dismiss</button></div>`;
  pop.addEventListener('click',e=>{const a=e.target.closest('[data-tp]')?.dataset.tp;if(!a)return;e.stopPropagation();
    if(a==='copy')navigator.clipboard?.writeText(t.probs.join('\n')).then(()=>toast('Copied')).catch(()=>toast('Copy was blocked'));
    else tpDismiss(t);});
  w.appendChild(pop);b.setAttribute('aria-expanded','true');
  t.tpOut=e=>{if(!w.contains(e.target))tpToggle(t);};
  /* keys: app.escape */
  t.tpKey=e=>{if(e.key==='Escape'){e.stopPropagation();tpToggle(t);b.focus();}};
  document.addEventListener('pointerdown',t.tpOut,true);document.addEventListener('keydown',t.tpKey,true);
  if(!reopen)pop.querySelector('[data-tp=dismiss]').focus({preventScroll:true});
}
function tpDismiss(t){const w=t.el.querySelector('.tprob');if(!w)return;
  document.removeEventListener('pointerdown',t.tpOut,true);document.removeEventListener('keydown',t.tpKey,true);
  w.remove();t.probs=[];t.term?.focus();}
/* Claude Code in a long conversation: closing a list under its prompt (/, @) leaves the rows it scrolled up as blank
   space under the input box, until it redraws. True when the screen (rows, top to bottom) shows that: at least GAP_ROWS
   blank rows at the end, and above them Claude's input box (a rule, the ❯ line, a rule) followed only by indented
   footer lines, so a shell's prompt after Claude has left never matches. */
const GAP_ROWS=4,GAP_WAIT=700,GAP_COOL=5000;
function claudeGap(rows){
  let last=rows.length-1;while(last>=0&&!rows[last].trim())last--;
  if(rows.length-1-last<GAP_ROWS)return false;
  let p=last;while(p>0&&!(/^❯/.test(rows[p])&&/^─{10}/.test(rows[p-1])))p--;
  if(p<=0)return false;
  let b=p+1;while(b<=last&&!/^─{10}/.test(rows[b]))b++;
  return b<=last&&rows.slice(b+1,last+1).every(r=>!r.trim()||/^\s/.test(r));}
