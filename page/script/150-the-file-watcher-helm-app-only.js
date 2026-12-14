/* ---- the file watcher (Helm app only) ----
   watch_set gets the tops of activeRepos() whenever that set changes (checked 400 ms after the sidebar,
   the windows or the peek change). A change refreshes its project at once, at most once a second.
   watchKey starts as null so the first sync after a (re)load always sends, even an empty set; a failed
   watch_set clears it so the next sync tries again. watched: the tops the watcher covers; watchFailed: the
   ones it could not watch, which keep the 4 s / 15 s rule (the timer then stays at 4 s). */
let watchKey=null,watchSyncT=0,watchHits=0,watchOk=true,watchSeq=0,watched=new Set(),watchFailed=new Set();const watchWait=new Map();
const pollMs=()=>IN_TAURI&&watchOk&&!watchFailed.size?60000:4000;
function startPoll(){clearInterval(pollTimer);pollTimer=setInterval(()=>refreshChanges(),pollMs());}
function watchSoon(){if(!REAL)return;/* REAL first: it is only true once the whole script has run */clearTimeout(watchSyncT);watchSyncT=setTimeout(syncWatch,400);}
function syncWatch(){
  const tops=activeRepos().map(r=>r.top);
  /* a preview window's folder outside any git project (a static site) is watched too, for reload on save */
  for(const t of tiles){const d=t.kind==='preview'&&(t.pv.mock?FS.parent(t.pv.mock):t.pvTop);if(d&&!tops.some(x=>within(d,x)))tops.push(d);}
  const key=tops.map(t=>FS.norm(t)).sort().join('|');
  if(key===watchKey)return;watchKey=key;const seq=++watchSeq;
  const settle=f=>{if(seq!==watchSeq)return;const before=pollMs();f();if(pollMs()!==before)startPoll();};
  desktop.helm.watchSet(tops,m=>{watchHits++;watchHit(m.paths[0]||m.top);}).then(
    res=>settle(()=>{watchOk=true;watchFailed=new Set((res.failed||[]).map(t=>FS.norm(t)));
      watched=new Set(tops.map(t=>FS.norm(t)).filter(k=>!watchFailed.has(k)));
      if(watchFailed.size)log.warn('git','some projects cannot be watched',{failed:watchFailed.size});}),
    e=>settle(()=>{log.warn('git','file watcher failed',{projects:tops.length,reason:e?.message??String(e)});
      watchOk=false;watchKey=null;watched=new Set();watchFailed=new Set();}));
}
function watchHit(p){syncSoon();svChanged(p);mockWritten(p);reposGoneUnder(p,1000);const r=repoFor(p);if(!r||watchWait.has(r))return;
  watchWait.set(r,setTimeout(()=>{watchWait.delete(r);refreshFor(p);},Math.max(0,(r.at||0)+1000-Date.now())));}
function diffChg(prev,next){const g=new Set();
  for(const [k,o] of next){const p=prev.get(k);if(!p||p.st!==o.st||(o.mtime&&p.mtime!==o.mtime))g.add(o.path||k);}
  for(const [k,o] of prev)if(!next.has(k))g.add(o.path||k);return g;}
