/* ==================== Ship ====================
   One Ship action per project that follows its push convention (Settings > Pushing, prefilled from the user's rules):
   changelog check (a warning, never a stop), commit all (only with a message you typed, after showing the files),
   pull (git pull --rebase from origin; a failed one is undone with git rebase --abort), push, merge into the second
   branch and push it, then git rev-list 0 0 for every branch involved. Each step shows its output and stops on
   failure with Retry (a failed pull also offers Hand to Claude). Run here, or Hand to Claude (an agent window in the
   project gets SHIP_ASK: pull the latest changes, commit all changes, then push).
   git runs directly (Nova app: git_run, no shell, never a force-push); the log gets commands and exit codes only. */
const SHIP_KEY='canvas-terminal-ship';
const SHIP_DEFAULT=[
  {p:'songhunt',br:'master, staging',before:'npm run bump-version',twice:false},
  {p:'poc',br:'main, staging',before:'',twice:false},
  {p:'aiemd_platform',br:'main, dev',before:'',twice:false},
  {p:'home',br:'main, dev',before:'',twice:false},
  {p:'ScalpelPDF',br:'main',before:'',twice:true},
  {p:'sh-overwolf',br:'main',before:'',twice:false},
  {p:'showcase',br:'main',before:'',twice:false},
  {p:'Rainmeter',br:'main',before:'',twice:false}];
let SHIPCONV=(()=>{const s=store.get(SHIP_KEY);return Array.isArray(s)?s:SHIP_DEFAULT.map(r=>({...r}));})();
/* a row names a project by its folder name, or by its full path (a path match wins) */
function convFor(top){
  const n=baseName(top).toLowerCase(),key=FS.norm(top),isPath=x=>/[\\/]/.test(String(x.p||''));
  const r=SHIPCONV.find(x=>isPath(x)&&FS.norm(String(x.p).trim())===key)||SHIPCONV.find(x=>!isPath(x)&&String(x.p||'').trim().toLowerCase()===n);
  if(r)return{br:String(r.br||'').split(',').map(s=>s.trim()).filter(Boolean),before:String(r.before||'').trim(),twice:!!r.twice,row:true};
  /* the demo's sample project shows a two-branch convention */
  if(!REAL&&n==='nebula-app')return{br:['main','staging'],before:'',twice:false,row:false};
  return null;
}
const SHIPS=new Map();
const shipOf=top=>{const k=FS.norm(top);let s=SHIPS.get(k);if(!s){s={top,st:'ready',steps:[],i:0,msg:'',mode:'direct',done:null};SHIPS.set(k,s);}return s;};
const SHIP_MODE={v:'direct'};
/* something to ship: changes, or commits ahead of the upstream beyond what the last Ship left (a branch tracking
   another remote stays ahead of it after Ship pushed to origin) */
const repoDirty=r=>{if(!r)return false;const s=SHIPS.get(FS.norm(r.top));return repoChanges(r).length>0||(r.ahead||0)>(s?.done?.ahead??0);};
/* the projects Ship lists: changes or commits to push, or a run going or stopped; kept until the next git check */
let shipMemo=null;
function shipList(){
  if(shipMemo)return shipMemo.slice();
  const out=[];for(const r of REPOS.values()){const s=SHIPS.get(FS.norm(r.top));if(repoDirty(r)||s?.st==='running'||s?.st==='failed')out.push(r.top);}
  shipMemo=out.sort((a,b)=>NAME_CMP.compare(baseName(a),baseName(b)));return shipMemo.slice();
}
/* after every git check: a shipped project with new changes or commits starts over (ready, a fresh checklist) */
function shipSync(){
  shipMemo=null;
  /* only a status asked for after Ship finished counts: one that was already running (from before the commit) and
     lands after it would show the files just committed and wipe the result */
  for(const s of SHIPS.values()){if(!s.done)continue;const r=REPOS.get(FS.norm(s.top));
    /* what is ahead of the remote right after Ship: from the first status asked for once it had finished */
    if(r&&!s.done.fresh&&(r.statusAt||0)>=s.done.at){s.done.ahead=r.ahead||0;s.done.fresh=true;}
    if(repoDirty(r)&&(!r||(r.statusAt||0)>=s.done.at)){s.done=null;if(s.st!=='running')s.steps=[];}}
  ckPaint();
}
/* Claude windows that hold a project back: working, waiting, or starting (for at most a minute) */
const shipAgents=top=>ckAgents().filter(t=>inRepo({top},t.cwd)&&ckAlive(t)&&(t.ag.st==='working'||t.ag.st==='waiting'||(t.ag.st==='starting'&&Date.now()-t.ag.born<60000)));
function shipStatus(top){
  const r=REPOS.get(FS.norm(top)),s=SHIPS.get(FS.norm(top)),n=r?repoChanges(r).length:0;
  if(s?.st==='running')return{c:'run',t:'Shipping: '+(s.steps[s.i]?.t||'')};
  if(s?.st==='failed')return{c:'bad',t:(s.steps[s.i]?.t||'A step')+' failed'};
  if(s?.done&&!repoDirty(r))return{c:'ok',t:'Shipped, '+s.done.br.map(x=>x+' 0 0').join(', ')};
  const busy=shipAgents(top);if(busy.length)return{c:'w',t:'Waits for its Claude window'+(busy.length>1?'s':'')};
  return{c:'',t:n?n+' change'+(n>1?'s':'')+(r?.ahead?', '+r.ahead+' to push':''):r?.ahead?r.ahead+' to push':'clean'};
}
/* Ship's git: the Nova app's git_run (no shell), or the demo's fake */
const shipGit={
  async run(top,args,timeout=120000){
    if(!REAL)return demoGit(top,args);
    const r=await desktop.nova.gitRun(top,args,timeout);if(r.code===0&&args[0]==='push')capCount('push');return{code:r.code,out:(r.stdout||'')+(r.stderr||'')};
  },
  async commit(top,msg){return this.run(top,['commit','-m',msg]);},
  async exec(top,cmd,timeout=300000){
    if(!REAL){await ckSleep(500);return{code:0,out:'demo: '+cmd+' ran'};}
    const r=await desktop.childProcess.exec(cmd,{cwd:top,timeout});return{code:r.code,out:(r.stdout||'')+(r.stderr||'')};
  }};
