/* ==================== Nova acts: search and files ====================
   search_files, search_in_files, open_file, project_status, move_items, copy_items, rename_item, new_folder,
   delete_items, file_view (spec: "Nova acts", its safety rules binding). Files only under the sidebar folder (spRoot):
   a path is taken from that folder, or absolute inside it; a ".." anywhere in it is refused before anything is looked
   up, and the joined path must be within() the root (Windows: case ignored, FS.norm). A word that is not a path is
   matched (novaMatch) against the search index's files and the folders under the root; two good matches ask.
   Delete runs only after the user's spoken approval (novaApprove: the first call answers needs_approval with the
   phrase to say, the same call again runs once it was heard; the user, 2026-12-07, replacing the on-screen question
   of the day before). Move, copy and rename run at once (the user, 2026-12-08). Move and copy run as a sidebar drag
   does (transferInto; a name already in the target folder is never replaced: the moved or copied one gets a number
   added, which the answer says); rename never goes over a taken name; delete goes to the Recycle Bin only, never
   for good (deleteItems with approved: no question; unsaved changes in an item stop it). A long run goes on past the
   call's budget (NOVA_ASK_WAIT, cut by novaLeft): the call then answers that it goes on, and its result toast is
   untapped. Only toasts shown while it starts (busy) and its own result
   (deleteItems' and transferInto's `out`) become the answer, never another toast shown meanwhile. Rename and Delete
   need the Helm app (the sidebar's file actions); the others, New folder too (novaNewItem), run in the demo too. Logs: the tool's line
   only (novaRunTool); the sidebar actions these reuse log as they do from the sidebar. */
const NOVA_ASK_WAIT=20000,NOVA_GREP_MS=15000,NOVA_IDX_WAIT=10000;
const novaOff={error:'Called off.'};
const novaOut=()=>({error:'Nova works only inside the sidebar folder, '+spRoot()+'.'});
/* a path as the user sees it: from the sidebar folder (the folder itself by its name) */
const novaRel=p=>isRoot(p)?baseName(spRoot()):spRel(p);
const novaNames=(l,n=10)=>l.length>n?l.slice(0,n).join(', ')+' and '+(l.length-n)+' more':l.join(', ');
const novaBusy='Helm is asking you something on screen. Answer it first.';
/* p's end ({v} or {e}), or {late:true} once ms pass or the call is called off (p goes on) */
function novaWait(p,ms,ctx){return new Promise(res=>{
  let done=false;const t0=performance.now();
  const end=v=>{if(done)return;done=true;clearInterval(iv);res(v);};
  const iv=setInterval(()=>{if(ctx.cancelled||performance.now()-t0>ms)end({late:true});},100);
  Promise.resolve(p).then(v=>end({v}),e=>end({e}));});}
/* runs fn with the toasts it shows collected (the error or the result to say) */
async function novaTapped(fn){const tap=[];TOAST_TAPS.add(tap);try{return{r:await fn(),tap};}finally{TOAST_TAPS.delete(tap);}}
/* the app's name index (built a few seconds after the root is set): started now, waited for briefly */
async function novaIndex(ctx){
  if(!REAL)return;idxNow();const t0=Date.now(),ms=novaLeft(ctx,NOVA_IDX_WAIT);
  while(!IDX.ready&&IDX.building&&Date.now()-t0<ms&&!ctx.cancelled)await ckSleep(100);
}
/* a spoken path joined onto the sidebar folder (absolute ones kept), separators made the root's own, "." dropped */
function novaJoin(s){
  const sep=FS.sep,drive=REAL&&/^[a-zA-Z]:[\\/]/.test(s);
  if(REAL&&/^[\\/]{2}/.test(s))return '\\\\'+s.split(/[\\/]+/).filter(x=>x&&x!=='.').join('\\');
  let head,rest;
  if(drive){head=s.slice(0,2);rest=s.slice(3);}
  else if(!REAL&&(s===DEMO_TOP||s.startsWith(DEMO_TOP+'/'))){head=DEMO_TOP;rest=s.slice(DEMO_TOP.length);}
  else if(REAL&&sep==='/'&&s.startsWith('/')){head='';rest=s;}
  else{head=spRoot().replace(/[\\/]+$/,'');rest=s;}
  const segs=rest.split(/[\\/]+/).filter(x=>x&&x!=='.');
  return segs.length?head+sep+segs.join(sep):drive?head+sep:head||sep;
}
/* what is at p under the root, with its name as the disk spells it: {path, dir} or null */
async function novaEntry(p){
  if(isRoot(p))return{path:spRoot(),dir:true};
  let es;try{es=await FS.list(FS.parent(p));}catch{return null;}
  const k=FS.norm(p),e=es.find(x=>FS.norm(x.path)===k);return e?{path:e.path,dir:!!e.dir}:null;
}
/* files (from the name index) and folders (theirs, and the root's first two levels) a spoken name may mean */
async function novaCands(q,want,ctx){
  const out=new Map(),root=spRoot();
  const add=(p,dir)=>{const k=FS.norm(p);if(!out.has(k)&&!isRoot(p)&&within(p,root))out.set(k,{path:p,dir});};
  await novaIndex(ctx);
  let hits=[];try{const be=spBackend(),r=await be.names(q,want==='folder'?500:200,[],()=>!ctx.cancelled);hits=r?.items||[];}catch{}
  for(const h of hits){
    if(want!=='folder')add(h.path,false);
    if(want!=='file')for(let d=FS.parent(h.path),n=0;n<40&&within(d,root)&&!isRoot(d);n++){add(d,true);const up=FS.parent(d);if(up===d)break;d=up;}
  }
  if(want!=='file'){
    let level=[root];
    for(let depth=0;depth<2&&level.length&&!ctx.cancelled;depth++){const next=[];
      for(const d of level.slice(0,200)){let es;try{es=await FS.list(d);}catch{continue;}
        for(const e of es)if(e.dir&&!e.name.startsWith('.')&&!SP_SKIP.has(e.name)){add(e.path,true);next.push(e.path);}}
      level=next;}
  }
  return [...out.values()];
}
/* the file or folder a spoken path or name stands for: {item:{path,dir}, label} or {error, choices?}. want: 'file',
   'folder' or 'any'; o.root: the sidebar folder itself may be it (a folder to move into or to make a folder in) */
