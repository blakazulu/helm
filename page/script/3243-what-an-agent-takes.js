/* ==================== what an agent takes ====================
   How much memory one agent of each program uses on this PC, with everything it starts (team_mem.rs): for the start window
   (part 324) and for a team with several builders, which looks before it opens one more (ttFits). Every agent window is
   measured once, a minute after it opened. Until the first time the numbers are typical ones (TMR.takes). */
/* {claude, codex, open} in GB, and the last ones of each, which these are the highest of */
const TMEM='canvas-terminal-team-mem',TMEM_LAST='canvas-terminal-team-mem-last';
const TMEM_GB=2**30,/* ms */TMEM_AGE=60000,TMEM_EVERY=20000,/* GB: less is only a shell */TMEM_LOW=.1,TMEM_TRIES=5;
const memTakes=()=>TMR.takes(store.get(TMEM));
let memAsks=false;
async function memTick(){
  if(!IN_TAURI||memAsks)return;const now=Date.now();
  const l=tiles.filter(t=>{
    if(t.kind!=='agent'&&!t.ai||t.memDone||t.sess?.pid==null||!tmLive(t)||t.ag?.st==='ended')return false;
    t.upAt??=now;return now-t.upAt>=TMEM_AGE;}).slice(0,24);
  if(!l.length)return;memAsks=true;
  try{
    const m=await desktop.nova.teamMem(l.map(t=>t.sess.pid));
    l.forEach((t,i)=>{
      const gb=m.used[i]/TMEM_GB,id=tmAi(t);
      if(!(gb>=TMEM_LOW)){t.memTry=(t.memTry||0)+1;t.memDone=t.memTry>=TMEM_TRIES;return;}
      t.memDone=true;const last=store.get(TMEM_LAST)||{},r=TMR.peak(last[id],gb);
      store.set(TMEM_LAST,{...last,[id]:r.last});store.set(TMEM,{...store.get(TMEM),[id]:r.gb});
      log.info('agents','agent memory measured',{agent:id,mb:Math.round(gb*1024)});});
  }catch(e){log.warn('agents','agent memory could not be measured',{kind:e?.name||'error'});}
  finally{memAsks=false;}}
setInterval(memTick,TMEM_EVERY);
/* the free memory in GB; 0 when it is not known. The demo's is made up */
const memFree=async()=>{if(!REAL)return 21;try{return (await desktop.nova.teamMem([])).free/TMEM_GB;}catch{return 0;}};
/* one more agent of team T, a: its memory must fit beside the 2 GB for the rest of the PC, and beside what others will still
   take: those that opened just now, and those that were let through and have no window yet */
ttFits=async(T,a)=>{
  const gb=memTakes(),now=Date.now(),l=T.agents.filter(x=>x!==a&&TMR.live(x)&&(x.t?now-(x.t.upAt??=now)<TMEM_AGE:!ttHeld(x)&&!x.lost));
  try{const m=await desktop.nova.teamMem(l.map(x=>x.t?.sess?.pid??0));
    return TMR.room(m.free/TMEM_GB,gb[T.who[a.role]],l.map((x,i)=>({gb:gb[T.who[x.role]],used:m.used[i]/TMEM_GB})));}
  catch{return true;}};
