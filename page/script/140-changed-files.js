/* ==================== changed files ==================== */
/* Every git project found in the sidebar (the root's own repo, plus any folder holding a .git) is
   tracked on its own; CHG is the union of all their changes. Polling rotates through projects. */
const REPOS=new Map();             /* normalized top -> {top, branch, chg:Map, polled, busy} */
let pollTimer=0,demoPolled=false;
const repoFor=p=>{const k=FS.norm(p);let best=null;for(const [rk,r] of REPOS)if((k===rk||k.startsWith(rk+FS.sep))&&(!best||rk.length>FS.norm(best.top).length))best=r;return best;};
function rebuildChg(){CHG=new Map();for(const r of REPOS.values())for(const [k,o] of r.chg)CHG.set(k,o);}
/* one project's changes: normalized path -> {st, path, mtime}, or null when git cannot answer.
   One Rust call (git status plus the file times). */
async function statusOf(r){
  const s=await desktop.nova.gitStatus(r.top),next=new Map();
  /* the branch comes with every status, so a checkout outside Nova updates the pill */
  if(s.branch)r.branch=s.branch;
  r.upstream=s.upstream||'';r.ahead=s.ahead||0;r.behind=s.behind||0;
  for(const e of s.entries){const o={st:e.st,path:e.path};if(e.mtimeMs!=null)o.mtime=e.mtimeMs;next.set(FS.norm(e.path),o);}
  return next;
}
async function refreshRepo(r){
  /* in the app, a change the watcher reports while a check runs gets a check of its own right after; a caller that
     waits (refreshFor: Nova AI's ship, a save) waits for that one, so it never reads the status from before it asked */
  if(r.busy){r.again=true;return r.nextP||(r.nextP=new Promise(res=>{r.nextRes=res;}));}r.busy=true;r.at=Date.now();const t0=r.at;
  try{
    const was=r.ahead||0,wasBr=r.branch;const next=await statusOf(r);if(!next)return;
    /* statusAt: when the status now shown was asked for (Ship ignores one asked before it finished) */
    const glow=diffChg(r.chg,next),first=!r.polled;r.polled=true;r.chg=next;r.statusAt=t0;rebuildChg();
    updateBadges(first?null:glow);if(!first)glow.forEach(fileChanged);rmPushed(r,was,wasBr);
  }catch{
    /* the project's folder is gone (deleted or moved outside Nova): stop checking it, or every check would fail and log
       for as long as a window there stays open; the sidebar finds it again if it comes back */
    if(REAL&&REPOS.get(FS.norm(r.top))===r&&!repoMoving(r)&&await repoLost(r,r.top,'top')&&!repoMoving(r)){r.again=false;log.info('git','project folder gone, no longer checked');moveRepos(r.top,null);}
    /* the folder is there but its .git is gone (git deinit, a re-clone under way): the same, or every change in it
       (one a second while files are deleted) runs a status that fails; findRepos adds it again once it has a .git */
    else if(REAL&&REPOS.get(FS.norm(r.top))===r&&!repoMoving(r)&&await repoLost(r,r.top+FS.sep+'.git','git')&&REPOS.get(FS.norm(r.top))===r&&!repoMoving(r)){r.again=false;log.info('git','project is no longer a git project, no longer checked');
      /* only this one: a project inside it keeps its own .git */
      REPOS.delete(FS.norm(r.top));rebuildChg();updateBadges();watchSoon();}
  }finally{
    r.busy=false;const res=r.nextRes;r.nextP=r.nextRes=null;
    /* a project dropped above (r.again cleared) has no check after: its waiters go on at once */
    if(r.again){r.again=false;const p=refreshRepo(r);if(res)p.finally(res);}else res?.();
  }
}
/* Which projects need checking, and how often:
   - only "active" ones: the sidebar root's repo, a project row you can see, or one with a window or peek in it;
   - every 4 s while a terminal in it is working, every 15 s otherwise, and idle ones only while Nova has focus;
   - right away when a terminal in it goes quiet, when Nova regains focus, or when you save (refreshFor).
   In the Nova app (Tauri) a file watcher on the active projects calls refreshFor(path) on every change,
   and the timer runs every 60 s instead of 4 s as a safety net (4 s again if the watcher cannot start). */
