/* ---- Clone a repository: GitHub through gh, any other host's address through git (round 45 C, round 46 B, round 48 A: mockups/round48/a-dialog.html) ----
   The wizard (#clone-wz, Nova's .dlg over the whole window): Repository, Destination, Clone, then Done or an error,
   one step at a time. Enter moves on (clone.next), Esc closes, and while it clones Esc and the X mean "Do it in
   background" (clone.close), never Cancel. CLONES holds every started clone (running, done, failed): the wizard, the
   bar's #clone-btn and its status card (#clone-card, round 46 B) all read it through one coalesced cloneDraw. Rust
   (clone.rs) streams {kind:'progress'|'done'}; the demo fakes the same events. Progress only sets state and asks for
   a frame. Never log a repo, a URL or a path (counts, states and reasons only). */
const CLONES=new Map();
let cloneSeq=0,cloneRaf=0,cloneView=null,cloneBtnWas=false,lastCloneDest=store.get('canvas-terminal-clone-dest')||'',CLONE_DEMO_MS=400;
const cloneRun=()=>[...CLONES.values()].filter(c=>c.state==='running');
/* the same reading as Rust's parse_spec, for the demo */
function cloneParseLocal(text){
  let t=String(text||'').trim().replace(/^(gh repo clone|git clone)\s+/,'');t=t.split(/\s+/)[0]||'';
  const m=t.match(/^git@github\.com:([^/]+)\/([^/]+)$/)||t.match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)(?:\/(?:tree|blob)\/.*)?\/?$/)||(!/github\.com|[:@]/.test(t)&&t.match(/^([^/\s]+)\/([^/\s]+)$/));
  if(!m){const o=t.match(/^(?:https?:\/\/|ssh:\/\/)(?:[\w.+%:~=-]+@)?([\w.-]+\.[\w-]+)(?::\d+)?\/(.+)$/)||t.match(/^[\w.+-]+@([\w.-]+\.[\w-]+):(.+)$/),host=o?.[1].toLowerCase();
    if(!o||/^(www\.)?github\.com$/.test(host))return null;
    let l=o[2].split('/-/')[0].replace(/\/+$/,'').split('/');if(host==='bitbucket.org')l=l.slice(0,2);const repo=l.pop().replace(/\.git$/,'');
    return l.length&&l.every(p=>/^[\w.~%+-]+$/.test(p)&&!/^\.\.?$/.test(p))&&/^[A-Za-z0-9][\w.-]*$/.test(repo)?{owner:l.join('/'),repo,host}:null;}
  const ok=s=>/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(s)&&s!=='..',repo=m[2].replace(/\.git$/,'');
  return ok(m[1])&&ok(repo)?{owner:m[1],repo}:null;
}
/* the part of a pasted link the clone leaves out ("/tree/main/site"), for "Read as" */
const cloneExtra=text=>((String(text||'').match(/github\.com\/[^/\s]+\/[^/\s]+?(?:\.git)?(\/(?:tree|blob)\/\S*?)\/?(?:\s|$)/)||[])[1])||'';
/* a name Windows takes for one new folder (Rust's folder_name_ok) */
const cloneNameOk=n=>!!n&&n.length<=200&&!/[<>:"/\\|?*\x00-\x1f]/.test(n)&&!/^ |[. ]$/.test(n)&&n!=='.'&&n!=='..'&&!/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n.split('.')[0]);
/* the demo's GitHub: a few repos to suggest; any other repo reads as public with no description */
const CLONE_DEMO_GH=[['octo-org/website',false,2,'The company site, deployed on every push to main.'],['octo-org/api-server',true,5,''],['octo-org/dotfiles',false,14,''],['octo-org/design-system',true,31,''],['octo-org/notes',false,62,'']];
const CLONE_DEMO=new Map();
const cloneDemoHas=r=>Object.keys(FILES).some(k=>k===r||k.startsWith(r+'/'));
/* the demo's clone: 5 % every CLONE_DEMO_MS through git's phases, then a folder with a README appears */
function cloneDemoStart(id,text,dest,name,on){
  const sp=cloneParseLocal(text);if(!sp)return Promise.reject(new Error('That is not a repository address'));
  name=(name||'').trim()||sp.repo;if(!cloneNameOk(name))return Promise.reject(new Error('That is not a name a folder can have'));
  const r=drel(dest),base=(r?r+'/':'')+name;
  if(cloneDemoHas(base))return Promise.reject(new Error(name+' already exists in '+baseName(dest)));
  let pct=0;const path=dfull(base),t0=Date.now();
  const t=setInterval(()=>{pct=Math.min(100,pct+5);
    if(pct<100){const ph=pct<10?'Counting objects':pct<75?'Receiving objects':pct<90?'Resolving deltas':'Updating files',n=ph==='Receiving objects'?Math.round(664*(pct-5)/70):null;
      on({kind:'progress',id,pct,phase:ph,done:n,total:n==null?null:664,speed:'3.10 MiB/s'});return;}
    clearInterval(t);CLONE_DEMO.delete(id);
    const f=base+'/README.md';FILES[f]='# '+sp.repo+'\n';ORIG[f]=FILES[f];DEMO_AT[f]=Date.now();
    on({kind:'done',id,ok:true,path,error:null,stats:{files:1,bytes:FILES[f].length,branch:'main'},ms:Date.now()-t0});},CLONE_DEMO_MS);
  CLONE_DEMO.set(id,{t,on,path});return Promise.resolve(path);
}
function cloneDemoCancel(id){const c=CLONE_DEMO.get(id);if(!c)return;clearInterval(c.t);CLONE_DEMO.delete(id);c.on({kind:'done',id,ok:false,path:c.path,error:'Cancelled'});}
function cloneDemoCheck(text,dest,name){
  const sp=cloneParseLocal(text);if(!sp)return null;
  const r=drel(dest),destOk=demoIsDir(r),nameOk=cloneNameOk(name),base=(r?r+'/':'')+name,exists=destOk&&nameOk&&cloneDemoHas(base);
  const inside=destOk?[...REPOS.values()].map(x=>x.top).filter(t=>within(dest,t)).sort((a,b)=>b.length-a.length)[0]||null:null;
  let free=null;if(exists)for(let n=2;n<100&&!free;n++)if(!cloneDemoHas(base+'-'+n))free=name+'-'+n;
  return{destOk,nameOk,exists,same:exists&&FILES[base+'/README.md']==='# '+sp.repo+'\n',pulledSecs:exists?Math.round((Date.now()-(DEMO_AT[base+'/README.md']||Date.now()))/1000):null,inside,free};
}
function cloneDemoLookup(text){
  const sp=cloneParseLocal(text);if(!sp||sp.host)return{state:'failed',data:null};
  const g=CLONE_DEMO_GH.find(x=>x[0].toLowerCase()===(sp.owner+'/'+sp.repo).toLowerCase());
  return{state:'ok',data:{name:g?g[0]:sp.owner+'/'+sp.repo,private:!!g?.[1],description:g?.[3]||'',kb:g?2300:0,branch:'main',pushed:g?Math.round(Date.now()/1000)-g[2]*86400:0}};
}
const cloneApi={
  parse:async t=>desktop?.nova?.cloneParse?await desktop.nova.cloneParse(t):cloneParseLocal(t),
  start:(id,text,dest,name,on)=>desktop?.nova?.cloneStart?desktop.nova.cloneStart(id,text,dest,name||null,on):cloneDemoStart(id,text,dest,name,on),
  cancel:id=>desktop?.nova?.cloneCancel?desktop.nova.cloneCancel(id):cloneDemoCancel(id),
  check:async(text,dest,name)=>desktop?.nova?.cloneCheck?await desktop.nova.cloneCheck(text,dest,name):cloneDemoCheck(text,dest,name),
  repos:async()=>desktop?.nova?.cloneRepos?await desktop.nova.cloneRepos():{state:'ok',data:CLONE_DEMO_GH.map(([name,pv,d])=>({name,private:pv,pushed:Math.round(Date.now()/1000)-d*86400}))},
  lookup:async t=>desktop?.nova?.cloneLookup?await desktop.nova.cloneLookup(t):cloneDemoLookup(t),
  /* Windows' folder picker in the app (null: closed without a pick); undefined in the demo, which lists its folders in the dialog */
  pick:async start=>desktop?.nova?.clonePick?await desktop.nova.clonePick(start):undefined};
/* where a clone goes when the folder was not named: the highlighted folder, else the last one used, else the root */
/* (the user, 2026-12-08) a folder that is itself a git project (not the root) stands for the folder it sits in:
   a repo is almost never cloned inside another one; a right-click names its folder and keeps it */
function cloneDefaultDest(){
  const out=d=>d&&!isRoot(d)&&REPOS.has(FS.norm(d))?FS.parent(d):d;
  if(selPath&&isSel(selPath)){const r=rowFor(selPath);if(r)return out(r.classList.contains('dir')?selPath:FS.parent(selPath));}
  return out(lastCloneDest||rootPath);
}
/* the folder a clone lands in, as the user reads it (the clone's own folder when its name is known): the path as given,
   never FS.norm's (lower case in the app), without trailing separators but a drive's own ("C:\") */
function cloneWhere(dest,name){
  let d=String(dest||'');const t=d.replace(/[\\/]+$/,'');if(t&&!/^[A-Za-z]:$/.test(t))d=t;
  return name?(/[\\/]$/.test(d)?d:d+FS.sep)+name:d;
}
const cloneFull=c=>c.owner?c.owner+'/'+c.repo:c.repo;
/* "2 days ago", as the mockup reads */
function cloneAgo(secs){
  const s=Math.max(0,Math.round(secs)),u=(n,w)=>n+' '+w+(n===1?'':'s')+' ago';
  if(s<60)return 'just now';if(s<3600)return u(Math.floor(s/60),'minute');if(s<86400)return u(Math.floor(s/3600),'hour');
  const d=Math.floor(s/86400);return d<14?u(d,'day'):d<60?u(Math.floor(d/7),'week'):d<730?u(Math.floor(d/30),'month'):u(Math.floor(d/365),'year');
}
const cloneMB=b=>b<1048576?Math.max(1,Math.round(b/1024))+' KB':(b/1048576).toFixed(1)+' MB';
const cloneSpeed=s=>{const m=String(s||'').match(/([\d.]+)\s*(bytes|KiB|MiB|GiB)\/s/);return m?(+m[1]).toFixed(1)+' '+({bytes:'B',KiB:'KB',MiB:'MB',GiB:'GB'})[m[2]]+'/s':'';};
/* Start a clone of `text` into `dest` (folder `name`, else the repo's): an entry in CLONES, the wizard on it when
   `show`. Resolves to the entry, or null when the text is not a repo; Rust's refusal makes it 'error' (refused). */
async function cloneBegin(dest,text,{name='',show=false,d=null}={}){
  const sp=await cloneApi.parse(text).catch(()=>null);if(!sp)return null;
  name=(name||'').trim()||sp.repo;
  const c={id:'c'+(++cloneSeq)+'-'+Date.now().toString(36),dest,name,text,owner:sp.owner,repo:sp.repo,path:cloneWhere(dest,name),pct:0,phase:'Starting',speed:'',counts:[],
    state:'running',error:'',stats:null,ms:0,t0:performance.now(),d:d||{text,dest,name,named:name!==sp.repo,sp}};
  CLONES.set(c.id,c);
  lastCloneDest=dest;store.set('canvas-terminal-clone-dest',dest);
  if(show)cloneWzOn(c.id);
  cloneDraw();
  log.info('clone','start',{running:cloneRun().length,named:name!==sp.repo});
  try{const p=await cloneApi.start(c.id,text,dest,name===sp.repo?'':name,e=>cloneEvent(c.id,e));if(c.state==='running'&&p)c.path=p;}
  catch(e){if(CLONES.has(c.id)){Object.assign(c,{state:'error',error:e?.message||String(e),refused:true});log.warn('clone','refused',{exists:/already exists/.test(c.error)});}}
  cloneDraw();return c;
}
function cloneEvent(id,e){
  const c=CLONES.get(id);if(!c||!e)return;
  if(e.kind==='progress'){c.pct=e.pct;c.phase=e.phase||'';c.speed=e.speed||'';
    const i=clonePhase(c.phase);if(e.total!=null)c.counts[i]={done:e.done,total:e.total};cloneRepaint();return;}
  if(e.kind!=='done')return;
  if(e.path)c.path=e.path;
  if(e.ok){Object.assign(c,{state:'done',pct:100,stats:e.stats||null,ms:e.ms||Math.round(performance.now()-c.t0)});
    showPasted(c.dest).then(async()=>{if(!CLONES.has(c.id)||!c.path)return;
      /* the Fleet Deck: the drawer opens the destination so the new folder's row shows */
      if(DECK?.on&&!rowFor(c.path))await deckReveal(c.path);
      if(rowFor(c.path)){selectRow(c.path);c.inTree=true;cloneDraw();}}).catch(()=>{});}
  else if(e.error==='Cancelled'){CLONES.delete(id);if(WZ.id===id)cloneWzClose('bg');}
  else{c.state='error';c.error=e.error||'The clone failed';}
  log.info('clone','done',{ok:!!e.ok,running:cloneRun().length});
  cloneDraw();
}
/* git's phase names onto the five rows of the Clone step */
const CLONE_PH=['Connecting to GitHub','Counting objects','Receiving objects','Resolving deltas','Checking out files'];
const clonePhase=p=>({'Enumerating objects':1,'Counting objects':1,'Compressing objects':1,'Receiving objects':2,'Resolving deltas':3,'Updating files':4})[p]||0;

/* ---- the wizard ---- */
const CWZ_IC={
  gh:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.3a6.8 6.8 0 0 0-2.15 13.25c.34.06.47-.15.47-.33v-1.2c-1.9.41-2.3-.9-2.3-.9-.31-.79-.76-1-.76-1-.62-.42.05-.41.05-.41.68.05 1.04.7 1.04.7.61 1.04 1.6.74 1.99.57.06-.44.24-.74.43-.91-1.51-.17-3.1-.76-3.1-3.37 0-.74.27-1.35.7-1.83-.07-.17-.3-.86.07-1.8 0 0 .57-.18 1.87.7a6.5 6.5 0 0 1 3.4 0c1.3-.88 1.87-.7 1.87-.7.37.94.14 1.63.07 1.8.44.48.7 1.09.7 1.83 0 2.62-1.6 3.2-3.11 3.37.24.21.46.62.46 1.25v1.86c0 .18.12.4.47.33A6.8 6.8 0 0 0 8 1.3z" fill="currentColor"/></svg>',
  folder:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4.5A1.5 1.5 0 0 1 3 3h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 6v6A1.5 1.5 0 0 1 13 13.5H3A1.5 1.5 0 0 1 1.5 12z" fill="currentColor"/></svg>',
  check:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4 6.6 11.4 12.6 4.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  warn:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 14.6 13.5H1.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.5v3.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11.6" r=".9" fill="currentColor"/></svg>',
  err:'<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 4.8v3.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11" r=".9" fill="currentColor"/></svg>',
  repo:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h8.5v9.5H4.8A1.3 1.3 0 0 0 3.5 13.3zM3.5 13.3A1.3 1.3 0 0 0 4.8 14.5H12V12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6 5h3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  lock:'<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.2" y="7" width="9.6" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.3 7V5.2a2.7 2.7 0 0 1 5.4 0V7" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  claude:'<svg viewBox="0 0 16 16" aria-hidden="true"><g stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4"/></g></svg>',
  term:'<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4.6 6.3 6.6 8 4.6 9.7M8.2 10h3.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8H3.5M7 4.5 3.5 8 7 11.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  down:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8.5M4.5 7.5 8 11l3.5-3.5M3 13.5h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'};
/* WZ: the open wizard. d is the draft (text, sp, dest, name, named: the user changed the name, anyway, check);
   id is the clone it shows from the Clone step on. CLONE_GH: the user's repos (gh repo list), asked at most every 5 minutes. */
const WZ={el:null,scrim:null,step:'',d:null,id:null,prev:null,lkT:0,ckT:0,ckSeq:0,lkSeq:0,picking:false,later:false,phi:-1,pickList:false};
let CLONE_GH=null,CLONE_GH_AT=0,CLONE_GH_P=null;
const CLONE_LK=new Map();
const CWZ_STEPS={repo:0,dest:1,run:2,done:3,fail:2};
function cloneGh(){
  if(CLONE_GH&&performance.now()-CLONE_GH_AT<300000)return Promise.resolve(CLONE_GH);
  return CLONE_GH_P??=cloneApi.repos().catch(()=>({state:'failed',data:null})).then(a=>{CLONE_GH=a;CLONE_GH_AT=performance.now();CLONE_GH_P=null;return a;});
}
/* Open the wizard for a clone into `dest` (`text`: a pasted repo, read at once; `key`: opened from the keyboard, no motion) */
function cloneOpen(dest,{text='',key=false}={}){
  if(WZ.el){
    /* one wizard: a draft takes the new folder and text; a clone it shows goes on in the background */
    if(!WZ.id){WZ.d.dest=dest;if(text)WZ.d.text=text;WZ.d.check=null;cloneWzStep('repo');return;}
    cloneWzClose('bg',true);
  }
  WZ.d={text,dest,name:'',named:false,check:null};WZ.id=null;WZ.later=false;
  cloneWzBuild(key);cloneWzStep('repo',true);
  cloneGh().then(()=>{if(WZ.el&&WZ.step==='repo')cloneWzRepoInfo();});
  log.info('clone','wizard',{via:text?'paste':key?'key':'menu'});
}
/* the wizard on a clone in CLONES (its progress, its end, its error) */
function cloneWzOn(id,key=false){
  const c=CLONES.get(id);if(!c)return;
  /* a draft in the wizard becomes this clone in place; another clone it shows goes on in the background */
  if(WZ.el&&WZ.id&&WZ.id!==id)cloneWzClose('bg',true);
  const fresh=!WZ.el;if(fresh)cloneWzBuild(key);
  WZ.id=id;WZ.d=c.d;cloneView=null;cloneWzStep(c.state==='running'?'run':c.state==='done'?'done':'fail',fresh);
  cloneDraw();
}
function cloneWzBuild(key){
  /* nothing sits over the dialog or under it: Settings, Ship, the cockpit panel and a menu close first */
  closePrefs(true);closeShip(true);ckPanel(false,true);closeMenu(true);
  /* the focus goes back where it was when the dialog closes (a swap keeps the first one's) */
  if(!dialogOpen||!WZ.prev)WZ.prev=document.activeElement;dialogOpen=true;
  const scrim=document.createElement('div');scrim.className='peek-scrim dlg-scrim top cwz-scrim'+(key?' now':'');
  const el=document.createElement('div');el.id='clone-wz';el.className='dlg top cwz'+(key?' now':'');el.tabIndex=-1;
  el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Clone a repository');
  el.innerHTML=`<div class="wh">${CWZ_IC.repo}<h3>Clone a repository</h3><button class="x" data-act="x" aria-label="Close">${CWZ_IC.x}</button></div><ol class="stp"><li><span class="n">1</span>Repository</li><li><span class="n">2</span>Destination</li><li><span class="n">3</span>Clone</li></ol><div class="body"></div><div class="ft"></div>`;
  el.addEventListener('click',cloneWzClick);el.addEventListener('input',cloneWzInput);
  scrim.onclick=()=>cloneWzEsc();
  document.body.append(scrim,el);WZ.el=el;WZ.scrim=scrim;
  document.addEventListener('keydown',cloneWzKey,true);
  if(key){scrim.classList.add('on');el.classList.add('on');}
  else requestAnimationFrame(()=>{scrim.classList.add('on');el.classList.add('on');});
}
/* how = 'bg': a running clone goes on in the background and a finished one stays on the bar's button; 'close': the
   clone it showed has been dealt with (a done or failed one leaves CLONES). `swap`: another wizard opens at once. */
function cloneWzClose(how='close',swap=false){
  if(!WZ.el)return;
  const el=WZ.el,scrim=WZ.scrim,id=WZ.id,c=id?CLONES.get(id):null;
  if(how==='close'&&c&&c.state!=='running')CLONES.delete(id);
  clearTimeout(WZ.lkT);clearTimeout(WZ.ckT);
  WZ.el=WZ.scrim=null;WZ.step='';WZ.id=null;WZ.d=null;WZ.picking=false;WZ.pickList=false;WZ.phi=-1;
  document.removeEventListener('keydown',cloneWzKey,true);
  el.classList.remove('on');scrim.classList.remove('on');
  if(el.classList.contains('now')){el.remove();scrim.remove();}else setTimeout(()=>{el.remove();scrim.remove();},220);
  if(!swap){dialogOpen=false;const p=WZ.prev;WZ.prev=null;if(p?.isConnected&&p.focus)p.focus({preventScroll:true});peekRelease();}
  cloneDraw();
}
/* Esc, the X and a click beside the dialog: while it clones, Do it in background; else Close */
function cloneWzEsc(){if(WZ.step==='run')cloneWzClose('bg');else cloneWzClose('close');}
/* keys: clone.next clone.close
   The wizard's own keys, before the page's other handlers (Nova AI's Esc and full screen still come first): Enter moves
   on (Next, Clone, Open Claude here), never on a button that has the keys (the button answers) and never a held key
   (the key that opened the dialog is past this listener already); Esc closes (Do it in background while it clones). */
function cloneWzKey(e){
  if(!WZ.el)return;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!e.repeat)cloneWzEsc();return;}
  if(e.key!=='Enter')return;
  const a=document.activeElement;
  if(a?.closest?.('#clone-wz')&&a.tagName==='BUTTON')return;
  e.preventDefault();e.stopPropagation();
  if(e.repeat||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey)return;
  cloneWzNext();
}
function cloneWzNext(){
  const s=WZ.step;
  if(s==='repo'){const b=WZ.el.querySelector('[data-act=next]');if(b&&!b.disabled)cloneWzToDest();}
  else if(s==='dest'){const b=WZ.el.querySelector('[data-act=clone]');if(b&&!b.disabled)cloneWzClone();}
  else if(s==='done')cloneWzAct('claude');
}
/* a step change slides the body 12 px (from the right going on, from the left going back) with a 180 ms fade on the
   strong ease-out; only the fade under reduced motion; nothing when the dialog has just opened */
