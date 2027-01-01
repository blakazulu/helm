/* ---- remote status (round 13, mockups/round13-remote.html variant 1 "Row marks"): CI, the live Netlify site, PRs and
   the changelog of each active project. The Nova app asks Rust (remote.rs: gh and netlify-cli, no shell), the demo has
   fixed samples. Polled only while Nova has the focus: every 180 s, every 45 s for
   20 minutes after a push seen in that project, and from the popover's refresh. Marks and the popover only read REM.
   Logged: counts only (Rust), never URLs, titles or CI text. ---- */
const REM={by:new Map(),hot:new Map(),busy:false,timer:0,polls:0};
const RM_EVERY=180000,RM_HOT=45000,RM_HOT_FOR=20*60000,RM_STALE=15*60000;
function rmOf(r){return r?REM.by.get(FS.norm(r.top))||null:null;}
/* a push seen in a project (its unpushed commits went to 0): CI and Netlify start now, so look more often for a while */
function rmPushed(r,was,wasBr){if(!(was>0)||(r.ahead||0)>0||(wasBr!=null&&r.branch!==wasBr))return;REM.hot.set(FS.norm(r.top),Date.now()+RM_HOT_FOR);if(!document.hidden&&document.hasFocus())rmPoll(false,r.top);}
const DEMO_REMOTE=(()=>{const m=60000,now=Date.now(),gh='https://github.com/demo/',nf='https://app.netlify.com/sites/';return {
  'pixel-notes':{ci:{state:'fail',summary:'e2e (webkit) failed',detail:'build › Run e2e',note:"Locator not found: getByRole('button', { name: 'Save' })",url:gh+'pixel-notes/actions/runs/1',at:now-6*m},
    deploy:{state:'ok',summary:'Live on Netlify (build skipped)',url:nf+'pixel-notes/deploys',at:now-4*m},
    prs:[{label:'winget',number:2841,state:'open',checks:'running',url:'https://github.com/microsoft/winget-pkgs/pull/2841',at:now-60*m}],
    release:{version:'1.3.0',hasChangelog:true,unreleased:2,touched:true,problem:''}},
  'nebula-app':{ci:{state:'ok',summary:'3 checks passed',detail:'',note:'',url:gh+'nebula-app/actions',at:now-25*m},
    deploy:{state:'running',summary:'Netlify deploying',url:nf+'nebula-app/deploys',at:now},prs:[],
    release:{version:'2.14.0',hasChangelog:true,unreleased:4,touched:true,problem:''}},
  'orbit-api':{ci:{state:'ok',summary:'1 check passed',detail:'',note:'',url:gh+'orbit-api/actions',at:now-90*m},deploy:null,prs:[],
    release:{version:'0.9.2',hasChangelog:true,unreleased:0,touched:false,problem:'stale'}}};})();
