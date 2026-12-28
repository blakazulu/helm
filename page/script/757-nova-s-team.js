/* ==================== Nova AI and the agents' team (parts 324 and 3241) ====================
   nova_tool team: start one, say how it goes, pause, go on, stop. Her words go into the goal only; the start of a team of
   three is the user's spoken request. One with several builders opens its own agents and runs commands, so she starts it only
   after the user's spoken approval of all that she read out (ttWant, novaApprove), never with "Work without asking me for permission"; in the
   start window she may press nothing but Cancel. It stops only by their click (ttAskStop), and she may pause it, but only
   their click on Resume goes on. She answers nothing an
   agent asks: the Start buttons on an agent's request, an agent's own question, a push, a member that stopped by itself and
   what becomes of the work are the user's clicks (NOVA_PRESS_NEVER), and she types into no window that waits for them. What
   else reaches such a window from outside the team is held by tmShut and tmHandsOff; every way in is in a table in
   e2e/team-engine.test.mjs. */
/* a team's window whose agent, or its program, waits for the user's answer */
const tmNeeds=t=>!!t.tm&&(TMR.asking(ttOf(t)||{})||tmAsking(t));
/* the window of an agent that is part of a team with several builders at work, also while it rests: only the team and the user's own
   keys type there. Text of Nova AI, a terminal or the pad would come between it and its work, or go off with Nova's next reminder */
const tmAtWork=t=>!!ttOf(t)&&!ttOver()&&TMR.live(ttOf(t));
/* any of these: no text, no Ctrl+C and no end by Nova AI */
const tmShut=t=>!!t&&(tmNeeds(t)||tmAtWork(t));
/* a press on el would do that: Stop in the cockpit (its row is about window data-aid), Talk, Paste again, the question about
   text that was dropped on the window, and the @ list, which writes into the window it was opened from */
function tmHandsOff(el){
  if(el.closest('.spot')&&tmShut(SP.mention))return true;
  const row=el.closest('[data-aid]'),t=row?tiles.find(t=>t.aid===row.dataset.aid):tiles.find(t=>t.el.contains(el));
  return tmShut(t)&&['[data-ck="stop"]','.mic','[data-pic="again"]','.dlg [data-ans]:not([data-ans="cancel"])'].some(s=>el.matches(s));}
/* the question about the kept team: 'asked' once it is on the screen, 'gone' when its project's folder is not there, so it cannot
   go on; '' when there is none (another Nova window has the team, or nothing is kept any more) */
const teamAsked=how=>new Promise(done=>{teamOffer.shown=gone=>done(gone?'gone':'asked');teamOffer(how).catch(()=>{}).then(()=>done(''));});
/* what agents wrote is data, never plain words of the answer */
const tmWrote=x=>x?{plan:novaUntrusted(x,'from the agents'),planMax:x.length+100}:{};
/* a team with several builders, in the words of the tree (TMR.spoken) */
function ttSays(){
  const x=TMR.spoken(TT),wrote=[x.asks,x.work&&'What each one works on:\n'+x.work].filter(Boolean).join('\n\n');
  return{ok:true,said:[x.line,TMR.won(TT)&&TMR.NEXT,x.waits,x.waits&&'Read out what is asked. Only the user answers, by a click in the team.',wrote&&NOVA_UNTRUSTED_NOTE].filter(Boolean).join(' '),
    items:x.steps,count:x.steps.length,cap:30,project:baseName(TT.cwd),...tmWrote(wrote)};}
