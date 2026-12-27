/* ==================== git in the window (round 25, variant 1 "Chip") ====================
   A chip in every terminal and Claude window's bar shows the project's branch, what is ahead / behind its remote and a
   dot for uncommitted changes. It reads REPOS (painted from updateBadges, never polled). A click opens the git menu:
   Pull, Push, Fetch, then "Switch branch" and "Merge <branch> into", each a sub-menu of branches.
   git runs through Ship's git (the app's git_run: no shell, never a force-push, never discards changes); a switch while
   a Claude window works in the project asks first. The log gets git subcommands and exit codes only. */
const WG_IC={
  br:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="4.5" cy="3.5" r="1.6"/><circle cx="4.5" cy="12.5" r="1.6"/><circle cx="11.5" cy="5.5" r="1.6"/><path d="M4.5 5.1v5.8M11.5 7.1c0 2.4-2 3.2-5.6 4.3"/></svg>',
  pull:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v9M4.5 8 8 11.5 11.5 8M3 14h10"/></svg>',
  push:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.5v-9M4.5 8 8 4.5 11.5 8M3 2h10"/></svg>',
  fetch:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3"/></svg>',
  merge:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="4.5" cy="3.5" r="1.6"/><circle cx="4.5" cy="12.5" r="1.6"/><circle cx="11.5" cy="12.5" r="1.6"/><path d="M4.5 5.1v5.8M5.6 4.6c1 3.4 3.4 4.9 5.9 6.3"/></svg>',
  check:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5"/></svg>'};
/* at most this many branches in a sub-menu, most recent commit first */
const WG_LOCAL=14,WG_REMOTE=8;
function wgChip(t){
  const b=document.createElement('button');b.type='button';b.className='wg';b.hidden=true;b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded','false');
  b.addEventListener('pointerdown',e=>e.stopPropagation());
  b.addEventListener('click',e=>{e.stopPropagation();wgMenu(t);});
  (t.el.querySelector('.bar .adm')||t.el.querySelector('.bar .sh')).after(b);t.wg=b;wgPaint(t);
}
function wgRepo(t){return t.cwd?repoFor(t.cwd):null;}
const wgCount=r=>REAL?r.chg.size:repoChanges(r).length;
/* a project with more than one branch to push (Settings > Pushing): how far each other one is behind the first, as last
   fetched; at most once a minute per project, from wgPaint */
const WG_COMP=new Map();
async function wgCompanion(r){
  const br=r?convFor(r.top)?.br||[]:[];if(!REAL||br.length<2||r.branch!==br[0])return;
  const k=FS.norm(r.top),c=WG_COMP.get(k);if(c&&Date.now()-c.at<60000)return;
  const next={at:Date.now(),list:c?.list||[]};WG_COMP.set(k,next);
  const list=[];for(const b of br.slice(1)){
    try{const g=await desktop.nova.gitRun(r.top,['rev-list','--count','origin/'+b+'..origin/'+br[0]],5000);
      const n=g.code===0?+String(g.stdout).trim():0;if(n>0)list.push([b,n]);}catch{}}
  next.list=list;wgPaintAll();
}
/* what needs attention beyond ahead and behind (round 28 variant A): [class, text], w yellow, e red */
function wgWarns(r){
  if(!r||!r.branch||r.upstream==null)return [];
  const out=[],x=rmOf(r),c=WG_COMP.get(FS.norm(r.top));
  if(!r.upstream)out.push(['w','no upstream']);
  if(x&&Date.now()-(x.okAt||x.at||0)<RM_STALE)for(const [n,v] of [['CI',x.ci],['deploy',x.deploy]]){
    if(v?.state==='fail')out.push(['e',n+' failed']);else if(v?.state==='running')out.push(['w',n+' running']);}
  if(c&&r.branch===convFor(r.top)?.br[0])for(const [b,n] of c.list)out.push(['w',b+' ↓'+n]);
  return out;
}
function wgPaint(t){
  const b=t.wg;if(!b)return;const r=wgRepo(t),br=r?.branch||'';
  if(!br){b.hidden=true;b.dataset.k='';wgWarnPaint(t,[]);return;}
  wgCompanion(r);
  const n=wgCount(r),warns=wgWarns(r),key=[br,r.ahead||0,r.behind||0,n,!!r.wgBusy,warns.join(';')].join('|');
  if(b.dataset.k===key)return;b.dataset.k=key;b.hidden=false;
  b.innerHTML=WG_IC.br+'<span class="nm"></span>'+(r.ahead?`<span class="up">↑${r.ahead}</span>`:'')+(r.behind?`<span class="dn">↓${r.behind}</span>`:'')+(n?'<i class="dot"></i>':'');
  b.querySelector('.nm').textContent=br;b.classList.toggle('busy',!!r.wgBusy);
  const tip='Git: '+br+(r.ahead?', '+r.ahead+' to push':'')+(r.behind?', '+r.behind+' to pull':'')+(n?', '+n+' changed file'+(n>1?'s':''):'')+warns.map(w=>', '+w[1]).join('')+'. Click for pull, push, switch and merge';
  b.dataset.key='win.git';b.dataset.tl=tip;hkHint(b);b.setAttribute('aria-label',tip);wgWarnPaint(t,warns);
}
/* the warning pills sit right after the chip; a click opens the same git menu */
function wgWarnPaint(t,warns){
  let box=t.wgW;
  if(!warns.length){if(box)box.hidden=true;return;}
  if(!box){box=document.createElement('span');box.className='wg-w';box.addEventListener('pointerdown',e=>e.stopPropagation());
    box.addEventListener('click',e=>{e.stopPropagation();wgMenu(t);});t.wg.after(box);t.wgW=box;}
  box.hidden=false;box.innerHTML=warns.map(([c,x])=>`<i class="${c}">${esc(x)}</i>`).join('');
}
function wgPaintAll(){for(const t of tiles)if(t.wg)wgPaint(t);}
/* remote of the branch's upstream ("origin/main" -> "origin"), else origin */
const wgRemote=r=>(r.upstream||'').split('/')[0]||'origin';
function wgMenu(t){
  const id='wg:'+t.aid;if(menu?.dataset.from===id){closeMenu();return;}
  const r=wgRepo(t);if(!r?.branch)return;const br=r.branch,rc=t.wg.getBoundingClientRect();
  const keep=f=>{f.keep=true;return f;};
  const m=openMenu(rc.left,rc.bottom+6,{title:baseName(r.top)+' · '+br,noShells:true,groups:[
    {title:'',items:[
      [WG_IC.pull,'Pull','#30D158',()=>wgPull(r),r.behind?'↓'+r.behind+' to pull':'','wg.pull'],
      [WG_IC.push,'Push','#64D2FF',()=>wgPush(r),r.ahead?'↑'+r.ahead+' to push':r.upstream?'':'new on '+wgRemote(r),'wg.push'],
      [WG_IC.fetch,'Fetch','#98989D',()=>wgFetch(r),'']]},
    {title:'',items:[
      [WG_IC.br,'Switch branch','#BF5AF2',keep(b=>wgSub(t,r,b,'switch')),'›'],
      [WG_IC.merge,'Merge '+br+' into','#FF9F0A',keep(b=>wgSub(t,r,b,'merge')),'›']]}]});
  m.dataset.from=id;t.wg.setAttribute('aria-expanded','true');m._closed=()=>t.wg.setAttribute('aria-expanded','false');
  /* resting on a sub-menu item opens it; resting on another item closes it */
  let hov=0;
  m.addEventListener('pointerover',e=>{const b=e.target.closest('.mi');if(!b)return;clearTimeout(hov);
    if(b.dataset.keep)hov=setTimeout(()=>{if(menu===m&&subMenu?.dataset.at!==b.textContent)b.click();},140);
    else if(subMenu)closeSub();});
  m.addEventListener('pointerleave',()=>clearTimeout(hov));
  /* keys: app.submenu */
  m.addEventListener('keydown',e=>{const b=e.target.closest?.('.mi');if(e.key==='ArrowRight'&&b?.dataset.keep){e.preventDefault();b.click();}});
}
/* the branches, from one git call each (local with ahead / behind, then remote ones with no local branch) */
function wgParse(local,remote){
  const loc=[];for(const line of String(local).replace(/\r/g,'').split('\n')){
    const m=line.match(/^([* +]) (\S+)\s+[0-9a-f]+ (?:\[([^\]]*)\])?/);if(!m||m[2].startsWith('('))continue;
    if(m[1]==='+')continue;/* checked out in another worktree: git would refuse */
    const tr=m[3]||'';loc.push({name:m[2],cur:m[1]==='*',ahead:+(tr.match(/ahead (\d+)/)?.[1]||0),behind:+(tr.match(/behind (\d+)/)?.[1]||0)});}
  const have=new Set(loc.map(b=>b.name)),rem=[];
  for(const line of String(remote).replace(/\r/g,'').split('\n')){const n=line.trim();if(!n||n.includes(' -> '))continue;
    const short=n.slice(n.indexOf('/')+1);if(n.includes('/')&&!have.has(short))rem.push(n);}
  return{local:loc,remote:rem};
}
async function wgBranches(r){
  if(r.wgList&&Date.now()-r.wgList.at<10000)return r.wgList.list;
  const [a,b]=await Promise.all([shipGit.run(r.top,['branch','-vv','--sort=-committerdate'],15000),shipGit.run(r.top,['branch','-r','--sort=-committerdate'],15000)]);
  if(a.code!==0)throw a;
  const list=wgParse(a.out,b.code!==0?'':b.out);r.wgList={at:Date.now(),list};return list;
}
async function wgSub(t,r,b,kind){
  if(subMenu?.dataset.at===b.textContent)return;
  let list;try{list=await wgBranches(r);}catch(e){log.warn('git','window git could not list branches',{code:e?.code??null});toast('Could not list the branches');return;}
  if(!menu||!menu.contains(b))return;
  const ab=x=>[x.ahead?'↑'+x.ahead:'',x.behind?'↓'+x.behind:''].filter(Boolean).join(' ');
  const loc=list.local.slice(0,WG_LOCAL),more=list.local.length-loc.length;let groups,title;
  if(kind==='switch'){const n=wgCount(r);
    title=n?'Switch branch ('+n+' changed file'+(n>1?'s':'')+' come along)':'Switch branch';
    /* wg.switch: Nova AI's pick of a branch asks first (NOVA_PRESS_ASK); the current one does nothing */
    groups=[{title:'',items:loc.map(x=>[x.cur?WG_IC.check:'',x.name,x.cur?'#30D158':'#98989D',()=>{if(!x.cur)wgSwitch(r,x.name);},x.cur?'current':ab(x),x.cur?'':'wg.switch'])}];
    if(list.remote.length)groups.push({title:'Remote',items:list.remote.slice(0,WG_REMOTE).map(n=>['',n,'#98989D',()=>wgSwitch(r,n.slice(n.indexOf('/')+1)),'','wg.switch'])});}
  else{title='Merge '+r.branch+' into';
    const into=loc.filter(x=>!x.cur);
    groups=[{title:'',items:into.length?into.map(x=>[WG_IC.merge,x.name,'#FF9F0A',()=>wgMerge(r,x.name),ab(x)]):[['','No other local branch','#98989D',()=>{},'']]}];}
  if(more>0)groups.push({title:more+' older branch'+(more>1?'es':'')+' not shown',items:[]});
  const rc=b.getBoundingClientRect(),s=openMenu(rc.right-4,rc.top-6,{sub:true,title,noShells:true,groups});
  s.dataset.at=b.textContent;
}
/* switching or merging changes the files under a working Claude window: ask first; never while Ship runs there */
async function wgSafe(r){
  if(SHIPS.get(FS.norm(r.top))?.st==='running'){toast('Ship is running in '+baseName(r.top));return false;}
  const busy=shipAgents(r.top);if(!busy.length)return true;
  return await askChoice('Claude is working in '+baseName(r.top),'Changing the branch changes the files under it. Go on anyway?',[['cancel','Cancel',false,true],['go','Go on',true]])==='go';
}
/* the outcome, for Nova AI (the menu ignores it): {ok:true, msg}, or {ok:false} with busy, cancelled (fn answered '':
   a question said no) or failed (r.wgFailing while its dialog is up) */