/* only=a project's top: that one now (the popover's refresh, a push); force also skips Rust's site and PR caches */
function rmAgain(){const a=REM.again;REM.again=null;if(a)rmPoll(a.force,a.only);}
async function rmPoll(force,only){
  if(REM.busy){if(force||only)REM.again={force,only};return;}if(!force&&!only&&(document.hidden||!document.hasFocus()))return;
  const now=Date.now();
  const due=(only?[REPOS.get(FS.norm(only))].filter(Boolean):activeRepos()).filter(r=>{if(force||only)return true;
    const k=FS.norm(r.top),got=REM.by.get(k),hot=(REM.hot.get(k)||0)>now;return !got||now-(got.at||0)>=(hot?RM_HOT:RM_EVERY);});
  if(!due.length)return;REM.busy=true;REM.polls++;
  try{
    const list=REAL?await desktop.nova.remoteStatus(due.map(r=>r.top),!!force)
      :due.map(r=>({top:r.top,ci:null,deploy:null,prs:[],release:null,...(DEMO_REMOTE[baseName(r.top)]||{})}));
    /* Nova AI's digest: CI and deploys that ended since the last read (part 7693) */
    for(const x of list){const k=FS.norm(x.top),prev=REM.by.get(k),next={at:now,okAt:now,...x};REM.by.set(k,next);dgRemote(x.top,prev,next);}
  }catch(e){log.warn('remote','status failed',{reason:String(e?.message||e).slice(0,120)});}
  finally{REM.busy=false;}
  rmPaint();wgPaintAll();
  rmAgain();
}
function rmPaint(){projPaint();railSoon();ckPaint();}
/* the marks of one project, as [class, title]: CI, the live site, each PR, then the changelog */
function rmMarkList(x){
  if(!x)return[];const out=[],cls=st=>st==='ok'?'ok':st==='fail'?'fail':'run';
  if(x.ci)out.push([cls(x.ci.state),x.ci.state==='fail'?'CI failed: '+x.ci.summary:x.ci.state==='ok'?'CI passed':'CI running: '+x.ci.summary]);
  if(x.deploy)out.push([cls(x.deploy.state),x.deploy.summary||'Live on Netlify']);
  for(const p of x.prs||[]){const st=p.state==='merged'?'ok':p.state==='closed'||p.checks==='fail'?'fail':p.checks==='ok'?'ok':'run';
    out.push([st,`${p.label} PR #${p.number}: ${p.state==='merged'?'merged':p.state==='closed'?'closed':p.checks==='fail'?'checks failing':p.checks==='ok'?'checks passed':'checks running'}`]);}
  if(x.release?.problem)out.push(['warn',x.release.problem==='missing'?'No CHANGELOG.md':'Changelog not updated']);
  return out;
}
/* puts a project's marks on a row or a card; touches the DOM only when they changed */
function rmMarks(el,r){
  const x=rmOf(r),list=rmMarkList(x),h=list.map(([c,t])=>`<i class="${c}" role="img" aria-label="${esc(t)}" data-tip="${esc(t)}"></i>`).join('');
  let m=el.querySelector(':scope>.rmk');
  if(!h){if(m)m.remove();el._rmk='';return;}
  if(!m){m=document.createElement('span');m.className='rmk';el.appendChild(m);}
  if(el._rmk!==h||!m.innerHTML){el._rmk=h;m.innerHTML=h;}
  m.classList.toggle('stale',Date.now()-(x.okAt||x.at||0)>RM_STALE);
}
/* the status tiles (the user picked mockups/status-card/c-status-tiles.html, 2026-12-15): one tile per check, its state as
   a big word and its age; only a failed CI tile grows its step, first error and Open logs / Ask Claude why. A click on a
   tile opens its page; a refresh sits under the grid */
const rmAgo=at=>{const m=Math.max(0,Math.round((Date.now()-at)/60000));return m<1?'now':m<60?m+'m ago':Math.round(m/60)+'h ago';};
function rmHTML(r){
  const x=rmOf(r);if(!x)return '';
  const cls=st=>st==='ok'?'ok':st==='fail'?'fail':'run',W={ci:{ok:'Passed',fail:'Failed',run:'Running'},dep:{ok:'Live',fail:'Failed',run:'Deploying'}};
  const tile=(st,k,word,sub,o={})=>`<div class="rm-tile ${st}${o.wide?' wide':''}"${o.url?` data-url="${esc(o.url)}"`:''}><div class="rm-tl"><span class="k">${esc(k)}</span><span class="sp"></span>${o.at?`<span class="d">${esc(o.at)}</span>`:''}</div><div class="rm-tv"><b>${esc(word)}</b>${sub?`<span class="sub" data-tip="${esc(sub)}">${esc(sub)}</span>`:''}</div>${o.more||''}</div>`;
  const top=[],mid=[],end=[];
  if(x.ci){const st=cls(x.ci.state),fail=st==='fail';
    const why=fail&&(x.ci.detail||x.ci.note)?`<div class="rm-why">${esc([x.ci.detail,x.ci.note].filter(Boolean).join(': '))}</div>`:'';
    const acts=fail?`<div class="rm-acts">${x.ci.url?'<button class="mini" data-rm="logs">Open logs</button>':''}<button class="mini pri" data-rm="why">Ask Claude why</button></div>`:'';
    top.push(tile(st,'CI',W.ci[st],fail?x.ci.summary.replace(/ failed.*$/,''):x.ci.summary,{wide:true,url:x.ci.url,at:x.ci.at?rmAgo(x.ci.at):'',more:why+acts}));}
  if(x.deploy){const st=cls(x.deploy.state);mid.push(tile(st,'SITE',W.dep[st],x.deploy.summary||'Live on Netlify',{url:x.deploy.url,at:x.deploy.at?(st==='run'?'started ':'')+rmAgo(x.deploy.at):''}));}
  for(const p of (x.prs||[]).slice(0,4)){const st=p.state==='merged'?'ok':p.state==='closed'||p.checks==='fail'?'fail':p.checks==='ok'?'ok':'run';
    mid.push(tile(st,'PR #'+p.number,p.state==='merged'?'Merged':p.state==='closed'?'Closed':p.checks==='fail'?'Checks failing':p.checks==='ok'?'Checks passed':'Running',p.label,{url:p.url,at:p.at?rmAgo(p.at):''}));}
  if(mid.length%2)mid[mid.length-1]=mid[mid.length-1].replace('class="rm-tile ','class="rm-tile wide ');
  if(x.release){const rl=x.release;end.push(rl.problem?tile('warn','RELEASE',rl.problem==='missing'?'No CHANGELOG.md':'Changelog not updated',rl.problem==='missing'?'every project keeps one':'not in what ships',{wide:true}):tile('ok','RELEASE',rl.version?'v'+rl.version:'Changelog',rl.unreleased?rl.unreleased+' under Unreleased':'changelog ok',{wide:true}));}
  const all=[...top,...mid,...end];if(!all.length)return '';
  const t=new Date(x.at),hm=String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0');
  return `<div class="rm-grid">${all.join('')}</div><div class="rm-foot"><button class="rm-rf" data-rm="refresh" data-tip="Check now" aria-label="Check the remote status now">checked ${hm} ↻</button></div>`;
}
function rmOpen(url){if(!url)return;if(IN_TAURI)desktop.nova.openWeb(url).catch(e=>toast('Could not open: '+e.message));else toast('Opens in your browser in the Nova app');}
/* the person's own ask, typed into the project's Claude window: only one ready for a prompt (idle, done or failed), the
   front-most first. A window that is working or waiting on a question is never typed into (a digit would pick a menu
   option); a new window gets it only once it is idle, never after a timeout. One ask per project at a time; control
   characters from CI text never reach the terminal. */