function cloneWzSlide(back){
  const b=WZ.el?.querySelector('.body');if(!b?.animate)return;
  const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
  b.animate(still?[{opacity:0},{opacity:1}]:[{opacity:0,translate:(back?-12:12)+'px 0'},{opacity:1,translate:'0 0'}],{duration:180,easing:'cubic-bezier(.23,1,.32,1)'});
}
function cloneWzStp(states){
  WZ.el.querySelectorAll('.stp li').forEach((li,i)=>{const st=states[i]||'';li.className=st;li.querySelector('.n').innerHTML=st==='done'?CWZ_IC.check:String(i+1);});
}
function cloneWzStep(step,first=false){
  if(!WZ.el)return;
  const was=WZ.step;WZ.step=step;WZ.phi=-1;WZ.pickList=false;
  const el=WZ.el,body=el.querySelector('.body'),ft=el.querySelector('.ft'),h3=el.querySelector('.wh h3'),x=el.querySelector('.wh .x'),c=WZ.id?CLONES.get(WZ.id):null,d=WZ.d;
  h3.textContent='Clone a repository';x.setAttribute('aria-label','Close');body.className='body';ft._h='';
  const fx=el.querySelector('[data-info]');if(fx)fx._h='';
  if(step==='repo'){
    cloneWzStp(['cur']);
    body.innerHTML=`<div class="field" data-f="repo"><input data-in="repo" spellcheck="false" autocomplete="off" placeholder="owner/repo, or any git address" aria-label="Repository to clone"><span class="st"></span></div><div data-info="repo"></div>`;
    ft.innerHTML=`<span class="hint">Into&nbsp;<span class="mono"></span></span><button class="btn quiet" data-act="close">Cancel</button><button class="btn" data-act="next" disabled>Next <span class="kb">Enter</span></button>`;
    const into=ft.querySelector('.mono');into.textContent=cloneWhere(d.dest);into.dataset.tip=into.textContent;
    const inp=body.querySelector('input');inp.value=d.text||'';
    inp.focus({preventScroll:true});inp.setSelectionRange(inp.value.length,inp.value.length);
    cloneWzRead();
  }else if(step==='dest'){
    cloneWzStp(['done','cur']);
    body.innerHTML=`<div class="lbl" data-lbl>It will create</div><div class="dest">${CWZ_IC.folder}<span class="path"><span class="p"></span><span data-nm></span></span></div><div class="drow" hidden><span class="lbl">Folder name</span><div class="field"><input data-in="name" spellcheck="false" autocomplete="off" aria-label="Folder name"></div><button class="btn ghosty" data-act="pick">Change folder...</button></div><div data-info="dest"></div>`;
    body.querySelector('[data-in=name]').value=d.name;
    ft.innerHTML='';
    cloneWzDestPaint();cloneWzCheck();
    el.focus({preventScroll:true});
  }else if(step==='run'){
    cloneWzStp(['done','done','cur']);
    h3.textContent='Cloning '+cloneFull(c);x.setAttribute('aria-label','Do it in background');
    body.innerHTML=`<div class="pcrow"><span class="pc" data-r="pc"></span><span class="sp" data-r="sp"></span></div><div class="cbar lg"><i data-r="bar"></i></div><div class="phases" data-r="ph"></div><div class="sub2">Into <span class="mono"></span></div>`;
    body.querySelector('.sub2 .mono').textContent=c.path;
    ft.innerHTML=`<button class="btn quiet" data-act="cancel">Cancel</button><span class="hint"></span><button class="btn ghosty" data-act="bg">Do it in background</button>`;
    el.focus({preventScroll:true});cloneWzRunPaint();
  }else if(step==='done'){
    cloneWzStp(['done','done','done']);body.classList.add('done');
    const st=c.stats,bits=[];
    if(st){bits.push(st.files+(st.files===1?' file':' files'),cloneMB(st.bytes));if(st.branch)bits.push('branch '+st.branch);}
    const took=Math.max(1,Math.round((c.ms||0)/1000)),inRoot=!!rootPath&&within(c.path,rootPath);
    body.innerHTML=`<div class="ready"><span class="okmark">${CWZ_IC.check}</span><div><h4></h4><p></p></div></div><div class="where">${CWZ_IC.folder}<span class="path"></span>${inRoot?'<button class="btn quiet" data-act="show">Show in sidebar</button>':''}</div><div class="next"><button class="btn cl" data-act="claude">${CWZ_IC.claude}Open Claude here <span class="kb">Enter</span></button><button class="btn ghosty" data-act="term">${CWZ_IC.term}Open terminal</button></div>`;
    body.querySelector('h4').textContent=c.name+' is ready';
    body.querySelector('.ready p').textContent=(bits.length?bits.join(', ')+'. ':'')+'Took '+took+' s.';
    body.querySelector('.where .path').textContent=c.path;
    ft.innerHTML=`<span class="hint"></span><button class="btn quiet" data-act="close">Close</button>`;
    ft.querySelector('.hint').textContent=c.inTree?'The new folder is selected in the sidebar.':'';
    el.focus({preventScroll:true});
  }else if(step==='fail'){
    cloneWzStp(['done','done','bad']);
    body.innerHTML=`<div class="call e"><div class="hd"><span class="bad">${CWZ_IC.err}</span><div><b></b> <span data-why></span></div></div><div class="acts"><button class="btn" data-act="retry">Try again</button></div></div>`;
    body.querySelector('.call b').textContent='Could not clone '+cloneFull(c)+'.';body.querySelector('[data-why]').textContent=c.error;
    ft.innerHTML=`<span class="hint">Into&nbsp;<span class="mono"></span></span><button class="btn quiet" data-act="close">Close</button>`;
    ft.querySelector('.mono').textContent=c.path;
    el.focus({preventScroll:true});
  }
  if(!first&&was&&was!==step)cloneWzSlide(CWZ_STEPS[step]<CWZ_STEPS[was]);
}
/* ---- step 1: the repository, read on every key, then asked of GitHub after a short pause ---- */
function cloneWzInput(e){
  const t=e.target;if(!WZ.d)return;
  if(t.dataset.in==='repo'){WZ.d.text=t.value;cloneWzRead();}
  else if(t.dataset.in==='name'){WZ.d.name=t.value;WZ.d.named=true;cloneWzDestPaint();clearTimeout(WZ.ckT);WZ.ckT=setTimeout(cloneWzCheck,120);}
}
async function cloneWzRead(){
  const d=WZ.d,text=d.text||'',seq=++WZ.lkSeq;
  const sp=text.trim()?await cloneApi.parse(text).catch(()=>null):null;
  if(!WZ.el||WZ.step!=='repo'||seq!==WZ.lkSeq)return;
  d.sp=sp;clearTimeout(WZ.lkT);
  if(sp&&!sp.host){const k=(sp.owner+'/'+sp.repo).toLowerCase();
    if(!CLONE_LK.has(k))WZ.lkT=setTimeout(()=>{cloneApi.lookup(text).catch(()=>({state:'failed',data:null})).then(a=>{CLONE_LK.set(k,a);if(CLONE_LK.size>50)CLONE_LK.delete(CLONE_LK.keys().next().value);if(WZ.step==='repo')cloneWzRepoInfo();});},350);}
  cloneWzRepoInfo();
}
const cloneLk=sp=>sp&&!sp.host?CLONE_LK.get((sp.owner+'/'+sp.repo).toLowerCase())||null:null;
/* the closest of the user's repos to a name GitHub does not know (at most two letters off) */
function cloneNear(name){
  const list=CLONE_GH?.data||[],a=name.toLowerCase();let best=null,bd=3;
  const lev=(x,y)=>{const m=x.length,n=y.length;if(Math.abs(m-n)>2)return 9;let p=[...Array(n+1).keys()];
    for(let i=1;i<=m;i++){const q=[i];for(let j=1;j<=n;j++)q[j]=Math.min(p[j]+1,q[j-1]+1,p[j-1]+(x[i-1]===y[j-1]?0:1));p=q;}return p[n];};
  for(const r of list){const dd=lev(a,r.name.toLowerCase());if(dd>0&&dd<bd){bd=dd;best=r.name;}}
  return best;
}
function cloneWzRepoInfo(){
  if(!WZ.el||WZ.step!=='repo')return;
  const d=WZ.d,sp=d.sp,text=(d.text||'').trim(),lk=cloneLk(sp),gh=CLONE_GH,el=WZ.el;
  const box=el.querySelector('[data-info=repo]'),field=el.querySelector('[data-f=repo]'),st=field.querySelector('.st'),next=el.querySelector('[data-act=next]');
  const nf=!!sp&&lk?.state==='not_found';
  field.classList.toggle('bad',nf);
  st.className='st '+(nf?'bad':sp?'ok':'');st.innerHTML=nf?CWZ_IC.err:sp?CWZ_IC.check:'';
  next.disabled=!sp||nf;
  let h='';
  if(nf){const near=cloneNear(sp.owner+'/'+sp.repo);
    h=`<div class="call e"><div class="hd"><span class="bad">${CWZ_IC.err}</span><div><b>Not found on GitHub.</b> The name may be misspelled, or the repo is private to an account gh is not signed in to.</div></div>${near?`<div class="acts"><button class="btn ghosty" data-act="use" data-name="${esc(near)}">Use ${esc(near)}</button></div>`:''}</div>`;}
  else if(sp){const ex=cloneExtra(d.text);
    h=`<div class="hint"><span class="ok">${CWZ_IC.check}</span><span>Read as <b class="mono">${esc(sp.owner+'/'+sp.repo)}</b>${sp.host?' on '+esc(sp.host):''}.${ex?' The '+esc(ex)+' part is left out.':''}</span></div>`;
    const i=lk?.state==='ok'?lk.data:null;
    if(i){const more=[];if(i.branch)more.push('Branch '+i.branch);if(i.kb)more.push(cloneMB(i.kb*1024));if(i.pushed)more.push('updated '+cloneAgo(Date.now()/1000-i.pushed));
      const line=[i.description?i.description.replace(/\.?$/,'.'):'',more.length?more.join(', ')+'.':''].filter(Boolean).join(' ');
      h+=`<div class="rcard">${i.private?CWZ_IC.lock:CWZ_IC.repo}<div><b>${esc(i.name)}</b> <span class="tag${i.private?' pv':''}">${i.private?'Private':'Public'}</span>${line?`<p>${esc(line)}</p>`:''}</div></div>`;}}
  else if(gh?.state==='signed_out'&&!WZ.later&&!text)
    h=`<div class="call w"><div class="hd"><span class="warn">${CWZ_IC.warn}</span><div><b>gh is not signed in.</b> Your repo list and private repos need it. Public repos clone without it.</div></div><div class="acts"><button class="btn" data-act="signin">Sign in (opens a terminal with gh auth login)</button><button class="btn quiet" data-act="later">Not now</button></div></div>`;
  else{
    const q=text.toLowerCase(),list=(gh?.state==='ok'?gh.data||[]:[]).filter(r=>!q||r.name.toLowerCase().includes(q)).slice(0,5);
    if(list.length)h=`<div class="lbl">Your repos on GitHub</div><div class="repos">${list.map(r=>{const [o,n]=r.name.split('/');
      return `<button class="repo" data-act="use" data-name="${esc(r.name)}">${r.private?CWZ_IC.lock:CWZ_IC.repo}<span class="nm"><i>${esc(o)}/</i>${esc(n)}</span>${r.private?'<span class="tag pv">Private</span>':''}<span class="when">${r.pushed?esc(cloneAgo(Date.now()/1000-r.pushed)):''}</span></button>`;}).join('')}</div>`;
    else if(text)h=`<div class="hint"><span class="bad">${CWZ_IC.err}</span><span>Not a repository yet: owner/repo on GitHub, or a git address from any host.</span></div>`;
  }
  if(box._h!==h){box._h=h;box.innerHTML=h;}
}
function cloneWzToDest(){
  const d=WZ.d;if(!d?.sp)return;
  if(!d.named)d.name=d.sp.repo;d.check=null;
  cloneWzStep('dest');
}
/* ---- step 2: the destination, the full path it creates and every check ---- */
function cloneWzDestPaint(){
  if(!WZ.el||WZ.step!=='dest')return;
  const d=WZ.d,el=WZ.el,name=d.name.trim(),ck=d.check,sep=FS.sep,at=cloneWhere(d.dest);
  el.querySelector('.dest .p').textContent=at.endsWith(sep)?at:at+sep;
  el.querySelector('[data-nm]').textContent=name;
  const exists=!!ck?.exists,inside=!!ck?.inside&&!d.anyway,clean=!!ck&&ck.destOk&&ck.nameOk&&!exists&&!inside;
  el.querySelector('[data-lbl]').textContent=exists?'It would create':'It will create';
  el.querySelector('.drow').hidden=!(d.named||!ck||clean||!ck.nameOk);
  let h='';
  if(WZ.pickList)h=cloneWzPickList();
  else if(!ck)h='';
  else if(!ck.destOk)h=`<div class="call e"><div class="hd"><span class="bad">${CWZ_IC.err}</span><div><b>${esc(at)} is not there any more.</b> Choose another folder.</div></div><div class="acts"><button class="btn ghosty" data-act="pick">Change folder...</button></div></div>`;
  else if(!ck.nameOk)h=`<div class="checks"><div><span class="bad">${CWZ_IC.err}</span>${name?'That is not a name a folder can have.':'The folder needs a name.'}</div></div>`;
  else if(exists)h=`<div class="call e"><div class="hd"><span class="bad">${CWZ_IC.err}</span><div><b>${esc(cloneWhere(d.dest,name))} already exists.</b> ${ck.same?'It is a clone of the same repo'+(ck.pulledSecs!=null?', last pulled '+esc(cloneAgo(ck.pulledSecs)):'')+'.':'It is another folder, and Nova never clones over one.'}</div></div><div class="acts"><button class="btn" data-act="existing">Open the existing one</button>${ck.free?`<button class="btn ghosty" data-act="rename" data-name="${esc(ck.free)}">Name it ${esc(ck.free)}</button>`:''}<button class="btn ghosty" data-act="pick">Change folder...</button></div></div>`;
  else if(inside){const top=ck.inside,tn=baseName(top),up=FS.parent(top);
    h=`<div class="call w"><div class="hd"><span class="warn">${CWZ_IC.warn}</span><div><b>This is inside the git project ${esc(tn)}.</b> ${esc(tn)} would see ${esc(name)} as new, untracked files.</div></div><div class="acts">${up&&FS.norm(up)!==FS.norm(top)?`<button class="btn" data-act="up" data-dir="${esc(up)}">Use ${esc(cloneWhere(up,name))}</button>`:''}<button class="btn ghosty" data-act="pick">Change folder...</button></div></div>`;}
  else h=`<div class="checks"><div><span class="ok">${CWZ_IC.check}</span>No folder named ${esc(name)} there yet</div><div><span class="ok">${CWZ_IC.check}</span>${esc(baseName(d.dest)||d.dest)} is not inside a git project</div></div>`;
  const ft=`<button class="btn quiet" data-act="back">${CWZ_IC.back}Back</button><span class="hint"></span>`+(inside&&!exists&&ck?.nameOk&&!WZ.pickList?`<button class="btn ghosty" data-act="anyway">Clone here anyway</button>`:`<button class="btn" data-act="clone"${clean&&!WZ.pickList?'':' disabled'}>${CWZ_IC.down}Clone <span class="kb">Enter</span></button>`);
  const box=el.querySelector('[data-info=dest]'),f=el.querySelector('.ft');
  if(box._h!==h){const had=box.contains(document.activeElement);box._h=h;box.innerHTML=h;if(had)el.focus({preventScroll:true});}
  if(f._h!==ft){const had=f.contains(document.activeElement);f._h=ft;f.innerHTML=ft;if(had)el.focus({preventScroll:true});}
}
async function cloneWzCheck(){
  const d=WZ.d;if(!d||WZ.step!=='dest')return;
  const seq=++WZ.ckSeq,name=d.name.trim();
  const ck=await cloneApi.check(d.text,d.dest,name).catch(()=>null);
  if(!WZ.el||WZ.step!=='dest'||seq!==WZ.ckSeq||WZ.d!==d)return;
  d.check=ck||{destOk:false,nameOk:cloneNameOk(name),exists:false,same:false,pulledSecs:null,inside:null,free:null};
  cloneWzDestPaint();
}
/* "Change folder...": Windows' folder picker in the app (Rust clone_pick_folder); the demo lists its folders here */
async function cloneWzPick(){
  const d=WZ.d;if(!d||WZ.picking)return;
  WZ.picking=true;
  const got=await cloneApi.pick(d.dest).catch(e=>{toast(e?.message||String(e));return null;});WZ.picking=false;
  if(!WZ.el||WZ.d!==d)return;
  if(got===undefined){WZ.pickList=true;cloneWzDestPaint();return;}
  if(got){d.dest=got;d.anyway=false;d.check=null;cloneWzDestPaint();cloneWzCheck();}
  WZ.el.focus({preventScroll:true});
}
function cloneWzPickList(){
  const dirs=[DEMO_TOP];
  const walk=(r,depth)=>{for(const e of demoList(r).filter(e=>e.dir).sort((a,b)=>NAME_CMP.compare(a.name,b.name))){const rr=(r?r+'/':'')+e.name;dirs.push(dfull(rr));if(depth<1)walk(rr,depth+1);}};
  walk('',0);
  return `<div class="lbl">Clone into</div><div class="repos">${dirs.slice(0,12).map(p=>`<button class="repo" data-act="dir" data-dir="${esc(p)}">${CWZ_IC.folder}<span class="nm">${esc(p)}</span></button>`).join('')}</div>`;
}
/* ---- step 3: the clone ---- */
function cloneWzClone(){
  const d=WZ.d;if(!d?.sp)return;
  cloneBegin(d.dest,d.text,{name:d.name.trim(),show:true,d:{...d}}).then(c=>{if(c&&WZ.id===c.id&&c.state==='error'&&c.refused)cloneWzRefused(c);});
}
/* Rust refused before anything ran: text that is no repo goes back to step 1, a folder that is there now (or gone) to step 2 */
function cloneWzRefused(c){
  const d=c.d;
  if(/not a repository address/.test(c.error)){CLONES.delete(c.id);WZ.id=null;WZ.d=d;cloneWzStep('repo');}
  else if(/already exists|folder is gone|name a folder/.test(c.error)){CLONES.delete(c.id);WZ.id=null;WZ.d=d;d.check=null;cloneWzStep('dest');}
  else cloneWzStep('fail');
  cloneDraw();
}
function cloneWzRunPaint(){
  const c=WZ.id?CLONES.get(WZ.id):null,el=WZ.el;if(!c||!el||WZ.step!=='run')return;
  el.querySelector('[data-r=pc]').textContent=c.pct+'%';
  el.querySelector('[data-r=bar]').style.width=c.pct+'%';
  const sec=(performance.now()-c.t0)/1000,left=c.pct>=8&&c.pct<100?Math.round(sec*(100-c.pct)/c.pct):null;
  el.querySelector('[data-r=sp]').textContent=[cloneSpeed(c.speed),left==null?'':left<60?'about '+Math.max(1,left)+' s left':'about '+Math.round(left/60)+' min left'].filter(Boolean).join('\n');
  const i=clonePhase(c.phase),ph=el.querySelector('[data-r=ph]');
  if(WZ.phi!==i){WZ.phi=i;
    ph.innerHTML=CLONE_PH.map((t,k)=>k<i?`<div class="d"><span class="ok">${CWZ_IC.check}</span>${t}<span class="n"></span></div>`:k===i?`<div class="now"><span class="spin"></span>${t}<span class="n"></span></div>`:`<div><span class="o"></span>${t}</div>`).join('');}
  ph.querySelectorAll('.n').forEach((n,k)=>{const x=c.counts[k];n.textContent=!x?'':k<i?String(x.total):x.done+' / '+x.total;});
}
/* the buttons inside the wizard */
function cloneWzClick(e){
  const b=e.target.closest('[data-act]');if(!b||!WZ.el||b.disabled)return;
  const act=b.dataset.act,d=WZ.d,c=WZ.id?CLONES.get(WZ.id):null;
  if(act==='x')cloneWzEsc();
  else if(act==='close')cloneWzClose('close');
  else if(act==='next')cloneWzToDest();
  else if(act==='use'){d.text=b.dataset.name;d.named=false;cloneWzStep('repo');}
  else if(act==='later'){WZ.later=true;cloneWzRepoInfo();WZ.el.querySelector('[data-in=repo]')?.focus();}
  else if(act==='signin'){cloneWzClose('close');CLONE_GH=null;runIn(rootPath,'gh auth login','gh auth login');}
  else if(act==='back')cloneWzStep('repo');
  else if(act==='pick')cloneWzPick();
  else if(act==='dir'||act==='up'){d.dest=b.dataset.dir;d.anyway=false;d.check=null;WZ.pickList=false;cloneWzDestPaint();cloneWzCheck();WZ.el.focus({preventScroll:true});}
  else if(act==='rename'){d.name=b.dataset.name;d.named=true;const i=WZ.el.querySelector('[data-in=name]');if(i)i.value=d.name;d.check=null;cloneWzDestPaint();cloneWzCheck();WZ.el.focus({preventScroll:true});}
  else if(act==='anyway'){d.anyway=true;cloneWzClone();}
  else if(act==='existing'){const p=cloneWhere(d.dest,d.name.trim());cloneWzClose('close');if(!sideShow(p))toast('It is outside the sidebar folder: '+baseName(p));}
  else if(act==='clone')cloneWzClone();
  else if(act==='cancel'){if(c)cloneApi.cancel(c.id);}
  else if(act==='bg')cloneWzClose('bg');
  else if(act==='retry'&&c){const dd=c.d;CLONES.delete(c.id);WZ.id=null;WZ.d=dd;dd.check=null;cloneDraw();cloneWzStep('dest');}
  else cloneWzAct(act);
}
/* the Done step's choices (Enter is Open Claude here) */
function cloneWzAct(act){
  const c=WZ.id?CLONES.get(WZ.id):null;if(!c||c.state!=='done')return;
  const p=c.path;
  if(act==='claude'){cloneWzClose('close');const t=openAgent(p);bringToFront(t);t.term?.focus();}
  else if(act==='term'){cloneWzClose('close');const t=createTerm({cwd:p,x:40+tiles.length*28,y:56+tiles.length*28,link:front,type:REAL?null:'ls'});bringToFront(t);ping(t);}
  else if(act==='show'){cloneWzClose('close');sideShow(p);}
}

