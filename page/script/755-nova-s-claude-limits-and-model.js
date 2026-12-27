/* ---- Nova AI reads Claude's own limits (plan docs/superpowers/plans/2026-12-11-nova-usage-and-model.md, Task 2) ----
   nova_tool claude_usage: the account's 5-hour and 7-day limits, from SL.lim (the newest reading of any Claude window
   Nova opened with its status row; memory only, never stored). The demo with no Claude window yet answers slDemo's
   sample. The answer is fixed words and numbers only (no text from Claude); a window whose reset passed says it started
   over; a reading older than CLU_OLD says how old it is. Logs: how many limits are known, nothing else. */
const CLU_OLD=600000;
function cluLimits(){
  if(SL.lim)return SL.lim;
  if(!IN_TAURI){const d=slDemo('demo');return{ts:d.ts,five:d.five,seven:d.seven};}
  return null;
}
function cluLine(name,l,now,who='Claude'){
  if(!l)return '';
  if(l.at&&l.at*1000<=now)return 'Your '+who+' '+name+' limit started over at '+slReset(l.at)+'; there is no reading since.';
  if(!slLive(l))return '';
  const p=Math.round(l.pct);
  return 'Your '+who+' '+name+' limit: '+p+'% used, '+(100-p)+'% left'+(l.at?', starts over at '+slReset(l.at)+', in '+novaMins(l.at-now/1000,true):'')+'.';
}
function cluSay(){
  const lim=cluLimits(),now=Date.now();
  log.info('nova','claude limits',{known:lim?(lim.five?1:0)+(lim.seven?1:0):0});
  if(!lim)return{ok:true,said:SET.claudeRow===false
    ?"Claude's status row is off (Settings > Agents), so Nova does not read your Claude limits."
    :'Nova has no reading of your Claude limits yet. Claude Code sends them to a Claude window Nova opened after its first reply, on Pro, Max and Ultra plans.'};
  let said=[cluLine('5-hour',lim.five,now),cluLine('7-day',lim.seven,now)].filter(Boolean).join(' ');
  if(now-lim.ts>CLU_OLD)said+=" Read "+novaMins((now-lim.ts)/1000,true)+" ago, at Claude's last reply in a Nova window; use since then is not in it.";
  return{ok:true,said};
}
/* codex_usage: the same for Codex, from CXL.lim (442) */
function cxSay(){
  const l=CXL.lim,now=Date.now();log.info('nova','codex limits',{known:l?(l.five?1:0)+(l.seven?1:0):0});
  if(!l)return{ok:true,said:'Nova has no reading of your Codex limits yet. Codex saves them on this PC while you use it with a ChatGPT plan.'};
  let said=[cluLine('5-hour',l.five,now,'Codex'),cluLine('7-day',l.seven,now,'Codex')].filter(Boolean).join(' ');
  if(now-l.ts>CLU_OLD)said+=' Read '+novaMins((now-l.ts)/1000,true)+" ago, at Codex's last reply; use since then is not in it.";
  return{ok:true,said};
}
/* codex_model: what Codex starts with (part 081). A kind alone ("sol") is its newest */
async function cxmNova(a){
  if(!AIC.on.includes('codex'))return{error:'Codex is off in Settings > Agents.'};
  await cxmRead();const all=cxmRows();if(!all.length)return{error:CXM.bad||'Codex has no list of models on this PC yet. Open Codex once first.'};
  const autoSays=()=>'Auto-model is on for Codex: Nova picks for each message between '+cxaOn().map(m=>cxmFull(m)+' up to '+cxmWord(cxaLimit(m)).toLowerCase()).join(', ')+'.';
  if(typeof a.auto==='boolean'){if(a.auto!==!!SET.codexAuto)cxaSwitch(a.auto);if(a.model==null&&a.effort==null)return{ok:true,said:a.auto?autoSays()+' New Codex windows use it.':'Auto-model is off for Codex.'};}
  const flat=s=>String(s).toLowerCase().replace(/gpt/g,'').replace(/[^a-z0-9.]/g,''),q=a.model==null?'':flat(a.model);
  const m=q?all.find(x=>flat(x.name+x.ver)===q||flat(x.ver+x.name)===q||flat(x.name)===q):cxmOn();
  if(q&&!m)return{error:'Codex does not have that model. Which one?',choices:all.map(cxmFull)};
  if(SET.codexAuto)return a.model==null&&a.effort==null?{ok:true,said:autoSays(),items:all.map(cxmFull)}:{error:'Auto-model is on for Codex, so Nova picks the model. Should I turn it off and set this one? Then call again with auto false.'};
  if(!m)return a.effort==null?{ok:true,said:'No model is set, so Codex picks its own.',items:all.map(cxmFull)}:{error:'No model is set for Codex. Say which one.',choices:all.map(cxmFull)};
  if(a.model==null&&a.effort==null)return{ok:true,said:'New Codex sessions start with '+cxmFull(m)+' at '+cxmWord(cxmEffort(m)).toLowerCase()+' effort.',items:all.map(cxmFull)};
  const e=a.effort??cxmEffort(m);if(!m.efforts.includes(e))return{error:cxmFull(m)+' does not have that effort. Which one?',choices:m.efforts.map(cxmWord)};
  try{await cxmSet(m.id,e);}catch(x){return{error:'Could not save it in the settings of Codex.'};}
  if(CXM.look?.model!==m.id||CXM.look.effort!==e)return{error:'Another change was being saved. Try again.'};
  return{ok:true,said:'New Codex sessions start with '+cxmFull(m)+' at '+cxmWord(e).toLowerCase()+' effort. Open ones keep theirs.'};
}
Object.assign(NOVA_MAP,{
  codex_model:{line:"Codex: start model and effort, auto-model on/off",nd:'Codex model',main:'model',
    decl:{description:'Reads or changes the model and effort that new OpenAI Codex sessions start with (Settings > Agents). With neither it reads them and lists the models. An open Codex window keeps its own. auto turns auto-model for Codex on or off: Nova then picks a model for each message.',
      parameters:{type:'object',properties:{model:{type:'string',description:'A name like "sol", "astra 6.2" or "luna"'},effort:{type:'string',enum:Object.keys(CXM_WORD),description:'xhigh is extra high; not every model has every level'},auto:{type:'boolean'}}}},
    run:a=>cxmNova(a)},
  codex_usage:{line:"Codex's 5-hour and 7-day limits",nd:"Codex's limits",
    decl:{description:"OpenAI Codex's 5-hour and 7-day usage limits (the user's ChatGPT plan): how much is used and left, and when each starts over.",
      parameters:{type:'object',properties:{}}},
    run:async()=>{await cxRead();return cxSay();}},
  claude_usage:{line:"Claude's 5-hour and 7-day limits: % used and when each resets",nd:"Claude's limits",
    decl:{description:"Claude's 5-hour and 7-day usage limits (the user's Claude plan, not Gemini): how much is used and left, and when each starts over. From Nova's status rows.",
      parameters:{type:'object',properties:{}}},
    run:()=>cluSay()}});
