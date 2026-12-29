/* ==================== Nova AI acts: the Claude tools ====================
   list_projects, recent_sessions, open_claude, resume_claude, send_to_claude, claude_status (spec: "Nova AI's actions",
   "Typing into Claude"). Nova AI never answers Claude's questions: it types only into a window the cockpit, reading the
   screen again right before (novaClaudeReady, as ckTryAnswer does), sees idle or done at Claude Code's input box, with
   no menu, no question and nothing half typed there; else it says why and types nothing. Text goes in as typed (one
   line), or as one bracketed paste when Claude takes pastes and it is long or has several lines, then Enter.
   open_claude with instructions waits for that state up to NOVA_CL_WAIT: the first NOVA_CL_INLINE inside the call (a
   call called off stops there, nothing typed); then, so the one-at-a-time queue and Rust's 30 s limit are not held, it
   answers that it will type once Claude is ready and goes on waiting in the background. That wait outlives the talk on
   purpose (the user asked for it in that talk); it gives up, with a toast, when the window closes, Claude ends, the user
   sends a prompt in that window, or the minute is up. A hand-off is a task (slice 6, part 76991: tkMake, tkTyped,
   tkLand, tkOff); its answers name it by id only. A busy window gets it later only with when_free and the user's own
   yes for that text and window (novaApprove, "I approve waiting": the spoken phrase or a card click), never Nova AI's flag alone
   to wait (tkQueue, tkPump: Task 3). Logs: the tool's line (novaRunTool) and the task's ops (tkLog). */
const NOVA_CL_WAIT=60000,NOVA_CL_INLINE=10000;
const novaS=(n,one,many)=>n+' '+(n===1?one:many);
const novaStr=v=>typeof v==='string'&&v.trim()?v.trim():'';
/* the user's words for Claude: no control characters (nothing that could leave a paste or press keys) and no bidi
   embeddings or isolates (U+202A to U+202E, U+2066 to U+2069: text that shows in another order than it is), lines kept */