const RM_ASKING=new Set(),RM_READY=new Set(['idle','done','failed']);
async function rmAskWhy(r){
  const x=rmOf(r);if(!x?.ci||x.ci.state!=='fail')return;
  const k=FS.norm(r.top);if(RM_ASKING.has(k))return;RM_ASKING.add(k);
  try{
    const clean=v=>String(v||'').replace(/[\x00-\x1f\x7f]+/g,' ').trim();
    const what=[x.ci.summary,x.ci.detail,x.ci.note].map(clean).filter(Boolean).join('; ');
    const text=clean(`CI failed on ${baseName(r.top)}${x.ci.sha?' for commit '+x.ci.sha.slice(0,7):''} (${what}). Find out why from the logs${x.ci.url?' ('+x.ci.url+')':''} and tell me the cause and the fix.`);
    /* not an agent at work in a team, nor one that waits (tmShut): this is no part of its task, and could answer its question */
    const mine=tiles.filter(a=>a.kind==='agent'&&a.state!=='dead'&&ckAlive(a)&&inRepo(r,a.cwd)&&!tmShut(a));
    let t=mine.filter(a=>RM_READY.has(a.ag.st)).sort((a,b)=>(+b.el.style.zIndex||0)-(+a.el.style.zIndex||0))[0];
    if(!t&&mine.length){toast('Claude in '+ckName(mine[0])+' is busy. Ask again when it is free.');return;}
    if(!t){t=openAgent(r.top);for(let i=0;i<60&&tiles.includes(t)&&t.ag?.st!=='idle';i++)await ckSleep(500);
      if(!tiles.includes(t)||t.ag?.st!=='idle'){toast('That Claude window is not ready, so nothing was typed');return;}}
    log.info('remote','asked claude why',{});
    /* it can be the orchestrator of a team whose goal is met: this is no message of the user's to it (ttNextCall, part 3241) */
    t.tmSentAt=0;t.sess.write(text);await ckSleep(80);t.sess.write(String.fromCharCode(13));
    toast('Asked Claude in '+ckName(t));jumpLate(t);ckSoon(t,500);
  }finally{RM_ASKING.delete(k);}
}
function rmStart(){if(REM.timer)return;REM.timer=setInterval(()=>rmPoll(false),15000);setTimeout(()=>rmPoll(false),REAL?3000:200);
  window.addEventListener('focus',()=>setTimeout(()=>rmPoll(false),500));}
