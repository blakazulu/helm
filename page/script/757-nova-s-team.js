/* ==================== Nova and the agents' team (part 324) ====================
   helm_tool team: start one, say how it goes, pause, go on, stop. Her words go into the goal only; the start is the
   user's spoken request. She answers nothing an agent asks: the Start buttons on an agent's request, an agent's own
   question and a member that stopped by itself are the user's clicks (NOVA_PRESS_NEVER). */
function teamSays(){
  const T=TEAM;if(!T){const r=teamKept();return{ok:true,said:'No team is open.'+(r?` One was at work in ${baseName(r.cwd)} when Helm closed; ${r.v===2?'continue asks the user on screen whether it goes on':'continue brings it back'}.`:'')};}const n=teamNeeds(),who=TM_ROLE[T.turn][0];
  const s=n==='ship'?'The orchestrator wants to commit and push. Only the user can say yes, in the team.':T.st==='met'?'The team reached its goal.':T.st==='stopped'?'The team is stopped.':T.st==='paused'?'The team is paused.':T.st==='stuck'?'The team waits for the user: the same problem came back '+TM_STUCK+' times.':T.st==='limit'?'The team waits for the user: its rounds are over and there is more to do.'
    :T.checking?'Helm runs the project\'s check on the builder\'s work.':T.st==='check'?'The team waits for the user: the project\'s check failed '+TM_STUCK+' times.':T.st==='cant'?'The '+who.toLowerCase()+' could not be started. The user can click Continue on the team.':n==='ask'?'The '+who.toLowerCase()+' asks something only the user can answer, in its window.':n==='look'?'The '+who.toLowerCase()+' has not started yet; the user should look at its window.':n==='quiet'?'The '+who.toLowerCase()+' stopped before it finished. The user can click Continue on the team.':T.q?'The builder asked the orchestrator a question, and the orchestrator is on it.':'The '+who.toLowerCase()+' is at work.';
  return{ok:true,said:s+(T.plan.length?` ${tmDone()} of ${T.plan.length} tasks done, round ${T.rd}.${!teamOver()&&T.plan[T.cur]?' Task at work: '+T.plan[T.cur].title+'.':''}`:''),project:baseName(T.cwd)};}
Object.assign(NOVA_MAP,{
  appearance:{line:'mode (light, dark), style (glass, flat), terminals (light, dark)',nd:'Look',main:'mode',
    decl:{description:'Changes how Helm looks, at once. Give only what the user asked to change. mode auto follows Windows. terminals covers Claude, Codex and OpenCode windows; same follows the mode. No argument answers how it is now.',
      parameters:{type:'object',properties:{mode:{type:'string',enum:['light','dark','auto']},style:{type:'string',enum:['glass','flat']},terminals:{type:'string',enum:['same','light','dark']}}}},
    run:async a=>{
      for(const [k,v] of [['mode',a.mode],['look',a.style],['term',a.terminals]])if(v)SET[k]=v;
      if(a.mode||a.style||a.terminals){applySettings(true);if(NWZ.su&&NWZ.el&&nwzHas('helm'))suAgain('helm');}
      return{ok:true,mode:SET.mode,style:SET.look,terminals:SET.term};}},
  team:{line:'a team of AI agents on a goal: start, status, pause, continue, stop',nd:'Team',main:'action',
    decl:{description:'A team is an orchestrator, a builder and a reviewer: three AI agents that work on one goal in a project until it is met. No action says how the team is doing. start needs project and goal, in the user\'s own words; name an agent for a role only when the user did.',
      parameters:{type:'object',properties:{action:{type:'string',enum:['start','status','pause','continue','stop']},project:NOVA_PROJ,goal:{type:'string',description:'What must be true when it is done'},
        orchestrator:{type:'string',enum:['claude','codex','opencode']},manager:{type:'string',enum:['claude','codex','opencode'],description:'Old name of orchestrator'},builder:{type:'string',enum:['claude','codex','opencode']},reviewer:{type:'string',enum:['claude','codex','opencode']},
        rounds:{type:'integer',description:'The most rounds; left out, until the goal is met'}}}},
    run:async(a,ctx)=>{
      const k=a.action||(novaClean(a.goal)?'start':'status');if(k==='status')return teamSays();
      if(k==='start'){
        if(TEAM||TT)return{error:'A team is open already. One team at a time.'};
        const goal=novaClean(a.goal);if(!goal)return{error:'Ask the user what the goal is.'};
        const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;
        const on=aiOn().map(x=>x.id);if(!on.length)return{error:'No agent is on. The user can turn one on in Settings > Agents.'};
        const last=store.get(TEAM_KEY)||{},who={};
        for(const [i,r] of TM_KEYS.entries()){const w=TM_AGENT[r==='manager'?a.orchestrator||a.manager:a[r]];if(w&&!on.includes(w))return{error:aiOf(w).n+' is not on. The user can turn it on in Settings > Agents.'};who[r]=w||(on.includes(last[r])?last[r]:on[i%on.length]);}
        if(REAL&&!(await desktop.fs.exists(m.item).catch(()=>false)))return{error:'That folder is gone.'};
        if(ctx?.cancelled)return{error:'Called off.'};
        /* a new team would take the place of the kept one, and only the user can let that go */
        if(REAL&&teamKept()){if(dialogOpen)return{error:novaBusy};teamOffer('','new').catch(()=>{});return{error:'A team from before Helm was closed still waits, and Helm can keep only one. Helm asks the user on screen what becomes of it. Start the new one once they answered.'};}
        const T=await teamStart(m.item,goal,who,clamp(0,a.rounds|0,99),teamCheckOf(m.item));
        return T?{ok:true,said:`Started a team in ${m.label}: ${TM_KEYS.map(r=>TM_ROLE[r][0].toLowerCase()+' '+aiOf(who[r]).s).join(', ')}.`}:{error:'The team could not start.'};}
      /* a team with several builders runs commands, and its builders may work without asking: the offer says so, and only the
         user's own click takes it on */
      if(!TEAM&&k==='continue'&&teamKept()?.v===2){if(dialogOpen)return{error:novaBusy};teamOffer('','asked').catch(()=>{});return{ok:true,said:'Helm asks the user on screen whether the team goes on. Only their own click starts it.'};}
      if(!TEAM&&k==='continue'&&teamKept()){const T=await teamResume();return T?{ok:true,said:'The team goes on where it was when Helm closed.'}:{error:'The team could not start.'};}
      if(!TEAM)return{error:'No team is open.'};if(teamOver())return{error:teamSays().said};
      if(k==='pause'){if(TEAM.st!=='run')return teamSays();teamPause();return{ok:true,said:'Paused the team.'};}
      if(k==='continue'){if(TEAM.st==='run')return teamSays();teamGo();return{ok:true,said:'The team goes on.'};}
      teamStop();return{ok:true,said:'Stopped the team. Files already changed stay as they are.'};}}});
