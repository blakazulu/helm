/* ==================== a team: orchestrator, builder and reviewer (round 89 C, E and F; the flow: round 93 C) ====================
   Three agents in one group on the board. Only the orchestrator opens at the start. It splits the user's goal into tasks
   (TEAM.plan); each goes to the builder, its result to the reviewer, the review back to the orchestrator, until the orchestrator
   says the goal is met. A member's window is started the first time it is needed, and shows only while it is at work:
   after that it is hidden, still running (teamSees says who shows, teamShow makes it so). The tasks sit between the two.
   Their calls come through the agents' tool (part 136); here Nova passes the work on (TEAM.next holds what each is to
   get, teamGive hands it over once that member's call waits). One member works at a time (TEAM.turn). One team at a time.
   TEAM.st: run, paused, stuck (the same problem 3 times), limit (the rounds the user set are over), check (the project's check failed 3 times), cant (a member could
   not be started), met, stopped. TEAM.mode: open, fold (only its bar), fill (the whole board) or min (one button in the
   bar of windows). Only the orchestrator can have the work committed and pushed (teamShip), and Nova asks the user first. */
let TEAM=null;
/* the orchestrator's inner key is 'manager': saved teams and NOVA_TEAM_ROLE hold it. The last two: several of them (the setup) */
const TM_ROLE={manager:['Orchestrator','Plans and decides what is next'],builder:['Builder','Writes the code and runs the tests','Builders','Write the code and run the tests'],reviewer:['Reviewer','Checks finished work, cannot change files','Reviewers','Check finished work, cannot change files']};
const TM_KEYS=Object.keys(TM_ROLE),TM_BAR=74,TM_PAD=8,TM_STUCK=3,/* questions the builder may ask about one task */TM_ASKS=3,TM_GAP=10,/* the lowest it can be made */TM_LOW=320,/* from here on the tasks show with their titles, not only as dots */TM_WIDE=940;
/* the team that has its group on the board, of either kind, and its windows. The group's place, size and modes are shared */
const teamOn=()=>TEAM||(TT?.el?TT:null),teamTiles=T=>T.agents?T.agents.map(a=>a.t).filter(Boolean):Object.values(T.t);
/* also of a team with several builders (part 3241): one of the two at a time */
const teamOver=()=>TT?ttOver():!TEAM||TEAM.st==='met'||TEAM.st==='stopped';
/* the choices of the setup, for next time: who was picked, by role, and what goes with several builders (TMR.lastTime) */
const TEAM_KEY='canvas-terminal-team';
/* the command that checks a project before each review, by project: the user's own words, set only in the setup */
const TM_CHECKS='canvas-terminal-team-checks',teamCheckOf=cwd=>String((store.get(TM_CHECKS)||{})[FS.norm(cwd)]??'');
/* and the one that gets a builder's copy ready, kept the same way */
const TM_SETUPS='canvas-terminal-team-setups';
function teamCheckKeep(cwd,cmd,key=TM_CHECKS){const m=store.get(key)||{},k=FS.norm(cwd);delete m[k];m[k]=cmd;store.set(key,Object.fromEntries(Object.entries(m).slice(-100)));}
/* a first suggestion, from what the project says about itself */
async function teamCheckGuess(cwd){
  const read=async f=>{try{const r=await FS.load(cwd+FS.sep+f);return r.kind==='text'?r.text:'';}catch{return '';}};
  try{const s=JSON.parse(await read('package.json')||'{}').scripts?.test;if(s&&!/no test specified/.test(s))return 'npm test';}catch{}
  return await read('Cargo.toml')?'cargo test':'';}
async function teamSetupGuess(cwd){
  if(!REAL)return 'npm ci';
  const l=['package.json',...TMR.LOCKS.map(([f])=>f)],is=await Promise.all(l.map(f=>desktop.fs.exists(cwd+FS.sep+f).catch(()=>false)));
  return TMR.setupOf(f=>is[l.indexOf(f)]);}
/* the two commands as the start window fills its fields: what is kept for the project, also when it is kept empty, else the
   suggestion */
async function teamRuns(cwd){
  const of=async(key,guess)=>String((store.get(key)||{})[FS.norm(cwd)]??await guess()).trim();
  const [check,setup]=await Promise.all([of(TM_CHECKS,async()=>REAL?teamCheckGuess(cwd):''),of(TM_SETUPS,()=>teamSetupGuess(cwd))]);
  return{check,setup};}
/* whether several builders can work in the project: {inner}, or {why} not. The demo's answers are made up */
const teamCan=async cwd=>{if(!REAL)return{inner:0};try{return await desktop.nova.teamCan(cwd);}catch(e){return{why:ttSay(e)};}};
const teamOwn=async cwd=>{if(!REAL)return{claude:'',codex:'on'};try{return await desktop.nova.teamOwn(cwd);}catch{return{claude:'',codex:'unknown'};}};

/* whether Nova's hooks are all in Codex, as Settings > Agents says: with them its agents have the guard for Git */
const teamGuard=async()=>{if(!REAL)return true;try{return await desktop.nova.codexHooksLook();}catch{return false;}};

/* ---- the setup (round 95, mockups start-window.html and start-window-low-memory.html). What holds, what it says and what is
   kept for next time come from TMR.start and the functions around it; here it is only drawn ---- */
