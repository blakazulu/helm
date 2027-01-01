/* ==================== a team with several builders ====================
   The orchestrator opens builders, a builder opens its reviewers, and a git reviewer solves clashes. Each may only talk to
   some of the others (the rules and the boxes are TMR's, part 323). Here their calls meet the windows: an agent waits inside
   a call (t.tmHold, part 136), so a message reaches it as that call's answer and nothing is typed. Who calls is known by the
   window's own key, never by what it says. Nothing of a message is logged.
   TT: {agents, asks, ...}, or null without such a team. An agent: {id, role, opener, t, step, box, out, waits, ...}; role
   is TMR's word, t its window. t.tmRole holds the other word of the same table (TMR.ROLES). The messages come first here,
   the engine after them. */
let TT=null;
const ttOf=t=>TT?.agents.find(a=>a.t===t);
/* m: {kind, from, id?, text}; from is an agent's id, or '' for Nova. kind note wakes nobody */
function ttSend(to,m){TMR.send(TT,to,m);ttTake(to);}
/* all that waits for a, if its get_work does (any: a call whose answer failed); fresh: that call came just now. Not while
   Nova still looks for mockups (look), the user has to answer first, or the team is paused */
function ttTake(a,fresh=false){
  const h=a.t?.tmHold;if(TT.paused||h?.tool!=='get_work'&&!h?.any||h.look||TMR.holds(TT,a))return false;
  const s=TMR.take(a,h.n,fresh);if(s===null)return false;
  /* it has something new: what it owes from here on is told again (ttDue) */
  a.due=0;a.words=false;tmSay(a.t,s);return true;}
const ttStill=a=>TMR.open(TT,a);
/* the user wrote to a in its own window, and a's call only waits, for work or for another agent. Its program shows a the words when
   that call ends, so it ends now. In a pause, or while Nova looks for mockups, it ends after that (words; late: what is left from then).
   What a asked stays open, and the answer comes with get_work. true: it ended */
function ttWords(a,late=false){
  const h=a.t?.tmHold;if(late&&!a.words||h?.tool!=='get_work'&&h?.tool!=='ask_opener')return false;
  if(TT.paused||h.look||h.held){a.words=true;return false;}
  const asks=h.tool==='ask_opener';if(asks)TMR.off(TT,a,h.n);a.words=false;
  tmSay(a.t,`The user wrote to you in your window. Read that and do what it says first. Then call get_work${asks?': the answer to your question comes there':' again'}.`);return true;}
/* an answer (TMR.answer, TMR.gone) on its way to the one who asked. While the team is paused it waits in the box, and the call
   that asked gets it on Resume (any) */
function ttReply(r){
  if(r.n!==null){const h=r.to.t?.tmHold,is=h?.n===r.n;if(is&&!TT.paused){tmSay(r.to.t,r.say);return;}
    /* its window has no such call any more: into the box */
    TMR.off(TT,r.to,r.n);if(is)ttKeepBack(r.to);}
  ttTake(r.to);}
/* the program gave up on call n. That can be told after its next call came */
function ttOff(a,n){const s=TT.ship;if(s&&s.n===n&&s.st!=='run'&&a.role==='orchestrator'){TT.ship=null;ttPaint();}
  if(a.paused&&!a.t?.tmHold){a.paused=false;ttPaint();}
  ttBack(a,n);ttTake(a,true);}
/* what a's call n got did not reach it: back into the box, or to the call that asks the user the same again */
function ttBack(a,n){
  const r=TMR.off(TT,a,n);if(r){ttTell(r.q,'notice',TMR.who(a)+' does not wait for the user any more: the answer you know of had not reached it, and it has it now.');ttReply(r);ttPaint();}}
/* a was stopped or closed: nobody waits for its answers, or for the user's */
function ttGone(a){
  const T=TT,l=T.asks.filter(q=>q.st==='open'&&q.to==='user'&&q.from===a.id);TMR.gone(T,a).forEach(ttReply);
  /* one that held it may hold up the goal too (ttDone): whoever waits for that has to wake */
  for(const q of l)ttTell(q,q.kind==='program'?'note':'notice',TMR.who(a)+' does not wait for the user any more: it is gone.');}
/* a asks again what its waiting call asks: the program gave that one up, and says so later. The same for any call that
   waits for the user's answer. A call that is not done yet, since a pause holds it or Nova still looks
   for mockups: only the same one, about the same thing */
const ttAgain=(a,tool,x)=>{
  const h=a.t.tmHold,ask=tool==='ask_opener'||tool==='ask_user';
  return h?.held||h?.look?TMR.same(h.held||h.look,tool,x):ask?TT.asks.some(q=>q.st==='open'&&q.from===a.id&&q.n===h?.n&&(q.to==='user')===(tool==='ask_user')&&q.text===String(x.question??'').trim()):tool===h?.tool&&!!TMR.holds(TT,a);};
/* the calls that are messages, and the end of work that is still open. false: the call is the engine's */
function ttTalk(a,tool,x){
  const t=a.t,n=t.tmHold.n,text=v=>String(v??'').trim(),bad=why=>tmSay(t,why,true);TMR.called(TT,a,n);
  if(tool==='get_work'){if(!ttTake(a,true)&&!ttWords(a,true))ttDue(a);}
  else if(tool==='ask_opener'){const r=TMR.ask(TT,a,n,text(x.question));if(!r.ok)bad(r.why);else if(r.say)tmSay(t,r.say);else{ttTake(r.to);ttWords(a,true);}}
  else if(tool==='answer'){const r=TMR.answer(TT,a,text(x.id),text(x.text));if(r.ok){tmSay(t,'Your answer is on its way. Go on, or call get_work.');ttReply(r);}else bad(r.why);}
  else if(tool==='tell'){const r=TMR.tell(TT,a,text(x.agent),text(x.text));if(r.ok){tmSay(t,'It gets your note with its next call. Go on, or call get_work.');ttTake(r.to);}else bad(r.why);}
  else{const l=tool==='finish_work'||tool==='goal_met'?ttStill(a):[];if(!l.length)return false;bad(TMR.still(l));}
  return true;}

/* ---- the engine: the plan, who opens, the check, the review, the merge, the result. Rust does the git work (team_git.rs);
   what can be decided from plain data is in TMR. Everything an agent is told goes into its box.
   TT also: id, its folders' name; cwd; goal; who, the program of each role; lim, {builders, reviewers, all}; free, no agent
   asks for permission; setup and check, the user's commands; facts, what all builders know; tasks; st (run, met, stopped); m, the merge
   folder; start and head, the commit it began with and the last one that is good; queue, the builders whose approved work
   waits for its merge; job, the one merge at work; work, all files that came
   into the merge folder; putting, the result while it is written; put, before, kept, modes, sum: what became of the result;
   trees, the worktrees there are; earlier, the goals this team met before this one, with their summaries, or ''.
   An agent also: task, dir, round, base (the commit its folder began with), ver (the version that was handed in), files (what
   it changed), made (those of them that nobody owns: they came while the check ran), looks, look, report, last (what Nova
   told it last), opens (how often it was opened again), due (how often in a row it was told what it owes), mark (goes up when
   what Nova does with its work is off), lost (its window is to be opened again), low (that waits for memory), gone, mocks (a builder's
   task has begun), mocked (the mockups in its folder that count as asked about; none: Nova could not look yet), heard (the user answered it after it handed in), sure (its approved work waits until it
   says whether that answer changes it).
   answered (ms): when the user last answered a question; asked: since when each open one says and offers
   what it does, by TMR.fresh; drawn: the same on the board, with its place there (part 3244). starting: the
   orchestrator has no window yet. began (ms): when it was started, or got this goal; took, how long it was at it without its pauses,
   0 when that is not known (after a restart). pushed: {ok, to}, how the last push of its work went (teamPushOf, part 324). halted: it was stopped, also when its work was put in after that. metAt (ms): when its goal was met; nextAt (ms): the last next_goal of its
   orchestrator, also a refused one (ttNextCall). allWait: nothing goes on before the user answers.
   An agent also: stalled, it waits and owes something, and nothing Nova tells it helps; said, the user's last answer to it, for its card on
   the map: at most 80 characters, in memory only (never kept, logged or told to Nova AI), and gone when its task is done or it leaves; site,
   the browser's open question about a site, {id, site, at}, or null (ttSite): as said, in memory only.
   Pause holds the team, and st stays run, so that what runs can end: a git call, a command, a merge. paused: it is held now;
   heldAt (ms), since when; heldMs, how long all pauses were; heldSaid, the user knows that answers wait; gate: {p, open}, what
   waits before a window opens, a command runs or something is written into the project (ttGate). An agent's next call is held
   with what it says (t.tmHold.held: {tool, x}) and runs on Resume; only its questions to the user go through, and browser_* calls
   (brCall, part 327), which are part of a step as its own shell is. An agent also: paused, its call waits for Resume. Only the
   user's own click goes on (ttGoOn). Stop, Close and the goal end a pause too.
   A task also: by, round, fails, review, decide, twice, held (nobody works on it until the orchestrator says so), touched
   (the files its work changed), left ({why, text}: accepted with these problems), out ({file, reason}: what the git reviewer left out) ---- */
const TT_AGAIN=2,TT_DUE=3,/* failed tries of the git reviewer */TT_TRY=2,/* ms */TT_MS={pause:1500,check:600000,setup:1200000};
/* the map on the board (part 3244) draws from here, at most once a frame. ttUndraw: the team is gone. ttSpot: where a new
   agent's window goes (for aiOpen); ttSeat: that window is there */
let ttDraw=()=>{},ttUndraw=()=>{},ttSpot=a=>({}),ttSeat=a=>{};
/* the group of T, whose goal is met, becomes that of N, which goes on with the same orchestrator */
let ttPass=(T,N)=>{};
/* whether there is memory for one more agent (part 3243) */
let ttFits=async(T,a)=>true;
const ttOver=()=>!TT||TT.st==='met'||TT.st==='stopped',ttLead=()=>TT.agents[0],ttTask=a=>TT.tasks.find(t=>t.id===a.task);
const ttWait=ms=>new Promise(r=>setTimeout(r,ms)),ttSay=e=>e?.message??String(e);
/* it has no window yet */
const ttHeld=a=>a.waits==='place'||a.waits==='memory';
const ttReviewers=b=>TT.agents.filter(a=>a.role==='reviewer'&&a.opener===b.id&&TMR.live(a));
const ttHands=id=>TT.agents.find(a=>a.role==='builder'&&a.task===id&&a.step!=='merged'&&TMR.live(a));
/* a changed plan keeps its tasks' objects: what is under way holds them */
const ttKeepTasks=l=>{const was=TT.tasks;TT.tasks=l.map(n=>{const o=was.find(t=>t.id===n.id);return o?Object.assign(o,n):{by:'',round:0,fails:0,twice:0,...n};});};
function ttPaint(){
  const T=TT;if(!T)return;const o=ttLead();
  if(o&&o.step!=='stopped')o.step=T.st==='met'||T.finish?'finishing':T.tasks.length?(T.tasks.some(t=>t.decide||t.held)?'deciding':'watching'):T.refused?'planning':'reading';
  T.asked=TMR.fresh(T.asked,[...TMR.asks(T).map(q=>[q.id,JSON.stringify([q.text,q.choices,q.own,q.files])]),...T.agents.filter(a=>a.site).map(a=>[a.site.id,a.site.site])],Date.now());ttDraw();ttSave();drNeed();}
function ttAgent(role,opener,more){
  const T=TT,c={orchestrator:'o',builder:'b',reviewer:'r',git:'g'}[role];T.n[c]=(T.n[c]||0)+1;
  const a={id:c==='o'?c:c+T.n[c],role,opener,t:null,task:'',dir:'',step:'',box:[],out:[],waits:'',round:0,mark:0,opens:0,told:0,quiet:0,since:0,last:'',...more};
  T.agents.push(a);return a;}
/* its work, or what became of it. A new window gets the last of these again */
function ttWork(a,text,kind='work'){a.last=text;ttSend(a,{kind,from:'',text});}
/* one thing after another, whether the one before failed or not */
function ttLine(){let p=Promise.resolve();return f=>{const r=p.then(f);p=r.catch(()=>{});return r;};}
async function ttTries(T,f,n=3){for(let i=1;;i++)try{return await T.git(f);}catch(e){if(i>=n)throw e;await ttWait(TT_MS.pause);}}
/* a command of the user's, one at a time for the whole team: several checks at once would take the whole PC. on: whether it is
   still wanted once its turn came */
function ttRun(T,dir,cmd,ms=TT_MS.check,on=()=>true){
  return T.heavy(async()=>{
    await ttGate(T);if(TT!==T||ttOver()||!on())return{ok:false,out:''};let ok=false,out='';const t0=performance.now();
    try{const r=await shipGit.exec(dir,cmd,ms);ok=r.code===0;out=r.out||'';if(r.code==null)out+=`\nIt did not end in ${ms/60000} minutes.`;}catch(e){out=ttSay(e);}
    log.info('agents','team command',{ok,seconds:Math.round((performance.now()-t0)/1000)});return{ok,out:tailOf(out,80).slice(-8000)};});}

