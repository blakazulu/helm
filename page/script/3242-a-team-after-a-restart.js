/* ==================== a team with several builders: after a restart, and its end ====================
   While it works the team is kept in Nova's settings (TMR.keep, v 2, under the key of the team of three), and forgotten when
   the goal is met or the user stops or closes it. What is kept can be older than what was done on the disk, so on "Go on"
   git says what is true (ttMend). Stop and Close ask once about merged work that is not in the project (ttAskStop,
   ttAskClose: what a button calls). At a start of Nova the folders of teams that are over go, when nothing is lost (ttSweep).
   TT also: mark, the builder whose merge is good but not marked so in the merge folder yet; was, the head before the user's
   own changes came in; cut, a result was being written when Nova closed; writing, one is; how, what the user chose for the
   merged work (put, keep, drop); said, what became of it, for the close; shown, the folders in the project with copied mockups;
   old, git has more merged work than the settings knew, so the tasks are not all of it; all, the head that the project has all
   of; dirs, the folders that were there, by name; clicked (ms), when the user last answered a question about its end;
   nexting, Nova looks whether the user's next goal can begin (ttNextGoal) */
const ttSid=a=>(a.t?.tmMet&&SESSION_ID.test(a.t.sid||'')?a.t.sid:a.sid)||'';
/* soon, at most three times a second; now: before and after each step that git remembers */
function ttSave(now=false){
  if(!now){ttSave.t||=setTimeout(()=>{ttSave.t=0;ttSave(true);},300);return;}
  const T=TT;if(!T||T.st!=='run'||!REAL)return;const k=TMR.keep(T,ttSid),s=JSON.stringify(k);if(s!==ttSave.last){ttSave.last=s;store.set(TM_KEPT,k);}}
/* only its own: another Nova window may keep a team there by now */
function ttForget(T){clearTimeout(ttSave.t);ttSave.t=0;ttSave.last='';if(store.get(TM_KEPT)?.id===T.id)store.set(TM_KEPT,null);}
/* the team that can go on, or null */
function ttKept(){const r=store.get(TM_KEPT);return!TT&&TMR.kept(r)&&Object.values(r.who).every(i=>aiOf(i))?r:null;}

/* team id is at work in this Nova: another Nova window, which has the same settings and folders, does not offer it, take it on
   or clean it (team_git::claim). false: another one has it */
const ttHold=id=>desktop.nova.teamHold(id).catch(()=>false),ttFree=id=>{if(REAL)desktop.nova.teamRelease(id).catch(()=>{});};
const TT_ELSE='This team is at work in another Nova window.';

/* ---- Go on ---- */
/* the question about the kept team r (teamOfferOne, part 324, has how, why and what it gives). A real click only: it can turn
   on agents that do not ask, and runs commands */
async function ttOffer(r,why='',how=''){
  const gone=!(await desktop.fs.exists(r.cwd).catch(()=>false)),free=()=>{if(TT?.id!==r.id&&!TT_CLOSING.has(r.id))ttFree(r.id);};
  /* another team is open, or this one is not kept any more */
  const off=()=>TEAM||TT||store.get(TM_KEPT)?.id!==r.id;
  /* a drive that is not there today: it is offered again at the next start, or when it is in the way */
  if(gone&&!how)return;
  if(!await ttHold(r.id)){if(how||why)toast(TT_ELSE+' One team at a time.',6000);return;}
  let old=false;if(!gone)try{const s=await desktop.nova.teamAt(r.cwd,r.id,'');old=s.head!==(r.head||s.start);}catch{}
  if(off()){free();return;}
  teamOffer.shown?.(gone);const a=await askChoice('Go on with the team?',TMR.offer(r,baseName(r.cwd),why,{old,fresh:how==='new',gone,web:brTools()}),[['cancel','Not now'],['tt-no','Let it go',false,false,true],...(gone?[]:[['tt-go','Go on',true,false,true]])]);
  if(off())free();
  else if(a==='tt-no')await ttLetGo(r);else if(a==='tt-go'){const no=await ttResume(r);if(no)await teamOfferOne(no,how);}
  /* nothing on the board shows a kept team, so where it is */
  else{free();if(!how)toast('Your team is kept. To go on with it, choose "Start a team..." in the + menu.',8000);}
  return true;}
