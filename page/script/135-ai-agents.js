/* ==================== the AI agents Nova opens (round 87 A and D) ====================
   Claude Code, Codex and OpenCode: which are on and which opens first (AIC, canvas-terminal-ai; the user's choice in
   the first run's setup or in Settings > Agents), what is on this PC (ai_agents, aicli.rs), and the windows. Claude's window is
   kind 'agent' as ever. A Codex or OpenCode window is kind 'term' with t.ai: everything that reads, answers or types into
   Claude goes by the kind, so it never takes one of these for Claude. Marks are Nova's own shapes, not the makers' logos. */
const AI_KEY='canvas-terminal-ai',AI_ASKED='canvas-terminal-ai-asked';
const AIS=[
 {id:'claude',n:'Claude Code',s:'Claude',c:CLAUDE,bin:'claude',acc:'your Claude account',m:'<path d="M12 4v16M5 8l14 8M19 8 5 16"/>',ps:'https://claude.ai/install.ps1'},
 {id:'codex',n:'Codex',s:'Codex',c:'#7AA2FF',bin:'codex',acc:'your ChatGPT account',m:'<path d="m5 7 5 5-5 5M13 17h6"/>',ps:'https://chatgpt.com/codex/install.ps1'},
 {id:'open',n:'OpenCode',s:'OpenCode',c:'#5CD6B3',bin:'opencode',acc:'an AI provider',m:'<rect x="6" y="5" width="12" height="14" rx="1.5"/><path d="M10 10h4v5h-4z"/>',npm:'@opencode/cli',web:'https://opencode.ai/download'}];
const aiOf=id=>AIS.find(a=>a.id===id);
const aiSvg=a=>`<svg class="ai-svg" viewBox="0 0 24 24" aria-hidden="true">${a.m}</svg>`;
const aiMark=a=>`<span class="ai-mk" style="--ac:${a.c}">${aiSvg(a)}</span>`;
/* info: what the last look found, by id ({path, onPath, signed}); inst: a running install's terminal, by id */
const AIC={on:['claude'],first:'claude',info:null,npm:true,looking:false,inst:{},timer:0};
(()=>{const s=store.get(AI_KEY);if(!s||!Array.isArray(s.on))return;AIC.on=AIS.map(a=>a.id).filter(id=>s.on.includes(id));AIC.first=AIC.on.includes(s.first)?s.first:AIC.on[0]||'';})();
/* the agents that are on, the one that opens first at the front */
const aiOn=()=>AIC.on.map(aiOf).sort((a,b)=>(b.id===AIC.first)-(a.id===AIC.first));
const aiHere=id=>!!AIC.info?.[id]?.path;
function aiSet(id,on){
  AIC.on=AIS.map(a=>a.id).filter(x=>x===id?on:AIC.on.includes(x));
  if(!AIC.on.includes(AIC.first))AIC.first=AIC.on[0]||'';aiSaved();}
function aiSaved(){store.set(AI_KEY,{on:AIC.on,first:AIC.first});log.info('agents','agents chosen',{n:AIC.on.length,first:AIC.first||'none'});aiPaint();deckPaint();pfAgents();}
/* check: also whether Claude Code and Codex are signed in (starts both, so only while the list shows) */
async function aiLook(check){
  if(!IN_TAURI){AIC.info??={claude:{path:'demo',onPath:true,signed:true},codex:{path:'demo',onPath:true,signed:true},open:{path:'',onPath:false,signed:null}};aiPaint();return;}
  try{const r=await desktop.nova.aiAgents(!!check),was=AIC.info;AIC.npm=r.npm;
    AIC.info=Object.fromEntries(r.agents.map(a=>[a.id,{path:a.path||'',onPath:a.onPath,signed:check?a.signed:was?.[a.id]?.signed??null}]));}
  catch(e){log.warn('agents','could not look for the agents',{reason:e.message||String(e)});}
  aiPaint();
}

/* ---- the windows ---- */
/* the line that starts an agent in a shell: its name when a terminal finds it, else its full path */
function aiCmd(id,sh,sid,more=''){
  const a=aiOf(id),i=AIC.info?.[id],k=shellKind(sh.id);let s=a.bin;
  /* installed with npm: Windows PowerShell's default policy refuses the .ps1 its plain name finds first */
  if(REAL&&i?.onPath&&k==='ps'&&/\.cmd$/i.test(i.path))s+='.cmd';
  if(REAL&&i?.path&&!i.onPath){const p=k==='sh'?i.path.replace(/\\/g,'/'):i.path,q=quoteFor(k,p);if(q)s=k==='ps'&&q!==p?'& '+q:k==='nu'?'^'+q:q;}
  /* a team's first line goes after the session it is for */
  return id==='codex'&&sid?s+' resume '+sid+more:s+more;}
