/* ==================== the sidebar as a file manager (Nova app only) ====================
   Copy or cut sidebar files and folders for Explorer, paste files copied or cut in Explorer into a
   sidebar folder (or the sidebar's own folder), paste them into a terminal as paths, drag them between
   folders, delete, rename and make new folders. Rust reads and writes the Windows file clipboard, which a
   page cannot see, and does the file work. None of this exists in the browser or the demo, except moving
   by drag (the demo moves its sample files). */
const SIDE_FILES=()=>IN_TAURI&&REAL;
const CLIP_ICONS={
  clone:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M8 2v7.5M5 6.8l3 3 3-3M2.8 11.5v1.4c0 .5.4.9.9.9h8.6c.5 0 .9-.4.9-.9v-1.4"/></svg>',
  copy:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.8"/><path d="M10.5 3.6v-.3c0-1-.8-1.8-1.8-1.8H3.8C2.8 1.5 2 2.3 2 3.3v4.9c0 1 .8 1.8 1.8 1.8h.3"/></svg>',
  cut:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="4.3" cy="11.7" r="2.2"/><circle cx="11.7" cy="11.7" r="2.2"/><path d="M5.8 10.1 12.3 1.8M10.2 10.1 3.7 1.8"/></svg>',
  paste:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><rect x="2.8" y="2.8" width="10.4" height="11.7" rx="1.8"/><rect x="5.5" y="1.3" width="5" height="3" rx="1"/></svg>',
  folder:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M1.8 4.3c0-.8.6-1.4 1.4-1.4h3l1.5 1.6h5.1c.8 0 1.4.6 1.4 1.4v6.3c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4z"/><path d="M8 7.2v3.6M6.2 9h3.6"/></svg>',
  file:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3.5 1.8h5.6l3.4 3.4v8.4c0 .3-.3.6-.6.6H3.5c-.3 0-.6-.3-.6-.6V2.4c0-.3.3-.6.6-.6z"/><path d="M9 1.8v3.5h3.5M7.7 7.6v4.2M5.6 9.7h4.2"/></svg>',
  rename:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M10.6 2.4l3 3-7.9 7.9-3.6.6.6-3.6z"/><path d="M9.1 3.9l3 3"/></svg>',
  trash:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.2h11M6.3 4.2V2.6h3.4v1.6M3.8 4.2l.7 9.1c.1.7.6 1.2 1.3 1.2h4.4c.7 0 1.2-.5 1.3-1.2l.7-9.1"/><path d="M6.6 7v4.6M9.4 7v4.6"/></svg>'};
const CLIP_C='#98989D';
/* a row the sidebar shows: with the Fleet Deck on, only in the view that shows (the cards, or the drawer's rows) */
const rowFor=p=>{const k=FS.norm(p);for(const r of document.querySelectorAll(DECK?.on?(DECK.view==='deck'?'#deck-list .row':'#tree .row'):'#tree .row'))if(FS.norm(r.dataset.path)===k)return r;return null;};
const itemsText=n=>n+(n===1?' item':' items');
const isRoot=p=>FS.norm(p)===FS.norm(rootPath);
/* p is q or inside it */
const within=(p,q)=>{const a=FS.norm(p),b=FS.norm(q);return a===b||a.startsWith(b+FS.sep);};
/* a window's link is the terminal whose folder holds it: the deepest terminal/agent window whose folder contains
   the path (self excluded; an equal folder only counts when it is earlier on the board, so links never loop) */
function homeTerm(p,self=null){const si=self?tiles.indexOf(self):-1;let best=null,bl=-1;
  tiles.forEach((o,i)=>{if(o===self||(o.kind!=='term'&&o.kind!=='agent')||!o.cwd||o.el.classList.contains('closing'))return;
    if(!within(p,o.cwd))return;
    if(self?.cwd&&si>=0&&i>si&&FS.norm(o.cwd)===FS.norm(self.cwd))return;
    const l=FS.norm(o.cwd).length;if(l>bl){bl=l;best=o;}});
  return best;}
/* a new folder window adopts the files and terminals inside its folder (and any deeper links are kept as they are) */
function relinkUnder(t){let moved=false;
  for(const u of tiles){if(u===t)continue;const p=u.kind==='file'?u.path:(u.kind==='term'||u.kind==='agent')?u.cwd:null;
    if(!p||!within(p,t.cwd))continue;const h=homeTerm(p,u);if(u.link!==h){u.link=h;moved=true;}}
  if(moved)drawLinks();}
/* the right-click items for a sidebar row; folders also get Paste, which armPaste turns on when the clipboard has files */
function clipMenuItems(p,dir,paths=[p]){
  const its=[[CLIP_ICONS.copy,'Copy',CLIP_C,()=>clipPut(paths,false),'Ctrl+C'],[CLIP_ICONS.cut,'Cut',CLIP_C,()=>clipPut(paths,true),'Ctrl+X']];
  if(dir)its.push([CLIP_ICONS.paste,'Paste',CLIP_C,()=>pasteInto(p),hkSub('side.paste')]);
  return its;
}
const deleteMenuItem=paths=>[CLIP_ICONS.trash,'Delete',CLIP_C,()=>deleteItems(paths,false),'Del'];
const cloneMenuItem=p=>[CLIP_ICONS.clone,'Clone a repository here...',CLIP_C,()=>cloneOpen(p),SIDE_FILES()?'Ctrl+Shift+I':''];
function manageItems(p,dir){
  const its=[];if(dir)its.push([CLIP_ICONS.file,'New file',CLIP_C,()=>newFileIn(p),''],[CLIP_ICONS.folder,'New folder',CLIP_C,()=>newFolderIn(p),'Ctrl+Shift+N'],cloneMenuItem(p));
  its.push([CLIP_ICONS.rename,'Rename',CLIP_C,()=>{const r=rowFor(p);if(r)startRename(r);},'F2'],deleteMenuItem([p]));
  return its;
}
/* empty sidebar space: the sidebar's own folder */
const rootMenuItems=(d=rootPath)=>[[CLIP_ICONS.file,'New file',CLIP_C,()=>newFileIn(d),''],[CLIP_ICONS.folder,'New folder',CLIP_C,()=>newFolderIn(d),'Ctrl+Shift+N'],cloneMenuItem(d),[CLIP_ICONS.paste,'Paste',CLIP_C,()=>pasteInto(d),hkSub('side.paste')]];
/* the menu opens at once with Paste off; reading the clipboard (another program may hold it a moment) turns it on */
function armPaste(m){
  const b=[...m.querySelectorAll('.mi')].find(x=>x.querySelector('.nm')?.textContent==='Paste');if(!b)return;
  const sub=b.querySelector('.sub');b.disabled=true;
  desktop.nova.clipRead().then(c=>c.paths.length,()=>0).then(n=>{if(!b.isConnected)return;
    const ks=hkSub('side.paste');b.disabled=!n;sub.textContent=n?itemsText(n)+(ks?', '+ks:''):'no files';b.dataset.tip=n?itemsText(n)+' on the clipboard':'No files on the clipboard';});
}
async function clipPut(paths,cut){
  if(!paths.length)return;
  try{await desktop.nova.clipWrite(paths,cut);toast((cut?'Cut ':'Copied ')+(paths.length>1?itemsText(paths.length):baseName(paths[0])));}
  catch(e){toast('Could not use the clipboard: '+e.message);}
}
/* "What is locking this": the programs that hold paths open (asked after a failure; '' when none or unknown) */
async function lockedBy(paths){
  if(!IN_TAURI||!paths.length)return '';
  try{const l=await desktop.nova.lockers(paths);return l.map(x=>x.name+' ('+x.pid+')').join(', ');}
  catch(e){log.warn('files','could not ask what holds the files',{reason:e.message||String(e)});return '';}
}
/* a failure message, or "<name> is in use by: ..." when programs hold it open */
async function failToast(msg,name,paths,pre=''){
  const by=/could not|not deleted|in use|denied/i.test(msg)?await lockedBy(paths):'';
  const s=pre+(by?name+' is in use by: '+by:msg)+(/could not|not deleted|in use|denied/i.test(msg)?termsNote(paths):'');
  toast(s,6000);return s;
}
/* the list element of a listed folder (the root's is #tree), or null when it is not listed */
function listOf(dir){if(DECK?.on){if(DECK.view==='drawer'&&deckAt(dir))return $('#tree');if(isRoot(dir))return null;}else if(isRoot(dir))return $('#tree');const ul=rowFor(dir)?.parentElement.querySelector(':scope>ul');return ul?.dataset.loaded?ul:null;}
/* lists a sidebar folder again (after a paste, a rename, a delete...), in place: open subfolders, the selection,
   the focus and the scroll position stay */
async function reloadDir(dir,deep){
  /* the Fleet Deck: deep (after a paste) also lists the drawer's project again when it is inside dir, so a folder merged
     into the one in view shows its new files */
  if(DECK?.on){const lv=deep&&deckLevelPath(),inside=lv&&FS.norm(lv)!==FS.norm(dir)&&within(lv,dir);
    if(isRoot(dir)){await deckSync();if(inside)await reloadDir(lv);return;}
    if(inside)return reloadDir(lv);}
  const ul=listOf(dir);if(!ul)return;
  let es;try{es=await FS.list(dir);}catch{return;}
  if(!ul.isConnected)return;patchDir(ul,sortEntries(es));
  if(!deep)return;
  /* deep (after a paste): folders open inside it are listed again too, so a folder merged into one that was
     already open shows its new files (patched in place, like the sync) */
  const open=[...ul.querySelectorAll('ul[data-loaded]')].filter(sub=>!sub.closest('ul[hidden]')).slice(0,40);
  await Promise.all(open.map(sub=>{const p=sub.parentElement.querySelector(':scope>.row')?.dataset.path;if(!p)return null;
    return FS.list(p).then(es=>{if(sub.isConnected&&!sub.hidden&&!renaming&&!sideDrag)patchDir(sub,sortEntries(es));},()=>{});}));
}
/* the folder pasted into opens, freshly listed */
async function showPasted(dir){
  /* the deck: the root, a card or the drawer's project is listed again; a folder in the drawer opens, as in the tree */
  if(DECK?.on&&(DECK.view==='deck'||isRoot(dir)||deckAt(dir)))return reloadDir(dir,true);
  const r=isRoot(dir)?null:rowFor(dir),ul=r?.parentElement.querySelector(':scope>ul');
  if(!r||(ul&&!ul.hidden))return reloadDir(dir,true);
  if(ul)delete ul.dataset.loaded;await r._open?.();
}
/* Like Explorer, the sidebar shows changes made elsewhere (Explorer, a terminal, another program): the open
   folders are read again when Nova gets the focus, when the file watcher reports a change, and every 5 s while
   Nova has the focus. A folder whose names changed is patched in place (patchDir); nothing happens while a
   drag, a rename or a dialog is on. */
let syncing=false,syncT=0;
async function syncListings(){
  /* real mode is on a moment before its folder is set (a focus may come in between): the demo's is not on the disk */
  if(REAL&&rootPath===DEMO_TOP)return;
  if(!SIDE_FILES()||syncing||renaming||sideDrag||dialogOpen||document.hidden)return;syncing=true;
  try{
    if(DECK?.on)await deckSync();
    const lists=DECK?.on?(DECK.top&&$('#tree').dataset.dir?[[deckLevelPath(),$('#tree')]]:[]):[[rootPath,$('#tree')]];
    for(const r of document.querySelectorAll('#tree .row.dir.open')){const ul=r.parentElement.querySelector(':scope>ul');if(ul?.dataset.loaded)lists.push([r.dataset.path,ul]);}
    for(const [dir,ul] of lists){
      if(!ul.isConnected||renaming||sideDrag)continue;
      let es;try{es=await FS.list(dir);}catch{continue;}
      const want=sortEntries(es),shown=[...ul.querySelectorAll(':scope>li>.row')].map(r=>entryKey(baseName(r.dataset.path),r.classList.contains('dir'))).join('|');
      if(shown!==want.slice(0,400).map(x=>entryKey(x.name,x.dir)).join('|')&&ul.isConnected&&!renaming&&!sideDrag)patchDir(ul,want);
    }
  }finally{syncing=false;}
}
function syncSoon(){clearTimeout(syncT);syncT=setTimeout(syncListings,300);}
window.addEventListener('focus',()=>syncSoon());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncSoon();});
setInterval(()=>{if(document.hasFocus())syncListings();},5000);
let pasting=false;
/* Paste the clipboard's files into dir: copied, or moved when they were cut. */
async function pasteInto(dir){
  if(pasting){toast('A paste is still running');return;}
  let clip;
  try{clip=await desktop.nova.clipRead();}
  catch(e){log.warn('clip','paste could not read the clipboard',{dest:dir,reason:e.message});toast('Could not read the clipboard: '+e.message);return;}
  log.info('clip','paste',{dest:dir,items:clip.paths.length,cut:clip.cut});
  if(!clip.paths.length){toast('No files on the clipboard');return;}
  const sum=await transferInto(dir,clip.paths,clip.cut,'paste');
  /* like Explorer: once cut files have moved, they leave the clipboard */
  if(sum&&clip.cut&&sum.moved&&!sum.failed.length)desktop.nova.clipWrite([],false).catch(()=>{});
}
/* ---- one operation at a time per item ----
   Each running operation marks its paths: deep ones (an item being moved, copied, deleted or renamed, and
   the names a paste is creating) clash with anything inside or above them; a folder being pasted into only
   clashes with a delete, rename or move of that folder or one above it. An operation that clashes with a
   running one is refused with a short note instead of racing it. */