/* fill: Nova AI opens it for the user (part 757), with {who, several} and maybe {custom, lim} or {rounds} picked */
function teamSheet(cwd,goal='',then,fill=null){
  if(TEAM||TT){toast('One team at a time. Close the open team first.');teamMode('open');return;}
  const on=aiOn();if(!on.length){toast('No agent is on. Turn one on in Settings > Agents.');return;}
  if(REAL&&teamKept()){teamClear().then(ok=>{if(ok)teamSheet(cwd,goal,then,fill);});return;}
  closePrefs(true);closeShip(true);ckPanel(false,true);closeMenu(true);dialogOpen=true;
  /* who: the user's picks; several, free, custom, lim: their switches and team size; can, own, guard and mem: what Nova looks up below */
  const S={...TMR.lastTime(store.get(TEAM_KEY),on.map(a=>a.id)),can:null,own:null,guard:null,mem:0,...fill},gb=memTakes(),t0=Date.now();
  const scrim=document.createElement('div');scrim.className='peek-scrim dlg-scrim';
  const d=document.createElement('div');d.className='dlg tm-sheet';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-label','Start a team');
  const seg=(k,label,list)=>`<div class="tm-seg" role="group" aria-label="${label}">${list.map(([id,h])=>`<button data-k="${k}" data-v="${id}">${h}</button>`).join('')}</div>`,nums=l=>l.map(n=>[n,n]);
  const ln=(name,small,end,more='')=>`<div class="tm-ln"${more}><div>${name}${small}</div>${end}</div>`,sw=(k,id)=>`<button class="switch" role="switch" data-t="${k}" aria-labelledby="${id}" aria-describedby="${id}-s"></button>`;
  d.innerHTML=`<div class="tm-body"><h3>Start a team</h3><p>Say what must be true when it is done. The orchestrator works towards that.</p><textarea aria-label="Goal" rows="2" spellcheck="true" placeholder="For example: limit login to 5 tries a minute. It must survive a restart, and all tests must pass."></textarea>`
    +TM_KEYS.map(k=>ln(`<b data-n="${k}"></b>`,`<small data-s="${k}"></small>`,seg(k,TM_ROLE[k][0],on.map(a=>[a.id,`<span class="mk" style="--c:${a.c}"></span>${a.s}<i>${TMR.gbs(gb[a.id])}</i>`])))+(k==='builder'?'<div class="tm-why" data-warn hidden></div>':'')).join('')
    +ln('<b id="tm-sv">Allow multiple builders</b>','<small id="tm-sv-s"></small>',sw('several','tm-sv'))
    +`<div class="tm-more" hidden>${ln('<b>Team size</b>','<small data-size></small>',seg('custom','Team size',[['','Default'],['1','Custom']]))}`
    +`<div class="tm-cus" hidden>${[['builders','Builders at once'],['reviewers','Reviewers for each'],['all','Agents in all']].map(([k,n])=>`<div><b>${n}</b>${seg(k,n,nums(TMR.SIZES[k]))}</div>`).join('')}</div>`
    +`<label class="tm-ln"><div><b>Get each copy ready</b><small>Runs once in each copy. Your .env files are copied too.</small></div><input class="tm-in tm-set" type="text" spellcheck="false" autocomplete="off" placeholder="npm ci"></label>`
    +ln(`<b id="tm-fr">${TMR.FREE}</b>`,'<small id="tm-fr-s"></small>',sw('free','tm-fr'))+'</div>'
    +ln('<b>Rounds</b>','<small data-rn></small>',seg('rounds','Rounds',[[0,'Until done'],[3,'3'],[5,'5'],[10,'10']]),' data-rounds')
    +`<label class="tm-ln"><div><b>Check before each review</b><small data-chk></small></div><input class="tm-in tm-chk" type="text" spellcheck="false" autocomplete="off" placeholder="npm test"></label></div>`
    +`<div class="tm-foot"><div class="tm-mem" role="status"><span class="gauge" aria-hidden="true"><i></i></span><span data-mem></span></div><small class="tm-n"></small><div class="acts"><button class="btn ghosty" data-a="no">Cancel</button><button class="btn" data-a="go"></button></div></div>`;
  const q=s=>d.querySelector(s),ck=q('.tm-chk'),su=q('.tm-set'),ta=q('textarea'),go=q('[data-a=go]'),put=(e,x)=>{if(e.textContent!==x)e.textContent=x;};
  /* late: the fields whose suggestion is still on its way */
  const late=new Set(),kept=(k,el,guess)=>{const v=(store.get(k)||{})[FS.norm(cwd)];el.value=v??'';if(v==null){late.add(el);guess().then(c=>{late.delete(el);if(c&&!el.value&&document.activeElement!==el)el.value=c;});}};
  const keep=(el,key)=>{const c=el.value.trim();if(TMR.keeps(c,late.has(el)))teamCheckKeep(cwd,c,key);return c;};
  kept(TM_CHECKS,ck,async()=>REAL?teamCheckGuess(cwd):'');kept(TM_SETUPS,su,()=>teamSetupGuess(cwd));
  /* the switch for permission takes no click in the first moment after it came or moved (freeAt), nor the second half of a double click */
  let freeAt=t0,freeWas='';const freeTakes=e=>e.isTrusted===true&&!(e.detail>1)&&Date.now()-freeAt>=TT_TWICE;
  const now=()=>TMR.start({pick:S.who,on:on.map(a=>a.id),several:S.several,can:S.can,codex:S.own?.codex??'on'});
  function paint(){
    const v=now(),n=TMR.sizes(S.custom,S.lim),several=v.several;S.lim=S.custom?n.lim:S.lim;
    const is={...v.who,rounds:S.rounds,custom:S.custom?1:'',...n.lim};
    for(const b of d.querySelectorAll('.tm-seg button')){const {k,v:x}=b.dataset;b.setAttribute('aria-pressed',String(String(is[k])===x));
      if(!TM_KEYS.includes(k)){if(k==='all')b.disabled=!n.all.find(a=>a.n===+x).ok;continue;}
      const low=!TMR.room(S.mem,gb[x],[]);b.disabled=k==='builder'&&v.no.includes(x);b.lastChild.classList.toggle('low',low);
      b.dataset.tip=TMR.tip(gb[x],S.mem);b.setAttribute('aria-description',b.dataset.tip);}
    for(const k of TM_KEYS){const [n,s,ns=n,ss=s]=TM_ROLE[k];put(q(`[data-n=${k}]`),several?ns:n);put(q(`[data-s=${k}]`),several?ss:s);}
    const w=q('[data-warn]');w.hidden=!v.warn;put(w,v.warn);
    const s=q('[data-t=several]'),f=q('[data-t=free]');s.setAttribute('aria-checked',String(several));s.disabled=!!v.why;f.setAttribute('aria-checked',String(S.free));
    const sv=q('#tm-sv-s');put(sv,v.why||'Each builder works in its own copy of the project (a git worktree). The team opens its own agents.');sv.classList.toggle('tm-warn',!!v.why);
    q('.tm-more').hidden=!several;q('[data-rounds]').hidden=several;q('.tm-cus').hidden=!S.custom;put(q('[data-size]'),n.text);
    put(q('#tm-fr-s'),TMR.freeLine(S.free,v.who,S.own?.claude,{web:brTools(),guard:S.guard}));
    put(q('[data-chk]'),`Nova runs it when ${several?'a':'the'} builder is done. Leave it empty for none.`);
    put(q('[data-rn]'),S.rounds?'Asks you after this many, even if there is more to fix':'Goes on until the orchestrator says the goal is met');
    const {manager,...who}=v.who,m=TMR.memLine(TMR.memory({orchestrator:manager,...who},several?n.lim:{builders:1,reviewers:1,all:3},gb,S.mem),several);
    q('.tm-mem').classList.toggle('low',m.low);q('.tm-mem .gauge i').style.width=m.part*100+'%';put(q('[data-mem]'),m.text);
    const r=repoFor(cwd);put(q('.tm-n'),several?TMR.startNote(true,S.can,r?repoChanges(r).length:0):`Nova asks you when the same problem comes back ${TM_STUCK} times, and before anything is committed or pushed.`);ok();edge();
    const at=f.offsetTop+' '+d.offsetHeight;if(at!==freeWas){freeWas=at;freeAt=Date.now();}}
  const ok=()=>go.disabled=!TMR.mayStart(ta.value,S.several,S.can);
  /* the foot has a line above it only while the rest is longer than the window */
  const body=q('.tm-body'),edge=()=>d.classList.toggle('long',body.scrollHeight>body.clientHeight+1);new ResizeObserver(edge).observe(body);
  /* what Nova looks up: whether the project can have copies, what the agents' own settings say, and the free memory */
  const look=(f,done)=>f().then(done).then(()=>{if(d.isConnected)paint();});
  const mem=()=>look(memFree,m=>{S.mem=m;});
  /* what Nova AI filled in is read before it starts: the field is as high as all of its text */
  const tall=()=>{if(!fill)return;ta.style.height='auto';ta.style.height=ta.scrollHeight+2+'px';edge();};
  ta.value=goal;go.textContent='Start in '+baseName(cwd);ta.oninput=()=>{ok();tall();};paint();
  const done=()=>{dialogOpen=false;document.removeEventListener('keydown',key,true);for(const e of [scrim,d])e.classList.remove('on');setTimeout(()=>{scrim.remove();d.remove();},220);};
  /* a team with several builders is being started. The window stays until it runs, so a refusal loses nothing; Cancel and Esc
     stop the start and leave the window as it is, once what is under way has ended. Until then a second one closes it (off) */
  let busy=false,off=false;const no=q('[data-a=no]'),hold=on=>{busy=body.inert=on;off=false;go.disabled=on;go.textContent=(on?'Starting in ':'Start in ')+baseName(cwd);no.textContent='Cancel';if(on)no.focus({preventScroll:true});else ok();};
  const stop=()=>{if(off)done();else if(ttStartOff()){off=true;go.textContent='Stopping the start';no.textContent='Close';}};
  /* keys: app.dialog */
  const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(busy)stop();else done();}
    else if(e.key==='Tab'){const f=[...d.querySelectorAll('button:not(:disabled),textarea,input')].filter(x=>x.offsetParent&&!x.closest('[inert]')),i=f.indexOf(document.activeElement);e.preventDefault();f[(i+(e.shiftKey?-1:1)+f.length)%f.length].focus();}};
  d.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const {k,v,t,a}=b.dataset;
    /* the second half of a double click on Cancel is no Close */
    if(busy){if(a==='no'&&e.detail<2)stop();return;}
    if(k){if(TM_KEYS.includes(k))S.who[k]=v;else if(k==='custom')S.custom=!!v;else if(k==='rounds')S.rounds=+v;else S.lim={...S.lim,[k]:+v};paint();}
    /* the switches are the user's yes: to agents that the team opens, and to agents that do not ask */
    else if(t==='free'?freeTakes(e):t&&(e.isTrusted||!IN_TAURI)){S[t]=!S[t];paint();if(t==='several'&&S[t])mem();}
    else if(a==='no')done();
    /* the user did not open it when Nova AI did, so a click that was on its way to something else does not start it */
    else if(a==='go'&&(e.isTrusted||!IN_TAURI)&&!(fill&&Date.now()-t0<TT_TWICE)){
      if(!TMR.mayStart(ta.value,S.several,S.can))return;const g=ta.value.trim(),s=now(),{git,...who}=s.who,{free,custom,lim,rounds}=S;
      store.set(TEAM_KEY,TMR.toKeep(S));const c=keep(ck,TM_CHECKS);
      /* a refusal says why in a toast, and the goal is still here. A team of three opens at once, so there is nothing to cancel */
      if(!s.several){hold(true);no.disabled=true;const T=await teamStart(cwd,g,who,rounds,c).catch(e=>{log.warn('agents','team could not start',{kind:e?.name||'error'});return null;});hold(false);no.disabled=false;if(T){done();then?.();}else go.focus({preventScroll:true});return;}
      const setup=keep(su,TM_SETUPS);hold(true);
      /* git: not before Codex's setting is known; the engine looks for itself then. null: it says why in a toast */
      const T=await teamStart(cwd,g,S.own?{...who,git}:who,0,c,null,{lim:TMR.sizes(custom,lim).lim,free,setup}).catch(e=>{log.warn('agents','team could not start',{kind:e?.name||'error'});toast('The team did not start. '+ttSay(e),5000);return null;});
      if(!d.classList.contains('on')&&!T)return;hold(false);if(T){done();then?.();}else go.focus({preventScroll:true});}});
  scrim.onclick=()=>{if(!busy)done();};surface.append(scrim,d);requestAnimationFrame(()=>{scrim.classList.add('on');d.classList.add('on');(goal&&!go.disabled&&!fill?go:ta).focus({preventScroll:true});
    /* the team's size shows too where there is room, but never for the first lines of the goal */
    if(fill){tall();q('.tm-more').scrollIntoView({block:'nearest'});if(ta.getBoundingClientRect().top<body.getBoundingClientRect().top)body.scrollTop=0;}});
  document.addEventListener('keydown',key,true);
  mem();look(()=>teamCan(cwd),r=>{S.can=r;});look(()=>teamOwn(cwd),r=>{S.own=r;});if(on.some(a=>a.id==='codex'))look(teamGuard,r=>{S.guard=r;});}

/* ---- the work ---- */
/* kept: a team from before Nova closed goes on (teamResume). several: the user allowed several builders, so the other engine
   takes it (part 3241): {lim, free, setup} */
async function teamStart(cwd,goal,who,max,check='',kept=null,several=null){
  if(TEAM||TT)return null;
  /* it would take the place of the kept one (teamClear) */
  if(!kept&&REAL&&teamKept()){toast('A team from before still waits. Decide first whether it goes on.',6000);return null;}
  if(several)return ttStart({cwd,goal,who,check,...several});
  /* all three must be there before the first window opens */
  if(REAL&&TM_KEYS.some(k=>!aiHere(who[k])))await aiLook();
  const no=REAL&&TM_KEYS.find(k=>!aiHere(who[k]));
  if(no){toast(aiOf(who[no]).n+' is not on this PC, so the team did not start. Install it in Settings > Agents.',5000);return null;}
  if(TEAM||TT)return null;
  if(REAL&&!await teamHold()){toast('A team of three is at work in another Nova window. One team at a time.',6000);return null;}
  if(TEAM||TT){if(!TEAM)teamFree();return null;}
  const T=TEAM={cwd,goal,who,max,st:'run',mode:'open',t:{},next:{},turn:'manager',rd:0,plan:[],cur:-1,msg:null,task:null,review:null,ship:null,look:'',sees:'',quiet:0,rect:null,el:null,sig:'',check,fails:0,again:0,nudged:0,gaveAt:0,sids:{},brief:{},/* the builder's question that waits for the orchestrator */q:null,asks:0};
  if(kept)teamTake(T,kept);else{T.next.manager='The goal, from the user:\n\n'+goal;T.work={k:'manager',text:T.next.manager};}
  teamFrame();teamFit();
  if(!await teamOpen('manager')){if(TEAM===T){if(kept)teamUngroup(true);else teamClose();}return null;}
  log.info('agents','team started',{manager:who.manager,builder:who.builder,reviewer:who.reviewer,rounds:max});
  T.timer=setInterval(teamTick,1000);layRefitSoon();teamRaise();teamPaint();if(kept){if(T.turn!=='manager')teamOpen(T.turn);}else if(!IN_TAURI)teamDemo(T);return T;}
/* starts a member's window, in its place in the group. One that cannot start stops nothing: the team waits, its work is
   kept, and Continue tries again */