function teamSays(){
  if(TT)return ttSays();const T=TEAM;if(!T){const r=teamKept();return{ok:true,said:'No team is open.'+(r?` One was at work in ${baseName(r.cwd)} when Nova closed; ${r.v===2?'continue asks the user on screen whether it goes on':'continue brings it back'}, unless it is at work in another Nova window.`:'')};}const n=teamNeeds(),who=TM_ROLE[T.turn][0];
  const s=n==='ship'?'The orchestrator wants to commit and push. Only the user can say yes, in the team.':T.st==='met'?'The team reached its goal.':T.st==='stopped'?'The team is stopped.':T.st==='paused'?'The team is paused.':T.st==='stuck'?'The team waits for the user: the same problem came back '+TM_STUCK+' times.':T.st==='limit'?'The team waits for the user: its rounds are over and there is more to do.'
    :T.checking?'Nova runs the project\'s check on the builder\'s work.':T.st==='check'?'The team waits for the user: the project\'s check failed '+TM_STUCK+' times.':T.st==='cant'?'The '+who.toLowerCase()+' could not be started. The user can click Continue on the team.':n==='ask'?'The '+who.toLowerCase()+' asks something only the user can answer, in its window.':n==='look'?'The '+who.toLowerCase()+' has not started yet; the user should look at its window.':n==='quiet'?'The '+who.toLowerCase()+' stopped before it finished. The user can click Continue on the team.':T.q?'The builder asked the orchestrator a question, and the orchestrator is on it.':'The '+who.toLowerCase()+' is at work.';
  const now=!teamOver()&&T.plan[T.cur]?.title;
  return{ok:true,said:s+(T.plan.length?` ${tmDone()} of ${T.plan.length} tasks done, round ${T.rd}.`:'')+(now?' '+NOVA_UNTRUSTED_NOTE:''),project:baseName(T.cwd),...tmWrote(now&&'Task at work: '+now)};}
/* the approval that is there is for a team with several builders */
const ttYes=()=>String(NAP.apr?.key??'').startsWith('team:');
/* the start window with what the user said, for them to read and start (teamSheet). p: the project; more: what else she says. They
   decide there now, so a yes from before is gone */
function ttShows(p,goal,fill,more=''){
  if(ttYes())NAP.apr=null;
  teamSheet(p.item,goal,undefined,fill);return{ok:true,said:`Nothing has started. Nova shows the start window for ${p.label}, filled in; the user looks at it and clicks Start.${more}`};}
/* start with several builders. The first call answers needs_approval with read, all that the user must hear; the same call after their
   spoken approval starts the team, with every check of the Start click. All of it is worked out on each call: when something is not
   as she read it out, the approval is gone and she asks again. Only the user turns on "Work without asking me for permission", and the commands are
   the project's own (teamRuns): nothing she says sets either. The start window opens instead when the user wants to see it, when it is
   more than can be read out, and for a card (a step of a plan, a click), which does not show what is read. TT_ALOUD: in characters. The
   approval holds for NOVA_APPROVE_MS, and reading it out is part of that */
const TT_ALOUD=900;
/* what the user may say beside "starting" for the yes; with another project or verb in it, it is none */
const TT_SAY=['team','צוות','התחיל','הפעיל','פתוח'];
async function ttWant(p,goal,who,on,a,ctx){
  const [can,own,runs,free]=await Promise.all([teamCan(p.item),teamOwn(p.item),teamRuns(p.item),memFree()]);
  const v=TMR.start({pick:who,on,several:true,can,codex:own.codex}),n=TMR.wish(a),last=TMR.lastTime(store.get(TEAM_KEY),on),size=n.custom?TMR.sizes(true,n.lim):TMR.sizes(last.custom,last.lim),warn=v.warn?' '+v.warn:'';
  if(ctx?.cancelled)return{error:'Called off.'};if(v.why)return{error:'Several builders cannot work in '+p.label+'. '+v.why};
  if(TEAM||TT)return{error:'A team is open already. One team at a time.'};if(dialogOpen)return{error:novaBusy};
  const {manager,...rest}=v.who,m=TMR.memLine(TMR.memory({orchestrator:manager,...rest},size.lim,memTakes(),free),true),x={cwd:p.item,goal,who:v.who,lim:size.lim,mode:own.claude,...runs};
  const read=TMR.readBack({...x,project:p.label,names:Object.fromEntries(Object.values(v.who).map(i=>[i,aiOf(i).n])),low:m.low?m.text:''}),key=TMR.startKey(x);
  if(a.show_window||ctx?.plan||ctx?.userOk||read.length>TT_ALOUD)return ttShows(p,goal,{who,several:true,...(n.custom?n:{})},` ${size.text}${warn}`);
  const changed=ttYes()&&NAP.apr.key!==key;if(changed)NAP.apr=null;
  const g=await novaApprove(ctx,{tool:'team',key,act:'starting a team in '+p.label,words:[p.label],also:TT_SAY,note:warn});
  if(g)return g.needs_approval?{...g,said:TMR.readAll(changed)+' '+g.said,read}:g;
  /* the yes can take seconds to come */
  if(ctx?.cancelled)return{error:'Called off.'};if(TEAM||TT)return{error:'A team is open already. One team at a time.'};if(dialogOpen)return{error:novaBusy};
  const T=await novaSettle(teamStart(p.item,goal,v.who,0,runs.check,null,{lim:size.lim,free:false,setup:runs.setup}),novaLeft(ctx,5000));
  if(T===NOVA_GOING||T===NOVA_ASKED)return{ok:true,said:'The team is starting.'};
  return T?{ok:true,said:`Started a team in ${p.label}. ${size.text}`}:{error:'The team did not start. The message on the screen says why.'};}
