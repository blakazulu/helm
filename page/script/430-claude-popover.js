/* ---- Claude popover: teams, recent sessions of Claude Code and Codex (resume one) and folders (start Claude there), anchored
   to the Claude zone or the rail's Claude button. Built when it opens; the lists come from both programs' own session files. A
   team is one card: the sessions of its builders and reviewers are not listed (claude.rs). ---- */
let cpAnchor=null,cpAct=-1,cpCloseT=0,cpData=null,cpSeq=0,cRecent=null;
const SESSION_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ago=ms=>{const s=(Date.now()-ms)/1000;if(s<60)return 'just now';if(s<3600)return Math.floor(s/60)+' min ago';if(s<86400)return Math.floor(s/3600)+' h ago';
  const d=Math.floor(s/86400);return d<2?'yesterday':d<30?d+' days ago':new Date(ms).toLocaleDateString();};
const pathTail=p=>p.split(/[\\/]/).filter(Boolean).slice(-2).join(FS.sep);
function demoClaude(){
  const m=60000,now=Date.now(),P=n=>dfull(n);
  const sessions=[['nebula-app','fix the paste into the sidebar root',12*m,24,'a3f9c2e1-5b7d-4c1a-9e3f-1d2b3c4d5e6f'],['nebula-app/src','add the activity bar',48*m,61,'9b17d0aa-2c4e-4f6a-8b1d-3e5f7a9c1b2d'],
    ['orbit-api','add a staging health check to the api',2*60*m,17,'4c88e310-7a9b-4c2d-8e1f-5a6b7c8d9e0f'],['pixel-notes','the note list flickers when scrolling a long list',3*60*m,6,'e02b55f7-1a2b-4c3d-9e4f-6a7b8c9d0e1f'],
    ['nebula-app','write the e2e test for clipboard paste',26*60*m,45,'d4e7a2c8-3b4c-4d5e-8f6a-7b8c9d0e1f2a']].map(([n,prompt,age,messages,id],i)=>({id,cwd:P(n),prompt,title:['Paste into the sidebar root','Activity bar',null,'Note list flicker','clipboard-e2e'][i],messages,modifiedMs:now-age}));
  const folders=[];for(const s of sessions)if(!folders.some(f=>f.path===s.cwd))folders.push({path:s.cwd,modifiedMs:s.modifiedMs});
  folders.push({path:P('scripts'),modifiedMs:now-4*86400000});
  sessions.splice(3,0,{id:'01a2b7c4-3d5e-7f60-8a1b-2c3d4e5f6a7b',agent:'codex',cwd:P('orbit-api'),prompt:'rate limits per key',title:'Rate limits per key',messages:18,modifiedMs:now-150*m});
  const teams=[{id:'5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b',agent:'claude',cwd:P('pixel-notes'),goal:'Move the settings to their own page',st:'met',done:4,all:4,modifiedMs:now-20*60*m}];
  return{sessions,folders,teams};
}
/* kept 30 s (the app's command keeps its own answer 30 s too); a failure shows an empty list */
function claudeRecent(){
  if(cRecent&&Date.now()-cRecent.at<30000)return cRecent.p;
  const t0=performance.now();
  const p=(!REAL?Promise.resolve(demoClaude()):desktop.nova.claudeRecent(30))
    .then(d=>{log.debug('claude','recent sessions',{sessions:d.sessions.length,teams:d.teams.length,folders:d.folders.length,ms:Math.round(performance.now()-t0)});return d;},
      e=>{log.warn('claude','recent sessions failed',{reason:e?.message??String(e)});cRecent=null;return{sessions:[],folders:[],teams:[]};});
  cRecent={at:Date.now(),p};return p;
}
const cpRows=()=>[...cpEl.querySelectorAll('.cp-row:not([hidden])')];
function cpSetAct(i){const r=cpRows();cpAct=r.length?clamp(0,i,r.length-1):-1;cpEl.querySelectorAll('.cp-row.act').forEach(x=>x.classList.remove('act'));r[cpAct]?.classList.add('act');r[cpAct]?.scrollIntoView({block:'nearest'});}
/* the teams, one card each: the one on the board, the one that is kept to go on, then those that are over (TM_PAST) and the ones only
   their orchestrator's session tells of. The same goal in the same folder is the same team. how: what a click does */