async function teamOpen(k){
  const T=TEAM;if(T.t[k]||T.opening)return T.t[k]||null;T.opening=k;
  const r=teamRect(),[x,y,w,h]=teamBoxes(r)[k==='manager'?'manager':'member'];
  const t=await aiOpen(T.who[k],T.cwd,{role:k,x:r.x+x,y:r.y+y,w,h,sid:T.sids[k]}).catch(()=>null);T.opening='';
  if(TEAM!==T||teamOver()){if(t)closeTile(t);return null;}
  if(!t){
    if(k==='manager')toast(aiOf(T.who[k]).n+' could not be started, so the team did not start.',5000);
    else{T.st='cant';T.haltAt=Date.now();T.go=()=>{teamOpen(k);};log.warn('agents','a team member could not start',{role:k});teamPaint();tmNote(T.t.manager,'the team needs you');}
    return null;}
  T.t[k]=t;t.tm=k;t.el.classList.add('tm');tmBadge(t,TM_ROLE[k][0]);
  /* a new session knows nothing of before: what it is told first says so (teamGive) */
  if(!T.sids[k]&&T.kept)T.brief[k]=true;delete T.sids[k];
  t.el.addEventListener('keydown',()=>{t.tmKeyAt=Date.now();},true);
  t.el.addEventListener('focusout',()=>setTimeout(teamLookEnd));
  teamShow();teamPaint();teamRaise();renderStrip();teamGive(k);return t;}

/* ---- the tasks: st next, now, done, or left (the goal was met without it); n: problems the last review found, -1
   before one; tries: how many times it went to the builder ---- */
const tmTask=title=>({title,st:'next',n:-1,tries:0}),tmDone=()=>TEAM.plan.filter(p=>p.st==='done').length;
const tmTitle=v=>String(v||'').replace(/\s+/g,' ').trim().slice(0,120);
/* the orchestrator's plan, or a new one: a task that is still in it keeps how far it is */
function teamPlan(list){
  const T=TEAM,old=T.plan,was=old[T.cur],used=new Set();
  const same=title=>old.find(p=>!used.has(p)&&p.title===title);
  T.plan=list.map((title,i)=>{let p=same(title);
    /* the same place under a new name: the task was only renamed */
    if(!p&&old[i]&&!used.has(old[i])&&!list.includes(old[i].title)){p=old[i];p.title=title;}
    if(p)used.add(p);return p||tmTask(title);});
  T.cur=T.plan.indexOf(was);T.planned=true;}
/* the task a give_task is about: its number in the plan, else its title, else a new one at the end */
function teamTask(number,title){
  const T=TEAM;let i=number>0&&number<=T.plan.length?number-1:T.plan.findIndex(p=>p.title===title);
  if(i<0)i=T.plan.push(tmTask(title))-1;
  const was=T.plan[T.cur];if(was&&T.cur!==i&&was.st==='now')was.st='done';
  T.cur=i;Object.assign(T.plan[i],{st:'now',n:-1});T.plan[i].tries++;}
/* hands a member its work, if its call waits and the team goes on */
function teamGive(k){
  const T=TEAM,t=T?.t[k];if(!t?.tmHold||T.st!=='run'||T.next[k]==null)return;
  const x=T.next[k];T.next[k]=null;T.turn=k;T.quiet=0;T.nudged=0;T.gaveAt=Date.now();
  const b=T.brief[k]&&k==='manager'?teamBrief()+'\n\n':'';delete T.brief[k];tmSay(t,b+x);teamPaint();}
/* work for k: whose turn it is, and the line on the bar */
function teamPass(from,k,text,line){const T=TEAM;T.work={k,text};T.next[from]=null;T.next[k]=text;T.turn=k;T.quiet=0;T.msg={from,to:k,line};
  /* the look back ends with the handover, unless the user has the keys in that window (teamLookEnd) */
  if(T.look){T.lookOut=true;teamLookEnd();}
  /* a new task gets a reviewer that starts new; while a task goes back and forth it is the same one */
  if(k==='reviewer'){const p=T.plan[T.cur];if(T.t[k]&&T.revOf!==p)teamDrop(k);T.revOf=p;}
  if(T.t[k]){teamGive(k);teamWake(k);}else teamOpen(k);teamPaint();}
/* a member's window closes and the team goes on: the next one starts new */
function teamDrop(k){const T=TEAM,t=T.t[k];delete T.t[k];if(T.rest)T.rest[k]=false;if(T.look===k)T.look='';t.tm=null;t.tmHold=null;tmStill(t);t.el.classList.remove('tm');closeTile(t);}
/* a member that stopped when the goal was met is told to take its work again (T.rest) */
function teamWake(k){const T=TEAM,t=T.t[k];if(!T.rest?.[k])return;T.rest[k]=false;if(!t||t.tmHold)return;tmType(t,'There is new work for the team. Call the nova tool get_work.');}
/* a line and Enter for a member. Never into its program's own first prompt (tmPrompted), where Enter takes the marked choice and
   Claude's is "No, exit": it waits until that is gone. TM_ENTER: an Enter that comes within 120 ms after fast text is part of a
   paste for Codex, a new line and no Enter, and a busy PC brings the two closer together */
const /* ms */TM_ENTER=400;
function tmType(t,x){
  /* what the user sent there before is not what the program goes on with now (ttNextCall, part 3241) */
  t.tmSentAt=0;
  if(t.tmLine!=null){t.tmLine=x;return;}
  if(tmPrompted(t)){tmLater(t,x);return;}
  t.sess?.write(x);setTimeout(()=>{if(tmPrompted(t))tmLater(t,x);else t.sess?.write('\r');},TM_ENTER);}
/* the line that waits for window t, the newest one only. Given up when the team is over, the window is gone or it called. While a
   team with several builders is paused it waits on */
function tmLater(t,x){
  if(t.tmLine!=null)return;t.tmLine=x;
  setTimeout(()=>{const x=t.tmLine;t.tmLine=null;if(t.tm&&!teamOver()&&!t.tmHold&&tmLive(t)){if(TT?.paused&&ttOf(t))tmLater(t,x);else tmType(t,x);}},1000);}
/* the goal was met and the user asked the orchestrator for more: the same team goes on, with a round count of its own */
function teamMore(goal){
  const T=TEAM;Object.assign(T,{st:'run',rd:0,plan:[],cur:-1,planned:false,more:true,review:null,ship:null,sum:'',report:null,quiet:0,q:null,asks:0,rest:{builder:true,reviewer:true}});if(goal)T.goal=goal;
  clearInterval(T.timer);T.timer=setInterval(teamTick,1000);log.info('agents','team goes on after its goal');}
function tmMember(t,tool,x){
  const T=TEAM,k=t.tm,n=v=>clamp(0,v|0,999),text=v=>String(v||'').trim();
  if(T?.st==='met'&&T.t[k]===t&&k==='manager'){
    if(tool==='give_task'&&text(x.task)||tool==='set_plan'&&tmList(x.tasks).length)teamMore(text(x.goal));
    else if(tool==='ship'){teamShip(t,text(x.message));return;}
    else{tmSay(t,'The goal is met. When the user asks you for more in this window, call set_plan or give_task and the team goes on.');return;}}
  if(!T||T.t[k]!==t||teamOver()){tmSay(t,T?.st==='met'?'The goal is met. Stop here. Nova calls you when there is more.':'This team was stopped. Stop here. For more work the user starts a new team: right-click the project, Start a team.');return;}
  /* an orchestrator that asks for work while a question waits gets the question again */
  if(tool==='get_work'){if(k==='manager'&&T.q&&T.turn===k&&T.next.manager==null)T.next.manager=T.q.say;teamGive(k);teamPaint();return;}
  if(k==='manager'&&T.turn!==k&&(tool==='give_task'||tool==='goal_met'||tool==='ship')){tmSay(t,TM_ROLE[T.turn][0]+' is still at work. Call get_work to wait for the review.',true);return;}
  /* ask_manager: a window opened before the rename still calls it so */
  if((tool==='ask_orchestrator'||tool==='ask_manager')&&k==='builder'&&T.turn===k&&T.task&&!T.handing){teamQuestion(t,text(x.question));return;}
  if(tool==='answer_builder'&&k==='manager'){teamAnswer(t,text(x.answer));return;}
  if(T.q&&k==='manager'&&(tool==='ship'||tool==='goal_met')){tmSay(t,'The builder waits for your answer. Call answer_builder first.',true);return;}
  if(tool==='set_plan'&&k==='manager'){
    const l=tmList(x.tasks);if(!l.length){tmSay(t,'The plan has no tasks.',true);return;}
    T.next.manager=null;T.quiet=0;teamPlan(l);log.info('agents','team plan',{tasks:l.length});
    tmSay(t,'The user sees the plan. Go on with give_task.');teamPaint();return;}
  if(tool==='ship'&&k==='manager'){teamShip(t,text(x.message));return;}
  if(tool==='give_task'&&k==='manager'){
    if(!text(x.task)){tmSay(t,'The task is empty.',true);return;}
    if(T.more&&!T.rd&&text(x.goal))T.goal=text(x.goal);
    T.next.manager=null;T.task={title:tmTitle(x.title)||'Next task',task:text(x.task)};
    const go=()=>{T.rd++;T.review=null;T.q=null;T.asks=0;const was=T.plan[T.cur];teamTask(n(x.number),T.task.title);T.fails=0;if(T.plan[T.cur]!==was)T.again=0;teamPass('manager','builder',T.task.title+'\n\n'+T.task.task,T.task.title);};
    const at=T.plan[n(x.number)-1]||T.plan.find(p=>p.title===T.task.title);
    /* Nova's own count (teamHandIn, the review) beside the orchestrator's */
    if(n(x.same_problem)>=TM_STUCK||T.again>=TM_STUCK&&at&&at===T.plan[T.cur])teamAsk('stuck',()=>{T.again=0;go();});else if(T.max&&T.rd>=T.max)teamAsk('limit',()=>{T.max=0;go();});else go();
    return;}
  if(tool==='goal_met'&&k==='manager'){
    for(const p of T.plan)p.st=p.st==='now'?'done':p.st==='next'?'left':p.st;
    T.st='met';teamForget();teamDone(T);T.sum=text(x.summary);T.msg={from:'manager',line:T.sum||'The goal is met'};T.look='';
    tmSay(t,'The user sees your summary. Stop here. The team stays: when the user asks you for more in this window, agree on it with them and call set_plan or give_task.');teamEnd('The goal is met. Stop here.');log.info('agents','team goal met',{rounds:T.rd});
    teamPaint();tmNote(t,'the team reached its goal');return;}
  if(tool==='finish_work'&&k==='builder'&&T.turn===k&&T.task){
    if(T.handing){tmSay(t,'Nova is still looking at your work.',true);return;}
    teamHandIn(text(x.result));return;}
  if(tool==='finish_work'&&k==='reviewer'&&T.report!=null){
    const p=n(x.problems),r=T.report;T.report=null;T.review={n:p,text:text(x.result),title:T.task.title};
    /* the same problem again: the reviewer says so, or the fix changed nothing */
    T.again=p&&(n(x.still)||T.same)?T.again+1:0;if(T.plan[T.cur])T.plan[T.cur].n=p;
    teamPass('reviewer','manager',`The builder's report:\n${r}\n\nThe review (${p} ${p===1?'problem':'problems'}):\n${text(x.result)}`,p?p+(p===1?' problem':' problems')+' in '+T.task.title:'Nothing to fix in '+T.task.title);return;}
  tmSay(t,'It is not your turn for that. Call get_work.',true);}
