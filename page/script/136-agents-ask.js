/* ==================== agents ask each other for help (round 89 A) ====================
   Every agent window Nova opens can have a small tool (team.rs, nova.exe --team-tool): an agent calls it, its call comes
   here (tmRead), and it waits until tmSay answers. Nothing is typed into a terminal: the line that starts an agent
   holds only fixed text (TM_FIRST), and tasks and answers go through the tool. They are never logged.
   On a window: t.tmKey (its own word; a call without it is ignored), t.tmRole ('' asks; helper, or a team's member: part
   324, or with several builders part 3241), t.tmHold (the call that waits: {n, tool}), t.tmQuiet (Don't ask again for this session). */
/* free: the agents of the team that is open do not ask for permission (part 3241; the user's switch) */
const TM={cfg:null,pairs:[],reading:false,again:false,free:false,/* ms */retry:300};
const TM_AGENT={claude:'claude',codex:'codex',opencode:'open'};
const TM_FIRST={
  again:'Nova was restarted, and your team goes on where it was. Your job in it is the same. Call the nova tool get_work now and go on.',
  helper:'You are helping another AI agent, inside Nova. Call the nova tool get_work now and do what it says. When you are done, call finish_work with your whole answer.',
  manager:'You are the orchestrator of a team of AI agents, inside Nova. Call the nova tool get_work now: it gives you the goal. Read the project and split the goal into small tasks. Show them with set_plan, then give them to the builder one at a time with give_task. Each call returns the reviewer\'s findings: send the work back if it is not right, or go on to the next task. The builder may ask you something first: answer with answer_builder. You cannot change files yourself. When every task is reviewed and right, call ship with a commit message, once: Nova asks the user, who may say no. Then call goal_met, only when the whole goal is met.',
  builder:'You are the builder in a team of AI agents, inside Nova. Call the nova tool get_work now, do the task it gives you and check your work. If the task is unclear and a wrong guess would cost work, ask the orchestrator with ask_orchestrator. Then call finish_work with what you changed and how you checked it: it returns your next task. Do not commit or push.',
  reviewer:'You are the reviewer in a team of AI agents, inside Nova. Call the nova tool get_work now and check the work it describes against its task. Read the files yourself. Never change a file. Then call finish_work with every real problem, the worst first, each with its file, and how many there are: it returns the next work.',
  /* a team with several builders, by TMR.ROLES' env words */
  lead:'You are the orchestrator of a team of AI agents, inside Nova. You own the plan and the decisions, and never change a file. Your steps: 1. Call the nova tool get_work: it gives you the goal. 2. Read the project. What only the user can decide, ask at once with ask_user, before the work starts. 3. Call set_plan with the tasks, the files or folders that each one alone owns, what each needs first, and the facts all builders share. Use several builders only for parts that do not depend on each other; a small goal gets one task. 4. Nova opens a builder for each task. Call get_work to wait for what comes: questions, reviews, notes and notices. Answer a question with answer and its id. Use give_file when a builder needs one more file, change_task when a task must change, accept to take work that is not perfect, with your reason, and tell for a note. Then call get_work again. 5. When every task is merged and the whole goal is met, call goal_met: Nova puts the work into the user\'s project. 6. Then call ship with a commit message, once, if the work should be pushed: Nova asks the user, who may say no. Never choose a look for the user: after you saved mockups call ask_user, and wait for the choice.',
  maker:'You are a builder in a team of AI agents, inside Nova. You work in your own copy of the project, and you own only the files your task names. Your steps: 1. Call the nova tool get_work: it gives you your task. 2. If the task is unclear, or you need a file you do not own, ask the orchestrator with ask_opener. 3. Do the task and check your work. Then call finish_work with what you changed and how you checked it, and call get_work. 4. When Nova says that it is time for the review, call open_reviewers and say what each reviewer is to look at. At least one. 5. Call get_work to wait. Answer the questions of your reviewers with answer. Fix what they find, call finish_work again, then get_work, until Nova gives you the next task or says stop. Never choose a look for the user: after you saved mockups call ask_user, and wait for the choice. Nova shows a mockup once: after you changed one, name its file in a new ask_user if the user should look again. Use git only to read: git status, diff, log, show and stash list. Never commit, push, stash, add or switch to a branch, or change a tag, a worktree or the config: Nova keeps every version, and all of these belong to the user\'s own project too. To put a file back as it was, use git restore.',
  checker:'You are a reviewer in a team of AI agents, inside Nova. You own no files and never change one. Your steps: 1. Call the nova tool get_work: it gives you the task, what to look at and the folder with the work. 2. Read the files yourself and check them against the task. 3. What is unclear, ask the builder who opened you with ask_opener. If the orchestrator must know something, such as a mistake in the plan, use tell. 4. Call finish_work with every real problem, the worst first, each with its file, how many there are, and how many of those you found before are still there. 5. Call get_work: you may get the next version of the same work. Never choose a look for the user: after you saved mockups call ask_user, and wait for the choice. Use git only to read: git status, diff, log, show and stash list. Never commit, push, stash, add or switch to a branch, or change a tag, a worktree or the config: Nova keeps every version, and all of these belong to the user\'s own project too.',
  joiner:'You are the git reviewer in a team of AI agents, inside Nova. The changes of two agents clash, and you own only the files where they do. Your steps: 1. Call the nova tool get_work: it gives you both changes, both tasks and the files. 2. Solve every clash in the files of this folder, so that both changes are kept, and take out the clash marks. 3. If you cannot tell what was meant, ask the orchestrator with ask_opener. 4. Call finish_work with what you did. Name in left_out every change that is not in the result, with the reason. 5. Call get_work: Nova checks the result, and may give it back. Never choose a look for the user: after you saved mockups call ask_user, and wait for the choice. Use git only to read: git status, diff, log, show and stash list. Never commit, push, stash, add or switch to a branch, or change a tag, a worktree or the config: Nova keeps every version, and all of these belong to the user\'s own project too.'};
