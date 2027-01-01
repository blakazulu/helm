/* ==================== the board ==================== */
const app=$('#app'),surface=$('#surface'),board=$('#board'),svg=$('#links'),ghost=$('#ghost'),strip=$('#strip');
/* The page itself never scrolls (overflow:clip on html, body, the sidebar and the surface; .app is overflow visible,
   so it cannot scroll either). Should one of them still move (a browser quirk, an engine change), it goes straight
   back, and the log names it and what had the focus, at most once every 10 s. */
const ROOT_SCROLLERS=new Set([document.documentElement,document.body,app,surface,$('#side')]);
let rootScrollWarn=0;
const elName=e=>!e||e.nodeType!==1?String(e?.nodeName||e):e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(typeof e.className==='string'&&e.className.trim()?'.'+e.className.trim().split(/\s+/).slice(0,3).join('.'):'');
document.addEventListener('scroll',e=>{const t=e.target===document?document.scrollingElement:e.target;
  if(!ROOT_SCROLLERS.has(t)||!(t.scrollTop||t.scrollLeft))return;
  const at={el:elName(t),top:t.scrollTop,left:t.scrollLeft,focus:elName(document.activeElement)};t.scrollTop=0;t.scrollLeft=0;
  if(Date.now()-rootScrollWarn>10000){rootScrollWarn=Date.now();log.warn('page','the page scrolled itself; put back',at);}},{capture:true,passive:true});
const tiles=[];let z=1,front=null,dragFrom=null;
/* the layout that is on, and its windows in order (part 322) */
/* tree: the places once the user moved a line (part 321), else they are even; now and area: what was laid out last */
const LAY={mode:null,order:[],tree:null,now:null,area:null};
/* a light terminal: the same names, dark enough on white. minimumContrastRatio (termLook) mends what a program picked for a
   dark one */
const TERM_LIGHT={background:'rgba(255,255,255,0)',foreground:'#23242F',cursor:'#0A6CFF',cursorAccent:'#ffffff',selectionBackground:'rgba(10,108,255,.24)',
  scrollbarSliderBackground:'rgba(20,21,42,.3)',scrollbarSliderHoverBackground:'rgba(20,21,42,.48)',scrollbarSliderActiveBackground:'rgba(20,21,42,.6)',overviewRulerBorder:'rgba(0,0,0,0)',
  black:'#1B1C28',red:'#C4262E',green:'#157A33',yellow:'#8A5A00',blue:'#0B5CD6',magenta:'#8430B8',cyan:'#0B6A8F',white:'#D5D6DE',
  brightBlack:'#6E707C',brightRed:'#D93A3A',brightGreen:'#1E8A3E',brightYellow:'#9A6A00',brightBlue:'#2A74E8',brightMagenta:'#9B45CE',brightCyan:'#147FA8',brightWhite:'#FFFFFF'};
const termLook=()=>lookTerm()==='light'?{theme:TERM_LIGHT,minimumContrastRatio:4.5}:{theme:TERM_THEME,minimumContrastRatio:1};
/* the look changed: what draws by itself takes it up (the page's own colors follow by CSS) */
function lookPaint(){
  const l=termLook();for(const t of tiles)if(t.term)Object.assign(t.term.options,l);
  dispatchEvent(new Event('nova-look'));
  log.info('settings','look',{mode:SET.mode,look:SET.look,term:SET.term});
}
const TERM_THEME={background:'rgba(0,0,0,0)',foreground:'#EBEBF5',cursor:'#0A84FF',cursorAccent:'#0b0b14',selectionBackground:'rgba(10,132,255,.35)',
  scrollbarSliderBackground:'rgba(255,255,255,.34)',scrollbarSliderHoverBackground:'rgba(255,255,255,.55)',scrollbarSliderActiveBackground:'rgba(255,255,255,.7)',overviewRulerBorder:'rgba(0,0,0,0)',
  black:'#1C1C1E',red:'#FF453A',green:'#30D158',yellow:'#FFD60A',blue:'#0A84FF',magenta:'#BF5AF2',cyan:'#64D2FF',white:'#EBEBF5',
  brightBlack:'#636366',brightRed:'#FF6961',brightGreen:'#4AE07A',brightYellow:'#FFE14D',brightBlue:'#409CFF',brightMagenta:'#DA8FFF',brightCyan:'#99E6FF',brightWhite:'#FFFFFF'};