/* the builder asks the orchestrator about its task, and its call waits for the answer. The orchestrator's own call (give_task) waits
   for the review: it returns with the question, and answer_builder waits for the review in its place */
function teamQuestion(t,q){
  const T=TEAM;if(!q){tmSay(t,'The question is empty.',true);return;}
  if(T.asks>=TM_ASKS){tmSay(t,'You asked '+TM_ASKS+' times about this task. Do it with what you know, and say in finish_work what is still open.',true);return;}
  T.asks++;T.q={text:q,say:'The builder has a question about its task ('+T.task.title+') and waits for you:\n\n'+q+'\n\nAnswer with answer_builder. If only the user can say, ask the user here first. If the task itself has to change, call give_task with the whole new task instead.'};
  log.info('agents','the builder asks the orchestrator',{n:T.asks});
  teamPass('builder','manager',T.q.say,'a question about '+T.task.title);}
function teamAnswer(t,a){
  const T=TEAM,q=T.q;if(!q){tmSay(t,'The builder asked nothing.',true);return;}if(!a){tmSay(t,'The answer is empty.',true);return;}
  T.q=null;const s='The orchestrator answers:\n\n'+a+'\n\nGo on with your task, then call finish_work.',whole=T.task.title+'\n\n'+T.task.task+'\n\nYou asked the orchestrator:\n'+q.text+'\n\n'+s;
  /* a window that starts new (Nova was closed) knows nothing of its task */
  const had=!!T.t.builder;teamPass('manager','builder',had?s:whole,'the answer');if(TEAM===T)T.work={k:'builder',text:whole};}
/* the builder hands in: the project's check first (T.check, the user's own command), then the review. What fails goes
   back to the builder, and after 3 in a row the user decides */
async function teamHandIn(result){
  const T=TEAM,p=T.plan[T.cur],mine=()=>TEAM===T&&!teamOver()&&T.turn==='builder'&&T.plan[T.cur]===p;let note='';T.handing=true;
  try{
    if(T.check){
      T.checking=true;teamPaint();let ok=false,out='';const t0=performance.now();
      try{const r=await shipGit.exec(T.cwd,T.check,600000);ok=r.code===0;out=r.out||'';if(!ok&&r.code==null)out+='\nIt did not end in 10 minutes.';}catch(e){out=e?.message??String(e);}
      T.checking=false;if(!mine())return;
      log.info('agents','team check',{ok,seconds:Math.round((performance.now()-t0)/1000),fails:ok?0:T.fails+1});
      if(!ok){
        T.fails++;T.msg={from:'builder',line:'The check failed'};
        const back=()=>{T.next.builder='Nova ran the check of this project ('+T.check+') on your work, and it failed. Fix that and hand in again. The end of its output:\n\n'+tailOf(out,80).slice(-8000);T.work={k:'builder',text:T.task.title+'\n\n'+T.task.task+'\n\n'+T.next.builder};T.handing=false;teamGive('builder');teamPaint();};
        if(T.fails>=TM_STUCK)teamAsk('check',()=>{T.fails=0;back();});else back();
        return;}
      T.fails=0;note='\n\nNova ran the check of this project ('+T.check+') on it, and it passed.';}
    /* a fix that changed no file is no fix */
    const r=REAL&&repoFor(T.cwd);let mark='';
    if(r){await refreshFor(T.cwd).catch(()=>{});if(!mine())return;const s=[...r.chg].map(([k,o])=>k+o.st+(o.mtime||'')).sort().join('|');let h=5381;for(let i=0;i<s.length;i++)h=h*33+s.charCodeAt(i)>>>0;mark=s.length+'.'+h;}
    T.same=!!r&&p?.tries>1&&mark===T.mark;T.mark=mark;T.report=result;
    const again=T.revOf===p&&!!T.t.reviewer;
    teamPass('builder','reviewer',`Check this task.\n\nThe user's goal:\n${T.goal}\n\nThe task:\n${T.task.title}\n${T.task.task}\n\nWhat the builder says it did:\n${T.report}${note}${again?'\n\nYou reviewed this task before. Look at every problem you found then, and say in "still" how many of them are still there.':''}`,'Ready for review: '+T.task.title);
  }finally{T.handing=T.checking=false;if(TEAM===T)teamPaint();}}
const tmList=v=>Array.isArray(v)?v.map(tmTitle).filter(Boolean).slice(0,30):[];

/* ---- commit and push: only the orchestrator asks for it, only the user's own click does it, and Nova does the work the way
   Settings > Pushing says (part 490; never a force push). T.ship: {st: ask or run, top, branch, files, msg} ---- */
async function teamShip(t,msg){
  const T=TEAM,no=x=>tmSay(t,x,true);
  if(!msg)return no('The commit message is empty.');
  if(T.ship)return no('Nova already has a push of yours.');
  if(!T.rd)return no('Nothing was built and reviewed yet.');
  if(T.review?.n)return no('The last review found problems. Give the builder a task to fix them first.');
  teamShipAsk(T,t,msg,()=>{if(T.look){T.lookOut=true;teamLookEnd();}},teamPaint);}
/* the same for a team with several builders (part 3241). T: the team, t: the orchestrator's window */
async function teamShipAsk(T,t,msg,first,paint){
  const no=x=>tmSay(t,x,true),r=repoFor(T.cwd);if(!r)return no('This project has no git repository that Nova knows, so there is nothing to push to. Tell the user in goal_met.');
  const S=T.ship={st:'wait',top:r.top,msg,n:t.tmHold?.n};await refreshFor(r.top).catch(()=>{});
  if((TEAM||TT)!==T||T.ship!==S)return;
  const files=repoChanges(r).map(c=>c.path);
  if(!files.length&&!r.ahead){T.ship=null;return no('There is nothing to commit or push.');}
  if(shipOf(r.top).st==='running'){T.ship=null;return no('A push of this project is running already. Try again later.');}
  first();
  Object.assign(S,{st:'ask',at:Date.now(),files,branch:convFor(r.top)?.br.join(' and ')||r.branch||'main'});
  log.info('agents','team asks to push',{files:files.length});paint();tmNote(t,'the team wants to push');}
function teamPush(yes){return teamPushOf(TEAM,TEAM?.t.manager,yes,teamPaint);}
/* t: the orchestrator's window, or none when it is gone meanwhile */
async function teamPushOf(T,t,yes,paint){
  const S=T?.ship,say=(...x)=>{if(t)tmSay(t,...x);};if(S?.st!=='ask')return;
  if(!yes){T.ship=null;log.info('agents','team push refused');say('The user said not now. Nothing was committed or pushed. Do not ask again unless the user does.');paint();return;}
  S.st='run';paint();const s=shipOf(S.top);let ok=false;
  if(s.st!=='running'){s.msg=S.msg;ok=await shipRun(S.top).catch(()=>false);}
  const bad=s.steps[s.i];log.info('agents','team push',{ok});
  if(T.ship===S)T.ship=null;T.pushed={ok,to:S.branch};
  say(ok?'Committed and pushed ('+S.branch+').':'It was not pushed. This step failed: '+(bad?.t||'start')+'\n'+(bad?.out||'')+(T.agents?'\nTell the user.':'\nGive the builder a task if the project has to change, or tell the user.'),!ok);
  if((TEAM||TT)===T)paint();}
/* why the team stopped until the user decides, or '' */
const teamHalt=T=>({check:`The check failed ${TM_STUCK} times. Continue, or stop and look.`,cant:TM_ROLE[T.turn][0]+' could not be started. Continue tries again.',
  stuck:`The same problem came back ${TM_STUCK} times. Continue, or stop and look.`,limit:T.max+' rounds are over and there is more to do. Continue until done?'})[T.st]||'';
/* what the team itself asks the user, for the race (drWaits): its question about a push, or why it stopped */
const teamAsks=()=>{const T=TEAM,S=T?.ship;if(!T)return null;if(S?.st==='ask')return{at:S.at,title:'Commit and push?'};const title=teamHalt(T);return title?{at:T.haltAt,title}:null;};
/* the team waits for the user: what Continue does */
function teamAsk(st,go){TEAM.st=st;TEAM.haltAt=Date.now();TEAM.go=go;teamPaint();tmNote(TEAM.t.manager,'the team needs you');}
function teamPause(){if(TEAM?.st==='run'){TEAM.st='paused';log.info('agents','team paused');teamPaint();}}
function teamGo(){
  const T=TEAM;if(!T)return;const go=T.go;T.go=null;
  if(T.st!=='run'){if(teamOver())return;T.st='run';log.info('agents','team goes on');go?.();teamGive(T.turn);teamPaint();return;}
  /* the member whose turn it is stopped before it finished: told to go on, in its own window, by the user's click */
  if(teamNeeds()==='quiet'){T.quiet=0;T.nudged=0;T.gaveAt=Date.now();tmType(T.t[T.turn],'Go on with your work, then call the nova tool again.');teamPaint();}}
function teamEnd(word){if(TEAM.ship?.st!=='run')TEAM.ship=null;for(const k of TM_KEYS){const t=TEAM.t[k];if(t?.tmHold)tmSay(t,word);TEAM.next[k]=null;}clearInterval(TEAM.timer);}
/* Stop: the one at work is interrupted (Esc), the others are told */
function teamStop(){
  const T=TEAM;if(!T||teamOver())return;const t=T.t[T.turn],busy=t&&!t.tmHold&&tmLive(t);
  T.st='stopped';T.msg=null;teamEnd('The user stopped the team. Stop here.');teamForget();teamDone(T);if(busy&&!tmPrompted(t))t.sess?.write('\x1b');log.info('agents','team stopped',{rounds:T.rd});teamPaint();}
/* what the team needs from the user: ship (a yes to a push), or for the member at work ask (its own question), look (it never called: a sign-in or another
   screen of its own is up, so nothing is typed into it), quiet (it stopped before it finished) or '' */