/* after the first words of a builder and the reviewers of a team with several builders, while agents have Nova's browser */
const TM_WEB='When you need a browser, to look at a page, to try what was built or to read something on the web, use the nova browser tools, and open no other browser for it.';
/* Nova's own switch, and only with someone to ask */
const tmAsks=()=>SET.agentHelp!==false&&AIC.on.length>1;
/* what goes after an agent's name in the line that starts it. Only paths every one of these shells reads as they are
   between double quotes; no text here has a double quote, a dollar sign or a backtick */
const tmHas=()=>[tmAsks()&&'ask',brTools()&&'browser'].filter(Boolean).join(',');
/* again: a session that is opened again, so it knows its job already */
/* Nova's tool as Codex's -c takes it, or '' when agents get none */
const tmCodexNova=exe=>`{command='${exe}',args=['--team-tool'],env_vars=['NOVA_AGENT_ID','NOVA_AGENT_DIR','NOVA_TEAM_KEY','NOVA_TEAM_ROLE','NOVA_AGENT_TOOLS'],tool_timeout_sec=86400,default_tools_approval_mode='approve'}`;
const tmCodexTool=()=>TM.cfg&&tmHas()&&!TM.cfg.exe.includes("'")?tmCodexNova(TM.cfg.exe):'';
/* these only read */
const tmReads=role=>['reviewer','manager','checker','lead'].includes(role);
/* a team with several builders: Nova must see every agent, so the programs' own helper agents are off. Claude Code's Agent
   was called Task; Workflow starts agents too, EnterWorktree makes a branch, and Monitor runs commands past the guard
   (team_guard.rs sees Bash and PowerShell). Codex's features.multi_agent is only its old switch */