/* ---- Pause and Resume ---- */
/* what is about to begin waits here while the team is paused. Whoever waited looks again whether it is still wanted */
async function ttGate(T){while(T.paused)await T.gate.p;}
/* the pause is over, whatever ended it: all that waits at the gate goes on. Gives how long it was (ms) */
function ttUngate(T){
  if(!T.paused)return 0;const ms=Date.now()-T.heldAt;T.paused=false;T.heldMs+=ms;for(const a of T.agents)a.paused=false;T.gate.open();return ms;}
/* a's call stays open until Resume. held: what it asks for, to be done then; without it an answer waits in the box */
function ttKeepBack(a,held=null){const h=a.t.tmHold;if(held)h.held=held;else h.any=true;a.paused=true;ttPaint();}
/* true: it is paused now. Nova AI may do this too */
function ttPause(){
  const T=TT;if(!T||T.st!=='run'||T.starting||T.paused)return false;
  let open;const p=new Promise(r=>{open=r;});T.gate={p,open};T.paused=true;T.heldAt=Date.now();T.heldSaid=false;log.info('agents','team paused');
  /* nobody is asked about a site in a pause */
  ttSitesOff();
  ttSave(true);ttPaint();return true;}
/* the program in window t is gone */
const ttEnded=t=>t.state==='dead'||t.ag?.st==='ended';
/* Resume: only the user's own click, not the second half of a double click, and none that was meant for Pause, which was in this
   place. The calls that were held run now, as if they came now. true: the team goes on */
function ttGoOn(e){
  const T=TT;if(!T||T.st!=='run'||!T.paused||e?.isTrusted!==true||e.detail>1||Date.now()-T.heldAt<TT_TWICE)return false;
  /* a program that ended meanwhile is opened again, and that is no try: so before the pause is over */
  for(const a of[...T.agents])if(TMR.live(a)&&a.t&&!a.t.tmHold&&a.waits!=='user'&&ttEnded(a.t))ttLost(a);
  log.info('agents','team goes on',{seconds:Math.round(ttUngate(T)/1000)});
  for(const a of[...T.agents]){if(TT!==T)return true;if(!TMR.live(a))continue;a.quiet=0;const h=ttUnhold(a);if(h)ttCall(a,h.tool,h.x);else ttTake(a);ttWords(a,true);}
  if(TT===T){ttIdle();ttMerge();ttFill();ttSave(true);ttPaint();}return true;}
/* what a's call was held with, once, or null */
function ttUnhold(a){const h=a.t?.tmHold,x=h?.held;if(!x)return null;h.held=null;return x;}

/* ---- start ---- */
/* a team that has not begun; who.manager is the older word for the orchestrator */
function ttNew({cwd,goal,who,lim,free=false,setup='',check=''}){
  const w={orchestrator:who.orchestrator??who.manager,builder:who.builder,reviewer:who.reviewer,git:who.git??who.reviewer};
  const T={id:'t'+Math.random().toString(36).slice(2,9).padEnd(7,'0'),cwd,goal,who:w,lim:TMR.limits(lim),free:!!free,setup,check,facts:'',tasks:[],agents:[],asks:[],st:'run',m:'',start:'',head:'',
    n:{},work:[],queue:[],job:null,finish:false,refused:false,sum:'',put:[],before:null,kept:[],modes:[],ship:null,how:'',said:[],shown:[],earlier:'',trees:new Set(),paused:false,heldAt:0,heldMs:0,git:ttLine(),heavy:ttLine()};
  return T;}
/* whether T can begin: '', or why not; null when it is not wanted any more (off). git: the program that was chosen for the git
   reviewer, or none. From here on this Nova holds T's id, also after a no: who asks lets it go (ttFree) */
async function ttAble(T,off,git){
  const w=T.who,ids=Object.values(w);
  if(ids.some(i=>!aiHere(i)))await aiLook();if(off())return null;
  const not=ids.find(i=>!aiHere(i));if(not)return(aiOf(not)?.n||'An agent')+' is not on this PC, so the team did not start. Install it in Settings > Agents.';
  try{await desktop.nova.teamCan(T.cwd);}catch(e){return'Several builders cannot work here. '+ttSay(e);}
  /* the start window says this before; the project or Codex's settings may have changed since, and Nova AI has no window */
  let codex='unknown';if(off())return null;try{codex=(await desktop.nova.teamOwn(T.cwd)).codex;}catch{}if(off())return null;
  if(w.builder==='codex'&&codex==='off')return'Codex cannot be a builder yet: its own sandbox is off, so it could not change files.';
  w.git=git??TMR.joiner(w,codex);
  try{await desktop.nova.teamHold(T.id);}catch(e){return ttSay(e);}
  return off()?null:'';}
/* x is what ttNew takes. The demo's run is made up (ttDemo, part 3244). null: it did not start, and a toast said why, or the user
   cancelled it (ttStartOff) */
async function ttStart(x){
  if(TEAM||TT)return null;
  const T=TT=ttNew(x),w=T.who;T.began=Date.now();if(!REAL)return ttDemo(T);T.starting=true;
  /* cancelled meanwhile: nothing is said, and nothing stays */
  const no=why=>{ttFree(T.id);if(TT!==T)return null;TT=null;TM.free=false;ttUndraw(T);toast(why,5000);return null;};
  try{
  const why=await ttAble(T,()=>TT!==T,x.who.git);if(why!=='')return no(why);
  TM.free=T.free;const o=ttAgent('orchestrator','',{step:'reading'});
  ttWork(o,`The goal, from the user:\n\n${T.goal}\n\nAt most ${T.lim.builders} builders work at the same time. Tasks beyond that wait.`);
  if(!await ttWindow(o))return no(aiOf(w.orchestrator).n+' could not be started, so the team did not start.');
  T.starting=false;T.timer=setInterval(ttTick,1000);log.info('agents','team with several builders started',{...w,...T.lim,free:T.free});ttPaint();return T;
  }catch(e){log.warn('agents','team with several builders could not start',{kind:e?.name||'error'});for(const a of T.agents)ttShutWindow(a);return no('The team did not start. '+ttSay(e));}}
/* the user cancels a start, which is possible until the orchestrator's window is there. true: it is cancelled */
function ttStartOff(){const T=TT;if(!T?.starting||T.agents.some(a=>a.t))return false;TT=null;TM.free=false;ttUndraw(T);log.info('agents','team start cancelled');return true;}
/* whether key e sends the user's own words to the program in window t: their press of Enter in its terminal, while something they can send stands
   in its box for sure (t.ckSure, ckTyped). A key that is held down, a new line, an empty box, the answer to a menu and a command of the program's
   own are none. Of the words only that is looked at, and nothing of them is kept */
const ttSends=(t,e)=>{
  if(e.isTrusted!==true||e.key!=='Enter'||e.repeat||e.isComposing||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||!e.target.closest?.('.xterm')||tmMenu(t)||t.ag?.ask?.menu)return false;
  const own=x=>/^[/!]/.test((x||'').trim());return!!(t.ckSure||'').trim()&&!own(t.ckSure)&&!own(t.ckLine);};
/* the user sent something to the program in window t, now: with Enter, or a dictation (micClick). On the window: tmSentAt (ms), when that was, and 0
   once the turn ended (ttTurns), was interrupted (ckTyped, ckStop) or Nova or Nova AI typed a line; tmSentIn, a turn has it: one that was at work then,
   or one that began with it; tmTook (ms), the begin that took it, or 0. Nova cannot see whether anything was sent, so without that turn it counts for nothing (ttNextCall) */
function ttSent(t){t.tmSentAt=Date.now();t.tmTook=0;t.tmSentIn=(t.tmBegan||0)>(t.tmEnded||0)&&!tmRests(t);}
/* what the hooks of the program in window t say now (h, agents.rs). tmHears: they say something; tmBegan and tmEnded (ms): its last turn's begin and end,
   which no later event takes back. A dictation is written down first, so its turn begins up to TT_BEGINS later. A turn can end without a word (a usage
   limit, an error), and one can begin by itself: so only the next begin after a send can be its own, and with the one after that the message is over.
   Sent while a turn was at work, it can wait for that begin longer */
const /* ms */TT_BEGINS=40000;
function ttTurns(t,h){
  if(!h)return;t.tmHears=true;const at=(own,was,...ev)=>Math.max(was||0,own||0,ev.includes(h.event)&&h.ts||0),end=at(h.ended,t.tmEnded,'Stop','Interrupt'),began=at(h.began,t.tmBegan,'UserPromptSubmit');
  if(end>(t.tmEnded||0)){t.tmEnded=end;if(end>=(t.tmSentAt||0))t.tmSentAt=0;/* the turn that seemed to be at work was over before that */else if(!t.tmTook)t.tmSentIn=false;}
  if(began>(t.tmBegan||0)){t.tmBegan=began;if(t.tmSentAt&&began>=t.tmSentAt){if(!t.tmTook&&(t.tmSentIn||began-t.tmSentAt<=TT_BEGINS)){t.tmTook=began;t.tmSentIn=true;}else t.tmSentAt=0;}}}
/* starts an agent's window. The group takes it (part 3244) */
async function ttWindow(a,sid=''){
  const T=TT;await ttGate(T);if(TT!==T||ttOver()||!TMR.live(a))return TT===T&&!TMR.live(a);
  const t=await aiOpen(T.who[a.role],a.dir||T.cwd,{...ttSpot(a),role:TMR.ROLES[a.role].env,sid}).catch(()=>null);
  if(TT!==T||ttOver()||!TMR.live(a)){if(t)closeTile(t);return TT===T&&!TMR.live(a);}
  if(!t)return false;
  a.t=t;a.words=false;a.told=a.quiet=a.busy=a.off=0;a.since=Date.now();a.looked=false;ttSeat(a);t.el.addEventListener('keydown',e=>{t.tmKeyAt=Date.now();if(ttSends(t,e))ttSent(t);},true);
  ttPaint();return true;}

/* ---- who opens: one window after another ---- */
async function ttFill(){
  const T=TT;if(!T||T.st!=='run'||T.demo||T.paused)return;if(T.filling){T.more=true;return;}T.filling=true;
  try{do{T.more=false;while(TT===T&&T.st==='run'&&!T.paused&&await ttFillOne(T));}while(TT===T&&T.st==='run'&&!T.paused&&T.more);}
  catch(e){log.warn('agents','a team agent could not be opened',{kind:e?.name||'error'});}
  finally{T.filling=false;}
  if(TT===T)ttPaint();}
async function ttFillOne(T){
  /* one that waits for the user is opened again once the answer is there */
  for(const back of T.agents.filter(a=>a.lost&&TMR.live(a)&&!TMR.holds(T,a))){
    /* after a restart they all come back: only while there is memory, and the first of each kind always */
    if(T.agents.some(x=>x!==back&&x.role===back.role&&x.t&&TMR.live(x))&&!await ttFits(T,back)){
      if(!back.low&&back.lost&&TMR.live(back)){back.low=true;log.info('agents','a team agent waits for memory',{role:back.role});
        const o=T.agents.find(x=>x.id===back.opener);if(o)ttSend(o,{kind:'note',from:'',text:TMR.who(back)+' waits for memory: this PC has too little free now. Nova opens it as soon as there is enough.'});}
      continue;}
    if(TT===T&&T.st==='run'&&!T.paused&&back.lost&&TMR.live(back)&&!TMR.holds(T,back))await ttReopen(back);return true;}
  /* a builder for each task that can start */
  for(const id of TMR.ready(T.tasks)){const t=T.tasks.find(t=>t.id===id);if(!t.held&&!t.decide&&!ttHands(id))ttAgent('builder',ttLead().id,{task:id,step:'preparing',waits:'place'});}
  const r=TMR.fill(T,T.lim);
  /* no place: then that is what they wait for, whatever it was before */
  if(!r){for(const a of T.agents)if(a.waits==='memory')a.waits='place';return false;}
  const {a,use,drop}=r;
  /* the merge folder holds something that is not sure yet */
  if(use){if(T.job)return false;await ttReuse(use,a);return true;}
  if(!await ttRoom(T,a)){if(a.waits)a.waits='memory';return false;}
  if(TT!==T||T.st!=='run'||T.paused||!TMR.live(a)||!T.agents.includes(a))return true;
  if(drop)ttLeave(drop);a.waits='';ttPaint();
  await(a.role==='builder'?ttBuild:a.role==='reviewer'?ttRead:ttJoin)(a);return true;}
/* the first builder, reviewer and git reviewer always open */
async function ttRoom(T,a){return!T.agents.some(x=>x!==a&&x.role===a.role&&TMR.live(x)&&!ttHeld(x)&&x.step!=='merged')||await ttFits(T,a);}
/* the merge folder, from the project as it is now, with what is not committed: all builders start from it */
async function ttBase(T){
  /* stopped or closed meanwhile: nothing is made any more, since nobody would remove it */
  if(T.head)return;const H=desktop.nova,on=()=>TT===T&&T.st==='run',c=await T.git(()=>H.teamSnapshot(T.cwd));if(!on())return;T.trees.add('m');
  T.m=await T.git(()=>H.teamAdd(T.cwd,T.id,'m',c));if(!on())return;T.start=T.head=c;ttSave(true);await T.git(()=>H.teamReady(T.cwd,T.m));}