function teamNeeds(){
  const T=TEAM;if(T?.ship?.st==='ask')return 'ship';if(!T||T.st!=='run')return '';const t=T.t[T.turn];if(!t)return '';
  if(tmAsking(t))return 'ask';
  return T.quiet<(t.ai==='open'?90:15)?'':t.tmMet?'quiet':'look';}
/* a team's window is at rest; its own hook said that its turn ended, after since; the user has its keys, or had them in the
   last minute (both kinds of team). next: it has a next goal that it did not read (ttNextGoal), and its turn can have ended long
   ago or with a question. Claude's note that it is idle comes a minute after a turn, also after one that the user stopped, so it
   says nothing about a member at work */
const tmRests=t=>t.state!=='busy'&&!(t.kind==='agent'&&t.ag?.st==='working')&&t.aiSt!=='working';
function tmStopped(t,since,next){const h=t.kind==='agent'?CK.hooks.get(t.aid):{event:t.aiEv,ts:t.aiTs};return(h?.event==='Stop'||!!next&&h?.event==='Notification'&&h.kind==='idle')&&h.ts>since&&((t.ag?.st||t.aiSt)==='done'||!!next&&tmAsking(t)&&!tmMenu(t));}
const tmKeys=t=>Date.now()-(t.tmKeyAt||0)<60000||document.hasFocus()&&t.el.contains(document.activeElement);
/* once a second while a team works: a member at rest that holds no call has stopped (a usage limit, Esc, an error). A
   call that waits is not a stop: Claude shows its turn as done while a long call goes on behind it */
function teamTick(){
  const T=TEAM;if(!T||T.st!=='run')return;const t=T.t[T.turn];
  const rest=t&&!t.tmHold&&!T.checking&&tmRests(t);
  T.quiet=rest?T.quiet+1:0;teamNudge();teamPaint();}
/* a member that ended its turn without handing in is told to, at most twice for one piece of work. Only when its own hook
   said that the turn ended (an unknown screen may be a question, and typing there could answer it), and never while the
   user has that window's keys or used them in the last minute */
function teamNudge(){
  const T=TEAM,t=T.t[T.turn];if(!t||T.nudged>=2||teamNeeds()!=='quiet')return;
  if(!tmStopped(t,T.gaveAt)||tmKeys(t))return;
  T.nudged++;T.quiet=0;T.gaveAt=Date.now();log.info('agents','team member reminded',{role:T.turn,n:T.nudged});
  tmType(t,T.turn==='builder'&&T.next.builder!=null?'The orchestrator answered you. Call the nova tool get_work.':T.turn==='manager'&&T.q?'Your turn ended, but the builder waits for your answer. Call answer_builder.':T.turn==='manager'?'Your turn ended, but the team waits for you. Go on: call give_task for the next task, or goal_met if the whole goal is met.':'Your turn ended without handing in. If your work is done, call the nova tool finish_work now. If not, go on with it.');}
/* the program gave up on its call: a push that waited for the user is off */
function tmMemberOff(t){if(TEAM?.t.manager===t&&TEAM.ship?.st!=='run')TEAM.ship=null;teamPaint();}
function tmMemberGone(t){
  const T=TEAM,k=t.tm;t.tm=null;t.el.classList.remove('tm','tm-act','tm-rest','tm-need');if(!T||T.t[k]!==t)return;
  delete T.t[k];if(!teamOver()){T.st='stopped';teamEnd('The team was stopped. Stop here.');}teamUngroup();}
/* the group goes, its windows stay on the board as ordinary ones */
function teamUngroup(closing){
  const T=TEAM;if(!T)return;clearInterval(T.timer);clearTimeout(T.dt);if(T.mode!=='open')teamMode('open');
  /* the hidden ones come back, a step beside the one that shows */
  if(!closing){let n=0;T.swap=true;for(const t of Object.values(T.t)){tmStill(t);if(!t.mz)continue;n++;t.x+=28*n;t.y+=28*n;restore(t,true);place(t);}T.swap=false;}
  TEAM=null;teamFree();T.el?.remove();
  for(const t of Object.values(T.t)){t.tm=null;t.el.classList.remove('tm','tm-act','tm-rest','tm-need');}
  renderStrip();drawLinks();layRefitSoon();drNeed();}
function teamClose(){
  const T=TEAM;if(!T)return;teamForget();if(!teamOver()){T.st='stopped';teamEnd('The user closed the team. Stop here.');}
  const ts=Object.values(T.t);teamUngroup(true);for(const t of ts)closeTile(t);}
async function teamAskClose(){
  if(!TEAM)return;const T=TEAM;
  if(!teamOver()){const r=await askChoice('Close the team?',TM_ROLE[T.turn][0]+' is still at work. This closes the windows of all three. Files already changed stay as they are.',[['cancel','Keep it'],['close','Close team',true]]);if(r!=='close'||TEAM!==T)return;}
  teamClose();}
/* one member's window: the team cannot go on without it */
async function teamCloseOne(t){
  const T=TEAM;if(!T)return;
  if(!teamOver()){const r=await askChoice('Close the '+TM_ROLE[t.tm][0].toLowerCase()+'?','The team stops. The other windows stay open.',[['cancel','Keep it'],['close','Close and stop',true]]);if(r!=='close'||TEAM!==T)return;teamStop();}
  closeTile(t);}

/* ---- a team goes on after Nova was closed: what it needs is kept in Nova's own settings while it works, and forgotten
   when the goal is met or the user stops or closes it. Nothing starts again without the user's yes. This is v 1; a team with
   several builders keeps v 2 under the same key (part 3242), so only one can wait to go on ---- */
const TM_KEPT='canvas-terminal-team-kept',teamForget=()=>{clearTimeout(teamSave.t);if(store.get(TM_KEPT)?.v!==2)store.set(TM_KEPT,null);teamFree();};
/* the team of three is at work in this Nova, so another Nova window, which has the same settings, does not offer it (ttHold,
   part 3242). It has no folders, so one name does for all, and no answer stops nothing */
const TM_THREE='three',teamHold=()=>desktop.nova.teamHold(TM_THREE).catch(()=>true),teamFree=()=>{if(REAL)ttFree(TM_THREE);};
/* the teams that are over, newest first, for the list of recent sessions (part 430). A team that goes on after its goal, or is put into
   the project after its stop, is written over */
const TM_PAST='canvas-terminal-teams-past',teamPast=()=>{const l=store.get(TM_PAST);return(Array.isArray(l)?l:[]).filter(x=>x&&typeof x.cwd==='string'&&typeof x.goal==='string');};
function teamDone(T){
  if(!REAL||T.st!=='met'&&T.st!=='stopped')return;const lead=T.agents?.[0],l=T.tasks||T.plan,t=T.t?.manager,sid=lead?ttSid(lead):t?.tmMet?t.sid:T.sids.manager,key=T.id||'three'+(T.no||=Date.now());
  store.set(TM_PAST,[{key,cwd:T.cwd,goal:T.goal.slice(0,300),ai:T.who.orchestrator||T.who.manager,sid:SESSION_ID.test(sid||'')?sid:'',at:Date.now(),st:T.st,done:l.filter(p=>p.st==='done').length,all:l.length},...teamPast().filter(x=>x.key!==key)].slice(0,12));}
const teamKept=()=>{const r=store.get(TM_KEPT);if(r?.v===2)return ttKept();return r?.v===1&&r.cwd&&r.goal&&r.work&&TM_ROLE[r.work.k]&&TM_KEYS.every(k=>aiOf(r.who?.[k]))&&Array.isArray(r.plan)?r:null;};
function teamSave(){clearTimeout(teamSave.t);teamSave.t=setTimeout(()=>{
  const T=TEAM;if(!T||!REAL||teamOver()||!T.work)return;const sids={...T.sids};
  for(const k of TM_KEYS){const t=T.t[k];if(t?.tmMet&&SESSION_ID.test(t.sid||''))sids[k]=t.sid;}
  store.set(TM_KEPT,{v:1,cwd:T.cwd,goal:T.goal,who:T.who,max:T.max,check:T.check,plan:T.plan,cur:T.cur,rd:T.rd,task:T.task,review:T.review,report:T.report??null,work:T.work,q:T.q,again:T.again,mark:T.mark,sids,rev:T.plan.indexOf(T.revOf)});},300);}
function teamTake(T,r){
  Object.assign(T,{kept:true,plan:r.plan,cur:r.cur,rd:r.rd,task:r.task,review:r.review,again:r.again||0,mark:r.mark,sids:{...r.sids},turn:r.work.k,work:r.work,q:r.q||null,revOf:r.plan[r.rev]});
  if(r.report!=null)T.report=r.report;T.next[r.work.k]=r.work.text;
  /* the next task gets a new reviewer anyway */
  if(r.work.k!=='reviewer'&&T.revOf!==T.plan[T.cur])delete T.sids.reviewer;}
/* what an orchestrator that starts new must know */
function teamBrief(){
  const T=TEAM;return 'This team was at work before, and Nova was restarted. The goal, from the user:\n'+T.goal+(T.plan.length?'\n\nThe plan so far:\n'+T.plan.map((p,i)=>`${i+1}. ${p.title} (${p.st==='done'?'done':p.st==='now'?'at work':'next'})`).join('\n'):'')+'\n\nGo on from here:';}
const teamResume=async()=>{const r=teamKept();if(r?.v===2){const why=await ttResume(r);if(why)toast('The team could not go on. '+why,8000);return why?null:TT;}return r?teamStart(r.cwd,r.goal,r.who,r.max||0,r.check||'',r):Promise.resolve(null);};
/* the question about the kept team: at the start of Nova; how: new, before another team starts, or asked, by Nova AI. One at a
   time: who asks meanwhile gets the same answer, or the next question when that one had nothing to show. shown: called when
   the question comes on the screen (teamAsked, part 757) */
async function teamOffer(how=''){
  while(teamOffer.on)if(await teamOffer.on.catch(()=>false)||!how)return;
  try{await(teamOffer.on=teamOfferOne('',how));}finally{teamOffer.on=null;}}