/* pause, continue and stop while a team with several builders is there. As with her presses, neither pause nor stop takes the keys from what the
   user types in there (ttKeysHeld); a pause closes only what lies over the map */
function ttDoes(k){
  const r=ttSays();if(ttOver())return{error:r.said};
  if(k==='continue')return TT.paused?{error:'The team is paused. Only the user goes on with it, with Resume in the team.'}:r;
  if(k==='pause'){
    if(TT.starting||TT.st!=='run')return{error:'Nothing was paused: '+(TT.starting?'the team is still starting':'Nova is still getting the team back in order')+'. Try again in a moment.'};
    if(!TT.paused&&TT.ui?.open&&ttKeysHeld())return{error:'Nothing was paused: the user is typing in a window of the team, and that would close it. They can click Pause themselves.'};
    return ttPause()?{ok:true,said:"Paused the team. Every agent finishes the step it is in and then waits. Only the user's own click on Resume goes on."}:r;}
  if(TT.starting)return{error:'Nothing was stopped: the team is still starting. The user can click Cancel in the start window, or stop it in a moment.'};
  if(TT.st!=='run')return{error:'Nothing was stopped: Nova is still getting the team back in order. Try again in a moment.'};
  if(dialogOpen)return{error:novaBusy};
  if(ttKeysHeld())return{error:'Nothing was stopped: the user is typing in a window of the team, and the question would take the keys away from there. They can click Stop themselves.'};
  ttAskStop(null,false).catch(()=>{});
  return{ok:true,said:'Nova asks the user on screen whether the team stops. Only their own click stops it.'};}