const busyOps=[];
const deepOp=p=>({path:p,deep:true}),intoOp=p=>({path:p,deep:false});
const opsClash=(a,b)=>a.deep&&b.deep?within(a.path,b.path)||within(b.path,a.path):a.deep?within(b.path,a.path):b.deep?within(a.path,b.path):false;
async function withBusy(ops,fn){
  const hit=busyOps.find(b=>ops.some(o=>opsClash(o,b)));
  if(hit){toast(baseName(hit.path)+' is busy right now. Try again when it is done');return null;}
  busyOps.push(...ops);
  try{return await fn();}finally{for(const o of ops)busyOps.splice(busyOps.indexOf(o),1);}
}
const inDir=(dir,name)=>dir.replace(/[\\/]+$/,'')+FS.sep+name;
/* Nova's own terminals and Claude windows working in folder p, named as the bar names them (a terminal by its
   folder, a Claude window as "Claude · folder"): a shell holds its folder, so Windows refuses to delete, rename or move it */
function termsIn(p){return tiles.filter(t=>t.kind!=='file'&&t.cwd&&within(t.cwd,p));}
const termName=t=>(t.kind==='agent'?'':'terminal ')+(t.label||baseName(t.cwd));
/* every window once, even when two share a name ("terminal x and terminal x are in this folder") */
const termsNote=paths=>{const ts=[...new Set(paths.flatMap(termsIn))].map(termName);if(!ts.length)return '';
  const s=ts.length>1?ts.slice(0,-1).join(', ')+' and '+ts[ts.length-1]:ts[0];return '. '+s[0].toUpperCase()+s.slice(1)+(ts.length>1?' are':' is')+' in this folder';};