function cpTeams(d){
  const one=g=>String(g||'').replace(/\s+/g,' ').trim(),out=[],seen=new Map(),n=(l,f)=>l.filter(f).length;
  const add=x=>{x.goal=one(x.goal);const ks=[x.key&&'k'+x.key,x.sid&&'s'+x.sid,x.goal&&'g'+FS.norm(x.cwd)+'\n'+x.goal.slice(0,120).toLowerCase()].filter(Boolean),was=ks.map(k=>seen.get(k)).find(Boolean);
    /* only the files know when a kept team was last at work */
    if(was)was.at||=x.at;else out.push(x);for(const k of ks)if(!seen.has(k))seen.set(k,was||x);};
  const asks=k=>k?`${k===1?'1 question waits':k+' questions wait'}`:'';
  const T=TT||TEAM;if(T){const l=T.tasks||T.plan,q=TT?TMR.asks(T).length:0,over=teamOver();
    add({how:'live',key:T.id,cwd:T.cwd,goal:T.goal,sid:TT?ttSid(T.agents[0]):T.t.manager?.sid,at:Date.now(),done:n(l,t=>t.st==='done'),all:l.length,bar:!over,
      st:T.st==='met'?'goal met':T.st==='stopped'?'stopped':T.paused||T.st==='paused'?'paused':asks(q)||(T.el?.classList.contains('need')?'needs you':'at work'),need:!over&&(q>0||!!T.el?.classList.contains('need'))});}
  const r=REAL&&!T?teamKept():null;
  if(r){const l=r.tasks||r.plan,q=r.v===2?asks(n(TMR.asks(r),x=>x.kind!=='program')):'';
    add({how:'kept',key:r.id,cwd:r.cwd,goal:r.goal,sid:r.v===2?r.agents[0].sid:r.sids?.manager,at:0,done:n(l,t=>t.st==='done'),all:l.length,bar:true,st:'not finished'+(q&&', '+q),need:true});}
  if(REAL)for(const x of teamPast())add({how:'past',key:x.key,cwd:x.cwd,goal:x.goal,sid:x.sid,ai:x.ai,at:x.at,done:x.done,all:x.all,st:x.st==='met'?'goal met':'stopped'});
  for(const x of d.teams||[])add({how:'past',cwd:x.cwd,goal:x.goal,sid:x.id,ai:x.agent,at:x.modifiedMs,done:x.done,all:x.all,st:x.st==='met'?'goal met':''});
  const first=x=>x.how==='past'?0:1;return out.sort((a,b)=>first(b)-first(a)||b.at-a.at).slice(0,CP_TEAMS);
}
/* found by a search, and shown without one */
const CP_TEAMS=12,CP_TEAMS_ON=3,CP_TEAM='<svg class="cp-ti" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.5" r="2.5"/><circle cx="5.5" cy="18" r="2.5"/><circle cx="18.5" cy="18" r="2.5"/><path d="M12 8v4M5.5 15.5V12h13v3.5"/></svg>';
let cpTeamL=[];
function cpTeamRow(x,i){
  const n=baseName(x.cwd),goal=x.goal||'Team in '+n,st=x.st&&`<span class="${x.need?'go':''}">${esc(x.st)}</span>`,num=!x.all?'':x.bar||x.done<x.all?`${x.done} of ${x.all} task${x.all===1?'':'s'}`:`${x.all} task${x.all===1?'':'s'}`;
  return `<div class="cp-row cp-team" role="option" data-k="t" data-i="${i}" data-q="${esc((n+' team '+goal).toLowerCase())}" data-tip="${esc(x.how==='live'?'Show this team':x.how==='kept'?'Go on with this team':'Open the session of its orchestrator')}"><span class="cp-main"><span class="cp-top">${CP_TEAM}<b>${esc(goal)}</b><span class="cp-time">${x.how==='live'?'now':x.at?esc(ago(x.at)):''}</span></span><span class="cp-sub"><span class="pr">${esc(n)}${st?', '+st:''}</span><span class="n">${num}</span></span>${x.bar&&x.all?`<span class="cp-bar"><i style="width:${Math.round(100*x.done/x.all)}%"></i></span>`:''}</span></div>`;}