Object.assign(NOVA_MAP,{
  appearance:{line:'mode (light, dark), style (glass, flat), terminals (light, dark)',nd:'Look',main:'mode',
    decl:{description:'Changes how Nova looks, at once. Give only what the user asked to change. mode auto follows Windows. terminals covers Claude, Codex and OpenCode windows; same follows the mode. No argument answers how it is now.',
      parameters:{type:'object',properties:{mode:{type:'string',enum:['light','dark','auto']},style:{type:'string',enum:['glass','flat']},terminals:{type:'string',enum:['same','light','dark']}}}},
    run:async a=>{
      for(const [k,v] of [['mode',a.mode],['look',a.style],['term',a.terminals]])if(v)SET[k]=v;
      if(a.mode||a.style||a.terminals){applySettings(true);if(NWZ.su&&NWZ.el&&nwzHas('look'))suAgain('look');}
      return{ok:true,mode:SET.mode,style:SET.look,terminals:SET.term};}},
  team:{line:'a team of AI agents on a goal: start, status, pause, continue, stop',nd:'Team',main:'action',
    decl:{description:'A team is an orchestrator, a builder and a reviewer: AI agents that work on one goal in a project until it is met. No action says how it is doing: each agent\'s step, who waits for the user and what is asked. start needs project and goal, in the user\'s own words; name an agent for a role only when the user did. multiple_builders, only when the user wants several builders at once: the first call answers needs_approval with read. Read all of it out, ask for the phrase, then make the same call again. pause holds it, and only the user goes on. You never answer an agent.',
      parameters:{type:'object',properties:{action:{type:'string',enum:['start','status','pause','continue','stop']},project:NOVA_PROJ,goal:{type:'string',description:'What must be true when it is done'},
        orchestrator:{type:'string',enum:['claude','codex','opencode']},manager:{type:'string',enum:['claude','codex','opencode'],description:'Old name of orchestrator'},builder:{type:'string',enum:['claude','codex','opencode']},reviewer:{type:'string',enum:['claude','codex','opencode']},
        rounds:{type:'integer',description:'The most rounds; left out, until the goal is met'},
        multiple_builders:{type:'boolean'},show_window:{type:'boolean',description:'Only when the user wants to see or change the start window first'},builders:{type:'integer',description:'How many at once, 2 to 5'},reviewers:{type:'integer',description:'For each builder, 1 to 3'},agents:{type:'integer',description:'In all: 6, 8 or 12'}}}},
    run:async(a,ctx)=>{
      const k=a.action||(novaClean(a.goal)?'start':'status');if(k==='status')return teamSays();
      if(k==='start'){
        if(TEAM||TT)return{error:'A team is open already. One team at a time.'};
        const goal=novaClean(a.goal);if(!goal)return{error:'Ask the user what the goal is.'};
        const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;
        const on=aiOn().map(x=>x.id);if(!on.length)return{error:'No agent is on. The user can turn one on in Settings > Agents.'};
        const last=store.get(TEAM_KEY)||{},who={},several=a.multiple_builders??(a.builders>1||a.reviewers>1||a.agents>3);
        for(const [i,r] of TM_KEYS.entries()){const w=TM_AGENT[r==='manager'?a.orchestrator||a.manager:a[r]];if(w&&!on.includes(w))return{error:aiOf(w).n+' is not on. The user can turn it on in Settings > Agents.'};who[r]=w||(on.includes(last[r])?last[r]:on[i%on.length]);}
        if(REAL&&!(await desktop.fs.exists(m.item).catch(()=>false)))return{error:'That folder is gone.'};
        if(ctx?.cancelled)return{error:'Called off.'};
        /* a question, or the start window she filled in: no other team starts behind it */
        if(dialogOpen)return{error:novaBusy};
        /* a new team would take the place of the kept one, and only the user can let that go */
        if(REAL&&teamKept()){
          if(await teamAsked('new'))return{error:'A team from before Nova was closed still waits, and Nova can keep only one. Nova asks the user on screen what becomes of it. Start the new one once they answered.'};
          if(teamKept())return{error:TT_ELSE+' One team at a time.'};}
        if(several)return ttWant(m,goal,who,on,a,ctx);
        const rounds=clamp(0,a.rounds|0,99);if(a.show_window)return ttShows(m,goal,{who,several:false,...(rounds?{rounds}:{})});
        /* the user was just asked about another team: a call that lost its numbers, or came too early, starts none in its place */
        if(ttYes()&&novaAprOpen())return{error:'Nothing has started: the user was just asked about a team with several builders. Ask the user which team they want. That one: the same call as before, with multiple_builders. A team of three: they say "cancel" to the other one first.'};
        const T=await teamStart(m.item,goal,who,rounds,teamCheckOf(m.item));
        return T?{ok:true,said:`Started a team in ${m.label}: ${TM_KEYS.map(r=>TM_ROLE[r][0].toLowerCase()+' '+aiOf(who[r]).s).join(', ')}.`}:{error:'The team could not start.'};}
      /* a team with several builders runs commands, and its builders may work without asking: the offer says so, and only the
         user's own click takes it on */
      if(TT)return ttDoes(k);
      if(!TEAM&&k==='continue'&&teamKept()?.v===2){if(dialogOpen)return{error:novaBusy};
        const q=await teamAsked('asked');if(q==='gone')return{error:'The team cannot go on: the folder of its project is not there. Nova asks the user on screen whether to let it go.'};
        return q?{ok:true,said:'Nova asks the user on screen whether the team goes on. Only their own click starts it.'}:{error:teamKept()?TT_ELSE+' It cannot go on here.':'No team is open.'};}
      if(!TEAM&&k==='continue'&&teamKept()){const T=await teamResume();return T?{ok:true,said:'The team goes on where it was when Nova closed.'}:{error:'The team could not start.'};}
      if(!TEAM)return{error:'No team is open.'};if(teamOver())return{error:teamSays().said};
      if(k==='pause'){if(TEAM.st!=='run')return teamSays();teamPause();return{ok:true,said:'Paused the team.'};}
      if(k==='continue'){if(TEAM.st==='run')return teamSays();teamGo();return{ok:true,said:'The team goes on.'};}
      teamStop();return{ok:true,said:'Stopped the team. Files already changed stay as they are.'};}}});