/* Copy (or move, when cut) paths into dir. A name that is already there asks Replace / Keep both / Skip (with
   Apply to all when more clash); Cancel stops it. Used by Paste and by drags inside the sidebar. fixed: what every
   clash gets without asking (Nova AI's move and copy: 'keepBoth', said in the plan the user agreed to). out (Nova AI): gets
   the text of the result's toast, so Nova AI says that one and never another toast shown meanwhile. */
async function transferInto(dir,paths,cut,via,fixed,out){
  if(!SIDE_FILES())return demoTransfer(dir,paths,cut,out,via);
  return withBusy([intoOp(dir),...paths.map(deepOp),...paths.map(s=>deepOp(inDir(dir,baseName(s))))],()=>transferNow(dir,paths,cut,via,fixed,out));
}
async function transferNow(dir,paths,cut,via,fixed,out){
  const say=(m,ms)=>{out?.push(m);toast(m,ms,out?.untapped?{untapped:true}:undefined);};
  let clashes;
  try{clashes=await desktop.nova.transferPlan(dir,paths);}catch(e){log.info('clip',via+' refused',{dest:dir,reason:e.message});say(e.message,4000);return null;}
  /* Apply to all covers the clashes of the same kind only: a Merge picked for folders never becomes a
     Replace for files, nor the other way round */
  const how={},all={},kinds=await Promise.all(clashes.map(name=>{const src=paths.find(s=>baseName(s)===name);
    return src?desktop.fs.stat(src).then(s=>s.isDirectory,()=>false):false;}));
  const mixed=kinds.some(Boolean)&&!kinds.every(Boolean);
  for(let i=0;i<clashes.length;i++){const name=clashes[i],folder=kinds[i],kind=folder?'folder':'file';
    if(fixed){how[name]=fixed;continue;}
    if(all[kind]){how[name]=all[kind];continue;}
    const left=kinds.slice(i).filter(k=>k===folder).length;
    const check=left>1?{label:'Apply to all '+(mixed?(folder?'folders ':'files '):'')+'('+left+')'}:null;
    /* a folder is merged into the one that is there, never wiped first */
    const r=await askChoice(name+' is already in '+baseName(dir),
      folder?'Merge: files with the same name are replaced, others are kept. Keep both pastes it with a number added. Skip leaves it out.'
        :'Replace it, keep both (the pasted one gets a number), or skip it.',
      [['cancel','Cancel'],['skip','Skip'],['replace',folder?'Merge':'Replace'],['keepBoth','Keep both',true]],surface,check);
    if(r==='cancel'){log.info('clip',via+' cancelled',{dest:dir});return null;}
    how[name]=r;if(check?.on)all[kind]=r;}
  const items=paths.map(src=>({src,action:how[baseName(src)]||'keepBoth'}));
  const verb=cut?'Moving':'Copying',t0=performance.now();
  pasting=true;toastHold(verb+' '+itemsText(items.length)+'…');
  let sum;
  try{sum=await desktop.nova.transferRun(dir,items,cut,p=>{if(!p.error&&p.total>1)toastHold(verb+' '+p.done+' of '+p.total+': '+p.current);});}
  catch(e){log.warn('clip',via+' failed',{dest:dir,reason:e.message});say('Could not paste: '+e.message,4000);return null;}
  finally{pasting=false;}
  log.info('clip',via+' done',{dest:dir,items:items.length,cut,copied:sum.copied,moved:sum.moved,skipped:sum.skipped,failed:sum.failed.length,ms:Math.round(performance.now()-t0)});
  const said=[];
  if(sum.copied)said.push('Copied '+itemsText(sum.copied));
  if(sum.moved)said.push('Moved '+itemsText(sum.moved));
  if(sum.skipped)said.push(sum.skipped+' skipped');
  if(sum.failed.length)said.push(sum.failed.length+' could not be pasted: '+sum.failed[0]);
  const msg=said.join('. ')||'Nothing pasted';
  if(sum.failed.length){
    /* an item that failed because a program holds it: say which program */
    const bad=sum.failed.map(f=>f.slice(0,f.indexOf(':'))),srcs=paths.filter(s=>bad.includes(baseName(s)));
    const by=await lockedBy([...srcs,...bad.map(n=>inDir(dir,n))]);
    say((by?msg+'. '+bad[0]+' is in use by: '+by:msg)+(cut?termsNote(srcs):''),6000);
  } else say(msg,2600);
  /* windows showing a moved file follow it (names kept as they were) */
  if(cut)for(const it of items)if(!sum.failed.some(f=>f.startsWith(baseName(it.src)+':'))&&!clashes.includes(baseName(it.src)))followMove(it.src,inDir(dir,baseName(it.src)));
  /* Nova AI's: the folder opens once her move or copy effect has brought the rows in (novaMvAfter), never waited for */
  if(!(via?.startsWith('nova')&&novaMvAfter(dir,()=>showPasted(dir))))await showPasted(dir);
  if(cut&&sum.moved){for(const p of new Set(paths.map(s=>FS.parent(s))))if(FS.norm(p)!==FS.norm(dir))await reloadDir(p);}
  refreshFor(dir);
  return sum;
}
/* the demo moves (or copies) its sample files; a name that is taken is refused */
async function demoTransfer(dir,paths,cut,out,via){
  const d=drel(dir),pre=d?d+'/':'',say=m=>{out?.push(m);toast(m,undefined,out?.untapped?{untapped:true}:undefined);};
  for(const src of paths){const s=drel(src),name=baseName(src);
    if(demoList(d).some(x=>x.name===name)){say(name+' is already in '+baseName(dir));return null;}
    for(const k of Object.keys(FILES))if(k===s||k.startsWith(s+'/')){const nk=pre+name+k.slice(s.length);
      FILES[nk]=FILES[k];ORIG[nk]=k in ORIG?ORIG[k]:null;if(cut){delete FILES[k];delete ORIG[k];}}
    if(cut)followMove(src,dfull(pre+name));}
  say((cut?'Moved ':'Copied ')+itemsText(paths.length));
  if(!(via?.startsWith('nova')&&novaMvAfter(dir,()=>showPasted(dir))))await showPasted(dir);
  if(cut)for(const p of new Set(paths.map(s=>FS.parent(s))))if(p!==dir)await reloadDir(p);
  refreshChanges();
  return {copied:cut?0:paths.length,moved:cut?paths.length:0,skipped:0,failed:[]};
}
/* windows and the peek showing from (or a file inside it) follow it to its new place */
function followMove(from,to){requestAnimationFrame(()=>tiles.forEach(tileProj));
  const k=FS.norm(from),map=p=>{const q=FS.norm(p);return q===k?to:q.startsWith(k+FS.sep)?to+p.slice(from.length):null;};
  for(const t of tiles){if(t.kind!=='file')continue;const np=map(t.path);if(!np)continue;
    t.path=np;t.view.move(np);t.el.querySelector('.bar b').textContent=baseName(np)+(t.view.dirty?'  ●':'');
    t.el.querySelector('.path bdi').textContent=np;t.el.querySelector('.path').dataset.tip=np;t.el.setAttribute('aria-label',baseName(np));}
  if(peek){const np=map(peek.path);if(np){peek.path=np;peek.v.move(np);peek.card.querySelector('.peek-head b').textContent=baseName(np);
    peek.card.querySelector('.pp bdi').textContent=np;peek.card.querySelector('.pp').dataset.tip=np;}}
  if(selPath){const np=map(selPath);if(np)selPath=np;}
  if(selAnchor){const np=map(selAnchor);if(np)selAnchor=np;}
  for(const [kk,q] of [...SEL]){const np=map(q);if(np){SEL.delete(kk);SEL.set(FS.norm(np),np);}}
  moveRepos(from,to);
  renderStrip();watchSoon();
}
/* git projects at or under from follow it to `to`, or are dropped when it was deleted (to null) */
function moveRepos(from,to){
  deckMoved(from,to);if(to)deckFavMoved(from,to);
  let hit=false;
  for(const [k,r] of [...REPOS]){if(!within(r.top,from))continue;REPOS.delete(k);hit=true;if(to)addRepo(to+r.top.slice(from.length),r.branch);}
  /* the name index's projects too (the Fleet Deck lists them as cards until the index is built again) */
  if(IDX.repos?.some(t=>within(t,from))){IDX.repos=IDX.repos.flatMap(t=>!within(t,from)?[t]:to?[to+t.slice(from.length)]:[]);hit=true;}
  if(hit){rebuildChg();updateBadges();watchSoon();}
}
/* ---- Delete, Rename, New folder ---- */
/* Delete: to the Recycle Bin, after asking. Shift+Delete: gone for good, after asking (a different question).
   One item or many (a folder's own contents selected with it go with it). Windows and the peek showing them (or
   a file inside them) close; unsaved changes there are asked about next (Shift+Delete says so in its question).
   Each item is marked busy for the whole run, so a clash with a running operation refuses it. */