async function ttBuild(a){
  const T=TT,H=desktop.nova,t=ttTask(a),ok=()=>TT===T&&T.st==='run'&&TMR.live(a);t.st='now';t.by=a.id;
  if(!a.ready)try{
    await ttBase(T);if(!ok())return;
    /* after a restart it may be there already */
    if(!a.dir){const base=T.head;T.trees.add(a.id);a.dir=await T.git(()=>H.teamAdd(T.cwd,T.id,a.id,base));a.base=base;if(!ok())return;ttSave(true);}
    await T.git(()=>H.teamReady(T.cwd,a.dir));if(!ok())return;
    if(T.setup){a.setup=await ttRun(T,a.dir,T.setup,TT_MS.setup,ok);if(!ok())return;}
    /* that can take long, so the memory is looked at once more. It waits with its copy ready (ttFill comes back to it) */
    a.ready=true;const fits=await ttRoom(T,a);if(!ok())return;if(!fits){a.waits='memory';return;}
  }catch(e){if(ok())ttEnd(a,'It could not start. '+ttSay(e));return;}
  const l=await ttMockups(T,a);if(!ok())return;a.mocks=Date.now();a.mocked=l;a.step='building';ttWork(a,ttTaskText(a));if(!await ttWindow(a)&&ok())ttLost(a);}
/* one without a window is not needed any more; its copy may be there already */
function ttUnheld(a){const T=TT;T.agents=T.agents.filter(x=>x!==a);if(a.dir&&a.role==='builder')ttTree(T,a.id);}
/* a builder whose work is merged takes the task of one that waits (p), in its own window */
async function ttReuse(b,p){
  const T=TT,J=T.job={kind:'next',a:b};let to=null;ttSave(true);try{to=await ttTries(T,()=>desktop.nova.teamNext(T.cwd,T.id,b.id));}catch{}
  /* the mockups of others came with it */
  const mocked=to?await ttMockups(T,b):null;
  if(TT!==T)return;if(T.job===J)T.job=null;if(T.st!=='run')return;
  /* its folder cannot be used again: another builder opens */
  if(!to)ttLeave(b);
  else if(TMR.live(b)&&TMR.live(p)&&T.agents.includes(p)){
    ttUnheld(p);b.box.push(...p.box);const t=T.tasks.find(t=>t.id===p.task);t.st='now';t.by=b.id;
    Object.assign(b,{task:t.id,base:to,ver:'',files:[],made:[],looks:null,ask:false,round:0,opens:0,step:'building',mocks:Date.now(),mocked});
    ttWork(b,'Your last task is merged. This is a new one, and your folder has the merged work of all builders now.\n\n'+ttTaskText(b));}
  ttMerge();}
const ttList=l=>l.map(x=>'- '+x).join('\n'),ttShort=(l,n=60)=>ttList(l.slice(0,n))+(l.length>n?`\n- and ${l.length-n} more`:'');
function ttTaskText(a){
  const T=TT,t=ttTask(a),rest=T.tasks.filter(x=>x!==t&&x.st!=='done');
  return `Your task, ${TMR.name(t)}:\n\n${t.task}\n\nYou alone own these files and folders. Change nothing else:\n${ttList(t.files)}`
    +(T.facts?'\n\nWhat all builders must know:\n'+T.facts:'')
    +(rest.length?'\n\nWho owns what else:\n'+ttList(rest.map(x=>{const b=ttHands(x.id);return`${TMR.name(x)}${b?', '+TMR.who(b):''}: ${x.files.join(', ')}`;})):'')
    +'\n\nYour folder is your own copy of the project: '+a.dir
    +(T.setup?`\nThe command that installs what the project needs is: ${T.setup}. `+(a.setup&&!a.setup.ok?'Nova ran it here, and it failed. The end of its output:\n'+a.setup.out:'Nova ran it here once.'):'')
    +(T.check?`\nWhen you hand in, Nova runs this check: ${T.check}`:'');}

/* ---- an agent that stops: its window or program is gone, or it does nothing any more. Opened again twice, with its task
   and its folder as they were; after that the one who opened it goes on without it ---- */
function ttLost(a){
  const T=TT,t=a.t;if(t){a.sid=SESSION_ID.test(t.sid||'')?t.sid:'';ttShutWindow(a);}
  TMR.lost(T,a);
  if(a.step==='merged'&&!TMR.holds(T,a)||a.step==='reported'&&!ttCounts(a)){ttLeave(a);ttFill();return;}
  /* the user can take as long as they want: that is no crash to count. The question stays, and the answer opens it again, or
     lets it go when its work is merged (ttIdle) */
  if(TMR.holds(T,a)){a.lost=true;log.info('agents','a team agent that waits for the user is gone',{role:a.role});ttPaint();ttFill();return;}
  /* it is opened again on Resume, and that is no try */
  if(T.paused){a.lost=true;a.paused=false;log.info('agents','a team agent is gone in a pause',{role:a.role});ttPaint();return;}
  if(a.opens>=TT_AGAIN){if(a.role==='orchestrator'){toast('The orchestrator stopped working, so the team stopped.',6000);ttStop();}else ttEnd(a,'It stopped working, and opening it again did not help.',true);return;}
  a.opens++;a.lost=true;log.info('agents','a team agent is opened again',{role:a.role,n:a.opens});
  const o=T.agents.find(x=>x.id===a.opener);if(o)ttSend(o,{kind:'note',from:'',text:TMR.who(a)+' stopped before it was done. Nova opens it again.'});
  ttPaint();ttFill();}
/* a review that was handed in while the others still read: it counts when they are done */
const ttCounts=a=>TT.agents.find(b=>b.id===a.opener)?.step==='review';
/* its box begins with what it must know */
function ttBrief(a){
  a.lost=a.low=false;const rest=a.box.filter(m=>m.kind!=='again'&&m.text!==a.last);a.box=[];
  TMR.send(TT,a,{kind:'again',from:'',text:ttWhere(a)});a.box.push(...rest);}
async function ttReopen(a){
  const T=TT;ttBrief(a);
  /* the session that did not work twice is left alone */
  if(!await ttWindow(a,a.opens<2?a.sid:'')&&TT===T&&T.st==='run'&&TMR.live(a))ttLost(a);}
/* what an agent that starts new must know */
function ttWhere(a){
  const T=TT,t=ttTask(a),head='Your window was opened again. '+(a.dir?'The files in your folder are as they were.':'The team is still at work.')+'\n\n';
  if(a.role==='orchestrator')return head+`The goal, from the user:\n${T.goal}\n\n`+(T.earlier?`What the team did before:\n${T.earlier}\n\n`:'')+(T.tasks.length?'Your plan so far:\n'+ttList(T.tasks.map(x=>TMR.name(x)+': '+(x.st==='done'?'merged':x.decide?'it waits for your decision':x.held?'nobody works on it until you say so':x.st==='now'?'at work':'next')))+(T.facts?'\n\nThe facts you gave:\n'+T.facts:'')+'\n\nThe last thing Nova told you:\n'+a.last+'\n\nCall get_work to go on.':'You have no plan yet.');
  if(a.role==='git'&&T.job?.g===a&&T.job.anew)return'Your window was opened again. Nova was restarted, so the merge was begun again, and what you changed in the merge folder is gone. Do it again.\n\n'+a.last;
  if(a.role==='reviewer'&&a.step==='reported')return head+'Your review is handed in. Call get_work and wait: the next version may come.';
  if(a.role==='git'&&T.job?.g===a&&a.last!==T.job.text)return head+T.job.text+'\n\nThe last thing Nova told you:\n'+a.last;
  if(a.role!=='builder')return head+a.last;
  const full=ttTaskText(a);return head+full+(a.last.endsWith(full)?'':'\n\nThe last thing Nova told you:\n'+a.last)+(a.step==='building'||a.step==='fixing'||a.ask?'':'\n\nYour work is handed in. Call get_work and wait.');}
/* closes a's window. What its call waited for does not come any more */
function ttShutWindow(a,word='Stop here.'){
  const t=a.t;if(!t)return;tmSay(t,word);brLeave(t);a.t=null;if(tiles.includes(t)&&!t.el.classList.contains('closing'))setTimeout(()=>{if(tiles.includes(t)&&!t.el.classList.contains('closing'))closeTile(t);});}
/* a has nothing left to do: its window closes and its place is free. A builder's folder goes too, when its work is merged */
function ttLeave(a){
  const T=TT;if(!TMR.live(a))return;a.gone=true;a.waits=a.said='';a.mark++;ttGone(a);ttShutWindow(a,'Your work is done. Stop here.');
  if(a.role==='builder')(T.leaving??=[]).push(ttTree(T,a.id));ttPaint();}
/* a git reviewer from before a restart, whose merge did not clash this time or does not come any more */
function ttSpare(T){for(const g of T.agents)if(g.role==='git'&&TMR.live(g)&&T.job?.g!==g&&!(g.task?T.queue.some(b=>b.task===g.task):T.finish))ttLeave(g);}
/* removes a worktree, once its programs are gone. false: it holds work that is not merged, and stays */
async function ttTree(T,name,force=false){
  if(!T.trees.has(name))return null;await ttWait(TT_MS.pause);
  try{const r=await ttTries(T,()=>desktop.nova.teamRemove(T.cwd,T.id,name,force),5);if(r.gone)T.trees.delete(name);return r;}catch{return null;}}
/* a ends with its work not done. why: one or two sentences for the one who opened it; '' tells nobody. crash: it was not the
   user who stopped it */
function ttEnd(a,why,crash=false){
  const T=TT;if(!TMR.live(a))return;
  /* stopping a builder stops its reviewers */
  for(const r of ttReviewers(a))ttEnd(r,'');
  const t=ttTask(a),b=T.agents.find(x=>x.id===a.opener),name=TMR.who(a);a.step='stopped';a.waits=a.said='';a.lost=a.low=a.ask=false;a.mark++;ttGone(a);ttShutWindow(a,'You were stopped. Stop here.');
  log.info('agents','a team agent ended',{role:a.role,crash});
  if(a.role==='git'){if(why&&T.job?.g===a)ttJobFail(T,T.job,'The git reviewer is gone. '+why);return;}
  if(a.role==='builder'){
    T.queue=T.queue.filter(x=>x!==a);if(T.job?.a===a)ttJobOff(T,T.job);ttSpare(T);
    if(t&&t.st!=='done'){Object.assign(t,{st:'next',by:'',held:true,round:0,decide:''});
      if(why)ttSend(b,{kind:'gone',from:'',text:`${name} is gone. ${why}\n\n${TMR.name(t)} is free again, and nobody works on it now. Give it to a new builder with change_task, or change your plan with set_plan.${a.dir?' What was done is not merged. It is still in '+a.dir+'.':''}`});}
    return;}
  if(!why||!TMR.live(b)||b.step!=='review')return;
  if(ttReviewers(b).length){ttVerdict(b);return;}
  if(crash)t.unread=(t.unread||0)+1;
  if(crash&&t.unread>=2){ttWork(b,'Your reviewers stopped working twice. The orchestrator decides what happens with your work. Call get_work and wait.','notice');ttDecide(t,'review','Its reviewers stopped working twice, so nobody checked it.');return;}
  t.round=Math.max(0,t.round-1);b.ask=true;ttWork(b,`${name} is gone. ${why} Call open_reviewers again to open another one.`,'notice');}
/* Stop: one agent, or all of them. how: what becomes of the merged work (put, keep or drop; ttAskStop asked, part 3242) */
function ttStop(a=null,why='The user stopped it.',how=''){
  const T=TT;if(!T||ttOver())return;
  if(a&&a.role!=='orchestrator'){if(a.step==='merged'||a.step==='reported')ttLeave(a);else ttEnd(a,why);ttFill();ttPaint();return;}
  if(how==='drop')for(const x of T.agents)if(x.step==='merged')ttLeave(x);
  T.st='stopped';T.halted=true;T.how=how;ttForget(T);teamDone(T);T.finish=false;T.queue=[];ttDrop(T);if(T.ship?.st!=='run')T.ship=null;clearInterval(T.timer);TM.free=false;
  for(const x of T.agents){if(!TMR.live(x))continue;x.step='stopped';x.waits='';x.lost=x.low=x.ask=false;x.mark++;const t=x.t;if(!t)continue;if(t.tmHold)tmSay(t,'The user stopped the team. Stop here.');else if(tmLive(t)&&!tmPrompted(t))t.sess?.write('\x1b');brLeave(t);}
  /* what waits at the gate gives up now. Before the undo, which waits for a command that waits there */
  ttUngate(T);
  /* a merge that is not done goes back, so the merge folder holds only good work */
  T.ending=Promise.all([ttJobOff(T,T.job),T.putting]).then(()=>how==='put'?ttPutEnd(T):how==='drop'&&TT===T?ttDropEnd(T):how==='keep'&&TT===T?toast(TMR.keptLine(T.m),12000):null);log.info('agents','team stopped',{tasks:T.tasks.length,done:T.tasks.filter(t=>t.st==='done').length});ttPaint();ttEmpty(T);}