/* why: what stopped the try before. true: the user was asked */
async function teamOfferOne(why,how){
  const r=teamKept();if(!r||TEAM||TT)return;if(r.v===2)return ttOffer(r,why,how);
  if(!(await desktop.fs.exists(r.cwd).catch(()=>false))){teamForget();return;}
  if(!await teamHold()){if(how)toast(TT_ELSE+' One team at a time.',6000);return;}
  const off=()=>TEAM||TT||teamKept()?.v!==1,free=()=>{if(!TEAM)teamFree();};if(off()){free();return;}
  teamOffer.shown?.();const n=r.plan.filter(p=>p.st==='done').length,a=await askChoice('Go on with the team?',`A team was at work in ${baseName(r.cwd)} when Nova closed${r.plan.length?`, with ${n} of ${r.plan.length} tasks done`:''}.${how==='new'?' Nova can keep only one team, so decide about this one before you start another.':''}`,[...(how==='new'?[['cancel','Not now']]:[]),['no','Let it go'],['go','Go on',true]]);
  /* Esc keeps it for the next start */
  if(off())free();
  else if(a==='no'){teamForget();log.info('agents','kept team let go');}
  else if(a==='go'){log.info('agents','kept team goes on');teamResume().then(T=>{if(!T)free();});}else free();
  return true;}
/* only one team can be kept, so the user decides about that one before a new one starts. true: nothing is kept any more */
async function teamClear(){if(REAL&&teamKept())await teamOffer('new');return!TEAM&&!TT&&!(REAL&&teamKept());}
/* at the start of Nova: the kept team first, then the folders that earlier teams left */
async function teamBack(){try{await teamOffer();}catch(e){log.warn('agents','kept team could not be offered',{kind:e?.name||'error'});}ttSweep();}

/* ---- the group on the board ---- */
function teamFrame(){
  const T=TEAM,el=T.el=document.createElement('section');el.className='tmg';el.setAttribute('aria-label','Team in '+baseName(T.cwd));
  el.innerHTML=`<div class="tm-bar"><div class="lights"><button class="l-close" data-g="close" aria-label="Close the team" data-tip="Close the team">×</button><button class="l-min" data-g="min" aria-label="Minimize the team" data-tip="Minimize the team">−</button><button class="l-max" data-g="fill" aria-label="Fill the board with the team" data-tip="Fill the board with the team, again to restore">+</button></div><div class="tm-who">${TM_KEYS.map(k=>`<button data-g="show" data-k="${k}" style="--c:${aiOf(T.who[k]).c}">${aiSvg(aiOf(T.who[k]))}<span>${TM_ROLE[k][0]}</span></button>`).join('')}</div><span class="tm-num"></span><div class="tm-acts"></div></div><p class="tm-now" role="status"></p><div class="tm-plan" role="group" aria-label="Tasks" tabindex="0"><h4>Tasks</h4><ol></ol></div><div class="tm-read" tabindex="0"></div>`+RZ_DIRS.map(d=>`<div class="wrz" data-d="${d}" aria-hidden="true"></div>`).join('');
  el.addEventListener('click',e=>{const b=e.target.closest('[data-g]');if(!b)return;const g=b.dataset.g;
    if(g==='close')teamAskClose();else if(g==='min')teamMode('min');else if(g==='fill')teamMode(T.mode==='fill'?'open':'fill');else if(g==='fold')teamMode(T.mode==='fold'?'open':'fold');
    else if(g==='show')teamLook(b.dataset.k,true);
    else if(g==='push'||g==='nopush'){if(e.isTrusted||!IN_TAURI)teamPush(g==='push');}
    else if(g==='pause')teamPause();else if(g==='go'){if(e.isTrusted||!IN_TAURI)teamGo();}else if(g==='stop')teamStop();
    else if(g==='diff')openShip(T.cwd);
    else if(g==='ans'&&(e.isTrusted||!IN_TAURI)){const t=T.t[T.turn];ckTryAnswer(t,b.dataset.q,{opt:b.dataset.o});}});
  teamGrip(T,el);}
/* the frame of either kind on the board: it comes to the front, moves and is sized, and has its first place */
function teamGrip(T,el){
  el.addEventListener('pointerdown',()=>teamRaise(),true);
  /* moved by its bar, or by the bar of any of its windows (part 260); sized by any edge or corner */
  el.querySelector('.tm-bar').addEventListener('pointerdown',e=>{if(!e.target.closest('button'))teamDrag(e);});
  el.querySelector('.tm-bar').addEventListener('dblclick',e=>{if(!e.target.closest('button'))teamMode(T.mode==='fill'?'open':'fill');});
  for(const h of el.querySelectorAll('.wrz'))h.addEventListener('pointerdown',e=>teamDrag(e,h.dataset.d));
  board.appendChild(el);
  const W=board.clientWidth,H=boardH(),free=!tiles.some(t=>!t.mz&&!t.tm&&t.kind!=='watch'),k=store.get(TEAM_SIZE),kept=k?.w>0&&k?.h>0?k:null;
  const w=Math.round(Math.min(kept?.w||TM_W,W-24)),h=Math.round(Math.min(kept?.h||Math.max(400,H*.6),H-24));
  T.sized=!!kept;T.rect={x:Math.round((W-w)/2),y:free?Math.round(Math.max(12,(H-h)*.3)):12,w,h};
  TMG.stop.forEach(s=>s());Object.assign(TMG,{stop:[],fly:0,float:false,lay:null});layRefitSoon();}
/* the group as one window of the board: what a layout (parts 320 to 3221) moves, sizes and swaps, whichever kind of team it is.
   Its place is T.rect, its filling T.mode */
const TMG={wid:'team',kind:'team',stop:[],fly:0,float:false,lay:null,onFit(){teamFit();},
  get el(){return teamOn()?.el;},get mz(){return teamOn()?.mode==='min';},
  /* as a filled window's, its place for later */
  get saved(){const T=teamOn();return T?.mode==='fill'?T.rect:null;},set saved(r){const T=teamOn();if(r&&T)T.rect={x:r.x,y:r.y,w:r.w,h:r.h};}};
for(const k of ['x','y','w','h'])Object.defineProperty(TMG,k,{get:()=>teamOn()?.rect?.[k],set:v=>{const r=teamOn()?.rect;if(r)r[k]=v;}});
/* how wide a team opens (three columns of cards of about 300 px, with the lines between them), and the size the user gave the last one, which the next one opens with */
const TM_W=1030,TEAM_SIZE='canvas-terminal-team-size';
/* a team with several builders gets higher with its plan, until the user sizes it, and never higher than the board. In a layout
   it has the layout's size. Asked after a draw (ttNow), once a frame */
let teamGrowRaf=0,teamGrowStop=null,teamGrowTo=0;
function teamGrowSoon(){if(!teamGrowRaf)teamGrowRaf=requestAnimationFrame(()=>{teamGrowRaf=0;teamGrow();});}
const teamGrows=T=>!!T&&T===TT&&!!T.el&&!T.sized&&T.mode==='open'&&!(LAY.mode&&layIn(TMG))&&!T.el.classList.contains('lift');
function teamGrowEnd(){teamGrowStop?.();teamGrowStop=null;}
function teamGrow(){
  const T=TT;if(!teamGrows(T))return;
  /* mockups to pick from get all the height there is (part 3246); another open question or window stays as it is */
  const pick=!!T.ui.open&&ttPicks(T.list?.find(c=>c.id===T.ui.open));if(!pick&&(T.ui.open||ttAlone(T)))return;
  const m=T.el.querySelector('.tt-map'),more=pick?boardH():m.scrollHeight-m.clientHeight;
  /* something to click is under the map: at once, since a button that moves waits again (TT_TWICE) */
  const now=RM.matches||T.askH>0||pick;if(now&&teamGrowStop){const h=teamGrowTo;teamGrowEnd();T.rect.h=h;T.rect.y=Math.min(T.rect.y,Math.max(0,boardH()-12-h));teamFit();teamGrow();return;}
  const low=()=>boardH()-12,need=Math.min(low()-12,Math.round(T.rect.h+more));if(!(more>2&&need>(teamGrowStop?teamGrowTo:T.rect.h)+2))return;
  const put=h=>{T.rect.h=h;T.rect.y=Math.min(T.rect.y,Math.max(0,low()-h));teamFit();};
  teamGrowEnd();teamGrowTo=need;if(now){put(need);return;}
  teamGrowStop=spring(T.rect.h,need,0,{response:.42,damping:1},(v,done)=>{if(!teamGrows(T)){teamGrowEnd();return;}put(Math.round(v));if(done)teamGrowStop=null;});}
/* d: the edge or corner it is sized by ('' moves it); the opposite edges stay put. In a layout that is on it does what a window
   does there (parts 260 and 3221): where it is dropped decides, an edge sizes only it, and the layout stays */
function teamDrag(e,d=''){
  const T=teamOn();if(!T||e.button||T.mode==='fill')return;e.preventDefault();
  const on=e.currentTarget,x0=e.clientX,y0=e.clientY,r0={...teamRect()};let go=false,aim=null;try{on.setPointerCapture(e.pointerId);}catch{}
  const mv=ev=>{const dx=ev.clientX-x0,dy=ev.clientY-y0;if(!go&&Math.hypot(dx,dy)<4)return;
    if(!go){go=true;teamGrowEnd();TMG.stop.forEach(s=>s());TMG.stop=[];TMG.fly=0;T.el.classList.add('lift');
      const from={...T.rect};if(d)T.sized=true;else T.rect={...r0,h:T.mode==='fold'?T.rect.h:r0.h};
      if(LAY.mode&&LAY.now&&laySlot(TMG)){if(d)layOut(TMG);else{aim=layAim(TMG);addEventListener('keydown',esc,true);}}
      if(d)T.rect={...r0,h:T.mode==='fold'?from.h:r0.h};}
    const W=board.clientWidth,H=boardH(),low=Math.min(TM_LOW,H,r0.h);
    if(d){
      if(d.includes('e'))T.rect.w=clamp(640,r0.w+dx,Math.max(640,W-r0.x));
      if(d.includes('w')){T.rect.x=clamp(0,r0.x+dx,Math.max(0,r0.x+r0.w-640));T.rect.w=r0.x+r0.w-T.rect.x;}
      if(d[0]==='s')T.rect.h=clamp(low,r0.h+dy,Math.max(low,H-r0.y));
      if(d[0]==='n'){T.rect.y=clamp(0,r0.y+dy,Math.max(0,r0.y+r0.h-low));T.rect.h=r0.y+r0.h-T.rect.y;}
      rzLabel(T.rect,ev);}
    else{T.rect.x=clamp(0,r0.x+dx,Math.max(0,W-r0.w));T.rect.y=clamp(0,r0.y+dy,Math.max(0,H-(T.mode==='fold'?teamBar(T):r0.h)));}
    teamFit();if(aim){aim.at(ev);dim(T.el.classList.contains('aim'));}};
  /* its windows are beside the frame, not in it */
  const dim=on=>{for(const t of teamTiles(T))t.el.classList.toggle('aim',on);};
  /* keys: lay.cancel */
  const esc=ev=>{if(ev.key!=='Escape')return;ev.preventDefault();ev.stopImmediatePropagation();up({type:'pointercancel'});};
  const up=ev=>{removeEventListener('keydown',esc,true);T.el?.classList.remove('lift');if(aim)dim(false);if(d)rzLabel(null);
    if(d&&go&&T.mode!=='fold')store.set(TEAM_SIZE,{w:T.rect.w,h:T.rect.h});on.removeEventListener('pointermove',mv);on.removeEventListener('pointerup',up);on.removeEventListener('pointercancel',up);
    aim?.drop(ev.type!=='pointercancel');if(go)drawLinks();};
  on.addEventListener('pointermove',mv);on.addEventListener('pointerup',up);on.addEventListener('pointercancel',up);}
