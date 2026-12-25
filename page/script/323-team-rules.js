/* ==================== the rules of a team with several builders ====================
   Which plan is taken, who owns which file, who may open now, how much memory the team can use, and the words of each
   agent's step. Roles: orchestrator, builder, reviewer, git (the git reviewer). */

/* @tmr-start: the pure team rules (no DOM, no globals, no storage); e2e/team-rules.test.mjs runs them in Node */
const TMR=(()=>{
  const TASKS=30,/* reviews of one task */ROUNDS=3,/* GB that stay free for the rest of the PC */KEEP=2;
  /* a path as Windows compares it; '' is the project folder itself, null is no path inside it */
  const path=p=>{
    const s=String(p??'').trim().replace(/\\/g,'/').toLowerCase();
    if(!s||/^(?:\/|[a-z]:)/.test(s))return null;
    const parts=s.split('/').filter(x=>x&&x!=='.');
    return parts.includes('..')?null:parts.join('/');};
  /* p is o, or lies in it; both from path() */
  const within=(p,o)=>p!==null&&o!==null&&(p===o||o===''||p.startsWith(o+'/'));
  /* the inner one of each pair, as it was written, once */
  function overlap(a,b){
    const out=new Map(),add=(p,x)=>{if(!out.has(p))out.set(p,x);};
    for(const x of a)for(const y of b){const p=path(x),q=path(y);if(within(p,q))add(p,x);else if(within(q,p))add(q,y);}
    return[...out.values()];}

  const name=t=>`task ${t.id} ("${t.title}")`,quote=l=>l.map(x=>`"${x}"`).join(', ');
  /* takes the orchestrator's tasks as they came; why: one sentence or two back to it, about the first thing that is wrong */
  function plan(tasks){
    const no=why=>({ok:false,why});
    if(!Array.isArray(tasks)||!tasks.length)return no('The plan has no tasks. Give at least one.');
    if(tasks.length>TASKS)return no(`The plan has ${tasks.length} tasks, and ${TASKS} is the most. Put small ones together.`);
    const str=v=>String(v??'').trim(),list=v=>[].concat(v??[]).map(str);
    const L=tasks.map(t=>({id:str(t?.id),title:str(t?.title),task:str(t?.task),files:list(t?.files),needs:list(t?.needs)})),by=new Map();
    for(const [i,t] of L.entries()){
      if(!t.id)return no(`Task number ${i+1} in the list has no id.`);
      if(!t.title)return no(`Task ${t.id} has no title.`);
      if(by.has(t.id))return no(`Two tasks have the id ${t.id}: "${by.get(t.id).title}" and "${t.title}". Give each its own.`);
      if(!t.task)return no(`There is no text that says what to do in ${name(t)}.`);
      if(!t.files.length)return no(`There are no files in ${name(t)}. Name the files or folders it owns.`);
      const bad=t.files.filter(f=>path(f)===null);
      if(bad.length)return no(`The files of ${name(t)} must be paths inside the project, from its folder on. These are not: ${quote(bad)}.`);
      const wild=t.files.filter(f=>/[*?]/.test(f));
      if(wild.length)return no(`The files of ${name(t)} cannot be patterns: ${quote(wild)}. Name the folder instead, for example src and not src/**.`);
      by.set(t.id,t);}
    for(const t of L){const bad=t.needs.filter(n=>!by.has(n));if(bad.length)return no(`What ${name(t)} needs is not in the plan: ${quote(bad)}.`);}
    /* all that a task waits for, also through other tasks */
    const before=new Map(L.map(t=>{const all=new Set(),go=[...t.needs];while(go.length){const n=go.pop();if(!all.has(n)){all.add(n);go.push(...by.get(n).needs);}}return[t.id,all];}));
    const waits=(a,b)=>before.get(a.id).has(b.id);
    const first=L.find(t=>waits(t,t));
    if(first)return no(`These wait for each other in a circle, so none can start: ${L.filter(t=>waits(first,t)&&waits(t,first)).map(name).join(', ')}. Change what they need.`);
    for(const [i,a] of L.entries())for(const b of L.slice(i+1)){
      if(waits(a,b)||waits(b,a))continue;
      const both=overlap(a.files,b.files);
      if(both.length)return no(`Two tasks that can run at the same time own the same files, ${name(a)} and ${name(b)}: ${quote(both)}. Give them to one of the two, or let one need the other.`);}
    return{ok:true,tasks:L};}
  /* a task here has st: next, now or done */
  function ready(tasks){
    const done=new Set(tasks.filter(t=>t.st==='done').map(t=>t.id));
    return tasks.filter(t=>t.st==='next'&&t.needs.every(n=>done.has(n))).map(t=>t.id);}
  /* the changed files a builder does not own; mockups may always be made */
  function outside(changed,owned){
    const own=owned.map(path);
    return changed.filter(f=>{const p=path(f);return!/^(?:mockups|mocks)\//.test(p)&&!own.some(o=>within(p,o));});}

  /* agents: the open ones, with the orchestrator. A builder leaves the last place to an open builder without a reviewer;
     the git reviewer only needs a place */
  function place(agents,lim,role,opener){
    const count=f=>agents.filter(f).length,left=lim.all-agents.length;
    const reviewers=id=>count(a=>a.role==='reviewer'&&a.opener===id);
    if(left<1)return'wait';
    if(role==='reviewer'&&reviewers(opener)>=lim.reviewers)return'wait';
    if(role==='builder'&&(count(a=>a.role==='builder')>=lim.builders||left===1&&agents.some(a=>a.role==='builder'&&!reviewers(a.id))))return'wait';
    return'ok';}
  /* the most the team can use at once, in GB. who: the program of each role, gb: what one agent of each program takes.
     Tried for every number of builders, since a reviewer can take more than a builder; + 1 is the git reviewer */
  function memory(who,lim,gb,freeGb){
    let most=0;
    for(let b=1;b<=Math.min(lim.builders,lim.all-1);b++)most=Math.max(most,b*gb[who.builder]+Math.min(b*lim.reviewers+1,lim.all-1-b)*gb[who.reviewer]);
    const use=Math.round((gb[who.orchestrator]+most)*100)/100;
    return{use,free:freeGb,fits:use<=freeGb-KEEP};}

  const STEPS={
    orchestrator:{reading:'Reading the project',planning:'Planning',watching:'Watching',deciding:'Deciding',finishing:'Finishing'},
    builder:{preparing:'Getting ready',building:'Building',checking:'Checking',review:'In review',fixing:'Fixing',merging:'Merging',merged:'Merged'},
    reviewer:{reading:'Reading',reported:'Reported'},
    git:{solving:'Solving a clash',checking:'Checking the result',done:'Done'}};
  const WAITS={place:'Waiting for a place',memory:'Waiting for memory',user:'Waits for you',answer:'Waits for an answer'};
  /* reads four fields: role; step, a key of STEPS[role] or 'stopped'; waits, a key of WAITS or empty, which shows in place
     of the step; round, 1 to 3, only while a builder's step is review */
  function step(a){
    if(a.step==='stopped')return'Stopped';
    if(a.waits)return WAITS[a.waits];
    return STEPS[a.role][a.step]+(a.step==='review'?`, round ${a.round} of ${ROUNDS}`:'');}
  return{ROUNDS,path,overlap,plan,ready,outside,place,memory,step};
})();
/* @tmr-end */