/* a team that is over closes with its last window (ttWindowGone). Without any it closes now, or no other could ever start */
function ttEmpty(T){setTimeout(()=>{if(TT===T&&ttOver()&&!T.agents.some(a=>a.t))ttAskClose();});}
/* the merge folder goes. git says what is in it: with force only what the user threw away, and nothing more, or what the
   project surely has; else only when nothing is lost */
async function ttMergeOut(T){
  let force=false;if(T.how==='drop'||T.st==='met')try{const s=await ttTries(T,()=>desktop.nova.teamAt(T.cwd,T.id,''));force=T.how==='drop'?s.head===T.head:s.put;}catch{}
  return ttTree(T,'m',force);}
/* the group goes with its windows. Folders with work that is not merged stay, and so does merged work that the project does
   not have, unless how says else (put, drop; ttAskClose asked, part 3242). stay: their names, dirs: the folders; kept and
   before: for the user, nothing tells them again. It waits for a command that still runs in the merge folder */
async function ttClose(how=''){
  const T=TT;if(!T)return null;const over=ttOver();if(!over)ttStop(null,undefined,how);else if(how&&how!==T.how){T.how=how;if(how==='put')T.ending=Promise.resolve(T.ending).then(()=>ttPutEnd(T));}ttForget(T);TT_CLOSING.add(T.id);for(const a of T.agents)ttShutWindow(a,'The user closed the team. Stop here.');clearInterval(T.timer);TM.free=false;TT=null;ttUndraw(T);
  return ttOut(T);}
/* the folders of T, which is over and is not TT any more */
async function ttOut(T){
  await T.ending;const stay=[];let m=null;
  for(const n of[...T.trees])if(n!=='m'&&!(await ttTree(T,n))?.gone)stay.push(n);
  if(T.trees.has('m')){if(T.how==='drop'||T.st==='met'||T.head===T.start||T.all===T.head)m=await ttMergeOut(T);if(!m?.gone)stay.push('m');}
  /* the project had it before Nova was closed, and nobody was told */
  if(T.st!=='met'&&T.head&&T.all===T.head&&T.head!==T.start)T.said.push(TMR.wasPut(T.work.length));
  const kept=TMR.add(T.kept,m?.kept,x=>x.at),before=T.put.length||T.cut?T.before||m?.before:null;
  const dirs=stay.map(n=>ttDir(T,n)).filter(Boolean),text=TMR.ended({said:T.said,stay:dirs,kept,before:before?[before]:[],shown:T.shown||[]});if(text)ttName(text,dirs);
  TT_CLOSING.delete(T.id);ttFree(T.id);
  log.info('agents','team closed',{stay:stay.length,kept:kept.length});return{stay,dirs,kept,before};}
/* an agent's window was closed, or its shell ended (tmGone) */
function ttWindowGone(a){
  const T=TT,t=a.t;brLeave(t);if(ttOver()){a.t=null;if(!T.agents.some(x=>x.t))ttAskClose();return;}
  if(!t.el.classList.contains('closing')){ttLost(a);return;}
  a.t=null;ttStop(a,'The user closed its window.');}

/* ---- once a second ---- */
const TT_REMIND={get:'Nova has something for you. Call the nova tool get_work.',answer:'Your turn ended, but another agent waits for your answer. Answer it with the nova tool answer.',plan:'Your turn ended without a plan. Go on, then call the nova tool set_plan.',decide:'Your turn ended, but a task waits for your decision. Call change_task, set_plan or accept.',
  goal:'Your turn ended, but every task is merged. If the whole goal is met, call the nova tool goal_met.',finish:'Your turn ended without handing in. If your work is done, call the nova tool finish_work now. If not, go on with it.',reviewers:'Your turn ended, but your work waits for its review. Call the nova tool open_reviewers.'};
/* a program that works draws for this many seconds in a row; and its first prompt is gone when it was not there as often */
const TT_WORKS=5,TT_GONE=3;
function ttTick(){
  const T=TT;if(!T||T.st!=='run')return;
  /* paused: only new questions are looked for. Nobody is reminded, called stuck or opened again */
  for(const a of[...T.agents])if(a.t&&TMR.live(a)){ttProgram(a);if(!T.paused)ttWatch(a);}
  if(T.paused){ttPaint();return;}
  /* what waited for the user may go on now, also when their answer went straight to the program */
  ttIdle();ttMerge();T.allWait=ttAllWait(T);ttFill();ttPaint();}
/* a did not read the user's next goal yet (ttNextGoal) */
const ttUnread=a=>!!TT.earlier&&a.role==='orchestrator'&&a.box.some(m=>m.kind==='work');
/* a line can be typed into window t now: it rests, nothing there could be answered by it, and the user is not in it */
const ttClear=t=>tmRests(t)&&!ttEnded(t)&&!tmMenu(t)&&!tmPrompted(t)&&!tmKeys(t);
function ttWatch(a){
  const t=a.t,next=ttUnread(a);if(t.tmHold){a.quiet=0;a.since=Date.now();return;}
  /* it works again, or the user is there: nobody has to look any more, before it did nothing for as long once more. A window
     that shows or gets another size draws its prompt again, which looks like work for a moment: that is none */
  a.busy=tmRests(t)?0:(a.busy||0)+1;
  if((a.looked||a.stalled)&&(a.busy>=TT_WORKS||(t.tmKeyAt||0)>a.looked)){a.looked=a.stalled=false;a.quiet=0;}
  a.quiet=tmRests(t)?a.quiet+1:t.state==='busy'&&a.busy<TT_WORKS&&t.ag?.st!=='working'&&t.aiSt!=='working'?a.quiet:0;const owes=TMR.owes(TT,a);
  const w=TMR.stuck({secs:a.quiet,slow:t.ai==='open',ended:ttEnded(t),met:!!t.tmMet,user:TMR.asking(a)||(next?tmMenu(t)||tmPrompted(t):tmAsking(t)),owes,/* the first line about a next goal needs no more than at Send */stop:next&&!a.told||tmStopped(t,a.since,next),keys:tmKeys(t),told:a.told});
  if(w==='reopen')ttLost(a);
  else if(w==='remind'){a.told=1;a.quiet=0;a.since=Date.now();log.info('agents','a team agent reminded',{role:a.role});tmType(t,TT_REMIND[owes]);}
  /* only the user can see what it is */
  else if(w==='look'&&!a.looked){a.looked=Date.now();tmNote(t,'the team needs you');}}

/* ---- the calls that are the engine's own ---- */
const TT_LATER='Nova looks at it now. Call get_work and wait.';
const ttNo=(a,why)=>{tmSay(a.t,why,true);},ttText=v=>String(v??'').trim();
/* a asks for work, there is none, and it still owes something: it is told what, or it would wait for itself, and who asked it
   with it. After TT_DUE times in a row that does not help: it waits, and the user is called */
function ttDue(a){
  const T=TT;if(T.st!=='run')return;const owes=TMR.owes(T,a);if(!owes||owes==='get'){a.due=0;a.stalled=false;return;}
  a.due=(a.due||0)+1;if(a.due>TT_DUE){a.stalled=true;if(a.due===TT_DUE+1)tmNote(a.t,'the team needs you');return;}
  tmSay(a.t,'There is no new work for you. '+{
    answer:()=>'First answer what you were asked, with answer:\n\n'+T.asks.filter(q=>q.st==='open'&&q.to===a.id).map(q=>`Question ${q.id} from ${TMR.who(T.agents.find(x=>x.id===q.from))}:\n${q.text}`).join('\n\n'),
    plan:()=>'The team waits for your plan: call set_plan.',
    decide:()=>'These tasks wait for you:\n'+ttList(T.tasks.filter(t=>t.decide||t.held).map(t=>TMR.name(t)+(t.held?': nobody works on it. Give it to a new builder with change_task, or change your plan with set_plan.':`: it waits for your decision. Call change_task or set_plan${t.decide==='rounds'||t.decide==='review'?', or accept with your reason':''}.`))),
    goal:()=>'Every task is merged. If the whole goal is met, call goal_met. If something is missing, add it with set_plan.',
    reviewers:()=>'Your work waits for its review: call open_reviewers and say what to look at.',
    finish:()=>'You have not handed in yet. Go on, and call finish_work when you are done. The last thing Nova told you:\n\n'+a.last}[owes]());}
/* the orchestrator says that the user wrote it new work after the goal was met. That they sent something, and that this turn began with it, is Nova's
   to know (TMR.nextMay), and each call uses up what they sent before it. The hooks are read first: what came just now counts too. A program whose hooks
   Nova does not hear (OpenCode, or none installed) says nothing of its turns: there a message stays open until it is used. The round then begins as with Send,
   and this call has the goal as its answer */
async function ttNextCall(a,goal){
  const T=TT,t=a.t,h=t.tmHold,read=await ckHooksRead(),may=x=>TMR.nextMay({won:TMR.won(T),nexting:!!T.nexting,...x});let why;
  /* the round that Send began meanwhile: its goal comes with get_work */
  if(TT!==T)why=may({won:true,nexting:true});
  else{why=may({sent:t.tmSentAt||0,met:T.metAt||0,stop:t.tmEnded||0,used:T.nextAt||0,began:!t.tmHears||!!read&&!!t.tmSentIn});T.nextAt=Date.now();}
  const ok=!why&&await ttNextStart(goal,h);log.info('agents','next goal from the chat',{ok});
  /* the card at the end can have been opened meanwhile: its buttons go on again */
  if(!ok&&TT===T)ttPaint();
  if(!ok&&t.tmHold===h)tmSay(t,why||'The next goal did not start. Tell the user to click "What is next?" in the team.',true);}
/* every call of the team's agents (tmCall, part 136) */
function ttCall(a,tool,x){
  const T=TT,t=a.t;Object.assign(a,{told:0,quiet:0,looked:false,since:Date.now()});if(tool!=='get_work'){a.due=0;a.stalled=false;}
  if(ttOver()){
    TMR.called(T,a,t.tmHold.n);const o=a.role==='orchestrator'&&T.st==='met';
    if(o&&TMR.won(T)&&tool==='next_goal'){ttNextCall(a,ttText(x.goal));return;}
    if(o&&TMR.won(T)&&!['get_work','ship'].includes(tool)){ttNo(a,'The goal is met, and nothing was changed. New work starts only when the user writes it to you here and you call next_goal with it, or when they click "What is next?" in the team and send it there. Tell the user that, and stop.');return;}
    /* while Nova looks whether a next goal can begin, a get_work waits for it (ttNextStart) */
    if(o&&tool==='ship')ttShip(a,ttText(x.message));else if(!(o&&tool==='get_work'&&(ttTake(a,true)||T.nexting)))tmSay(t,T.st==='met'?'The goal is met'+(o?', and the user sees your summary':'')+'. Stop here.':'This team was stopped. Stop here.');
    return;}
  /* a call from before it read the next goal (ttNextGoal) is about the last one: it does nothing for this one */
  if(tool!=='get_work'&&ttUnread(a))return ttNo(a,'The user has a next goal for this team, and you made this call before you read it. Nothing was done. Call get_work.');
  /* it calls again: what its program asked is answered, most of the time */
  if(T.asks.some(q=>q.st==='open'&&q.kind==='program'&&q.from===a.id))ttProgram(a);
  if(T.paused&&tool!=='ask_user'){ttKeepBack(a,{tool,x});return;}
  /* a builder's mockups first, and only then what it calls for: until then a second call does not take its place (tmCall) */
  const h=t.tmHold,ask=tool==='ask_user';
  /* moves: its folder gets the merged work of the others for its next task (ttReuse), so what comes into it is not its own */
  const moves=T.job?.kind==='next'&&T.job.a===a;
  if(!a.mocks||(moves||TMR.holds(T,a))&&!ask){ttCalled(a,tool,x,null);return;}
  /* an answer of the user's that it has not read comes first: what it asks or saved can be from before that. It can also come back
     while Nova looks (ttBack) */
  const unread=()=>!TMR.holds(T,a)&&a.box.some(m=>m.from==='user'),first=()=>{
    if(!ask){ttCalled(a,tool,x,null);return;}
    TMR.called(T,a,h.n);ttReply({to:a,n:h.n,say:TMR.answerFirst(a,h.n)});};
  if(unread()){if(T.paused)ttKeepBack(a,{tool,x});else first();return;}
  if(moves){ttCalled(a,tool,x,null);return;}
  h.look={tool,x};
  ttMocks(a,ask?ttQuestion(x):null).then(l=>{h.look=null;if(TT===T&&a.t===t&&t.tmHold===h){
    /* paused meanwhile: it is held too, but for a question to the user. One that an unread answer comes before is held as well */
    const was=unread();if(T.paused&&(was||!l&&!ask)&&!ttOver())ttKeepBack(a,{tool,x});else if(was)first();else ttCalled(a,tool,x,l);}});}