/* st back: not at work yet, so nothing opens, merges or is saved. A team that was paused is not any more: Go on is the user's own
   click, as Resume is */
function ttFrom(r){
  const {v,queue,...x}=JSON.parse(JSON.stringify(r)),at=id=>x.agents.find(a=>a.id===id);
  for(const a of x.agents){a.t=null;if(!TMR.live(a))continue;TMR.lost(x,a);Object.assign(a,{opens:0,told:0,quiet:0,since:0,mark:0,due:0,lost:false});}
  return{...x,free:x.free===true,n:{...x.n},st:'back',queue:queue.map(at).filter(TMR.live),job:null,ship:null,how:'',said:[],cut:!!x.finish,paused:false,heldMs:0,trees:new Set(x.trees),git:ttLine(),heavy:ttLine()};}
/* the folders as they are, and the merge folder back at its last good head. Gives the builders' folders, by name. An error:
   the team cannot go on now, and stays kept */
async function ttMend(T){
  const H=desktop.nova,l=(await T.git(()=>H.teamLeft())).filter(x=>x.team===T.id),there=new Set(l.filter(x=>x.top).map(x=>x.name));T.dirs={};
  /* no new agent gets the name of a folder that is there */
  for(const x of l){T.trees.add(x.name);T.dirs[x.name]=x.dir;const [,c,n]=/^([a-z])(\d+)$/.exec(x.name)||[];if(c)T.n[c]=Math.max(T.n[c]||0,+n);}
  /* where they really are, not what the settings say */
  T.m=T.dirs.m||'';for(const a of T.agents)a.dir=(a.role==='builder'?T.dirs[a.id]:a.role==='reviewer'?T.dirs[a.opener]:a.role==='git'?T.m:'')||'';
  if(!T.start){
    if(!T.trees.has('m'))return there;
    /* closed while it was made, and nobody worked from it yet */
    if((await T.git(()=>H.teamRemove(T.cwd,T.id,'m',false))).gone){T.trees.delete('m');T.m='';return there;}
    /* the settings are from before it was there, and work was merged since */
    const s=await ttTries(T,()=>H.teamAt(T.cwd,T.id,''));if(!s.start)throw new Error('Nova cannot tell what is in the merge folder of the team.');T.start=T.head=s.start;}
  if(!there.has('m')){
    if(T.head!==T.start)throw new Error('The merge folder of the team is gone, and it had the merged work of the builders.');
    await T.git(()=>H.teamRemove(T.cwd,T.id,'m',false));T.m=await T.git(()=>H.teamAdd(T.cwd,T.id,'m',T.start));await T.git(()=>H.teamReady(T.cwd,T.m));return there;}
  /* the last merge is good, and an undo must not take it out */
  if(T.mark){try{await T.git(()=>H.teamMerge(T.cwd,T.id,T.mark));}catch{}T.mark='';}
  const look=()=>ttTries(T,()=>H.teamAt(T.cwd,T.id,T.head)),good=s=>s.clean&&s.head===T.head;let s=await look();
  if(!good(s))try{await ttUndo(T,true);s=await look();}catch(e){
    /* a merge was good, or the project has it already, and Nova closed before that was kept: it stays in. Its builder is
       merged again, which changes nothing but is checked. Only what is half done, or not from here, is an error */
    s=await look();if(s.clean&&s.has){T.head=s.head;T.half=T.short=false;T.old=true;}else if(T.half)throw e;}
  /* what is merged, and what the project has of it: all, or a part Nova never heard of */
  T.work=T.head===T.start?[]:await ttTries(T,()=>H.teamChanged(T.m,T.start));
  T.all=s.put?s.head:'';T.cut=s.begun&&(T.cut||!T.before);return there;}