/* ---- the status card above the bar's button (round 46 B): every clone with Cancel and Open the dialog ---- */
const cloneCardEl=()=>$('#clone-card')||(()=>{const d=document.createElement('div');d.id='clone-card';d.className='clone-card';d.hidden=true;
  d.setAttribute('role','dialog');d.setAttribute('aria-label','Clones');d.addEventListener('click',cloneCardClick);document.body.appendChild(d);return d;})();
function cloneListHtml(){
  return [...CLONES.values()].filter(c=>c.id!==WZ.id).map(c=>{const nm=esc(cloneFull(c)),w=esc(c.path);
    if(c.state==='running')return `<div class="it" data-id="${c.id}" data-tip="${w}"><h5><b>Cloning ${nm}</b><span data-pct="${c.id}"></span></h5><div class="cbar lg"><i data-bar="${c.id}"></i></div><div class="meta"><span data-phase="${c.id}"></span><span data-speed="${c.id}"></span></div><div class="acts"><button class="btn ghosty" data-act="cancel" data-id="${c.id}">Cancel</button><button class="btn ghosty" data-act="open" data-id="${c.id}">Open the dialog</button></div></div>`;
    if(c.state==='done')return `<div class="it" data-id="${c.id}" data-tip="${w}"><h5><b>Cloned ${nm}</b></h5><div class="acts l"><button class="btn" data-act="open" data-id="${c.id}">What next...</button><button class="btn ghosty" data-act="drop" data-id="${c.id}">Do nothing</button></div></div>`;
    return `<div class="it" data-id="${c.id}" data-tip="${w}"><h5><b>Could not clone ${nm}</b></h5><p>${esc(c.error)}</p><div class="acts l"><button class="btn ghosty" data-act="open" data-id="${c.id}">Open the dialog</button><button class="btn ghosty" data-act="drop" data-id="${c.id}">Close</button></div></div>`;}).join('');
}
function cloneCardDraw(){
  const el=cloneCardEl();
  if(cloneView&&!cloneBtnOn())cloneView=null;
  $('#clone-btn')?.setAttribute('aria-expanded',cloneView?'true':'false');
  if(!cloneView){el.hidden=true;return;}
  /* the markup is rebuilt only when what it shows changes; progress only sets text and widths */
  const key=[...CLONES.values()].filter(x=>x.id!==WZ.id).map(x=>x.id+x.state).join(',');
  if(el._key!==key){el._key=key;el.innerHTML=cloneListHtml();}
  for(const x of CLONES.values()){
    el.querySelectorAll(`[data-pct="${x.id}"]`).forEach(n=>n.textContent=x.pct+'%');
    el.querySelectorAll(`[data-bar="${x.id}"]`).forEach(n=>n.style.width=x.pct+'%');
    const ct=x.counts[clonePhase(x.phase)];
    el.querySelectorAll(`[data-phase="${x.id}"]`).forEach(n=>n.textContent=x.phase==='Starting'?CLONE_PH[0]:x.phase+(ct?' '+ct.done+'/'+ct.total:''));
    el.querySelectorAll(`[data-speed="${x.id}"]`).forEach(n=>n.textContent=cloneSpeed(x.speed));}
  el.hidden=false;
  const W=innerWidth,H=innerHeight,w=el.offsetWidth,h=el.offsetHeight,b=$('#clone-btn').getBoundingClientRect();
  el.style.left=clamp(8,b.left+b.width/2-w/2,W-w-8)+'px';el.style.top=clamp(8,b.top-h-8,H-h-8)+'px';
}
function cloneCardClick(e){
  const b=e.target.closest('[data-act]');if(!b)return;
  const id=b.dataset.id,c=CLONES.get(id),act=b.dataset.act;if(!c)return;
  if(act==='cancel')cloneApi.cancel(id);
  else if(act==='open'){cloneView=null;cloneWzOn(id);}
  else if(act==='drop'){CLONES.delete(id);cloneDraw();}
}
/* the bar's button: a ring and the percentage while cloning, then "Cloned x" or "Clone failed" until dealt with;
   the clone the wizard shows is in the wizard, not on the button */
