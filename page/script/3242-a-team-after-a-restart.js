/* ==================== a team with several builders: after a restart, and its end ====================
   While it works the team is kept in Helm's settings (TMR.keep, v 2, under the key of the team of three), and forgotten when
   the goal is met or the user stops or closes it. What is kept can be older than what was done on the disk, so on "Go on"
   git says what is true (ttMend). Stop and Close ask once about merged work that is not in the project (ttAskStop,
   ttAskClose: what a button calls). At a start of Helm the folders of teams that are over go, when nothing is lost (ttSweep).
   TT also: mark, the builder whose merge is good but not marked so in the merge folder yet; was, the head before the user's
   own changes came in; cut, a result was being written when Helm closed; writing, one is; how, what the user chose for the
   merged work (put, keep, drop); said, what became of it, for the close; shown, the folders in the project with copied mockups */
const ttSid=a=>(a.t?.tmMet&&SESSION_ID.test(a.t.sid||'')?a.t.sid:a.sid)||'';
/* soon, at most three times a second; now: before and after each step that git remembers */
function ttSave(now=false){
  if(!now){ttSave.t||=setTimeout(()=>{ttSave.t=0;ttSave(true);},300);return;}
  const T=TT;if(!T||T.st!=='run'||!REAL)return;const k=TMR.keep(T,ttSid),s=JSON.stringify(k);if(s!==ttSave.last){ttSave.last=s;store.set(TM_KEPT,k);}}
function ttForget(){clearTimeout(ttSave.t);ttSave.t=0;ttSave.last='';store.set(TM_KEPT,null);}
/* the team that can go on, or null */
function ttKept(){const r=store.get(TM_KEPT);return!TT&&TMR.kept(r)&&Object.values(r.who).every(i=>aiOf(i))?r:null;}

/* ---- Go on ---- */
/* st back: not at work yet, so nothing opens, merges or is saved */
function ttFrom(r){
  const {v,queue,...x}=JSON.parse(JSON.stringify(r)),at=id=>x.agents.find(a=>a.id===id);
  for(const a of x.agents){a.t=null;if(!TMR.live(a))continue;TMR.lost(x,a);Object.assign(a,{opens:0,told:0,quiet:0,since:0,mark:0,due:0,lost:false});}
  return{...x,st:'back',queue:queue.map(at).filter(TMR.live),job:null,ship:null,how:'',said:[],cut:!!x.finish,trees:new Set(x.trees),git:ttLine(),heavy:ttLine()};}
/* the folders as they are, and the merge folder back at its last good head. Gives the builders' folders, by name. An error:
   the team cannot go on now, and stays kept */
async function ttMend(T){
  const H=desktop.helm,l=(await T.git(()=>H.teamLeft())).filter(x=>x.team===T.id),there=new Set(l.filter(x=>x.top).map(x=>x.name));for(const x of l)T.trees.add(x.name);
  /* closed while it was made: nobody worked from it yet */
  if(!T.start){if(T.trees.has('m')&&(await T.git(()=>H.teamRemove(T.cwd,T.id,'m',false))).gone)T.trees.delete('m');return there;}
  if(!there.has('m')){
    if(T.head!==T.start)throw new Error('The merge folder of the team is gone, and it had the merged work of the builders.');
    await T.git(()=>H.teamRemove(T.cwd,T.id,'m',false));T.m=await T.git(()=>H.teamAdd(T.cwd,T.id,'m',T.start));await T.git(()=>H.teamReady(T.cwd,T.m));return there;}
  /* the last merge is good, and an undo must not take it out */
  if(T.mark){try{await T.git(()=>H.teamMerge(T.cwd,T.id,T.mark));}catch{}T.mark='';}
  const look=()=>ttTries(T,()=>H.teamAt(T.cwd,T.id,T.head)),good=s=>s.clean&&s.head===T.head;if(good(await look()))return there;
  try{await ttUndo(T);}catch(e){
    /* a merge was good, or the project has it already, and Helm closed before that was kept: it stays in. Its builder is
       merged again, which changes nothing but is checked. Only what is half done, or not from here, is an error */
    const s=await look();if(s.clean&&s.has){T.head=s.head;T.half=T.short=false;}else if(T.half)throw e;}
  return there;}