/* what each agent goes on with. job: the one that was at work. Gives the builders whose check was cut off */
async function ttPlaces(T,job,there){
  const H=desktop.nova,b=T.agents.find(a=>a.id===job?.a),redo=[];
  if(job?.kind==='merge'&&TMR.live(b)&&ttTask(b)?.st==='now'&&!ttTask(b).decide){T.queue=[b,...T.queue.filter(x=>x!==b)];b.step='merging';}
  /* its folder may be half way to its next task */
  if(job?.kind==='next'&&there.has(b?.id))try{await T.git(()=>H.teamNext(T.cwd,T.id,b.id));}catch{}
  for(const a of T.agents.filter(a=>a.role==='builder')){
    if(!TMR.live(a))continue;
    /* kept by a Nova without this list: what is there now counts as asked about */
    if(a.mocks&&!a.mocked&&there.has(a.id))a.mocked=await ttMockups(T,a);
    if(a.step==='merged'){if(TMR.holds(T,a))a.lost=true;else ttLeave(a);continue;}
    if(a.step==='preparing'){
      a.waits='place';Object.assign(ttTask(a),{st:'next',by:''});if(there.has(a.id)&&a.dir&&a.base)continue;
      /* nobody worked there. A copy that cannot be made again leaves its number to it */
      let r=null;try{r=await T.git(()=>H.teamRemove(T.cwd,T.id,a.id,false));}catch{}
      if(r?.gone){T.trees.delete(a.id);Object.assign(a,{dir:'',base:'',ready:false});}else T.agents=T.agents.filter(x=>x!==a);
      continue;}
    if(!there.has(a.id)){a.dir='';ttEnd(a,'Nova was restarted, and its folder is gone, with what was done there.');continue;}
    if(a.step==='checking'){a.step=ttTask(a).round?'fixing':'building';redo.push(a);}
    a.lost=true;}
  for(const a of T.agents.filter(a=>a.role==='reviewer'&&TMR.live(a))){
    const o=T.agents.find(x=>x.id===a.opener);if(!TMR.live(a)||!T.agents.includes(a))continue;
    if(!TMR.live(o)||a.step==='reported'&&!ttCounts(a)){ttLeave(a);continue;}
    if(a.last){a.waits=TMR.holds(T,a)?'user':'';a.lost=true;}
    /* it was about to open. More of them come from the first one (ttRead) */
    else if(ttReviewers(o).some(x=>x!==a&&(x.last||ttHeld(x))))T.agents=T.agents.filter(x=>x!==a);else a.waits='place';}
  /* the merge is done again, and when it clashes again the same git reviewer goes on (ttClash) */
  for(const g of T.agents.filter(a=>a.role==='git'&&TMR.live(a)))Object.assign(g,{step:'solving',waits:TMR.holds(T,g)?'user':''});
  ttSpare(T);return redo;}
/* the kept team r goes on. Gives '', or why it cannot now: then it stays kept */
async function ttResume(r){
  if(TEAM||TT)return'A team is at work already.';
  const T=TT=ttFrom(r),no=why=>{if(TT===T){TT=null;ttUndraw(T);}TM.free=false;ttFree(r.id);log.info('agents','kept team cannot go on yet');return why;},ids=Object.values(T.who);let redo;ttDraw();
  try{
    if(!await ttHold(r.id))return no(TT_ELSE);
    if(ids.some(i=>!aiHere(i)))await aiLook();
    const not=ids.find(i=>!aiHere(i));if(not)return no((aiOf(not)?.n||'An agent')+' is not on this PC. Install it in Settings > Agents.');
    redo=await ttPlaces(T,r.job,await ttMend(T));}
  catch(e){return no(ttSay(e));}
  const o=ttLead();if(T.short){T.finish=false;ttSend(o,{kind:'notice',from:'',text:TT_SHORT+' Nothing more can be put into the project. Tell the user.'});}
  TM.free=T.free;ttBrief(o);if(!await ttWindow(o,o.sid))return no(aiOf(T.who.orchestrator).n+' could not be started.');
  /* its window was closed at once: that stopped the team */
  if(TT!==T||T.st!=='back')return'';T.st='run';T.timer=setInterval(ttTick,1000);log.info('agents','kept team goes on',{tasks:T.tasks.length,done:T.tasks.filter(t=>t.st==='done').length,agents:T.agents.filter(TMR.live).length});
  if(T.short)ttShortTell(T);ttSave(true);for(const a of redo)ttCheck(a);if(T.finish)ttPut();ttIdle();ttMerge();ttFill();ttPaint();return'';}
/* the user does not want it any more: it closes like any other, with the same question about its merged work. Gives {end}, as
   ttAskClose, or null */