/* a click on a team: to its windows, the question whether it goes on, or its orchestrator's session as a normal window */
async function cpTeamGo(x){
  log.info('agents','team chosen in the list',{how:x.how});
  if(x.how==='live'){const T=TT||TEAM,t=TT?ttLead()?.t||TT.agents.find(a=>a.t)?.t:TEAM&&Object.values(TEAM.t).find(Boolean);closeCPop();if(T&&t)jump(t);return;}
  if(x.how==='kept'){closeCPop();await teamOffer('asked');return;}
  cpCloseT=setTimeout(closeCPop,RM.matches?250:520);
  if(!SESSION_ID.test(x.sid||'')){toast("This team's session cannot be opened again.",4000);return;}
  await cpOpen({id:x.sid,agent:x.ai,cwd:x.cwd,prompt:x.goal});
}
/* a session in a window of its own program. One that is open already comes to the front: two windows would write into one Codex
   session or one team's */
async function cpOpen(s,again=false){
  const was=again?null:tiles.find(t=>t.sid===s.id&&t.state!=='dead'&&!t.el.classList.contains('closing'));if(was){jump(was);return;}
  if(REAL&&!(await desktop.fs.exists(s.cwd).catch(()=>false))){toast('That folder is gone: '+s.cwd,4000);return;}
  const t=s.agent==='codex'?await aiOpen('codex',s.cwd,{sid:s.id}):openAgent(s.cwd,{cmd:'claude --resume '+s.id,resumed:s.prompt});
  if(!t)return;bringToFront(t);ping(t);log.info('claude','session resumed',{agent:s.agent||'claude'});
}
function cpRender(d){
  cpData=d;cpTeamL=cpTeams(d);const list=cpEl.querySelector('.cp-list');
  /* sessions grouped by project (the group's newest session decides its place), each group newest first */
  const mark=s=>{const a=aiOf(s.agent||'claude');return `<span class="cp-ai" style="--c:${a.c}" role="img" aria-label="${a.s}">${aiSvg(a)}</span>`;};
  const row=(s,i,g)=>{const n=baseName(s.cwd);return `<div class="cp-row" role="option" data-k="s" data-i="${i}" data-g="${g}" data-fk="${esc(FS.norm(projOf(s.cwd)?.top||s.cwd))}" data-q="${esc((n+' '+(s.agent||'claude')+' '+(s.title||'')+' '+s.prompt).toLowerCase())}" data-tip="${esc(s.cwd)}: ${s.agent==='codex'?'codex resume':'claude --resume'} ${esc(s.id)}">${projChip(n,s.cwd)}<span class="cp-main"><span class="cp-top"><b>${esc(n)}</b><span class="cp-time">${esc(ago(s.modifiedMs))}</span></span><span class="cp-sub">${mark(s)}<span class="pr">${esc(s.title||s.prompt)}</span><span class="n">${s.messages}${s.more?'+':''} message${s.messages===1&&!s.more?'':'s'}</span></span></span></div>`;};
  const groups=new Map();
  d.sessions.forEach((s,i)=>{const top=projOf(s.cwd)?.top||s.cwd,k=FS.norm(top);let g=groups.get(k);if(!g)groups.set(k,g={top,items:[],t:0});g.items.push([s,i]);g.t=Math.max(g.t,s.modifiedMs);});
  const gl=[...groups.values()].sort((a,b)=>b.t-a.t);
  const dupe=new Set(gl.map(g=>baseName(g.top)).filter((n,i,a)=>a.indexOf(n)!==i));
  const sess=gl.map((g,gi)=>{const n=baseName(g.top);g.items.sort((a,b)=>b[0].modifiedMs-a[0].modifiedMs);
    const fk=FS.norm(g.top);return `<div class="cp-g" role="button" tabindex="0" data-g="${gi}" data-fk="${esc(fk)}" data-n="${g.items.length}" aria-expanded="${!CPG.has(fk)}" data-tip="${esc(g.top)}">${CP_CHEV}<b>${esc(dupe.has(n)?pathTail(g.top):n)}</b><span class="cp-gn">${g.items.length}</span></div>`+g.items.map(([s,i])=>row(s,i,gi)).join('');}).join('');
  const fold=d.folders.map((f,i)=>{const n=baseName(f.path);return `<div class="cp-row" role="option" data-k="f" data-i="${i}" data-q="${esc((n+' '+f.path).toLowerCase())}" data-tip="${esc(f.path)}"><span class="ic"${projOf(f.path)?` style="--fc:${pathColor(f.path)}"`:''}>${fileIcon(n,true)}</span><span class="cp-main"><span class="cp-top"><b>${esc(n)}</b><span class="cp-time">${esc(ago(f.modifiedMs))}</span></span><span class="cp-sub"><span class="pt"><bdi>${esc(pathTail(f.path))}</bdi></span></span></span></div>`;}).join('');
  /* each list is its own listbox, its header a button outside it that folds it */
  const sec=(k,t,rows)=>`<div class="cp-sec" data-k="${k}"><button type="button" class="cp-h" data-k="${k}" id="cp-h-${k}" aria-expanded="${!CPF[k]}" aria-controls="cp-l-${k}">${CP_CHEV}<span>${t}</span><span class="cp-n"></span></button><div class="cp-lb" role="listbox" id="cp-l-${k}" aria-labelledby="cp-h-${k}">${rows}</div></div>`;
  list.innerHTML=`${cpTeamL.length?sec('t','Teams',cpTeamL.map(cpTeamRow).join('')):''}${sec('s','Recent sessions',sess)}${sec('f','Recent folders',fold)}<div class="cp-empty" hidden></div>`;
  cpFilter();
}
/* the lists fold on their headers (remembered); a search still filters inside the open ones, and a folded one
   shows how many of its rows match */