async function deleteItem(p,permanent){return deleteItems([p],permanent);}
/* out (Nova AI): gets the result toast's text, and cancelled:true when the user cancelled a question. approved (Nova AI,
   after the user's spoken approval): no question; unsaved changes in an item stop it (nothing is deleted) */
async function deleteItems(paths,permanent,out,approved){
  paths=topOnly(paths);if(!paths.length)return;
  return withBusy(paths.map(deepOp),()=>deleteNow(paths,permanent,out,approved&&!permanent));
}
async function deleteNow(paths,permanent,out,approved){
  const n=paths.length,one=n===1,name=baseName(paths[0]),what=one?name:itemsText(n),inAny=q=>paths.some(p=>within(q,p));
  const dirtyViews=()=>[...tiles.filter(t=>t.kind==='file'&&inAny(t.path)).map(t=>[t.path,t.view]),...(peek&&inAny(peek.path)?[[peek.path,peek.v]]:[])].filter(x=>x[1].dirty);
  let dv=dirtyViews();
  if(permanent){
    const r=await askChoice('Delete '+what+' permanently?',(one?'It skips':'They skip')+' the Recycle Bin and cannot be undone.'+(dv.length?' Unsaved changes in '+(one?'it':'them')+' are lost too.':''),[['cancel','Cancel'],['delete','Delete permanently',true]]);
    if(r!=='delete'){if(out)out.cancelled=true;return;}
  } else if(approved){
    if(dv.length){out?.push(baseName(dv[0][0])+' has unsaved changes, so nothing was deleted');return;}
  } else {
    const r=await askChoice('Move '+what+' to the Recycle Bin?','You can restore '+(one?'it':'them')+' from the Recycle Bin.',[['cancel','Cancel'],['delete','Delete',true]]);
    if(r!=='delete'){if(out)out.cancelled=true;return;}
    dv=dirtyViews();
    if(dv.length){
      const own=dv.length===1&&paths.some(p=>FS.norm(p)===FS.norm(dv[0][0]));
      const r2=await askChoice(own?baseName(dv[0][0])+' has unsaved changes':'Unsaved changes in '+what,(one?'Deleting it loses them.':'Deleting them loses those changes.'),[['cancel','Cancel'],['delete','Delete',true]]);
      if(r2!=='delete'){if(out)out.cancelled=true;return;}
    }
  }
  const done=[],failed=[];
  for(const p of paths){
    log.info('files',permanent?'delete permanently':'delete');
    try{await (permanent?desktop.nova.deletePermanent(p):desktop.nova.recycle(p));done.push(p);}
    catch(e){log.warn('files','delete failed');failed.push([p,e.message]);}
  }
  if(n>1)log.info('files','delete done',{items:n,deleted:done.length,failed:failed.length});
  /* the windows and the peek too, even a peek that opened while the delete ran (a click's peek comes a moment later) */
  const gone=q=>done.some(p=>within(q,p));
  tiles.filter(t=>t.kind==='file'&&gone(t.path)).forEach(t=>closeTile(t));if(peek&&gone(peek.path))await closePeek(true);
  for(const p of done){selDrop(p);moveRepos(p,null);}
  const said=done.length?(permanent?'Deleted ':'Moved ')+(one?name:itemsText(done.length))+(permanent?'':' to the Recycle Bin'):'';
  if(failed.length){const [fp,msg]=failed[0];
    const f=await failToast(msg,baseName(fp),[fp],(said?said+'. ':'')+(failed.length>1?failed.length+' could not be deleted. ':''));out?.push(f);}
  else{toast(said);out?.push(said);}
  for(const d of new Set(paths.map(p=>FS.parent(p)))){await reloadDir(d);if(done.length)refreshFor(d);}
}
/* "New folder" (or "New folder (2)"...) in dir, then its name is ready to type */
/* the row of an item just made: in the Fleet Deck the drawer opens the way to one that does not show first */
async function newRow(p){let r=rowFor(p);if(!r&&DECK?.on&&await deckReveal(p))r=rowFor(p);return r;}
async function newFolderIn(dir){
  let p;try{p=await withBusy([intoOp(dir)],()=>desktop.nova.newFolder(dir));}catch(e){toast(e.message,4000);return;}
  if(!p)return;
  log.info('files','new folder');
  await showPasted(dir);const r=await newRow(p);if(!r)return;
  selectRow(p);r.scrollIntoView({block:'nearest'});startRename(r);
}
/* "New file" (or "New file (2)"...) in dir, empty and without an extension, then its name is ready to type */
async function newFileIn(dir){
  let p;try{p=await withBusy([intoOp(dir)],()=>desktop.nova.newFile(dir));}catch(e){toast(e.message,4000);return;}
  if(!p)return;
  log.info('files','new file');
  await showPasted(dir);const r=await newRow(p);if(!r)return;
  selectRow(p);r.scrollIntoView({block:'nearest'});startRename(r);
}
/* F2: the row's name becomes a text field. Enter or a click elsewhere renames, Escape keeps the old name.
   A bad or taken name says why and stays open to fix (a click elsewhere then gives up). */