const TM_ALONE={claude:' --disallowedTools "Agent,Task,Workflow,EnterWorktree,Monitor"',codex:' -c "agents.enabled=false" -c "features.multi_agent_v2=false"'};
/* what holds a builder and a git reviewer back from git, whether they ask or not. Claude Code: the guard. Codex: the guard, once
   the user installed Nova's hooks for it, and its sandbox (TMR.flags), which keeps .git read-only, without the network or other
   folders to write in. A Codex reviewer that does not ask has no sandbox, so only the guard. The sandbox takes the place of the user's own Codex settings: with
   read-only they can write in their folder here, with full access or the network on they have less. OpenCode: these rules for its shell. * is any text and ? one
   character; the last rule that fits wins, so what only reads comes after; --auto never overrides a deny. A command inside
   a chain is looked at by itself, but a script can hide one */
const TM_GIT=(()=>{
  const o={},put=(is,l)=>{for(const p of l)o[p]=is;};
  const writes='push*,commit*,stash*,branch*,tag*,worktree*,config*,remote*,merge *,rebase*,cherry-pick*,revert*,am *,pull*,fetch*,update-ref*,replace*,gc*,prune*,repack*,switch*,checkout*,notes*,symbolic-ref*,submodule*,sparse-checkout*,lfs*,maintenance*,pack-refs*,filter-branch*,fast-import*,send-pack*,subtree*,reflog expire*,reflog delete*'.split(',');
  /* also with options before the word, and as "git" or a path to git.exe */
  for(const g of['git ','git? ','git -* ','git? -* ','git.exe* '])put('deny',writes.map(w=>'*'+g+w));
  put('deny',['*git* -c alias.*','*git*--config-env*alias.*',...'pr checkout,pr co,pr create,pr merge,repo sync,issue develop,release create,release delete'.split(',').map(w=>'*gh '+w+' *')]);
  put('allow','stash list *,stash show *,branch,branch -a,branch -r,branch -v,branch -vv,branch -av,branch --show-current,branch --list *,branch -l *,tag,tag -n,tag --list *,tag -l *,worktree list *,config -l,config --list *,config --get *,config --get-all *,config --get-regexp *,config get *,config list *,remote,remote -v,remote get-url *,remote show *,notes list *,notes show *,symbolic-ref HEAD,symbolic-ref --short HEAD,submodule,submodule status *,sparse-checkout list,lfs ls-files *,lfs status *,checkout .,checkout -- *,checkout HEAD -- *'.split(',').map(w=>'git '+w));
  return o;})();
function tmArgs(id,role,sh,again=false,free=TM.free){
  const c=TM.cfg;if(!c||!(role||tmHas())||!SL_SHELLS.has(shellBase(sh?.id)))return '';
  if(![c.config,c.exe].every(p=>/^[\p{L}\p{N} _.:/()~-]+$/u.test(p)))return '';
  const reads=tmReads(role),kind=TMR.roleOf(role),web=!again&&kind&&kind!=='orchestrator'&&brTools()?' '+TM_WEB:'',first=role?` "${TM_FIRST[again?'again':role]}${web}"`:'',alone=kind&&TM_ALONE[id]||'',may=TMR.flags(id,kind,free),more=alone+may;
  if(id==='claude')return `${first} --mcp-config "${c.config}"${reads?' --tools "Read,Grep,Glob"':''}${more} --allowedTools mcp__nova`;
  if(id==='codex')return ` -c "mcp_servers.nova=${tmCodexNova(c.exe)}"${!reads?more:(kind?may:' -s read-only')+alone}${first}`;
  return ' --standalone'+more+(role?' --prompt'+first:'');}