/* fresh: the mockups that the user is asked about now (ttMocks), or null */
function ttCalled(a,tool,x,fresh){
  const T=TT,q=TMR.holds(T,a),n=a.t.tmHold.n;
  if(tool!=='ask_user'&&(q||fresh)){TMR.called(T,a,n);if(q)Object.assign(q,{n,tool});else ttAsk(a,{kind:'mockups',tool},fresh);return;}
  /* it read that its work is approved (ttSure): this call says whether it goes on with it */
  if(a.sure&&!a.box.some(m=>m.kind!=='note')){
    if(tool==='get_work'){a.sure=false;ttMerge();}
    else if(tool==='finish_work'){T.queue=T.queue.filter(b=>b!==a);a.sure=false;a.step='building';}}
  if(ttTalk(a,tool,x))return;
  const f=TT_TOOLS[a.role][tool];if(f)f(a,x,fresh);else ttNo(a,'That cannot be done now. Call get_work.');}
const ttQuestion=x=>({text:ttText(x.question),choices:(Array.isArray(x.choices)?x.choices:[]).map(ttText).filter(Boolean)});
/* the tools of all roles, then each role's own */
const TT_ALL={ask_user:(a,x,fresh)=>ttAsk(a,{kind:'ask',tool:'ask_user',...ttQuestion(x)},fresh)};
const TT_TOOLS={
  orchestrator:{...TT_ALL,set_plan:ttPlan,give_file:ttGiveFile,change_task:ttChange,accept:ttAccept,goal_met:ttDone,ship:a=>ttNo(a,'The work is not in the project yet. Call goal_met first, when every task is merged, and then ship.')},
  builder:{...TT_ALL,finish_work:ttFinish,open_reviewers:ttLooks},reviewer:{...TT_ALL,finish_work:ttReport},git:{...TT_ALL,finish_work:ttSolved}};

/* ---- waiting for the user: an agent called ask_user, saved mockups without a question, or its own program asks. Only that
   agent stops: its call is held (TMR.holds), also every later one, until ttAnswer. The questions are in T.asks (TMR.askUser
   says what is on them), so they outlive the call, the program and the window ---- */
/* a note or a notice to those who know of question q */
function ttTell(q,kind,text){for(const id of q.told||[]){const b=TT.agents.find(a=>a.id===id);if(TMR.live(b))ttSend(b,{kind,from:'',text});}}
/* every mockup in a's folder, or null when Nova could not look */
async function ttMockups(T,a){try{return await T.git(()=>desktop.nova.teamMockups(a.dir));}catch{log.warn('agents','mockups could not be looked for');return null;}}
/* the team writes mockups into the project while run goes on: at, their files there, or the folder they go into, and then known gives the files from
   what run gave: the user's own beside them are not kept from the preview. It does not open by itself for these (ttPickHas, part 3246), and it hears of
   a file only a while after it was written. After that they are files as any other */
const TT_LAYS=8000;
async function ttLays(T,at,run,known){
  const l={at,till:Infinity};T.lays=[...(T.lays||[]).filter(l=>l.till>Date.now()),l];try{const r=await run();if(known)l.at=known(r);return r;}finally{l.till=Date.now()+TT_LAYS;}}
/* the mockups in a's folder that the user is asked about now (TMR.mockPick; ask: a's own question, or null), with their copies in
   the project: {files}, or null */
async function ttMocks(a,ask){
  const T=TT,all=await ttMockups(T,a);if(!all)return null;
  /* Nova could not look when its task began: what is there now counts as asked about */
  if(!a.mocked){a.mocked=all;return null;}
  const l=TMR.mockPick(a.mocked,all,ask);let copies=[];if(!l.length)return null;
  const to=TMR.folder(ttTask(a)||{id:a.id});
  try{copies=await T.git(()=>ttLays(T,['mockups/'+to],()=>desktop.nova.teamMockupsCopy(a.dir,l,T.cwd,to),r=>r.map(c=>c.at)));}catch{log.warn('agents','mockups could not be copied');}
  return{files:l.map(file=>({file,at:copies.find(c=>c.file===file)?.at||''}))};}
function ttAsk(a,x,fresh){
  const T=TT,t=a.t,r=TMR.askUser(T,a,t.tmHold.n,{...x,files:fresh?.files,at:Date.now()});
  if(!r.ok)return ttNo(a,r.why);if(r.say){ttReply({to:a,n:t.tmHold.n,say:r.say});return;}
  if(fresh)a.mocked=TMR.add(a.mocked,fresh.files.map(f=>f.file));if(r.again){ttPaint();return;}
  const q=r.q,n=q.files.length;q.told=TMR.tells(T,a).map(b=>b.id);log.info('agents','a team agent asks the user',{role:a.role,kind:q.kind,choices:q.choices.length,mockups:n});
  ttTell(q,'notice',`${TMR.who(a)} waits for the user${n?`: ${n} ${n===1?'mockup to look at':'mockups to choose from'}`:''}.${q.kind==='ask'?' It asked:\n'+q.text:''}\n\nThe others go on, and you hear the answer. Call get_work.`);
  for(const f of fresh?.files||[])if(f.at)T.shown=TMR.add(T.shown||[],[f.at.split('/').slice(0,2).join('/')]);
  tmNote(t,'the team needs you');ttPaint();}
/* the user's answer to question id: pick, a choice by its place in the list, and text, words of their own; one of them or
   both. e is the event of their click or key, and only a real one counts; the second half of a double click does not, since
   another question may be in the same place by then. Nor does one that comes right after the question came, moved or changed: what
   it was aimed at was something else. On the board that time runs from the draw. true: it is on its way */
const TT_TWICE=600;
/* that answer as its card says it: the words of the choice as they are on its button, or the user's own */
function ttSaid(id,{pick,text}){
  const c=TMR.calls(TT).find(c=>c.id===id),one=Number.isInteger(pick)&&c?.choices[pick]||'',own=ttText(text);return(c?.kind==='mockups'&&pick===c.choices.length-1&&own||one||own).replace(/\s+/g,' ').slice(0,80).trim();}
/* the browser asks the user whether a may use site, or ('') does not any more: it was answered, or nobody waits for that */
let TT_SITE=0;
function ttSite(a,site){a.site=site?{id:'site'+ ++TT_SITE,site,at:Date.now()}:null;if(site)tmNote(a.t,'the team needs you');ttPaint();}
/* every open one goes, and its agent goes on without the site: a pause, or the browser is off for agents */
function ttSitesOff(){for(const a of TT?.agents||[])if(a.site)a.t?.brCard?.();}
function ttAnswer(e,id,x={}){
  const T=TT;if(!T||T.st!=='run'||e?.isTrusted!==true)return false;
  const words=ttSaid(id,x);
  if(e.detail>1||Date.now()-Math.max(T.answered||0,T.asked?.[id]?.at||0,T.el?T.drawn?.[id]?.at??Infinity:0)<TT_TWICE){log.info('agents','repeat answer ignored');return false;}
  /* about a site: the browser has the answer, and the agent's call goes on */
  const w=T.agents.find(a=>a.site?.id===id);
  if(w){const k=['yes','always','no'][x.pick];if(!k||!w.t?.brTake?.(e,k))return false;w.said=words;T.answered=Date.now();ttPaint();return true;}
  const q=T.asks.find(q=>q.id===id&&q.to==='user'),a=q&&T.agents.find(a=>a.id===q.from);
  if(q?.kind==='program'&&q.st==='open'){
    /* the cockpit reads the screen again and refuses when the question changed. One it cannot read is answered in its window.
       Words are typed with Enter, and in a menu Enter takes the choice that is marked: there only a choice counts */
    const own=ttText(x.text),said=own||(Number.isInteger(x.pick)?q.choices[x.pick]:'')||'';
    if(own&&!q.own){toast('Pick one of the choices, or answer in its window.',4000);return false;}
    const ok=!!said&&!!q.key&&!!a.t&&ckTryAnswer(a.t,q.key,own?{text:own,words:true}:{opt:q.keys[x.pick]});
    if(ok){a.said=words;T.answered=Date.now();ttProgram(a,said);}return ok;}
  const kind=q?.kind,since=q?.at,r=TMR.settle(T,id,x);if(!r.ok){toast(r.why,4000);return false;}
  log.info('agents','the user answered a team agent',{role:a.role,kind,seconds:Math.round((Date.now()-since)/1000)});
  a.said=words;ttAnswered(a,q,r,`The user answered ${TMR.who(a)}:\n${r.said}`);return true;}
/* q, a's question, is settled (r, what settle gave): it goes to a, and says to those who know of it */
function ttAnswered(a,q,r,says){
  const T=TT;T.answered=Date.now();a.quiet=a.told=0;ttTell(q,'notice',says);ttReply(r);
  if(T.paused&&!T.heldSaid){T.heldSaid=true;toast('The team is paused. The agent gets your answer when you click Resume.',5000);}
  if(a.role==='builder'&&['checking','review','merging'].includes(a.step)){a.heard=true;if(T.queue.includes(a))ttSure(a);}
  ttIdle();ttFill();ttPaint();}
/* since when the agent in window t waits for the user's answer (ms), or 0 */
const ttAskedAt=t=>{const a=ttOf(t);return a&&TMR.holds(TT,a)?.at||0;};
/* the user sent words of their own to the agent in window t, typed there or in its answer tray (ckTyped, ckAnswer, aiHook), while
   its question waits: that is their answer. The agent has the words, so Nova only ends the question, and the agent asks again when they
   were about something else. Words sent right as the question came were not about it. Without a question they end a call that only waits
   (ttWords) */
function ttHeard(t){
  const T=TT,a=ttOf(t);if(!a||T.st!=='run')return;const q=TMR.holds(T,a);if(!q){ttWords(a);return;}if(Date.now()-q.at<TT_TWICE)return;
  const kind=q.kind,since=q.at,r=TMR.settle(T,q.id,{inWindow:true});if(!r.ok)return;
  log.info('agents','the user answered a team agent in its window',{role:a.role,kind,seconds:Math.round((Date.now()-since)/1000)});
  /* Nova does not know the words, and the ones on the card answered an earlier question */
  a.said='';ttAnswered(a,q,r,`The user answered ${TMR.who(a)} in its window. It has the answer, and you do not see the words.`);}
/* the open question about mockups that has the one at path, a file in the project: {t, the asker's window, id, pick}, or null.
   Send in the preview answers it (part 470) */
function ttMockOf(path){
  const T=TT,same=f=>f.at&&[T.cwd,...f.at.split('/')].join(FS.sep).toLowerCase()===String(path||'').toLowerCase();if(T?.st!=='run')return null;
  for(const q of T.asks)if(q.to==='user'&&q.st==='open'&&q.kind==='mockups'){
    const f=q.files.find(same),pick=f?q.choices.indexOf(f.file):-1,t=T.agents.find(a=>a.id===q.from)?.t;if(pick>=0&&t)return{t,id:q.id,pick};}
  return null;}
/* b's work is approved, but the user answered b since it handed that in: it says first whether the answer changes its work */
function ttSure(b){
  b.sure=true;ttWork(b,'Your work is approved, and Nova merges it next. But the user answered you after you handed it in. If the answer changes your work, make the change now and call finish_work: it is checked and reviewed again. If not, call get_work, and it is merged as it is.','notice');}
/* what a's own program asks (a permission, a sign-in), as the cockpit or its hook tells it, comes and goes by itself. It
   holds no call. said: the answer, when it was given in Nova. Its first prompt, whether to trust the folder (tmTrust), is
   read off its window until it calls. It comes before what the cockpit reads there, and Nova gives no way to answer it */
function ttProgram(a,said=''){
  const T=TT,t=a.t,k=t.ag?.ask,hook=!k||k.kind==='hook',first=t.tmMet?null:tmTrust(t);let was=T.asks.find(q=>q.st==='open'&&q.kind==='program'&&q.from===a.id);
  if(first){
    a.off=0;t.tmFirstAt=Date.now();if(was?.key==='first')return;const x={kind:'program',text:TMR.first(tmName(t),first.no),choices:[],keys:[],key:'first',own:false,at:Date.now()};
    if(was){Object.assign(was,{text:x.text,choices:[],keys:[],key:x.key,own:false});ttPaint();return;}
    const q=TMR.askUser(T,a,null,x).q;q.told=TMR.tells(T,a).map(b=>b.id);log.info('agents',"a team agent's program asks whether to trust the folder",{role:a.role});
    ttTell(q,'notice',`${TMR.who(a)} waits for the user: its program asks whether to trust the folder, and only the user can answer that.\n\nThe others go on, and you hear when it is answered. Call get_work.`);
    if(!tmAsking(t))tmNote(t,'the team needs you');ttPaint();return;}
  /* a window that is drawn again can be without it for a moment */
  if(was?.key==='first'&&!t.tmMet&&++a.off<TT_GONE)return;
  /* while a call waits, a question in the words of its last reply is none, nor is one from before a next goal that it did not read */
  const is=tmAsking(t)&&!(t.tmHold&&!hook&&!k.menu)&&!(ttUnread(a)&&!tmMenu(t)),key=is&&!hook?t.ag.askKey||'':'',own=!!key&&!k.menu;
  if(!is&&!was||is&&was&&(was.key===key||!key))return;
  const opts=key&&!k.items?k.opts||[]:[],x={kind:'program',text:key&&k.q||TMR.INSIDE,choices:opts.map(o=>String(o.t||o.label||o.k)),keys:opts.map(o=>String(o.k)),key,own,at:Date.now()};
  /* now it can be read: still the same one */
  if(is&&was&&!was.key){Object.assign(was,{text:x.text,choices:x.choices,keys:x.keys,key,own});ttPaint();return;}
  if(was){if(!said)a.said='';TMR.end(T,was);a.quiet=a.told=0;ttTell(was,'notice',said?`The user answered what the program of ${TMR.who(a)} asked:\n${said}`:`${TMR.who(a)} goes on: what its program asked is answered.`);}
  if(is){const q=TMR.askUser(T,a,null,x).q;q.told=TMR.tells(T,a).map(b=>b.id);log.info('agents',"a team agent's program asks the user",{role:a.role});
    ttTell(q,'notice',`${TMR.who(a)} waits for the user: its program asks something, such as for a permission.${key?' It asks:\n'+q.text:''}\n\nThe others go on, and you hear when it is answered. Call get_work.`);}
  ttPaint();}