const cloneBtnOn=()=>[...CLONES.values()].some(c=>c.id!==WZ.id);
function cloneBtnDraw(){
  const b=$('#clone-btn');if(!b)return;
  const all=[...CLONES.values()].filter(c=>c.id!==WZ.id),run=all.filter(c=>c.state==='running'),done=all.filter(c=>c.state==='done'),on=all.length>0;
  if(on!==cloneBtnWas){cloneBtnWas=on;renderStrip();}
  b.hidden=!on;if(!on)return;
  if(!b.firstChild)b.innerHTML='<span class="ring"></span><span class="t"></span>';
  const avg=run.length?Math.round(run.reduce((s,c)=>s+c.pct,0)/run.length):100;
  b.querySelector('.ring').style.setProperty('--p',avg);
  b.querySelector('.t').textContent=run.length>1?'Cloning '+run.length+' repos '+avg+'%':run.length?'Cloning '+run[0].name+' '+run[0].pct+'%':done.length?'Cloned '+done[0].name+(done.length>1?' +'+(done.length-1):''):'Clone failed';
  b.classList.toggle('fin',!run.length&&!!done.length);b.classList.toggle('bad',!run.length&&!done.length);
  b.dataset.tip=run.length?'Clones running: click for their status':'Click to choose what to do next';
}
$('#clone-btn').addEventListener('click',e=>{
  e.stopPropagation();
  if(cloneView){cloneView=null;cloneDraw();return;}
  const all=[...CLONES.values()].filter(c=>c.id!==WZ.id);
  /* one finished or failed clone: its own step in the dialog; else the card with all of them */
  if(all.length===1&&all[0].state!=='running'){cloneWzOn(all[0].id);return;}
  cloneView='list';cloneDraw();
});
function cloneDraw(){cloneRaf=0;
  /* the wizard follows its clone: progress in place, Done or the error when it ends */
  if(WZ.el&&WZ.id){const c=CLONES.get(WZ.id);
    if(!c)cloneWzClose('bg');
    else if(!(c.state==='error'&&c.refused)){const want=c.state==='running'?'run':c.state==='done'?'done':'fail';
      if(want!==WZ.step)cloneWzStep(want);else if(want==='run')cloneWzRunPaint();
      else if(want==='done'){const h=WZ.el.querySelector('.ft .hint');if(h)h.textContent=c.inTree?'The new folder is selected in the sidebar.':'';}}}
  cloneCardDraw();cloneBtnDraw();}