const inRepo=(r,p)=>{if(!p)return false;const k=FS.norm(r.top),q=FS.norm(p);return q===k||q.startsWith(k+FS.sep);};
function activeRepos(){
  /* the Fleet Deck: the cards while the deck view shows, the drawer's rows (and its project) while the drawer does */
  const shown=new Set();document.querySelectorAll(DECK?.on&&DECK.view==='deck'?'#deck-list .pcard.repo':'#tree .row.repo').forEach(row=>{if(row.offsetParent)shown.add(FS.norm(row.dataset.path));});
  if(DECK?.on&&DECK.top)shown.add(FS.norm(DECK.top));
  return [...REPOS.values()].filter(r=>inRepo(r,rootPath)||shown.has(FS.norm(r.top))||tiles.some(t=>inRepo(r,t.cwd||t.path||t.pvTop))||(peek&&inRepo(r,peek.path)));
}
async function refreshChanges(force){
  if(!REAL){const next=demoChanges(),first=!demoPolled;demoPolled=true;const glow=diffChg(CHG,next);CHG=next;updateBadges(first?null:glow);if(!first)glow.forEach(fileChanged);return;}
  if(document.hidden)return;
  const now=Date.now(),focused=document.hasFocus();
  const due=activeRepos().filter(r=>{const busy=tiles.some(t=>t.state==='busy'&&inRepo(r,t.cwd));
    /* a project the watcher covers only needs the slow safety net */
    let every=busy?4000:focused?15000:Infinity;if(watched.has(FS.norm(r.top)))every=Math.max(every,50000);return force?now-(r.at||0)>2500:now-(r.at||0)>=every;});
  for(const r of due.slice(0,6))await refreshRepo(r);
}
/* A project whose folder is gone (deleted, moved or renamed outside Nova) leaves REPOS, and with it the rail. refreshRepo
   only ever looks at an active project, and one without a row or a window is not active: it would keep its chip, with its
   last changes, until a restart. So each of these asks once whether a project's top is still there (one exists call, nothing
   on a timer of its own): a listing that lost a folder's row (patchDir), a watcher event at or above a top (watchHit), and
   the rail or the changes popover showing a project nothing has looked at for a minute (renderRail, showGit). */
const REPO_STALE=60000,repoStale=r=>Date.now()-Math.max(r.at||0,r.seen||0)>REPO_STALE;
/* Is path p of project r (its top, k 'top'; its .git, k 'git') gone for good? Rust answers there, gone or unknown: a
   drive or share that does not answer (a network drive that dropped, a removable drive that is out) is unknown, and so
   is a question Windows refused. Only "gone" counts, and on anything but a fixed disk only the second "gone", at least
   REPO_MISS after the first (r.miss): a project is never dropped because nobody could tell. */
const REPO_MISS=60000;
async function repoLost(r,p,k){
  const s=await desktop.fs.state(p).catch(()=>null),m=r.miss||(r.miss={});
  if(s?.state==='there'){m[k]=0;return false;}
  if(s?.state!=='gone')return false;
  if(s.fixed)return true;
  if(!m[k]){m[k]=Date.now();return false;}
  return Date.now()-m[k]>=REPO_MISS;
}
/* Nova itself is moving, renaming or deleting the project's folder or one above it (busyOps): the old place is empty
   before followMove has taken the project to the new one, so nothing drops it meanwhile */
const repoMoving=r=>busyOps.some(b=>b.deep&&within(r.top,b.path));
async function repoGone(r){
  if(!REAL||r.asking||REPOS.get(FS.norm(r.top))!==r||repoMoving(r))return false;r.asking=true;r.seen=Date.now();
  try{
    if(!(await repoLost(r,r.top,'top'))||REPOS.get(FS.norm(r.top))!==r||repoMoving(r))return false;
    log.info('git','project folder gone, dropped');moveRepos(r.top,null);return true;
  }finally{r.asking=false;}
}
/* The safety net for projects that went without a trace: every project nothing has looked at for a minute is asked
   about in one pass, one a frame (each is one call to Rust), and each at most once a minute. One pass at a time. */
let repoSweeping=false;
function repoSweep(){
  if(!REAL||repoSweeping)return;
  const list=[...REPOS.values()].filter(repoStale);if(!list.length)return;
  repoSweeping=true;let i=0;
  const step=()=>{if(i>=list.length){repoSweeping=false;return;}repoGone(list[i++]);requestAnimationFrame(step);};
  requestAnimationFrame(step);
}
/* the projects at or under p; gap: not one asked about within that many ms (the watcher reports in bursts) */
function reposGoneUnder(p,gap){if(!REAL)return;for(const r of [...REPOS.values()])if(within(r.top,p)&&!(gap&&Date.now()-(r.seen||0)<gap))repoGone(r);}
const soon=new Map();
function refreshSoon(p){if(!REAL)return;const r=repoFor(p);if(!r)return;clearTimeout(soon.get(r));soon.set(r,setTimeout(()=>{soon.delete(r);refreshRepo(r);},400));}
window.addEventListener('focus',()=>{if(REAL){refreshChanges(true);railSoon();}});
document.addEventListener('visibilitychange',()=>{if(REAL&&!document.hidden)refreshChanges(true);});
const refreshFor=async p=>{if(!REAL)return refreshChanges();const r=repoFor(p);if(r)await refreshRepo(r);};