const novaClean=s=>typeof s==='string'?s.replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' ').replace(/[\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,8000):'';
/* {ok:true} when Nova AI may type into Claude window t now; else {why, wait} (wait: it may get ready on its own or once
   the user answers it) */
function novaClaudeReady(t){
  const n='Claude in '+ckName(t);
  if(!tiles.includes(t)||t.state==='dead'||!t.sess)return{why:n+' has closed.'};
  if(!t.term)return{why:n+' is still starting.',wait:true};
  const p=AGP.screen(ckLines(t));ckApply(t,p);const a=t.ag;
  if(!a||a.st==='ended')return{why:n+' has ended.'};
  if(a.st==='waiting'||p.ask?.menu||a.ask||tmNeeds(t))return{why:n+' is asking you something. Only you answer its questions.',wait:!tmAtWork(t)};
  /* no wait: nothing is kept for later either */
  if(tmAtWork(t))return{why:n+' is an agent at work in a team. Only you type there.'};
  if(a.st==='working')return{why:n+' is working. Try again when it is done.',wait:true};
  if(a.st==='failed')return{why:n+' stopped on an error. Look at it first.'};
  if((a.st!=='idle'&&a.st!=='done')||!p.box)return{why:n+' is still starting.',wait:true};
  if(t.novaTyping)return{why:'Nova AI is still typing into '+n+'.',wait:true};
  if((t.ckLine||'').trim())return{why:'There is text typed in '+n+'. Send or clear it first.'};
  return{ok:true};
}
/* writes the text, then Enter; t.novaTyping until Enter has gone, so no second text joins it in the input box. Long or
   several lines: one bracketed paste where the terminal takes them (picText) */
function novaType(t,text){
  const line=text.replace(/\s*\n\s*/g,' ');
  const body=text.includes('\n')||text.length>200?picText(t,text.replace(/\n/g,'\r'),line):line,paste=body.startsWith('\x1b[200~');
  /* no message of the user's (ttNextCall, part 3241) */
  t.tmSentAt=0;t.novaTyping=true;t.novaNoEnter=false;try{t.sess.write(body);}catch(e){t.novaTyping=false;throw e;}
  setTimeout(()=>{t.novaTyping=false;if(!tiles.includes(t)||t.state==='dead')return;
    /* the screen again right before Enter: a menu that came up meanwhile gets no Enter from Nova AI (it would pick in it) */
    let menu=false;try{const p=AGP.screen(ckLines(t));ckApply(t,p);menu=!!(p.ask?.menu||t.ag?.ask?.menu);}catch{}
    /* the text stays in the box: it counts as typed, so Nova AI never adds to it */
    if(menu){t.novaNoEnter=true;ckTyped(t,line);if(!(t.ckLine||'').trim())t.ckLine=line.slice(0,64);toast('Claude in '+ckName(t)+' showed a menu, so Nova AI did not press Enter. Look at it first',5000,{untapped:true});ckSoon(t,500);return;}
    t.sess.write('\r');ckTyped(t,line+'\r');ckSoon(t,500);},paste?150:80);
}
/* Send output to Claude (a terminal's find strip): the text as one bracketed paste where the cursor is, and never Enter.
   The screen is read again right before, as novaClaudeReady reads it; nothing is written for a closed or ended window,
   a question or a menu (only the user answers those), one still starting, a working Claude (a permission menu may be
   coming that Nova has not read yet: {wait:true}, the caller waits and asks again) or Nova AI's own text still waiting for
   its Enter (that Enter would send the paste; wait too). Text already in the box is fine: it goes in where the cursor
   is, as a manual paste would. Where the terminal takes no pastes it goes in as one line, so no line break can act as
   Enter. No control character from the text reaches Claude. */
function novaPasteNoEnter(t,text){
  const n='Claude in '+ckName(t);
  if(!tiles.includes(t)||t.state==='dead'||!t.sess)return{why:n+' has closed.'};
  if(!t.term)return{why:n+' is still starting.'};
  const p=AGP.screen(ckLines(t));ckApply(t,p);const a=t.ag;
  if(!a||a.st==='ended')return{why:n+' has ended.'};
  if(a.st==='waiting'||p.ask?.menu||a.ask||tmNeeds(t))return{why:n+' is asking you something. Only you answer its questions.'};
  if(tmAtWork(t))return{why:n+' is an agent at work in a team. Type in its window yourself.'};
  if(a.st==='working')return{why:n+' is working.',wait:true};
  if(!p.box)return{why:n+' is still starting.'};
  if(t.novaTyping)return{why:'Nova AI is still typing into '+n+'.',wait:true};
  const s=String(text).replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' '),line=s.replace(/\s*\n\s*/g,' ').trim();
  t.sess.write(picText(t,s.replace(/\n/g,'\r'),line));
  /* the box has text now: Nova AI never adds to it (novaClaudeReady), as after the user's own typing */
  ckTyped(t,line.slice(0,64));ckSoon(t,500);
  return{ok:true};
}
/* waits (briefly) for Nova AI's own text before to go in */
async function novaTypingDone(t){for(let i=0;i<20&&t.novaTyping;i++)await ckSleep(25);}
/* after Nova AI sent a request: did Claude take it (working, or asking something at once)? The screen is read again, as
   novaClaudeReady reads it; at most NOVA_SENT_WAIT, false when not seen (the answer is then 'unverified') */
const NOVA_SENT_WAIT=4000;
async function novaClaudeStarted(t,ctx){
  for(const t0=Date.now();Date.now()-t0<NOVA_SENT_WAIT;){
    if(ctx?.cancelled||!tiles.includes(t)||t.state==='dead')return false;
    try{const p=AGP.screen(ckLines(t));ckApply(t,p);}catch{}
    const st=t.ag?.st;if(st==='working'||st==='waiting')return true;
    await ckSleep(250);}
  return false;
}
/* slice 6 (Task 2): the task the hand-off made (x, part 76991) follows what happens here: tkTyped where the text goes
   in, tkOff with the note's own words where Nova AI gives up (and when a menu came up before Enter) */
