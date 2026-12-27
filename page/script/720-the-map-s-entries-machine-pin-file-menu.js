/* ---- the map's entries: machine, pin, file_menu, diff, recent, zoom (spec 2026-12-09, piece 4) ----
   Each is one NOVA_MAP row; nova_tool lists its line and answers its decl on details. machine reads MC: the hardware
   (MC.info, asked when missing), one fresh sample unless MC.at is under NOVA_MC_FRESH old, and for processes and slow
   one process list unless MC.procs is under MC.b.procMs old (a second one a second later when the first is a new CPU
   baseline, all zero); process names only, never paths; it never ends a process (End in the Machine panel asks, through
   use_app). pin: the open peek (peekPin) or a named file (openFileTile). file_menu: the terminal link menu's items
   (linkMenu) on a file or folder under the sidebar folder; Explorer and open in its app are app only (app is a
   function of the args, so the demo refuses only those). diff: the peek on Diff, or the file's open window switched to
   it. recent: RECENT's files, newest first; open the newest one still there. zoom: nova_action's text size and file.zoom.
   An entry that acts on one existing window sets ctx.win (the pointing thread); new windows ping themselves. Logs:
   nova_tool's line only (novaMapRun); never a file, path or process name. */
const NOVA_MC_FRESH=2000,NOVA_MC_TOP=5;
const novaProcName=p=>String(p?.name||'').replace(/^.*[\\/]/,'').slice(0,60)||'a program';
/* CPU, RAM, GPU and VRAM use and temperatures, as Nova's Machine panel has them now */
function novaMcSay(){
  const c=MC.cur,i=MC.info,g=i.gpu,parts=[];
  if(c.cpu!=null)parts.push('CPU '+Math.round(c.cpu)+'%');
  if(c.ram!=null)parts.push('RAM '+c.ram.toFixed(1)+' of '+Math.round(i.ramTotal/GB)+' GB');
  if(g&&c.gpu!=null){parts.push('GPU '+Math.round(c.gpu)+'%');
    if(c.vram!=null)parts.push('VRAM '+c.vram.toFixed(1)+' of '+Math.round(g.vramTotal/GB)+' GB');
    if(c.gpuT!=null)parts.push('GPU temperature '+Math.round(c.gpuT)+'°C');}
  if(i.cpuTemp&&c.cpuT!=null)parts.push('CPU temperature '+Math.round(c.cpuT)+'°C');
  return parts.join(', ')+'.'+(g?'':' No NVIDIA GPU, so no GPU numbers.')+(i.cpuTemp?'':' Windows gives no CPU temperature.');
}
/* the top NOVA_MC_TOP programs by CPU and by RAM: names and numbers only */
function novaMcProcs(){
  const l=MC.procs?.list||[],by=k=>l.filter(p=>p[k]>0).sort((a,b)=>b[k]-a[k]).slice(0,NOVA_MC_TOP);
  return [...by('cpu').map(p=>'CPU: '+novaProcName(p)+' '+(p.cpu<1?'under 1':Math.round(p.cpu))+'%'),...by('ram').map(p=>'RAM: '+novaProcName(p)+' '+(p.ram/GB).toFixed(1)+' GB')];
}
/* what stands out: a program over 50% CPU, the CPU over 90%, RAM over 85%, the GPU over 90% (with the program holding
   the most VRAM), a temperature over 85°C */