/* what each agent goes on with. job: the one that was at work. Gives the builders whose check was cut off */
async function ttPlaces(T,job,there){
  const H=desktop.helm,b=T.agents.find(a=>a.id===job?.a),redo=[];
  if(job?.kind==='merge'&&TMR.live(b)&&ttTask(b)?.st==='now'&&!ttTask(b).decide){T.queue=[b,...T.queue.filter(x=>x!==b)];b.step='merging';}
  /* its folder may be half way to its next task */
  if(job?.kind==='next'&&there.has(b?.id))try{await T.git(()=>H.teamNext(T.cwd,T.id,b.id));}catch{}
  for(const a of T.agents.filter(a=>a.role==='builder')){
    if(!TMR.live(a))continue;
    if(a.step==='merged'){if(TMR.holds(T,a))a.lost=true;else ttLeave(a);continue;}
    if(a.step==='preparing'){
      a.waits='place';Object.assign(ttTask(a),{st:'next',by:''});if(there.has(a.id)&&a.dir&&a.base)continue;
      /* nobody worked there. A copy that cannot be made again leaves its number to it */
      let r=null;try{r=await T.git(()=>H.teamRemove(T.cwd,T.id,a.id,false));}catch{}
      if(r?.gone){T.trees.delete(a.id);Object.assign(a,{dir:'',base:'',ready:false});}else T.agents=T.agents.filter(x=>x!==a);
      continue;}
    if(!there.has(a.id)){a.dir='';ttEnd(a,'Helm was restarted, and its folder is gone, with what was done there.');continue;}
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
  const T=TT=ttFrom(r),no=why=>{if(TT===T)TT=null;TM.free=false;log.info('agents','kept team cannot go on yet');return why;},ids=Object.values(T.who);let redo;
  try{
    if(ids.some(i=>!aiHere(i)))await aiLook();
    const not=ids.find(i=>!aiHere(i));if(not)return no((aiOf(not)?.n||'An agent')+' is not on this PC. Install it in Settings > Agents.');
    redo=await ttPlaces(T,r.job,await ttMend(T));}
  catch(e){return no(ttSay(e));}
  const o=ttLead();if(T.short){T.finish=false;ttSend(o,{kind:'notice',from:'',text:TT_SHORT+' Nothing more can be put into the project. Tell the user.'});}
  TM.free=T.free;ttBrief(o);if(!await ttWindow(o,o.sid))return no(aiOf(T.who.orchestrator).n+' could not be started.');
  /* its window was closed at once: that stopped the team */
  if(TT!==T||T.st!=='back')return'';T.st='run';T.timer=setInterval(ttTick,1000);log.info('agents','kept team goes on',{tasks:T.tasks.length,done:T.tasks.filter(t=>t.st==='done').length,agents:T.agents.filter(TMR.live).length});
  ttSave(true);for(const a of redo)ttCheck(a);if(T.finish)ttPut();ttIdle();ttMerge();ttFill();ttPaint();return'';}
/* the user does not want it any more: it closes like any other, with the same question about its merged work */
async function ttLetGo(r){
  if(TEAM||TT)return null;const T=TT=ttFrom(r);T.st='stopped';T.finish=T.cut=false;T.queue=[];log.info('agents','kept team let go');
  /* what cannot be brought in order stays as it is */
  try{await ttMend(T);}catch{T.half=true;}
  const how=T.half?'keep':await ttEndAsk(false);return TT===T?ttClose(how||'keep'):null;}

/* ---- the end: merged work that is not in the project. Nothing is deleted or written without the user's own click ---- */
const ttLoose=T=>T.st!=='met'&&!!T.head&&T.head!==T.start&&!T.writing&&!(T.finish&&!T.job);
/* put, keep or drop; '' when there is nothing to ask, or it was asked before; null: not now */
async function ttEndAsk(stop){
  const T=TT;if(T.asking)return null;T.asking=true;
  try{for(;;){
    if(T.how||!ttLoose(T))return T.how||'';
    const head=T.head,x=TMR.endAsk(T,stop),how=await askChoice(x.title,x.text,x.buttons);if(TT!==T)return null;
    /* without a window there is nothing to go back to */
    if(how==='cancel')return T.agents.some(a=>a.t)?null:'keep';
    /* the click was for the numbers it showed */
    if(T.head===head&&ttLoose(T))return how;}}
  finally{T.asking=false;}}
/* Stop, for one agent (a) or the team */
async function ttAskStop(a=null){
  const T=TT;if(!T||ttOver())return;if(a&&a.role!=='orchestrator'){ttStop(a);return;}
  const how=await ttEndAsk(true);if(how!==null&&TT===T&&!ttOver())ttStop(null,undefined,how);}
/* Close. end: what ttClose gives; it can take as long as a command that still runs, so the view never waits for it */
async function ttAskClose(){
  const T=TT;if(!T)return null;const asks=!T.how&&ttLoose(T),how=await ttEndAsk(false);if(how===null||TT!==T)return null;
  if(!asks&&!ttOver()){const r=await askChoice('Close the team?','It is still at work. This closes all its windows. Work that is not merged stays in its folders.',[['cancel','Keep it',false,true],['close','Close team',true]]);if(r!=='close'||TT!==T)return null;}
  return{end:ttClose(how)};}
/* the close light of a member's window: without the orchestrator the team stops. true: close it */
async function ttCloseOne(t){
  const T=TT,a=ttOf(t);if(a.role!=='orchestrator'||ttOver())return true;
  if(!T.how&&ttLoose(T)){await ttAskStop();return TT===T&&ttOver();}
  return await askChoice('Close the orchestrator?','The team stops. The other windows stay open.',[['cancel','Keep it'],['close','Close and stop',true]])==='close'&&TT===T;}
/* the user hears it at once, or with the rest when the team closes */
function ttTellUser(T,text){if(TT===T)toast(text,12000);else T.said.push(text);}
/* the merged work goes into the project after the team was stopped. Nobody is there to solve a clash: then it stays */
async function ttPutEnd(T){
  let why='';
  try{
    if(T.half)await ttUndo(T);if(T.short)throw new Error(TT_SHORT);
    for(let i=0;;i++){const r=await ttWrite(T);if(r.t!=='put'){why='You changed the same lines while the team worked.';break;}if(!r.failed.length)break;if(i>=2){why='These files are in the way: '+r.failed.map(f=>f.file).slice(0,10).join(', ')+'.';break;}await ttWait(TT_MS.pause);}
  }catch(e){why=ttSay(e);}
  if(!why){T.st='met';T.how='';}
  /* it can be asked again when the team is closed */
  else if(TT===T)T.how='';
  log.info('agents','team result at the end',{put:T.put.length,all:!why});ttTellUser(T,TMR.putLine(T.put.length,why,T.m));if(TT===T)ttPaint();}
/* the merged work is thrown away while the windows of the others stay. First the copies of the builders whose work it was */
async function ttDropEnd(T){
  await Promise.all(T.leaving||[]);const r=await ttTree(T,'m',true);log.info('agents','merged work thrown away',{ok:!!r?.gone});
  if(r?.gone){T.kept=TMR.add(T.kept,r.kept,x=>x.at);T.before||=r.before;}
  ttTellUser(T,r?.gone?'The merged work was thrown away.':'The merged work could not be thrown away yet, because a program still uses its folder: '+T.m+'. Close the team to try again.');}
const ttDir=(T,n)=>n==='m'?T.m:T.agents.find(a=>a.id===n)?.dir||'';

/* ---- at a start of Helm: the folders of teams that are over. Only what loses nothing goes. The rest is named, once ---- */
const TT_LEFT='canvas-terminal-team-left',TT_CLOSING=new Set();
const ttNamed=()=>{const l=store.get(TT_LEFT);return Array.isArray(l)?l:[];};
async function ttSweep(){
  if(!REAL)return;const H=desktop.helm,r=store.get(TM_KEPT),keep=new Set([TT?.id,TMR.kept(r)?r.id:'',...TT_CLOSING]);let l,gone=0,kept=[],before=[];const stay=[];
  try{l=(await H.teamLeft()).filter(x=>!keep.has(x.team));}catch{log.warn('agents','team folders could not be looked for');return;}
  for(const x of l){let r=null;if(x.top)try{r=await H.teamRemove(x.top,x.team,x.name,false);}catch{}
    if(r?.gone){gone++;kept.push(...r.kept);if(r.before)before.push(r.before);}else stay.push(x.dir);}
  const was=ttNamed(),fresh=stay.filter(d=>!was.includes(d));if(l.length||was.length)store.set(TT_LEFT,stay);
  if(l.length)log.info('agents','folders of earlier teams',{gone,stay:stay.length});
  const text=TMR.ended({stay:fresh,kept,before});if(text)toast(text,15000);}