let renaming=null;
function startRename(row){
  if(renaming||!row.isConnected)return;
  const p=row.dataset.path,nm=row.querySelector('.nm'),old=baseName(p),inp=document.createElement('input');
  const hit=busyOps.find(b=>opsClash(deepOp(p),b));if(hit){toast(baseName(hit.path)+' is busy right now. Try again when it is done');return;}
  inp.className='ren';inp.value=old;inp.spellcheck=false;inp.autocomplete='off';inp.setAttribute('aria-label','New name for '+old);
  nm.hidden=true;nm.after(inp);row.draggable=false;renaming={row,p};
  const dot=row.classList.contains('dir')?-1:old.lastIndexOf('.');
  inp.focus();inp.setSelectionRange(0,dot>0?dot:old.length);
  let busy=false,done=false;
  const end=()=>{if(done)return;done=true;inp.remove();nm.hidden=false;row.draggable=true;renaming=null;peekRelease();};
  const commit=async blur=>{if(busy||done)return;const v=inp.value;
    if(v===old||!v.trim()){end();if(!blur)row.focus();return;}
    busy=true;let np;
    /* the subfolders open under a folder being renamed open again under its new name */
    const opened=[...row.parentElement.querySelectorAll('.row.dir.open')].map(r=>r.dataset.path);
    try{np=await withBusy([deepOp(p)],()=>desktop.nova.rename(p,v));if(!np)throw new Error('');}
    catch(e){busy=false;if(e.message){log.info('files','rename refused');await failToast(e.message,old,[p]);}
      if(blur||done||!e.message){end();return;}inp.focus();return;}
    end();log.info('files','rename');
    followMove(p,np);
    await reloadDir(FS.parent(p));
    for(const o of opened)await rowFor(np+o.slice(p.length))?._open?.(true); /* parents come first */
    selectRow(np);rowFor(np)?.focus();refreshFor(FS.parent(p));};
  /* keys: side.rename */
  inp.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();commit(false);}else if(e.key==='Escape'){e.preventDefault();end();row.focus();}});
  inp.addEventListener('blur',()=>{if(!busy)commit(true);});
  for(const ev of ['click','dblclick','mousedown'])inp.addEventListener(ev,e=>e.stopPropagation());
}
/* a click on empty sidebar space selects nothing (the sidebar's own folder), like in Explorer, and keeps the
   keys working there: Ctrl+V and Ctrl+Shift+N then act on the sidebar's own folder */
