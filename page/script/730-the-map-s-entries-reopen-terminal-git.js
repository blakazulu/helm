/* ---- the map's entries: reopen, terminal, git (spec 2026-12-09, piece 4) ----
   reopen takes REOPEN's newest entry (closeTile notes every terminal, Claude, file and preview window it closes): a
   terminal comes back as a fresh shell in its folder, a Claude window in its session (--resume, when its id passes
   plcOk; one already open in it comes to the front instead), a file or a preview; each at its old place, and the new
   window pings itself. terminal: stop is nova_action's term.ctrlc (its approval and Claude checks); clear is xterm's
   own clear, nothing typed, no approval; both point at the window. git (app only): the window git menu's Pull and
   Switch branch (wgPull, wgSwitch; both ask the spoken approval first, keyed with the project and the branch, so one
   approval never runs on another project or branch; never while Ship runs there; wgDo's outcome is the answer: a
   failed, cancelled or refused one answers an error, and a switch counts only once the project is on that branch)
   and the local branches. Logs:
   nova_tool's line only; never a folder, file, project or branch name. */
/* a window put at rect e (a file window opens at its own size) */
function novaReopenAt(t,e){
  if(e.w==null||e.h==null)return;
  t.stop.forEach(s=>s());t.stop=[];t.el.classList.remove('min');
  t.x=e.x;t.y=e.y;t.w=e.w;t.h=e.h;t.el.style.width=e.w+'px';t.el.style.height=e.h+'px';place(t);drawLinks();
  requestAnimationFrame(()=>t.onFit());
}
async function novaMapReopen(a,ctx){
  if(dialogOpen)return{error:novaBusy};
  const e=REOPEN[0];if(!e)return{ok:true,said:'Nothing was closed in this run.'};
  const where=e.path||e.cwd;
  if(where&&!(await novaEntry(where))){REOPEN.shift();return{error:baseName(where)+' is no longer there, so it was not reopened.'};}
  if(ctx.cancelled)return novaOff;
  if(dialogOpen)return{error:novaBusy};
  REOPEN.shift();
  const r={x:e.x,y:e.y,w:e.w,h:e.h};
  if(e.ai){const t=await aiOpen(e.ai,e.cwd,{...r,sid:e.sid}),n=aiOf(e.ai).s;if(!t)return{error:n+' is not on this PC.'};bringToFront(t);ping(t);
    return{ok:true,said:(e.sid?'Reopened '+n+' in '+baseName(e.cwd)+', in its session.':'Opened a new '+n+' window in '+baseName(e.cwd)+'.')};}
  if(e.kind==='term'){const t=createTerm({cwd:e.cwd,...r,shell:e.shell?shellById(e.shell):null});bringToFront(t);ping(t);
    return{ok:true,said:'Reopened a terminal in '+baseName(e.cwd)+'.'};}
  if(e.kind==='agent'){
    const ex=e.sid&&tiles.find(t=>t.kind==='agent'&&hkLive(t)&&t.state!=='dead'&&t.sid===e.sid);
    if(ex){jump(ex,true);if(ctx)ctx.win=ex;return{ok:true,said:'That Claude session is open already; it is in front now.'};}
    const res=REAL&&e.sid,t=openAgent(e.cwd,{...r,...(REAL?{cmd:CK.agentCmd()+(res?' --resume '+e.sid:'')}:{})});bringToFront(t);ping(t);
    return{ok:true,said:res?'Reopened Claude in '+baseName(e.cwd)+', in its session.':'Opened a new Claude window in '+baseName(e.cwd)+'.'};}
  if(e.kind==='file'){const ex=tiles.find(t=>t.kind==='file'&&hkLive(t)&&FS.norm(t.path)===FS.norm(e.path));
    const t=openFileTile(e.path,{x:e.x,y:e.y});if(t&&!ex)novaReopenAt(t,r);
    return{ok:true,said:(ex?baseName(e.path)+' is open already; it is in front now.':'Reopened '+baseName(e.path)+'.')};}
  const t=openPreview(e.pv);if(!e.pv.mock)novaReopenAt(t,r);
  return{ok:true,said:'Reopened the preview'+(e.pv.top?' of '+baseName(e.pv.top):'')+'.'};
}
async function novaMapTerminal(a,ctx){
  const w=novaWins(novaStr(a.window)||null,false);if(w.error)return w;
  const t=w.ts[0];
  /* term.ctrlc on that window by its id: its approval key and its checks are nova_action's own */
  if(a.action==='stop')return novaAction({id:'term.ctrlc',window:t.wid},ctx);
  if(ctx)ctx.win=t;
  if(!t.term)return{error:novaWinsSay([t])+' is not a terminal.'};
  if(t.kind==='agent')return{error:'Nova AI clears terminals only; Claude draws its own window.'};
  t.term.clear();
  return{ok:true};
}
const NOVA_GIT_MS=20000;
/* the project a git call means: {r, name, w (its window, for the thread)} or an answer */
async function novaGitRepo(a,ctx){
  if(novaStr(a.project)){const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;
    const r=REPOS.get(FS.norm(m.item));if(!r)return{error:m.label+' is not a git project.'};
    return{r,name:m.label,w:novaProjWin(r.top)};}
  const ws=novaWins(novaStr(a.window)||null,false);if(ws.error)return ws;
  const t=ws.ts[0],d=t.cwd||t.pvTop||(t.path&&FS.parent(t.path)),r=d?repoFor(d):null;
  if(!r)return{error:novaWinsSay([t])+' is not in a git project.'};
  return{r,name:baseName(r.top),w:t};
}
async function novaMapGit(a,ctx){
  const p=await novaGitRepo(a,ctx);if(p.error)return p;
  if(ctx.cancelled)return novaOff;
  const {r,name,w}=p;
  if(!r.branch)return{error:name+' is not on a branch now.'};
  let list=null;
  if(a.action!=='pull'){
    try{list=await wgBranches(r);}catch{return{error:'Nova could not list the branches of '+name+'.'};}
    if(ctx.cancelled)return novaOff;}
  if(a.action==='branches'){const items=list.local.slice(0,10).map(b=>b.name+(b.cur?' (current)':''));
    return{ok:true,said:name+' is on '+r.branch+'. Its local branches, newest first.',items,count:list.local.length};}
  let br=r.branch,act='pulling '+name;
  if(a.action==='switch'){
    const cands=[...list.local.map(b=>b.name),...list.remote.map(n=>n.slice(n.indexOf('/')+1))].filter((n,i,l)=>l.indexOf(n)===i);
    if(!novaStr(a.branch))return{error:'Say which branch.',choices:cands.filter(n=>n!==r.branch).slice(0,10)};
    const m=novaPick(a.branch,cands.map(n=>({names:[n],label:n,v:n})));
    if(m.error)return m.choices?{error:'More than one branch fits that name. Which one?',choices:m.choices}:{error:name+' has no branch called '+JSON.stringify(novaStr(a.branch).slice(0,60))+'.'};
    br=m.item;
    if(br===r.branch){if(w&&ctx)ctx.win=w;return{ok:true,said:name+' is on '+br+' already.'};}
    act='switching '+name+' to '+br;}
  else if(!r.upstream)return{error:r.branch+' has no remote branch to pull from. Push it first.'};
  {const busy=novaGitBusy(r,name);if(busy)return busy;}
  /* the key holds the project and the branch: an approval for another branch of this project is dropped, never used */
  const pre='git|'+a.action+'|'+r.top+'|',key=pre+br;
  if(NAP.apr&&NAP.apr.key!==key&&String(NAP.apr.key).startsWith(pre))NAP.apr=null;
  const g=await novaApprove(ctx,{tool:'nova_tool',key,act,words:novaSubject(novaWordsOf(act,[name,...(a.action==='switch'?[br]:[])]),1)});if(g)return g;
  if(dialogOpen)return{error:novaBusy};
  {const busy=novaGitBusy(r,name);if(busy)return busy;}
  if(w&&ctx)ctx.win=w;
  const verb=a.action==='pull'?'The pull of '+name:'The switch of '+name+' to '+br;
  const x=await novaSettle(a.action==='pull'?wgPull(r):wgSwitch(r,br),novaLeft(ctx,NOVA_GIT_MS));
  /* wgDo's failure shows what git said in a dialog (r.wgFailing): a failure, not a question */
  if(x===NOVA_ASKED)return r.wgFailing?{error:verb+' failed. What git said is on screen.'}:novaAsks;
  if(x===NOVA_GOING)return{ok:true,said:'Git is still working in '+name+'; a note shows when it is done.'};
  if(!x?.ok)return{error:x?.failed?verb+' failed. What git said was on screen.':x?.busy?'Git is still busy in '+name+'.':verb+' did not happen: it was cancelled.'};
  if(a.action==='switch'){const now=(REPOS.get(FS.norm(r.top))||r).branch;
    if(now!==br)return{error:verb+' did not happen: '+name+' is on '+(now||'no branch')+'.'};}
  return{ok:true,said:String(x.msg).replace(/[.!]?$/,'.')};
}
/* git waits while Ship runs in the project (as shipRun refuses a second run) or the window git menu's git runs there */
const novaGitBusy=(r,name)=>shipOf(r.top).st==='running'?{error:'Ship is running in '+name+'; git waits until it finishes.'}:
  r.wgBusy?{error:'Git is still busy in '+name+'.'}:null;