/* what the cockpit's buttons may not answer: the first prompt of an agent's program */
const ttFirst=t=>!!ttOf(t)&&!t.tmMet&&!!tmTrust(t);
/* the state of window t as the tree has it, or null: it is no agent's, its program failed or is gone (the tree does not know
   that), or the user writes to the orchestrator after the end. q: the question that is open. long: the orchestrator's word at the end,
   which is cut where it has no room */
function ttWord(t){
  const a=ttOf(t),st=t.ag?.st;if(!a||st==='failed'||st==='ended'||ttOver()&&!t.tmHold&&(st==='working'||st==='waiting'))return null;
  const x=TMR.word(TT,a);
  return{...x,long:TMR.won(TT)&&a.role==='orchestrator'&&x.st==='done',q:a.waits==='user'&&TMR.asks(TT).find(q=>q.agent===a.id)?.text||''};}
/* the team is over, and nobody waits for an answer any more */
function ttDrop(T){for(const q of T.asks)if(q.st==='open'&&q.to==='user')TMR.end(T,q);}
/* somebody asks the user, and everyone else only waits */
function ttAllWait(T){
  const l=T.agents.filter(a=>TMR.live(a)&&!ttHeld(a)&&(a.step!=='merged'||TMR.asking(a))),rests=a=>{const h=a.t?.tmHold;return a.step!=='checking'&&!!h&&!h.look&&(h.tool==='get_work'||h.tool==='ask_opener');};
  return l.some(TMR.asking)&&(!T.job||!!T.job.g)&&!T.filling&&l.every(a=>TMR.asking(a)||rests(a));}

/* ---- the plan ---- */
const ttMerging=id=>{const b=ttHands(id);return b?.step==='merging'&&!ttTask(b).decide;};
function ttPlan(a,x){
  const T=TT;if(T.finish)return ttNo(a,'Nova puts the work into the project now. Call get_work and wait.');
  const r=TMR.replan(T.tasks,x.tasks);if(!r.ok){T.refused=true;ttNo(a,r.why);log.info('agents','team plan refused');ttPaint();return;}
  const late=[...r.gone,...r.changed].filter(ttMerging);if(late.length)return ttNo(a,`${late.map(id=>TMR.name(T.tasks.find(t=>t.id===id))).join(' and ')}: approved, and being merged now. Leave it as it is in your plan, or call get_work and wait until it is merged.`);
  const out=r.gone.map(ttHands).filter(Boolean),facts=ttText(x.goal_facts),news=facts&&T.facts&&facts!==T.facts;ttKeepTasks(r.tasks);T.facts=facts||T.facts;
  for(const b of out)if(ttHeld(b))ttUnheld(b);else ttEnd(b,'');
  for(const t of T.tasks)t.held=false;
  for(const id of r.changed)ttRetask(T.tasks.find(t=>t.id===id));
  for(const b of T.agents.filter(b=>b.role==='builder'&&b.t&&b.step!=='merged'&&TMR.live(b))){
    if(r.files.includes(b.task))ttSend(b,{kind:'note',from:'',text:'You own these files and folders now:\n'+ttList(ttTask(b).files)});
    if(news)ttSend(b,{kind:'note',from:'',text:'What all builders must know has changed:\n'+T.facts});}
  const wait=T.tasks.filter(t=>t.decide);log.info('agents','team plan',{tasks:T.tasks.length});
  tmSay(a.t,`Nova has your plan, ${T.tasks.length} ${T.tasks.length===1?'task':'tasks'}, and opens a builder for each that can start. Call get_work to wait for what comes.`
    +(r.stays.length?`\n\nThese are merged already and stay as they were: ${r.stays.join(', ')}. If there is more to do there, add a task with a new id.`:'')+(wait.length?`\n\nThese still wait for your decision: ${wait.map(TMR.name).join(', ')}.`:''));
  ttIdle();ttAllDone();ttFill();ttPaint();}
function ttGiveFile(a,x){
  const T=TT,r=TMR.give(T.tasks,x.task,x.files);if(!r.ok)return ttNo(a,r.why);ttKeepTasks(r.tasks);
  const t=T.tasks.find(t=>t.id===ttText(x.task)),b=ttHands(t.id);if(b?.t)ttSend(b,{kind:'note',from:'',text:'You own these files and folders now:\n'+ttList(t.files)});
  tmSay(a.t,`${TMR.name(t)} owns: ${t.files.join(', ')}.${b?.t?' Its builder gets a note about it.':''}`);ttPaint();}
/* a task with a new text starts over: the builder that has it goes on in its folder, or a new one opens */
function ttRetask(t){
  Object.assign(t,{held:false,decide:'',left:null,review:null,round:0,fails:0,unread:0});const b=ttHands(t.id);if(!b||ttHeld(b)||b.step==='preparing')return;
  for(const r of ttReviewers(b))ttLeave(r);
  Object.assign(b,{ask:false,looks:null,round:0,opens:0,step:'building'});b.mark++;ttWork(b,'The orchestrator changed your task. What you did so far is still in your folder.\n\n'+ttTaskText(b));}
function ttChange(a,x){
  const T=TT,t=T.tasks.find(t=>t.id===ttText(x.task)),text=ttText(x.text);
  if(!t)return ttNo(a,'There is no task with this id in your plan.');if(!text)return ttNo(a,'The new text is empty.');
  if(t.st==='done')return ttNo(a,'This task is merged already. Add a new one with set_plan.');
  if(ttMerging(t.id))return ttNo(a,'This task is approved, and being merged now. Call get_work and wait.');
  t.task=text;ttRetask(t);tmSay(a.t,'The task has its new text. Call get_work to wait for what comes.');ttFill();ttPaint();}
function ttAccept(a,x){
  const T=TT,t=T.tasks.find(t=>t.id===ttText(x.task)),why=ttText(x.reason),b=t&&ttHands(t.id);
  if(!b||t.decide!=='rounds'&&t.decide!=='review')return ttNo(a,'There is no review of this task that waits for your decision.');
  if(!why)return ttNo(a,'Say why what is left can stay. The user reads it.');
  t.left={why,text:t.review?.text||''};t.decide='';tmSay(a.t,'Nova merges it as it is. The user sees your reason. Call get_work to wait for what comes.');log.info('agents','team work accepted',{problems:t.review?.n||0});ttApprove(b);}
/* a task waits for the orchestrator. why: rounds (the third review found problems), review (nobody could review it), clash (the
   git reviewer failed twice), merge (git refuses it) */
function ttDecide(t,why,text){
  t.decide=why;t.twice++;const can=why==='rounds'||why==='review';log.info('agents','the orchestrator decides',{why,n:t.twice});
  ttWork(ttLead(),`${TMR.name(t)} waits for your decision. ${text}\n\nYou can:\n`+ttList([
    'call change_task with a better text: the same builder goes on in its folder',
    'call set_plan without this task, and with one or more new ones in its place, each with a new id: new builders start from all that is merged by now',
    ...(can?['call accept with your reason, if what is left can stay: the user sees the reason']:[])])
    +(t.twice>1?'\n\nYou planned this task again before, and it still fails. Ask the user with ask_user what to do, before you decide.':''),'decide');ttPaint();}

/* ---- a builder hands in: its files, the check, then the review ---- */
async function ttFinish(a,x){
  const t=ttTask(a);
  if(!t||!(a.step==='building'||a.step==='fixing'||a.ask))return ttNo(a,t?.decide?'The orchestrator decides about your work first. Call get_work and wait.':'There is nothing to hand in now. Call get_work and wait.');
  a.result=ttText(x.result);a.ask=a.heard=false;a.opens=0;tmSay(a.t,TT_LATER);return ttCheck(a);}
/* what a handed in; also once more after a restart, when it was cut off */
async function ttCheck(a){
  const T=TT,H=desktop.nova,t=ttTask(a);a.step='checking';const m=++a.mark,ok=()=>TT===T&&T.st==='run'&&TMR.live(a)&&a.mark===m;ttPaint();
  const back=(text)=>{a.step=t.round?'fixing':'building';ttWork(a,text,'back');ttPaint();};
  try{
    const l=await T.git(()=>H.teamChanged(a.dir,a.base));if(!ok())return;
    /* what a check made and nobody owns is not held against the builder */
    const free=(l,made)=>TMR.outside(l,[...t.files,...made.filter(f=>!TMR.owner(T.tasks,f,t.id))]);
    const foreign=out=>{log.info('agents','team files outside',{n:out.length});back(`You changed files that are not yours:\n${ttShort(out.map(f=>{const o=TMR.owner(T.tasks,f,t.id),b=o&&ttHands(o.id);return f+': '+(o?`it belongs to ${TMR.name(o)}${b?', '+TMR.who(b):''}`:'nobody owns it');}))}\n\nPut them back as they were (git restore, or delete what is new). If you need one of them, ask the orchestrator for it with ask_opener. Then call finish_work again.`);},out=free(l,a.made||[]);
    if(out.length)return foreign(out);
    if(T.check){
      const r=await ttRun(T,a.dir,T.check,TT_MS.check,ok);if(!ok())return;
      if(!r.ok){
        t.fails++;back(`Nova ran the check of this project (${T.check}) on your work, and it failed. Fix that and call finish_work again. The end of its output:\n\n${r.out}`);
        if(t.fails%TM_STUCK===0)ttSend(ttLead(),{kind:'notice',from:'',text:`The project's check failed ${t.fails} times in a row on the work of ${TMR.who(a)}, ${TMR.name(t)}. It goes on with it. If the task is the reason, call change_task. The end of the output:\n\n${tailOf(r.out,20)}`});
        return;}}
    const v=await T.git(()=>H.teamSnapshot(a.dir)),now=await T.git(()=>H.teamChanged(a.dir,a.base));if(!ok())return;
    /* what came while the check ran: the check made it, or the builder went on. A file of another task goes back all the same;
       what nobody owns stays, and the reviewers and the orchestrator read that it is there */
    const more=free(now,a.made||[]),theirs=T.check?more.filter(f=>TMR.owner(T.tasks,f,t.id)):more;if(theirs.length)return foreign(theirs);
    a.made=TMR.outside(now,t.files);t.fails=0;a.ver=v;a.files=now;ttReview(a);ttPaint();
  }catch(e){if(ok())back('Nova could not look at your work. '+ttSay(e)+'\n\nIf you can put that right, do it and call finish_work again. If not, ask the orchestrator with ask_opener.');}}

/* ---- the review ---- */
/* the version is ready: the reviewers it had look again, or the builder opens some */
function ttReview(b){
  const T=TT,t=ttTask(b),l=ttReviewers(b),n=T.lim.reviewers;b.step='review';b.round=t.round+1;
  if(!l.length){b.ask=true;ttWork(b,`Nova looked at your work${T.check?', and the check passed':''}. It is time for the review: call open_reviewers and say what to look at. ${n===1?'One reviewer opens':`Up to ${n} reviewers open, one for each entry`}. Do not change a file until you have the review.`,'notice');return;}
  t.round=b.round;for(const r of l){r.step='reading';r.report=null;ttWork(r,ttReviewText(r,b));}}
function ttLooks(b,x){
  const l=[].concat(x.looks_at??[]).map(ttText).filter(Boolean);
  if(!b.ask)return ttNo(b,b.step==='review'?'Your reviewers are at work. Call get_work and wait.':'It is not time for the review yet. Call finish_work first.');
  if(!l.length)return ttNo(b,'Say what the reviewer is to look at.');
  b.ask=false;b.opens=0;b.looks=l;ttTask(b).round=b.round;ttAgent('reviewer',b.id,{task:b.task,dir:b.dir,step:'reading',waits:'place'});
  tmSay(b.t,'Your review is on its way. Do not change a file until you have it. Call get_work and wait.');ttFill();ttPaint();}
/* the first reviewer of a builder has its place. More of them open only if there is a place at this moment, or a team could
   wait for ever; what they were to look at goes to the first one then */