/* A path typed into a shell, quoted the way that shell reads it, so no name can run as a command (even
   in an admin shell). Plain names (letters, digits, _ . : \ / -) stay as they are. PowerShell: single
   quotes, a quote (also its curly forms) doubled. cmd: double quotes, and each % outside them behind ^ so
   no %variable% expands. bash, zsh, WSL: single quotes, ' as '\''. fish also escapes \ in single quotes.
   A control character (a newline would press Enter) cannot be typed safely anywhere: null. */
const shellKind=id=>({pwsh:'ps',powershell:'ps',vsps:'ps',cmd:'cmd',vscmd:'cmd',gitbash:'sh',msys2:'sh',cygwin:'sh',wsl:'sh',nu:'nu',login:'sh',zsh:'sh',bash:'sh',fish:'fish'})[shellBase(id)]||(FS.sep==='\\'?'ps':'sh');
function quoteFor(kind,p){
  p=String(p);if(/[\x00-\x1f\x7f]/.test(p)||(kind==='cmd'&&p.includes('"')))return null;
  if(/^[\w.:\\/][\w.:\\/-]*$/.test(p))return p;
  if(kind==='cmd')return '"'+p.replace(/%/g,'"^%"')+'"';
  if(kind==='sh')return "'"+p.replace(/'/g,"'\\''")+"'";
  if(kind==='fish')return "'"+p.replace(/[\\']/g,'\\$&')+"'";
  /* Nushell: single quotes take everything as it is but a single quote; double quotes read \ as an escape */
  if(kind==='nu')return p.includes("'")?'"'+p.replace(/[\\"]/g,'\\$&')+'"':"'"+p+"'";
  return "'"+p.replace(/['\u2018\u2019\u201A\u201B]/g,'$&$&')+"'";
}
/* quoted paths for a terminal window's shell, joined by spaces; null (and a note) when one cannot be typed safely */
function quotePaths(t,paths){const k=shellKind(t?.shellId),out=[];
  for(const p of paths){const q=quoteFor(k,p);if(q==null){toast('This name cannot be typed safely into a shell: '+baseName(p),4000);return null;}out.push(q);}
  return out.join(' ');}
function center(t){return{x:t.x+(t.off||0)+t.el.offsetWidth/2,y:t.y+t.el.offsetHeight/2};}
/* Links: one path per linked window, kept and updated in place (recreating them every move also
   restarted their flow animation). Calls are coalesced to one update per frame. */
const linkPaths=new Map();let linkRaf=0;
function drawLinks(){if(!linkRaf)linkRaf=requestAnimationFrame(()=>{linkRaf=0;drawLinksNow();});}
function drawLinksNow(){
  const seen=new Set();
  for(const t of tiles){if(!t.link||!tiles.includes(t.link)||t.mz||t.link.mz||t.tm&&t.link.tm)continue;seen.add(t);
    const a=center(t.link),b=center(t),mx=(a.x+b.x)/2;
    let p=linkPaths.get(t);
    if(!p){p=document.createElementNS('http://www.w3.org/2000/svg','path');svg.appendChild(p);linkPaths.set(t,p);}
    p.setAttribute('d',`M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`);
    if(p.getAttribute('stroke')!==t.color)p.setAttribute('stroke',t.color);}
  for(const [t,p] of linkPaths)if(!seen.has(t)){p.remove();linkPaths.delete(t);}
  tmPlaceMsg();
}
let saveTimer;function saveLayout(){if(Object.keys(DK.t).length||Object.keys(DK.w).length)dockSave();if(!REAL)return;clearTimeout(saveTimer);saveTimer=setTimeout(()=>{const ts=tiles.filter(t=>(t.kind==='term'||t.kind==='agent')&&!t.tmRole);
  /* the places the user dragged the lines to, by the windows' numbers in this list */
  if(LAY.mode)store.set(LAY_TREE_KEY,LAY.tree?LT.map(LAY.tree,id=>{const i=ts.findIndex(t=>t.wid===id);return i<0?undefined:i;}):null);
  /* Claude windows keep their session, so they reopen with claude --resume */
  store.set('canvas-terminal-layout',ts.map(t=>({cwd:t.cwd,shell:t.shellId,x:Math.round(t.x),y:Math.round(t.y),w:t.w,h:t.h,link:ts.indexOf(t.link),...(LAY.mode?{o:LAY.order.indexOf(t),...(t.float?{f:1}:{})}:{}),...(t.kind==='agent'?{agent:true,sid:SESSION_ID.test(t.sid||'')?t.sid:''}:t.ai?{ai:t.ai,sid:t.sid||''}:{})})));},300);}
/* t.off: the sidebar's spring offset while the board's edge moves (0 at rest) */
const place=t=>{/* a team's group draws itself (TMG, part 324) */if(t.kind==='team'){teamFit();return;}
  t.el.style.transform=`translate(${t.x+(t.off||0)}px,${t.y}px)`;
  /* a window at the board's right or bottom edge keeps its resize zones inside (they would widen the scroll area) */
  if(t.w!=null){const r=t.x+t.w>board.clientWidth-7,b=t.y+t.h>board.clientHeight-7;
    if(r!==t.er){t.er=r;t.el.classList.toggle('er',r);}if(b!==t.eb){t.eb=b;t.el.classList.toggle('eb',b);}}};
/* an agent's window of a team that does not show is never the front window: its group comes instead (ttFront, part 3244) */
function bringToFront(t){if(t.kind==='team'){if(TT)ttFront();else teamRaise();return;}if(t.mz&&ttOf(t)){ttFront();return;}if(front===t&&+t.el.style.zIndex>=z-(layLineEls.length?1:0))return;
  /* the focus leaves the frame of another window or of a team (a mockup, part 3246), so the next click into that frame is seen again (190's blur) */
  const fa=document.activeElement;if(fa?.tagName==='IFRAME'&&fa.closest('section.tile,section.tmg')&&!t.el.contains(fa))fa.blur();
  t.el.style.zIndex=++z;if(front&&front!==t)front.el.classList.remove('front');front=t;t.el.classList.add('front');
  strip.querySelectorAll('.items button').forEach(b=>b.classList.toggle('cur',b._tile===t));
  /* the window in focus moves to the bar's left end (renderStrip puts it first) */
  if(t.kind!=='file'&&t.kind!=='watch'&&STRIP_LEAD!==t&&tiles.includes(t))renderStrip();
  railCur();sideFollow(t);if(t.tm)teamRaise();tmPlaceMsg();layLinesZ();}
function ping(t){t.el.classList.remove('ping');void t.el.offsetWidth;t.el.classList.add('ping');setTimeout(()=>t.el.classList.remove('ping'),720);}
/* the board's height windows are laid out in: above the docked hub (hubReserve, 0 while the hub is not shown) */
const boardH=()=>board.clientHeight-hubReserve();
/* a filled window (green light) covers the board with an 8 px inset and follows its size */
function fillBoard(t){t.x=8;t.y=8;t.w=board.clientWidth-16;t.h=boardH()-16;t.el.style.width=t.w+'px';t.el.style.height=t.h+'px';place(t);}
/* every other window is pulled back onto the board as far as its size allows */
function pullIn(t){t.x=clamp(0,t.x,Math.max(0,board.clientWidth-t.el.offsetWidth));t.y=clamp(0,t.y,Math.max(0,boardH()-t.el.offsetHeight));place(t);}
/* The board scrolls only while a window at rest reaches past its right or bottom edge (bigger than the
   board after a shrink, or unfolded past it); otherwise it does not scroll at all, as before.
   Measured against the board's full size, so its own scrollbars never decide. True when they came or went. */
function boardScroll(){
  const W=board.offsetWidth,H=board.offsetHeight;
  const need=tiles.some(t=>!t.mz&&!t.el.classList.contains('closing')&&!t.el.classList.contains('lift')&&(t.x+t.el.offsetWidth>W+1||t.y+t.el.offsetHeight>H+1));
  boardPad(need);
  if(need===board.classList.contains('scroll'))return false;
  if(!need)board.scrollLeft=board.scrollTop=0;
  board.classList.toggle('scroll',need);return true;
}
/* docked (315): while the board scrolls, room under the lowest window for the dock, so scrolled to the end that
   window's bottom (and its grip) clears the hub; one spacer, moved only from boardScroll */
function boardPad(need){
  let sp=board.querySelector(':scope>.board-pad');const r=need&&hubOn()?hubReserve():0;
  if(!r){if(sp)sp.remove();return;}
  let y=0;for(const t of tiles)if(!t.mz)y=Math.max(y,t.y+t.el.offsetHeight);
  if(!sp){sp=document.createElement('div');sp.className='board-pad';sp.setAttribute('aria-hidden','true');board.appendChild(sp);}
  const top=(y+r-1)+'px';if(sp.style.top!==top)sp.style.top=top;
}
let boardSize='';
function clampAll(){
  const pull=()=>{layRefit(true);for(const t of tiles){if(t.mz)continue;if(t.saved)fillBoard(t);else if(!t.tm&&(!LAY.mode||!layIn(t)))pullIn(t);}teamFit();};
  pull();if(boardScroll())pull();boardSize=board.offsetWidth+'x'+board.offsetHeight;
  for(const t of tiles)if(!t.mz)t.onFit();drawLinks();
  dockPins(true);novaClampAll(true);nsClampAll();
}
/* after a window changed size or place: scrollbars on or off, and filled windows follow the new board size */
let fitRaf=0;
function fitBoardSoon(){if(!fitRaf)fitRaf=requestAnimationFrame(()=>{fitRaf=0;if(!boardScroll())return;
  for(const t of tiles)if(t.saved&&!t.mz){fillBoard(t);t.onFit();}drawLinks();});}
/* a board point under the mouse, in board coordinates (scrolled in); onBar when it is on the board's scrollbars */
function boardPoint(e){const r=board.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  return{x:x+board.scrollLeft,y:y+board.scrollTop,onBar:board.classList.contains('scroll')&&(x>=board.clientWidth||y>=board.clientHeight)};}
function nearestTile(x,y){let best=null,d=1e9;for(const t of tiles){if(t.mz||t.kind==='file'||t.kind==='dock'||t.kind==='watch'||t.kind==='preview')continue;const c=center(t),dd=Math.hypot(c.x-x,c.y-y);if(dd<d){d=dd;best=t;}}return best;}

/* ---- resize label, fold, minimize ---- */
const RZ_DIRS=['n','s','w','e','nw','ne','sw','se'];
/* the size label next to the pointer while a window is resized (rzLabel(null) fades it out). Measured only when the
   number of characters changes; placed below right of the pointer, or above / left of it near the screen's edges */
let RZL=null;
function rzLabel(t,e){
  if(!t){RZL?.el.classList.remove('on');return;}
  if(!RZL){const el=document.createElement('div');el.className='rzl';el.setAttribute('aria-hidden','true');document.body.appendChild(el);RZL={el,txt:'',n:0,w:0,h:0};}
  const txt=Math.round(t.w)+' \u00d7 '+Math.round(t.h);
  if(txt!==RZL.txt){RZL.txt=txt;RZL.el.textContent=txt;if(txt.length!==RZL.n){RZL.n=txt.length;RZL.w=RZL.el.offsetWidth;RZL.h=RZL.el.offsetHeight;}}
  let x=e.clientX+16,y=e.clientY+18;
  if(x+RZL.w>innerWidth-6)x=e.clientX-RZL.w-12;if(y+RZL.h>innerHeight-6)y=e.clientY-RZL.h-12;
  RZL.el.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px)`;RZL.el.classList.add('on');
}
/* fold: the window down to its title bar and back (Ctrl+Shift+H, the bar's menu; the orange light minimizes now) */
/* a window of a team with several builders folds with its group */
function fold(t){if(ttOf(t)){ttMode('fold');return;}const el=t.el;el.classList.toggle('min');requestAnimationFrame(()=>{drawLinks();if(!el.classList.contains('min'))t.onFit();});fitBoardSoon();if(t.kind==='dock')requestAnimationFrame(mxSync);}
/* out of sight: folded or minimized */
const away=t=>!!t.mz||t.el.classList.contains('min');
/* Minimize to the bar: the window shrinks into its button (a file window into Files) and is then not drawn at all
   (display none; a terminal gives its WebGL renderer back, its shell, buffer and output go on). Its button shows it
   is down there; a click on it (or anything that shows the window: Needs you, the window keys) brings it back to
   the same place and size. Links to it hide, arrange leaves it where it is. A click animates: 280 ms on the strong
   ease-in-out, scaled about the one point that maps the window onto the button's box, so it lands exactly on the
   button (and comes back out of it); one turned around half way reverses from where it is. Keys are instant;
   reduced motion only fades. Watch windows have no button in the bar, so their orange light still folds. */
const MZ_MS=280,MZ_EASE='cubic-bezier(.77,0,.175,1)';
const canMin=t=>t.kind!=='watch';
function mzButton(t){
  /* the orchestrator's of a team with several builders: its button in the group's bar (part 3244) */
  if(t.tm)return ttOrch(t);
  if(strip.hidden)return null;
  const b=t.kind==='file'?$('#files-btn'):[...strip.querySelectorAll('.items button')].find(x=>x._tile===t);
  if(b&&b.offsetParent)return b;
  /* docked, a button the wing had no room for is behind "+N" (315): the window goes down into that */
  return b&&b._over&&HUB.over&&!HUB.over.hidden?HUB.over:null;
}
function mzMark(t){const b=[...strip.querySelectorAll('.items button')].find(x=>x._tile===t);b?.classList.toggle('mz',!!t.mz);}
/* the way down (or, reversed, back up): from the window as it is to its button's box */
function mzAnim(t,up){
  const el=t.el,b=mzButton(t),cur=`translate(${t.x+(t.off||0)}px,${t.y}px)`,o={fill:'forwards',direction:up?'reverse':'normal'};let a;
  if(!b||RM.matches){el.style.transformOrigin='';a=el.animate([{opacity:1},{opacity:0}],{...o,duration:160,easing:'ease-out'});}
  else{const r=b.getBoundingClientRect(),tr=el.getBoundingClientRect(),sx=Math.min(.9,r.width/Math.max(1,tr.width)),sy=Math.min(.9,r.height/Math.max(1,tr.height));
    el.style.transformOrigin=`${(r.left-tr.left)/(1-sx)}px ${(r.top-tr.top)/(1-sy)}px`;
    a=el.animate([{transform:cur+' scale(1)',opacity:1},{transform:cur+` scale(${sx},${sy})`,opacity:0}],{...o,duration:MZ_MS,easing:MZ_EASE});}
  el.style.pointerEvents='none';t.mzA=a;return a;
}
function mzClean(t){const el=t.el;if(t.mzA){t.mzA.onfinish=null;t.mzA.cancel();t.mzA=null;}el.style.transformOrigin='';el.style.pointerEvents='';}
function minimize(t,instant){
  if(t.mz||!canMin(t)||!tiles.includes(t)||t.el.classList.contains('closing'))return;
  /* one of a team's windows: the team goes as one (part 324) */
  const g=t.tm&&teamOn();if(g&&!g.swap&&(g.mode==='open'||g.mode==='fill')){teamMode('min');return;}
  const el=t.el;t.stop.forEach(s=>s());t.stop=[];plcStop(t);t.mz=true;el.classList.add('mzd');mzMark(t);
  if(el.contains(document.activeElement))document.activeElement.blur();
  if(front===t){el.classList.remove('front');front=null;
    /* a member that hides while its group stays open: only another one of the group takes the front. Any other window would rise
       over the group, and over the text that shows there now */
    const own=g&&(g.mode==='open'||g.mode==='fill'),nx=tiles.filter(x=>!x.mz&&(!own||x.tm)&&x.kind!=='watch'&&!x.el.classList.contains('closing')).sort((a,b)=>(+b.el.style.zIndex||0)-(+a.el.style.zIndex||0))[0];
    if(nx)bringToFront(nx);else{strip.querySelectorAll('.items button').forEach(b=>b.classList.remove('cur'));railCur();}}
  drawLinks();layRefitSoon();
  const done=()=>{if(!t.mz)return;mzClean(t);
    /* the WebGL renderer goes (a context and its memory back); the DOM renderer that takes over draws nothing while hidden */
    if(t.gpu){try{t.gpu.dispose();}catch{}t.gpu=null;t.gpuMz=true;}
    el.classList.add('mz');fitBoardSoon();if(t.kind==='dock')mxSync();ckTimerSync();};
  const run=t.mzA;
  /* on its way back up: turn around from where it is */
  if(run&&!instant){run.reverse();run.onfinish=done;return;}
  mzClean(t);
  if(instant){done();return;}
  mzAnim(t,false).onfinish=done;
}
function restore(t,instant){
  if(!t.mz)return;
  /* a team's: the whole group comes back, and a member that is hidden is looked at (part 324) */
  const g=t.tm&&teamOn();if(g&&!g.swap){if(g.mode==='min'||g.mode==='fold')teamMode('open');if(t.mz)g.agents?ttLook(t):teamLook(t.tm);return;}
  /* it may draw all of it again (aiEdge) */
  const el=t.el;t.mz=false;t.drawnAt=Date.now();mzMark(t);
  const run=t.mzA;
  /* still on its way down: turn around from where it is */
  if(run&&!instant){run.reverse();run.onfinish=()=>mzClean(t);drawLinks();layRefitSoon();return;}
  mzClean(t);el.classList.remove('mz');
  if(t.saved)fillBoard(t);else if(!t.tm)pullIn(t);
  layRefit(t);
  if(t.gpuMz){t.gpuMz=false;useGpu(t);}
  t.onFit();
  if(!instant)mzAnim(t,true).onfinish=()=>mzClean(t);
  drawLinks();fitBoardSoon();if(t.kind==='dock')mxSync();
}