/* a push can wait on a hook or a slow network: 10 minutes; every other git call 2 minutes */
const PUSH_MS=600000;
const tailOf=(s,n=12)=>String(s||'').replace(/\r/g,'').split('\n').filter(x=>x.trim()).slice(-n).join('\n');
const okBranch=b=>/^[\w.\/-]+$/.test(b)&&!b.startsWith('-')&&!b.includes('..');
async function pkgVersion(top){try{const f=await FS.load(top+FS.sep+'package.json');return f.kind==='text'?String(JSON.parse(f.text).version||''):'';}catch{return '';}}
const ymd=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
/* after a version bump: ## [Unreleased] moves into ## [x.y.z] - YYYY-MM-DD (Keep a Changelog), compare links too */
async function changelogRelease(top,v){
  const p=top+FS.sep+'CHANGELOG.md';let text;
  try{const f=await FS.load(p);if(f.kind!=='text'||f.lossy)return{ok:false,msg:'CHANGELOG.md could not be read as text; move [Unreleased] by hand'};text=f.text;}catch{return{ok:false,msg:'No CHANGELOG.md; nothing moved'};}
  const nl=text.includes('\r\n')?'\r\n':'\n',rx=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const head=/^##[ \t]*\[Unreleased\][ \t]*(?=\r?$)/mi;
  if(!head.test(text))return{ok:false,msg:'CHANGELOG.md is not in Keep a Changelog form (no ## [Unreleased]); move the entries by hand'};
  if(new RegExp('^##[ \\t]*\\['+rx(v)+'\\]','m').test(text))return{ok:true,msg:'CHANGELOG.md already has ['+v+']'};
  /* nothing under [Unreleased]: no empty release section */
  const body=text.match(/^##[ \t]*\[Unreleased\][^\n]*\n([\s\S]*?)(?=^##[ \t]*\[|^\[[^\]]+\]:|(?![\s\S]))/mi)?.[1]||'';
  if(!/^\s*[-*]\s+\S/m.test(body))return{ok:false,msg:'[Unreleased] is empty, so no ['+v+'] section was added; add the entries, then move them'};
  let out=text.replace(head,m=>m+nl+nl+'## ['+v+'] - '+ymd());
  /* compare links keep the project's own tag style (v1.2.3 or 1.2.3), taken from the link that is there */
  out=out.replace(/^\[Unreleased\]:[ \t]*(\S+)\/compare\/(\S+?)\.\.\.HEAD[ \t]*(?=\r?$)/mi,(m,base,from)=>{const pre=from.replace(/\d+\.\d+\.\d+.*$/,'');return `[Unreleased]: ${base}/compare/${pre}${v}...HEAD${nl}[${v}]: ${base}/compare/${from}...${pre}${v}`;});
  await FS.write(p,out);return{ok:true,msg:'CHANGELOG.md: [Unreleased] is now ['+v+'] - '+ymd()};
}/* Ship's steps for a part (Nova AI's two cards, plan P3): 'commit' is the changelog check, fetch, the branch, the
   convention's before step and the commit; 'push' is fetch, the branch, pull, push (and again), the merge, the second
   push and the 0 0 check; 'all' (the sheet, Push all) is the whole list, as it always was */
const SHIP_PART={commit:new Set(['log','fetch','branch','before','commit']),push:new Set(['fetch','branch','pull','push','push-again','merge','push2','verify'])};
function shipSteps(top,part='all'){
  const r=REPOS.get(FS.norm(top)),conv=convFor(top),br=conv?.br.length?conv.br:[r?.branch||'main'],[b,b2]=br,g=(a,ms)=>shipGit.run(top,a,ms),s=shipOf(top);
  const ok=out=>({st:'ok',out}),warn=out=>({st:'warn',out}),fail=out=>({st:'fail',out}),skip=out=>({st:'skip',out});
  s.br=br;
  const bump=!!conv?.before&&/version/i.test(conv.before);
  /* -u only for a branch with no upstream yet; one tracking another remote keeps it */
  const pushArgs=async x=>(await g(['rev-parse','--abbrev-ref',x+'@{upstream}'])).code===0?['push','origin',x]:['push','-u','origin',x];
  const steps=[];
  steps.push({id:'log',t:'Changelog has an [Unreleased] entry',c:'CHANGELOG.md',run:async()=>{
    let text='';try{const f=await FS.load(top+FS.sep+'CHANGELOG.md');text=f.kind==='text'?f.text:'';}catch{return warn('No CHANGELOG.md in this project');}
    const m=text.match(/^##\s*\[Unreleased\][^\n]*\n([\s\S]*?)(?=^##\s*\[|(?![\s\S]))/mi);
    if(!m)return warn('No ## [Unreleased] section');
    return /^\s*[-*]\s+\S/m.test(m[1])?ok('[Unreleased] has entries'):warn('[Unreleased] is empty');}});
  steps.push({id:'fetch',t:'Fetch origin',c:'git fetch origin',run:async()=>{
    if(!br.every(okBranch))return fail('A branch name in the convention is not valid: '+br.join(', '));
    const x=await g(['fetch','origin']);return x.code===0?ok(tailOf(x.out)||'Up to date'):fail(tailOf(x.out)||'git fetch failed');}});
  steps.push({id:'branch',t:'On '+b,c:'git rev-parse --abbrev-ref HEAD',run:async()=>{
    const x=await g(['rev-parse','--abbrev-ref','HEAD']),cur=(x.out||'').trim().split('\n').pop().trim();
    return cur===b?ok('On '+b):fail('On '+(cur||'?')+'. This project ships from '+b+': check it out first.');}});
  if(conv?.before)steps.push({id:'before',t:bump?'Bump the version':'Before push',c:conv.before,run:async()=>{
    /* a bump runs only when the version still matches origin's (the same check as the pre-push hook) */
    let was='';
    if(bump){was=await pkgVersion(top);const sh=await g(['show','origin/'+b+':package.json']);let remote='';try{remote=sh.code===0?String(JSON.parse(sh.out).version||''):'';}catch{}
      /* already bumped: no second bump, but the changelog still gets its section for this version */
      if(was&&remote&&was!==remote){const cl=await changelogRelease(top,was);return(cl.ok?skip:warn)('Already bumped: '+was+' here, '+remote+' on origin/'+b+'. '+cl.msg);}}
    const x=await shipGit.exec(top,conv.before);if(x.code!==0)return fail(tailOf(x.out)||'exit code '+x.code);
    if(!bump)return ok(tailOf(x.out));
    const now=await pkgVersion(top);if(!now||now===was)return warn(tailOf(x.out,6)+'\nThe version did not change ('+(now||'no package.json')+'); CHANGELOG.md left as it is.');
    const cl=await changelogRelease(top,now);return(cl.ok?ok:warn)(tailOf(x.out,4)+'\n'+was+' -> '+now+'. '+cl.msg);}});
  steps.push({id:'commit',t:'Commit',c:'git add -A, git commit -m "…"',run:async()=>{
    const st=await g(['status','--porcelain=v1','-uall']);if(st.code!==0)return fail(tailOf(st.out));
    if(!st.out.trim())return skip('Nothing to commit');
    const msg=s.msg.trim();if(!msg)return fail('There are changes to commit: type a commit message first.');
    const ad=await g(['add','-A']);if(ad.code!==0)return fail(tailOf(ad.out));
    const c=await shipGit.commit(top,msg);return c.code===0?ok(tailOf(c.out,4)):fail(tailOf(c.out));}});
  /* the pull comes after the commit, so the tree is clean and the rebase puts the commit on top of what is on origin.
     A pull that stops is undone (git rebase --abort): nothing is left half done, and the failure offers Hand to Claude */
  steps.push({id:'pull',t:'Pull '+b,c:'git pull --rebase origin '+b,run:async()=>{
    const has=await g(['rev-parse','--verify','--quiet','refs/remotes/origin/'+b]);
    if(has.code!==0)return skip('origin has no '+b+' yet, so there is nothing to pull');
    /* never over uncommitted work: after the commit step it is clean, unless something git add -A leaves out is left */
    const st=await g(['status','--porcelain=v1','-uall']);if(st.code!==0)return{...fail(tailOf(st.out)),hand:true};
    if(st.out.trim())return{...fail('There are still uncommitted changes, so Ship does not pull over them:\n'+tailOf(st.out,8)),hand:true};
    const x=await g(['pull','--rebase','origin',b],PUSH_MS);
    if(x.code===0)return ok(tailOf(x.out,6)||b+' is up to date');
    const ab=await g(['rebase','--abort']);
    const why=ab.code===0?'The pull stopped (conflicts?) and was undone, so nothing was changed.':/no rebase in progress/i.test(ab.out||'')?'The pull stopped before anything was changed.':'The pull stopped and could not be undone ('+tailOf(ab.out,3)+'): finish or abort the rebase by hand.';
    return{...fail([tailOf(x.out),why].filter(Boolean).join('\n')),hand:true};}});
  steps.push({id:'push',t:'Push '+b,c:'git push origin '+b,run:async()=>{
    const x=await g(await pushArgs(b),PUSH_MS);if(x.code===0)return ok(tailOf(x.out,6)||b+' pushed');
    return conv?.twice?warn('The pre-push hook stopped this push (expected). Pushing again.\n'+tailOf(x.out,6)):fail(tailOf(x.out));}});
  if(conv?.twice)steps.push({id:'push-again',t:'Push '+b+' again',c:'git push origin '+b,run:async()=>{
    if(s.steps.find(x=>x.id==='push')?.st==='ok')return skip('The first push went through');
    const x=await g(await pushArgs(b),PUSH_MS);return x.code===0?ok(tailOf(x.out,6)||b+' pushed'):fail(tailOf(x.out));}});
  if(b2){
    steps.push({id:'merge',t:'Merge '+b+' into '+b2,c:'git checkout '+b2+', git merge '+b+', git checkout '+b,run:async()=>{
      /* never switch branches over uncommitted work */
      const st=await g(['status','--porcelain=v1','-uall']);if(st.code!==0)return fail(tailOf(st.out));
      if(st.out.trim())return fail('There are uncommitted changes, so Ship does not switch to '+b2+':\n'+tailOf(st.out,8));
      let o='';const co=await g(['checkout',b2]);o+=co.out;if(co.code!==0)return fail(tailOf(o));
      /* going back to the first branch, with what happened if it does not */
      const back=async why=>{const k=await g(['checkout',b]);return why+(k.code===0?' '+b+' is checked out again.':'\nCould not check out '+b+' again ('+tailOf(k.out,3)+'): you are still on '+b2+'.');};
      const remote=(await g(['rev-parse','--verify','--quiet','refs/remotes/origin/'+b2])).code===0;
      if(remote){const ff=await g(['merge','--ff-only','origin/'+b2]);o+=ff.out;if(ff.code!==0)return fail(tailOf(o)+'\n'+await back(b2+' has commits that are not on origin/'+b2+'.'));}
      const mg=await g(['merge','--no-edit',b]);o+=mg.out;
      if(mg.code!==0){const ab=await g(['merge','--abort']);
        const why=ab.code===0?'The merge stopped (conflicts?) and was undone, so nothing was merged.':'The merge stopped and could not be undone ('+tailOf(ab.out,3)+'): finish or abort it on '+b2+' by hand.';
        return fail(tailOf(o)+'\n'+(ab.code===0?await back(why):why));}
      const k=await g(['checkout',b]);o+=k.out;return k.code===0?ok(tailOf(o,6)):fail(tailOf(o)+'\nMerged, but could not check out '+b+' again: you are on '+b2+'.');}});
    steps.push({id:'push2',t:'Push '+b2,c:'git push origin '+b2,run:async()=>{const x=await g(await pushArgs(b2),PUSH_MS);return x.code===0?ok(tailOf(x.out,6)||b2+' pushed'):fail(tailOf(x.out));}});
  }
  steps.push({id:'verify',t:'Verify 0 0',c:br.map(x=>`git rev-list --left-right --count origin/${x}...${x}`).join(' ; '),run:async()=>{
    const res=[];for(const x of br){const v=await g(['rev-list','--left-right','--count','origin/'+x+'...'+x]);const nums=(v.out||'').trim().split(/\s+/);res.push({x,ok:v.code===0&&nums[0]==='0'&&nums[1]==='0',n:v.code===0?nums.join(' '):'?'});}
    return res.every(z=>z.ok)?{st:'ok',out:'',zz:res.map(z=>z.x)}:fail(res.map(z=>z.x+': '+z.n).join('\n'));}});
  const keep=SHIP_PART[part];
  return steps.filter(x=>!keep||keep.has(x.id)).map(x=>({...x,st:'pend',out:''}));
}
/* runs a part's steps from `from` (Retry goes on with the same part); true when the part ran through */
async function shipRun(top,from=0,part='all'){
  const s=shipOf(top);if(s.st==='running')return false;
  if(!SHIP_PART[part])part='all';
  if(from===0){s.steps=shipSteps(top,part);s.part=part;}else part=s.part||'all';
  s.st='running';s.done=null;s.mode='direct';shipMemo=null;ckPaint();log.info('ship','start',{steps:s.steps.length,from,part});
  for(let i=from;i<s.steps.length;i++){
    const k=s.steps[i];s.i=i;k.st='run';k.out='';k.hand=false;ckPaint();
    let r;try{r=await k.run();}catch(e){r={st:'fail',out:e?.message??String(e)};}
    k.st=r.st;k.out=r.out||'';k.zz=r.zz;k.hand=!!r.hand;log.info('ship','step',{step:k.id,result:r.st});ckPaint();
    if(r.st==='fail'){s.st='failed';shipMemo=null;ckPaint();refreshFor(top);toast(baseName(top)+': '+k.t+' failed');return false;}
  }
  /* a commit alone is not shipped: back to ready with nothing to show as "Shipped" (Push is its own part) */
  if(part==='commit'){s.st='ready';s.msg='';shipMemo=null;log.info('ship','done',{part});await refreshFor(top);shipMemo=null;ckPaint();toast(baseName(top)+' committed');return true;}
  /* back to ready: the checklist stays on show as "Shipped" until the project has something new to ship */
  s.st='ready';s.done={at:Date.now(),br:s.br,ahead:Infinity};s.msg='';shipMemo=null;log.info('ship','done',{branches:s.br.length});await refreshFor(top);{const r=REPOS.get(FS.norm(top));if(r&&s.done&&(r.statusAt||0)>=s.done.at){s.done.ahead=r.ahead||0;s.done.fresh=true;}}shipMemo=null;ckPaint();toast(baseName(top)+' shipped');return true;
}
/* Hand to Claude: an agent window in the project gets the request as its first prompt (double quotes work in every
   shell Nova starts; Claude writes the commit message and follows the project's own push rules) */
const SHIP_ASK='pull the latest changes, commit all changes, then push';
function shipHand(top){const t=openAgent(top,{cmd:CK.agentCmd()+' "'+SHIP_ASK+'"'});log.info('ship','handed to Claude');toast('Claude was asked to pull, commit all and push in '+baseName(top));return t;}
/* Push all: every project with something to ship, one after another. A project whose Claude windows are busy
   (checked again just before its turn) is skipped; one that fails does not stop the others. */
async function shipAll(){
  const tops=shipList().filter(top=>shipOf(top).st!=='running');
  if(!tops.length){toast('Nothing to ship');return;}
  if(SHIP_MODE.v==='agent'){const go=tops.filter(top=>!shipAgents(top).length);go.forEach(shipHand);if(!go.length)toast('Every project with changes still has a Claude window working');return;}
  log.info('ship','push all',{projects:tops.length});
  const done=[],busy=[],failed=[];
  for(const top of tops){
    if(shipAgents(top).length){busy.push(baseName(top));continue;}
    if(await shipRun(top))done.push(baseName(top));else failed.push(baseName(top));
  }
  CK.pushAll={done,busy,failed};
  const parts=[done.length&&'shipped '+done.length,busy.length&&'skipped '+busy.join(', ')+' (Claude still working)',failed.length&&'failed: '+failed.join(', ')].filter(Boolean);
  log.info('ship','push all done',{done:done.length,skipped:busy.length,failed:failed.length});
  toast('Push all: '+parts.join('; '),6000);
}/* the sheet (like Settings): Push all, then one item per project */
const SH={el:null,scrim:null,cur:'all',back:null};
function openShip(which){
  if(dialogOpen)return;closePrefs(true);ckPanel(false);hideGit();
  SH.cur=which||'all';
  if(!SH.el){
    SH.back=document.activeElement;
    const sc=document.createElement('div');sc.className='pf-scrim';const el=document.createElement('div');el.className='prefs ck-ship';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Ship');
    el.innerHTML=`<nav class="pf-nav" aria-label="Projects"><div class="pf-lights"><button class="x" data-sh="close" data-tip="Close (Esc)" aria-label="Close Ship"></button><span></span><span></span></div><div class="ck-shnav"></div></nav><div class="pf-main"><div class="pf-head"></div><div class="pf-body"></div><div class="toast" role="status"></div></div>`;
    sc.addEventListener('click',()=>closeShip());el.addEventListener('click',shipClick);el.addEventListener('input',shipInput);
    document.body.append(sc,el);SH.el=el;SH.scrim=sc;$('#app').inert=true;
    requestAnimationFrame(()=>{sc.classList.add('on');el.classList.add('on');});
  }
  SH.body='';shipRender();SH.el.querySelector('.pf-it[aria-current=true]')?.focus({preventScroll:true});
}
function closeShip(now){
  if(!SH.el)return false;const el=SH.el,sc=SH.scrim,back=SH.back;SH.el=SH.scrim=null;$('#app').inert=false;
  if(now){el.remove();sc.remove();}else{el.classList.add('out');el.classList.remove('on');sc.classList.remove('on');setTimeout(()=>{el.remove();sc.remove();},220);}
  if(back?.isConnected&&back!==document.body)back.focus({preventScroll:true});return true;
}
function shipFilesHTML(top){
  const r=REPOS.get(FS.norm(top));if(!r)return '';const files=repoChanges(r).sort((a,b)=>NAME_CMP.compare(a.path,b.path));if(!files.length)return '';
  const rel=p=>p.slice(r.top.length+1).replace(/\\/g,'/');
  return `<div class="pf-card-t">${files.length} changed file${files.length>1?'s':''} (all of them go into the commit)</div><div class="ck-files">${files.slice(0,200).map(f=>`<div class="g-row ${f.st==='U'?'Q':f.st}" data-tip="${esc(rel(f.path))}"><span class="ic">${fileIcon(baseName(f.path),false)}</span><span class="nm">${esc(baseName(f.path))}</span><span class="dir"><bdi>${esc(rel(f.path).includes('/')?rel(f.path).slice(0,rel(f.path).lastIndexOf('/')):'')}</bdi></span><span class="st ${f.st==='U'?'Q':f.st}">${f.st==='U'?'?':f.st}</span></div>`).join('')}${files.length>200?`<div class="g-more">+${files.length-200} more</div>`:''}</div>`;
}
const SHIP_IC={ok:'<svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5l4.5-5"/></svg>',fail:'<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6"/></svg>',warn:'!'};
function shipStepsHTML(s){
  return `<ol class="ck-steps">${s.steps.map((k,i)=>`<li class="ck-step ${k.st}" data-i="${i}"><span class="ci">${SHIP_IC[k.st]||''}</span><div class="ct"><b>${esc(k.t)}</b><code>${esc(k.c)}</code><div class="co">${k.zz?k.zz.map(x=>`<span class="ck-zz">${esc(x)} 0 0</span>`).join(''):esc(k.out||'')}</div></div><button class="mini retry" data-sh="retry">Retry</button>${k.hand?'<button class="mini hand" data-sh="hand">Hand to Claude</button>':''}</li>`).join('')}</ol>`;
}
function shipRender(){
  const el=SH.el;if(!el)return;
  const tops=shipList();if(SH.cur!=='all'&&!tops.some(t=>FS.norm(t)===FS.norm(SH.cur)))tops.unshift(SH.cur);
  const nav=`<button class="pf-it" data-sh="go" data-top="all" aria-current="${SH.cur==='all'}" style="--c:var(--blue)"><span class="sq">${CK_SHIP}</span><span class="lbl">Push all</span><span class="ct2">${shipList().length}</span></button><hr>`+
    tops.map(top=>{const s=SHIPS.get(FS.norm(top)),r=REPOS.get(FS.norm(top)),n=r?repoChanges(r).length:0;return `<button class="pf-it" data-sh="go" data-top="${esc(top)}" aria-current="${SH.cur!=='all'&&FS.norm(SH.cur)===FS.norm(top)}">${projChip(baseName(top),top)}<span class="lbl">${esc(baseName(top))}</span><span class="ck-sdot ${s?.st==='running'?'running':s?.done&&!repoDirty(r)?'done':s?.st==='failed'?'failed':''}"></span>${n?`<span class="ct2">${n}</span>`:''}</button>`;}).join('');
  const navEl=el.querySelector('.ck-shnav');if(navEl._h!==nav){navEl._h=nav;navEl.innerHTML=nav;}
  const mode=`<div class="ck-seg"><button data-sh="mode" data-v="direct" aria-pressed="${SHIP_MODE.v==='direct'}">Run here</button><button data-sh="mode" data-v="agent" aria-pressed="${SHIP_MODE.v==='agent'}">Hand to Claude</button></div>`;
  const head=el.querySelector('.pf-head'),body=el.querySelector('.pf-body');let h,b,key;
  if(SH.cur==='all'){
    const list=shipList();key='all';
    h=`<h2>Push all</h2><span style="flex:1"></span>${mode}<button class="mini pri" data-sh="pushall"${list.length?'':' disabled'}>Push all ${list.length}</button>`;
    b=`<div class="ck-pane-top"><small>Every project with changes whose Claude windows are all idle, one after another, each by its own convention. A project with uncommitted changes needs a commit message.</small></div>`+
      (list.length?list.map(top=>{const st=shipStatus(top),r=REPOS.get(FS.norm(top)),n=r?repoChanges(r).length:0,c=convFor(top),s=shipOf(top);
        return `<div class="ck-pa" data-top="${esc(top)}">${projChip(baseName(top),top)}<div class="m"><b>${esc(baseName(top))}</b><small class="${st.c}" data-sh-st="${esc(top)}">${esc(st.t)}</small>${n||c?.before?`<input data-sh-msg="${esc(top)}" placeholder="Commit message${n?' for '+n+' change'+(n>1?'s':''):''}" value="${esc(s.msg)}" aria-label="Commit message for ${esc(baseName(top))}" spellcheck="false">`:''}</div><span class="fl">${esc((c?.br.length?c.br:[r?.branch||'?']).join(' → '))}</span><button class="mini" data-sh="go" data-top="${esc(top)}">Open</button></div>`;}).join(''):'<div class="pf-empty">Nothing to ship. Every project is pushed.</div>');
  }else{
    const top=SH.cur,s=shipOf(top),c=convFor(top),r=REPOS.get(FS.norm(top)),br=c?.br.length?c.br:[r?.branch||'?'],n=r?repoChanges(r).length:0,busy=shipAgents(top);key=top;
    if(!s.steps.length||(s.st==='ready'&&!s.done))s.steps=shipSteps(top);
    h=`${projChip(baseName(top),top)}<h2>${esc(baseName(top))}</h2><span class="br"><bdi>${esc(top)}</bdi></span>`;
    const rule=c?(br.length>1?br[0]+', then merge into '+br[1]:br[0]+' only')+(c.before?'; before the push: '+c.before:'')+(c.twice?'; the pre-push hook stops the first push by design, so it pushes again once':''):'No convention for this project: the current branch only';
    const note=s.st==='failed'?{c:'bad',t:(s.steps[s.i]?.t||'')+' failed. Fix it, then Retry'+(s.steps[s.i]?.hand?', or hand it to Claude.':'.')}:s.done&&!repoDirty(r)?{c:'ok',t:'Shipped, '+s.done.br.map(x=>x+' 0 0').join(', ')}:busy.length?{c:'',t:'Claude is still working here. Ship anyway, or wait for it.'}:{c:'',t:''};
    b=`<div class="ck-flow"><div class="nd"><span class="bn">${esc(br[0])}</span><small>push</small></div>${br[1]?`<div class="ln"><span>merge</span></div><div class="nd"><span class="bn t2">${esc(br[1])}</span><small>push</small></div>`:''}<span class="rule">${esc(rule)}</span></div>`+
      shipFilesHTML(top)+
      (n||c?.before?`<div class="ck-msg"><input data-sh-msg="${esc(top)}" placeholder="${n?'Commit message (required to commit)':'Commit message (for what '+esc(c.before)+' changes)'}" value="${esc(s.msg)}" aria-label="Commit message" spellcheck="false"></div>`:'')+
      `<div class="ck-ctl">${mode}<span class="sp"></span><button class="mini pri" data-sh="ship"${s.st==='running'||(s.done&&!repoDirty(r))?' disabled':''}>${s.st==='running'?'Shipping…':s.done&&!repoDirty(r)?'Shipped':'Ship'}</button></div>`+
      `<div class="ck-note2 ${note.c}">${esc(note.t)}</div>`+shipStepsHTML(s);
  }
  if(head._h!==h){head._h=h;head.innerHTML=h;}
  /* the body is rebuilt only when what it shows changes; a field being typed in keeps its focus and caret */
  const a=document.activeElement,typing=a&&body.contains(a)&&a.matches('input')?{k:a.dataset.shMsg,s:a.selectionStart,e:a.selectionEnd}:null;
  if(body._h!==b||SH.body!==key){
    const fresh=SH.body!==key;SH.body=key;body._h=b;body.innerHTML=`<div class="pf-pane${fresh?' in':''}">${b}</div>`;if(fresh)body.scrollTop=0;
    if(typing){const i=body.querySelector(`[data-sh-msg="${CSS.escape(typing.k)}"]`);if(i){i.focus();try{i.setSelectionRange(typing.s,typing.e);}catch{}}}}
}
function shipInput(e){const i=e.target.closest('[data-sh-msg]');if(!i)return;shipOf(i.dataset.shMsg).msg=i.value;}
function shipClick(e){
  const el=e.target.closest('[data-sh]');if(!el)return;const act=el.dataset.sh;
  if(act==='close')return closeShip();
  if(act==='go'){SH.cur=el.dataset.top;shipRender();return;}
  if(act==='mode'){SHIP_MODE.v=el.dataset.v;shipRender();return;}
  if(act==='pushall'){shipAll();return;}
  const top=SH.cur;if(top==='all')return;
  if(act==='ship'){if(SHIP_MODE.v==='agent'){closeShip();shipHand(top);return;}shipRun(top);}
  else if(act==='retry'){const s=shipOf(top);if(s.st==='failed')shipRun(top,s.i,s.part);}
  else if(act==='hand'){closeShip();shipHand(top);}
}

/* the demo's git for Ship: commits make the sample changes the committed state, pushes and merges move counts */
const DEMO_GIT={};
async function demoGit(top,args){
  await ckSleep(220+Math.random()*260);
  const r=REPOS.get(FS.norm(top)),name=baseName(top),sub=args.find(a=>!a.startsWith('-'))||'',last=args[args.length-1];
  const g=DEMO_GIT[name]||(DEMO_GIT[name]={branch:r?.branch||'main',ahead:{[r?.branch||'main']:r?.ahead||0}});
  const hex=()=>Math.floor(Math.random()*0xfffffff).toString(16).padStart(7,'0');
  switch(sub){
    case 'fetch':return{code:0,out:''};
    case 'rev-parse':return{code:0,out:args.includes('--abbrev-ref')?g.branch+'\n':'ok\n'};
    case 'status':return{code:0,out:(r?repoChanges(r):[]).map(c=>(c.st==='U'?'?? ':' M ')+c.path.slice(top.length+1)).join('\n')};
    case 'add':return{code:0,out:''};
    case 'commit':{const ch=r?repoChanges(r):[];for(const c of ch){const k=drel(c.path);if(k in FILES)ORIG[k]=FILES[k];}
      g.ahead[g.branch]=(g.ahead[g.branch]||0)+1;await refreshChanges();return{code:0,out:`[${g.branch} ${hex()}] ${args[args.indexOf('-m')+1]||''}\n ${ch.length} file${ch.length===1?'':'s'} changed`};}
    case 'push':{g.ahead[last]=0;if(r&&last===r.branch)r.ahead=0;return{code:0,out:`To github.com:demo/${name}.git\n   ${hex()}..${hex()}  ${last} -> ${last}`};}
    /* a pull rebases the commit over what origin has (the branch's behind count goes to 0); a rebase --abort has nothing to undo */
    case 'pull':{const n=r&&last===r.branch?r.behind||0:0;if(n&&r)r.behind=0;return{code:0,out:n?`Successfully rebased and updated refs/heads/${last}.`:`Current branch ${last} is up to date.`};}
    case 'rebase':return{code:1,out:'fatal: No rebase in progress?'};
    case 'checkout':g.branch=last;return{code:0,out:`Switched to branch '${last}'`};
    case 'merge':if(args.includes('--ff-only')&&r?.behind&&last===r.upstream){r.behind=0;return{code:0,out:'Fast-forward'};}
      if(args.includes('--ff-only')||args.includes('--abort'))return{code:0,out:'Already up to date.'};g.ahead[g.branch]=(g.ahead[g.branch]||0)+1;return{code:0,out:'Merge made by the \'ort\' strategy.'};
    case 'rev-list':{const x=last.split('...')[1];return{code:0,out:`0\t${g.ahead[x]||0}\n`};}
    /* the window's git menu: a few sample branches, the current one first */
    case 'branch':{const loc=[g.branch,...['main','staging','feature/onboarding','fix/login-redirect'].filter(b=>b!==g.branch)];
      if(args.includes('-r'))return{code:0,out:`  origin/HEAD -> origin/main\n  origin/main\n  origin/release/2.0\n  origin/dependabot/npm-vite-6\n`};
      const tr=b=>b===g.branch&&r?.upstream?`[${r.upstream}${r.ahead||r.behind?': '+[r.ahead?'ahead '+r.ahead:'',r.behind?'behind '+r.behind:''].filter(Boolean).join(', '):''}] `:'';
      return{code:0,out:loc.map(b=>(b===g.branch?'* ':'  ')+b+' 1a2b3c4 '+tr(b)+'demo commit').join('\n')+'\n'};}
  }
  return{code:0,out:''};
}