/* the line for a Claude window: 'claude' as given, unless a terminal would not find or run it by that name (an install made
   while Nova runs, npm's .ps1). A Linux shell has a Claude of its own */
const aiClaudeCmd=(cmd,sh)=>shellBase(sh.id)==='wsl'?cmd:cmd.replace(/^claude(?=\s|$)/,()=>aiCmd('claude',sh));
/* the user's own windows start without asking for permission (a switch under each agent in Settings > Agents, on unless turned off).
   SET.agentFree is true or false for all (as it was first saved), or {id: on}. agFree: cmd with
   the program's flag right after its name. Never for a team's window or a helper: those have the team's own switch (TMR.flags,
   part 323). A command that is not the program's plain name, or that says itself how it asks, stays as it is */
const AG_FREE={claude:'--dangerously-skip-permissions',codex:'--dangerously-bypass-approvals-and-sandbox',open:'--auto'};
const AG_FREE_SAY={n:'Agents work without asking for permission',s:'They run commands and change files without asking.'};
/* what each program calls it */
const AG_FREE_AS={claude:'Bypass permissions',codex:'YOLO mode',open:'Auto mode'};
const agFreeOn=id=>{const f=SET.agentFree;return f&&typeof f==='object'?f[id]!==false:f!==false;};
function agFreeSet(id,on){SET.agentFree=Object.fromEntries(AIS.map(a=>[a.id,a.id===id?on:agFreeOn(a.id)]));applySettings(true);}
function agFree(id,cmd){
  const f=AG_FREE[id],bin=aiOf(id)?.bin,has=x=>new RegExp('\\s'+x+'(?=[\\s=]|$)').test(cmd);
  if(!agFreeOn(id)||!f||cmd.trim().split(/\s/)[0]!==bin||has(f)||id==='claude'&&has('--permission-mode'))return cmd;
  return cmd.replace(bin,()=>bin+' '+f);}
/* opens an agent's window; null when it is not on this PC (a toast says so) */
/* role: a helper or a team's member (parts 136 and 324) */
async function aiOpen(id,cwd,{x,y,w,h,sid,role='',behind=false}={}){
  if(id==='claude'){if(role&&REAL&&!aiHere(id)){await aiLook();if(!aiHere(id))return null;}return openAgent(cwd,{x,y,w,h,role,behind,...(role&&SESSION_ID.test(sid||'')?{cmd:'claude --resume '+sid}:{})});}
  const a=aiOf(id);if(REAL&&!AIC.info?.[id]?.path)await aiLook();
  if(REAL&&!aiHere(id)){toast(a.n+' is not on this PC. Install it in Settings > Agents.');return null;}
  sid=SESSION_ID.test(sid||'')?sid:'';
  /* the agent is a Windows program: never through a Linux shell */
  const d=defaultShell(),sh=shellBase(d.id)==='wsl'?SHELLS.find(s=>shellKind(s.id)==='ps')||d:d,s=newSize();
  w??=s.w;h??=s.h;if(x==null||y==null){const p=boardSpot(w,h);x??=p.x;y??=p.y;}
  /* the flag alone: the name may become a full path, and a session comes before it */
  const free=role?'':agFree(id,a.bin).slice(a.bin.length),plain=aiCmd(id,sh,sid,free+tmArgs(id,role,sh,id==='codex'&&!!sid));
  log.debug('agents','start line',{agent:id,free:!!free});
  /* auto-model for Codex (part 081): not a team's window, whose tasks come through its tool */
  const auto=IN_TAURI&&id==='codex'&&!role&&SET.codexAuto;
  const t=createTerm({cwd,x,y,w,h,shell:sh,ai:id,role,behind,auto,run:auto?env=>env?cxaRun(env,cwd,more=>aiCmd(id,sh,sid,free+more),plain):plain:plain});
  t.sid=sid;t.aiAt=Date.now();saveLayout();return t;}