async function wgDo(r,label,fn){
  if(r.wgBusy){toast('Git is still busy in '+baseName(r.top));return{ok:false,busy:true};}
  r.wgBusy=true;r.wgList=null;wgPaintAll();toast(label+'...');let step='',out;
  const g=async(args,ms=120000)=>{step=args[0];const x=await shipGit.run(r.top,args,ms);log.info('git','window git',{cmd:args[0],code:x.code});return x;};
  try{const msg=await fn(g);if(msg)toast(msg);out=msg?{ok:true,msg}:{ok:false,cancelled:true};}
  catch(e){log.warn('git','window git failed',{cmd:step,code:e?.code??null});out={ok:false,failed:true};r.wgFailing=true;
    try{await askChoice(label+' did not finish',e?.hint||'What git said:',[['ok','OK',true]],surface,null,tailOf(e?.out??e?.message??String(e),14)||'(no output)');}
    finally{r.wgFailing=false;}}
  finally{r.wgBusy=false;r.wgList=null;await refreshFor(r.top);wgPaintAll();}
  return out;
}
async function wgFetch(r){await wgDo(r,'Fetching '+wgRemote(r),async g=>{const x=await g(['fetch','-q',wgRemote(r)]);if(x.code!==0)throw x;return 'Fetched '+wgRemote(r);});}
async function wgPull(r){
  if(!r.upstream){toast(r.branch+' has no remote branch to pull from. Push it first');return{ok:false};}
  const up=r.upstream,br=r.branch;
  return await wgDo(r,'Pulling into '+br,async g=>{
    let x=await g(['fetch','-q',wgRemote(r)]);if(x.code!==0)throw x;
    x=await g(['merge','--ff-only',up]);
    if(x.code===0)return /up.to.date/i.test(x.out)?br+' is up to date':'Pulled into '+br;
    if(!/fast-forward/i.test(x.out))throw x;
    /* both sides moved: a merge commit only with a yes */
    if(await askChoice(br+' and '+up+' have both moved','Merge '+up+' into '+br+'? That makes a merge commit.',[['cancel','Cancel'],['merge','Merge',true]])!=='merge')return '';
    x=await g(['merge','--no-edit',up]);
    if(x.code!==0)throw{...x,hint:/CONFLICT/.test(x.out)?'git stopped on conflicts. Finish the merge in a terminal (git status lists the files), or run git merge --abort.':''};
    return 'Merged '+up+' into '+br;});
}
async function wgPush(r){
  const br=r.branch,rem=wgRemote(r),same=r.upstream===rem+'/'+br;
  /* no upstream yet: push and track it; an upstream named differently: git's own push */
  const args=!r.upstream?['push','-u',rem,br]:same?['push',rem,br]:['push'];
  await wgDo(r,'Pushing '+br,async g=>{const x=await g(args,PUSH_MS);if(x.code!==0)throw x;return 'Pushed '+br;});
}
async function wgSwitch(r,name){
  if(!(await wgSafe(r)))return{ok:false,cancelled:true};
  return await wgDo(r,'Switching to '+name,async g=>{const x=await g(['checkout',name]);if(x.code!==0)throw x;if(!REAL)r.branch=name;capCount('sw');return 'On '+name;});
}
async function wgMerge(r,into){
  const from=r.branch;
  if(wgCount(r)){await askChoice('Commit your changes first','Merging into '+into+' switches branches, so '+baseName(r.top)+' needs a clean working tree. Commit or stash your changes, then try again.',[['ok','OK',true]]);return;}
  if(!(await wgSafe(r)))return;
  const c=await askChoice('Merge '+from+' into '+into+'?','Nova switches to '+into+', merges '+from+' into it, and switches back to '+from+'.',[['cancel','Cancel'],['push','Merge and push '+into],['merge','Merge',true]]);
  if(c!=='merge'&&c!=='push')return;
  await wgDo(r,'Merging '+from+' into '+into,async g=>{
    let x=await g(['checkout',into]);if(x.code!==0)throw x;
    x=await g(['merge','--no-edit',from]);
    if(x.code!==0){
      if(/CONFLICT/.test(x.out))throw{...x,hint:'git stopped on conflicts. You are on '+into+' with the merge half done: finish it in a terminal (git status lists the files) or run git merge --abort, then switch back to '+from+'.'};
      await g(['checkout',from]);throw x;}
    if(c==='push'){x=await g(['push',wgRemote(r),into],PUSH_MS);if(x.code!==0){await g(['checkout',from]);throw{...x,hint:'The merge is done but the push did not go through. You are back on '+from+'.'};}}
    x=await g(['checkout',from]);if(x.code!==0)throw{...x,hint:'The merge is done, but Nova could not switch back to '+from+'.'};
    return 'Merged '+from+' into '+into+(c==='push'?' and pushed it':'');});
}