/* what shows of a folded group */
const teamBar=T=>T.agents?ttBar(T):TM_BAR;
/* where the group is now: the whole board, or its own place, which a layout sets (TMG) */
function teamRect(){
  const T=teamOn(),W=board.clientWidth,H=boardH();
  if(T.mode==='fill')return{x:8,y:8,w:W-16,h:H-16};
  let r=T.rect;
  /* Nova's window got smaller: the map and its list of questions stay inside the board, and have their size back later */
  if(T.agents&&T.mode!=='fold'){const w=Math.min(r.w,W),h=Math.min(r.h,H);r={x:clamp(0,r.x,W-w),y:clamp(0,r.y,H-h),w,h};}else if(T.agents)r={...r,x:clamp(0,r.x,Math.max(0,W-r.w)),w:Math.min(r.w,W)};
  return T.mode==='fold'?{...r,h:teamBar(T)}:r;}
/* ---- who shows: the orchestrator always, over the whole group until there are tasks; beside it the tasks and the member at
   work, or the review, the question about a push or the summary as text ---- */
const teamAlone=()=>!TEAM.plan.length&&TEAM.turn==='manager'&&!TEAM.look&&!TEAM.ship;
/* the demo's Claude asks a made-up question in every window: that holds no team up */
const tmAsking=t=>!!t&&(IN_TAURI&&t.ag?.st==='waiting'||t.aiSt==='waiting');
/* it asks with a menu or for a permission, which a line typed there could answer. A question in its last reply is none, nor is a step
   for the user */
const tmMenu=t=>tmAsking(t)&&(!t.ag?.ask||t.ag.ask.kind==='hook'||!!t.ag.ask.menu||CK.hooks.get(t.aid)?.kind==='permission');
/* window t shows its program's own first prompt, whether the user trusts the folder (AGP.trust): only the user answers it, in that
   window, and nothing is typed there. Read when it is asked for: before something is typed, and once a second in a team with
   several builders until the agent called for the first time (ttProgram). Not of a shell that ended: its last screen stays.
   tmPrompted: it did so in the last 3 seconds, as a window that is drawn again can be without it for a moment */
const tmTrust=t=>t.term&&t.state!=='dead'?AGP.trust(ckLines(t,40)):null;
const tmPrompted=t=>{if(tmTrust(t))t.tmFirstAt=Date.now();return t.tmFirstAt>Date.now()-3000;};
function teamSees(){
  const T=TEAM;/* a push to say yes to shows, before anything else */if(T.ship&&T.ship.st!=='wait')return T.look;
  const ask=['builder','reviewer'].find(k=>tmAsking(T.t[k]));
  return ask||T.look||(T.turn!=='manager'&&T.st!=='met'?T.turn:'');}
/* a click on Builder or Reviewer at the top brings its window back to read; a second one goes back */
function teamLook(k,click){
  const T=TEAM,t=T?.t[k];if(!t)return;if(T.mode==='fold'||T.mode==='min')teamMode('open');
  T.lookOut=false;
  if(k==='manager'||click&&T.look===k)T.look='';else if(teamSees()!==k)T.look=k;
  teamShow();teamPaint();teamRaise();if(click&&teamSees()===(k==='manager'?teamSees():k))ping(t);}
function teamLookEnd(){
  const T=TEAM;if(!T?.look||!T.lookOut||T.t[T.look]?.el.contains(document.activeElement))return;
  T.look='';T.lookOut=false;teamPaint();}
/* the places in the group: member is where the builder, the reviewer and the text go */
function teamBoxes(r){
  const P=TM_PAD,G=TM_GAP,W=r.w-2*P,H=r.h-TM_BAR-P,pw=r.w>=TM_WIDE?Math.round(clamp(190,W*.2,250)):44,lw=Math.round((W-pw-2*G)*.46),x=P+lw+pw+2*G;
  return{manager:teamAlone()?[P,TM_BAR,W,H]:[P,TM_BAR,lw,H],plan:[P+lw+G,TM_BAR,pw,H],member:[x,TM_BAR,W+P-x,H]};}
/* the frame, and everything in its place. A hidden window gets its size when it comes back (restore) */
function teamFit(){
  if(TT){ttFit();return;}
  const T=TEAM;if(!T?.el)return;const r=teamRect(),el=T.el,shut=T.mode==='fold'||T.mode==='min';
  el.hidden=T.mode==='min';el.className='tmg '+T.mode+(r.w>=TM_WIDE?' wide':'')+(teamAlone()?' alone':'')+(el.classList.contains('lift')?' lift':'')+(el.classList.contains('aim')?' aim':'');
  /* the tasks show their words, or only dots with a tip */
  if(T.wide!==(T.wide=r.w>=TM_WIDE)){T.sig='';queueMicrotask(()=>{if(TEAM===T)teamPaint();});}
  el.style.transform=`translate(${r.x}px,${r.y}px)`;el.style.width=r.w+'px';el.style.height=r.h+'px';
  if(shut){drawLinks();return;}
  const box=teamBoxes(r);
  for(const k of TM_KEYS){const t=T.t[k];if(!t||t.saved)continue;const [x,y,w,h]=box[k==='manager'?k:'member'],big=t.w!==w||t.h!==h;
    /* on its way in or out while the group moves: there at once, or it would stay where it was */
    if(t.tmA&&(big||t.x!==r.x+x||t.y!==r.y+y))t.tmA.finish();
    t.stop.forEach(s=>s());t.stop=[];Object.assign(t,{x:r.x+x,y:r.y+y,w,h});
    if(big){t.el.style.width=w+'px';t.el.style.height=h+'px';}place(t);if(big&&!t.mz)t.onFit();}
  for(const [q,k] of [['.tm-plan','plan'],['.tm-read','member']]){const [x,y,w,h]=box[k],s=el.querySelector(q).style;s.left=x+'px';s.top=y+'px';s.width=w+'px';s.height=h+'px';}
  drawLinks();}
/* the windows as teamSees says: one comes up as another goes, 320 and 200 ms; at once with quick, under reduced motion
   and when the group itself opens or shuts. T.swap lets them through minimize and restore, which else move the group */
const tmStill=t=>{t.tmA?.cancel();t.tmA=null;t.tmOut=false;t.el.style.pointerEvents='';};
const tmAway=t=>`translate(${t.x}px,${t.y}px) translateY(-14px) scale(.96)`;
function teamShow(quick){
  const T=TEAM;if(!T?.el)return;const up=T.mode!=='min'&&T.mode!=='fold';T.sees=teamSees();T.alone=teamAlone();quick=quick||RM.matches;
  teamFit();
  for(const k of TM_KEYS){const t=T.t[k];if(!t)continue;
    if(up&&(k==='manager'||k===T.sees)){
      if(!t.mz&&!t.tmOut)continue;tmStill(t);tmSwap(()=>restore(t,true));if(quick||k==='manager')continue;
      t.tmA=t.el.animate([{transform:tmAway(t),opacity:0},{transform:`translate(${t.x}px,${t.y}px)`,opacity:1}],{duration:320,easing:'cubic-bezier(.23,1,.32,1)'});t.tmA.onfinish=()=>{t.tmA=null;};}
    else if(!t.mz&&(!t.tmOut||quick||!up)){
      const gone=()=>{tmStill(t);if(TEAM===T&&t.tm)tmSwap(()=>{t.saved=null;minimize(t,true);});};
      tmStill(t);if(quick||!up){gone();continue;}
      t.tmOut=true;t.el.style.pointerEvents='none';
      t.tmA=t.el.animate([{transform:`translate(${t.x}px,${t.y}px)`,opacity:1},{transform:tmAway(t),opacity:0}],{duration:200,easing:'cubic-bezier(.23,1,.32,1)',fill:'forwards'});t.tmA.onfinish=gone;}}}
function tmSwap(f){const T=teamOn();T.swap=true;try{f();}finally{T.swap=false;}}
/* the frame under its windows, all above the rest */
function teamRaise(){
  const T=teamOn();if(!T?.el)return;const ts=teamTiles(T).sort((a,b)=>(+a.el.style.zIndex||0)-(+b.el.style.zIndex||0));
  if(ts.length&&+T.el.style.zIndex===z-ts.length&&ts.every(t=>+t.el.style.zIndex>+T.el.style.zIndex))return;
  T.el.style.zIndex=++z;for(const t of ts)t.el.style.zIndex=++z;layLinesZ();}
function teamMode(m){
  const T=teamOn();if(!T||T.mode===m)return;const was=T.mode;T.mode=m;
  /* filled: the other windows wait in the bar, and come back with it */
  if(m==='fill'){T.down=tiles.filter(t=>!t.tm&&!t.mz&&canMin(t));T.down.forEach(t=>minimize(t));}
  else if(was==='fill'){for(const t of T.down||[])if(tiles.includes(t))restore(t);T.down=null;}
  for(const t of teamTiles(T))t.saved=null;
  if(T.agents)ttNow();else{teamShow(true);teamPaint();}renderStrip();if(m!=='min'&&m!=='fold')teamRaise();layRefitSoon();log.debug('agents','team view',{mode:m});}