/* ---- a Claude window's model and effort (Task 3) ----
   nova_tool claude_model: with neither model nor effort it reads them from the window's status reading (t.sl); else it
   types the fixed lines '/model <alias>' and then '/effort <level>' into that window, built only from CLM_MODELS and
   CLM_EFFORTS (checked here, not only by the schema), and only through novaClaudeReady + novaType: an idle window at its
   input box with nothing in it, no dictation (t.mic), no hand-off task still typing there and no other switch running
   (t.clmOn). No queue: a busy window refuses. A menu before Enter leaves the line unsent; a question after a line stops
   the rest (only the user answers Claude). After each line it watches t.sl for a newer reading with the asked model
   family or level (clmSeen); not seen: unverified, never "switched". What reaches Gemini: fixed words, the window's
   name and clmName's family and version digits, never the raw display name. Logs: op and booleans (clmLog). */
const CLM_MODELS=['haiku','sonnet','opus','fable'],CLM_EFFORTS=['low','medium','high','xhigh','max'];
const CLM_EFFORT_W={low:'low',medium:'medium',high:'high',xhigh:'extra high',max:'max'};
const CLM_SEEN=4000,CLM_GAP=1200;
const CLM_RE=/^(haiku|sonnet|opus|fable)\b(?:\s+(\d{1,2}(?:\.\d{1,2})?))?/i;
function clmName(display){
  const m=CLM_RE.exec(typeof display==='string'?display.trim():'');
  if(!m)return 'a model Nova does not know by name';
  const f=m[1].toLowerCase();return f[0].toUpperCase()+f.slice(1)+(m[2]?' '+m[2]:'');
}
function clmIs(s,model){const m=CLM_RE.exec(typeof s?.model==='string'?s.model.trim():'');return !!m&&m[1].toLowerCase()===model;}
const clmEffort=s=>typeof s?.effort==='string'&&Object.hasOwn(CLM_EFFORT_W,s.effort)?s.effort:null;
const clmAuto=t=>wkLive(t)&&!!t.wk.auto?.on;
function clmLog(op,a,ms){log.info('nova','claude model',{op,model:!!a?.model,effort:!!a?.effort,ms:Math.max(0,Math.round(ms||0))});}
/* free for a line now, besides Nova AI's own switch there */
function clmFreeNow(t,name){
  if(t.mic&&t.mic.st!=='idle')return{why:'Talk is dictating into Claude in '+name+'. Nothing was typed.'};
  /* a hand-off of that window still in flight (tkFree's set): typing, sent, working on it or asking about it */
  /* (a sent one whose turn ended unseen is done first, as tkFree does) */
  if(typeof TK!=='undefined'&&TK){try{ckApply(t,AGP.screen(ckLines(t)));}catch{}tkSweep(t);}
  if(typeof TK!=='undefined'&&TK&&TK.list.some(x=>x.wid===t.wid&&['typing','sent','work','ask'].includes(x.st)))return{why:'Nova AI is still giving Claude in '+name+' your instructions. Nothing was typed.'};
  const r=novaClaudeReady(t);if(!r.ok)return{why:r.why+' Nothing was typed.',wait:!!r.wait};
  return{ok:true};
}
function clmFree(t,name){
  if(t.clmOn)return{why:'Nova AI is already switching Claude in '+name+'.'};
  return clmFreeNow(t,name);
}
/* 'seen' (a newer reading that wants), 'asks' (a question or menu: only the user answers) or 'not' */
async function clmSeen(t,ts0,want,ctx){
  const end=Date.now()+novaLeft(ctx,CLM_SEEN);
  for(;;){
    let menu=false;try{const p=AGP.screen(ckLines(t));ckApply(t,p);menu=!!(p.ask?.menu||t.ag?.ask);}catch{}
    if(t.ag?.st==='waiting'||menu)return 'asks';
    if(t.sl&&t.sl.ts>ts0&&want(t.sl))return 'seen';
    if(ctx?.cancelled||!tiles.includes(t)||t.state==='dead'||Date.now()>=end)return 'not';
    await ckSleep(250);
  }
}
function clmRead(t,name){
  const t0=performance.now(),s=t.sl;
  clmLog('read',null,performance.now()-t0);
  if(!s)return{ok:true,said:'Nova cannot see which model Claude in '+name+' runs: its status row is off or Claude has not replied there yet.'};
  const e=clmEffort(s);
  return{ok:true,said:'Claude in '+name+' runs '+clmName(s.model)+(e?' at '+CLM_EFFORT_W[e]+' effort':'')+'.'+(clmAuto(t)?' Auto-model is on there: it picks the model for each new task.':'')};
}
async function clmSwitch(t,name,a,ctx){
  const t0=performance.now(),ms=()=>performance.now()-t0;
  /* the enums hold here too: never a word from Gemini beyond them */
  const model=a?.model==null?null:CLM_MODELS.includes(a.model)?a.model:false,effort=a?.effort==null?null:CLM_EFFORTS.includes(a.effort)?a.effort:false;
  if(model===false||effort===false||(!model&&!effort)){clmLog('refused',a,ms());return{error:'Nova AI switches only to haiku, sonnet, opus or fable, and to low, medium, high, xhigh or max effort. Nothing was typed.'};}
  const f=clmFree(t,name);if(!f.ok){clmLog('refused',a,ms());return{error:f.why};}
  t.clmOn=true;
  try{
    const had=!!t.sl,lines=[model&&'/model '+model,effort&&'/effort '+effort].filter(Boolean),typed=[];
    const unv=()=>{clmLog('unverified',a,ms());
      return{ok:true,unverified:true,said:'Typed '+typed.join(' and ')+' into Claude in '+name+', but '+(had?'Nova did not see the change in its status row. Look at the window.':'Nova cannot see its model here: its status row is off or Claude has not replied there yet.')};};
    const noEnter=l=>{clmLog('unverified',a,ms());return{ok:true,unverified:true,said:'Typed '+l+' into Claude in '+name+', but Claude showed a menu, so Enter was not pressed.'};};
    const asks=(l,more)=>{clmLog('asked',a,ms());return{ok:true,unverified:true,said:'Claude in '+name+' asks something after '+l+'. Only you answer it, in its window.'+(more?' The effort was not typed.':'')};};
    /* one line: typed, Enter unless a menu came up; then the reading watched */
    const put=async(l,want)=>{
      const ts0=t.sl?.ts||0;
      novaType(t,l);if(!typed.length)ping(t);typed.push(l);
      await novaTypingDone(t);if(t.novaTyping)await novaTypingDone(t);
      if(t.novaNoEnter)return{r:noEnter(l)};
      const at=Date.now();clmLog('typed',a,ms());
      return{seen:await clmSeen(t,ts0,want,ctx),at};};
    let s=await put(lines[0],model?x=>clmIs(x,model):x=>clmEffort(x)===effort);
    if(s.r)return s.r;
    if(s.seen==='asks')return asks(lines[0],!!(model&&effort));
    if(model&&effort){
      /* Claude Code keeps an effort level per model, so the effort goes on the new model: after its reading, else
         after CLM_GAP at least; then the window ready again within the budget */
      if(s.seen!=='seen')await ckSleep(Math.max(0,Math.min(CLM_GAP-(Date.now()-s.at),novaLeft(ctx,CLM_GAP))));
      const end=Date.now()+novaLeft(ctx,CLM_SEEN);let g=clmFreeNow(t,name);
      while(!g.ok&&g.wait&&!ctx?.cancelled&&Date.now()<end){await ckSleep(250);g=clmFreeNow(t,name);}
      /* Nova AI turned off (or the call called off) between the lines: said as it is */
      if(ctx?.cancelled){clmLog('unverified',a,ms());return{ok:true,unverified:true,said:'Typed '+typed.join(' and ')+' into Claude in '+name+', but Nova AI was turned off, so the effort was not typed.'};}
      if(!g.ok){
        if(t.ag?.st==='waiting'||t.ag?.ask)return asks(lines[0],true);
        if(s.seen==='seen'){clmLog('unverified',a,ms());return{ok:true,unverified:true,said:'Switched Claude in '+name+' to '+clmName(t.sl.model)+', but it was not ready for /effort, so the effort was not typed.'};}
        const u=unv();u.said+=' The effort was not typed.';return u;}
      const first=s.seen;
      s=await put(lines[1],x=>clmEffort(x)===effort&&clmIs(x,model));
      if(s.r)return s.r;
      if(s.seen==='asks')return asks(lines[1],false);
      if(first!=='seen'||s.seen!=='seen')return unv();
    }else if(s.seen!=='seen')return unv();
    const sl=t.sl,M=clmName(sl.model),E=effort&&CLM_EFFORT_W[effort];
    clmLog('seen',a,ms());
    return{ok:true,said:'Switched Claude in '+name+' to '+(model&&effort?M+' at '+E+' effort':model?M:E+' effort')+'.'
      +(effort!=='max'?' Claude Code also keeps it as your default for new sessions.':model?' Claude Code keeps the model as your default for new sessions; max lasts for this session only.':' Max lasts for this session only.')
      +(clmAuto(t)?' Auto-model is on there and picks again at its next new task.':'')};
  }finally{t.clmOn=false;}
}
Object.assign(NOVA_MAP,{
  claude_model:{line:"a Claude window's model and effort: read them, or switch them",nd:'Claude model',main:'model',
    decl:{description:'Reads or switches the model and effort level of an open Claude window. Switching types /model and /effort into it while Claude is idle; with neither, it reads them.',
      parameters:{type:'object',properties:{target:{type:'string',description:'A project, an id from list_windows ("w3") or "window 2"; left out, the front or only Claude window'},
        model:{type:'string',enum:CLM_MODELS},effort:{type:'string',enum:CLM_EFFORTS,description:'xhigh is extra high'}}}},
    run:async(a,ctx)=>{
      const w=await novaWindow(a.target,ctx);if(w.error)return w;const t=w.item;
      if(ctx)ctx.win=t;
      if(a.model==null&&a.effort==null)return clmRead(t,w.label);
      return clmSwitch(t,w.label,a,ctx);}}});
