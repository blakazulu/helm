/* ---- git changes popover: right of the sidebar (or the rail, or the peek), its nub pointing at the project.
   A chip shows it after 120 ms, a project row after 300 ms; moving to another project slides it there. ---- */
let gA=null,gPending=null,gT=0,gH=0;
const gitTarget=t=>t?.closest?.('#rail .chip,#tree .row.repo,#deck-list .pcard,#deck-list .chg-pill,.chg-more')||null;
const anchorTop=a=>a.dataset.top||a.dataset.path;
const DEMO_SYNC={'nebula-app':{upstream:'origin/main',ahead:2,behind:0},'orbit-api':{upstream:'origin/dev',ahead:0,behind:3},'pixel-notes':{upstream:'origin/main',ahead:0,behind:0}};
const DEMO_LAST={'nebula-app':{hash:'a41c9e2',subject:'feat: orbit view for the dashboard',when:'2 hours ago'},'orbit-api':{hash:'7d03f1b',subject:'fix: health check timeout',when:'yesterday'},'pixel-notes':{hash:'e19b7a0',subject:'chore: tidy the note list',when:'3 days ago'}};
/* a clean project's last commit, asked when its popover opens and kept for 30 s */
async function lastCommit(r){
  if(r.last&&Date.now()-r.last.at<30000)return r.last.v;
  let v=null;
  try{if(!REAL)v=DEMO_LAST[baseName(r.top)]||null;
    else v=await desktop.helm.lastCommit(r.top);
  }catch(e){log.warn('git','last commit failed',{reason:e?.message??String(e)});}
  r.last={at:Date.now(),v};return v;
}
const G_ORDER={M:0,A:1,D:2,U:3};
function gitHTML(r){
  const name=baseName(r.top),MAX=8,cls=st=>st==='U'?'Q':st,letter=st=>st==='U'?'?':st;
  const files=repoChanges(r).sort((a,b)=>(G_ORDER[a.st]??4)-(G_ORDER[b.st]??4)||NAME_CMP.compare(a.path,b.path));
  const remote=r.upstream?r.upstream.split('/')[0]:'';
  const sync=r.upstream?(r.ahead||r.behind?`${r.ahead?`<span class="up">↑ ${r.ahead} ahead</span>`:''}${r.behind?`<span class="dn">↓ ${r.behind} behind</span>`:''}`:`<span>In sync with ${esc(remote)}</span>`):'<span>No remote branch</span>';
  const rel=p=>p.slice(r.top.length+1).replace(/\\/g,'/');
  const body=files.length
    ?`<div class="g-sec">${files.length} changed file${files.length>1?'s':''}</div><div class="g-list">${files.slice(0,MAX).map(f=>{const rp=rel(f.path),n=baseName(f.path),d=rp.includes('/')?rp.slice(0,rp.lastIndexOf('/')):'';
      return `<div class="g-row ${cls(f.st)}" data-path="${esc(f.path)}" data-tip="${esc(rp)}"><span class="ic">${fileIcon(n,false)}</span><span class="nm">${esc(n)}</span><span class="dir"><bdi>${esc(d)}</bdi></span><span class="st ${cls(f.st)}">${letter(f.st)}</span></div>`;}).join('')}</div>${files.length>MAX?`<div class="g-more">+${files.length-MAX} more</div>`:''}`
    :`<div class="g-clean"><b>No changes</b><span class="cm"></span><span class="tm"></span></div>`;
  /* Ship, per project (the cockpit's sheet opens at it) */
  const c=convFor(r.top),br=c?.br.length?c.br:[r.branch||''];
  const ship=files.length||r.ahead?`<div class="g-ship"><span>${esc(br.filter(Boolean).join(' then '))}</span><span class="sp"></span><button class="mini pri" data-ship="${esc(r.top)}">Ship</button></div>`:'';
  return `<div class="gin"><div class="g-head">${projChip(name,r.top)}<b>${esc(name)}</b>${r.branch?`<span class="br">${esc(r.branch)}</span>`:''}</div>${rmHTML(r)}<div class="g-sync">${sync}</div>${body}${ship}</div>`;
}
function placeGit(a,fresh){
  const host=a.closest('.rpeek')||sideEl,hr=host.getBoundingClientRect(),ar=a.getBoundingClientRect(),rr=app.getBoundingClientRect();
  const left=hr.right-rr.left+10,cy=ar.top+ar.height/2-rr.top,H=gpEl.offsetHeight;
  const top=clamp(12,cy-26,Math.max(12,rr.height-12-H)),ny=clamp(14,cy-top,H-14);
  if(fresh)gpEl.style.transition='none';
  gpEl.style.translate=`${left}px ${top}px`;gpEl.style.setProperty('--ny',ny+'px');
  if(fresh){void gpEl.offsetWidth;gpEl.style.transition='';}
}
function showGit(a,refresh){
  const r=REPOS.get(FS.norm(anchorTop(a)));if(!r){hideGit();return;}
  /* a project nothing looked at for a minute: is it still there? If not it leaves REPOS, and the popover closes with it */
  if(!refresh&&repoStale(r))repoGone(r);
  gPending=null;const fresh=!gA&&!refresh;if(gA!==a){gA?.classList.remove('gh');gA=a;a.classList.add('gh');}
  gpEl.dataset.top=r.top;gpEl.innerHTML=gitHTML(r);placeGit(a,fresh);gpEl.classList.add('on');
  if(gpEl.querySelector('.g-clean'))lastCommit(r).then(c=>{const cl=gpEl.querySelector('.g-clean');if(!c||!cl||gpEl.dataset.top!==r.top)return;
    cl.querySelector('.cm').innerHTML=`<code>${esc(c.hash)}</code>${esc(c.subject)}`;cl.querySelector('.tm').textContent='Last commit '+c.when;placeGit(gA||a,false);});
}
function hideGit(){
  clearTimeout(gT);clearTimeout(gH);gPending=null;if(!gA)return;
  const inPeek=rpeekEl.contains(gA);gA.classList.remove('gh');gA=null;gpEl.classList.remove('on');
  if(inPeek)rp.release();
}
app.addEventListener('pointerover',e=>{
  /* a dev server's dot or port on the chip or row has its own card (round 11) */
  if(e.target.closest?.('[data-svk]'))return;
  const a=gitTarget(e.target);if(!a||cpAnchor||sideBusy()||menu||dialogOpen)return;
  if(a.closest('#rail')&&!SIDE.collapsed)return;
  clearTimeout(gH);if(gA===a||gPending===a)return;
  clearTimeout(gT);
  if(gA)showGit(a);   /* already open: swap the content and slide, no close and reopen */
  else{gPending=a;gT=setTimeout(()=>{if(a.isConnected&&!sideBusy())showGit(a);},a.classList.contains('chip')?120:300);}
});
app.addEventListener('pointerout',e=>{
  const a=gitTarget(e.target);if(!a||a.contains(e.relatedTarget))return;
  const to=e.relatedTarget;if(to&&(gpEl.contains(to)||gitTarget(to)))return;
  clearTimeout(gT);gPending=null;clearTimeout(gH);gH=setTimeout(hideGit,180);
});
gpEl.addEventListener('pointerenter',()=>clearTimeout(gH));
gpEl.addEventListener('pointerleave',e=>{if(gitTarget(e.relatedTarget))return;clearTimeout(gH);gH=setTimeout(hideGit,180);});
gpEl.addEventListener('click',e=>{
  const rb=e.target.closest('[data-rm]'),rr=REPOS.get(FS.norm(gpEl.dataset.top||''));
  if(rb&&rr){const k=rb.dataset.rm;if(k==='refresh'){rb.textContent='checking…';rmPoll(true,rr.top);}else if(k==='logs')rmOpen(rmOf(rr)?.ci?.url);else if(k==='why'){hideGit();rp.hide();rmAskWhy(rr);}return;}
  const ru=e.target.closest('.rm-tile[data-url]');if(ru){rmOpen(ru.dataset.url);return;}
  const sb=e.target.closest('[data-ship]');if(sb){const top=sb.dataset.ship;hideGit();rp.hide();openShip(top);return;}
  const row=e.target.closest('.g-row');
  if(row){const p=row.dataset.path;row.classList.remove('pulse');void row.offsetWidth;row.classList.add('pulse');hideGit();rp.hide();openPeek(p,{tab:'Diff'});return;}
  if(e.target.closest('.g-more,.g-head .chip')){const top=gpEl.dataset.top;hideGit();openProject(top);}
});