Object.assign(NOVA_MAP,{
  reopen:{line:'reopen the window closed last (a Claude window in its session)',nd:'Reopen',
    decl:{description:'Reopens the window closed last in this run at its old place: a terminal as a fresh shell in its folder, a Claude window in its session, a file or a preview. Each call goes one further back, up to 10.',
      parameters:{type:'object',properties:{}}},
    run:(a,ctx)=>novaMapReopen(a,ctx)},
  terminal:{line:"clear a terminal's screen, or stop what runs in it (Ctrl+C)",nd:'Terminal',main:'action',
    decl:{description:"stop: Ctrl+C to the terminal (asks the user's approval first; a Claude window only while it works). clear: clears its screen, nothing typed. window: an id from list_windows or a name; left out: the front window.",
      parameters:{type:'object',properties:{action:{type:'string',enum:['stop','clear']},window:{type:'string'}},required:['action']}},
    run:(a,ctx)=>novaMapTerminal(a,ctx)},
  git:{line:"git pull a project, switch or check out its branch, list its branches",nd:'Git',main:'action',app:true,
    decl:{description:"A project's git, as the window git menu. branches: its local branches, the current one marked. pull: fetch and fast-forward. switch: checks out branch. pull and switch ask the user's approval first. The project, else the window's, else the front window's.",
      parameters:{type:'object',properties:{action:{type:'string',enum:['pull','switch','branches']},project:{type:'string'},window:{type:'string'},branch:{type:'string'}},required:['action']}},
    run:(a,ctx)=>novaMapGit(a,ctx)}});