async function ttLetGo(r){
  if(TEAM||TT)return null;const T=TT=ttFrom(r);T.st='stopped';T.finish=false;T.queue=[];T.clicked=Date.now();
  if(!await ttHold(r.id)){if(TT===T)TT=null;toast(TT_ELSE,6000);return null;}
  log.info('agents','kept team let go');
  /* what cannot be brought in order stays as it is, and nobody can say what is in it */
  try{await ttMend(T);}catch{T.half=true;}
  /* with the last words, which would take the place of a toast */
  if(T.short)T.said.push(TMR.shortLine(T.m));
  const how=T.half||T.short?'keep':await ttEndAsk(false);return TT===T?{end:ttClose(how||'keep')}:null;}

/* ---- the end: merged work that is not in the project. Nothing is deleted or written without the user's own click ---- */
/* a result on its way into the project is none, unless a pause holds it */
const ttLoose=T=>T.st!=='met'&&!!T.head&&T.head!==T.start&&T.all!==T.head&&!T.writing&&!(T.finish&&!T.job&&!T.paused);
/* put, keep or drop; '' when there is nothing to ask, or it was asked before; null: not now */
async function ttEndAsk(stop){
  const T=TT;if(T.asking)return null;T.asking=true;
  try{for(;;){
    if(T.how||!ttLoose(T))return T.how||'';
    /* the second half of a double click never answers a question that took the place of another */
    const w=T.clicked?TT_TWICE-(Date.now()-T.clicked):0;if(w>0){T.clicked=0;await ttWait(w);if(TT!==T)return null;continue;}
    const head=T.head,x=TMR.endAsk(T,stop),how=await askChoice(x.title,x.text,x.buttons);if(TT!==T)return null;T.clicked=Date.now();
    /* without a window there is nothing to go back to */
    if(how==='cancel')return T.agents.some(a=>a.t)?null:'keep';
    /* the click was for the numbers it showed */
    if(T.head===head&&ttLoose(T))return how;}}
  finally{T.asking=false;}}
/* Stop, for one agent (a) or the team. own: the user clicked it. Without that (Nova AI, a script) nothing stops before they said so,
   also when no merged work is at stake */
async function ttAskStop(a=null,own=true){
  const T=TT;if(!T||ttOver())return;if(a&&a.role!=='orchestrator'){if(own)ttStop(a);return;}
  if(!own&&!ttLoose(T)){
    if(T.asking)return;T.asking=true;let r='';
    try{r=await askChoice('Stop the team?','It is still at work. Work that is not merged stays in its folders.',[['cancel','Keep working',false,true],['tt-stop','Stop the team',true,false,true]]);}finally{T.asking=false;}
    if(r!=='tt-stop'||TT!==T||ttOver())return;T.clicked=Date.now();}
  const how=await ttEndAsk(true);if(how!==null&&TT===T&&!ttOver())ttStop(null,undefined,how);}
/* the user's next goal, typed in the card at the end and not sent (part 3245). It goes with the team, or with the orchestrator's window */
const ttTyped=T=>!!T.pop?.querySelector('textarea').value.trim();
/* true: the user closes team T */
async function ttCloseSure(T){
  const r=await askChoice('Close the team?',!ttOver()?'It is still at work. This closes all its windows. Work that is not merged stays in its folders.'
    :'This closes its windows and its result.'+(T.how==='keep'&&ttLoose(T)?' The merged work stays in the team\'s own folder, but Nova cannot put it into your project after that.':''),[['cancel','Keep it',false,true],['tt-close','Close team',true,false,true]]);
  return r==='tt-close'&&TT===T;}
/* Close. end: what ttClose gives; it can take as long as a command that still runs, so the view never waits for it. own: as in
   ttAskStop; without it a team that is over asks too, as work that was kept can be put in only until then. So does
   a typed next goal, while there is a window to go back to */
async function ttAskClose(own=true){
  const T=TT;if(!T)return null;if(T.st==='back'){toast('The team is getting back in order. Close it in a moment.');return null;}const asks=!T.how&&ttLoose(T),how=await ttEndAsk(false);if(how===null||TT!==T)return null;
  if(!asks&&(!ttOver()||!own||ttTyped(T)&&T.agents.some(a=>a.t))&&!await ttCloseSure(T))return null;
  return{end:ttClose(how)};}