function addRepo(top,branch){
  const k=FS.norm(top);if(REPOS.has(k))return REPOS.get(k);
  const r={top,branch:branch||'',chg:new Map(),polled:false,busy:false};REPOS.set(k,r);
  /* in the app the branch comes with each status (refreshRepo) */
  if(REAL)refreshRepo(r);
  else updateBadges();
  return r;
}
async function gitInit(root){
  clearInterval(pollTimer);REPOS.clear();CHG=new Map();demoPolled=false;updateBadges();
  /* the demo's projects in the Code folder itself; the ones inside a folder (Work) are found when it is listed (findRepos) */
  if(!REAL){for(const [n,b] of Object.entries(DEMO_REPOS))if(!n.includes('/'))Object.assign(addRepo(dfull(n),b),DEMO_SYNC[n]);return refreshChanges();}
  try{const r=await desktop.childProcess.exec('git rev-parse --show-toplevel',{cwd:root,timeout:5000});
    if(r.code===0&&r.stdout.trim())addRepo(r.stdout.trim().replace(/\//g,FS.sep));}catch{}
  startPoll();watchSoon();
}
/* while listing a folder, spot the projects in it (one Rust call) */
async function findRepos(entries){
  if(!REAL){for(const e of entries){const n=e.dir&&drel(e.path),b=n&&DEMO_REPOS[n];if(b&&!REPOS.has(FS.norm(e.path)))Object.assign(addRepo(e.path,b),DEMO_SYNC[n]);}return;}
  const dirs=entries.filter(e=>e.dir&&!e.name.startsWith('.')&&e.name!=='node_modules').slice(0,80);
  const found=new Set(dirs.length?(await desktop.helm.findRepos(dirs.map(e=>e.path)).catch(()=>[])).map(p=>FS.norm(p)):[]);
  const hits=dirs.map(e=>found.has(FS.norm(e.path)));
  /* projects that come back into view get a fresh check if their last one is old */
  dirs.forEach((e,i)=>{if(!hits[i])return;const known=REPOS.get(FS.norm(e.path));if(!known)addRepo(e.path);else if(Date.now()-(known.at||0)>15000)refreshRepo(known);});
}
function updateBadges(glow){
  /* count changes per folder once (walking each changed path's parents), so each row is a lookup */
  /* FS.sep, not FS.norm(FS.sep): a real-mode norm trims trailing separators, which turns a lone one into "" (and this walk into an endless loop) */
  const ns=FS.sep,perDir=new Map(),glowDirs=new Set();
  const up=(p,fn)=>{let i=p.lastIndexOf(ns);while(i>0){p=p.slice(0,i);fn(p);i=p.lastIndexOf(ns);}};
  for(const k of CHG.keys())up(k,d=>perDir.set(d,(perDir.get(d)||0)+1));
  /* the Fleet Deck's drawer: a folder's summary by kind ("2 M", "1 A"; ? for new files), counted in the same walk */
  const deck=!!DECK?.on,kinds=deck?new Map():null,SUM={M:'M',A:'A',D:'D',U:'?'};
  if(deck)for(const [k,o] of CHG){const L=SUM[o.st]||'M';up(k,d=>{let m=kinds.get(d);if(!m)kinds.set(d,m={});m[L]=(m[L]||0)+1;});}
  const gl=glow?new Set([...glow].map(p=>FS.norm(p))):null;let bn=0;
  if(gl)for(const g of gl)up(g,d=>glowDirs.add(d));
  document.querySelectorAll('#tree .row,#deck-list .row.file').forEach(row=>{
    const k=FS.norm(row.dataset.path),dir=row.classList.contains('dir'),o=CHG.get(k),repo=dir&&REPOS.get(k);
    const inside=dir?perDir.get(k)||0:0;
    const st=dir?(inside?(repo?String(inside):deck&&kinds.get(k)?Object.entries(kinds.get(k)).map(([L,n])=>n+' '+L).join(' '):'•'):''):o?(o.st==='A'?'U':o.st):'';if(repo)bn=Math.max(bn,st.length);
    row.classList.toggle('repo',!!repo);const br=row.querySelector('.br');br.textContent=repo?repo.branch:'';br.dataset.tip=repo?'Git project, branch '+repo.branch:'';
    row.classList.toggle('chg',!dir&&!!st);row.classList.toggle('new',st==='U');row.classList.toggle('gone',st==='D');row.classList.toggle('has-chg',dir&&!!st);
    row.querySelector('.badge').textContent=st;row.querySelector('.badge').dataset.tip=repo&&inside?inside+' changed files':'';
    if(gl&&(gl.has(k)||(dir&&glowDirs.has(k)))){row.classList.remove('glow');void row.offsetWidth;row.classList.add('glow');}
  });
  $('#tree').style.setProperty('--bn',bn);
  /* the deck's meta row counts the projects with changes (its tooltip says so); the tree counts files */
  const cc=$('#chg-count'),n=DECK?.on?[...REPOS.values()].filter(r=>(REAL?r.chg.size:repoChanges(r).length)>0).length:[...CHG.values()].length;cc.textContent=n?n+' changed':'';
  cc.dataset.tip=n?(DECK?.on?n+(n>1?' projects have':' project has')+' changes not committed':n+' changed files'):'';
  renderRail();watchSoon();ckPaint();wgPaintAll();
  /* Ship starts over for a project that has something new to ship */
  try{shipSync();}catch{}
}