/* the variables its window starts with */
function tmEnv(t,id,role){
  if(!TM.cfg||!(role||tmHas()))return {};
  t.tmKey=crypto.randomUUID();t.tmRole=role||'';
  const e={NOVA_TEAM_KEY:t.tmKey,NOVA_TEAM_ROLE:t.tmRole,NOVA_AGENT_TOOLS:tmHas()};
  if(id==='claude'){e.MCP_TOOL_TIMEOUT='86400000';
    /* after 2 minutes Claude Code lets a call go on in the background and tells the agent to work on. In a team with several builders the
       agent waits: for the user's choice, or for work. Words of the user's end the call (ttHeard) */
    if(TMR.roleOf(role))e.CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS='0';}
  if(id==='open'){const no=tmReads(role),kind=TMR.roleOf(role),alone={task:'deny',subagent:'deny'},
      permission=no?{edit:'deny',bash:'deny',...alone,execute:'deny'}:{bash:TM_GIT,...alone};
    /* also as build's own rules, the agent it starts with: those count after all others, the user's too */
    e.OPENCODE_CONFIG_CONTENT=JSON.stringify({...(no||kind?{permission}:{}),...(kind?{agent:{build:{permission}}}:{}),
      mcp:{servers:{nova:{type:'local',command:[TM.cfg.exe,'--team-tool'],codemode:false,timeout:{execution:86400000}}}}});}
  return e;}
const tmName=t=>t.kind==='agent'?'Claude':aiOf(t.ai)?.s||'Agent';
const tmAi=t=>t.kind==='agent'?'claude':t.ai;
/* a waiting call's answer; the program goes on with it */
function tmSay(t,text,error=false,image=null){
  const h=t.tmHold;if(!h)return;t.tmHold=null;if(IN_TAURI)tmHand(t,h,[text,error,image]);}
/* h: the call. off (tmCall): the program gave it up meanwhile */
async function tmHand(t,h,a){
  (t.tmSent??=new Set()).add(h);const was=ttOf(t);
  for(let i=0;!h.off;i++)try{await desktop.nova.teamReply(t.aid,h.n,...a);break;}
  catch(e){
    if(i<2){await new Promise(r=>setTimeout(r,TM.retry));continue;}
    log.warn('agents','an answer could not be handed over',{reason:e?.message??String(e)});
    /* its message goes back into the box. The program still waits in that call, whatever its tool is: any message ends it */
    const g=!h.off&&ttOf(t);if(g){const now=t.tmHold;ttBack(g,h.n);if(now)ttTake(g,true);else{t.tmHold={...h,any:true};/* the window went on to a next goal meanwhile (ttNextGoal), which waits for a call */if(g!==was)ttTake(g,true);}}
    break;}
  t.tmSent.delete(h);}
async function tmStart(){
  try{TM.cfg=await desktop.nova.teamConfig();}catch(e){log.warn('agents','the agents\' tool is off',{reason:e?.message??String(e)});}}
/* the agents folder changed: every new call, in order. One look at a time */
async function tmRead(){
  if(!TM.cfg)return;if(TM.reading){TM.again=true;return;}TM.reading=true;
  try{do{TM.again=false;const ids=tiles.filter(t=>t.tmKey).map(t=>t.aid);if(ids.length)for(const a of await desktop.nova.teamTake(ids))tmCall(a);}while(TM.again);}
  catch(e){log.warn('agents','agents\' calls could not be read',{reason:e?.message??String(e)});}
  finally{TM.reading=false;}}
