/* ---- Claude popover: recent sessions (resume one) and folders (start Claude there), anchored to the Claude zone
   or the rail's Claude button. Built when it opens; the list comes from Claude Code's own session files. ---- */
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
  return{sessions,folders};
}
/* kept 30 s (the app's command keeps its own answer 30 s too); a failure shows an empty list */
function claudeRecent(){
  if(cRecent&&Date.now()-cRecent.at<30000)return cRecent.p;
  const t0=performance.now();
  const p=(!REAL?Promise.resolve(demoClaude()):desktop.helm.claudeRecent(30))
    .then(d=>{log.debug('claude','recent sessions',{sessions:d.sessions.length,folders:d.folders.length,ms:Math.round(performance.now()-t0)});return d;},
      e=>{log.warn('claude','recent sessions failed',{reason:e?.message??String(e)});cRecent=null;return{sessions:[],folders:[]};});
  cRecent={at:Date.now(),p};return p;
}
const cpRows=()=>[...cpEl.querySelectorAll('.cp-row:not([hidden])')];
function cpSetAct(i){const r=cpRows();cpAct=r.length?clamp(0,i,r.length-1):-1;cpEl.querySelectorAll('.cp-row.act').forEach(x=>x.classList.remove('act'));r[cpAct]?.classList.add('act');r[cpAct]?.scrollIntoView({block:'nearest'});}
function cpRender(d){
  cpData=d;const list=cpEl.querySelector('.cp-list');
  /* sessions grouped by project (the group's newest session decides its place), each group newest first */
  const row=(s,i,g)=>{const n=baseName(s.cwd);return `<div class="cp-row" role="option" data-k="s" data-i="${i}" data-g="${g}" data-fk="${esc(FS.norm(projOf(s.cwd)?.top||s.cwd))}" data-q="${esc((n+' '+(s.title||'')+' '+s.prompt).toLowerCase())}" data-tip="${esc(s.cwd)}: claude --resume ${esc(s.id)}">${projChip(n,s.cwd)}<span class="cp-main"><span class="cp-top"><b>${esc(n)}</b><span class="cp-time">${esc(ago(s.modifiedMs))}</span></span><span class="cp-sub"><span class="pr">${esc(s.title||s.prompt)}</span><span class="n">${s.messages}${s.more?'+':''} message${s.messages===1&&!s.more?'':'s'}</span></span></span></div>`;};
  const groups=new Map();
  d.sessions.forEach((s,i)=>{const top=projOf(s.cwd)?.top||s.cwd,k=FS.norm(top);let g=groups.get(k);if(!g)groups.set(k,g={top,items:[],t:0});g.items.push([s,i]);g.t=Math.max(g.t,s.modifiedMs);});
  const gl=[...groups.values()].sort((a,b)=>b.t-a.t);
  const dupe=new Set(gl.map(g=>baseName(g.top)).filter((n,i,a)=>a.indexOf(n)!==i));
  const sess=gl.map((g,gi)=>{const n=baseName(g.top);g.items.sort((a,b)=>b[0].modifiedMs-a[0].modifiedMs);
    const fk=FS.norm(g.top);return `<div class="cp-g" role="button" tabindex="0" data-g="${gi}" data-fk="${esc(fk)}" data-n="${g.items.length}" aria-expanded="${!CPG.has(fk)}" data-tip="${esc(g.top)}">${CP_CHEV}<b>${esc(dupe.has(n)?pathTail(g.top):n)}</b><span class="cp-gn">${g.items.length}</span></div>`+g.items.map(([s,i])=>row(s,i,gi)).join('');}).join('');
  const fold=d.folders.map((f,i)=>{const n=baseName(f.path);return `<div class="cp-row" role="option" data-k="f" data-i="${i}" data-q="${esc((n+' '+f.path).toLowerCase())}" data-tip="${esc(f.path)}"><span class="ic"${projOf(f.path)?` style="--fc:${pathColor(f.path)}"`:''}>${fileIcon(n,true)}</span><span class="cp-main"><span class="cp-top"><b>${esc(n)}</b><span class="cp-time">${esc(ago(f.modifiedMs))}</span></span><span class="cp-sub"><span class="pt"><bdi>${esc(pathTail(f.path))}</bdi></span></span></span></div>`;}).join('');
  /* each list is its own listbox, its header a button outside it that folds it */
  const sec=(k,t,rows)=>`<div class="cp-sec" data-k="${k}"><button type="button" class="cp-h" data-k="${k}" id="cp-h-${k}" aria-expanded="${!CPF[k]}" aria-controls="cp-l-${k}">${CP_CHEV}<span>${t}</span><span class="cp-n"></span></button><div class="cp-lb" role="listbox" id="cp-l-${k}" aria-labelledby="cp-h-${k}">${rows}</div></div>`;
  list.innerHTML=`${sec('s','Recent sessions',sess)}${sec('f','Recent folders',fold)}<div class="cp-empty" hidden></div>`;
  cpFilter();
}
/* the two lists fold on their headers (remembered); a search still filters inside the open ones, and a folded one
   shows how many of its rows match */