const aiFront=p=>p.then(t=>{if(t&&tiles.includes(t)){bringToFront(t);t.term?.focus();}return t;});
/* Ctrl+Shift+A and a double-click on the board */
function aiOpenFirst(at){
  if(!AIC.first){toast('No agent is on. Turn one on in Settings > Agents.');return Promise.resolve(null);}
  return aiFront(aiOpen(AIC.first,rootPath,at));}
/* menu items: one for each agent that is on, or undefined (renderMenu then draws no empty block) */
function aiItems(label,cwd,at,keyed){
  const l=aiOn().map((a,i)=>[aiSvg(a),label(a),a.c,()=>{aiFront(aiOpen(a.id,cwd,at));},keyed&&!i?hkSub('win.claude'):undefined]);
  if(l.length)l.push(['⇄','Start a team...','#98989D',()=>teamSheet(keyed&&front?.cwd||cwd)]);return l.length?l:undefined;}
/* Codex writes its session once it is used: asked when the window goes quiet, until it is known. Two windows of one folder
   without one cannot be told apart, so neither asks (it then reopens as a new session) */
async function aiSession(t){
  if(!IN_TAURI||t.ai!=='codex'||t.sid||t.aiSidAt>Date.now()-4000)return;
  if(tiles.some(o=>o!==t&&o.ai==='codex'&&!o.sid&&o.state!=='dead'&&FS.norm(o.cwd)===FS.norm(t.cwd)))return;
  t.aiSidAt=Date.now();
  const id=await desktop.nova.codexSession(t.cwd,t.aiAt,tiles.filter(o=>o.ai==='codex'&&o.sid).map(o=>o.sid)).catch(()=>null);
  if(SESSION_ID.test(id||'')&&!t.sid&&tiles.includes(t)){t.sid=id;saveLayout();}}

/* ---- installing: only on the user's own click, in a terminal on the board ---- */
function aiInstall(id){
  const a=aiOf(id),cur=AIC.inst[id];if(cur&&tiles.includes(cur)&&cur.state!=='dead')return;
  if(a.npm&&!AIC.npm){openLink(a.web);toast(a.n+' needs Node.js to install from here, so its download page is open.');return;}
  const sh=SHELLS.find(s=>shellKind(s.id)==='ps')||defaultShell();
  const t=createTerm({cwd:REAL?FS.home:rootPath,...boardSpot(newSize().w,newSize().h),shell:sh,
    run:a.npm?'npm.cmd install -g '+a.npm:`powershell -NoProfile -ExecutionPolicy Bypass -Command "irm ${a.ps} | iex"`});
  AIC.inst[id]=t;bringToFront(t);log.info('agents','install started',{agent:id});aiPaint();
  clearInterval(AIC.timer);AIC.timer=setInterval(aiWait,REAL?2000:900);}
/* done once the program is there and its terminal is quiet; a closed terminal ends the wait */
async function aiWait(){
  const ids=Object.keys(AIC.inst);if(!ids.length){clearInterval(AIC.timer);return;}
  if(AIC.looking)return;AIC.looking=true;
  try{
    if(IN_TAURI)await aiLook();
    for(const id of ids){const t=AIC.inst[id],gone=!tiles.includes(t)||t.state==='dead';
      if(!IN_TAURI&&t.state==='idle')AIC.info[id]={path:'demo',onPath:true,signed:null};
      if(aiHere(id)&&(gone||t.state==='idle')){delete AIC.inst[id];AIC.info[id].fresh=true;log.info('agents','install done',{agent:id});aiSet(id,true);suBack();
        if(id==='claude'&&IN_TAURI&&!NWZ.su)desktop.nova.hooksAuto().catch(()=>{});}
      else if(gone){delete AIC.inst[id];log.info('agents','install stopped',{agent:id});aiPaint();suBack();}}
  }finally{AIC.looking=false;}}

/* ---- the list: the first run's setup (part 597) and Settings > Agents ---- */
function aiSays(a){
  const i=AIC.info?.[a.id];
  if(AIC.inst[a.id])return '<span class="busy">Installing in a terminal...</span>';
  if(!i)return '<span class="no">Looking...</span>';
  if(!i.path)return '<span class="no">Not on this PC</span>';
  if(i.signed===true)return '<span class="ok">Installed, signed in</span>';
  if(i.signed===false||i.fresh)return `<span class="ok">Installed.</span> <span class="no">It asks for ${a.acc} when it first opens</span>`;
  return '<span class="ok">Installed</span>';}