const NOVA_NO_ENTER='Claude showed a menu, so Enter was not pressed. The text is in its input box.';
/* false when novaType threw (nothing or not all went in): the task is not sent, never left at Typing */
function novaTypeTask(t,text,x){
  try{novaType(t,text);}catch(e){log.warn('nova','task type failed',{reason:e?.message??String(e)});tkSafe(()=>tkOff(x,'Nova could not type it into Claude in '+ckName(t)+'.','refused'));return false;}
  tkSafe(()=>tkTyped(x,t));
  novaTypingDone(t).then(()=>{if(t.novaNoEnter)tkOff(x,NOVA_NO_ENTER);}).catch(()=>{});
  return true;
}
/* the task's bookkeeping never changes a tool's answer once the text went in */
function tkSafe(f){try{return f();}catch(e){log.warn('nova','task state failed',{reason:e?.message??String(e)});return null;}}
async function novaTypeWhenReady(t,text,name,ctx,x){
  /* the user sent a prompt there meanwhile (keys answering a start-up menu are no prompt: ckTyped counts Enter on text) */
  const t0=Date.now(),p0=t.ckPrompts||0,sent=()=>(t.ckPrompts||0)>p0;
  const note=(msg)=>{if(tiles.includes(t))toast(msg,4000,{untapped:true});};
  const task=x?{task:x.id}:{};
  /* called off while it waits: the window stays open, and a note (never a call's answer) says nothing was typed */
  const off=()=>{note('Claude in '+name+' is open; Nova AI typed nothing');tkOff(x,'Claude in '+name+' is open; Nova AI typed nothing.');return{error:'Called off.',...task};};
  const inline=novaLeft(ctx,NOVA_CL_INLINE);
  while(Date.now()-t0<inline){
    if(ctx.cancelled)return off();
    if(sent()){const w='You sent Claude in '+name+' a prompt yourself, so nothing was typed.';tkOff(x,w);return{error:w,...task};}
    const r=novaClaudeReady(t);
    if(r.ok){if(!novaTypeTask(t,text,x))return{error:'Nova could not type into Claude in '+name+'.',...task};return{ok:true,said:'Opened Claude in '+name+' and gave it your instructions.',...task};}
    if(!r.wait){const w=r.why+' Nothing was typed.';tkOff(x,w,'refused');return{error:w,...task};}
    await ckSleep(400);
  }
  if(ctx.cancelled)return off();
  (async()=>{
    while(Date.now()-t0<NOVA_CL_WAIT){
      await ckSleep(500);
      if(sent()){note('You sent Claude in '+name+' a prompt yourself, so Nova AI typed nothing');tkOff(x,'You sent Claude in '+name+' a prompt yourself, so Nova AI typed nothing.');return;}
      const r=novaClaudeReady(t);
      if(r.ok){if(novaTypeTask(t,text,x))note('Nova AI gave Claude in '+name+' your instructions');return;}
      if(!r.wait){note(r.why+' Nova AI typed nothing.');tkOff(x,r.why+' Nova AI typed nothing.','refused');return;}
    }
    note('Claude in '+name+' was not ready after a minute, so Nova AI typed nothing');
    tkOff(x,'Claude in '+name+' was not ready after a minute, so Nova AI typed nothing.','expired');
  })().catch(()=>{});
  return{ok:true,said:'Opened Claude in '+name+'. It is still starting; your instructions go in once it is ready (up to a minute).',...task};
}
/* the Claude window a spoken target names: its id from list_windows ("w3"), a project's name, or "window 2" (its
   place in the bar, as Ctrl+Shift+2). No target: the only Claude window, else the front window when it is a Claude
   one, else the choices (never a guess) */