const cloneRepaint=()=>{if(!cloneRaf)cloneRaf=requestAnimationFrame(cloneDraw);};
/* closing Nova with a clone running asks first: it would be stopped and its half folder removed */
async function cloneCloseOk(){
  if(!cloneRun().length)return true;
  if(await askChoice('A clone is still running','Closing Nova stops it. The half-cloned folder is removed.',[['keep','Keep Nova open'],['close','Close anyway',true]])!=='close')return false;
  for(const c of cloneRun())cloneApi.cancel(c.id);
  return true;
}
/* a repo pasted anywhere but a terminal or a text field opens the wizard with it */
document.addEventListener('paste',async e=>{
  if(dialogOpen||e.defaultPrevented)return;
  const t=e.target,a=document.activeElement;
  if(t?.closest?.('.xterm,input,textarea,select,[contenteditable]')||a?.closest?.('.xterm,input,textarea,select,[contenteditable]'))return;
  const text=(e.clipboardData?.getData('text/plain')||'').trim();
  if(!text||text.length>400||text.includes('\n'))return;
  const sp=await cloneApi.parse(text).catch(()=>null);if(!sp||dialogOpen)return;
  /* an ordinary web link has the same shape as another host's address: only a clear clone address opens it */
  if(sp.host&&!/^git clone |^ssh:|^[\w.+-]+@|\.git$/.test(text))return;
  cloneOpen(cloneDefaultDest(),{text});
});