$('#tree').tabIndex=-1;
/* Only the tree's own empty space counts: a click on a subfolder's indent, its "Empty folder" note or the
   scrollbar keeps the selection. */
$('#tree').addEventListener('mousedown',e=>{const tree=$('#tree');if(!SIDE_FILES())return;
  const own=e.target===tree||e.target.matches?.('#tree>li.note');
  if(!own||e.offsetX>=tree.clientWidth||e.offsetY>=tree.clientHeight)return;
  selectRow(null);tree.focus({preventScroll:true});});
/* the folder a spot in the sidebar stands for: a folder row, a file row's folder, a listed subfolder's indent or
   note, or empty space (the sidebar's own folder); null outside the sidebar */
function folderAt(el){
  const box=el?.closest?.('#tree,#deck-list');if(!box)return null;
  const r=el.closest('.row');if(r)return r.classList.contains('dir')?r.dataset.path:FS.parent(r.dataset.path);
  const ul=el.closest('ul');if(!ul||ul===box)return listDir(box);
  return ul.parentElement?.querySelector(':scope>.row')?.dataset.path??listDir(box);
}
/* ---- drag inside the sidebar: a file or folder (or the whole selection, when a selected row is dragged)
   dropped on a folder (or on empty space, the sidebar's own folder) moves there; with Ctrl held at the drop it
   is copied, as in Explorer. A file row stands for its folder. Dropping a folder into itself or into one of its
   own folders is refused. ---- */