const CPF_KEY='canvas-terminal-claude-fold',CPF=Object.assign({t:false,s:false,f:false},store.get(CPF_KEY)||{});
const CP_CHEV='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function cpFold(k){CPF[k]=!CPF[k];store.set(CPF_KEY,{t:CPF.t,s:CPF.s,f:CPF.f});const h=cpEl.querySelector(`.cp-h[data-k="${k}"]`);h?.setAttribute('aria-expanded',String(!CPF[k]));
  cpFilter(true);
  /* the opened rows fade in: the class goes on their list, one restart for all of them */
  const lb=cpEl.querySelector(`#cp-l-${k}`);if(lb&&!CPF[k]){lb.classList.remove('cp-in');void lb.offsetWidth;lb.classList.add('cp-in');}}
/* each project group folds on its header (remembered per project, the newest 60) */
const CPG_KEY='canvas-terminal-claude-gfold',CPG=new Set((()=>{const v=store.get(CPG_KEY);return Array.isArray(v)?v.filter(x=>typeof x==='string').slice(-60):[];})());
function cpGFold(h){const k=h.dataset.fk;if(CPG.has(k))CPG.delete(k);else CPG.add(k);store.set(CPG_KEY,[...CPG].slice(-60));
  h.setAttribute('aria-expanded',String(!CPG.has(k)));cpFilter(true);
  if(!CPG.has(k)){const rs=[...cpEl.querySelectorAll(`.cp-row[data-k="s"][data-fk="${CSS.escape(k)}"]`)];rs.forEach(r=>r.classList.remove('cp-rin'));void cpEl.offsetWidth;rs.forEach(r=>r.classList.add('cp-rin'));}}