/* the close light of a member's window: without the orchestrator the team stops, and one that is over closes. true: close it */
async function ttCloseOne(t){
  const T=TT,a=ttOf(t);if(a.role!=='orchestrator')return true;if(ttOver())return!ttTyped(T)||ttCloseSure(T);
  if(!T.how&&ttLoose(T)){await ttAskStop();return TT===T&&ttOver();}
  return await askChoice('Close the orchestrator?','The team stops. The other windows stay open.',[['cancel','Keep it'],['tt-close','Close and stop',true,false,true]])==='tt-close'&&TT===T;}
/* the user hears it at once, or with the rest when the team closes */
function ttTellUser(T,text){if(TT===T)toast(text,12000);else T.said.push(text);}
/* the merge folder lacks merged work (T.short): once, and not left to the orchestrator to tell */
function ttShortTell(T){if(T.shortTold)return;T.shortTold=true;ttTellUser(T,TMR.shortLine(T.m));}
/* the merged work goes into the project after the team was stopped. Nobody is there to solve a clash: then it stays */
async function ttPutEnd(T){
  let why='';
  try{
    if(T.half)await ttUndo(T);if(T.short)throw new Error(TT_SHORT);
    for(let i=0;;i++){const r=await ttWrite(T);if(r.t!=='put'){why='You changed the same lines while the team worked.';break;}if(!r.failed.length)break;if(i>=2){why='These files are in the way: '+r.failed.map(f=>f.file).slice(0,10).join(', ')+'.';break;}await ttWait(TT_MS.pause);}
  }catch(e){why=ttSay(e);}
  if(!why){T.st='met';T.how='';teamDone(T);}
  /* it can be asked again when the team is closed */
  else if(TT===T)T.how='';
  log.info('agents','team result at the end',{put:T.put.length,all:!why});ttTellUser(T,TMR.putLine(T.put.length,why,T.m));if(TT===T)ttPaint();}
/* the user kept it at Stop, and puts it in after all while the team is still open. Close does not ask again. true: it is on its way */
function ttPutNow(e){
  const T=TT;if(!T||e?.isTrusted!==true||T.st!=='stopped'||T.how!=='keep'||!ttLoose(T))return false;
  T.how='put';T.ending=Promise.resolve(T.ending).then(()=>ttPutEnd(T));ttPaint();return true;}
/* the merged work is thrown away while the windows of the others stay. First the copies of the builders whose work it was */
async function ttDropEnd(T){
  await Promise.all(T.leaving||[]);const r=await ttMergeOut(T);log.info('agents','merged work thrown away',{ok:!!r?.gone});
  if(r?.gone){T.kept=TMR.add(T.kept,r.kept,x=>x.at);T.before||=r.before;}
  ttTellUser(T,r?.gone?'The merged work was thrown away.':'The merged work could not be thrown away yet: a program still uses its folder, or there is more in it now. It is still in '+T.m+'. Close the team to try again.');}
const ttDir=(T,n)=>(n==='m'?T.m:T.agents.find(a=>a.id===n)?.dir)||T.dirs?.[n]||'';

/* ---- a next goal, after the first one is met. The round that is over is closed out as at Close, and a new one begins as at Start, with
   the same settings and around the same orchestrator: its window, its session and the group on the board stay. The new round is a team
   of its own (N), with its own id, folders and line of calls to git, so nothing of the two mixes ---- */
/* text: the goal; e: the user's own click or key. Nothing else begins it but what the user wrote to the orchestrator (ttNextCall, part 3241) */
const ttNextGoal=async(e,text)=>e?.isTrusted===true&&!(e.detail>1)&&ttNextStart(text);
/* only for those two. h: the orchestrator's call that brought the goal, or none: it is given up when that call is. true: it began.
   false: it did not, and nothing changed; when something stands in the way a toast said what */