function tmCall(a){
  const t=tiles.find(x=>x.aid===a.id&&!x.el.classList.contains('closing'));if(!t||!t.tmKey||a.key!==t.tmKey)return;
  const x=a.args||{},g=ttOf(t);t.tmMet=true;
  if(a.tool==='off'){for(const h of t.tmSent||[])if(h.n===a.n)h.off=true;const w=t.tmHold?.n===a.n?t.tmHold.tool:'';if(w)t.tmHold=null;if(g)ttOff(g,a.n);
    if(w.startsWith('browser_'))brOff(t);else if(w&&!g)tmOff(t);return;}
  /* a second call while one waits: the program sent two at once. One whose work is not done yet gives way only to itself (then: a
     pause holds it, or Nova still looks for mockups), or to nothing: a step in the browser, a push, a next goal, and what waits until the user
     answered something else. A get_work that only waits gives way to any call (gives): nothing is lost with it. any: only its answer
     is missing */
  const now=t.tmHold,then=!!now&&!!g&&!!(now.held||now.look),web=!!now?.tool.startsWith('browser_'),
    undone=!!now&&!now.any&&(then||web||now.tool==='ship'||now.tool==='next_goal'||!!g&&now.tool!=='ask_user'&&!!TMR.holds(TT,g)),
    again=!!now&&!!g&&!web&&ttAgain(g,a.tool,x),gives=now?.tool==='get_work'&&a.tool!=='get_work'&&!undone;
  if(t.tmHold&&(undone||a.tool!=='get_work')&&!again&&!gives){const h=t.tmHold;t.tmHold={n:a.n,tool:a.tool};tmSay(t,TMR.busy,true);t.tmHold=h;return;}
  /* a get_work beside another call, or the same question again: the other one ends, or the program would wait for it for ever */
  if(t.tmHold)tmSay(t,gives?`Your ${a.tool} took the place of this get_work. Nothing is lost: call get_work again after it.`:then?TMR.took(a.tool,TT.paused):`Your ${!again?'get_work':a.tool.startsWith('ask_')?'same question':'new '+a.tool} took the place of this call. What it waited for comes there.`,true);
  t.tmHold={n:a.n,tool:a.tool};log.debug('agents','an agent called',{tool:a.tool,role:t.tmRole||'none'});
  if(a.tool.startsWith('browser_'))brCall(t,a.tool,x);
  else if(g)ttCall(g,a.tool,x);
  else if(t.tm)tmMember(t,a.tool,x);
  else if(a.tool==='ask_agent')tmAsk(t,TM_AGENT[x.agent]||'',String(x.task||''));
  else if(t.tmRole==='helper')tmHelper(t,a.tool,x);
  else tmSay(t,'Nobody is waiting for this any more. Stop here.');}
/* the program gave up on its call: Esc in its window, or it ended */
function tmOff(t){
  if(t.tm){tmMemberOff(t);return;}
  const p=TM.pairs.find(p=>p.from===t&&p.st!=='done');if(p)tmDrop(p,'The agent who asked stopped waiting. Stop here.');}

/* ---- a pair: the one who asks (from) and its helper. st: ask (the card waits for the user), run, done ---- */
const tmPair=t=>TM.pairs.find(p=>p.from===t||p.helper===t);
const tmLive=t=>!!t&&tiles.includes(t)&&!t.el.classList.contains('closing')&&t.state!=='dead';
function tmAsk(t,to,task){
  if(!task.trim()){tmSay(t,'The task is empty.',true);return;}
  if(TM.pairs.some(p=>p.from===t&&p.st!=='done')){tmSay(t,'Your helper is still working.',true);return;}
  const old=TM.pairs.find(p=>p.from===t),p={from:t,to:to||AIC.on.find(i=>i!==tmAi(t))||'',task,st:'ask',helper:null,n:0};
  /* the same helper again, when its window still waits for work */
  if(old){TM.pairs.splice(TM.pairs.indexOf(old),1);old.el?.remove();if(tmLive(old.helper)&&old.helper.tmHold&&tmAi(old.helper)===p.to)p.helper=old.helper;}
  TM.pairs.push(p);
  if(t.tmQuiet&&(p.helper||AIC.on.includes(p.to))){tmGo(p,p.to);return;}
  tmCard(p);tmNote(t,tmName(t)+' wants help');}