function cpFilter(keep){
  const q=cpInput.value.trim().toLowerCase();let any=false;const gm={};const was=keep===true?cpRows()[cpAct]:null;
  for(const sec of ['t','s','f']){let n=0,all=0;
    cpEl.querySelectorAll(`.cp-row[data-k="${sec}"]`).forEach(r=>{all++;const ok=!q||r.dataset.q.includes(q);const gf=sec==='s'&&CPG.has(r.dataset.fk);r.hidden=!ok||CPF[sec]||gf||sec==='t'&&!q&&+r.dataset.i>=CP_TEAMS_ON;if(ok){n++;if(sec==='s')gm[r.dataset.g]=(gm[r.dataset.g]||0)+1;}});
    const h=cpEl.querySelector(`.cp-h[data-k="${sec}"]`);if(h){h.hidden=!all||(q&&!n);const c=CPF[sec]&&q&&n?n:0,cn=h.querySelector('.cp-n');
      cn.innerHTML=c?`${c}<span class="sr"> match${c>1?'es':''}</span>`:'';}any=any||n>0;}
  /* a group header shows while any of its sessions match, and folds away with Recent sessions; folded and searching it
     says how many match */
  cpEl.querySelectorAll('.cp-g').forEach(g=>{const m=gm[g.dataset.g]||0,cn=g.querySelector('.cp-gn');g.hidden=!m||CPF.s;cn.textContent=q&&CPG.has(g.dataset.fk)?m:g.dataset.n;});
  const em=cpEl.querySelector('.cp-empty');if(em){em.hidden=any;em.textContent=q?'No sessions, teams or folders match':'No recent sessions yet';}
  /* after a fold the active row stays the same row when it is still shown */
  /* Enter right after it opens is the newest session, as before there were teams on top */
  if(keep!==true)cpSetAct(q?0:Math.max(0,cpRows().findIndex(r=>r.dataset.k!=='t')));else{const i=was?cpRows().indexOf(was):-1;cpSetAct(i>=0?i:0);}
}
/* where an anchor inside the peek will be once the peek has grown in (it scales from its left middle): a list opened
   with the peek (Ctrl+Shift+L while the sidebar is hidden) lands where it belongs at once */
