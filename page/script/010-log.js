/* ==================== log ====================
   Errors, slow moments and startup timings, so a log can be handed to Claude to find a problem.
   In the Tauri app entries go to the day's log file (batched every second, errors at once);
   in the demo they stay in memory (the last 500), for Settings > Copy log.
   Metadata only: never terminal text, file contents, clipboard contents or anything typed. */
const log=(()=>{
  const RING=[],MAX=500;let q=[],timer=0,detailed=null;
  const ipc=()=>window.__TAURI__?.core?.invoke;
  function flush(){clearTimeout(timer);timer=0;if(!q.length)return Promise.resolve();const entries=q;q=[];try{return ipc()('log_write',{entries}).catch(()=>{});}catch{return Promise.resolve();}}
  function put(level,area,msg,data){
    const e={t:Date.now(),level,area,msg,data:data??null};
    RING.push(e);if(RING.length>MAX)RING.shift();
    if(ipc()){q.push({level,area,msg,data:e.data});if(level==='error')flush();else if(!timer)timer=setTimeout(flush,1000);}
  }
  /* flood guard: the same level+area+message again within 2 s is counted, not written;
     each 2 s window that saw repeats ends with one "(repeated N times)" line */
  const REP=new Map(),REP_MS=2000;
  function add(level,area,msg,data){
    if(level==='debug'&&!detailed)return;
    area=String(area);msg=String(msg);
    const k=level+'\n'+area+'\n'+msg,r=REP.get(k);
    if(r){r.n++;return;}
    put(level,area,msg,data);
    const w={n:0};REP.set(k,w);
    const close=()=>{if(w.n){put(level,area,msg+' (repeated '+w.n+' times)');w.n=0;setTimeout(close,REP_MS);}else REP.delete(k);};
    setTimeout(close,REP_MS);
  }
  const val=v=>typeof v==='string'?'"'+v.replace(/"/g,'\\"').replace(/\r/g,'\\r').replace(/\n/g,'\\n')+'"':typeof v==='object'?val(JSON.stringify(v)):String(v);
  const fields=d=>d==null?'':typeof d!=='object'?'  data='+val(d):(s=>s?'  '+s:'')(Object.entries(d).filter(([,v])=>v!=null).map(([k,v])=>k+'='+val(v)).join(' '));
  const line=e=>new Date(e.t).toISOString()+' '+e.level.toUpperCase().padEnd(5)+' '+e.area+'  '+e.msg+fields(e.data);
  addEventListener('pagehide',flush);
  return{error:(a,m,d)=>add('error',a,m,d),warn:(a,m,d)=>add('warn',a,m,d),info:(a,m,d)=>add('info',a,m,d),debug:(a,m,d)=>add('debug',a,m,d),
    entries:()=>RING.slice(),text:()=>RING.map(line).join('\n'),get tauri(){return !!ipc();},flush,
    setDetailed(on){on=!!on;if(on===detailed)return;detailed=on;try{ipc()?.('log_set_detailed',{on}).catch(()=>{});}catch{}}};
})();
addEventListener('error',e=>{if(e instanceof ErrorEvent)log.error('page','uncaught error',{message:e.message,source:e.filename,line:e.lineno,col:e.colno,stack:e.error?.stack});});
addEventListener('unhandledrejection',e=>{const r=e.reason;log.error('page','unhandled rejection',{message:r?.message??String(r),stack:r?.stack});});
try{if(PerformanceObserver.supportedEntryTypes?.includes('longtask'))new PerformanceObserver(l=>{for(const t of l.getEntries())if(t.duration>200)log.warn('page','long task',{ms:Math.round(t.duration)});}).observe({type:'longtask',buffered:true});}catch{}
const T0=performance.now();
let firstTermLogged=false;
/* startup timings: ms since the page started loading, unless a phase gives its own duration */
const phase=(name,data)=>log.info('startup',name,Object.assign({ms:Math.round(performance.now())},data));