/* who can be started from the card: every agent that is on; the one that was asked for leads, the asker's own kind only if asked for */
const tmWho=p=>aiOn().filter(a=>a.id===p.to||a.id!==tmAi(p.from)).sort((a,b)=>(b.id===p.to)-(a.id===p.to));
function tmCard(p){
  const t=p.from,who=tmWho(p),el=document.createElement('div');el.className='tm-ask';el.setAttribute('role','group');
  const want=aiOf(p.to),there=who.some(a=>a.id===p.to);
  el.innerHTML=`<b></b><p></p><div class="tm-b">${who.map((a,i)=>`<button class="mini${i?'':' pri'}" data-tm="go" data-ai-id="${a.id}">Start ${a.s}</button>`).join('')}<button class="mini" data-tm="team">Start a team...</button><button class="mini txt" data-tm="no">Not now</button></div><label><input type="checkbox" data-tm="quiet"> Don't ask again for this session</label>`;
  el.querySelector('b').textContent=tmName(t)+' wants help'+(want?' from '+want.s:'')+(want&&!there?', which is not on':'');
  el.querySelector('p').textContent=p.task;el.setAttribute('aria-label',el.querySelector('b').textContent);
  el.addEventListener('pointerdown',e=>e.stopPropagation());
  /* starting an agent is the user's own click (Nova AI's press is refused too, NOVA_PRESS_NEVER) */
  el.addEventListener('click',e=>{const b=e.target.closest('button[data-tm]');if(!b||!e.isTrusted&&IN_TAURI)return;const k=b.dataset.tm;
    if(k==='go'){t.tmQuiet=el.querySelector('[data-tm=quiet]').checked;tmGo(p,b.dataset.aiId);}
    else if(k==='no'){tmDrop(p);tmSay(t,'The user said not now. Go on without the other agent.');}
    else if(k==='team')teamSheet(t.cwd,p.task,()=>{tmDrop(p);tmSay(t,'The user started a team for this instead. Stop here: do not work on it yourself.');});});
  p.card=el;t.el.appendChild(el);t.tmWait=true;t.tmWaitAt=Date.now();ckDot(t);drNeed();}
async function tmGo(p,id){
  tmUncard(p);p.to=id;p.st='run';const t=p.from;
  if(!p.helper){
    const w=await aiOpen(id,t.cwd,{role:'helper'}).catch(()=>null);
    if(!TM.pairs.includes(p)){if(w)closeTile(w);return;}
    if(!w){tmDrop(p);tmSay(t,aiOf(id).n+' could not be started on this PC.',true);return;}
    p.helper=w;w.link=t;tmBadge(w,'helping '+tmName(t));
    /* side by side; a layout that is on makes room for it by itself */
    if(!LAY.mode&&!t.tm&&!away(t))arrange('cols',[t,w]);bringToFront(w);}
  p.n++;log.info('agents','a helper started',{from:tmAi(t),to:id});tmMsg(p);tmGive(p);
  if(!IN_TAURI)tmDemo(p);
  /* it never called: a sign-in or another screen of its own is up */
  else setTimeout(()=>{if(p.st==='run'&&TM.pairs.includes(p)&&!p.helper.tmMet&&tmLive(p.helper)){toast(tmName(p.helper)+' has not started yet. Look at its window: it may ask you something.',6000);tmNote(p.helper,tmName(p.helper)+' needs you');}},30000);}
/* what a window is here for, on its bar */
function tmBadge(t,word){t.el.querySelector('.bar .state').insertAdjacentHTML('beforebegin','<span class="tm-role"></span>');t.el.querySelector('.tm-role').textContent=word;}
/* the task goes to the helper once both are there: its call and the task */
function tmGive(p){if(p.st==='run'&&!p.given&&p.helper?.tmHold){p.given=true;tmSay(p.helper,'The task, from '+tmName(p.from)+':\n\n'+p.task);}}
function tmHelper(t,tool,x){
  const p=TM.pairs.find(p=>p.helper===t);if(!p){tmSay(t,'The agent who asked is gone. Stop here.');return;}
  if(tool==='get_work'){tmGive(p);return;}
  if(tool!=='finish_work'||p.st!=='run'){tmSay(t,'There is nothing to hand in.',true);return;}
  /* its call now waits for more work: the same agent may ask again */
  p.st='done';p.probs=Math.max(0,x.problems|0);tmMsg(p);
  tmSay(p.from,tmName(t)+' answered:\n\n'+String(x.result||''));log.info('agents','a helper answered',{problems:p.probs});}