async function novaItem(s,want,ctx,o={}){
  const what=want==='any'?'file or folder':want,raw=novaStr(typeof s==='string'?s:'').replace(/^["'`]+|["'`]+$/g,'').trim().slice(0,1000);
  if(!raw)return{error:'Say which '+what+'.'};
  /* "..", also as Windows reads "..." or ".. " (dots and spaces at a name's end are dropped) */
  if(raw.split(/[\\/]+/).some(x=>/^[. ]+$/.test(x)&&x.includes('..')))return{error:'Nova never follows ".." in a path. Say the path from the sidebar folder.'};
  if(REAL&&/^[a-zA-Z]:(?![\\/])/.test(raw))return novaOut();
  if(o.root&&(/^(?:the\s+)?(?:root(?:\s+folder)?|sidebar(?:\s+folder)?)$/i.test(raw)||novaNorm(raw)===novaNorm(baseName(spRoot()))))return{item:{path:spRoot(),dir:true},label:baseName(spRoot())};
  const p=novaJoin(raw);if(!within(p,spRoot()))return novaOut();
  const kind=e=>e.dir&&want==='file'?{error:novaRel(e.path)+' is a folder, not a file.'}:!e.dir&&want==='folder'?{error:novaRel(e.path)+' is a file, not a folder.'}:null;
  const e=await novaEntry(p);
  if(ctx.cancelled)return novaOff;
  if(e){if(isRoot(e.path)&&!o.root)return{error:'That is the sidebar folder itself. Nova does not '+(o.verb||'change')+' it.'};
    return kind(e)||{item:e,label:novaRel(e.path)};}
  if(/[\\/]/.test(raw))return{error:'There is no such '+what+' in the sidebar folder.'};
  const cs=await novaCands(raw,want,ctx);
  if(ctx.cancelled)return novaOff;
  if(!cs.length)return{error:'No '+what+' under the sidebar folder is called that.'};
  const m=novaPick(raw,cs.map(c=>({names:[baseName(c.path),novaRel(c.path)],label:novaRel(c.path),v:c})));
  if(m.error)return m.choices?m:{error:'No '+what+' under the sidebar folder is called that.'};
  return kind(m.item)||m;
}
/* several items: every one found, the ones inside another left out (it goes with it) */
async function novaItems(list,ctx,verb){
  const l=(Array.isArray(list)?list:typeof list==='string'?[list]:[]).filter(x=>typeof x==='string'&&x.trim());
  if(!l.length)return{error:'Say what to '+verb+'.'};
  if(l.length>50)return{error:'That is too many at once for Nova. Select them in the sidebar instead.'};
  const its=[];
  for(const s of l){const m=await novaItem(s,'any',ctx,{verb});
    if(m.error)return m.choices?{error:'More than one fits '+JSON.stringify(s.slice(0,80))+'. Which one?',choices:m.choices}:m;
    its.push(m.item);}
  const keep=new Set(topOnly(its.map(x=>x.path)).map(p=>FS.norm(p)));
  return{items:its.filter((x,i)=>keep.has(FS.norm(x.path))&&its.findIndex(y=>FS.norm(y.path)===FS.norm(x.path))===i)};
}
/* search in files for Nova: the search bar's own backend (ripgrep in the app), literal and case ignored; at most
   NOVA_GREP_MS, then what it found so far; a call called off cancels it */
function novaGrep(o,ctx){return new Promise(res=>{
  const groups=[];let files=0,matches=0,over=false,stop=null;const t0=performance.now(),ms=novaLeft(ctx,NOVA_GREP_MS);
  const end=(v,cancel)=>{if(over)return;over=true;clearInterval(iv);if(cancel)try{stop?.();}catch{}res(v);};
  const iv=setInterval(()=>{if(ctx.cancelled)end(novaOff,true);else if(performance.now()-t0>ms)end({groups,files,matches,late:true},true);},100);
  try{stop=spBackend().content(o,{dead:()=>over,
    batch(fs){for(const f of fs){files++;matches+=f.n;if(groups.length<40)groups.push(f);}},
    done(d){end({groups,files:d.files??files,matches:d.matches??matches,capped:!!d.capped});},
    error(m){end({error:String(m)});}});}
  catch(e){end({error:e?.message||String(e)});}});}
/* the search bar shows what Nova searched for (it never opens over a question or Settings) */
function novaShowSearch(mode,q,scope){
  if(dialogOpen||PF.el)return;
  /* Nova's own search: it closes once she acted on what she found (novaSearchDone), unless the user typed in it */
  NOVA.spMine=true;
  /* round 56 B: its first rows start the search ripple */
  novaSearchWant(mode);
  spBuild();if(SP.open&&SP.mention)spClose(true);
  if(mode==='names'){
    if(!SP.open){SP.nameQ=q;spOpen('names');}
    else{if(SP.mode!=='names')spMode('names');SP.inp.value=q;spNames(q);}
    return;}
  Object.assign(SP.st,{q,cs:false,ww:false,rx:false,inc:'',exc:'',scope:scope||{type:'root'}});spSyncFilters();
  if(!SP.open)spOpen('content');else{if(SP.mode!=='content')spMode('content');SP.inp.value=q;SP.st.q=q;SP.c.run(true);}
}
/* the name of an open file (window or peek) with unsaved changes in one of paths, else '' */
function novaDirty(paths){
  const inAny=q=>paths.some(p=>within(q,p));
  const v=[...tiles.filter(t=>t.kind==='file'&&t.view&&inAny(t.path)).map(t=>t.view),...(peek&&inAny(peek.path)?[peek.v]:[])].find(x=>x.dirty);
  return v?baseName(v.path):'';
}
/* the words that name files in an approval: each name, and without its extension */
const novaFileWords=ps=>ps.flatMap(p=>{const b=baseName(p.replace(/[\/]+$/,''));return[b,b.replace(/\.[^.]+$/,'')];});
/* items in a phrase: one or two by name (an approval for them names one back), "5 items" from 3 */
const novaItemsSay=ps=>ps.length<3?ps.map(p=>baseName(p.replace(/[\/]+$/,''))).join(' and '):ps.length+' items';
/* move or copy: at once, as a sidebar drag does (a name already there: both kept, and the answer says so) */
async function novaTransfer(a,ctx,cut){
  const verb=cut?'move':'copy',done=cut?'moved':'copied';
  const r=await novaItems(a.items,ctx,verb);if(r.error)return r;
  const d=await novaItem(a.to,'folder',ctx,{root:true});if(d.error)return d;
  if(ctx.cancelled)return novaOff;
  const dest=d.item.path,self=r.items.find(x=>x.dir&&within(dest,x.path));
  if(self)return{error:'Cannot '+verb+' '+novaRel(self.path)+' into itself.'};
  const go=(cut?r.items.filter(x=>FS.norm(FS.parent(x.path))!==FS.norm(dest)):r.items).map(x=>x.path);
  if(!go.length)return{error:'That is in '+d.label+' already.'};
  let clashes;
  if(SIDE_FILES()){try{clashes=await desktop.helm.transferPlan(dest,go);}catch(e){return{error:e?.message||String(e)};}}
  else{const there=new Set((await FS.list(dest).catch(()=>[])).map(x=>x.name.toLowerCase()));
    /* the demo never pastes over a name that is taken */
    const c=go.map(baseName).find(n=>there.has(n.toLowerCase()));if(c)return{error:c+' is already in '+d.label+'.'};clashes=[];}
  if(ctx.cancelled)return novaOff;
  if(dialogOpen)return{error:novaBusy};
  if(pasting)return{error:'A paste is still running. Try again when it is done.'};
  const dn=baseName(dest.replace(/[\/]+$/,''))||d.label;
  /* its result toasts never reach another call's tap: this call reads its result from out; a busy refusal shown as
     it starts is its answer too */
  const out=[];out.untapped=true;
  /* round 55 B: the move or copy shows on the sidebar; its layout is read now, before the transfer changes the rows,
     and the transfer never waits for it */
  let mv=null;
  try{const dir=new Map(r.items.map(x=>[FS.norm(x.path),x.dir]));mv=novaMove(go.map(q=>({path:q,dir:!!dir.get(FS.norm(q))})),dest,cut);}
  catch(e){log.warn('nova','move effect failed',{reason:novaCode(e)});}
  const tap=[];let p;TOAST_TAPS.add(tap);
  try{p=transferInto(dest,go,cut,cut?'nova move':'nova copy',SIDE_FILES()?'keepBoth':undefined,out);}finally{TOAST_TAPS.delete(tap);}
  /* a moved row the effect holds comes back when its item is still there afterwards (the move failed) */
  if(mv&&cut)Promise.resolve(p).then(()=>novaMoveSettle(go),()=>novaMoveSettle(go));
  const w=await novaWait(p,novaLeft(ctx,NOVA_ASK_WAIT),ctx);
  if(w.late)return{ok:true,said:(cut?'Moving':'Copying')+' goes on; Helm shows when it is done.'};
  if(w.e){log.warn('nova','transfer failed',{});return{error:'The '+verb+' failed.'};}
  const said=out[out.length-1]||tap[tap.length-1];
  if(!w.v)return{error:said||'Nothing was '+done+'.'};
  if(w.v.failed?.length)return{error:said||'Some items could not be '+done+'.'};
  /* a name that was there already: both are kept, the new one with a number added */
  return clashes.length?{ok:true,said:novaNames(clashes)+(clashes.length>1?' were':' was')+' already in '+dn+', so the '+done+' one got a number added; both are kept.'}:{ok:true};
}
/* Nova's New file and New folder (helm_tool's new_file, the new_folder tool; the user, 2026-12-09: "just create
   it"): they only create, at once, with no question and no approval. Refused, with nothing made: a name that is not
   one plain name (empty, a \ or /, dots and spaces only such as "..", over 255 characters, a dot or space at its end,
   < > : " | ? * or a control character, a name Windows keeps such as CON or nul.txt), a name taken in that folder
   (a file or a folder, case ignored; Rust's create_new refuses one that appears meanwhile), a folder not found under
   the sidebar folder. The folder: the one named (novaItem), else the front window's project when it is under the
   sidebar folder, else the sidebar folder. The app makes it in Rust (fileops::new_file_named / new_folder_named);
   the demo in FILES (a file, new to git) or DEMO_DIRS (an empty folder). The new row is then shown and selected in the
   sidebar (sideShow, as file_menu's sidebar does); the file is not opened (the user's pick B). The answer names the
   item and its folder as the user sees them; the text is never echoed. Log: the kind, the text's size, ok and ms;
   never the name, the folder, the path or the text. */
const NOVA_NEW_TEXT=200000,NOVA_RESERVED=/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
/* {name} or {error}: one plain file or folder name as Windows takes it */
function novaPlainName(s,kind){
  const n=typeof s==='string'?s.replace(/^\s+/,''):'';
  if(!n)return{error:'Say the new '+kind+"'s name."};
  if(/[\\/]/.test(n))return{error:'Say one '+kind+' name, without \\ or /, and the folder to make it in apart.'};
  if(/^[. ]+$/.test(n))return{error:'Windows does not take that name.'};
  if(n.length>255)return{error:'That name is too long: 255 characters at most.'};
  if(/[. ]$/.test(n))return{error:'A name cannot end in a dot or a space.'};
  if(/[<>:"|?*\x00-\x1f]/.test(n))return{error:'A name cannot contain any of these characters: < > : " | ? *'};
  if(NOVA_RESERVED.test(n.split('.')[0].trimEnd()))return{error:n+' is a name Windows keeps for itself.'};
  return{name:n};
}
/* the folder a new item goes in when none is named: the front window's project under the sidebar folder, else it */
function novaHereDir(){
  const t=hkLive(front)&&front.kind!=='watch'?front:null,p=t&&(t.cwd||t.path||t.pvTop),r=p?repoFor(p):null;
  return r&&within(r.top,spRoot())?r.top:spRoot();
}
async function novaNewItem(kind,name,folder,text,ctx){
  const t0=performance.now();let r;
  try{r=await novaMakeItem(kind,name,folder,typeof text==='string'?text:'',ctx);return r;}
  finally{log.info('nova','new item',{kind,chars:typeof text==='string'?text.length:0,ok:!!r&&!r.error,ms:Math.round(performance.now()-t0)});}
}
async function novaMakeItem(kind,name,folder,text,ctx){
  const v=novaPlainName(name,kind);if(v.error)return v;
  const nm=v.name;
  if(text.length>NOVA_NEW_TEXT)return{error:'That text is too long for a new file: '+NOVA_NEW_TEXT+' characters at most.'};
  let dir,dn;
  if(novaStr(folder)){const d=await novaItem(folder,'folder',ctx,{root:true});if(d.error)return d;dir=d.item.path;dn=d.label;}
  else{dir=novaHereDir();dn=novaRel(dir);}
  if(ctx.cancelled)return novaOff;
  if(!within(dir,spRoot()))return novaOut();
  let es;try{es=await FS.list(dir);}catch{return{error:'The folder '+dn+' is not there any more.'};}
  const lc=nm.toLowerCase(),taken=es.find(x=>x.name.toLowerCase()===lc);
  if(taken)return{error:taken.name+' is already there in '+dn+(taken.dir?' (a folder)':'')+'. Nothing was made; pick another name.'};
  if(ctx.cancelled)return novaOff;
  if(dialogOpen)return{error:novaBusy};
  let p=inDir(dir,nm);
  if(REAL){
    let x;
    try{x=await novaTapped(()=>withBusy([intoOp(dir)],()=>kind==='file'?desktop.helm.newFile(dir,nm,text):desktop.helm.newFolder(dir,nm)));}
    catch(e){return{error:e?.message||String(e)};}
    if(!x.r)return{error:x.tap[x.tap.length-1]||'Nothing was made.'};
    p=x.r;}
  else{const r=drel(p);DEMO_AT[r]=Date.now();
    if(kind==='file'){FILES[r]=text;if(!(r in ORIG))ORIG[r]=null;}else DEMO_DIRS.add(r);}
  await reloadDir(dir);refreshFor(dir);sideShow(p);
  return{ok:true,said:'Created '+baseName(p)+' in '+dn+'.'};
}
const NOVA_ITEMS={type:'array',items:{type:'string'},description:'The files or folders: paths from the sidebar folder, or their names'};
/* close_panel's panels: the name, open, close, and what stops it */
const NOVA_PANELS={
  settings:{name:'settings',open:()=>!!PF.el,close:()=>closePrefs(true),
    /* Nova's draft is the user's to apply or discard (round 44 A): Settings stays open */
    check:()=>novaChanged().length?{error:'Settings has changes to Nova that are not applied. The user applies or discards them in Settings first.'}:null},
  ship:{name:'Ship',open:()=>!!SH.el,close:()=>closeShip(true)},
  control_center:{name:'the Control center',open:()=>!!CC.el,close:()=>ccClose(true)},
  whats_new:{name:"What's new",open:()=>!!WN.el,close:()=>wnClose()},
  search:{name:'the search bar',open:()=>!!SP.open,close:()=>spClose(true)},
  claude_list:{name:'the Claude list',open:()=>!!cpAnchor,close:()=>closeCPop()},
  peek:{name:'the peek',open:()=>!!peek,close:()=>closePeek(true),
    check:()=>peek?.v.dirty?{error:baseName(peek.path)+' in the peek has unsaved changes. Save them first (helm_action file.save).'}:null},
  agent_panel:{name:'the agent panel',open:()=>!!CK.panel,close:()=>ckPanel(false,true)},
  machine:{name:'the Machine dropdown',open:()=>!!MC.drop,close:()=>mdClose(true)},
  menu:{name:'the menu',open:()=>!!menu,close:()=>closeMenu(true)}};
Object.assign(NOVA_TOOLS,{
  search_files:{
    decl:{name:'search_files',description:"Finds files (or folders) under the sidebar folder by name, fuzzy, and shows them in Helm's search bar.",
      parameters:{type:'object',properties:{query:{type:'string',description:'The name or part of it'},kind:{type:'string',enum:['file','folder'],description:'file (the default) or folder'}},required:['query']}},
    run:async(a,ctx)=>{
      const q=novaStr(a.query).slice(0,200);if(!q)return{error:'Say what to look for.'};
      if(a.kind==='folder'){
        const cs=await novaCands(q,'folder',ctx);if(ctx.cancelled)return novaOff;
        const hit=cs.map(c=>({c,s:novaScore(q,baseName(c.path))})).filter(x=>x.s>=NOVA_GOOD).sort((x,y)=>y.s-x.s||x.c.path.length-y.c.path.length);
        if(!hit.length)return{ok:true,said:'No folder under the sidebar folder is called that.'};
        /* the search bar lists files, so it shows the files in the best folder (its path from the sidebar folder) */
        novaShowSearch('names',novaRel(hit[0].c.path).replace(/\\/g,'/')+'/');
        return{ok:true,said:novaS(hit.length,'folder matches','folders match')+'; the search bar shows the files in '+novaRel(hit[0].c.path),items:hit.map(x=>novaRel(x.c.path)),count:hit.length};}
      await novaIndex(ctx);if(ctx.cancelled)return novaOff;
      const be=spBackend(),r=await be.names(q,50,[],()=>!ctx.cancelled);
      if(!r||ctx.cancelled)return novaOff;
      novaShowSearch('names',q);
      if(!r.items?.length)return{ok:true,said:'No file names match that.'};
      return{ok:true,said:novaS(r.total,'file matches','files match')+(r.total>10?'; the best 10:':''),items:r.items.map(x=>novaRel(x.path)),count:r.total};}},
  search_in_files:{
    decl:{name:'search_in_files',description:"Finds text inside the files under the sidebar folder (or one project's, or one folder's), and shows the matches in Helm's search bar.",
      parameters:{type:'object',properties:{text:{type:'string',description:'The text to find (case ignored)'},project:{...NOVA_PROJ,description:'Only this project (optional)'},
        folder:{type:'string',description:'Only this folder: its path from the sidebar folder, or its name (optional)'}},required:['text']}},
    run:async(a,ctx)=>{
      const q=novaStr(a.text).slice(0,500);if(!q)return{error:'Say what text to look for.'};
      let dir=spRoot(),where='',scope={type:'root'};
      if(novaStr(a.project)){const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;dir=m.item;where=' in '+m.label;scope={type:'project',path:m.item};}
      else if(novaStr(a.folder)){const f=await novaItem(a.folder,'folder',ctx,{root:true});if(f.error)return f;
        if(!isRoot(f.item.path)){dir=f.item.path;where=' in '+f.label;scope={type:'folder',path:dir};}}
      const r=await novaGrep({dir,root:spRoot(),query:q,case:false,word:false,regex:false,include:'',exclude:''},ctx);
      if(r.error)return r;
      novaShowSearch('content',q,scope);
      if(!r.files)return{ok:true,said:r.late?'Nothing found'+where+' yet; the search bar goes on searching.':'No file'+where+' has that text.'};
      const items=[];for(const g of r.groups){for(const l of g.lines){items.push(novaRel(g.path)+':'+l.n+': '+String(l.text).trim().slice(0,120));if(items.length>=10)break;}if(items.length>=10)break;}
      return{ok:true,said:novaS(r.matches,'match','matches')+(r.capped?' or more':'')+' in '+novaS(r.files,'file','files')+where+(r.late?' so far':''),items,count:r.matches};}},
  open_file:{
    decl:{name:'open_file',description:'Opens a file under the sidebar folder in a Helm window.',
      parameters:{type:'object',properties:{path_or_name:{type:'string',description:'Its path from the sidebar folder, or its name'}},required:['path_or_name']}},
    run:async(a,ctx)=>{
      const m=await novaItem(a.path_or_name,'file',ctx,{verb:'open'});if(m.error)return m;
      if(ctx.cancelled)return novaOff;
      if(dialogOpen)return{error:novaBusy};
      const t=openFileTile(m.item.path);if(t){bringToFront(t);ping(t);}
      return{ok:true,said:'Opened '+m.label+'.'};}},
  project_status:{
    decl:{name:'project_status',description:"A project's git state: branch, changed files, commits to push or pull.",
      parameters:{type:'object',properties:{project:NOVA_PROJ},required:['project']}},
    run:async(a,ctx)=>{
      const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;
      const top=m.item,r=REPOS.get(FS.norm(top)),no={error:m.label+' is not a git project.'};
      let s;
      if(REAL){if(!r&&!(await desktop.fs.exists(top+FS.sep+'.git').catch(()=>false)))return no;
        try{const g=await desktop.helm.gitStatus(top);s={branch:g.branch,upstream:g.upstream,ahead:g.ahead||0,behind:g.behind||0,ch:g.entries.map(e=>({path:e.path,st:e.st}))};}
        catch{return no;}
        if(r)refreshRepo(r);}
      else{if(!r)return no;s={branch:r.branch,upstream:r.upstream,ahead:r.ahead||0,behind:r.behind||0,ch:repoChanges(r)};}
      if(ctx.cancelled)return novaOff;
      const W={M:'modified',U:'new',A:'added',D:'deleted',R:'renamed'},n=s.ch.length;
      const sync=s.upstream?(s.ahead?', '+novaS(s.ahead,'commit','commits')+' to push':'')+(s.behind?', '+novaS(s.behind,'commit','commits')+' to pull':''):'';
      return{ok:true,said:m.label+(s.branch?', branch '+s.branch:'')+': '+(n?novaS(n,'changed file','changed files'):'nothing to commit')+sync+'.',
        items:s.ch.map(c=>(W[c.st]||'changed')+': '+novaRel(c.path)),count:n};}},
  move_items:{
    decl:{name:'move_items',description:"Moves files or folders into a folder under the sidebar folder. A name already there is kept: the moved one gets a number added.",
      parameters:{type:'object',properties:{items:NOVA_ITEMS,to:{type:'string',description:'The folder to move them into'}},required:['items','to']}},
    run:(a,ctx)=>novaTransfer(a,ctx,true)},
  copy_items:{
    decl:{name:'copy_items',description:"Copies files or folders into a folder under the sidebar folder. A name already there is kept: the copy gets a number added.",
      parameters:{type:'object',properties:{items:NOVA_ITEMS,to:{type:'string',description:'The folder to copy them into'}},required:['items','to']}},
    run:(a,ctx)=>novaTransfer(a,ctx,false)},
  rename_item:{app:true,
    decl:{name:'rename_item',description:"Renames a file or folder under the sidebar folder (never over a name that is taken).",
      parameters:{type:'object',properties:{item:{type:'string',description:'Its path from the sidebar folder, or its name'},new_name:{type:'string',description:'The new name'}},required:['item','new_name']}},
    run:async(a,ctx)=>{
      const nn=novaStr(a.new_name).slice(0,260);if(!nn)return{error:'Say the new name.'};
      if(/[\\/]/.test(nn))return{error:'A name has no \\ or / in it. To put it in another folder, move it.'};
      /* a name Windows refuses is refused before anything is looked up */
      if(/^[. ]+$|[<>:"|?*\x00-\x1f]|[. ]$/.test(nn))return{error:'Windows does not take that name.'};
      const m=await novaItem(a.item,'any',ctx,{verb:'rename'});if(m.error)return m;
      if(ctx.cancelled)return novaOff;
      if(dialogOpen)return{error:novaBusy};
      if(renaming)return{error:'A rename is open in the sidebar. Finish it first.'};
      const p=m.item.path;
      if(baseName(p)===nn)return{ok:true,said:'It is called '+nn+' already.'};
      const taken=await novaEntry(inDir(FS.parent(p),nn));
      if(taken&&FS.norm(taken.path)!==FS.norm(p))return{error:nn+' is already there. Pick another name.'};
      if(ctx.cancelled)return novaOff;
      if(dialogOpen)return{error:novaBusy};
      if(renaming)return{error:'A rename is open in the sidebar. Finish it first.'};
      let x;
      try{x=await novaTapped(()=>withBusy([deepOp(p)],()=>desktop.helm.rename(p,nn)));}catch(e){return{error:e?.message||String(e)};}
      const np=x.r;if(!np)return{error:x.tap[x.tap.length-1]||'Nothing was renamed.'};
      if(np!==p){followMove(p,np);await reloadDir(FS.parent(p));refreshFor(FS.parent(p));}
      return{ok:true};}},
  new_folder:{
    decl:{name:'new_folder',description:"Makes a new folder with a name, at once, never over a taken name: in parent (a folder under the sidebar folder), else the front window's project, else the sidebar folder.",
      parameters:{type:'object',properties:{parent:{type:'string',description:'The folder to make it in (optional)'},name:{type:'string',description:"The new folder's name"}},required:['name']}},
    run:(a,ctx)=>novaNewItem('folder',a.name,a.parent,'',ctx)},
  delete_items:{app:true,
    decl:{name:'delete_items',description:"Moves files or folders to the Recycle Bin (never deletes for good), after the user's spoken approval.",
      parameters:{type:'object',properties:{items:NOVA_ITEMS},required:['items']}},
    run:async(a,ctx)=>{
      const r=await novaItems(a.items,ctx,'delete');if(r.error)return r;
      if(ctx.cancelled)return novaOff;
      if(dialogOpen)return{error:novaBusy};
      const paths=r.items.map(x=>x.path),what=paths.length===1?novaRel(paths[0]):itemsText(paths.length);
      const dirty=novaDirty(paths);if(dirty)return{error:dirty+' has unsaved changes. Save or close it first; nothing was deleted.'};
      const act='deleting '+novaItemsSay(paths);
      const g=await novaApprove(ctx,{tool:'delete_items',key:'delete_items|'+paths.map(p=>FS.norm(p)).sort().join('|'),act,
        words:novaSubject(novaWordsOf(act,[...novaFileWords(paths),'items','files',String(paths.length)]),paths.length)});
      if(g)return g;
      if(dialogOpen)return{error:novaBusy};
      /* to the Recycle Bin with no question (the user approved it); toasts count only while it starts (busy) and its own result (out) */
      const out=[],tap=[];let p;TOAST_TAPS.add(tap);
      try{p=deleteItems(paths,false,out,true);}finally{TOAST_TAPS.delete(tap);}
      /* round 51 A: the black hole plays alongside; the delete never waits for it */
      novaHole(paths);
      const w=await novaWait(p,novaLeft(ctx,NOVA_ASK_WAIT),ctx);
      if(w.late)return{ok:true,said:'Deleting goes on; Helm shows when it is done.'};
      if(w.e){novaHoleKeep(paths);return{error:'That did not work: '+(w.e?.message||String(w.e))};}
      const left=await Promise.all(paths.map(novaEntry)),gone=left.filter(x=>!x).length,said=out[out.length-1]||tap[tap.length-1];
      /* what is still there (it failed): its row shows again */
      novaHoleKeep(paths.filter((q,i)=>left[i]));
      if(!gone)return{error:said||'Nothing was deleted.'};
      return{ok:true};}},
  file_view:{
    decl:{name:'file_view',description:'Switches the open file (the peek, else the file window in front) to its Preview, Edit or Diff view.',
      parameters:{type:'object',properties:{tab:{type:'string',enum:['preview','edit','diff']}},required:['tab']}},
    run:async(a,ctx)=>{
      const n={preview:'Preview',edit:'Edit',diff:'Diff'}[String(a.tab??'').trim().toLowerCase()];if(!n)return{error:'Say preview, edit or diff.'};
      if(dialogOpen)return{error:novaBusy};
      const v=peek?peek.v:hkLive(front)&&front.kind==='file'&&!front.mz&&front.view?front.view:null;
      if(!v)return{error:'No file is open in front.'};
      await novaWait(v.ready,novaLeft(ctx,5000),ctx);if(ctx.cancelled)return novaOff;
      if(!(v.tabs?.()||[]).includes(n))return{error:baseName(v.path)+' has no '+n+' view'+(n==='Diff'?': it has no changes since the last commit.':'.')};
      if(v.tab!==n)v.show(n);
      return{ok:true};}},
  /* what Esc closes, by name (the user: "close the settings window"); windows close with helm_action win.close */
  close_panel:{
    decl:{name:'close_panel',description:"Closes one of Helm's panels: Settings, Ship, the Control center, What's new, the search bar, the Claude list, the peek, the agent panel, the Machine dropdown or an open menu. Windows close with helm_action win.close.",
      parameters:{type:'object',properties:{what:{type:'string',enum:Object.keys(NOVA_PANELS)}},required:['what']}},
    run:async(a,ctx)=>{
      const k=novaStr(a.what).toLowerCase().replace(/[\s-]+/g,'_'),P=Object.hasOwn(NOVA_PANELS,k)?NOVA_PANELS[k]:null;
      if(!P)return{error:'Say which: '+novaOr(Object.keys(NOVA_PANELS))+'.'};
      if(!P.open())return{ok:true,said:P.name[0].toUpperCase()+P.name.slice(1)+' is not open.'};
      if(dialogOpen)return{error:novaBusy};
      /* (the user, 2026-12-08) every panel closes at once, no approval; unsaved work still stops it (check) */
      const bad=P.check?.();if(bad)return bad;
      P.close();
      return{ok:true};}}});

/* ---- Nova's own settings (round 43 A; the user: "nova should be able to change it's settings - like changing voices,
   tone, showing/hiding the text etc.") ----
   nova_settings answers the settings (no arguments) or changes only what the call names: the voice (a name from
   Settings > Nova's list, which the description gives with each voice's gender), the personality and its humor, the
   captions, shown or hidden (the dots fly as from the key; a hidden Nova talks on) and the size. Everything runs at
   once, with no approval: it is reversible and the user asked by voice. Keys are never read or changed here. The
   voice, personality and humor are saved as Settings' picks are (novaSet); while a talk runs, the save asks Rust to
   restyle it (novaPrefsSave, nova_restyle), which reconnects with the session's resumption handle once Nova's reply
   is done, so the change is heard from the next reply. The wake word ("Wake on Hey Nova") is switched on and off here
   too (the app only: novaWakeSet; turned on without the model files, Helm downloads them first). The model ladder is not a setting yet, so it
   is not here. The log gets the settings' names and on or off, never a voice or a personality. */
const NOVA_PERSONA_W={plain:['straight','plain','normal','default','serious'],wise:['wisecracker','wise','funny','sarcastic','joker'],
  butler:['butler','butler ai','formal'],coach:['coach','upbeat','encouraging','cheerful'],custom:['your own','own','custom','my own','mine']};
const NOVA_HUMOR_W={none:0,'no jokes':0,'a little':1,little:1,some:1,plenty:2,lots:2,merciless:3};
const NOVA_SIZE_W={bigger:1.25,larger:1.25,smaller:.8,default:0,biggest:NOVA_MAX,largest:NOVA_MAX,smallest:NOVA_MIN};
/* a yes or no the model may send as a word */
const novaBool=v=>v===true||v===false?v:/^(?:true|on|yes|show|shown)$/i.test(String(v??'').trim())?true:/^(?:false|off|no|hide|hidden)$/i.test(String(v??'').trim())?false:null;
function novaSettingsSay(){
  const p=novaPrefs(),v=novaVoiceList().find(x=>x.id===p.voice),per=NOVA_PERSONAS.find(x=>x.id===p.persona)||NOVA_PERSONAS[0];
  return 'Voice '+(v?v.name+' ('+v.gender+')':novaCap(p.voice))+', personality '+per.name+', humor '+NOVA_HUMOR[p.humor].toLowerCase()+
    ', captions '+(SET.novaCaps!==false?'on':'off')+', Nova '+(novaVisible()?'shown':'hidden')+', size '+Math.round(NOVA.want)+' px'+(IN_TAURI&&NWK.known?', wake word '+(NWK.on?'on':'off'):'')+'.';
}
/* the saved prefs are known (the app reads them from Helm's settings file the first time) */
async function novaPrefsKnown(ctx){
  if(!IN_TAURI)return true;
  if(NOVA.prefsState!=='read'&&NOVA.prefsState!=='reading')novaPrefsRead();
  const end=performance.now()+novaLeft(ctx,5000);
  while(NOVA.prefsState==='reading'&&!ctx.cancelled&&performance.now()<end)await ckSleep(50);
  return NOVA.prefsState==='read';
}
Object.assign(NOVA_TOOLS,{
  nova_settings:{
    decl:()=>{const g=k=>novaVoiceList().filter(v=>v.gender===k).map(v=>v.name).join(', ');
      return{name:'nova_settings',
        description:"Reads or changes your own settings (you are Nova). Without arguments it answers them all. Change only what the user asked for; it runs at once. A voice, personality or humor change is heard from your next reply. Voices, female: "+g('female')+"; male: "+g('male')+"; neutral: "+g('neutral')+'.',
        parameters:{type:'object',properties:{voice:{type:'string',description:'A voice name from the list'},
          persona:{type:'string',enum:['straight','wisecracker','butler','coach','your own'],description:'How you talk'},
          humor:{type:'string',enum:['none','a little','plenty','merciless']},
          captions:{type:'boolean',description:'Show what the user and you say on screen'},
          shown:{type:'boolean',description:'Show (true) or hide (false) yourself on the board; hidden, the talk goes on'},
          size:{type:'string',description:'bigger, smaller, default, biggest, smallest, or pixels from 420 to 1280'},
          wake:{type:'boolean',description:'The wake word: listen in the background for "Hey Nova", which starts a talk without a click'}}}};},
    run:async(a,ctx)=>{
      const has=k=>a[k]!=null&&a[k]!=='',did=[],names=[],out={};
      if(!['voice','persona','humor','captions','shown','size','wake'].some(has)){
        if(!await novaPrefsKnown(ctx))return{error:"Could not read Nova's settings."};
        if(IN_TAURI&&!NWK.known)await novaWakeRead();
        return{ok:true,said:novaSettingsSay()};}
      /* everything is checked before anything changes */
      const ch={};let caps=null,shown=null,size=null,wake=null;
      if(has('voice')||has('persona')||has('humor')){
        if(!await novaPrefsKnown(ctx))return ctx.cancelled?novaOff:{error:"Could not read Nova's settings, so the voice and personality cannot change now."};
        const p=novaPrefs();
        if(has('voice')){
          const r=novaPick(novaStr(String(a.voice)),novaVoiceList().map(v=>({names:[v.name,v.id],label:v.name,v:v.id})));
          if(r.error)return r.choices?{error:'More than one voice fits. Which one?',choices:r.choices}:{error:'There is no voice called '+JSON.stringify(String(a.voice).slice(0,40))+'. The voices are in this tool\'s description.'};
          if(r.item!==p.voice){ch.voice=r.item;did.push('voice '+r.label);}names.push('voice');}
        if(has('persona')){
          const w=novaStr(String(a.persona)).toLowerCase(),id=Object.keys(NOVA_PERSONA_W).find(k=>NOVA_PERSONA_W[k].includes(w));
          if(!id)return{error:'Say straight, wisecracker, butler, coach or your own.'};
          if(id==='custom'&&!p.custom.trim())return{error:'Your own personality has no description yet. Write one in Settings > Nova first.'};
          if(id!==p.persona){ch.persona=id;did.push('personality '+NOVA_PERSONAS.find(x=>x.id===id).name);}names.push('persona');}
        if(has('humor')){
          const w=a.humor,n=Number.isInteger(w)?w:NOVA_HUMOR_W[novaStr(String(w)).toLowerCase()];
          if(!(n>=0&&n<=3))return{error:'Say none, a little, plenty or merciless.'};
          if(n!==p.humor){ch.humor=n;did.push('humor '+NOVA_HUMOR[n].toLowerCase());}names.push('humor');}}
      if(has('captions')){caps=novaBool(a.captions);if(caps==null)return{error:'Say captions on or off.'};names.push('captions');out.captions=caps?'on':'off';}
      if(has('shown')){shown=novaBool(a.shown);if(shown==null)return{error:'Say show or hide.'};
        if(ONB)return{error:'The welcome tour is open and shows Nova until it ends.'};names.push('shown');out.shown=shown?'on':'off';}
      if(has('size')){const w=novaStr(String(a.size)).toLowerCase(),n=parseFloat(w),f=NOVA_SIZE_W[w];
        size=f!=null?(f===0?NOVA_SIZE:f<10?NOVA.want*f:f):isFinite(n)?n:null;
        if(size==null)return{error:'Say bigger, smaller, default, or a size in pixels from 420 to 1280.'};
        size=Math.round(clamp(NOVA_MIN,size,NOVA_MAX));names.push('size');}
      if(has('wake')){wake=novaBool(a.wake);if(wake==null)return{error:'Say wake word on or off.'};
        if(!IN_TAURI)return{error:'The wake word works in the Helm app. This demo has no microphone.'};
        if(!NWK.known)await novaWakeRead();
        if(!NWK.known)return{error:'Could not read the wake word setting.'};
        names.push('wake');out.wake=wake?'on':'off';}
      if(ctx.cancelled)return novaOff;
      /* the one change that can fail goes first, so a failure changes nothing */
      if(wake!=null&&wake!==NWK.on){if(!await novaWakeSet(wake))return{error:'Could not change the wake word setting.'};
        /* turned on without the model files: Rust downloads them first (about 3.3 MB) */
        did.push('wake word '+(wake?'on':'off')+(wake&&!NWK.installed?' (Helm is downloading it first, about '+NWK_MB+' MB)':''));}
      if(Object.keys(ch).length){novaSet(ch);await novaPrefsFlush();}
      if(caps!=null&&(SET.novaCaps!==false)!==caps){SET.novaCaps=caps;store.set('canvas-terminal-settings',SET);pfSync();novaApply();did.push('captions '+(caps?'on':'off'));}
      if(size!=null&&size!==Math.round(NOVA.want)){NOVA.want=size;novaClampAll();novaPlaceSave();novaSync();did.push('size '+size+' px');}
      if(shown!=null&&shown!==novaVisible()){novaShow(shown);did.push(shown?'shown':'hidden');}
      log.info('nova','settings',{changed:names.join(','),...out});
      if(!did.length)return{ok:true,said:'Already so.'};
      const later=(ch.voice||ch.persona||ch.humor!=null)&&IN_TAURI&&NOVA.live?' The new voice or style is heard from your next reply.':'';
      return{ok:true,said:did.join(', ')[0].toUpperCase()+did.join(', ').slice(1)+'.'+later};}},
  /* "how much Gemini have I used today?": read only, at once, no approval; the meter of Settings > Nova (novaUsageRead,
     novaUsageSay). Never a key or its label: keys by place ("Key 1") */
  nova_usage:{
    decl:{name:'nova_usage',
      description:"Says how much Gemini Helm used today (since midnight Pacific time, Google's day): talks, minutes and tokens per key and model, any free limit hit today, and Google's free limits (approximate). Google has no way to ask how much is left. Read only, runs at once."},
    run:async(a,ctx)=>{
      const r=await novaUsageRead();
      if(ctx.cancelled)return novaOff;
      if(!r||(IN_TAURI&&NOVA.usageErr))return{error:"Could not read today's use."};
      const s=novaUsageSay(r);
      return{ok:true,said:s.said,items:s.items,cap:30};}}});