/* the items a sidebar drag carries ([{path, dir}]: the selection, a folder's own contents left out), or null for other drags */
function dragItems(dt){const raw=dt?.getData('application/x-canvas-paths');if(!raw)return null;
  try{const its=JSON.parse(raw);return Array.isArray(its)&&its.length&&its.every(x=>typeof x?.path==='string')?its.map(x=>({path:x.path,dir:!!x.dir})):null;}catch{return null;}}
const dragPaths=dt=>dragItems(dt)?.map(x=>x.path)||null;
/* sideDropEffect: what the last dragover chose (move, copy or none), for the tests (synthetic drags cannot read dropEffect back) */
let sideDrag=null,sideDropEffect='none',sideDropOn=null;
{
  let lit=null;
  const light=el=>{if(lit===el)return;lit?.classList.remove('over');lit=el;el?.classList.add('over');};
  const can=()=>SIDE_FILES()||!REAL;
  /* the folder a drop at e lands in */
  const destOf=e=>folderAt(e.target);
  const litFor=(d,box)=>FS.norm(d)===FS.norm(listDir(box))?box:rowFor(d);
  /* never a folder into itself; a move needs at least one item that is not in d already */
  const allowed=(its,d,copy)=>!its.some(s=>s.dir&&within(d,s.path))&&(copy||its.some(s=>FS.norm(FS.parent(s.path))!==FS.norm(d)));
  /* only a drag of a sidebar row counts (files from Explorer and text never do) */
  const ours=e=>[...(e.dataTransfer?.types||[])].includes('application/x-canvas-path');
  /* the same drop rules on #tree and on the deck's list (cards are folders) */
  sideDropOn=tree=>{
  tree.addEventListener('dragover',e=>{if(!sideDrag||!ours(e)||!can())return;const d=destOf(e);if(!d)return;
    e.preventDefault();e.stopPropagation();const copy=e.ctrlKey;
    if(!allowed(sideDrag.items,d,copy)){e.dataTransfer.dropEffect=sideDropEffect='none';light(null);return;}
    e.dataTransfer.dropEffect=sideDropEffect=copy?'copy':'move';tree.style.setProperty('--c',hashColor(baseName(rootPath)));light(litFor(d,tree));});
  tree.addEventListener('dragleave',e=>{if(!tree.contains(e.relatedTarget))light(null);});
  /* keys: side.drag side.dragcopy */
  tree.addEventListener('drop',e=>{if(!ours(e)||!can())return;const d=destOf(e);if(!d)return;
    /* what is dropped is what the drag carries, never a remembered drag that ended elsewhere */
    const sp=e.dataTransfer.getData('application/x-canvas-path');sideDrag=null;if(!sp)return;
    e.preventDefault();e.stopPropagation();light(null);app.classList.remove('armed');
    const its=dragItems(e.dataTransfer)||[{path:sp,dir:e.dataTransfer.getData('application/x-canvas-dir')==='1'}],copy=e.ctrlKey;
    if(!allowed(its,d,copy)){const self=its.find(s=>s.dir&&within(d,s.path));if(self)toast('Cannot move '+baseName(self.path)+' into itself');return;}
    if(pasting){toast('A paste is still running');return;}
    /* a move leaves out what is in d already */
    const go=(copy?its:its.filter(s=>FS.norm(FS.parent(s.path))!==FS.norm(d))).map(s=>s.path);
    log.info('files',copy?'drag copy':'drag move',{items:go.length});
    transferInto(d,go,!copy,copy?'drag copy':'drag move');});};
  sideDropOn($('#tree'));
  /* a sidebar drag ends with any drop or dragend anywhere, and any other drag starts clean (a row replaced
     mid-drag never sends its dragend) */
  document.addEventListener('dragend',()=>{sideDrag=dragGone=null;gonePeek=false;light(null);},true);
  document.addEventListener('drop',()=>setTimeout(()=>{sideDrag=dragGone=null;gonePeek=false;light(null);}),true);
  document.addEventListener('dragstart',()=>{sideDrag=dragGone=null;peekDrag=gonePeek=false;},true);
  /* A drag cancelled with Escape whose source row was patched away (or removed) sends no dragend the page can
     see, which would leave sideDrag set and the listing sync paused. With no dragover anywhere for a second the
     drag counts as over; if it comes back over Nova (it was only outside the window) it is picked up again. */
  let dragSeen=0,dragDog=0,dragGone=null,gonePeek=false;
  const watch=()=>{clearTimeout(dragDog);dragDog=setTimeout(dog,500);};
  const dog=()=>{dragDog=0;if(!sideDrag&&!peekDrag)return;
    if(Date.now()-dragSeen>1000){dragGone=sideDrag;gonePeek=peekDrag;sideDrag=null;light(null);if(peekDrag){peekDrag=false;peekRelease();}return;}watch();};
  /* a sidebar row's drag, or any drag that starts in the peek (peekDrag is set by then) */
  document.addEventListener('dragstart',()=>{if(!sideDrag&&!peekDrag)return;dragSeen=Date.now();watch();});
  document.addEventListener('dragover',e=>{dragSeen=Date.now();let back=false;
    if(!sideDrag&&dragGone&&ours(e)){sideDrag=dragGone;dragGone=null;back=true;}
    if(!peekDrag&&gonePeek){peekDrag=true;gonePeek=false;back=true;}
    if(back)watch();},true);
}
/* Keys on the sidebar, while it has the focus (never in an editor, a terminal, an input, a menu or a dialog):
   Ctrl+C, Ctrl+X, Delete (Recycle Bin, after asking), Shift+Delete (permanently, after asking) on the selection
   (nothing when nothing is selected, whatever row has the focus). Ctrl+V pastes into one folder and Ctrl+Shift+N
   makes one there: a highlighted row's (the focused row when it is selected, else the lead row when it is
   selected: that folder, or a file's folder), else the sidebar's own folder. F2 renames the focused row. The key's position counts, so it also works on the Hebrew layout.
   keys: side.rename side.copy side.cut side.paste side.newdir side.clone side.delete side.purge */
