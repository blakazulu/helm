/* ==================== the rules of a team with several builders ====================
   Which plan is taken, who owns which file, who may open now, how much memory the team can use, the words of each
   agent's step, and the agents' messages. Roles: orchestrator, builder, reviewer, git (the git reviewer). */

/* @tmr-start: the pure team rules (no DOM, no globals, no storage); e2e/team-rules.test.mjs runs them in Node */
const TMR=(()=>{
  const TASKS=30,/* reviews of one task */ROUNDS=3,/* GB that stay free for the rest of the PC */KEEP=2;
  /* the one table of roles. env: its word in NOVA_TEAM_ROLE (team.rs, team_guard.rs, part 136); the team of today (part 324)
     has other words there, so the two never mix */
  const ROLES={orchestrator:{env:'lead',name:'Orchestrator'},builder:{env:'maker',name:'Builder'},reviewer:{env:'checker',name:'Reviewer'},git:{env:'joiner',name:'Git reviewer'}};
  const roleOf=env=>Object.keys(ROLES).find(r=>ROLES[r].env===env)||'';
  /* a path as Windows compares it; '' is the project folder itself, null is no path inside it. Windows drops a dot or a
     space at the end of a name, and a shell reads ~ at the start as the home folder: neither is a path */
  const path=p=>{
    const s=String(p??'').trim().replace(/\\/g,'/').toLowerCase();
    if(!s||/^(?:\/|~|[a-z]:)/.test(s))return null;
    const parts=s.split('/').filter(x=>x&&x!=='.');
    return parts.some(x=>/[. ]$/.test(x))?null:parts.join('/');};
  /* p is o, or lies in it; both from path() */
  const within=(p,o)=>p!==null&&o!==null&&(p===o||o===''||p.startsWith(o+'/'));
  /* the inner one of each pair, as it was written, once */
  function overlap(a,b){
    const out=new Map(),add=(p,x)=>{if(!out.has(p))out.set(p,x);};
    for(const x of a)for(const y of b){const p=path(x),q=path(y);if(within(p,q))add(p,x);else if(within(q,p))add(q,y);}
    return[...out.values()];}

  const name=t=>`task ${t.id} ("${t.title}")`,quote=l=>l.map(x=>`"${x}"`).join(', ');
  const no=why=>({ok:false,why}),str=v=>String(v??'').trim();
  /* what is wrong with the files a task (its name) is to own, or '' */
  function wrong(files,of){
    if(files!=null&&(!Array.isArray(files)||files.some(f=>typeof f!=='string')))return`The files of ${of} must be a list of texts, one path in each.`;
    if(!files?.length)return`There are no files in ${of}. Name the files or folders it owns.`;
    const l=files.map(str),bad=l.filter(f=>path(f)===null),wild=l.filter(f=>/[*?]/.test(f));
    if(bad.length)return`The files of ${of} must be paths inside the project, from its folder on. These are not: ${quote(bad)}.`;
    return wild.length?`The files of ${of} cannot be patterns: ${quote(wild)}. Name the folder instead, for example src and not src/**.`:'';}
  /* takes the orchestrator's tasks as they came; why: one sentence or two back to it, about the first thing that is wrong.
     A task may have st (see ready): it stays, and what is done shares its files with anyone. Nova sets st, so take it
     out of what the orchestrator sent first */
  function plan(tasks){
    if(!Array.isArray(tasks)||!tasks.length)return no('The plan has no tasks. Give at least one.');
    if(tasks.length>TASKS)return no(`The plan has ${tasks.length} tasks, and ${TASKS} is the most. Put small ones together.`);
    const list=v=>[].concat(v??[]).map(str);
    const L=tasks.map(t=>({id:str(t?.id),title:str(t?.title),task:str(t?.task),files:list(t?.files),needs:list(t?.needs),...(['next','now','done'].includes(t?.st)?{st:t.st}:{})})),by=new Map();
    for(const [i,t] of L.entries()){
      if(!t.id)return no(`Task number ${i+1} in the list has no id.`);
      if(!t.title)return no(`Task ${t.id} has no title.`);
      if(by.has(t.id))return no(`Two tasks have the id ${t.id}: "${by.get(t.id).title}" and "${t.title}". Give each its own.`);
      if(!t.task)return no(`There is no text that says what to do in ${name(t)}.`);
      const bad=wrong(tasks[i].files,name(t));if(bad)return no(bad);
      by.set(t.id,t);}
    for(const t of L){const bad=t.needs.filter(n=>!by.has(n));if(bad.length)return no(`What ${name(t)} needs is not in the plan: ${quote(bad)}.`);}
    /* all that a task waits for, also through other tasks */
    const before=new Map(L.map(t=>{const all=new Set(),go=[...t.needs];while(go.length){const n=go.pop();if(!all.has(n)){all.add(n);go.push(...by.get(n).needs);}}return[t.id,all];}));
    const waits=(a,b)=>before.get(a.id).has(b.id);
    const first=L.find(t=>waits(t,t));
    if(first)return no(`These wait for each other in a circle, so none can start: ${L.filter(t=>waits(first,t)&&waits(t,first)).map(name).join(', ')}. Change what they need.`);
    for(const [i,a] of L.entries())for(const b of L.slice(i+1)){
      if(waits(a,b)||waits(b,a)||a.st==='done'||b.st==='done')continue;
      const both=overlap(a.files,b.files);
      if(both.length)return no(`Two tasks that can run at the same time own the same files, ${name(a)} and ${name(b)}: ${quote(both)}. Give them to one of the two, or let one need the other.`);}
    return{ok:true,tasks:L};}
  /* a task as the name of one folder: its title, with letters and digits of any language, - _ and dots inside. Windows keeps
     some names for devices, and Nova never looks into node_modules */
  function folder(t){
    const clean=s=>[...str(s).replace(/[^\p{L}\p{M}\p{N}_.-]+/gu,'-').replace(/^[-.]+/,'')].slice(0,40).join('').replace(/[-.]+$/,'');
    const s=clean(t.title);if(!s)return('task-'+clean(t.id)).replace(/-$/,'');
    return/^(?:(?:con|prn|aux|nul|(?:com|lpt)[0-9\u00b9\u00b2\u00b3])(?:\.|$)|node_modules$)/i.test(s)?'task-'+s:s;}
  /* more files for a task of the plan: ok with the whole plan, or why not. The same rules as for a new plan */
  function give(tasks,id,files){
    const t=tasks.find(t=>t.id===str(id));
    if(!t)return no(`There is no task ${str(id)||'without an id'} in the plan.`);
    if(t.st==='done')return no(`There is nothing to add to ${name(t)}: it is done. Give the files to another task.`);
    const bad=wrong(files,name(t));if(bad)return no(bad);
    const more=files.map(str).filter(f=>!t.files.some(o=>within(path(f),path(o))));
    const r=plan(tasks.map(x=>x===t?{...t,files:[...t.files,...more]}:x));
    /* plan gives its own fields only; the engine keeps more on a task */
    return r.ok?{ok:true,tasks:r.tasks.map((x,i)=>({...tasks[i],...x}))}:r;}
  /* a task here has st: next, now or done */
  function ready(tasks){
    const done=new Set(tasks.filter(t=>t.st==='done').map(t=>t.id));
    return tasks.filter(t=>t.st==='next'&&t.needs.every(n=>done.has(n))).map(t=>t.id);}
  /* the changed files a builder does not own; mockups may always be made */
  function outside(changed,owned){
    const own=owned.map(path);
    return changed.filter(f=>{const p=path(f);return!/^(?:mockups|mocks)\//.test(p)&&!own.some(o=>within(p,o));});}

  /* agents: the open ones, with the orchestrator. A builder, and a reviewer after its builder's first, leave the last
     place to an open builder without a reviewer; the git reviewer only needs a place */
  function place(agents,lim,role,opener){
    const count=f=>agents.filter(f).length,left=lim.all-agents.length;
    const reviewers=id=>count(a=>a.role==='reviewer'&&a.opener===id);
    if(left<1)return'wait';
    const last=left===1&&agents.some(a=>a.role==='builder'&&!reviewers(a.id));
    if(role==='reviewer'&&(reviewers(opener)>=lim.reviewers||last&&reviewers(opener)))return'wait';
    if(role==='builder'&&(count(a=>a.role==='builder')>=lim.builders||last))return'wait';
    return'ok';}
  /* the most the team can use at once, in GB. who: the program of each role (git: the reviewer's when it is left out), gb:
     what one agent of each program takes. Tried for every number of builders, since a reviewer can take more than a builder,
     and with and without the git reviewer */
  function memory(who,lim,gb,freeGb){
    let most=0;const git=gb[who.git??who.reviewer],rev=gb[who.reviewer];
    for(let b=1;b<=Math.min(lim.builders,lim.all-1);b++){
      const r=b*lim.reviewers,left=lim.all-1-b;
      most=Math.max(most,b*gb[who.builder]+Math.max(Math.min(r,left)*rev,left?git+Math.min(r,left-1)*rev:0));}
    const use=Math.round((gb[who.orchestrator]+most)*100)/100;
    return{use,free:freeGb,fits:use<=freeGb-KEEP};}

  const STEPS={
    orchestrator:{reading:'Reading the project',planning:'Planning',watching:'Watching',deciding:'Deciding',finishing:'Finishing'},
    builder:{preparing:'Getting ready',building:'Building',checking:'Checking',review:'In review',fixing:'Fixing',merging:'Merging',merged:'Merged'},
    reviewer:{reading:'Reading',reported:'Reported'},
    git:{solving:'Solving a clash',checking:'Checking the result',done:'Done'}};
  const WAITS={place:'Waiting for a place',memory:'Waiting for memory',user:'Waits for you',answer:'Waits for an answer'};
  /* a waits for the user: for an answer to what it asked, or for the browser's question about a site (site: {id, site, at}, part 327) */
  const asking=a=>a.waits==='user'||!!a.site;
  /* may an agent open this site (scheme, host and port) in Nova's browser? What runs on this PC it always may. free: the team works without
     asking for permission */
  const siteMay=(site,free)=>free||/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(site)?'yes':'ask';
  /* reads six fields: role; step, a key of STEPS[role] or 'stopped'; waits, a key of WAITS or empty, which shows in place
     of the step; low, its window is gone and there is no memory to open it again; paused, the team is paused and its call waits
     for Resume, but what waits for the user says so first; round, 1 to 3, only while a builder's step is review */
  function step(a){
    if(a.step==='stopped')return'Stopped';
    if(a.paused&&!asking(a))return'Paused';
    if(asking(a))return WAITS.user;
    if(a.waits||a.low)return WAITS[a.waits||'memory'];
    return STEPS[a.role][a.step]+(a.step==='review'?`, round ${a.round} of ${ROUNDS}`:'');}

  /* ---- the agents' messages. S: {agents, asks}, all plain data. On an agent: box (what it has not got yet), out (what its
     last calls got, by the call's number n) and waits. A message: {kind, from, who, id, text, st}, st being waiting,
     delivered or read; from is an agent's id, 'user', or '' for Nova; an answer also has asked, the question's text. An ask: {id, from, to, n, text, st}, st being open or done, n
     the call that waits for its answer, or null when it was given up; to is an agent's id or 'user' (askUser says what it has then) ---- */
  const who=a=>{const n=a.role==='git'?'':/\d+$/.exec(a.id)?.[0];return ROLES[a.role].name+(n?' '+n:'')+` (${a.id})`;};
  const live=a=>!!a&&a.step!=='stopped'&&!a.gone,here=(S,id)=>S.agents.find(a=>a.id===id&&live(a));
  const message=(S,m)=>{const f=S.agents.find(a=>a.id===m.from);return{...m,from:m.from||'',who:f?who(f):m.from==='user'?'The user':'Nova',st:'waiting'};};
  function send(S,to,m){(to.box??=[]).push(message(S,m));}
  const HEAD={question:m=>`Question ${m.id} from ${m.who}. Answer it with the tool answer and the id ${m.id}:\n\n`,answer:m=>`${m.who} answers your question ${m.id}.\n\n`,note:m=>`A note from ${m.who}:\n\n`};
  const words=l=>(l.length>1?`You have ${l.length} messages.\n\n`:'')+l.map(m=>(HEAD[m.kind]?.(m)??(m.from?`From ${m.who}:\n\n`:''))+m.text).join('\n\n---\n\n');
  /* team.rs cuts an answer at 128 KB (131,072 bytes), so only what fits goes, and the rest stays in the box. One message
     that alone is too long goes in parts */
  const MOST=130000,MORE='\n\n---\n\nThis is not all. Call get_work for the rest.',size=l=>new TextEncoder().encode(words(l)+MORE).length;
  function fit(l){
    let k=l.length;while(k>1&&size(l.slice(0,k))>MOST)k--;
    if(k>1||size(l.slice(0,1))<=MOST)return[l.slice(0,k),l.slice(k)];
    const [m]=l,part=n=>[{...m,text:m.text.slice(0,n)}];let n=m.text.length;
    while(size(part(n))>MOST)n=Math.floor(n*MOST/size(part(n)))-1;
    if(/[\uD800-\uDBFF]/.test(m.text[n-1]))n--;
    return[part(n),[{...m,text:m.text.slice(n)},...l.slice(1)]];}
  /* messages go with the answer to call n, and stay in out until it is sure that they arrived (off) */
  function hand(a,n,all){
    const [l,rest]=fit(all);for(const m of l)m.st='delivered';
    if(rest.length)a.box=[...rest,...(a.box||[])];
    a.out=[...(a.out||[]),{n,l}].slice(-4);return words(l)+(rest.length?MORE:'');}
  /* all that waits for a, as the answer to its get_work n, or null. A note alone wakes nobody: it comes with the next
     message, or when the call is a fresh one */
  function take(a,n,fresh=false){
    const l=a.box||[];if(!l.length||!fresh&&l.every(m=>m.kind==='note'))return null;
    a.box=[];return hand(a,n,l);}
  const asked=(S,a,n)=>S.asks.find(q=>q.st==='open'&&q.from===a.id&&q.n===n);
  /* a makes call n: it read what it got before, and waits in no earlier call any more */
  function called(S,a,n){
    for(const o of a.out||[]){o.age=(o.age||0)+1;for(const m of o.l)m.st='read';}
    for(const q of S.asks)if(q.from===a.id&&q.n!==n)q.n=null;
    if(a.waits==='answer')a.waits='';}
  /* the program gave up on call n: what the call got never arrived, so it goes back, also when the next call came first.
     After a second call it was read for sure. When that was an answer of the user's, and a asked the same again meanwhile (old,
     askUser), that question is over (q) and its call gets the answer: gives what close gives, else null */
  function off(S,a,n){
    const q=asked(S,a,n),i=(a.out||[]).findIndex(o=>o.n===n&&!(o.age>1));
    if(q){q.n=null;if(a.waits==='answer')a.waits='';}
    if(i<0)return null;const [o]=a.out.splice(i,1);for(const m of o.l)m.st='waiting';
    const re=S.asks.find(q=>q.from===a.id&&q.old?.n===n),x=re&&o.l.find(m=>m.from==='user'&&m.id===re.old.id);
    a.box=[...o.l.filter(m=>m!==x),...(a.box||[])];if(!x||re.st!=='open')return null;
    const to=re.n;end(S,re);if(to===null){a.box.unshift(x);return{ok:true,to:a,n:null,q:re};}
    return{ok:true,to:a,n:to,say:hand(a,to,[x]),q:re};}
  /* a asks in call n, after an earlier call was given up, what is answered by now: the answer, or ''. It may be in the box, or
     on its way to the call just before this one, which was given up without a word yet: then it goes with this call instead,
     so its off cannot bring it twice. An answer of the user's (user) counts only from the box, where it surely was not read:
     the same words can be a new question, about new work, and nobody but the user answers that */
  function had(a,n,text,user){
    const is=m=>m.kind==='answer'&&m.asked===text&&(m.from==='user')===user,last=user?null:(a.out||[]).find(o=>o.age===1),box=a.box||[],l=[...(last?.l||[]),...box].filter(is);
    if(!l.length)return'';
    if(last)last.l=last.l.filter(m=>!is(m));a.box=box.filter(m=>!is(m));return hand(a,n,l);}
  /* a's question, in its call n, to the one who opened it. The same words again, after the call was given up: the same
     question, or its answer (say) */
  function ask(S,a,n,text){
    const say=had(a,n,text,false);if(say)return{ok:true,say};
    const to=here(S,a.opener);
    if(!to)return no('Nobody is there to ask. Decide it yourself, and say so when you hand in your work.');
    if(!text)return no('The question is empty.');
    const was=S.asks.find(q=>q.st==='open'&&q.from===a.id&&q.to!=='user'&&q.text===text);a.waits='answer';
    if(was)was.n=n;else{const id='q'+(S.asks.length+1);S.asks.push({id,from:a.id,to:to.id,n,text,st:'open'});send(S,to,{kind:'question',from:a.id,id,text});}
    return{ok:true,to};}
  /* a question is over. It stays in asks without what it said, so no id comes twice; the one who asked waits for what is
     still open */
  function end(S,q){
    q.st='done';q.n=null;q.text='';if(q.to==='user')Object.assign(q,{choices:[],files:[],key:'',keys:[]});
    const a=S.agents.find(x=>x.id===q.from);
    if(a?.waits==='user'||a?.waits==='answer')a.waits=mine(S,a).length?'user':S.asks.some(o=>o.st==='open'&&o.from===a.id&&o.n!==null)?'answer':'';}
  /* closes a question. The answer goes to the call that waits (n, say), or into the box (n null). An older answer of the
     user's that was not read yet comes before the new one, never after it */
  function close(S,q,m){
    const to=here(S,q.from),n=q.n,x=message(S,{...m,id:q.id});end(S,q);
    if(!to)return null;
    if(n==null){(to.box??=[]).push(x);return{ok:true,to,n:null};}
    const old=x.from==='user'?(to.box||[]).filter(m=>m.from==='user'):[];if(old.length)to.box=to.box.filter(m=>m.from!=='user');
    return{ok:true,to,n,say:hand(to,n,[...old,x])};}
  function answer(S,a,id,text){
    const q=S.asks.find(q=>q.id===id);
    if(q?.to!==a.id)return no(`Nobody asked you a question with the id ${id||'you gave (it is empty)'}.`);
    if(q.st!=='open')return no(`Question ${id} is answered already.`);
    if(!text)return no('The answer is empty.');
    return close(S,q,{kind:'answer',from:a.id,asked:q.text,text:`You asked:\n${q.text}\n\nThe answer:\n${text}`})||no('The one who asked is gone.');}

  /* ---- what the user is asked. Such an ask (to is 'user') also has: kind; choices, texts; files, the mockups it is about,
     {file, at}: the path in the agent's folder, and in the project ('' when it could not be copied); at, when (ms); tool, the
     call that waits; told, the ids of those who know of it; own, whether the user may answer in words of their own; old, {n, id}:
     the same words were answered in the call before (n) as question id, see off. kind is ask (the agent called ask_user), mockups (it did not, so
     Nova asks; the last choice is ELSE) or program (its own program asks, such as for a permission; key names that question
     and keys are its choices, for the cockpit). The first two hold every call of the agent until the user answered ---- */
  const ELSE='Something else';
  const mine=(S,a)=>S.asks.filter(q=>q.st==='open'&&q.to==='user'&&q.from===a.id),holds=(S,a)=>mine(S,a).find(q=>q.kind!=='program');
  /* all of them, the oldest first, as they are drawn */
  const asks=S=>S.asks.filter(q=>q.st==='open'&&q.to==='user').sort((a,b)=>a.at-b.at).map(q=>({id:q.id,agent:q.from,who:who(S.agents.find(a=>a.id===q.from)),kind:q.kind,text:q.text,choices:q.choices,files:q.files,at:q.at,own:q.own}));
  /* who is told about a's: the one who opened it, and the orchestrator */
  const tells=(S,a)=>S.agents.filter(x=>live(x)&&(x.id===a.opener||x.role==='orchestrator'&&a.role!=='orchestrator'));
  /* the mockups that the user is asked about now. mocked: those a builder's questions had before; pages: all in its copy; ask: its own
     question {text, choices}, or null when Nova looks by itself. One that was asked about comes again only when ask has its
     file name, whatever was changed in it. A name that is only the end of a longer one (x-a.html, x.a.html) is another file, in the
     letters of any language. One or two Hebrew letters and a hyphen before it are none: they mean "in", "from" and the like */
  const W='[\\p{L}\\p{M}\\p{N}_]',ALONE=`(?<!${W})(?:(?<!${W}[-.])|(?<=(?<!${W})[משהוכלב]{1,2}-))`;
  function mockPick(mocked,pages,ask){
    const said=ask?[ask.text,...ask.choices].join('\n'):'',named=p=>!!said&&new RegExp(ALONE+p.split('/').at(-1).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+`(?!${W})`,'iu').test(said);
    return pages.filter(p=>!mocked.includes(p)||named(p));}
  /* a builder asks the user something in its call n, and has not read an earlier answer of the user's: it gets that first */
  const answerFirst=(a,n)=>take(a,n,true)+'\n\n---\n\nThe user answered before you asked this, so Nova did not ask it. Read the answer first. If it does not settle what you ask now, call ask_user again.';
  /* x: {kind, text, choices, files, at, tool, key, keys, own}; n is the call that waits. say: the answer is there already; again:
     the same words once more, so nothing new to show. A new question takes the place of the one before, which nobody waits for */
  function askUser(S,a,n,x){
    /* fresh: with a mockup that was in no question yet, so the same words are a new question */
    const files=x.files||[],fresh=files.some(f=>!(a.mocked||[]).includes(f.file)),was=x.kind==='program'?null:holds(S,a);let text=str(x.text),choices=x.choices||[];
    if(x.kind==='mockups'){
      text=files.length===1?'It saved a mockup and did not ask about it. Should it be built like this?':`It saved ${files.length} mockups and did not ask about them. Which one should it build?`;
      choices=[...files.map(f=>f.file),ELSE];}
    if(!text)return no('The question is empty.');
    if(x.kind==='ask'&&!was&&!fresh){const say=had(a,n,text,true);if(say)return{ok:true,say};}
    if(was&&was.kind===x.kind&&was.text===text){Object.assign(was,{n,tool:x.tool,files:add(was.files,files,f=>f.file),...(x.kind==='ask'?{choices}:{})});return{ok:true,q:was,again:true};}
    const old=was?.files||[],last=x.kind==='ask'&&!fresh&&!old.length&&(a.out||[]).find(o=>o.age===1),m=last&&last.l.find(m=>m.from==='user'&&m.asked===text);if(was)end(S,was);
    const q={id:'q'+(S.asks.length+1),from:a.id,to:'user',n,text,st:'open',kind:x.kind,choices,files:add(old,files,f=>f.file),at:x.at,tool:x.tool||'',told:[],key:x.key||'',keys:x.keys||[],own:x.kind!=='program'||!!x.own,old:m?{n:last.n,id:m.id}:null};
    S.asks.push(q);a.waits='user';return{ok:true,q};}
  /* the user's answer to question id: one of its choices (pick, its place in the list), words of their own (text), or both.
     inWindow: they wrote to the agent in its own window, which has their words already; it may ask the same again, so nothing is kept as the
     answer to these words. Gives what answer gives, and said */
  function settle(S,id,{pick=null,text='',inWindow=false}={}){
    const q=S.asks.find(q=>q.id===id&&q.to==='user');if(!q)return no('This question is not there.');
    if(q.st!=='open')return no('This question is answered already, or nobody waits for it any more.');
    const one=Number.isInteger(pick)?q.choices[pick]??'':'',more=str(text),other=q.kind==='mockups'&&pick===q.choices.length-1;
    if(!one&&!more&&!inWindow)return no('Pick an answer or write one.');
    const said=inWindow?'The user wrote to you in your window instead. Take what they wrote there as the answer. If it does not answer this, ask again with ask_user.':other?more||'It should be something else, none of them.':one&&more?`${one}\nThe user adds: ${more}`:one||more;
    const to=(q.kind==='mockups'?`You saved mockups and did not ask the user about them, so Nova asked: ${q.files.map(f=>f.file).join(', ')}.`:`You asked:\n${q.text}`)+`\n\nThe answer:\n${said}`
      +(other?'\n\nIf that does not tell you what to make, ask with ask_user.':'')
      +(q.files.length?'\n\nNova asks about each mockup only once. If you change one and the user should look at it again, call ask_user and name its file in the question.':'')
      +(['','get_work','ask_user'].includes(q.tool)?'':`\n\nYour call of ${q.tool} was not carried out, because it waited for this answer. Follow the answer first, then make the call again.`);
    const r=close(S,q,{kind:'answer',from:'user',asked:q.kind==='ask'&&!inWindow?q.text:'',text:to});
    return r?{...r,said}:no('The one who asked is gone.');}
  /* a note: from the one who opened an agent, between the orchestrator and any reviewer, and no other way */
  function tell(S,a,id,text){
    const may=x=>live(x)&&(x.opener===a.id||a.role==='orchestrator'&&x.role==='reviewer'||a.role==='reviewer'&&x.role==='orchestrator');
    const l=S.agents.filter(may),to=l.find(x=>id?x.id===id:a.role==='reviewer');
    if(!to)return no('You cannot tell that agent anything. '+(l.length?'You can tell: '+l.map(who).join(', ')+'. Give the id in the brackets.':'There is nobody you can tell now.'));
    if(!text)return no('The note is empty.');
    send(S,to,{kind:'note',from:a.id,text});return{ok:true,to};}
  /* what is still open for a, one sentence each; empty: it may finish. A reviewer that reported is not at work, though its
     window stays for the next round */
  function open(S,a){
    const more=(a.box||[]).filter(m=>m.kind!=='question').length,by=q=>S.agents.find(x=>x.id===q.from),qs=S.asks.filter(q=>q.st==='open');
    return[...qs.filter(q=>q.to===a.id&&live(by(q))).map(q=>`Question ${q.id} from ${who(by(q))} waits for your answer: ${q.text}`),
      ...qs.filter(q=>q.from===a.id&&here(S,q.to)).map(q=>`Your question ${q.id} has no answer yet. Call get_work to wait for it.`),
      ...S.agents.filter(x=>x.opener===a.id&&live(x)&&!['reported','merged','done'].includes(x.step)).map(x=>`${who(x)} is still at work.`),
      ...(more?[`${more===1?'A message':more+' messages'} you have not read. Call get_work.`]:[])];}
  const still=l=>'Not yet. This is still open:\n'+l.map(x=>'- '+x).join('\n');
  /* a was stopped or closed: its questions go, and those who asked it are told. Gives what close gave, for each of them */
  function gone(S,a){
    const mine=new Set(S.asks.filter(q=>q.st==='open'&&q.from===a.id).map(q=>q.id)),out=[];
    for(const x of S.agents)if(x.box)x.box=x.box.filter(m=>m.kind!=='question'||!mine.has(m.id));
    for(const q of S.asks)if(q.st==='open'&&(q.from===a.id||q.to===a.id)){const r=close(S,q,{kind:'gone',text:`${who(a)} is gone and did not answer your question ${q.id}. Decide it yourself, and say so when you hand in your work.`});if(r&&r.to!==a)out.push(r);}
    return out;}
  /* a's program is gone and another one takes its place: it waits in no call any more, and what was handed over but never
     read for sure comes again */
  function lost(S,a){
    for(const q of mine(S,a))if(q.kind==='program')end(S,q);
    for(const q of S.asks)if(q.from===a.id)q.n=null;if(a.waits==='answer')a.waits='';
    const l=(a.out||[]).flatMap(o=>o.l).filter(m=>m.st==='delivered');for(const m of l)m.st='waiting';
    a.out=[];a.box=[...l,...(a.box||[])];}

  /* ---- what the engine (part 3241) decides. On an agent also: task, its task's id; gone, it had nothing left to do and its
     window was closed; ask, a builder that is to open its reviewers. On a task: decide, why it waits for the orchestrator ---- */
  /* the numbers of the start window, within what works: a reviewer can always open */
  function limits(l){
    const n=(v,d,lo,hi)=>Math.min(hi,Math.max(lo,Math.round(Number(v))||d)),builders=n(l?.builders,3,1,5);
    return{builders,reviewers:n(l?.reviewers,1,1,3),all:n(l?.all,8,builders+2,12)};}
  /* the orchestrator's new plan over the one there is. Nova's own st counts, never a sent one, and what is merged stays as it
     was, also when it was left out. gone, changed, files: the ids of open tasks that are out, have another text, or other files;
     stays: merged ones that were sent with another text */
  function replan(old,sent){
    const was=t=>old.find(o=>o.id===str(t?.id)),full=Array.isArray(sent)?sent.map(t=>{const o=was(t);return o?.st==='done'?o:{...t,st:o?.st||'next'};}):[];
    const r=plan(full.length?[...old.filter(o=>o.st==='done'&&!full.some(t=>str(t.id)===o.id)),...full]:sent);if(!r.ok)return r;
    const open=r.tasks.filter(t=>t.st!=='done'&&was(t)),ids=l=>l.map(t=>t.id),same=(a,b)=>a.join('\n')===b.join('\n');
    return{ok:true,tasks:r.tasks.map(t=>({...was(t),...t})),gone:ids(old.filter(o=>!r.tasks.some(t=>t.id===o.id))),
      changed:ids(open.filter(t=>was(t).task!==t.task)),files:ids(open.filter(t=>was(t).task===t.task&&!same(was(t).files,t.files))),
      stays:ids(sent.map(was).filter((o,i)=>o?.st==='done'&&o.task!==str(sent[i].task)))};}
  /* the open task, other than id, that owns a file */
  const owner=(tasks,file,id)=>tasks.find(t=>t.id!==id&&t.st!=='done'&&t.files.some(o=>within(path(file),path(o))));
  /* who opens next, or null. Agents that wait (place, memory) are there already. A clash holds up every merge, so the git
     reviewer goes first; then a reviewer, then the builders in the plan's order. A builder whose work is merged and who has
     its window yet takes no place: it gets the next task (use), or makes way when all windows are taken (drop). Not while it
     waits for the user: the task would wait with it, or the question would go */
  function fill(S,lim){
    const waits=a=>a.waits==='place'||a.waits==='memory',idle=a=>a.role==='builder'&&a.step==='merged'&&a.waits!=='user',at=a=>S.tasks.findIndex(t=>t.id===a.task);
    const all=S.agents.filter(live),open=all.filter(a=>!waits(a)),busy=open.filter(a=>!idle(a)),free=open.filter(idle),of=r=>all.filter(a=>waits(a)&&a.role===r);
    const a=[...of('git'),...of('reviewer'),...of('builder').sort((a,b)=>at(a)-at(b))].find(a=>place(busy,lim,a.role,a.opener)==='ok');
    if(!a)return null;
    const use=a.role==='builder'&&free[0]||null;
    return{a,use,drop:!use&&open.length>=lim.all&&free[0]||null};}
  /* what the reviews of one version come to; l: how many problems each found */
  function verdict(l,round){const n=l.reduce((a,b)=>a+b,0);return{n,next:!n?'merge':round>=ROUNDS?'decide':'fix'};}
  /* what the git reviewer lost and gave no reason for. mended: what it changed since that was found */
  function unsaid(missing,left,mended=[]){
    const ok=new Set([...left.filter(x=>str(x?.reason)).map(x=>path(x.file)),...mended.map(path)]);return missing.filter(f=>!ok.has(path(f)));}
  /* work that is gone after the git reviewer. came: the files this merge changed; had: those that were changed before it began;
     now: what is different from before the merge; all: what is different from the team's start */
  function dropped(came,had,now,all){
    const out=(l,there)=>{const s=new Set(there.map(path));return l.filter(f=>!s.has(path(f)));};return add(out(came,now),out(had,all),path);}
  /* a with what of b it does not have yet, by key */
  const add=(a,b,key=x=>x)=>{const l=[...a];for(const x of b||[])if(!l.some(y=>key(y)===key(x)))l.push(x);return l;};
  /* the commit the user can go back to: the project before the first call that wrote there. r is what a result gave; one that
     wrote nothing has a snapshot that is no way back */
  const back=(had,r)=>had||(r.t==='clash'||r.files.length?r.before||null:null);
  /* what a must still do, so its turn may not end: get (something waits for it), answer, plan, decide, goal, finish,
     reviewers; or '' */
  function owes(S,a){
    if((a.box||[]).some(m=>m.kind!=='note'))return'get';
    if(S.asks.some(q=>q.st==='open'&&q.to===a.id))return'answer';
    if(S.asks.some(q=>q.st==='open'&&q.from===a.id))return'';
    if(a.role==='orchestrator')return!S.tasks.length?'plan':S.tasks.some(t=>t.decide||t.held)?'decide':S.tasks.every(t=>t.st==='done')&&!S.finish&&!S.job&&!S.short&&!S.asks.some(q=>q.st==='open'&&q.to==='user'&&q.kind!=='program')?'goal':'';
    if(a.ask)return'reviewers';if(a.sure)return'get';
    return['building','fixing','reading','solving'].includes(a.step)?'finish':'';}
  /* what to do about an agent that holds no call. secs: how long it is at rest; slow: a program whose rest shows late; ended:
     the program is gone; met: it called before; user: it waits for the user; stop: its own hook said that its turn ended,
     since its last call or reminder; keys: the user is in that window; told: it was reminded. look: only the user can see
     what it is (a sign-in, a limit), so nothing is typed */
  function stuck(x){
    if(x.user)return'';
    if(x.ended)return x.secs>=5?'reopen':'';
    if(!x.met)return x.secs>=60?'look':'';
    if(!x.owes||x.keys)return'';
    if(!x.stop)return x.secs>=120?'look':'';
    return x.secs<(x.slow?90:15)?'':x.told?'reopen':'remind';}

  /* ---- the start window (part 324) and what an agent takes (part 3243). Memory is in GB, and 0 free means that it is not
     known: too little is a warning, never a block ---- */
  const TYPICAL={claude:.9,codex:.35,open:1},LAST=5;
  const takes=had=>Object.fromEntries(Object.entries(TYPICAL).map(([k,v])=>[k,Number.isFinite(had?.[k])&&had[k]>0?had[k]:v]));
  /* one more measurement: the last ones, and the highest of them */
  function peak(l,gb){const last=[...(Array.isArray(l)?l:[]),Math.round(gb*100)/100].slice(-LAST);return{last,gb:Math.max(...last)};}
  const gbs=n=>Math.round(n*10)/10+' GB';
  /* whether one more agent that takes gb fits. young: the ones that opened just now, {gb, used}: they still grow to their gb */
  const room=(free,gb,young)=>!free||Math.round((free-KEEP-gb-young.reduce((n,y)=>n+Math.max(0,y.gb-y.used),0))*100)>=0;
  const SIZES={builders:[2,3,4,5],reviewers:[1,2,3],all:[6,8,12]};
  /* the team size as it is picked (l, only with custom): lim, all with which of its numbers can be picked, and the line */
  function sizes(custom,l){
    const of=k=>custom&&SIZES[k].includes(l?.[k])?l[k]:undefined,lim=limits({builders:of('builders'),reviewers:of('reviewers'),all:of('all')});
    const all=SIZES.all.map(n=>({n,ok:limits({...lim,all:n}).all===n}));if(!SIZES.all.includes(lim.all))lim.all=all.find(x=>x.ok).n;
    const {builders:b,reviewers:r}=lim,need=1+b+b*r;
    return{lim,all,text:`Up to ${b} builders, ${r} reviewer${r>1?'s':''} for each, ${lim.all} agents in all.`+(need>lim.all?` All at once is ${need}, so some wait.`:'')};}
  /* the team size that somebody asked for in words (Nova AI, part 757), as this window can show it: never more agents than asked,
     where that works. custom: a number was said */
  function wish({builders,reviewers,agents}){
    const n=limits({builders,reviewers,all:agents});
    return{custom:[builders,reviewers,agents].some(x=>x!=null),lim:sizes(true,{builders:Math.max(SIZES.builders[0],n.builders),reviewers:n.reviewers,all:SIZES.all.filter(x=>x<=n.all).at(-1)??SIZES.all[0]}).lim};}
  /* m: what memory() gave; part: how much of the free memory it is */
  function memLine(m,several){
    const all=`The whole team can use about ${gbs(m.use)}`,low=!!m.free&&!m.fits;
    return{low,part:m.free?Math.min(1,m.use/m.free):0,text:!m.free?all+'.':!low?`${all}. ${gbs(m.free)} is free, so it fits.`
      :`${all}, and ${gbs(m.free)} is free. `+(several?`Nova keeps ${KEEP} GB for your PC, so some wait.`:'Your PC may get slow.')};}
  /* who solves clashes: the reviewer's program, but it changes files, which Codex can only with its own sandbox on */
  const joiner=(who,codex)=>who.reviewer==='codex'&&codex!=='on'?who.builder:who.reviewer;
  /* what holds, from what the user picked. pick: the program of each role (manager, builder, reviewer); on: the programs that
     are on; several: the switch; can: null while it is looked up, {inner}, or {why}; codex: its sandbox for Windows, on, off or
     unknown. Gives several, why it cannot be on, who, no (the programs that cannot be builders) and warn, a line about that */
  function start({pick,on,several,can,codex}){
    const fix='Type /setup-default-sandbox in a Codex window to turn it on',may=on.filter(i=>i!=='codex'||codex!=='off');
    const why=can?.why||(may.length?'':`Only Codex is on, and it could not change files as a builder: its own sandbox is off. ${fix}, or turn on another agent in Settings > Agents.`);
    if(!several||why)return{several:false,why,who:{...pick},no:[],warn:''};
    const builder=may.includes(pick.builder)?pick.builder:may[0],no=on.filter(i=>!may.includes(i)),who={...pick,builder};
    return{several:true,why,who:{...who,git:joiner(who,codex)},no,warn:no.length?`Codex cannot be a builder yet: its own sandbox is off, so it could not change files. ${fix}.`
      :builder==='codex'&&codex==='unknown'?'Nova could not see whether Codex may change files on this PC. If its builders cannot, pick another agent.':''};}
  /* what an agent's start line has about permission and its sandbox (tmArgs, part 136). free: the team works without asking. A Claude
     orchestrator or reviewer has only tools that ask nothing. A Codex that may do all takes no other word about it: it refuses -a
     beside that. '' for the team of three and a helper, which have none of these roles */
  const WRITES=' -s workspace-write -c "sandbox_workspace_write.network_access=false" -c "sandbox_workspace_write.writable_roots=[]"';
  function flags(id,role,free){
    if(!ROLES[role])return'';const reads=role==='orchestrator'||role==='reviewer';
    if(id==='claude')return free&&!reads?' --dangerously-skip-permissions':'';
    if(id==='open')return free?' --auto':'';
    if(id!=='codex')return'';
    return free&&role==='reviewer'?' --dangerously-bypass-approvals-and-sandbox':(free?' -a never':'')+(reads?' -s read-only':WRITES);}
  /* the switch for that, for every agent of a team: on at first, and kept as the user left it (toKeep, lastTime) */
  const FREE='Work without asking me for permission';
  /* unasked: a Claude builder whose own settings let it work without asking (own_mode, agents.rs); Nova AI reads it out too (readBack).
     Whether any other builder asks, Nova does not know: there she says only what Nova does. freeLine: under the switch (on), for the
     programs of who. mode: Claude Code's own, from its settings. In auto Claude checks by itself what it does, and the switch takes
     that away too, so with it on that mode has the plain line. A Claude builder keeps the user's own MCP servers (tmArgs, part 136),
     and the guard sees only shell commands. web: agents have Nova's browser; guard: Nova's hooks are all in Codex, so its agents have
     the guard for Git too (codexhooks.rs), null while that is not known */
  const TOOLS='Claude can also use the tools you connected to it (MCP servers) without asking, and Nova does not hold those back.';
  const unasked=(builder,mode)=>builder==='claude'&&(mode==='bypassPermissions'||mode==='auto')?'Claude already works without asking: its own settings say so. A command could reach outside their copy.':'';
  const ALL='For every agent: orchestrator, builders and reviewers. You are asked only for decisions, and before a push.',WEB="Agents may open any website in Nova's browser, also where you are signed in.";
  /* a Codex reviewer has full access (flags), so Codex asks nothing before it uses a tool of another server either, and without the guard
     nothing holds it back from Git. Codex in the other roles has its sandbox, which keeps .git read-only */
  const FULL="and could reach anything on this PC. They can also use the tools you connected to Codex (MCP servers) without asking, and Nova does not hold those back.";
  function freeLine(on,who,mode,{web=false,guard=null}={}){
    if(!on)return'This is off, so whether an agent asks is up to its own settings. When it is on, no agent asks: orchestrator, builders and reviewers. You are then asked only for decisions, and before a push. '
      +(unasked(who.builder,mode)||'A command could then reach outside their copy.');
    const own=mode!=='auto'&&unasked(who.builder,mode),claude=who.builder==='claude'||who.git==='claude',codex=Object.values(who).includes('codex');
    return[ALL,own||'Builders and the git reviewer run commands and change files without asking. A command could reach outside their copy.',own&&who.git&&who.git!=='claude'&&'The git reviewer runs commands and changes files without asking too.',
      claude&&TOOLS,claude&&mode!=='bypassPermissions'&&'The first time, Claude shows a warning in its window, and you have to accept it there.',
      who.reviewer==='codex'&&"Codex reviewers run without Codex's sandbox, so they can run the project's tests, "+FULL,web&&WEB,
      codex&&guard===true&&"Codex agents are held back from Git by Nova's guard. If Codex asks to review Nova's hooks, open a Codex window and accept it before you start.",
      who.reviewer==='codex'&&guard===false&&"Nothing but their instructions keeps a Codex reviewer from Git. Settings > Agents installs Nova's guard for Codex."].filter(Boolean).join(' ');}
  /* beside the button that gives a team its next goal: whether its agents ask is as it was started, or as Claude's own settings say
     now: {head, more}, one line, and all that the start window says about it (o: web and guard, as there). '' when Nova knows of
     nothing that keeps them from asking */
  const unasking=(free,who,mode,o)=>free?{head:`"${FREE}" is on for this team.`,more:freeLine(true,who,mode,o)}:{head:unasked(who.builder,mode),more:''};
  const noteLine=(files,inner)=>(files?`The builders also see your ${files} uncommitted file${files>1?'s':''}. `:'')
    +(inner?`${inner} git project${inner>1?'s':''} inside this one ${inner>1?'are':'is'} left out of their copies. `:'')+'Nova asks before it commits or pushes.';
  /* the tip of a program that takes gb. It holds for the team of three too, which does not wait */
  const tip=(gb,free)=>`One takes about ${gbs(gb)}`+(!free?'.':room(free,gb,[])?`. ${gbs(free)} is free.`:`, and ${gbs(free)} is free. That leaves less than the ${KEEP} GB that should stay free for your PC.`);
  /* several: the switch. The project must have been looked at then (can), or the start could be refused */
  const mayStart=(goal,several,can)=>!!goal.trim()&&(!several||!!can);
  /* whether a command field is kept for the project. late: its suggestion is still on its way, so empty is not the user's word */
  const keeps=(cmd,late)=>!late||!!cmd;
  /* what is kept of the choices for next time */
  const toKeep=({who,rounds,several,free,custom,lim})=>({...who,rounds,several,free,custom,lim});
  /* the choices as they were kept (s), with what is missing or wrong as at the first time. on: the programs that are on */
  function lastTime(s,on){
    const who={};['manager','builder','reviewer'].forEach((k,i)=>who[k]=on.includes(s?.[k])?s[k]:on[i%on.length]);
    return{who,rounds:[3,5,10].includes(s?.rounds)?s.rounds:0,several:s?.several===true,free:s?.free!==false,custom:s?.custom===true,lim:sizes(true,s?.lim).lim};}
  /* what Nova AI reads out before she starts such a team (part 757). who: the program of each role, as start gives it; names: from a
     program's id to its name; mode: Claude Code's own (unasked); low: the line about too little free memory, or '' */
  function readBack({project,goal,who,names,lim,setup,check,mode,low}){
    const n=k=>names[who[k]]||who[k],cmds=runs(setup,check);
    return[`The goal: ${goal}`,`The project: "${project}"`,`The orchestrator is ${n('manager')}, the builders are ${n('builder')}, the reviewers are ${n('reviewer')}, and the git reviewer is ${n('git')}.`,
      sizes(true,lim).text,cmds?`Nova runs ${cmds}.`:'Nova runs no command.',unasked(who.builder,mode)||"Nova does not turn off the builders' questions for permission. Whether they ask is up to their own settings.",low].filter(Boolean).join('\n');}
  /* what Nova AI is told to do with it. changed: she read out another one before */
  const readAll=changed=>(changed?'Something changed since you read it out: say so, and read all of it again. ':'')+"First read out every line of read, in the user's language, even if it is long. Only then ask.";
  /* what the user's approval of that holds for: another value of any of these is another start. Not the free memory, which changes
     all the time */
  const startKey=({cwd,goal,who,lim,setup,check,mode})=>'team:'+JSON.stringify([cwd,goal,['manager','builder','reviewer','git'].map(k=>who[k]),['builders','reviewers','all'].map(k=>lim[k]),setup,check,who.builder==='claude'?mode||'':'']);
  /* a first suggestion for the command that gets a copy ready. has: whether the project's folder has that file */
  const LOCKS=[['package-lock.json','npm ci'],['pnpm-lock.yaml','pnpm install --frozen-lockfile'],['yarn.lock','yarn install'],['bun.lock','bun install --frozen-lockfile'],['bun.lockb','bun install --frozen-lockfile']];
  const setupOf=has=>!has('package.json')?'':LOCKS.find(([f])=>has(f))?.[1]||'npm install --no-package-lock';
  /* ---- after a restart, and the end (part 3242) ---- */
  const KEPT='id cwd goal who lim free setup check facts tasks asks n m start head was mark work finish refused sum put before kept modes short shown old out paused earlier'.split(' ');
  /* the team as plain data, v 2 (the team of three keeps v 1). sid: an agent's session. Of one that is gone only what names it */
  function keep(T,sid){
    const id=a=>a?.id||'',agent=a=>{const {t,told,quiet,busy,off,since,mark,due,opens,looked,stalled,low,paused,said,site,...x}=a;
      return live(a)?{...x,sid:sid(a)}:{id:a.id,role:a.role,opener:a.opener,task:a.task,dir:a.dir,step:a.step,gone:!!a.gone,round:a.round,waits:'',box:[],out:[]};};
    return{v:2,...Object.fromEntries(KEPT.map(k=>[k,T[k]])),agents:T.agents.map(agent),trees:[...T.trees],queue:T.queue.map(id),job:T.job&&{kind:T.job.kind,a:id(T.job.a),g:id(T.job.g)}};}
  /* whether r is such a team */
  const kept=r=>r?.v===2&&/^[a-z0-9]{1,8}$/.test(r.id)&&!!str(r.cwd)&&!!str(r.goal)&&Object.keys(ROLES).every(k=>typeof r.who?.[k]==='string')
    &&['tasks','agents','asks','queue','trees','work','put','kept','modes'].every(k=>Array.isArray(r[k]))&&['setup','check'].every(k=>r[k]==null||typeof r[k]==='string')&&r.agents.every(a=>a&&ROLES[a.role])&&r.agents[0]?.role==='orchestrator'&&live(r.agents[0]);
  const many=(n,one,more=one+'s')=>`${n} ${n===1?one:more}`;
  /* the commands of a team, in words; '' without any */
  const runs=(setup,check)=>[setup&&`"${setup}" in each copy`,check&&`"${check}" to check the work`].filter(Boolean).join(' and ');
  /* the question whether it goes on. project: its name; why: what stopped the last try; old: git has more than these settings
     know, so their numbers say nothing; fresh: a new team is to start; gone: the project's folder is not there; web: as in freeLine.
     A team kept by Nova 0.24.0 or older had free for its builders only, and nothing in it tells: so it is said what free covers now */
  function offer(r,project,why='',{old,fresh,gone,web}={}){
    const done=r.tasks.filter(t=>t.st==='done').length,q=asks(r).filter(q=>q.kind!=='program').length;
    const cmds=runs(r.setup,r.check);
    return(why?`The team could not go on. ${why}\n\n`:'')+`A team with several builders was at work in ${project} when Nova closed${old?'. Some of its work is merged':r.tasks.length?`, with ${done} of ${many(r.tasks.length,'task')} merged`:''}.`
      +(q?` ${q===1?'1 question waits':q+' questions wait'} for you.`:'')+(r.free===true?` "${FREE}" is on for this team. It covers every agent now: orchestrator, builders and reviewers work without asking.`+(r.who.reviewer==='codex'?" Codex reviewers run without Codex's sandbox, "+FULL:'')+(web?' '+WEB:''):'')+(r.paused===true&&!gone?' It was paused, and "Go on" ends the pause too.':'')
      +(gone?' The project\'s folder is not there now. If you let the team go, its work stays in its own folders, and Nova names them.':cmds?` When it goes on, Nova runs ${cmds}.`:'')
      +(fresh?' Nova can keep only one team, so decide about this one before you start another.':'');}
  /* the question at Stop (stop) or Close: merged work that the project does not have. It says what throwing it away deletes.
     The last item of a button: only the user's own click counts. T.old: the tasks are not all that is merged, so only the
     files count, which are git's; T.cut: Nova was closed while it wrote into the project */
  function endAsk(T,stop){
    const n=T.tasks.filter(t=>t.st==='done').length,left=T.work.filter(f=>!T.put.some(p=>path(p)===path(f))).length,f=left||T.work.length,over=T.st!=='run',tasks=n===1?'this task':`these ${n} tasks`;
    return{title:stop?'Stop the team?':'Close the team?',
      text:`${T.old?'The team\'s work':`The work of ${many(n,'task')}`} is merged, but not ${T.cut?'all of it is ':''}in your project yet: ${many(f,'changed file')}.`
        +(T.cut?' Nova was closed while it wrote them, so a part of them may be in your project already, and stays there.':T.put.length?` ${T.put.length===1?'1 file is':T.put.length+' files are'} in your project already and stay there.`:'')
        +` Nova can put it into your project as changes that are not committed, or keep it in the team's own folder. Throwing it away deletes ${T.old?'this work':'the work of '+tasks} in ${many(f,'file')} for good.`+(over?'':' Work that is not merged stays in its folders.'),
      buttons:[['cancel',over?'Not now':'Keep working',false,true],['drop','Throw it away',false,false,true],['keep','Keep it',false,false,true],['put','Put it in the project',true,false,true]]};}
  /* what became of merged work that was put in after the team was stopped. dir: the merge folder; sent: its push, when that went through */
  const putLine=(n,why,dir,sent='')=>!why?`The team's work is in your project: ${many(n,'file')}${sent?'. '+sent:', not committed.'}`:`${n?'Only a part of the team\'s work':'The team\'s work'} ${n?`is in your project: ${many(n,'file')}`:'is not in your project'}. ${why} ${n?'The rest':'It'} is still in ${dir}.`;
  /* the user stopped the team and kept its merged work: where it is */
  const keptLine=dir=>`The team's merged work is not in your project. It is still in ${dir}.`;
  /* the merge folder (dir) does not have all of the merged work any more */
  const shortLine=dir=>`Something outside Nova changed the team's merge folder, so it may not have all of the merged work any more. Nova puts nothing more from it into your project. The folder is ${dir}.`;
  /* the same when Nova wrote it before it was closed, and nobody was told: what the user did with it since is not known */
  const wasPut=n=>`The team's work was put into your project: ${many(n,'file')}.`;
  /* ---- a next goal for a team whose goal is met (ttNextGoal, part 3242) ---- */
  const nextGoal=(goal,builders)=>`The user has a next goal for this team:\n\n${goal}\n\nYour last goal is met, and its work is in the user's project. The user may have changed or committed it since. Builders start from the project as it is now. Plan only the new goal with set_plan: the old tasks are done, and Nova does not know them any more.\n\nAt most ${builders} builders work at the same time. Tasks beyond that wait.`;
  /* how the orchestrator hears at the end of a goal that more can come, and what for */
  const MORE_GOAL='If the user writes you more work here, call next_goal with it and do nothing of it yourself. A question is no new work: answer it.';
  /* whether its call next_goal may start a round: '', or what it is told. Only a message that the user sent in its window opens that (sent), after
     the goal was met (met), after its last turn ended (stop) and after the last such call (used), all in ms, 0 for none; and only in the turn that
     this message began, or came into (began). won: the goal is met; nexting: Nova looks at a next goal already. What is not known, or at the same moment, is a no */
  const nextMay=x=>!x.won?'The goal is not met yet.':x.nexting?'Nova already looks at a next goal. Call get_work and wait.':x.began===true&&x.sent>x.met&&x.sent>x.stop&&x.sent>x.used?''
    :'Only the user gives this team a next goal. Nothing was started. If the user asked for more work, tell them to write it to you here and send it, or to click "What is next?" in the team.';
  /* the goals up to this one, which is met, with their summaries: for an orchestrator that lost its session. The newest is the last,
     and always there; the oldest go when it gets too long */
  const PAST=4000,PAST_GOAL=1200,PAST_SUM=2500,PART='\n\n---\n\n';
  function earlier(S){
    const cut=(x,n)=>{x=str(x);return x.length>n?x.slice(0,n).replace(/[\uD800-\uDBFF]$/,'')+'...':x;},one=`The goal:\n${cut(S.goal,PAST_GOAL)}\n\nThe summary:\n${cut(S.sum,PAST_SUM)||'None.'}`;
    let l=S.earlier?S.earlier+PART+one:one;while(l.length>PAST){const i=l.indexOf(PART);l=i<0?one:l.slice(i+PART.length);}return l;}
  /* the last words about a team: the folders that stay, the other versions of files, the way back, the copied mockups; or '' */
  function ended({said=[],stay=[],kept=[],before=[],shown=[]}){
    return[...said,...(stay.length?['Work of a team that is not in your project is still in: '+stay.join(', ')+'.']:[]),
      ...(kept.length?['Nova kept other versions of your files beside them: '+kept.map(x=>x.at).join(', ')+'.']:[]),
      ...(before.length?[`Your project as it was before the team is commit ${before.map(c=>c.slice(0,12)).join(', ')}. Git keeps it for about two weeks.`]:[]),
      ...(shown.length?['The mockups it showed you stay in your project: '+shown.join(', ')+'.']:[])].join(' ');}
  /* ---- the map on the board (part 3244): its cards, their columns and lines, and the list of what waits for the
     user. All of it is plain data; at is how far a builder is, 0 to 5 ---- */
  const short=a=>who(a).replace(/ \(.*/,''),lower=a=>short(a).toLowerCase(),problems=n=>n?many(n,'problem'):'no problems';
  const list=l=>l.length<2?l.join(''):l.slice(0,-1).join(', ')+' and '+l.at(-1);
  const AT={preparing:0,building:1,checking:2,review:3,fixing:3,merging:4,merged:5};
  /* why nobody works on a task yet */
  function taskWait(S,t){
    if(S.st==='met'||S.st==='stopped')return'Not done';
    if(t.held||t.decide)return'Waits for the orchestrator';
    const l=t.needs.filter(n=>S.tasks.find(x=>x.id===n)?.st!=='done'),n=l.map(Number),row=n.length>2&&n.every((x,i)=>Number.isInteger(x)&&(!i||x===n[i-1]+1));
    return!l.length?WAITS.place:'Waits for '+(l.length>1?'tasks ':'task ')+(row?l[0]+' to '+l.at(-1):list(l));}
  /* what reviewer a looks at; who: its name goes before that */
  const looks=(a,who='')=>!a.look?who:(who?who+' looks at: ':'Looks at: ')+(who?a.look.replace(/\s+/g,' '):a.look);
  const row=(id,a,more)=>({id,agent:a?.id||'',name:a?short(a):'',step:a?step(a):'',small:'',at:null,busy:!!a&&live(a)&&!a.waits&&!a.site&&!a.low&&!a.lost&&!a.paused&&!['reported','merged','done'].includes(a.step),
    user:!!a&&asking(a),dim:!!a&&(a.step==='stopped'||a.waits==='place'||a.waits==='memory'||!!a.low),open:!!a?.t,kids:[],...more});
  /* one row for each task, in the plan's order: its builder, or why it has none. lead: with the orchestrator, when its
     window has no place of its own; and the result, once the team is over */
  function tree(S,lead=false){
    const git=a=>row('a:'+a.id,a,{small:a.task?'Brings the work of task '+a.task+' together with the rest':'Brings your own changes together with the work'});
    const seen=new Set(),l=S.tasks.map(t=>{
      const of=S.agents.filter(a=>a.role==='builder'&&a.task===t.id),b=of.find(a=>live(a)&&a.step!=='merged')||of.at(-1),done=t.st==='done',a=b&&(live(b)||done||t.held)?b:null;
      const r=a?row('t:'+t.id,a,{small:t.title,at:done?5:(AT[a.step]??0),...(done&&!asking(a)?{step:STEPS.builder.merged,dim:false,busy:false}:{})})
        :row('t:'+t.id,null,{name:'Task '+t.id,step:done?STEPS.builder.merged:taskWait(S,t),small:t.title,at:done?5:null,dim:!done});
      for(const x of S.agents)if(live(x)&&!seen.has(x)&&(x.role==='reviewer'&&a&&x.opener===a.id||x.role==='git'&&x.task===t.id)){seen.add(x);
        r.kids.push(x.role==='git'?git(x):row('a:'+x.id,x,{small:looks(x),...(x.step==='reported'&&x.report&&!x.waits&&!x.site&&!x.paused?{step:step(x)+', '+problems(x.report.n)}:{})}));}
      return r;});
    for(const x of S.agents)if(x.role==='git'&&live(x)&&!seen.has(x))l.push(git(x));
    if(lead&&S.agents[0])l.unshift(row('o',S.agents[0],rests(S,S.agents[0])?{step:rest(S),busy:false}:{}));
    if(S.st==='met'||S.st==='stopped')l.unshift(row('end',null,{name:'Result',step:won(S)?'Goal reached':'Stopped'}));
    return l;}
  /* the goal is met, so the orchestrator is not at work any more */
  const rests=(S,a)=>S.st==='met'&&a.role==='orchestrator'&&a.step==='finishing'&&!a.waits;
  /* its word then. A team that was stopped, with its work put in after that, takes no more */
  const rest=S=>won(S)?'Waiting for your next goal':STEPS.git.done;
  const won=S=>S.st==='met'&&!S.halted;
  /* for Nova AI, while it waits for that goal */
  const NEXT='Only the user sends the next goal, in one of two ways: with "What is next?" in the team\'s window, or with "Back to the orchestrator" and a message that they write and send there. You may open "What is next?" for them, but you never write or send the goal.';
  const flat=l=>l.flatMap(r=>[r,...flat(r.kids)]);
  /* ---- the plan as a map: cols, the cards from left to right, each in the column after the last task it needs; lines, one for each
     need, from and to being ids of cards; loose, what a git reviewer without a task does. A card has the words of its row in tree
     and st: wait (nobody is at work on it), run, need (an agent of it waits for the user) or done; now, who is on it, or '', and by,
     the one agent it is about, or ''; said, the user's last answer to an agent of it, until the task is done ---- */
  function map(S){
    const l=tree(S),by=id=>S.agents.find(a=>a.id===id),needs=t=>[...new Set(t.needs)].map(n=>S.tasks.find(x=>x.id===n)).filter(Boolean),col=new Map();
    const depth=t=>{if(!col.has(t.id)){col.set(t.id,0);col.set(t.id,Math.max(0,...needs(t).map(n=>depth(n)+1)));}return col.get(t.id);};
    /* it has no window yet, or none any more until there is memory: not at work. on: those under a task that are, without a reviewer
       that reported, which is not looking any more */
    const held=a=>a.waits==='place'||a.waits==='memory'||!!a.low,on=r=>r.kids.map(k=>by(k.agent)).filter(a=>!held(a)&&a.step!=='reported');
    /* [now, by]. asks: the agent of the task that waits for the user. With nobody else, one that is held says what it waits for */
    const now=(r,asks)=>{
      const kids=on(r),rev=kids.filter(a=>a.role==='reviewer'),git=kids.find(a=>a.role==='git'),own=by(r.agent),wait=r.kids.map(k=>by(k.agent)).find(held);
      if(asks)return[short(asks)+' waits for you',asks.id];
      if(git)return['The git reviewer brings it together',git.id];
      if(rev.length)return rev.length>1?[rev.length+' reviewers look at it','']:[looks(rev[0],short(rev[0])),rev[0].id];
      return live(own)?[r.name+': '+r.step,own.id]:wait?[short(wait)+': '+step(wait),wait.id]:['',''];};
    const cards=S.tasks.map(t=>{
      const r=l.find(r=>r.id==='t:'+t.id),asks=S.agents.find(a=>live(a)&&a.task===t.id&&asking(a)),[line,who]=now(r,asks),done=t.st==='done',said=!asks&&!done&&S.agents.findLast(a=>live(a)&&a.task===t.id&&a.said)?.said;
      return{id:r.id,task:t.id,title:t.title,st:asks?'need':done?'done':r.dim&&!on(r).length?'wait':'run',word:r.step,at:r.at,agent:r.agent,now:line,by:who,said:said?`You said: ${said}`:'',tip:t.task};});
    const cols=[];S.tasks.forEach((t,i)=>(cols[depth(t)]??=[]).push(cards[i]));
    return{cols,lines:S.tasks.flatMap((t,i)=>needs(t).map(n=>({from:'t:'+n.id,to:'t:'+t.id,st:n.st!=='done'?'wait':['run','need'].includes(cards[i].st)?'flow':'done'}))),
      loose:l.filter(r=>{const a=by(r.agent);return a?.role==='git'&&!a.task&&!held(a);}).map(r=>'The '+lower(by(r.agent))+' '+r.small[0].toLowerCase()+r.small.slice(1)+'.')};}
  /* what a card shows: it is drawn again only when this changes */
  const sigCard=c=>JSON.stringify([c.title,c.st,c.word,c.at,c.agent,c.now,c.by,c.said,c.tip]);
  /* how far a task at work is (at), in words */
  const PARTS=['build','check','review','merge'],part=at=>PARTS[at-1]?`Step ${at} of ${PARTS.length}: ${PARTS[at-1]}`:'';
  /* what waits for the user, as it is drawn: a push, the questions with the oldest first (the browser's about a site, kind site, among them), and
     the agents whose window only the user can read. go: there is something to see in its window (or, for a push, in the card that asks about it). While the team is paused nobody goes
     on, and an agent that does nothing is no news */
  /* what a yes to a site means, also in the window of an agent that is in no such team (brMay) */
  const SITE=['Yes','Always on this site','No'],SITE_MAY='It can click, type and read on this site only, also where you are signed in.';
  function calls(S){
    const by=id=>S.agents.find(a=>a.id===id),lead=a=>a.role==='orchestrator',The=a=>lead(a)?'The orchestrator':short(a),qs=asks(S),out=[];
    const others=a=>{const l=S.agents.filter(x=>x!==a&&x.role==='builder'&&live(x)&&!x.waits&&!x.site&&x.step!=='merged').map(x=>x.id.slice(1));
      return S.allWait?'Nobody can go on before you answer.':[l.length?'Builder'+(l.length>1?'s ':' ')+list(l)+(l.length>1?' go on.':' goes on.'):'',lead(a)?'':'The orchestrator knows that '+lower(a)+' waits.'].filter(Boolean).join(' ');};
    if(S.ship?.st==='ask')out.push({id:'push',kind:'push',agent:'',title:'The orchestrator asks to push the work.',text:'',small:'Look at the files and the message first.',choices:[],tips:[],own:false,open:'',miss:'',go:true});
    const sites=S.agents.filter(a=>a.site&&live(a)).map(a=>({at:a.site.at,call:{id:a.site.id,kind:'site',agent:a.id,title:The(a)+' waits for you.',text:`It wants to use ${a.site.site} in Nova's browser.`,small:SITE_MAY,choices:SITE,tips:SITE,own:false,open:'',miss:'',go:false}}));
    for(const q of [...qs,...sites].sort((a,b)=>a.at-b.at)){
      if(q.call){out.push(q.call);continue;}
      const a=by(q.agent),base=c=>c.split('/').at(-1),bad=q.files.filter(f=>!f.at),/* mockups named a-table, b-map: their letters */abc=q.choices.slice(0,-1).map(c=>/^([a-z])(?:[-_. ]|$)/i.exec(base(c))?.[1].toUpperCase()),letters=q.kind==='mockups'&&abc.every(Boolean)&&new Set(abc).size===abc.length,
        of=(c,i)=>letters&&i<abc.length?abc[i]:q.kind==='mockups'&&i<q.choices.length-1&&q.choices.filter(x=>base(x)===base(c)).length===1?base(c):c;
      out.push({id:q.id,kind:q.kind,agent:q.agent,title:The(a)+' waits for you.',text:q.text,small:S.paused?'The team is paused.'+(q.kind==='program'?'':' It gets your answer when you click Resume.'):others(a),choices:q.choices.map(of),tips:q.choices,own:q.own,files:q.files,open:q.files.find(f=>f.at)?.at||'',go:q.kind==='program',
        miss:!bad.length?'':(q.files.length===1?'The mockup':bad.length+' of '+q.files.length+' mockups')+' could not be copied into your project, so the preview does not have '+(bad.length===1?'it':'them')+': '+bad.map(f=>f.file).join(', ')+'.'});}
    if(S.st==='run'&&!S.paused)for(const a of S.agents)if((a.looked||a.stalled)&&live(a)&&a.t&&!a.site&&!qs.some(q=>q.agent===a.id))
      out.push({id:'look:'+a.id,kind:'look',agent:a.id,title:The(a)+' needs you.',text:'It does nothing, and Nova cannot see why. Its window may show a sign-in or a limit.',small:'',choices:[],tips:[],own:false,open:'',miss:'',go:true});
    return out;}
  /* the one call that shows now, the oldest: c; more, how many wait after it, and after, that in words; line, the first line of what it
     asks; go, the word of its button. null: nothing waits */
  function need(S){
    const [c,...rest]=calls(S),n=rest.length;
    return c?{c,more:n,after:n?`${n} more ${n===1?'waits':'wait'} after this`:'',line:parted(c)[0]||c.small,go:c.open||c.kind==='mockups'?'Look at them':['push','look'].includes(c.kind)?'Look at it':'Answer'}:null;}
  /* what call c asks: its first line, and the rest of it */
  const parted=c=>{const [a,...l]=c.text.split('\n');return[a,l.join('\n').trim()];};
  /* what stands under the window of an agent whose program asks where Nova cannot read it, when Nova has no more to say about it */
  const INSIDE='It asks in its window.';
  /* a question about mockups (part 3246). use and again are the answers to Nova's own one, wish the field beside them */
  const PICK={list:'Mockups',full:'Open full size',miss:'Not copied',lost:'This mockup could not be copied into your project, so it cannot be shown here.',bad:'This mockup cannot be shown.',
    use:'Use ',again:'Ask for another round',wish:'Add a wish, or say what should change'};
  /* since when each question is what and where it is. l: [id, key] in their order, key being all that a click there would mean.
     One that just came, moved or changed takes no answer yet, and nor do those after it: they may have moved with it */
  function fresh(was,l,now){let news=false;
    return Object.fromEntries(l.map(([id,key],i)=>{const w=was?.[id];news||=!w||w.i!==i||w.key!==key;return[id,news?{i,key,at:now}:w];}));}
  /* the question before one agent is stopped: what happens then depends on how far it is */
  function stopAsk(S,a){
    const b=S.agents.find(x=>x.id===a.opener),of=x=>S.agents.filter(r=>r!==x&&r.role==='reviewer'&&live(r)&&r.opener===(x.role==='builder'?x.id:x.opener));
    const text=a.role==='builder'?(a.step==='merged'?'Its work is merged already. Nothing is lost, and its window closes.':'Its work so far stays in its folder, and the orchestrator decides what happens with its task.'+(of(a).length?' Its reviewers stop too.':''))
      :a.role==='git'?'The merge it works on is taken back, and the orchestrator decides what happens.'
      :a.step==='reported'?'Its review is handed in already. Its window closes.'
      :of(a).length?'The review goes on with the other reviewers.':(b?short(b):'Who opened it')+' is told, and opens another one.';
    return{title:'Stop '+lower(a)+'?',text:text+(asking(a)?' Its question to you goes too.':'')};}
  function line(S){
    const n=S.tasks.filter(t=>t.st==='done').length,m=S.tasks.length,done=m?n+' of '+many(m,'task')+' merged':'',l=S.agents.filter(a=>live(a)&&a.waits!=='place'&&a.waits!=='memory').length;
    const x=S.st==='back'?['Getting the team back in order']:S.st==='met'||S.st==='stopped'?won(S)?['Goal reached','waiting for your next goal']:['Stopped',done]:S.paused?['Paused',done]:S.finish?['Putting the work into your project']:[done,l+' of '+S.lim.all+' agents'];
    return x.filter(Boolean).join(', ');}
  /* the state of a's window, for the cockpit: {w, st}, w being the tree's word for its step, and st what it looks like there */
  function word(S,a){
    const done=rests(S,a);
    return{w:done?rest(S):step(a),st:asking(a)?'waiting':a.paused?'idle':done||['merged','reported','done'].includes(a.step)?'done':a.waits||a.step==='stopped'?'idle':'working'};}
  /* ---- the Status panel: its words, and what it says. All from the team and from facts about each window that somebody else read ---- */
  const STATUS=Object.freeze({read:'Reading what the agents wrote',sum:'Summary',last:'Last sign of each agent',terms:Object.freeze(['Done','Now','Left','Finish']),again:'Try again',fresh:'Refresh',button:'Status',
    tip:'What the team is doing right now',shut:'Close the status',label:'Status of the team',mid:'Summary and last signs',still:' What Nova sees itself is still right.',by:' Claude wrote the summary from what the agents wrote, so it can be wrong.',checked:t=>'Checked at '+t+'.',
    why:Object.freeze({none:'The summary needs Claude Code, and Nova did not find it on this PC.',signin:'The summary needs Claude Code, and it is not signed in.',limit:'The summary could not be written: Claude has reached its limit.',
      time:'The summary took too long.',bad:'The summary could not be written.',empty:'The agents have not written anything yet.'})});
  /* minutes without a word: from here on an agent is quiet, or looks stuck */
  const STATUS_MIN=5,mins=ms=>Math.floor(ms/60000);
  const ago=ms=>ms==null?'':ms<60000?'just now':ms<3600000?many(mins(ms),'minute')+' ago':lasted(ms)+' ago';
  /* facts, by an agent's id; one without a window has none, and gets no row: {rests, its window rests; held, it waits inside a call to
     Nova; bg, how many commands and agents of it run in the background; read, its file could be read; at, when it last wrote (ms, or
     null); call, since when a tool call is open (ms, or null); cmd, that call runs a command}. The open call of one that is held is its wait for Nova (Codex calls Nova
     through its command runner), so it is no open work. took: how long the team is at work.
     Gives t (need, held, stuck or run), title, why, a row for each agent, and total. A command that still runs always wins over
     silence, also over the engine's own alarm: a long one is never called stuck. Nor is one that waits in a call to Nova, for its
     silence alone, and while the team is paused nobody is */
  function status(S,facts,now,took){
    const l=S.agents.filter(a=>live(a)&&facts[a.id]).map(a=>{
      const f=facts[a.id],call=f.call!=null&&!f.held,open=call||f.bg>0,min=f.at==null?0:mins(now-f.at),free=!asking(a)&&!a.waits&&!a.paused,alarm=!!(a.looked||a.stalled);
      return{a,f,call,open,min,alarm,bad:!open&&!S.paused&&(alarm||f.read&&f.rests&&!f.held&&min>=STATUS_MIN&&free&&!!owes(S,a)),
        quiet:free&&min>=STATUS_MIN&&!['merged','reported','done'].includes(a.step)&&(open||!f.rests&&!f.held)};});
    const say=({a,f,call,bad})=>asking(a)?(a.site?'Asks to use a website':'Asked you a question'):bad?'Nothing is running':call&&f.cmd?'A command has been running for '+many(Math.max(1,mins(now-f.call)),'minute')
      :f.bg>0?'Something still runs in the background':step(a)+(f.read?'':'. Nova cannot read its notes');
    const c=calls(S).find(c=>c.kind!=='look'),b=l.find(x=>x.bad),q=l.filter(x=>x.quiet).reduce((m,x)=>!m||x.min>m.min?x:m,null);
    const [t,title,why]=c?['need','Waiting for you',c.title+(c.small?' '+c.small:'')]:S.paused?['held','Paused','Nobody goes on until you click Resume.']
      :b?['stuck',short(b.a)+' looks stuck',b.alarm?'It does nothing, and Nova cannot see why. Its window may show a sign-in or a limit.':`It did nothing for ${many(b.min,'minute')}, and none of its commands is running.`]
      :q?['run','Working, quiet for '+many(q.min,'minute'),q.open?short(q.a)+(q.f.cmd||q.f.bg>0?' waits for a command that is still running. Long commands look like this.':' started something that has not come back yet.'):`${short(q.a)} wrote nothing for ${many(q.min,'minute')}, but its window still shows work.`]:['run','Working','Nothing needs you.'];
    return{t,title,why,agents:l.map(x=>({id:x.a.id,role:x.a.role,name:short(x.a),ago:x.f.at==null?'':ago(now-x.f.at),line:say(x),mark:asking(x.a)?'ask':x.bad?'bad':''})),
      total:(took?lasted(took)+' so far. ':'')+`${S.tasks.filter(t=>t.st==='done').length} of ${many(S.tasks.length,'task')} merged, ${many(S.work.length,'file')} in the merged work.`};}
  /* what the one who writes the summary gets from Nova: the tasks, each with the word on its card, and v, what status gave. Titles are an
     agent's words and can be long: each is cut, and so are all the tasks together, but never v */
  const SUM_TITLE=100,SUM_PLAN=3000;
  function sumPlan(S,v){
    const cut=(s,n)=>s.length>n?s.slice(0,n).replace(/[\uD800-\uDBFF]$/,'')+'...':s,cards=map(S).cols.flat(),tasks=S.tasks.map(t=>`${t.id}. ${cut(t.title,SUM_TITLE)}: ${cards.find(c=>c.task===t.id).word}`).join('\n');
    return cut(tasks,SUM_PLAN)+`\nNova's own reading: ${v.title}. ${v.why}`;}
  /* the same for the demo's made-up run (demo): facts, with a long command of builder 1 while it builds and checks, and the summary, which follows the run */
  function statusDemo(S,now){
    const cmds=a=>['building','checking'].includes(a?.step),facts=Object.fromEntries(S.agents.filter(a=>live(a)&&a.t).map((a,i)=>{const cmd=a.id==='b1'&&cmds(a),lead=a.role==='orchestrator',at=now-(cmd?7*60000:(i+1)*8000);
      return[a.id,{rests:lead||asking(a),held:lead,bg:0,read:true,at,call:cmd?at:null,cmd}];}));
    const TWO={1:['Login stops after 5 tries a minute.',cmds(S.agents.find(a=>a.id==='b1'))?'Builder 1 limits login to 5 tries a minute, and its tests are running.':'The limit on login tries is written, and is being reviewed and merged.','The limit on login tries still has to be merged.'],2:['The login history page is there.','Builder 2 makes the login history page.','The login history page still has to be merged.']};
    const of=(i,l)=>l.map(t=>TWO[t.id]?.[i]).filter(Boolean).join(' '),done=S.tasks.filter(t=>t.st==='done'),open=S.tasks.filter(t=>t.st!=='done'),b2=S.agents.find(a=>a.id==='b2'),by=t=>S.agents.some(a=>a.role==='builder'&&a.task===t.id&&live(a));
    const at=open.filter(by),wait=!!b2&&live(b2)&&asking(b2);
    return{facts,sum:{done:of(0,done)||'No task is finished yet.',now:[of(1,wait?at.filter(t=>t.id!=='2'):at),wait&&'Builder 2 waits for your answer: a table or a timeline.'].filter(Boolean).join(' ')||(open.length?'Nobody works on the open tasks right now.':S.tasks.length?'The orchestrator looks at all the work together.':'The orchestrator reads the project and makes a plan.'),
      left:of(2,open)||(S.tasks.length?'Only the last look at all the work together.':'The whole goal: the plan comes first.'),finish:'Nobody gave a time.'}};}
  /* a's program asks whether the user trusts the folder, before it does anything. who: its name; no: the marked choice says no */
  const first=(who,no)=>`${who} asks whether to trust this folder. Answer in its window`+(no?': "No" is marked there, so choose Yes before you press Enter.':'.');
  /* the same for the bar of windows */
  const brief=S=>'Team: '+(calls(S).length?'needs you':S.st==='back'?'coming back':S.st==='met'||S.st==='stopped'?(won(S)?'goal reached':'stopped'):S.paused?'paused':S.tasks.length?S.tasks.filter(t=>t.st==='done').length+' of '+S.tasks.length+' merged':'planning');
  /* what an agent may do, in the bar of its window */
  function about(S,a){
    const o=S.agents.find(x=>x.id===a.opener);
    return rests(S,a)?rest(S):a.role==='orchestrator'?step(a):a.role==='builder'?'owns '+(S.tasks.find(t=>t.id===a.task)?.files.join(', ')||'no files'):a.role==='git'?'works in the merge folder':'opened by '+(o?lower(o):'a builder')+', cannot change files';}
  /* how long: 45 s, 7 min 20 s, 1 h 5 min */
  function lasted(ms){const s=Math.max(1,Math.round(ms/1000)),m=Math.floor(s/60),two=(a,x,b,y)=>a+' '+x+(b?' '+b+' '+y:'');return m>=60?two(Math.floor(m/60),'h',m%60,'min'):m?two(m,'min',s%60,'s'):s+' s';}
  /* the goal is met, for the card that asks what is next (part 3245): {text, put, rest}, only what Nova knows. put, the files in the
     project: {l, more, small}; rest: {head, l}, its lines. S.took: 0 when the time is not known; S.pushed: {ok, to}, how the last push
     went. After one that failed Nova does not know whether there is a commit */
  const PUT=8,sent=S=>S.pushed?.ok?`Committed and pushed (${S.pushed.to}).`:'';
  function goalMet(S){
    const n=S.put.length,rest=[],some=(head,l)=>{l=l.filter(Boolean);if(l.length)rest.push({head,l});},run=S.ship?.st==='run',p=S.pushed,ok=!run&&p?.ok,left=S.tasks.filter(t=>t.left).length;
    if(S.check&&S.work.length)some('Checked',[`"${S.check}" passed on all the work together.`]);
    if(S.took)some('Time',[lasted(S.took)+', '+many(S.n?.b||S.agents.filter(a=>a.role==='builder').length,'builder')]);
    if(ok)some('Pushed',[sent(S)]);
    some('Not done',[ok?'':run?'Pushing now.':p?'The push did not go through.':'Nothing is pushed.',left?many(left,'task')+(left===1?' was':' were')+' accepted with problems, see below.':'']);
    return{text:S.sum||'',put:{l:S.put.slice(0,PUT),more:n>PUT?`and ${n-PUT} more`:'',small:!n?'Nothing in your project had to change.':run||p?'':'Not committed.'},rest};}
  /* the end, for the user: {title, text, parts}, a part being {head, l}, its lines */
  function finished(S){
    const over=won(S),parts=[],put=S.put.length,some=(head,l)=>{l=l.filter(Boolean);if(l.length)parts.push({head,l});},t1=l=>l.map(o=>o.file+': '+o.reason),open=S.tasks.some(t=>t.st!=='done');
    some('',[S.st==='met'?(put?putLine(put,'','',sent(S)):S.work.length?'Your project has all of the work already.':'Nothing in your project had to change.')
      :S.how==='put'?'Nova puts the merged work into your project.':S.how==='drop'?'The merged work is thrown away.'
      :S.how==='keep'&&S.work.length?`You kept the merged work in the team's own folder: ${S.m}. It stays there when you close the team. Nova can put it into your project until you close it.`:S.work.length?'The merged work is in the team\'s own folder. When you close the team, Nova asks what to do with it.':'',
      S.st!=='met'&&put?many(put,'file')+(put===1?' is':' are')+' in your project already.':'',!over&&open?'Work that is not merged stays in its folders.':'']);
    some('Accepted with problems',S.tasks.filter(t=>t.left).map(t=>'Task '+t.id+', '+t.title+'. '+t.left.why+(t.left.text?'\n'+t.left.text:'')));
    some('Left out by the git reviewer',t1([...S.tasks.flatMap(t=>t.out||[]),...(S.out||[])]));
    some('Good to know',[S.kept.length?ended({kept:S.kept}):'',S.modes.length?'Windows cannot mark a file as a program. Git can, with git update-index --chmod=+x: '+S.modes.join(', ')+'.':'',S.shown?.length?ended({shown:S.shown}):'',put&&S.before?ended({before:[S.before]}):'']);
    return{title:over?'Goal reached':'Stopped',text:S.sum||'',parts};}
  /* the team in words for Nova AI (part 757), from what the tree shows: line, how far it is (at the end also where the work is, without
     the folder's path); steps, each agent and each task that nobody has; waits, who needs the user; asks, what they ask, with the
     choices, or the summary at the end; work, what each one is on. asks and work are in the agents' own words, the rest never is. The address of
     a site stays here */
  function spoken(S){
    const cut=(s,n,more='...')=>{s=str(s).replace(/\s+/g,' ');return s.length>n?s.slice(0,n).trimEnd()+more:s;};
    const at=a=>S.agents.find(x=>x.id===a),rows=flat(tree(S,true)).filter(r=>r.id!=='end'),of=r=>live(at(r.agent)),l=calls(S),over=S.st==='met'||S.st==='stopped',end=over?finished(S):null;
    const rest=S.agents.filter(a=>live(a)&&!rows.some(r=>r.agent===a.id)).map(a=>row('a:'+a.id,a)),names=l.map(c=>c.title),all=[...rows.filter(of),...rest,...rows.filter(r=>!of(r))];
    return{line:S.agents.length?[line(S)+'.',...(end?.parts.find(p=>!p.head)?.l.map(x=>S.m?x.replace(': '+S.m,''):x)||[])].join(' '):'The team is starting.',
      steps:all.map(r=>`${r.name}: ${r.step}`),work:all.filter(r=>r.small).map(r=>`${r.name}: ${cut(r.small,80)}`).join('\n'),
      waits:[...names.slice(0,4),...(names.length>4?[`And ${names.length-4} more.`]:[])].join(' '),
      asks:[...l.map(c=>`${c.title} ${cut(c.kind==='site'?"It wants to use a website in Nova's browser. The address is on the screen.":c.text||c.small,600,'... (cut here, the rest is on the screen)')}`+(c.choices.length?`\nThe choices: ${c.choices.map((x,i)=>`${i+1}. ${cut(x,100)}`).join('; ')}.`+(c.own?' Or an answer in their own words.':''):'')),
        ...(end?.text?['The orchestrator\'s summary: '+cut(end.text,600)]:[])].join('\n\n')};}
  /* a row whose window is not there: {title, step, text, parts}, or null */
  function detail(S,id){
    const r=flat(tree(S,true)).find(r=>r.id===id),t=id.startsWith('t:')&&S.tasks.find(t=>t.id===id.slice(2)),a=S.agents.find(a=>a.id===r?.agent),parts=[];if(!r)return null;
    const some=(head,l)=>{l=l.filter(Boolean);if(l.length)parts.push({head,l});};
    if(t){some('Its files',[t.files.join(', ')]);some('The last review'+(t.review?', round '+t.review.round+' of '+ROUNDS:''),[t.review?.text]);some('Accepted with problems',[t.left?.why]);some('Left out by the git reviewer',(t.out||[]).map(o=>o.file+': '+o.reason));}
    else if(a?.report)some('What it found',[a.report.text]);
    return{title:t?'Task '+t.id+': '+t.title:r.name,step:r.step,text:t?t.task:r.small,parts};}
  /* under the start window's switches. While the project is looked at, Start is off, and this says why */
  const startNote=(several,can,files)=>several&&!can?'Nova looks at the project first. Start works in a moment.':noteLine(files,can?.inner||0);
  /* the demo's made-up run: steps for the plain team S. f changes S and gives the agents that open; leave, those that are done;
     say, what shows in their windows; hold: not before the user answered; of: the builder it is about */
  function demo(){
    const at=(S,id)=>S.agents.find(a=>a.id===id),set=(id,x)=>S=>{Object.assign(at(S,id),x);};
    const agent=(S,id,role,opener,more)=>{S.agents.push({id,role,opener,t:null,task:'',dir:'',box:[],out:[],waits:'',round:0,mark:0,opens:0,told:0,quiet:0,since:0,last:'',...more});return id;};
    const review=(b,r,task,look)=>S=>{Object.assign(at(S,b),{step:'review',round:1});return[agent(S,r,'reviewer',b,{task,step:'reading',look})];};
    const merged=(id,files)=>S=>{at(S,id).step='merged';S.tasks.find(t=>t.id===at(S,id).task).st='done';S.work.push(...files);};
    return[
      {say:[['o','The plan has 2 tasks. They do not depend on each other.\r\n  1. Limit login to 5 tries a minute\r\n  2. Login history page']],f:S=>{S.tasks=[['1','Limit login to 5 tries a minute','src/auth'],['2','Login history page','src/pages/history']].map(([id,title,f])=>({id,title,task:title,files:[f],needs:[],st:'next',by:'',round:0}));at(S,'o').step='watching';}},
      {say:[['o','Opened builder 1 and builder 2.'],['b1','Task: limit login to 5 tries a minute'],['b2','Task: login history page']],f:S=>S.tasks.map((t,i)=>{t.st='now';t.by='b'+(i+1);return agent(S,t.by,'builder','o',{task:t.id,step:'building'});})},
      {of:'b2',say:[['b2','Should the history be a table or a timeline?\r\n  Stopped until you answer.'],['o','Builder 2 waits for the user. Builder 1 goes on.']],note:'b2',f:S=>{askUser(S,at(S,'b2'),null,{kind:'ask',text:'Should the history be a table or a timeline?',choices:['A table','A timeline'],at:Date.now()});}},
      {of:'b1',say:[['b1','Edited src/auth/limit.ts\r\n  Running the check: npm test']],f:set('b1',{step:'checking'})},
      {of:'b1',say:[['b1','Check passed, 18 tests. Opened reviewer 1.'],['r1','Reading src/auth/limit.ts']],f:review('b1','r1','1','can the limit be got around')},
      {of:'b1',say:[['r1','Nothing to fix.']],f:set('r1',{step:'reported',report:{n:0,still:0,text:'Nothing to fix.'}})},
      {of:'b1',say:[['b1','Approved. Nova merges it.']],leave:['r1'],f:set('b1',{step:'merging'})},
      {of:'b1',say:[['o','Task 1 is merged, and the check passed.']],leave:['b1'],f:merged('b1',['src/auth/limit.ts','src/auth/login.ts'])},
      {of:'b2',hold:true,say:[['b2','The user answered. Building it.'],['o','The user answered builder 2.']],f:set('b2',{step:'building'})},
      {of:'b2',say:[['b2','Wrote src/pages/history/page.ts\r\n  Running the check: npm test']],f:set('b2',{step:'checking'})},
      {of:'b2',say:[['b2','Check passed, 21 tests. Opened reviewer 2.'],['r2','Reading src/pages/history/page.ts']],f:review('b2','r2','2','does it show every login')},
      {of:'b2',say:[['r2','Nothing to fix.']],f:set('r2',{step:'reported',report:{n:0,still:0,text:'Nothing to fix.'}})},
      {of:'b2',say:[['o','Task 2 is merged, and the check passed on all the work together.']],leave:['r2','b2'],f:merged('b2',['src/pages/history/page.ts'])},
      {say:[['o','The goal is met.']],f:S=>{Object.assign(S,{st:'met',put:[...S.work],sum:'Login stops after 5 tries a minute, and there is a page with the login history. 21 tests pass.'});at(S,'o').step='finishing';}}];}
  /* the next of these steps, or undefined at the end. Without a builder, or one of its reviewers, the user stopped, nothing more
     happens to its task; the other one goes on, and the orchestrator says why it ends there */
  function demoNext(S,l){
    const dead=id=>{const a=S.agents.find(a=>a.id===id);return!!a&&!live(a);},off=l.off??=new Set();
    for(const s of l)if(s.of&&[s.of,...s.say.map(x=>x[0]),...s.leave||[]].some(dead))off.add(s.of);
    while(l.length&&off.has(l[0].of))l.shift();
    if(l.length===1&&S.tasks.some(t=>t.st!=='done'))l[0]={say:[['o','You stopped an agent, so this made-up run ends here. In a real team the orchestrator gives the task to a new builder.\r\n  Close the team to start again.']],f:()=>{}};
    return l[0];}
  /* two calls at once. same: is a call of `tool` with x the call again that is not done yet ({tool, x})? The same tool and what it is
     about, where the tool can be about more than one thing. took: what the first one hears when it gave way to that */
  const ABOUT={answer:'id',tell:'agent',give_file:'task',change_task:'task',accept:'task',ask_opener:'question',ask_user:'question'},aim=(tool,x)=>String(x?.[ABOUT[tool]]??'').trim();
  const same=(held,tool,x)=>held.tool===tool&&aim(tool,held.x)===aim(tool,x);
  const busy='Another call of yours is still waiting. Do one thing at a time: when that one has its answer, make this call again.',took=(tool,paused)=>`Your new ${tool} took the place of this call. This one is not carried out: the new one is${paused?', when the team goes on':''}.`;
  /* the button of the card at the end that only puts the card away: chat while the orchestrator's window is there to go back to */
  const STAY=Object.freeze({chat:'Back to the orchestrator',fold:'Stay, I will say later'});
  return{STAY,STATUS,STATUS_MIN,ago,status,statusDemo,sumPlan,asking,siteMay,SITE_MAY,same,busy,took,demo,demoNext,stopAsk,tree,flat,map,sigCard,need,parted,INSIDE,PICK,part,calls,fresh,line,brief,about,word,first,finished,lasted,goalMet,spoken,detail,startNote,won,NEXT,short,keep,kept,nextGoal,MORE:MORE_GOAL,nextMay,earlier,offer,endAsk,putLine,keptLine,shortLine,wasPut,ended,KEEP,SIZES,LOCKS,takes,peak,gbs,room,sizes,wish,memLine,joiner,start,flags,FREE,freeLine,unasking,noteLine,tip,mayStart,keeps,toKeep,lastTime,readBack,readAll,startKey,runs,setupOf,ROUNDS,ROLES,roleOf,path,overlap,plan,folder,give,ready,outside,place,memory,step,send,take,called,off,ask,answer,mockPick,answerFirst,askUser,asks,holds,tells,settle,end,tell,open,still,gone,lost,
    who,name,live,limits,replan,owner,fill,verdict,unsaid,dropped,add,back,owes,stuck};
})();
/* @tmr-end */