function restRect(a){
  const r=a.getBoundingClientRect();if(!rpeekEl.contains(a)||!rpeekEl.offsetWidth)return r;
  const p=rpeekEl.getBoundingClientRect(),s=p.width/rpeekEl.offsetWidth;if(!(s>0)||Math.abs(s-1)<.002)return r;
  const cy=p.top+p.height/2,fx=v=>p.left+(v-p.left)/s,fy=v=>cy+(v-cy)/s;
  return{left:fx(r.left),right:fx(r.right),top:fy(r.top),bottom:fy(r.bottom)};
}
function cpPlace(a){
  const ar=restRect(a),rr=app.getBoundingClientRect(),W=cpEl.offsetWidth,onRail=a.id==='rail-claude';
  let left,bottom,maxH;
  if(onRail){left=ar.right-rr.left+10;bottom=rr.bottom-ar.bottom-6;maxH=ar.bottom-rr.top-24;}
  else{left=ar.left-rr.left;bottom=rr.bottom-ar.top+8;maxH=ar.top-rr.top-28;}
  left=Math.max(8,Math.min(left,rr.width-W-12));
  Object.assign(cpEl.style,{left:left+'px',bottom:bottom+'px',maxHeight:Math.min(600*sk(),maxH)+'px'});
  /* origin: the zone's middle (below the popover) or the rail button (left of it) */
  cpEl.style.transformOrigin=onRail?`-10px calc(100% - ${ar.height/2+6}px)`:`${ar.left-rr.left+ar.width/2-left}px calc(100% + 8px)`;
}
function openCPop(a){
  clearTimeout(cpCloseT);hideGit();closeMenu(true);
  cpAnchor?.classList.remove('open');cpAnchor=a;a.classList.add('open');a.setAttribute('aria-expanded','true');
  cpInput.value='';const seq=++cpSeq;
  if(!cpData){cpEl.querySelector('.cp-list').innerHTML='<div class="cp-empty">Loading…</div>';}else cpFilter();
  cpPlace(a);cpEl.classList.add('on');
  /* the search field takes the keys at once (Enter must not reach the button that opened it) */
  cpInput.focus({preventScroll:true});requestAnimationFrame(()=>{if(cpAnchor)cpInput.focus({preventScroll:true});});
  claudeRecent().then(d=>{deckFootPaint();if(seq!==cpSeq||!cpAnchor)return;const q=cpInput.value;cpRender(d);cpInput.value=q;cpFilter();cpPlace(cpAnchor);});
}
function closeCPop(){
  if(!cpAnchor)return;clearTimeout(cpCloseT);cpSeq++;
  cpAnchor.classList.remove('open');cpAnchor.setAttribute('aria-expanded','false');cpAnchor=null;cpEl.classList.remove('on');
  if(cpEl.contains(document.activeElement))document.activeElement.blur();
  rp.release();
}
/* a session reopens in a new window of its program in its folder (cpOpen), a folder starts a new Claude */
async function cpChoose(r){
  if(!r||!cpData)return;r.classList.remove('pulse');void r.offsetWidth;r.classList.add('pulse');
  if(r.dataset.k==='t'){const x=cpTeamL[+r.dataset.i];if(x)await cpTeamGo(x);return;}
  const s=r.dataset.k==='s'?cpData.sessions[+r.dataset.i]:null,f=s?null:cpData.folders[+r.dataset.i];
  const cwd=s?s.cwd:f?.path;if(!cwd)return;
  cpCloseT=setTimeout(closeCPop,RM.matches?250:520);
  if(s){if(SESSION_ID.test(s.id))await cpOpen(s,s.agent!=='codex');return;}
  if(REAL&&!(await desktop.fs.exists(cwd).catch(()=>false))){toast('That folder is gone: '+cwd,4000);return;}
  const t=openAgent(cwd,{});bringToFront(t);ping(t);
  log.info('claude','claude started in a recent folder');
}
app.addEventListener('click',e=>{
  const a=e.target.closest('#claude-drop,#rail-claude');if(!a)return;
  if(cpAnchor===a)closeCPop();else openCPop(a);
});
$('#claude-drop').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();const a=e.currentTarget;if(cpAnchor===a)closeCPop();else openCPop(a);}});
cpInput.addEventListener('input',cpFilter);
/* keys: claude.move claude.open */
cpEl.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'){e.preventDefault();cpSetAct(cpAct+1);}
  else if(e.key==='ArrowUp'){e.preventDefault();cpSetAct(cpAct-1);}
  else if((e.key==='Enter'||e.key===' ')&&e.target.closest?.('.cp-g')){e.preventDefault();cpGFold(e.target.closest('.cp-g'));}
  else if(e.key==='Enter'&&!e.target.closest?.('.cp-h')){e.preventDefault();cpChoose(cpRows()[cpAct]);}
});
cpEl.addEventListener('pointermove',e=>{const r=e.target.closest('.cp-row');if(r&&!r.classList.contains('act'))cpSetAct(cpRows().indexOf(r));});
/* a header click keeps the focus in the search field */
cpEl.addEventListener('pointerdown',e=>{if(e.target.closest('.cp-h,.cp-g'))e.preventDefault();});
cpEl.addEventListener('click',e=>{const h=e.target.closest('.cp-h');if(h){cpFold(h.dataset.k);return;}const gh=e.target.closest('.cp-g');if(gh){cpGFold(gh);return;}cpChoose(e.target.closest('.cp-row'));});
document.addEventListener('pointerdown',e=>{if(cpAnchor&&!cpEl.contains(e.target)&&!cpAnchor.contains(e.target))closeCPop();},true);
/* the rail's Settings button (the demo) */
$('#rail-set').addEventListener('click',()=>togglePrefs('settings'));
/* Ctrl+B folds the sidebar to the rail and back; never from a terminal, an editor or a text field (shells use it) */
/* keys: app.sidebar */
function sideKey(e){
  if(!(e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&(e.code==='KeyB'||e.key==='b'||e.key==='B')))return false;
  if(dialogOpen||renaming)return false;
  const a=document.activeElement;if(a?.closest?.('.xterm,textarea,input,select,[contenteditable]'))return false;
  e.preventDefault();HK_RUN['app.sidebar']();
  return true;
}
/* Escape: the Claude popover, then the git popover (the peek after any file peek) */
/* keys: claude.close */
function sideEscape(){if(cpAnchor){closeCPop();return true;}if(gA){hideGit();return true;}return false;}
app.classList.toggle('collapsed',SIDE.collapsed);app.classList.toggle('side-hidden',SIDE.hidden);
sideRender();stab.sync();