function novaMcOut(){
  const c=MC.cur,i=MC.info,l=MC.procs?.list||[],out=[];
  for(const p of l.filter(p=>p.cpu>50).sort((a,b)=>b.cpu-a.cpu).slice(0,3))out.push(novaProcName(p)+' uses '+Math.round(p.cpu)+'% of the CPU');
  if(c.cpu>90)out.push('the CPU is at '+Math.round(c.cpu)+'%');
  const rp=c.ram!=null&&i.ramTotal?c.ram*GB/i.ramTotal*100:0;if(rp>85)out.push('RAM is '+Math.round(rp)+'% full');
  if(i.gpu&&c.gpu>90){const v=MC.procs?.vram?l.filter(p=>p.vram>0).sort((a,b)=>b.vram-a.vram)[0]:null;
    out.push('the GPU is at '+Math.round(c.gpu)+'%'+(v?' ('+novaProcName(v)+' holds the most VRAM, '+(v.vram/GB).toFixed(1)+' GB)':''));}
  if(i.gpu&&c.gpuT>85)out.push('the GPU is at '+Math.round(c.gpuT)+'°C');
  if(i.cpuTemp&&c.cpuT>85)out.push('the CPU is at '+Math.round(c.cpuT)+'°C');
  return out.length?'What stands out: '+out.join('; ')+'.':'Nothing stands out: no program over 50% CPU, RAM under 85% full, the GPU under 90%, no temperature over 85°C.';
}
async function novaMachine(a,ctx){
  const what=a.what||'summary';
  if(!MC.b)return{error:'The machine numbers are not ready yet.'};
  if(!MC.info){try{MC.info=await MC.b.info();}catch{return{error:"Nova could not read this PC's hardware."};}}
  if(ctx.cancelled)return novaOff;
  /* a sample on its way lands first (two at once would split the CPU's time between them) */
  for(const t0=performance.now();MC.inFlight&&performance.now()-t0<1500&&!ctx.cancelled;)await ckSleep(50);
  if(!(MC.at&&performance.now()-MC.at<NOVA_MC_FRESH)){
    try{mcPush(await MC.b.sample(2));MC.err=null;}catch{return{error:'Nova could not read the machine numbers just now.'};}
    mcPaint();}
  if(ctx.cancelled)return novaOff;
  if(what==='summary')return{ok:true,said:novaMcSay()};
  if(!MC.procs||Date.now()-MC.procAt>=MC.b.procMs){
    const gap=Date.now()-MC.procAt>3000;
    try{MC.procAt=Date.now();MC.procCalls++;MC.procs=await MC.b.procs();
      /* after a gap the app's first list is a new CPU baseline (every CPU 0): one more a second later */
      if(gap&&MC.procs?.list?.length&&MC.procs.list.every(p=>!p.cpu)&&novaLeft(ctx,1200)>=1200&&!ctx.cancelled){
        await ckSleep(1000);MC.procAt=Date.now();MC.procCalls++;MC.procs=await MC.b.procs();}}
    catch{return{error:'Nova could not list the programs just now.'};}
    mcProcsPaint();}
  if(ctx.cancelled)return novaOff;
  const items=novaMcProcs(),of=MC.procs?.total?' ('+MC.procs.total+' are running)':'';
  if(what==='processes')return{ok:true,said:'The top '+NOVA_MC_TOP+' programs by CPU, then by RAM'+of+'.',items,count:items.length};
  return{ok:true,said:novaMcSay()+' '+novaMcOut()+' The busiest programs follow; Nova AI never ends one (End in the Machine panel asks).',items,count:items.length};
}
/* a file window of path that is open (not closing) */
const novaFileWin=p=>tiles.find(t=>t.kind==='file'&&hkLive(t)&&t.view&&FS.norm(t.path)===FS.norm(p))||null;
const novaAsks={ok:true,said:'Nova asks first: answer the question on screen.'};
async function novaMapPin(a,ctx){
  if(dialogOpen)return{error:novaBusy};
  let path=null,label='';
  if(novaStr(a.file)){const m=await novaItem(a.file,'file',ctx,{verb:'pin'});if(m.error)return m;path=m.item.path;label=m.label;}
  if(ctx.cancelled)return novaOff;
  if(dialogOpen)return{error:novaBusy};
  /* the peek (it keeps its edits and tab), when no file is named or the named one is the peek's */
  if(!path||(peek&&FS.norm(peek.path)===FS.norm(path))){
    if(!peek)return{error:'No peek is open. Say which file to pin.'};
    const p=peek.path,r=await novaSettle(peekPin(peek.v),novaLeft(ctx,NOVA_SETTLE_MS));
    if(r===NOVA_ASKED)return novaAsks;
    if(!novaFileWin(p))return{error:'The peek is still open; nothing was pinned.'};
    return{ok:true,said:'Pinned '+(label||novaRel(p))+' to the board.'};}
  const ex=novaFileWin(path);
  if(ex){jump(ex,true);if(ctx)ctx.win=ex;return{ok:true,said:label+' is on the board already; it is in front now.'};}
  const t=openFileTile(path);if(t)bringToFront(t);
  return{ok:true,said:'Pinned '+label+' to the board.'};
}
/* file_menu: the terminal link menu's items (linkMenu) */
async function novaMapFileMenu(a,ctx){
  const m=await novaItem(a.file,'any',ctx,{verb:'use'});if(m.error)return m;
  if(ctx.cancelled)return novaOff;
  if(dialogOpen)return{error:novaBusy};
  const p=m.item.path,dir=m.item.dir,name=m.label;
  if(a.do==='copy_path'){
    /* the path itself is never logged */
    try{await navigator.clipboard.writeText(p);}catch{return{error:'The clipboard did not take it. Bring Nova to the front and try again.'};}
    toast('Path copied');return{ok:true,said:'Copied the path of '+name+'.'};}
  if(a.do==='explorer'){explorerShow(p,dir);return{ok:true,said:(dir?'Opened '+name+' in File Explorer.':'Showed '+name+' in File Explorer.')};}
  if(a.do==='open_app'){
    if(dir)return{error:name+' is a folder. Ask for explorer to open it.'};
    /* a program or script: Nova's own question on screen, as from the menu */
    if(TL_EXEC.test(p)){const r=await novaSettle(linkOpen(p),novaLeft(ctx,NOVA_SETTLE_MS));return r===NOVA_ASKED?novaAsks:{ok:true};}
    try{await desktop.shell.openPath(p);}catch{return{error:'Windows could not open '+name+' in its app.'};}
    return{ok:true,said:'Opened '+name+' in its app.'};}
  if(a.do==='terminal'){const cwd=dir?p:FS.parent(p);
    const t=createTerm({cwd,x:40+tiles.length*28,y:56+tiles.length*28,type:REAL?null:'ls'});bringToFront(t);ping(t);
    return{ok:true,said:'Opened a terminal in '+novaRel(cwd)+'.'};}
  if(!sideShow(p))return{error:name+' is not under the sidebar folder.'};
  return{ok:true,said:'Showing '+name+' in the sidebar.'};
}
async function novaMapDiff(a,ctx){
  const m=await novaItem(a.file,'file',ctx,{verb:'show'});if(m.error)return m;
  const p=m.item.path,ch=chgOf(p);
  if(!ch)return{error:m.label+' has no changes since the last commit.'};
  if(ch.st==='U')return{error:m.label+' is new: it is not in the last commit, so there is no diff.'};
  if(ctx.cancelled)return novaOff;
  if(dialogOpen)return{error:novaBusy};
  const ex=novaFileWin(p);let v;
  if(ex){jump(ex,true);v=ex.view;}
  else if(peek&&FS.norm(peek.path)===FS.norm(p))v=peek.v;
  else{const r=await novaSettle(openPeek(p,{tab:'Diff'}),novaLeft(ctx,NOVA_SETTLE_MS));if(r===NOVA_ASKED)return novaAsks;
    if(!peek||FS.norm(peek.path)!==FS.norm(p))return{error:'Nova could not open '+m.label+'.'};v=peek.v;}
  await Promise.race([v.ready,ckSleep(novaLeft(ctx,NOVA_SETTLE_MS))]);
  if(ctx.cancelled)return novaOff;
  if(v.tab!=='Diff'){if(!v.tabs().includes('Diff'))return{error:'Nova shows no diff for '+m.label+' (it is not text, or still loading).'};v.show('Diff');}
  if(ex&&ctx)ctx.win=ex;
  return{ok:true,said:'The diff of '+m.label+' is open.'};
}
/* a recent file as the user sees it: from the sidebar folder, else its name */
const novaRecentName=p=>within(p,spRoot())?novaRel(p):baseName(p);
async function novaMapRecent(a,ctx){
  if(!RECENT.length)return{ok:true,said:'No files were opened lately.',count:0};
  if(a.open!==true){const items=RECENT.slice(0,10).map(x=>novaRecentName(x.p));
    return{ok:true,said:'Opened lately, newest first.',items,count:items.length};}
  for(const x of RECENT){
    if(NO_PEEK.test(x.p))continue;
    const e=await novaEntry(x.p);if(ctx.cancelled)return novaOff;
    if(!e||e.dir)continue;
    if(dialogOpen)return{error:novaBusy};
    const r=await novaSettle(openPeek(e.path),novaLeft(ctx,NOVA_SETTLE_MS));if(r===NOVA_ASKED)return novaAsks;
    return{ok:true,said:'Opened '+novaRecentName(e.path)+'.'};}
  return{error:'None of the recent files is still there.'};
}
const NOVA_ZOOM_ID={bigger:'app.bigger',smaller:'app.smaller',reset:'app.size0'};
async function novaMapZoom(a,ctx){
  if(NOVA_ZOOM_ID[a.what])return novaAction({id:NOVA_ZOOM_ID[a.what]},ctx);
  const r=await novaAction({id:'file.zoom',direction:a.what},ctx);
  /* a picture or PDF in a window (not the peek): that window */
  const v=!r.error&&novaFV(),t=v&&!(peek&&peek.v===v)?tiles.find(x=>x.kind==='file'&&x.view===v):null;
  if(t&&ctx)ctx.win=t;
  return r;
}
Object.assign(NOVA_MAP,{
  machine:{line:'CPU, RAM, GPU, temperatures, top programs, why the PC is slow',nd:'Machine',main:'what',
    decl:{description:"This PC as Nova's Machine panel reads it. summary (the default): CPU, RAM, GPU and VRAM use, the GPU's temperature. processes: the top 5 programs by CPU and by RAM. slow: both, plus what stands out. Never ends a program: End in the Machine panel does that, and asks.",
      parameters:{type:'object',properties:{what:{type:'string',enum:['summary','processes','slow']}}}},
    run:(a,ctx)=>novaMachine(a,ctx)},
  pin:{line:'pin the open peek, or a file, to the board as a window',nd:'Pin to board',main:'file',
    decl:{description:'Pins the open peek to the board as a window (its edits go with it), or a file under the sidebar folder.',
      parameters:{type:'object',properties:{file:{type:'string',description:'Its path from the sidebar folder, or its name; left out: the open peek'}}}},
    run:(a,ctx)=>novaMapPin(a,ctx)},
  file_menu:{line:"a file's menu: copy path, Explorer, open in app, terminal, sidebar",nd:'File menu',main:'file',
    app:a=>a.do==='explorer'||a.do==='open_app',
    decl:{description:"A file's or folder's menu, as a click on a path in a terminal. copy_path: its full path to the clipboard. explorer: shows it in File Explorer. open_app: opens it in its Windows app (a program or script asks on screen first). terminal: a new terminal in its folder. sidebar: shows it in the sidebar.",
      parameters:{type:'object',properties:{file:{type:'string',description:'Its path from the sidebar folder, or its name'},do:{type:'string',enum:['copy_path','explorer','open_app','terminal','sidebar']}},required:['file','do']}},
    run:(a,ctx)=>novaMapFileMenu(a,ctx)},
  diff:{line:"a file's changes since the last commit, side by side",nd:'Diff',main:'file',
    decl:{description:"Shows a changed file's diff against the last commit, side by side: in its open window, else in the peek.",
      parameters:{type:'object',properties:{file:{type:'string',description:'Its path from the sidebar folder, or its name'}},required:['file']}},
    run:(a,ctx)=>novaMapDiff(a,ctx)},
  recent:{line:'files opened lately, newest first; open the last one',nd:'Recent files',
    decl:{description:'The files opened lately in Nova, newest first (up to 10). open true: opens the newest one that is still there in the peek. Recent Claude sessions are recent_sessions.',
      parameters:{type:'object',properties:{open:{type:'boolean'}}}},
    run:(a,ctx)=>novaMapRecent(a,ctx)},
  zoom:{line:"Nova's text bigger, smaller or reset; zoom a picture or PDF in or out",nd:'Zoom',main:'what',
    decl:{description:"bigger, smaller, reset: Nova's text size (reset: the default, 16 pixels). in, out: zooms the open picture or PDF.",
      parameters:{type:'object',properties:{what:{type:'string',enum:['bigger','smaller','reset','in','out']}},required:['what']}},
    run:(a,ctx)=>novaMapZoom(a,ctx)}});