/* free: with the switch for permission under each agent that is on (Settings only) */
function aiRows(free){
  return AIS.map(a=>{const on=AIC.on.includes(a.id),many=AIC.on.length>1;
    const end=AIC.inst[a.id]?'<button class="mini" data-ai="show">Show</button>'
      /* an agent that is on keeps its switch while it is missing, so it can be turned off */
      :(aiHere(a.id)||!AIC.info?'':`<button class="mini" data-ai="install">Install</button>`)
       +(aiHere(a.id)||on?(on&&many?`<button class="ai-1st" data-ai="first" aria-pressed="${AIC.first===a.id}">${AIC.first===a.id?'Opens first':'Open this first'}</button>`:'')
       +`<button class="switch" role="switch" data-ai="on" aria-label="${a.n}" aria-checked="${on}"></button>`:'');
    return `<div class="ai-ln" data-id="${a.id}"><div class="ai-top">${aiMark(a)}<div class="lb"><b>${a.n}</b><small>${aiSays(a)}</small></div>${end}</div>${free&&on?`<div class="ai-free"><div class="lb">Work without asking for permission<small>${AG_FREE_AS[a.id]}: runs commands and changes files without asking</small></div><button class="switch" role="switch" data-ai="free" aria-label="${a.n}: work without asking for permission" aria-checked="${agFreeOn(a.id)}"></button></div>`:''}</div>`;}).join('');}
/* a switch for permission was turned: only that switch changes, so it keeps its movement and the keys */
function aiFreeSync(){
  for(const el of PF.el?.querySelectorAll('[data-ai-list]')||[]){
    for(const b of el.querySelectorAll('[data-ai=free]'))b.setAttribute('aria-checked',String(agFreeOn(b.closest('.ai-ln').dataset.id)));
    if(el._h)el._h=aiRows(true);}}
/* repaints every list on screen, and keeps the keys on the control that had them */
function aiPaint(){
  for(const el of document.querySelectorAll('[data-ai-list]')){const h=aiRows(!!PF.el?.contains(el));if(el._h===h)continue;
    const f=el.contains(document.activeElement)?document.activeElement:null,id=f?.closest('.ai-ln')?.dataset.id,k=f?.dataset.ai;
    el._h=h;el.innerHTML=h;
    /* the permission switches are in it (pfFreeTakes) */
    if(PF.el?.contains(el))PF.freeAt=Date.now();
    if(id)(el.querySelector(`.ai-ln[data-id="${id}"] [data-ai="${k}"]`)||el.querySelector(`.ai-ln[data-id="${id}"] button`))?.focus({preventScroll:true});}}
document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-ai-list] [data-ai]');if(!b)return;const id=b.closest('.ai-ln').dataset.id,k=b.dataset.ai;
  if(k==='on')aiSet(id,!AIC.on.includes(id));
  else if(k==='free'){if(pfFreeTakes(e))agFreeSet(id,!agFreeOn(id));}
  else if(k==='first'){AIC.first=id;aiSaved();}
  /* it runs the maker's installer: only the user's own click (Nova AI's press is refused too, NOVA_PRESS_NEVER) */
  else if(k==='install'){if(e.isTrusted)aiInstall(id);}
  else if(k==='show'){const t=AIC.inst[id];if(!t)return;if(NWZ.su&&NWZ.el)suAway();else closePrefs(true);jump(t,true);}});

/* ---- live status of a Codex window (codexhooks.rs: Codex's own hooks write the window's state file) ----
   t.aiSt: working, waiting (it asks for a permission) or done; '' until its first event. t.aiSince: since when (ms) */
function aiHook(t,s){
  if(!s||s.ts<=(t.aiTs||0)||s.ts<t.aiAt)return;t.aiTs=s.ts;t.aiEv=s.event;
  if(SESSION_ID.test(s.session||'')&&t.sid!==s.session){t.sid=s.session;saveLayout();}
  /* the user's own keys there, since the question came: no line that Nova typed */
  if(s.event==='UserPromptSubmit'&&(t.tmKeyAt||0)>(ttAskedAt(t)||Infinity))ttHeard(t);
  /* a question answered before its file was read (the watcher waits 0.3 s): its title's words went after the hook's time */
  const over=!t.aiAsk&&s.ts<(t.aiAskEnd||0);
  /* subagents that still run hold "finished" (t.aiOwed). Unlike Claude, Codex does not go on by itself when they end, so the
     end of the last one says it (aiSubs) */
  const owed=t.aiOwed;if(s.event!=='PermissionRequest')t.aiOwed=s.event==='Stop'&&s.agents?{session:s.session||''}:null;
  if(owed&&!t.aiOwed&&s.event==='Stop'&&t.aiSt==='done')aiDone(t);
  aiState(t,s.event==='PermissionRequest'?over?'working':'waiting':s.event==='UserPromptSubmit'?'working':s.event==='Interrupt'?'':'done');
  /* a second question while it waits already changes no state */
  drNeed();}