async function novaWindow(target,ctx){
  const l=novaClaudes();if(!l.length)return{error:'No Claude window is open.'};
  const s=novaStr(target),n=/^(?:claude\s*)?(?:window\s*)?#?(\d{1,2})$/i.exec(s);
  if(/^w\d+$/i.test(s)){const t=tiles.find(o=>o.wid===s.toLowerCase()&&hkLive(o));
    if(!t)return{error:'No window has the id '+s.toLowerCase()+' now. Call list_windows for the open ones.'};
    return l.includes(t)?{item:t,label:ckName(t)}:{error:'Window '+s.toLowerCase()+' is not a Claude window.'};}
  if(n){const t=hkOrder()[+n[1]-1];return l.includes(t)?{item:t,label:ckName(t)}:{error:'Window '+n[1]+' in the bar is not a Claude window.'};}
  if(!s){if(l.length===1)return{item:l[0],label:ckName(l[0])};
    if(l.includes(front))return{item:front,label:ckName(front)};
    {const c=novaWinCands();return{error:'More than one Claude window is open. Which one?',choices:c.map(x=>x.label),vals:c.map(x=>x.v)};}}
  const m=await novaMatch('window',s,null,ctx);if(!m.error||m.choices)return m;
  const p=await novaMatch('project',s,null,ctx);
  return p.error?m:{error:'No Claude window is open in '+p.label+'.'};
}
const novaRecent=async(top)=>(await claudeRecent()).sessions.filter(s=>(s.agent||'claude')==='claude'&&(!top||within(s.cwd,top))&&SESSION_ID.test(s.id||'')).sort((x,y)=>y.modifiedMs-x.modifiedMs);
const NOVA_PROJ={type:'string',description:'Project name'};
const NOVA_RESUME_MAX=8,NOVA_NEWEST=/^(?:the\s+)?(?:last|latest|newest|most recent|recent)(?:\s+one)?$|^ה?אחרו(?:ן|נה)$/i;
const novaSessProj=s=>baseName(repoFor(s.cwd)?.top||s.cwd);
Object.assign(NOVA_TOOLS,{
  list_projects:{
    decl:{name:'list_projects',description:"Names the user's projects (the folders in Nova's sidebar)."},
    run:async(a,ctx)=>{const l=await novaProjects(ctx);if(!l.length)return{error:'There are no projects in the sidebar folder.'};
      return{ok:true,said:novaS(l.length,'project','projects'),items:l.map(c=>c.label),count:l.length};}},
  recent_sessions:{
    decl:{name:'recent_sessions',description:"Recent Claude Code sessions, numbered newest first (resume_claude's which takes these numbers); only one project's if given.",
      parameters:{type:'object',properties:{project:{...NOVA_PROJ,description:'Project name (optional)'}}}},
    run:async(a,ctx)=>{let top=null,where='';
      if(novaStr(a.project)){const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;top=m.item;where=' in '+m.label;}
      const ss=await novaRecent(top);
      if(!ss.length)return{ok:true,said:'No recent Claude sessions'+where+'.'};
      return{ok:true,said:novaS(ss.length,'recent session','recent sessions')+where,items:ss.map((s,i)=>(i+1)+'. '+novaSessProj(s)+': '+novaSessName(s)+', '+ago(s.modifiedMs)),count:ss.length};}},
  open_claude:{
    decl:{name:'open_claude',description:'Opens a NEW Claude Code window in a project; with instructions, types them into Claude and presses Enter once it is ready. For a Claude window that is already open, use send_to_claude. A git pull or branch switch is nova_tool git, not Claude.',
      parameters:{type:'object',properties:{project:NOVA_PROJ,instructions:{type:'string',description:'What to ask Claude to do (optional)'}},required:['project']}},
    run:async(a,ctx)=>{
      const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;
      if(REAL&&!(await desktop.fs.exists(m.item).catch(()=>false)))return{error:'That folder is gone.'};
      if(ctx.cancelled)return{error:'Called off.'};
      /* the demo's own Claude when no command is given (its scripted run) */
      const text=novaClean(a.instructions),t=openAgent(m.item,REAL?{cmd:CK.agentCmd()}:{});bringToFront(t);ping(t);
      if(!text)return{ok:true,said:'Opened Claude in '+m.label+'.'};
      /* slice 6: the instructions are a task from here (Typing until they go in), its card landed by tkLand's rule */
      const x=tkMake(t,m.item,text,'typing');tkSafe(()=>tkLand(x,ctx));
      return novaTypeWhenReady(t,text,m.label,ctx,x);}},
  /* the user, 2026-12-07: "open a terminal in nova" did nothing (win.new only opens the sidebar folder) */
  open_terminal:{
    decl:{name:'open_terminal',description:'Opens a new terminal window, or Codex or OpenCode with agent. "Open a terminal in nova" opens it in the project nova: pass that name as project.',
      parameters:{type:'object',properties:{agent:{type:'string',enum:['codex','opencode'],description:'Only when the user named Codex or OpenCode'},project:{...NOVA_PROJ,description:'The project or folder the user named, as they said it. Leave out only when they named none (the sidebar folder is used)'}}}},
    run:async(a,ctx)=>{
      let cwd=rootPath,label='the sidebar folder';
      if(novaStr(a.project)){const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;cwd=m.item;label=m.label;
        if(REAL&&!(await desktop.fs.exists(cwd).catch(()=>false)))return{error:'That folder is gone.'};}
      if(ctx.cancelled)return{error:'Called off.'};
      const ai=AIS.find(x=>x.id!=='claude'&&x.bin===novaStr(a.agent).toLowerCase());
      if(ai){const w=await aiOpen(ai.id,cwd);if(!w)return{error:ai.n+' is not on this PC. The user can install it in Settings > Agents.'};
        bringToFront(w);ping(w);return{ok:true,said:'Opened '+ai.n+' in '+label+'.'};}
      const t=createTerm({cwd,x:40+tiles.length*28,y:56+tiles.length*28,link:front,type:REAL?null:'ls'});bringToFront(t);ping(t);
      return{ok:true,said:'Opened a terminal in '+label+'.'};}},
  resume_claude:{
    decl:{name:'resume_claude',description:"Reopens past Claude Code sessions, each in its own window, of one project or all. The newest if neither which nor count is given.",
      parameters:{type:'object',properties:{project:{...NOVA_PROJ,description:'Optional; all projects if left out'},
        which:{type:'array',items:{type:'string'},description:'Optional: numbers as recent_sessions gives them ("2" is the one before the newest), or words of a title'},
        count:{type:'integer',description:'Resume the newest this many (1 to 8)'}}}},
    run:async(a,ctx)=>{
      let top=null,where='';
      if(novaStr(a.project)){const m=await novaMatch('project',a.project,null,ctx);if(m.error)return m;top=m.item;where=m.label;}
      const ss=await novaRecent(top);if(!ss.length)return{error:'No recent Claude sessions'+(where?' in '+where:'')+'.'};
      if(ctx.cancelled)return novaOff;
      const has=()=>(where?where+' has ':'There are ')+novaS(ss.length,'recent session','recent sessions')+'.';
      let pick=[];
      if(a.count!=null&&a.count!==''){const c=Number(a.count);if(!Number.isInteger(c)||c<1)return{error:'Say how many sessions, 1 to '+NOVA_RESUME_MAX+'.'};
        if(c>NOVA_RESUME_MAX)return{error:'Nova AI resumes at most '+NOVA_RESUME_MAX+' sessions at once.'};pick=ss.slice(0,c);}
      else{
        /* "2 and 4", "2, 4", [2, 4] or words of a title */
        const ws=(Array.isArray(a.which)?a.which:a.which==null||a.which===''?[]:[a.which]).map(v=>typeof v==='number'?String(v):novaStr(v)).filter(Boolean)
          .flatMap(s=>/^#?\d{1,2}(?:\s*(?:,|and|&|ו)\s*#?\d{1,2})+$/i.test(s)?s.match(/\d{1,2}/g):[s]);
        if(ws.length>NOVA_RESUME_MAX)return{error:'Nova AI resumes at most '+NOVA_RESUME_MAX+' sessions at once.'};
        for(const w of ws){
          if(NOVA_NEWEST.test(w)){pick.push(ss[0]);continue;}
          const n=/^#?(\d{1,2})$/.exec(w);
          if(n){const s=ss[+n[1]-1];if(!s)return{error:has()};pick.push(s);continue;}
          const p=await novaMatch('session',w,ss.map(novaSessCand));if(p.error)return p;pick.push(p.item);}
        if(!pick.length)pick=[ss[0]];}
      pick=[...new Set(pick)];
      const all=pick.map(s=>({s,t:tiles.find(t=>t.kind==='agent'&&t.state!=='dead'&&!t.el.classList.contains('closing')&&t.sid===s.id)}));
      const go=all.filter(o=>!o.t),open=all.filter(o=>o.t);
      if(!go.length){jump(open[open.length-1].t);return{ok:true,said:open.length===1?'That session is already open; it is in front now.':'Those sessions are already open.'};}
      if(REAL)for(const o of go)if(!(await desktop.fs.exists(o.s.cwd).catch(()=>false)))return{error:'The folder of '+novaSessName(o.s)+' is gone.'};
      if(ctx.cancelled)return novaOff;
      /* at once: opening sessions needs no approval (the controller's ruling, 2026-12-07) */
      let last=null;
      for(const o of all){
        if(o.t){if(tiles.includes(o.t))last=o.t;continue;}
        /* opened by the user meanwhile: only to the front */
        const t0=tiles.find(t=>t.kind==='agent'&&t.state!=='dead'&&t.sid===o.s.id);if(t0){last=t0;continue;}
        const t=openAgent(o.s.cwd,{cmd:'claude --resume '+o.s.id,resumed:o.s.prompt});ping(t);last=t;}
      if(last)bringToFront(last);
      /* short: which one when it was one (a spoken title matched it), else how many; Nova AI confirms in a word or two */
      const already=!open.length?'':' '+(open.length===1?'One was':open.length+' were')+' already open.';
      return{ok:true,said:(go.length===1?'Resumed '+novaSessName(go[0].s).slice(0,60)+'.':'Resumed '+go.length+' sessions.')+already};}},
  send_to_claude:{
    decl:{name:'send_to_claude',description:'When the user says to write, type, tell, ask or send something to Claude (also \"tell Claude to commit\"): types it into a Claude window that is already open (also one open_claude just opened) and presses Enter, once Claude is idle. Never answers its questions. A card tracks the task.',
      parameters:{type:'object',properties:{target:{type:'string',description:'Optional: a project, an id from list_windows ("w3") or "window 2"; left out, the front or only one'},instructions:{type:'string',description:'What to tell Claude, in the user\'s words'},
        when_free:{type:'boolean',description:'A busy Claude gets the task once it is free, only after the user says "I approve waiting"'}},required:['instructions']}},
    run:async(a,ctx)=>{
      const text=novaClean(a.instructions);if(!text)return{error:'Say what to send.'};
      const w=await novaWindow(a.target,ctx);if(w.error)return w;const t=w.item;
      await novaTypingDone(t);
      if(ctx.cancelled)return{error:'Called off.'};
      /* busy (working, asking, starting, Nova AI still typing): the task waits only with when_free, which Nova AI passes only
         after the user agreed to wait (slice 6, T3); closed, ended, failed or text in the box refuse as before */
      const r=novaClaudeReady(t);
      if(!r.ok){
        if(r.wait&&novaBool(a.when_free)===true){
          /* Nova checks the yes, never Nova AI's flag alone: the user's spoken "I approve waiting" after Nova AI asked (or the
             user's own click on a card, ctx.userOk), for this exact text and window only */
          if(tkWaitOf().length>=TK_WAIT_MAX)return{error:'Five tasks already wait. Drop one on the card first.'};
          const g=await novaApprove(ctx,{tool:'send_to_claude',key:'wait:'+t.wid+':'+text,act:'waiting',words:novaWordsOf('waiting')});
          if(g)return g;
          return tkQueue(t,text,ctx);
        }
        return{error:r.why+' Nothing was typed.'+(r.wait?' It can wait once Claude is free, only if the user says "I approve waiting": call again with when_free:true.':'')};
      }
      novaType(t,text);ping(t);
      /* slice 6: the text is in, so it is a task (sent; its p0 the prompts before its Enter), its card landed by
         tkLand's rule (opened without the focus, or only the chip in a plan step or under a sheet, menu or question) */
      const x=tkSafe(()=>tkMake(t,projOf(t.cwd)?.top||t.cwd,text,'typing'));tkSafe(()=>tkTyped(x,t));tkSafe(()=>tkLand(x,ctx));
      const task=x?{task:x.id}:{};
      /* round 53 C: the send plays as the text goes in; its shimmer waits for the answer (novaPointAfter) */
      if(ctx)ctx.send=novaSend(t);
      /* honest: 'started' only when Nova saw Claude take it; else sent, not confirmed (unverified). The answer names
         the task by its id only, never its text */
      await novaTypingDone(t);const n=ckName(t);
      if(t.novaNoEnter){tkSafe(()=>tkOff(x,NOVA_NO_ENTER));return{ok:true,unverified:true,said:'Typed it into Claude in '+n+', but Claude showed a menu, so Enter was not pressed.',...task};}
      if(await novaClaudeStarted(t,ctx)){tkSafe(()=>{if(x&&(x.st==='sent'||x.st==='typing'))tkSet(x,'work');});return{ok:true,said:'Claude in '+n+' started on it.',...task};}
      return{ok:true,unverified:true,said:'Sent to Claude in '+n+', but Nova did not see it start.',...task};}},
  claude_status:{
    decl:{name:'claude_status',description:'Which Claude windows are working, waiting on the user (and what they ask) or finished.'},
    run:(a,ctx)=>{
      const c=novaWinCands();if(!c.length)return{ok:true,said:'No Claude window is open.'};
      if(c.length===1&&ctx)ctx.win=c[0].v;
      const W={starting:'starting',working:'working',waiting:'waiting on you',idle:'idle',done:'finished',failed:'failed'},n={};
      const items=c.map(({label,v:t})=>{ckScan(t);const a=t.ag||{},st=W[a.st]||'starting';n[st]=(n[st]||0)+1;
        let s=label+': '+st;
        if(a.st==='working'&&a.task)s+=' ('+a.task+')';
        else if(a.st==='waiting'&&a.ask?.q)s+=': '+a.ask.q;
        else if(a.st==='failed'&&a.err)s+=': '+a.err;
        return s.slice(0,240);});
      return{ok:true,said:novaS(c.length,'Claude window','Claude windows')+': '+Object.entries(n).map(([k,v])=>v+' '+k).join(', '),items,count:items.length};}}});