const CPF_KEY='canvas-terminal-claude-fold',CPF=Object.assign({s:false,f:false},store.get(CPF_KEY)||{});
const CP_CHEV='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function cpFold(k){CPF[k]=!CPF[k];store.set(CPF_KEY,{s:CPF.s,f:CPF.f});const h=cpEl.querySelector(`.cp-h[data-k="${k}"]`);h?.setAttribute('aria-expanded',String(!CPF[k]));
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
  for(const sec of ['s','f']){let n=0,all=0;
    cpEl.querySelectorAll(`.cp-row[data-k="${sec}"]`).forEach(r=>{all++;const ok=!q||r.dataset.q.includes(q);const gf=sec==='s'&&CPG.has(r.dataset.fk);r.hidden=!ok||CPF[sec]||gf;if(ok){n++;if(sec==='s')gm[r.dataset.g]=(gm[r.dataset.g]||0)+1;}});
    const h=cpEl.querySelector(`.cp-h[data-k="${sec}"]`);if(h){h.hidden=!all||(q&&!n);const c=CPF[sec]&&q&&n?n:0,cn=h.querySelector('.cp-n');
      cn.innerHTML=c?`${c}<span class="sr"> match${c>1?'es':''}</span>`:'';}any=any||n>0;}
  /* a group header shows while any of its sessions match; folded and searching it says how many match */
  cpEl.querySelectorAll('.cp-g').forEach(g=>{const m=gm[g.dataset.g]||0,cn=g.querySelector('.cp-gn');g.hidden=!m;cn.textContent=q&&CPG.has(g.dataset.fk)?m:g.dataset.n;});
  const em=cpEl.querySelector('.cp-empty');if(em){em.hidden=any;em.textContent=q?'No sessions or folders match':'No recent Claude sessions yet';}
  /* after a fold the active row stays the same row when it is still shown */
  if(keep!==true)cpSetAct(0);else{const i=was?cpRows().indexOf(was):-1;cpSetAct(i>=0?i:0);}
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
/* a session reopens in a new Claude window in its folder with `claude --resume <id>`; a folder starts a new one */
async function cpChoose(r){
  if(!r||!cpData)return;r.classList.remove('pulse');void r.offsetWidth;r.classList.add('pulse');
  const s=r.dataset.k==='s'?cpData.sessions[+r.dataset.i]:null,f=s?null:cpData.folders[+r.dataset.i];
  const cwd=s?s.cwd:f?.path;if(!cwd)return;
  cpCloseT=setTimeout(closeCPop,RM.matches?250:520);
  if(REAL&&!(await desktop.fs.exists(cwd).catch(()=>false))){toast('That folder is gone: '+cwd,4000);return;}
  if(s&&!SESSION_ID.test(s.id))return;
  const t=openAgent(cwd,s?{cmd:'claude --resume '+s.id,resumed:s.prompt}:{});bringToFront(t);ping(t);
  log.info('claude',s?'session resumed':'claude started in a recent folder');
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