function aiState(t,st){
  const was=t.aiSt||'';if(was===st)return;t.aiSt=st;t.aiSince=Date.now();ckDot(t);svPaint();log.debug('agents','codex state',{from:was,to:st});
  if(st==='waiting')aiNote(t,st);
  else if(st==='done'&&was){if(t.aiOwed)log.debug('agents','finish not shown',{why:'agents still run'});else aiDone(t);}
  drNeed();}
/* the agents folder was read (wkRead): the subagents that still run under this window */
function aiSubs(t,list){
  if(!t.aiOwed||t.aiSt==='waiting'||list.some(f=>f.kind==='sub'&&f.id===t.aid&&f.session===t.aiOwed.session))return;
  t.aiOwed=null;if(t.aiSt==='done')aiDone(t);else aiState(t,'done');}
/* Codex shows its commands that still run under the reply, but not while it writes it: read a moment after the end */
const AI_AFTER=1000,AI_BG=/^(?:.*·)?\s*(\d+) background terminals? running\b/;
/* how many it shows now */
const aiBg=t=>+(ckLines(t,12).map(l=>AI_BG.exec(l)?.[1]).find(Boolean)||0);
function aiDone(t){
  clearTimeout(t.aiDoneT);t.aiDoneT=setTimeout(()=>{if(!tiles.includes(t)||t.aiSt!=='done'||t.aiOwed)return;
    aiNote(t,'done',aiBg(t));},AI_AFTER);}
/* Codex has no hook for the user's answer, but its title says "Action Required" for as long as it waits: once the words go, it
   is at work again. The words back with no new event are another question that waited behind the first, or for the user to stop
   typing: its hook ran before the first was answered. A working Codex changes its title ten times a second, so this stays one
   look at the text. Only whether the words are there (t.aiAsk) and when they last went (t.aiAskEnd) is kept: the title itself is
   never kept or logged */
function aiTitle(t,title){
  if(t.ai!=='codex')return;const ask=title.includes('Action Required');if(ask===!!t.aiAsk)return;
  t.aiAsk=ask;
  if(!ask){t.aiAskEnd=Date.now();if(t.aiSt==='waiting')aiState(t,'working');}
  else if(t.aiEv==='PermissionRequest'&&t.aiSt==='working')aiState(t,'waiting');}
/* the same without a title (the user can turn it off in Codex): the terminal was quiet while it asked, and goes on. While the title has the
   words nothing that is drawn ends the wait. A window that comes back or gets another size (t.drawnAt) draws its question again, which looks
   like work for a moment: that ends no wait. Only when it still draws AI_DRAWS ms after that was it an answer. The state idle ends the look */
const AI_DRAWS=3000;
function aiEdge(t,s){
  clearTimeout(t.aiLater);if(s!=='busy'||t.aiSt!=='waiting'||t.aiAsk||Date.now()-t.aiTs<=1500)return;
  const left=(t.drawnAt||0)+AI_DRAWS-Date.now(),asked=t.aiTs;if(left<=0){aiState(t,'working');return;}
  /* another question since then waits for its own answer */
  t.aiLater=setTimeout(()=>{if(t.aiTs===asked)aiEdge(t,t.state);},left);}
function aiNote(t,st,jobs=0){
  ckPing(t,st);if(SET.notify===false||!IN_TAURI||!(document.hidden||!document.hasFocus()||!ckSeen(t)))return;
  desktop.nova.notify(st,baseName(t.cwd)+(st==='waiting'?': Codex needs you':jobs?': Codex replied, '+ckJobs(jobs):': Codex finished'),'',()=>{if(tiles.includes(t))jump(t);})
    .catch(e=>log.warn('agents','notification failed',{reason:e?.message??String(e)}));}
