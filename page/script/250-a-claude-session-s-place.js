/* ---- a Claude session's place ----
   A session opened again (claude --resume <id>) comes back where its window last was. Kept by session id, the PLC_MAX
   used last (the newest at the end): [id, x, y, w, h, 1 when it filled the board].
   t.home is a Claude window's normal rect as the user left it: where a move, a throw, a resize or a layout ends.
   Clamping to a smaller board, folding and minimizing never change it, and filling only sets its full.
   t.sid is the session the window holds, kept after Claude ends: from its command, then from what Claude Code reports
   (ckHooksRead, wkTake). One window at a time keeps a session's place (t.plcOwn), until it closes or its Claude ends. */
const PLC_KEY='canvas-terminal-session-places',PLC_MAX=200,PLC={q:new Map(),timer:0};
const plcOk=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(id);
const plcId=cmd=>{const id=/\s--resume[ =]([^\s-]\S*)/.exec(cmd||'')?.[1];return plcOk(id)?id:null;};
function plcLoad(){
  const m=new Map(),l=store.get(PLC_KEY);
  for(const e of Array.isArray(l)?l:[])if(Array.isArray(e)&&plcOk(e[0])&&[1,2,3,4].every(i=>Number.isFinite(e[i])))m.set(e[0],{x:e[1],y:e[2],w:e[3],h:e[4],full:e[5]===1});
  return m;
}
function plcFlush(){
  clearTimeout(PLC.timer);PLC.timer=0;if(!PLC.q.size)return;
  const m=plcLoad();for(const [id,p] of PLC.q){m.delete(id);m.set(id,p);}
  PLC.q.clear();store.set(PLC_KEY,[...m].slice(-PLC_MAX).map(([id,p])=>[id,...[p.x,p.y,p.w,p.h].map(Math.round),p.full?1:0]));
}
addEventListener('pagehide',plcFlush);
const plcLive=t=>t.state!=='dead'&&ckAlive(t)&&!t.el.classList.contains('closing');
const plcOwner=id=>tiles.find(t=>t.plcOwn&&t.sid===id);
/* where a session comes back; none while a live window holds it (another one opens like any new window) */
function plcFor(id){const o=id&&plcOwner(id);return !id||o&&plcLive(o)?null:PLC.q.get(id)||plcLoad().get(id)||null;}
function plcPut(t){PLC.q.delete(t.sid);PLC.q.set(t.sid,{...t.home});PLC.timer||=setTimeout(plcFlush,300);}
function plcTake(t){const o=plcOwner(t.sid);if(o&&plcLive(o))return false;if(o)o.plcOwn=false;return t.plcOwn=true;}
/* the window holds this session now; the one it held before (until /clear) keeps its last place */
function plcSession(t,id){if(!t?.home||!plcOk(id)||t.sid===id)return;t.plcOwn=false;t.sid=id;if(plcTake(t))plcPut(t);}
/* the user moved or resized the window, or laid the windows out (x, y: where it is going). Without x and y: filled it
   or took that back, and its normal rect stays as it was, even if a smaller board shows it clamped */
function plcNote(t,x,y){
  if(!t.home)return;
  t.home=x==null||t.saved?{...t.home,full:!!t.saved}:{x,y,w:t.w,h:t.h,full:false};
  if(t.sid&&(t.plcOwn||plcLive(t)&&plcTake(t)))plcPut(t);
}
/* a throw or a layout cut short (t.fly: its springs still run) leaves the window where it is */
function plcStop(t){if(t.fly>0&&!t.saved)plcNote(t,t.x,t.y);t.fly=0;}
/* every window gets an id for its life (Nova AI acts on windows by it: list_windows); never shown, never reused in a run */
let tileIds=0;