document.addEventListener('keydown',e=>{
  if(!SIDE_FILES()||dialogOpen||menu||renaming||e.altKey||e.metaKey)return;
  const a=document.activeElement;if(!a?.closest?.('#tree,#deck-list')||a.matches('input,textarea,select,[contenteditable]'))return;
  /* a held key acts once (holding Delete recycles one item, not the next ones too) */
  if(e.repeat){if(e.key==='Delete'||e.key==='F2'||e.ctrlKey)e.preventDefault();return;}
  const fr=a.closest('.row'),lead=selPath&&isSel(selPath)?rowFor(selPath):null,row=fr||lead,p=row?.dataset.path;
  /* where Paste and New folder go: only ever a highlighted (selected) row, never one that only has the focus */
  const hl=fr&&isSel(fr.dataset.path)?fr:lead,into=!hl?sideDir():hl.classList.contains('dir')?hl.dataset.path:FS.parent(hl.dataset.path);
  if(e.ctrlKey&&e.shiftKey&&(e.code==='KeyN'||e.key.toLowerCase()==='n')){e.preventDefault();newFolderIn(into);return;}
  if(e.ctrlKey&&e.shiftKey&&(e.code==='KeyI'||e.key.toLowerCase()==='i')){e.preventDefault();cloneOpen(cloneDefaultDest(),{key:true});return;}
  if(e.ctrlKey&&!e.shiftKey){
    const k={KeyC:'c',KeyX:'x',KeyV:'v'}[e.code]||e.key.toLowerCase();if(k!=='c'&&k!=='x'&&k!=='v')return;
    if(k==='v'){e.preventDefault();pasteInto(into);return;}
    e.preventDefault();const ps=selItems().map(x=>x.path);if(ps.length)clipPut(ps,k==='x');return;}
  if(e.ctrlKey)return;
  /* the selection only, never a focused row that is not in it (nothing selected: nothing happens); after
     Ctrl+A the focus may be on the tree itself */
  if(e.key==='Delete'){e.preventDefault();const ps=selItems().map(x=>x.path);if(ps.length)deleteItems(ps,e.shiftKey);return;}
  if(!row)return;
  /* F2 renames the focused row, which becomes the selection */
  if(e.key==='F2'&&!e.shiftKey){e.preventDefault();if(!isSel(p)||SEL.size>1)selectRow(p);startRename(row);}
});
$('#menu-btn').addEventListener('click',()=>$('#app').classList.toggle('show-side'));