async function ttRead(r){
  const T=TT,b=T.agents.find(a=>a.id===r.opener),looks=[...b.looks],l=[r];r.look=looks.shift();
  while(looks.length&&TMR.place(T.agents.filter(a=>TMR.live(a)&&!ttHeld(a)),T.lim,'reviewer',b.id)==='ok'){
    const x=ttAgent('reviewer',b.id,{task:b.task,dir:b.dir,step:'reading'});
    if(!await ttFits(T,x)){T.agents=T.agents.filter(a=>a!==x);break;}
    if(TT!==T||!TMR.live(b))return;x.look=looks.shift();l.push(x);}
  const one=l.find(TMR.live);if(!one)return;one.look=[one.look,...looks].join('\n');
  for(const x of l)ttWork(x,ttReviewText(x,b));
  for(const x of l)if(TT===T&&T.st==='run'&&TMR.live(x)&&!await ttWindow(x)&&TT===T&&T.st==='run'&&TMR.live(x))ttLost(x);}
function ttReviewText(r,b){
  const T=TT,t=ttTask(b);
  return (t.round>1?`This is a new version of work you ${r.report===null&&r.seen?'reviewed':'did not see'} before.`+(r.seen?' Look at every problem you found then, and say in still how many of them are still there.':'')+'\n\n':'')
    +`Check this work of ${TMR.who(b)}, ${TMR.name(t)}:\n\n${t.task}\n\nWhat you look at:\n${r.look}\n\nThe files and folders the task owns:\n${ttList(t.files)}${T.facts?'\n\nWhat all builders were told:\n'+T.facts:''}`
    +`\n\nThe work is in this folder: ${b.dir}\nThe version: ${b.ver}. It began as ${b.base}.\n${b.files.length?'The files that changed:\n'+ttShort(b.files,200):'No file changed.'}${b.made?.length?`\nNobody owns these. They appeared while the check ran, now or in an earlier round. Look whether they belong in the project:\n${ttShort(b.made)}`:''}\n\nWhat the builder says it did:\n${b.result||'Nothing.'}${T.check?`\n\nNova ran the check of this project (${T.check}) on it, and it passed.`:''}`;}
function ttReport(r,x){
  const T=TT,b=T.agents.find(a=>a.id===r.opener),n=v=>Math.max(0,Math.min(999,Math.round(Number(v))||0));if(r.step!=='reading'||b?.step!=='review')return ttNo(r,'There is nothing to hand in now. Call get_work.');
  r.step='reported';r.seen=true;r.opens=0;r.report={n:n(x.problems),still:n(x.still),text:ttText(x.result)};
  tmSay(r.t,'The builder gets your review. Call get_work: the next version may come.');ttVerdict(b);ttFill();ttPaint();}
/* every reviewer of b has reported: merge, fix, or the orchestrator decides. Out of rounds is never an approval */
function ttVerdict(b){
  const l=ttReviewers(b),t=ttTask(b);if(b.step!=='review'||!l.length||l.some(r=>r.step!=='reported'))return;
  const v=TMR.verdict(l.map(r=>r.report.n),t.round),count=n=>n+(n===1?' problem':' problems'),all=l.map(r=>`${TMR.who(r)}, ${count(r.report.n)}${r.report.still?`, ${r.report.still} of them from before`:''}:\n${r.report.text}`).join('\n\n');
  t.review={n:v.n,text:all,round:t.round};log.info('agents','team review',{round:t.round,problems:v.n});
  ttSend(ttLead(),{kind:'note',from:'',text:`The review of ${TMR.name(t)}, round ${t.round} of ${TMR.ROUNDS}: ${v.n?count(v.n):'nothing to fix'}.`});
  if(v.next==='merge')ttApprove(b);
  else if(v.next==='fix'){b.step='fixing';ttWork(b,`The review, round ${t.round} of ${TMR.ROUNDS}:\n\n${all}\n\nFix every real problem, then call finish_work. If something is not a problem, say why in finish_work.`,'review');}
  else{ttWork(b,`The review, round ${t.round} of ${TMR.ROUNDS}:\n\n${all}\n\nThat was the last round. The orchestrator decides what happens now. Do not change a file. Call get_work and wait.`,'review');ttDecide(t,'rounds',`The third review still found problems:\n\n${all}`);}}
/* b's work goes into the queue of merges, and its reviewers' places are free */
function ttApprove(b){b.step='merging';ttTask(b).round=0;for(const r of ttReviewers(b))ttLeave(r);TT.queue.push(b);if(b.heard&&b.waits!=='user')ttSure(b);ttMerge();ttFill();ttPaint();}

/* ---- the merge: one builder at a time, and the check after it ---- */
/* b's work stays out: b waits for the user, and the answer may change it */
const ttStays=b=>b.waits==='user'||!!b.sure;
const TT_SHORT='The merge folder does not have all of the merged work any more: something changed it from outside.';
/* brings the merge folder back to its last good head. It can fail while a program holds a file there: then it is called again.
   quiet: who calls says itself what is missing (ttMend, part 3242), as the end does when the work was to go in or away */
async function ttUndo(T,quiet=false){
  const h=await(T.undo??=(async()=>{T.half=true;const h=await ttTries(T,()=>desktop.nova.teamUndo(T.cwd,T.id),5);T.half=false;return h;})().finally(()=>{T.undo=null;}));
  /* the user's own changes are out again, and the next result brings them */
  if(h!==T.head&&T.was&&h===T.was){T.head=h;T.was='';return;}
  if(h!==T.head){T.short=true;log.warn('agents','the merge folder is not where it was left');if(!quiet&&!['put','drop'].includes(T.how))ttShortTell(T);throw new Error(TT_SHORT);}}
/* J is given up or called off: its merge goes out again, once. A second undo for the same job could come after the next merge
   and take that one out */
const ttJobUndo=(T,J)=>J.undo??=(async()=>{await T.heavy(()=>{});await ttUndo(T);})().catch(()=>{});
/* a merge is refused while something loose is in the merge folder (a check wrote there): undo takes only that out.
   Called off meanwhile, it is not tried again: the undo of ttJobOff may be done already */
async function ttInto(T,J,f){try{return await T.git(f);}catch{await ttUndo(T);if(!ttOn(T,J))throw new Error('Stopped.');}try{return await T.git(f);}catch(e){await ttUndo(T).catch(()=>{});throw e;}}
/* J is still the job, and nobody called it off */
const ttOn=(T,J)=>TT===T&&T.st==='run'&&T.job===J&&!J.off;
async function ttMerge(){
  const T=TT;if(!T||T.st!=='run'||T.job||T.paused)return;const i=T.queue.findIndex(b=>!ttStays(b));if(i<0)return;
  const H=desktop.nova,[b]=T.queue.splice(i,1),t=ttTask(b),J=T.job={kind:'merge',a:b,tries:0,files:b.files};
  const back=text=>{T.job=null;ttSpare(T);b.step='building';ttWork(b,text,'back');ttMerge();ttFill();ttPaint();};
  try{
    const v=await T.git(()=>H.teamSnapshot(b.dir));if(!ttOn(T,J))return;
    if(v!==b.ver){const l=await T.git(()=>H.teamChanged(b.dir,b.ver));if(ttOn(T,J))back(`These files changed after the review, so nobody checked them:\n${ttShort(l)}\n\nPut them back, or finish them, and call finish_work again.`);return;}
    if(ttStays(b)){T.job=null;T.queue.unshift(b);ttMerge();ttFill();return;}
    J.begun=true;ttSave(true);const r=await ttInto(T,J,()=>H.teamMerge(T.cwd,T.id,b.id));if(!ttOn(T,J))return;
    if(r.t==='clash'){ttClash(T,J,r.files);return;}
    J.head=r.head;J.files=r.files;const c=await ttProve(T,J);if(!ttOn(T,J))return;
    if(c.ok)await ttJobGood(T,J);else ttClash(T,J,null,c.out);
  }catch(e){
    if(!ttOn(T,J))return;t.refused=(t.refused||0)+1;
    if(t.refused<2){back('Your work could not be merged. '+ttSay(e)+'\n\nPut that right and call finish_work again.');return;}
    T.job=null;ttSpare(T);ttWork(b,'Your work could not be merged again. The orchestrator decides what happens now. Call get_work and wait.','notice');ttDecide(t,'merge','It is approved, but it could not be merged twice. '+ttSay(e));ttMerge();ttFill();}}
/* the check in the merge folder. New packages came with a merge: then the install command runs there again */
const TT_PACKS=/(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|cargo\.(toml|lock)|requirements[^/]*\.txt|pyproject\.toml|uv\.lock|poetry\.lock|pipfile(\.lock)?|gemfile(\.lock)?|composer\.(json|lock)|go\.(mod|sum))$/i;
async function ttProve(T,J){
  if(!T.check)return{ok:true};const on=()=>ttOn(T,J);
  if(T.setup&&!T.mReady){T.mReady=true;await ttRun(T,T.m,T.setup,TT_MS.setup,on);if(!ttOn(T,J))return{ok:false,out:''};}
  let r=await ttRun(T,T.m,T.check,TT_MS.check,on);
  if(!r.ok&&ttOn(T,J)&&T.setup&&!J.packs&&J.files.some(f=>TT_PACKS.test(f))){J.packs=true;await ttRun(T,T.m,T.setup,TT_MS.setup,on);if(ttOn(T,J))r=await ttRun(T,T.m,T.check,TT_MS.check,on);}
  return r;}
/* files: where the two sides clash; null: they went together, and only the check fails (out) */
async function ttClash(T,J,files,out=''){
  const mine=J.kind==='user',t=mine?null:ttTask(J.a),low=new Set((files||[]).map(TMR.path)),diff=base=>T.git(()=>desktop.nova.teamChanged(T.m,base));let loose=[];
  /* what is there before the git reviewer begins, for TMR.dropped: what this merge brought in, and all work since the start */
  J.came=TMR.add(J.files,files||[],TMR.path);J.had=T.work;
  try{if(files)J.came=await diff(T.head);else loose=await diff(J.head);
    const all=new Set((await diff(T.start)).map(TMR.path));J.had=TMR.add(T.work,J.came,TMR.path).filter(f=>all.has(TMR.path(f)));}catch{}
  if(!ttOn(T,J))return;
  /* the other side: the merged tasks that changed one of these files, else all */
  const done=T.tasks.filter(x=>x.st==='done'),near=done.filter(x=>x.touched?.some(f=>low.has(TMR.path(f)))),other=near.length?near:done;
  J.text=(files?`Two changes clash in these files:\n${ttShort(files)}\n\n`:`The changes went together, but the check of this project (${T.check}) fails on the result. Find out why, and mend it here so that every change is kept. The end of its output:\n\n${out}\n\n`)
    +(mine?'What came in now: what the user changed in the project while the team worked. It is the user\'s own work: keep it, and never leave it out without a strong reason.':`What came in now, ${TMR.name(t)}, by ${TMR.who(J.a)}:\n${t.task}`)
    +(other.length?'\n\nWhat was there before:\n'+other.map(x=>`${TMR.name(x)}:\n${x.task}`).join('\n\n'):'')+(T.facts?'\n\nWhat all builders were told:\n'+T.facts:'')
    +'\n\nKeep all of this work. If a file, or lines of it, have to go or stay as they were, name the file in left_out with the reason, also when only a part of it is gone: the user reads it.'
    +`\n\nYour folder is the merge folder: ${T.m}\n`+(files?'HEAD is what was there before, MERGE_HEAD what came in. git diff shows the clashes, and git show HEAD:<file> and git show MERGE_HEAD:<file> each side.':'git show HEAD shows what the last merge changed.')
    +(loose.length?`\nThe check left these files there. They are nobody's work: put them back or delete them before you hand in.\n${ttShort(loose)}`:'')+(T.check&&files?`\nWhen you hand in, Nova runs this check: ${T.check}`:'');
  log.info('agents','team clash',{files:files?.length||0,check:!files});
  /* the one that was at it before a restart goes on, with its session */
  const was=T.agents.find(a=>a.role==='git'&&TMR.live(a)&&a.task===(t?.id||''));
  if(was){J.g=was;J.anew=true;Object.assign(was,{last:J.text,lost:true});}else J.g=ttAgent('git',ttLead().id,{dir:T.m,task:t?.id||'',step:'solving',waits:'place'});
  ttFill();ttPaint();}
async function ttJoin(g){const T=TT,J=T.job;if(J?.g!==g)return;ttWork(g,J.text);if(!await ttWindow(g)&&TT===T&&T.st==='run'&&TMR.live(g))ttLost(g);}
/* the git reviewer hands in: no marks left, nothing missing without a reason, and the check passes. The second time it fails
   the merge is undone */