async function ttNextStart(text,h=null){
  const T=TT,goal=ttText(text);if(!T||!goal||!TMR.won(T)||T.nexting)return false;
  const N=ttNew({cwd:T.cwd,goal,who:T.who,lim:T.lim,free:T.free,setup:T.setup,check:T.check});
  /* only one team can be kept, and ttKept tells of no other one while a team is open */
  const bars=()=>!ttLead()?.t?'The window of the orchestrator is closed. Close the team and start a new one.':T.ship?.st==='run'?'Nova still commits and pushes. Try again when that is done.':REAL&&store.get(TM_KEPT)?'Nova can keep only one team, and there is another one: it is at work in another Nova window, or waits to go on.':'';
  const no=why=>{
    const was=T.nexting;T.nexting=false;ttFree(N.id);if(why&&TT===T)toast('The next goal did not start. '+why,6000);
    /* a get_work that waited for it */
    if(was&&TT===T&&ttLead().t?.tmHold?.tool==='get_work')ttCall(ttLead(),'get_work',{});return false;};
  let why=bars();if(why)return no(why);T.nexting=true;
  /* the last builders' folders are still on their way out. In T's line, as the look at the project is a call to git: Close waits for it */
  try{await Promise.all(T.leaving||[]);why=REAL?await T.git(()=>ttAble(N,()=>TT!==T)):'';}catch(e){why=ttSay(e);}
  if(TT!==T)return no('');why||=bars();if(!why&&h&&ttLead().t.tmHold!==h)why='The orchestrator was stopped before that. Write it there again, or click "What is next?" in the team.';if(why)return no(why);
  /* from here on without a pause, so nobody sees half of it. mid: its program is in the middle of a call, and goes on by itself */
  const a=ttLead(),t=a.t,sid=ttSid(a),mid=!!t.tmHold;
  /* the question about a push is answered with "Not now", also one that Nova was still getting ready: that call would wait for ever */
  if(T.ship){T.ship.st='ask';ttPush(false);}
  /* the window is N's now. T would close it with its own */
  a.t=null;TT=N;N.began=Date.now();N.earlier=TMR.earlier(T);const o=ttAgent('orchestrator','',{step:'reading',t,sid,since:a.since});ttPass(T,N);TM.free=N.free;
  log.info('agents','team goes on with a next goal',{tasks:T.tasks.length,files:T.put.length});if(!REAL){ttDemo(N);return true;}
  /* first in N's line: no folder of N is made before those of T are gone */
  TT_CLOSING.add(T.id);N.git(()=>ttOut(T)).catch(e=>{log.warn('agents','folders of the last goal could not be closed out',{kind:e?.name||'error'});TT_CLOSING.delete(T.id);ttFree(T.id);});N.timer=setInterval(ttTick,1000);
  /* the call that brought the goal gets this as its answer, as any does that only lacks one (ttTake) */
  if(h)h.any=true;ttWork(o,TMR.nextGoal(goal,N.lim.builders));ttSave(true);
  /* it is told now, if that disturbs nobody. Else ttWatch does it later, as with any message */
  if(!mid&&o.box.length&&ttClear(t)){tmType(t,TT_REMIND.get);o.told=1;o.since=Date.now();}
  ttPaint();return true;}

/* ---- at a start of Nova: the folders of teams that are over. Only what loses nothing goes. The rest is named, once ---- */
const TT_LEFT='canvas-terminal-team-left',TT_CLOSING=new Set(),/* ms */TT_READ=10000;
const ttNamed=()=>{const l=store.get(TT_LEFT);return Array.isArray(l)?l:[];};
/* a text that names folders (dirs). They count as named only when the user could read it: any other toast takes its place */
let ttSeen=text=>{const t=$('.prefs.on .toast')||$('#toast');return!document.hidden&&t.classList.contains('on')&&t.textContent===text;};
function ttName(text,dirs){toast(text,15000);if(dirs.length)setTimeout(()=>{if(ttSeen(text))store.set(TT_LEFT,TMR.add(ttNamed(),dirs));},TT_READ);}
async function ttSweep(){
  if(!REAL)return;const H=desktop.nova,r=store.get(TM_KEPT),keep=new Set([TT?.id,TMR.kept(r)?r.id:'',...TT_CLOSING]);let l,gone=0,kept=[],before=[];const stay=[];
  try{l=(await H.teamLeft()).filter(x=>!keep.has(x.team)&&!x.busy);}catch{log.warn('agents','team folders could not be looked for');return;}
  for(const x of l){let r=null;if(x.top)try{r=await H.teamRemove(x.top,x.team,x.name,false);}catch{}
    if(r?.gone){gone++;kept.push(...r.kept);if(r.before)before.push(r.before);}else stay.push(x.dir);}
  const was=ttNamed(),fresh=stay.filter(d=>!was.includes(d));if(was.length)store.set(TT_LEFT,was.filter(d=>stay.includes(d)));
  if(l.length)log.info('agents','folders of earlier teams',{gone,stay:stay.length});
  const text=TMR.ended({stay:fresh,kept,before});if(text)ttName(text,fresh);}