function tmUncard(p){p.card?.remove();p.card=null;p.from.tmWait=false;ckDot(p.from);drNeed();}
function tmDrop(p,word){
  tmUncard(p);p.el?.remove();const i=TM.pairs.indexOf(p);if(i>=0)TM.pairs.splice(i,1);
  if(word&&p.helper)tmSay(p.helper,word);drawLinks();}
/* a window closed or its shell ended */
function tmGone(t){
  /* a team with several builders sees to the agent's tabs itself (brLeave) */
  const g=ttOf(t);if(g){ttWindowGone(g);return;}
  brGone(t);
  if(t.tm){tmMemberGone(t);return;}
  const p=tmPair(t);if(!p)return;
  if(p.from===t){tmDrop(p,'The agent who asked is gone. Stop here.');return;}
  const run=p.st==='run';tmDrop(p);if(run)tmSay(p.from,tmName(t)+' was closed before it answered.',true);}
/* the card on the link between the two: what was sent, then what came back */
function tmMsg(p){
  p.el?.remove();const done=p.st==='done',a=done?p.helper:p.from,b=done?p.from:p.helper,el=p.el=document.createElement('div');
  el.className='tm-msg';el.style.setProperty('--c',a.color);
  el.innerHTML='<button class="x" data-tm="x" aria-label="Hide">×</button><b></b><p></p>'+(done?'<button class="mini" data-tm="team">Make it a team...</button>':'');
  el.querySelector('b').textContent=tmName(a)+' to '+tmName(b);
  el.querySelector('p').textContent=done?(p.probs?p.probs+(p.probs===1?' problem':' problems'):'Answered'):p.task;
  el.addEventListener('click',e=>{const k=e.target.closest('[data-tm]')?.dataset.tm;
    if(k==='x'){el.remove();p.el=null;}else if(k==='team')teamSheet(p.from.cwd,p.task,()=>{p.el?.remove();p.el=null;});});
  board.appendChild(el);tmPlaceMsg();
  /* it covers the windows under it: gone by itself, unless the pointer is on it */
  const go=()=>{if(p.el!==el)return;if(el.matches(':hover'))setTimeout(go,4000);else{el.remove();p.el=null;}};setTimeout(go,done?20000:8000);}
/* with the links, one place a frame (drawLinksNow) */
function tmPlaceMsg(){
  for(const p of TM.pairs){if(!p.el)continue;const hide=!p.helper||p.from.mz||p.helper.mz;p.el.hidden=hide;if(hide)continue;
    const a=center(p.from),b=center(p.helper);p.el.style.transform=`translate(${Math.round((a.x+b.x)/2)}px,${Math.round((a.y+b.y)/2)}px) translate(-50%,-50%)`;
    p.el.style.zIndex=Math.max(+p.from.el.style.zIndex||0,+p.helper.el.style.zIndex||0);}}
/* Nova is out of sight, or the window is: a notification with the project's name only */
function tmNote(t,what){
  ckPing(t,'waiting');if(SET.notify===false||!IN_TAURI||!(document.hidden||!document.hasFocus()||!ckSeen(t)))return;
  desktop.nova.notify('waiting',baseName(t.cwd)+': '+what,'',()=>{if(tiles.includes(t))jump(t);}).catch(()=>{});}
/* the demo: made-up answers, so the whole flow shows */
function tmDemo(p){
  const t=p.helper,say=s=>t.term?.write('\r\n'+s+'\r\n');p.given=true;
  setTimeout(()=>say('  Reading src/routes/auth.ts'),900);
  setTimeout(()=>{if(!TM.pairs.includes(p)||!tmLive(t))return;say('  2 problems. The limit resets on a restart; a blocked address has no test.');
    t.tmHold={n:0,tool:'finish_work'};tmHelper(t,'finish_work',{result:'2 problems',problems:2});},3200);}