/* words and colors, only what changed. The member at work stands out; the other two rest */
function teamPaint(){
  const T=TEAM;if(!T?.el)return;if(T.sees!==teamSees()||T.alone!==teamAlone()){teamShow();teamRaise();}
  const need=teamNeeds(),over=teamOver(),wait=need||teamHalt(T),t=T.t[T.turn],name=TM_ROLE[T.turn][0];
  const ask=need==='ask'&&t.ag?.ask?.menu?t.ag.ask:null;
  const now=need==='ship'?'The orchestrator wants to commit and push. Only you can say yes.':T.ship?.st==='run'?'Nova commits and pushes.':T.checking?'Nova runs the check: '+T.check:teamHalt(T)?teamHalt(T):T.st==='met'?'Goal reached. '+(T.sum||''):T.st==='stopped'?'Stopped. Files already changed stay as they are.':T.st==='paused'?(t?.tmHold?'Paused.':'Paused. '+name+' finishes what it does now.')
    :need==='ask'?name+' asks you something. Only you can answer it.':need==='look'?name+' has not started yet. Look at its window: it may ask you something.':need==='quiet'?name+' stopped before it finished.':T.msg?.to?TM_ROLE[T.msg.from][0]+' to '+TM_ROLE[T.msg.to][0].toLowerCase()+': '+T.msg.line:'The orchestrator reads the project and plans.';
  const num=(T.plan.length?`${tmDone()} of ${T.plan.length} tasks`:'')+(T.rd?(T.plan.length?', ':'')+'round '+T.rd+(T.max?' of '+T.max:''):'');
  const sig=[T.st,T.mode,T.turn,need,now,num,ask&&t.ag.askKey,T.look,T.sees,T.cur,T.ship?.st,T.fails,TM_KEYS.map(k=>T.t[k]?.sid||+!!T.t[k]).join(),T.plan.map(p=>p.title+p.st+p.n+p.tries).join('|')].join('|');if(sig===T.sig)return;T.sig=sig;teamSave();
  const q=s=>T.el.querySelector(s);q('.tm-now').textContent=now;q('.tm-num').textContent=num;
  T.el.classList.toggle('need',!!wait);T.el.classList.toggle('met',T.st==='met'&&need!=='ship');
  const b=(g,l,c='')=>`<button class="mini ${c}" data-g="${g}">${l}</button>`;
  q('.tm-acts').innerHTML=(ask&&T.mode==='fold'?ask.opts.slice(0,3).map(o=>`<button class="mini" data-g="ans" data-q="${esc(t.ag.askKey)}" data-o="${esc(String(o.k))}">${esc(o.t||o.label||String(o.k))}</button>`).join(''):'')
    +(over?b('diff','See changes'):(need==='ship'||T.ship?.st==='run'?'':T.st==='run'&&need!=='quiet'?b('pause','Pause'):b('go','Continue','pri'))+b('stop','Stop'))+b('fold',T.mode==='fold'?'Open':'Fold');
  for(const k of TM_KEYS){const w=T.t[k],act=!over&&k===T.turn,p=q(`.tm-who [data-k=${k}]`);
    p.classList.toggle('on',act);p.classList.toggle('off',!w);p.setAttribute('aria-disabled',String(!w));p.setAttribute('aria-pressed',String(T.look===k));
    p.dataset.tip=!w?TM_ROLE[k][0]+' opens when it is called':k==='manager'?'Go to the orchestrator':T.look===k?'Hide its window again':'Look at its window';
    if(w){w.el.classList.toggle('tm-act',act);w.el.classList.toggle('tm-need',act&&need!==''&&need!=='ship');w.el.classList.toggle('tm-rest',!act&&!over);}}
  teamTasks(!!wait,over);teamRead();const sb=strip.querySelector('.tm-sb');if(sb)sb.lastChild.textContent=teamShort();sb?.classList.toggle('waiting',!!wait);drNeed();}
/* the tasks. On a narrow group only their dots, with the words as a tip */
function teamTasks(wait,over){
  const T=TEAM,ol=T.el.querySelector('.tm-plan ol'),wide=T.el.classList.contains('wide'),R=TM_ROLE[T.turn][0];
  const sub=(p,i)=>p.st==='done'?'Done and checked':p.st==='left'?'Left out':p.st==='next'?'Next':over?'Stopped here':wait?'Waits for you'
    :T.checking?'Nova checks it':T.turn==='builder'?(T.fails?'The check failed, builder fixes it':p.tries>1?'Builder fixes it, try '+p.tries:'Builder works on it'):T.turn==='reviewer'?'Reviewer checks it':T.q?'Builder asked the orchestrator':p.n>0?p.n+(p.n===1?' problem':' problems')+' found':p.n===0?'Nothing to fix':'Orchestrator decides';
  ol.replaceChildren(...T.plan.map((p,i)=>{const li=document.createElement('li'),at=p.st==='now'&&!over;
    li.className=p.st+(at&&p.n>0&&!wait?' bad':'');if(at){li.setAttribute('aria-current','step');li.style.setProperty('--c',wait?'var(--amber)':aiOf(T.who[T.turn]).c);}
    li.innerHTML='<i></i><div><span></span><small></small></div>';li.firstChild.textContent=p.st==='done'?'✓':i+1;li.querySelector('span').textContent=p.title;li.querySelector('small').textContent=sub(p,i);
    if(!wide)li.dataset.tip=p.title+'. '+sub(p,i);return li;}));
  if(T.curAt!==T.cur){T.curAt=T.cur;const l=ol.children[T.cur],b=ol.parentNode;if(l)b.scrollTop=Math.max(0,l.offsetTop-b.clientHeight/2);}}
/* the question about a push, and that one runs (both kinds of team). add(tag, class, text) makes an element */
function teamShipSay(add,S){
  if(S.st==='run'){add('h3','','Pushing');add('p','','Nova commits and pushes to '+S.branch+'.');return;}
  add('h3','','Commit and push?');add('p','','To '+S.branch+' in '+baseName(S.top)+'. Nova does it as set in Settings > Pushing.');
  add('b','','Message');add('pre','',S.msg).dir='auto';
  add('b','',S.files.length?S.files.length+(S.files.length===1?' file':' files'):'No new changes, only commits that are not pushed yet');
  if(S.files.length){const root=S.top+FS.sep,ul=add('ul','');for(const f of S.files.slice(0,200)){const li=document.createElement('li');li.textContent=f.startsWith(root)?f.slice(root.length):f;ul.append(li);}if(S.files.length>200)add('p','','and '+(S.files.length-200)+' more');}
  const a=add('div','tm-b');a.innerHTML='<button class="mini pri" data-g="push">Push</button><button class="mini" data-g="nopush">Not now</button>';}
/* the text in the member's place while none shows. Its words are the agents': set as text, never as HTML */
function teamRead(){
  const T=TEAM,el=T.el.querySelector('.tm-read'),S=T.ship,on=!T.sees&&!T.alone;el.classList.toggle('on',on);el.inert=!on;if(!on)return;
  const add=(tag,cls,x)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(x!=null)e.textContent=x;el.append(e);return e;};
  const key=S&&S.st!=='wait'?'ship'+S.st:T.st==='met'?'met':T.q?'q'+T.rd+'.'+T.asks:T.review?'review'+T.rd:'plan'+T.st;if(el.dataset.v===key)return;el.dataset.v=key;el.replaceChildren();el.scrollTop=0;
  if(key==='shipask'||key==='shiprun')teamShipSay(add,S);
  else if(key==='met'){add('h3','','Goal reached');add('p','',T.sum||'The orchestrator says the goal is met.');add('p','dim','Want more? Write to the orchestrator, and the same team goes on.');}
  else if(T.q){add('h3','','The builder asks');add('p','',T.q.text);if(T.st!=='stopped')add('p','dim','The orchestrator answers, and asks you if only you can say.');}
  else if(T.review){const n=T.review.n;add('h3','','The review of '+T.review.title);add('b',n?'bad':'good',n?n+(n===1?' problem':' problems'):'Nothing to fix');add('p','',T.review.text);if(T.st!=='stopped')add('p','dim','The orchestrator decides what happens next.');}
  else{add('h3','',T.st==='stopped'?'Stopped':'The plan is ready');add('p','',T.st==='stopped'?'Files already changed stay as they are.':'The orchestrator gives the builder the first task.');}}
const teamShort=()=>'Team: '+(TEAM.st==='met'?'goal reached':TEAM.st==='stopped'?'stopped':TEAM.el.classList.contains('need')?'needs you':TEAM.st==='paused'?'paused':TM_ROLE[TEAM.turn][0].toLowerCase()+' at work');
/* its button in the bar of windows, in place of its three windows' */
function teamStrip(box){
  const T=teamOn();if(!T)return;const b=document.createElement('button');b.className='tm-sb'+(T.mode==='min'?' mz':'')+(T.el.classList.contains('need')?' waiting':'');b.style.setProperty('--c',aiOf(T.who[T.agents?'orchestrator':T.turn]).c);
  b.innerHTML='<span class="g">⇄</span><span></span>';b.lastChild.textContent=T.agents?TMR.brief(T):teamShort();b.dataset.tip='The team';b.onclick=e=>{if(T.mode==='min')teamMode('open');if(T.agents){ttFront();if(e.isTrusted===true)ttKeys();}else teamRaise();};box.prepend(b);}
/* the demo: a made-up run of the whole loop */
function teamDemo(T){
  const say=(k,s)=>T.t[k]?.term?.write('\r\n'+s+'\r\n'),call=(k,tool,x)=>{T.t[k].tmHold={n:0,tool};tmMember(T.t[k],tool,x);};
  const task=(number,title,same=0)=>['manager','give_task',{title,task:title,number,same_problem:same}],plan=['Limit login to 5 tries a minute','Test a blocked address'];
  const steps=[['manager','set_plan',{tasks:plan}],task(1,plan[0]),['builder','finish_work',{result:'Done, 18 tests pass'}],['reviewer','finish_work',{result:'The limit resets on a restart: it is only kept in memory.',problems:1}],
    task(1,'Keep the count in the database'),['builder','finish_work',{result:'Done'}],['reviewer','finish_work',{result:'The count survives a restart.',problems:0}],
    task(2,plan[1]),['builder','ask_orchestrator',{question:'Is an address blocked for good, or only for the minute?'}],['manager','answer_builder',{answer:'Only for the minute.'}],['builder','finish_work',{result:'19 tests pass'}],['reviewer','finish_work',{result:'Good',problems:0}],['manager','goal_met',{summary:'Login stops after 5 tries a minute, also after a restart. 19 tests pass.'}]];
  let i=0;const step=()=>{if(TEAM!==T||teamOver())return;if(T.st==='run'&&T.t[steps[i][0]]){const [k,tool,x]=steps[i++];say(k,'  '+(x.title||x.question||x.answer||x.result||x.summary||x.tasks.map((s,i)=>i+1+'. '+s).join('\r\n  ')));call(k,tool,x);if(i>=steps.length)return;}T.dt=setTimeout(step,TEAM_DEMO_MS);};
  T.dt=setTimeout(step,TEAM_DEMO_MS);}
let TEAM_DEMO_MS=3200;