async function ttSolved(g,x){
  const T=TT,H=desktop.nova,J=T.job;if(J?.g!==g||g.step!=='solving')return ttNo(g,'There is nothing to hand in now. Call get_work.');
  g.step='checking';g.opens=0;tmSay(g.t,TT_LATER);ttPaint();
  const on=()=>ttOn(T,J)&&TMR.live(g),bad=text=>{if(++J.tries>=TT_TRY){ttJobFail(T,J,text);return;}g.step='solving';ttWork(g,text+'\n\nThen call finish_work again.','back');ttPaint();};
  try{
    const said=(Array.isArray(x.left_out)?x.left_out:[]).filter(l=>ttText(l?.file)&&ttText(l?.reason)).map(l=>({file:ttText(l.file),reason:ttText(l.reason)}));
    const s=await T.git(()=>H.teamSettle(T.cwd,T.id));if(!on())return;
    if(s.leftMarkers.length)return bad('These files still have marks of a clash:\n'+ttShort(s.leftMarkers));
    /* it is committed now, and Git names what is missing only this once, and only after a clash. So Nova looks itself, each time */
    J.head=s.head;if(!J.first){J.first=s.head;J.missing=s.missing;}
    const since=J.missing.length&&J.first!==s.head?await T.git(()=>H.teamChanged(T.m,J.first)):[];if(!on())return;
    const now=await T.git(()=>H.teamChanged(T.m,T.head)),all=await T.git(()=>H.teamChanged(T.m,T.start));if(!on())return;
    /* a reason given in the first try still counts for what is still gone */
    const gone=TMR.add(TMR.unsaid(J.missing,[],since),TMR.dropped(J.came,J.had,now,all),TMR.path),low=new Set(gone.map(TMR.path));
    J.left=TMR.add(said,(J.left||[]).filter(l=>low.has(TMR.path(l.file))),l=>TMR.path(l.file));
    const lack=TMR.unsaid(gone,J.left);
    if(lack.length)return bad('Work that was done in these files is not in the result:\n'+ttShort(lack)+'\n\nBring it back, or name the file in left_out with the reason.');
    const c=await ttProve(T,J);if(!on())return;
    if(!c.ok)return bad(`The check of this project (${T.check}) fails on the result. Mend that. The end of its output:\n\n${c.out}`);
    await ttJobGood(T,J);
  }catch(e){if(on())bad('Nova could not take the result. '+ttSay(e));}}
async function ttJobGood(T,J){
  const b=J.a,g=J.g,t=b&&ttTask(b);T.was=b?'':T.head;T.mark=b?b.id:'';T.head=J.head;
  /* at once: it is merged, also when its builder is stopped now */
  if(b){Object.assign(t,{st:'done',touched:b.files,out:J.left||[],refused:0});b.step='merged';b.said='';}
  T.work=TMR.add(T.work,b?b.files:J.came||J.files,TMR.path);
  /* merged again, it changes nothing, but from here on an undo goes back to this head and never behind it. What the builder
     changed since is not reviewed: out again */
  ttSave(true);
  if(b)try{const r=await T.git(()=>desktop.nova.teamMerge(T.cwd,T.id,b.id));if(r.t!=='done'||r.head!==T.head)await ttUndo(T);}catch{log.warn('agents','the merge folder could not be marked');}
  T.mark='';if(TT!==T||T.job!==J)return;T.job=null;if(g){g.step='done';ttLeave(g);}ttSpare(T);
  if(J.off||T.st!=='run')return;
  if(J.kind==='user'){T.out=J.left||[];ttPut();ttPaint();return;}
  log.info('agents','team merged',{files:b.files.length,clash:!!g});
  ttSend(ttLead(),{kind:'note',from:'',text:`${TMR.name(t)} is merged${T.check?', and the check passed on all the work together':''}.${t.out.length?' The git reviewer left out:\n'+ttList(t.out.map(o=>o.file+': '+o.reason)):''}${b.made?.length?'\nNobody owns these files. They appeared while the check ran, and they are in the work now:\n'+ttShort(b.made):''}`});
  ttIdle();ttAllDone();ttMerge();ttFill();ttPaint();}
/* the merge is given up: it is undone, and the orchestrator decides */
async function ttJobFail(T,J,why){
  if(!ttOn(T,J))return;J.off=true;if(J.g&&TMR.live(J.g)){J.g.step='done';ttLeave(J.g);}
  await ttJobUndo(T,J);if(TT!==T||T.job!==J)return;T.job=null;if(T.st!=='run')return;log.info('agents','team merge given up',{user:J.kind==='user'});
  if(J.kind==='user'){T.finish=false;ttWork(ttLead(),'The team\'s work is not in the project. The user changed the same lines meanwhile, and the git reviewer could not bring both together. '+why+'\n\nAsk the user with ask_user what to do. When it is settled, call goal_met again.','decide');}
  else{const b=J.a,t=ttTask(b);if(TMR.live(b)&&t&&t.st==='now'){ttWork(b,'Your work clashes with work that was merged before, and it could not be solved. The orchestrator decides what happens now. Call get_work and wait.','notice');
    ttDecide(t,'clash',`It is approved, but it does not go together with what is merged, and the git reviewer could not solve that twice. ${why}\n\nIts builder does not have the merged work in its folder, so a new task that starts from it is often the better way. What the builder did is in ${b.dir}.`);}}
  ttMerge();ttFill();ttPaint();}
/* the job's builder was stopped, or the team */
async function ttJobOff(T,J){
  if(!J)return;J.off=true;if(J.g&&TT===T&&T.st==='run'&&TMR.live(J.g))ttEnd(J.g,'');
  if(J.begun)await ttJobUndo(T,J);
  if(T.job!==J||J.kind==='next')return;T.job=null;if(TT===T&&T.st==='run'){ttMerge();ttFill();}}
/* builders without a next task, or without a window, close, once the user answered what they asked. Not in a pause: an answer may
   still wait for them */
function ttIdle(){const T=TT;if(T.paused)return;const next=T.tasks.some(t=>t.st==='next');for(const b of T.agents)if((!next||b.lost)&&b.step==='merged'&&b.waits!=='user'&&T.job?.a!==b)ttLeave(b);}
function ttAllDone(){
  const T=TT;if(T.tasks.length&&T.tasks.every(t=>t.st==='done')&&!T.finish)ttWork(ttLead(),`Every task is merged${T.check?', and the check passed on all the work together':''}. If the whole goal is met, call goal_met. If something is missing, add it with set_plan, each task with a new id.`,'notice');}

/* ---- the goal is met: the work goes into the project ---- */
function ttDone(a,x){
  const T=TT,l=T.tasks.filter(t=>t.st!=='done');
  if(l.length)return ttNo(a,TMR.still(l.map(t=>TMR.name(t)+(t.decide?' waits for your decision.':t.held?' has no builder. Give it again with change_task, or take it out with set_plan.':' is not merged.'))));
  if(T.finish||T.job)return ttNo(a,'Nova is still at it. Call get_work and wait.');
  const w=T.agents.find(b=>b!==a&&TMR.live(b)&&TMR.holds(T,b));if(w)return ttNo(a,TMR.who(w)+' still waits for an answer of the user, and it may change something. Call get_work: you hear it.');
  if(T.short)return ttNo(a,TT_SHORT+' Nothing was put into the project. Tell the user.');
  T.sum=ttText(x.summary);if(!T.head){ttMet('The goal is met, and nothing in the project had to change. Stop here. '+TMR.MORE);return;}
  T.finish=true;ttPut();ttPaint();}
/* one call that writes into the project. The settings know of it before and after */
async function ttWrite(T){
  const H=desktop.nova;T.writing=true;ttSave(true);let r;try{r=await T.git(()=>ttLays(T,T.work.filter(f=>/\.html?$/i.test(f)),()=>H.teamResult(T.cwd,T.id)));}finally{T.writing=false;}
  T.kept=TMR.add(T.kept,r.kept,k=>k.at);T.before=TMR.back(T.before,r);
  if(r.t==='put'){
    T.put=TMR.add(T.put,r.files,TMR.path);T.modes=TMR.add(T.modes,r.modes);
    /* Nova closed while it wrote: what was there already is in the project too, and git does not name it again */
    if(T.cut&&!r.failed.length)try{const now=new Set((await T.git(()=>H.teamChanged(T.m,T.start))).map(TMR.path));T.put=TMR.add(T.put,T.work.filter(f=>now.has(TMR.path(f))),TMR.path);T.cut=false;}catch{}}
  ttSave(true);return r;}
/* the answer to a goal_met that still waits, or a message. In a pause it waits for Resume */
function ttTold(text,error=false){const a=ttLead(),h=a.t?.tmHold;if(TT.paused){ttWork(a,text,'result');if(h?.tool==='goal_met'&&!h.held)ttKeepBack(a);}else if(a.t?.tmHold?.tool==='goal_met'){a.last=text;tmSay(a.t,text,error);}else ttWork(a,text,'result');}
function ttPut(){const T=TT;return T.putting=ttPutting(T);}
/* the team was stopped or closed while its result was written. That cannot be called back, so the user hears what is there */
function ttLate(T,r){
  if(!T.put.length)return;const all=r?.t==='put'&&!r.failed.length;if(all){T.st='met';teamDone(T);}log.info('agents','team result after the stop',{put:T.put.length,all});
  ttTellUser(T,`${all?"The team's work":"A part of the team's work"} is in your project already: ${T.put.length} ${T.put.length===1?'file':'files'}, not committed.${all?'':' The rest is in its merge folder.'}`);if(TT===T)ttPaint();}
async function ttPutting(T){
  const H=desktop.nova,on=()=>TT===T&&T.st==='run';let r;
  try{
    /* an undo that failed before: nothing works in the merge folder until it is done */
    if(T.half)await ttUndo(T);
    for(let i=0;;i++){
      await ttGate(T);if(!on())return ttLate(T,r);
      r=await ttWrite(T);
      if(!on())return ttLate(T,r);if(r.t!=='put'||!r.failed.length||i>=2)break;await ttWait(TT_MS.pause);if(!on())return ttLate(T,r);}
    log.info('agents','team result',{put:T.put.length,failed:r.failed?.length||0,clash:r.t==='clash'});
    if(r.t==='put'){
      if(!r.failed.length){ttMet(`The goal is met. The work is in the user's project, ${T.put.length} ${T.put.length===1?'file':'files'}, as changes that are not committed. The user sees your summary. If it should be pushed, call ship with a commit message, once. Then stop. ${TMR.MORE}`);return;}
      T.finish=false;ttTold(`${T.put.length?'Not all of the work':'The work'} could be put into the project. These files are in the way:\n${ttShort(r.failed.map(f=>f.file+': '+f.why))}\n\nTell the user what to do about them. Then call goal_met again: Nova goes on where it was.`,true);tmNote(ttLead().t,'the team needs you');ttPaint();return;}
    /* the user changed the same lines: a clash like any other. The call is answered now, since the git reviewer may ask */
    await ttGate(T);if(!on())return ttLate(T,r);
    const J=T.job={kind:'user',a:null,tries:0,files:r.files,begun:true};ttTold('The user changed the same lines while the team worked. Nova brings both together, with a git reviewer if it has to, and then goes on by itself. Call get_work and wait.');
    const m=await ttInto(T,J,()=>H.teamAbsorb(T.cwd,T.id));if(!ttOn(T,J))return;J.files=m.files;
    if(m.t==='clash'){ttClash(T,J,m.files);return;}
    J.head=m.head;const c=await ttProve(T,J);if(!ttOn(T,J))return;if(c.ok)await ttJobGood(T,J);else ttClash(T,J,null,c.out);
  }catch(e){if(!on())return;T.job=null;T.finish=false;ttTold('The work could not be put into the project. '+ttSay(e)+'\n\nIt is safe in the merge folder. Tell the user if they have to do something, then call goal_met again.',true);ttPaint();}}
const ttTook=T=>T.began?Date.now()-T.began-T.heldMs:0;
function ttMet(text){
  const T=TT;T.st='met';T.metAt=Date.now();if(ttLead().t)ttLead().t.tmSentAt=0;ttUngate(T);T.took=ttTook(T);ttForget(T);teamDone(T);T.finish=false;ttDrop(T);clearInterval(T.timer);TM.free=false;for(const a of T.agents)if(a.role!=='orchestrator')ttLeave(a);
  log.info('agents','team goal met',{tasks:T.tasks.length,files:T.put.length,kept:T.kept.length});ttTold(text+(T.kept.length?'\n\nOther versions of some of the user\'s files are beside them. Tell the user:\n'+ttShort(T.kept.map(k=>k.file+': '+k.at)):'')
    +(T.modes.length?'\n\nWindows cannot mark a file as a program. Tell the user to do it with git update-index --chmod for:\n'+ttShort(T.modes):''));
  /* a call of the orchestrator's that the pause held */
  const o=ttLead(),h=ttUnhold(o);if(h)ttCall(o,h.tool,h.x);
  ttPaint();const t=o.t;if(t)tmNote(t,'the team reached its goal');else{if(T.put.length)T.said.push(TMR.putLine(T.put.length,''));ttEmpty(T);}}

/* ---- commit and push: as the other team does (teamShipAsk, part 324). The yes is the user's own click ---- */
function ttShip(a,msg){
  const T=TT;if(!msg)return ttNo(a,'The commit message is empty.');if(T.ship)return ttNo(a,'Nova already has a push of yours.');
  teamShipAsk(T,a.t,msg,()=>{},ttPaint);}
function ttPush(yes){return teamPushOf(TT,TT&&ttLead().t,yes,ttPaint);}
