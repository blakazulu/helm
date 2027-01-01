/* ==================== Nova AI's plan checklist (round 68 D): think before acting ====================
   The kind 'plan' of Nova AI's surface (plan docs/superpowers/plans/2026-12-11-nova-surface-slice-5.md, Task 5, rulings
   P5 to P12, P17, P20 to P24; mockups/round68/d-plan-checklist.html's plBody, the user's pick; style part 278).
   show {kind:'plan', args:{ask}} hands the user's request to the planner (desktop.nova.novaPlan: Rust nova_plan, one
   text model call; in sandbox mode SandboxPlan) with the catalog of tools a plan may use (plCatalog: Nova's own
   declarations without PL_OUT). The planner's answer is untrusted model output: plCheck checks every step against
   NOVA_TOOLS (never PL_OUT or a PL_MAP_OUT entry, never a tool this world cannot run), parses its args as a JSON object and runs
   novaSchemaCheck on them (nova_tool also its inner entry against NOVA_MAP, nova_action its id against Nova's actions,
   ship only status); one bad step refuses the whole plan in Nova's own words. Risk is never the model's: nvAsks reads
   Nova's tables (NOVA_ACTS' approve, files delete, scripts stop, nova_tool git pull or switch, terminal stop and
   replace_in_files). The planner's text (title, say, not, step titles) is cut (P8), cleaned of control, bidi and
   zero-width characters and shown as text only; under each step Nova's own words for the exact call (ndWords).
   Nothing runs from Nova AI's call. The plan runs only after the user's trusted click on Approve, a trusted Enter on the
   card (part 764 calls the approve hook) or the phrase "I approve running the plan" heard by novaHeard (novaApprove,
   keyed on the plan id and its kept steps; Nova AI calls again with run:true). That approval never approves a step that
   asks first: such a step pauses on the card for its own trusted click or Enter (plYes, nvUserCtx(e) with plan:true:
   novaApprove takes userOk once, the same object, never a copy); every other step runs with ctx.plan, so a novaApprove
   inside it never registers a spoken approval and the step pauses as "Asks first" (found at run time). Unticking a
   step changes the key and drops a spoken approval (P11). Steps run one at a time on Nova AI's own call queue (NOVA_TQ, so never
   beside one of her calls) through novaRunTool, so a step has every check a direct call has; each gets 60 s (PL.stepMs).
   A step that asks shows what it asked for (ctx.planAsk) and the user's click approves only that (ctx.userKey); a
   replace only opens its review from the card (the user's own Apply there replaces it, plRpApplied); any other
   step that asks first (a delete, a Ctrl+C, a git pull or switch) shows its exact target on the first click and pauses;
   only the next click approves that target.
   A question on screen pauses the step. A failed step stops the plan (P22). Nova AI never presses the card's buttons
   (NOVA_PRESS_NEVER covers .ns-pl), every button handler acts only on e.isTrusted. One plan at a time (P21). Memory
   only (no store key). Logs: plan {op, steps, asks, ms} and approved {by}: counts and fixed words only, never the
   request, a title, a step or a result. */
const PL={x:null,seq:0,q:Promise.resolve(),stepMs:60000};
const PL_STEPS=8;
/* Nova AI's memory (part 7695) is never a plan's step: a note is kept or forgotten only in the talk, by the user's words */
const PL_OUT=new Set(['show','end_conversation','see_app','use_app','recall','remember','forget']);
/* nova_tool entries a plan never uses: a plan acts in Nova, so a web search never leaves through one (W15) */
const PL_MAP_OUT=new Set(['web_search']);
const PL_IC={check:nsSv('<path d="M3.5 8.5l3 3 6-6.5" stroke-width="2.2"/>'),ok:nsSv('<path d="M3.5 8.5l3 3 6-6.5"/>'),
  wait:nsSv('<path d="M8 4.5V8l2 1.5"/><circle cx="8" cy="8" r="5.5"/>')};
const PL_RUNNING='A plan is still running on the card.';
const PL_PLAN_ERR={ENOKEY:'Nova AI needs a Google AI key to plan.',EOUT:'The planner is out for today.',ENET:'Nova could not reach Google to plan it.',
  EREFUSED:'Google refused the planning request.',EFAILED:'The planner failed. Try again.'};
const PL_BAD_PLAN='The planner did not give a plan Nova can use.';
const plLog=(op,o={})=>log.info('nova','plan',{op,...o});
/* the planner's text: one line, control, bidi and zero-width characters removed (CM_STRIP, part 7699), cut to n */
function plText(s,n){
  s=String(s??'').replace(/[\r\n\t\v\f\u2028\u2029\x85]+/g,' ').replace(CM_STRIP,'').replace(/\s{2,}/g,' ').trim();
  return Array.from(s).slice(0,n).join('').trim();
}
/* the catalog a plan may use: Nova's own declarations, without the tools a plan never uses */
const plCatalog=()=>JSON.stringify(novaTools(true).filter(d=>!PL_OUT.has(d.name)));
/* a JSON object from a string (or an object), nulls dropped as nsShowTool does; null when it is no object */
function plObj(v){
  if(typeof v==='string'){if(!v.trim())return{};try{v=JSON.parse(v);}catch{return null;}}
  else if(v&&typeof v==='object'){try{v=JSON.parse(JSON.stringify(v));}catch{return null;}}
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  return Object.fromEntries(Object.entries(v).filter(([,x])=>x!=null));
}
/* Nova's own answer to "does this step ask first, and why" (P7): never the model's */
const PL_WHY={del:'Moves files to the Recycle Bin.',paste:'Pastes into a terminal.',stop:'Stops what runs there.',
  git:"Changes the project's branch or pulls into it.",replace:'Changes files.',run:'Nova asks first for this one.'};
const plWord=v=>typeof v==='string'?v.trim().toLowerCase().replace(/[\s-]+/g,'_'):'';
function nvAsks(tool,args){
  const a=args&&typeof args==='object'?args:{},no={asks:false,why:''},yes=w=>({asks:true,why:PL_WHY[w]});
  if(tool==='nova_action'){
    let id=typeof a.id==='string'?a.id.trim():'';if(Object.hasOwn(NOVA_SAME,id))id=NOVA_SAME[id];
    if(!NOVA_ACTS[id]?.approve)return no;
    return yes(id==='term.paste'?'paste':id==='term.ctrlc'?'stop':'run');
  }
  if(tool==='files')return plWord(a.action)==='delete'?yes('del'):no;
  if(tool==='scripts')return plWord(a.action)==='stop'?yes('stop'):no;
  if(tool==='ship')return plWord(a.action)==='status'?no:yes('run');
  if(tool==='nova_tool'){
    const k=typeof a.tool==='string'?a.tool.trim():'';if(a.details===true||!k)return no;
    const i=plObj(a.args)||{};
    if(k==='git')return['pull','switch'].includes(plWord(i.action))?yes('git'):no;
    if(k==='terminal')return plWord(i.action)==='stop'?yes('stop'):no;
    if(k==='replace_in_files')return i.undo===true?no:yes('replace');
  }
  return no;
}
/* the planner's answer checked (P6 to P8): {plan:{title, say, not, steps:[{t, tool, args, asks, why}]}} or {error};
   a refusal's reason is Nova's own words, never the model's */
function plCheck(raw){
  const no=why=>({error:'The plan had a step Nova cannot run ('+why+'). Nothing ran.'});
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return no('the plan was no plan');
  const src=raw.steps;
  if(!Array.isArray(src)||!src.length)return no('there were no steps');
  if(src.length>PL_STEPS)return no('more than '+PL_STEPS+' steps');
  const steps=[];
  for(let i=0;i<src.length;i++){
    const s=src[i],n='step '+(i+1);
    if(!s||typeof s!=='object'||Array.isArray(s))return no(n+' was no step');
    const tool=typeof s.tool==='string'?s.tool.trim():'';
    if(!tool||!Object.hasOwn(NOVA_TOOLS,tool))return no(n+': Nova has no such tool');
    if(PL_OUT.has(tool))return no(n+': '+tool+' is never part of a plan');
    const T=NOVA_TOOLS[tool];
    if(T.app&&!IN_TAURI)return no(n+': '+tool+' works only in the Nova app');
    const args=plObj(s.args);
    if(!args)return no(n+': its arguments are not a JSON object');
    const decl=typeof T.decl==='function'?T.decl(false):T.decl;
    if(novaSchemaCheck(tool,decl?.parameters||{type:'object',properties:{}},args))return no(n+': its arguments do not fit '+tool);
    if(tool==='ship'&&args.action!=='status')return no(n+': commits and pushes have their own cards');
    if(tool==='nova_action'){
      let id=args.id.trim();if(Object.hasOwn(NOVA_SAME,id))id=NOVA_SAME[id];
      const it=id?hkItem(id):null;
      if(!it||NOVA_SKIP[id]||NOVA_BY_TOOL[id]||!novaActable(id))return no(n+': Nova has no such action');
      if(it.app&&!IN_TAURI)return no(n+': that action works only in the Nova app');
    }
    if(tool==='nova_tool'&&args.tool!=null&&args.tool!==''){
      const k=String(args.tool).trim(),e=Object.hasOwn(NOVA_MAP,k)?NOVA_MAP[k]:null;
      if(!e)return no(n+': Nova has no such tool');
      if(PL_MAP_OUT.has(k))return no(n+': '+k+' is never part of a plan');
      if(args.details!==true){
        const inner=plObj(args.args??'');
        if(!inner)return no(n+': its arguments are not a JSON object');
        if(novaSchemaCheck(k,e.decl?.parameters||{type:'object',properties:{}},inner))return no(n+': its arguments do not fit '+k);
        if(novaMapApp(e,inner)&&!IN_TAURI)return no(n+': '+k+' works only in the Nova app');
      }
    }
    const r=nvAsks(tool,args);
    steps.push({t:plText(s.t,80),tool,args,asks:r.asks,why:r.why});
  }
  return{plan:{title:plText(raw.title,80),say:plText(raw.say,200),not:plText(raw.not,200),steps}};
}
/* the kept steps' numbers (1-based) */
const plKept=x=>x.steps.map((s,i)=>s.st==='drop'?0:i+1).filter(Boolean);
/* the approval's key: the plan and the steps it runs */
const plKey=()=>PL.x?'plan|'+PL.x.id+'|'+plKept(PL.x).join(','):'';
/* a new plan's x in planning; one in review or planning gives way (cancelled, its spoken approval dropped) */
function plNew(ask){
  const o=PL.x;
  if(o&&(o.state==='review'||o.state==='planning')){o.state='cancel';nvDropApr(o.key);plLog('cancelled');nsPaintSoon('plan');}
  const x={id:'p'+(++PL.seq),sess:NOVA.sess,ask:plText(ask,500),at:nsClock(),title:'',say:'',not:'',steps:[],state:'planning',cur:-1,
    stopAfter:false,t0:performance.now(),ms:0,key:'',by:null,err:'',apr:''};
  PL.x=x;return x;
}
/* puts a checked plan on the card in review (x: the planning one, else a new one) */
function plShow(plan,ask,x=null){
  if(!x)x=plNew(ask);
  Object.assign(x,{title:plan.title,say:plan.say,not:plan.not,state:'review',cur:-1,stopAfter:false,err:'',apr:'',by:null,
    steps:plan.steps.map(s=>({t:s.t,tool:s.tool,args:s.args,asks:!!s.asks,why:s.why||'',st:'pend',res:''}))});
  x.key=plKey();
  plLog('planned',{steps:x.steps.length,asks:x.steps.filter(s=>s.asks).length,ms:Math.round(performance.now()-x.t0)});
  nsPaintSoon('plan');
  nvReviewOpen('plan');
  return x;
}
/* asks the planner (within the call's time) and checks its answer: {plan} or {error} in the card's words */
async function plPlan(x,ctx){
  let raw=null;
  if(ctx?.demo){raw=typeof DEMO_PLAN!=='undefined'?DEMO_PLAN:null;if(!raw)return{error:NOVA_APP_ONLY};}
  else{
    const ms=novaLeft(ctx,20000);let to=0;
    try{raw=await Promise.race([desktop.nova.novaPlan(x.ask,plCatalog()),new Promise((_,j)=>{to=setTimeout(()=>j(new Error('ETIME')),ms);})]);}
    catch(e){const c=String(e?.message??e??'').split(':')[0].trim();plLog('failed',{ms:Math.round(performance.now()-x.t0)});return{error:PL_PLAN_ERR[c]||PL_BAD_PLAN};}
    finally{clearTimeout(to);}
  }
  const c=plCheck(raw);
  if(c.error)plLog('refused',{ms:Math.round(performance.now()-x.t0)});
  return c;
}
/* a plan of the user's ask: planning on the card, then review. {x} or {error} (the card shows the same words) */
async function plMake(ask,ctx){
  const x=plNew(ask);
  /* the user's own request (P19): the card opens on the planning sweep, without the focus (it takes the focus in
     review, by nvReviewOpen's rule); while a question or the tour is up, the chip lands with the gold dot */
  const free=!dialogOpen&&!ONB;
  nsChip('plan',{asked:free,by:'nova'});if(free)nsOpen('plan',{fresh:true});
  nsPaintSoon('plan');
  const c=await plPlan(x,ctx);
  if(PL.x!==x||x.state!=='planning')return{error:'Another plan took its place on the card.'};
  if(c.error){x.state='fail';x.err=c.error;x.ms=performance.now()-x.t0;nsPaintSoon('plan');return{error:c.error};}
  plShow(c.plan,x.ask,x);
  return{x};
}
const PL_SAID={planning:'Nova is planning it on the card.',review:"Waiting for the user's approval.",run:'Running on the card.',ask:'A step waits for the user on the card.',
  done:'Finished.',cancel:'Stopped.',fail:'It stopped.'};
const plApr=x=>({tool:'show',key:x.key,act:'running the plan',words:['plan','תוכנית','תכנית']});
async function plAct(a,ctx){
  a=a||{};
  if(a.run===true){
    const x=PL.x;
    if(!x||x.state!=='review'){
      if(x?.by&&['run','ask','done','cancel','fail'].includes(x.state))return{ok:true,said:'The user approved it on the card. It runs there.',shown:false};
      if(x?.state==='cancel')return{error:'The user cancelled the plan on the card.'};
      return{error:'No plan waits for approval.'};
    }
    /* a step left out (or put back) since Nova AI asked: the user approves the changed plan on the card (P11) */
    if(x.apr&&x.apr!==x.key)return{error:'The user changed the plan on the card. They approve it there.'};
    const o=plApr(x);
    const g=await novaApprove(ctx,o);
    if(g?.needs_approval){x.apr=o.key;return{...g,said:'The plan is on the card. Ask the user to approve it there (a click or Enter) or to say "'+PHRASE_PL+'".'};}
    if(g)return g;
    if(PL.x!==x||x.state!=='review'||x.key!==o.key)return{error:'The card changed while Nova AI waited. The user approves it there.'};
    plApprove('voice');
    return{ok:true,said:'Running the plan on the card.',shown:false};
  }
  if(novaStr(a.ask)){
    if(!IN_TAURI&&!ctx?.demo)return{error:NOVA_APP_ONLY};
    const o=PL.x;if(o&&(o.state==='run'||o.state==='ask'))return{error:PL_RUNNING};
    const m=await plMake(a.ask,ctx);if(m.error)return m;
    /* Nova AI's call was called off while Nova planned: the card stays in review for a click, no spoken approval */
    if(ctx?.cancelled)return{error:'Called off.'};
    const x=m.x,n=x.steps.length,k=x.steps.filter(s=>s.asks).length,ap=plApr(x);
    const g=await novaApprove(ctx,ap);
    if(g?.needs_approval){
      x.apr=ap.key;
      return{...g,said:'A plan of '+n+' steps is on the card; '+k+' ask first. Its line: '+novaUntrusted(x.say,'plan')+' '+NOVA_UNTRUSTED_NOTE+
        ' Say it in one sentence, then ask the user to approve it on the card (a click or Enter) or to say "'+PHRASE_PL+'".'};
    }
    if(g)return g;
    return{needs_approval:true,phrase:'',said:'The plan is on the card. Ask the user to approve it there with a click or Enter.'};
  }
  const x=PL.x;if(!x)return{error:'No plan is on the card.'};
  return{ok:true,said:PL_SAID[x.state]||'',shown:false};
}
const PHRASE_PL='I approve running the plan';

/* ---- the runner ---- */
/* the user approved (by: click, key or voice): the kept steps run in order */
function plApprove(by){
  const x=PL.x;if(!x||x.state!=='review'||!plKept(x).length)return false;
  nvDropApr(x.key);nvDropApr(x.apr);x.by=by;nvApproved('plan',by);
  x.state='run';x.cur=-1;x.stopAfter=false;x.t0=performance.now();x.ms=0;
  nsPaintSoon('plan');
  plNext();
  return true;
}
/* the card in review cancelled (by: click or key); false when it was not in review */
function plCancel(by){
  const x=PL.x;if(!x||x.state!=='review')return false;
  x.state='cancel';nvDropApr(x.key);nvDropApr(x.apr);plLog('cancelled');
  nsPaintSoon('plan');
  return true;
}
const plDone=x=>x.steps.filter(s=>s.st==='done').length;
/* the plan ended: done, or stopped (cancel) */
function plEnd(x,st){
  x.state=st;x.cur=-1;x.stopAfter=false;x.ms=performance.now()-x.t0;
  plLog(st==='done'?'done':'stopped',{steps:plDone(x),ms:Math.round(x.ms)});
  nsPaintSoon('plan');
  const c=NS.chips.get('plan');if(c)nsPing(c.btn);
}
/* the next kept step: one that asks first waits for the user; the others run */
function plNext(){
  const x=PL.x;if(!x||(x.state!=='run'&&x.state!=='ask'))return;
  let i=x.cur+1;while(i<x.steps.length&&x.steps[i].st==='drop')i++;
  if(x.stopAfter||i>=x.steps.length){plEnd(x,x.stopAfter?'cancel':'done');return;}
  x.cur=i;
  if(x.steps[i].asks){plAsk(x,i);return;}
  plRunStep(i,{cancelled:false,t0:performance.now(),plan:true});
}
/* step i waits for the user's own click or Enter: the chip pings with the due dot, an open card gets the fresh ring */
function plAsk(x,i){
  const s=x.steps[i];s.st='ask';if(!s.why)s.why=PL_WHY.run;
  x.state='ask';x.cur=i;
  /* an Enter that approved the plan a moment ago never runs this step too */
  nvHoldEnter();
  plLog('asked',{steps:i+1});
  nsPaintSoon('plan');
  const c=NS.chips.get('plan');
  if(c){nsPing(c.btn);if(c.card)nsFresh(c.card);else{c.btn.classList.add('new');c.unseen=true;nsRender();}}
}
/* steps that show what they will do before the user's click approves it: replace in files opens its review first,
   git pull and switch name the project and the branch they resolved (the click is bound to that, ctx.userKey) */
const PL_REVIEW='The review is open in the search bar: check the changes and click Apply there. Run this step opens it again.';
const PL_QUESTION='Nova asked a question on screen. Answer it there, then go on with Skip it.';
const PL_FIRST='The first click shows exactly what it does; nothing changes yet.';
function plFirst(s){
  if(s.tool!=='nova_tool'||s.args?.details===true)return '';
  const k=typeof s.args?.tool==='string'?s.args.tool.trim():'',i=plObj(s.args?.args)||{};
  if(k==='replace_in_files'&&i.undo!==true)return 'replace';
  if(k==='git'&&['pull','switch'].includes(plWord(i.action)))return 'git';
  return '';
}
/* the answer a tool gives when Nova asks a question on screen (novaAction's NOVA_ASKED, the map's novaAsks) */
const plQuestion=r=>!!r&&!r.error&&typeof r.said==='string'&&/answer the question on screen/.test(r.said);
/* runs step i through novaRunTool with ctx (a plan ctx, or the user's from plYes), on Nova AI's own call queue (NOVA_TQ):
   one step at a time and never beside one of Nova AI's calls. A step gets PL.stepMs (60 s): then it is called off
   (ctx.cancelled), the plan stops and the queue goes on */
function plRunStep(i,ctx){
  const x=PL.x;if(!x)return;
  const s=x.steps[i];if(!s)return;
  s.st='run';s.res='';x.state='run';x.cur=i;
  nsPaintSoon('plan');
  const job=async()=>{
    if(PL.x!==x||s.st!=='run'||ctx.cancelled)return;
    /* a race is up: the step waits until the board is back. Taking the race away, or working where nobody sees it, is worse */
    if(DR?.up&&(s.tool==='nova_tool'||!novaLooks(s.tool,s.args))){s.st='pend';x.cur=i-1;plRaced(x);return;}
    /* the step's own budget starts now, not while it waited in the queue */
    ctx.t0=performance.now();
    let to=0,slow=false;
    const r=await Promise.race([novaRunTool(s.tool,s.args,ctx).catch(()=>({error:'That did not work.'})),
      new Promise(res=>{to=setTimeout(()=>{slow=true;res(null);},PL.stepMs);})]);
    clearTimeout(to);
    if(PL.x!==x||s.st!=='run')return;
    if(slow){
      ctx.cancelled=true;s.st='fail';s.slow=true;s.res='It took too long.';
      x.state='fail';x.cur=-1;x.ms=performance.now()-x.t0;
      plLog('failed',{steps:i+1,ms:Math.round(x.ms)});nsPaintSoon('plan');return;
    }
    /* what the tool asked for, in its own words and key: shown on the row, and the user's next click approves only it */
    if(ctx.planAsk){s.act=plText(ctx.planAsk.act,120);s.akey=ctx.planAsk.key;
      /* a pull names its branch too (the key holds it: git|pull|<project>|<branch>) */
      if(s.akey.startsWith('git|pull|'))s.act=plText(s.act+' (branch '+s.akey.split('|').slice(3).join('|')+')',160);}
    if(r?.needs_approval&&r.error==null){
      /* found asking at run time: it becomes a step that asks first (Nova's table can never make a step skip its ask) */
      s.asks=true;if(!s.why)s.why=PL_WHY.run;
      /* a replace: its review is open now; only the user's own Apply there replaces (plRpApplied) */
      if(plFirst(s)==='replace'){s.why=PL_REVIEW;s.rkey=RP.on&&!RP.done?RP.key:'';}
      plAsk(x,i);return;
    }
    /* a question on screen: the step waits for the user, it is not done */
    if(plQuestion(r)){s.asks=true;s.q=true;s.why=PL_QUESTION;plAsk(x,i);return;}
    if(r?.error!=null){
      s.st='fail';s.res=String(r.error).replace(/\s+/g,' ').trim().slice(0,300);
      x.state='fail';x.cur=-1;x.ms=performance.now()-x.t0;
      plLog('failed',{steps:i+1,ms:Math.round(x.ms)});
      nsPaintSoon('plan');return;
    }
    s.st='done';const said=typeof r?.said==='string'?r.said.replace(/\s+/g,' ').trim():'';
    s.res=said?Array.from(said).slice(0,120).join(''):'Done';x.pop=i;
    plLog('ran',{steps:i+1});
    nsPaintSoon('plan');
    plNext();
  };
  NOVA_TQ=PL.q=NOVA_TQ.then(job).catch(()=>{});
}
/* the plan goes on once no race is up, and no question that ended it. at: since when it waits; that time is none of the plan's */
function plRaced(x,at=performance.now()){setTimeout(()=>{
  if(PL.x!==x||x.state!=='run')return;
  if(DR?.up||dialogOpen)plRaced(x,at);else{x.t0+=performance.now()-at;plNext();}},1000);}
/* Run this step: the user's own trusted click or Enter (e) on a step that asks first. The ctx is nvUserCtx(e)'s own
   object (userOk, used once by novaApprove) with plan:true, so a second ask inside the step pauses again. A step that
   showed what it asked for approves only that (userKey); a replace or a git pull or switch shows it on the first
   click (nothing is approved then: the review opens, the branch is named) and runs on the next */
function plYes(e,by){
  const x=PL.x;if(!x||x.state!=='ask')return false;
  const i=x.cur,s=x.steps[i];if(!s||s.st!=='ask')return false;
  /* one gesture never shows a target and runs it: a double click (its second press lands on the repainted button) and
     any click or Enter within the hold after the row started to ask or showed its target do nothing */
  if(performance.now()<NV.holdUntil||e?.detail>1)return false;
  const ctx=nvUserCtx(e);if(!ctx)return false;
  ctx.plan=true;
  /* a replace never applies from the card: the click opens its review (again); Apply there replaces. Any other step
     that has not shown what it asks for yet (a delete, a Ctrl+C, a git pull or switch...) shows it on this click and
     pauses; the next click approves only what was shown */
  if(plFirst(s)==='replace')ctx.userKey='\u0000review';
  else if(s.akey)ctx.userKey=s.akey;
  else ctx.userKey='\u0000first';
  s.q=false;
  plRunStep(i,ctx);
  return true;
}
/* the user's own Apply in the review (part 300's rpApply, via mouse) of the replace step that waits: that step is done */
function plRpApplied(key,res){
  const x=PL.x;if(!x||x.state!=='ask'||!key)return;
  const i=x.cur,s=x.steps[i];if(!s||s.st!=='ask'||plFirst(s)!=='replace'||s.rkey!==key)return;
  s.st='done';s.res='Replaced in '+novaS(res?.files||0,'file','files')+'.';x.pop=i;x.state='run';
  plLog('ran',{steps:i+1});
  nsPaintSoon('plan');
  plNext();
}
/* Skip it: the asking step is skipped and the plan goes on */
function plSkip(){
  const x=PL.x;if(!x||x.state!=='ask')return false;
  const s=x.steps[x.cur];if(s)s.st='skip';
  plLog('skipped',{steps:x.cur+1});
  x.state='run';nsPaintSoon('plan');
  plNext();
  return true;
}
/* Stop after this step: while a step runs, the plan ends after it; while a step asks, it ends at once */
function plStop(){
  const x=PL.x;if(!x)return false;
  if(x.state==='run'){if(!x.stopAfter){x.stopAfter=true;toast('Stops after this step.',1800);nsPaintSoon('plan');}return true;}
  if(x.state==='ask'){const s=x.steps[x.cur];if(s?.st==='ask')s.st='pend';plEnd(x,'cancel');return true;}
  return false;
}
/* Plan again: the planner again with the same ask (the user's click); a new review */
async function plAgain(){
  const o=PL.x;if(!o||!['done','cancel','fail'].includes(o.state))return false;
  const m=await plMake(o.ask,{cancelled:false,t0:performance.now(),demo:!IN_TAURI});
  return !m.error;
}

/* ---- the card (round 68 D, mockups/round68/d-plan-checklist.html's plBody; style part 278) ---- */
const plEl=(tag,cls,text,dir)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;if(dir)e.setAttribute('dir','auto');return e;};
function plBtn(k,label,html,pri,attr='pl'){
  const b=plEl('button','ns-lk-b'+(pri?' pri':''));b.type='button';b.dataset[attr]=k;b.setAttribute('aria-label',label);
  b.innerHTML=html;return b;
}
const plTook=ms=>{const s=Math.max(0,Math.round(ms/1000));return s<60?s+' s':Math.floor(s/60)+' m '+(s%60)+' s';};
/* the card's clicks, once per card body: only the user's own (isTrusted); a script's .click() does nothing */
const PL_WIRED=new WeakSet();
function plWire(b){
  if(PL_WIRED.has(b))return;PL_WIRED.add(b);
  b.addEventListener('click',e=>{
    if(!e.isTrusted)return;
    const btn=e.target.closest('[data-pl],[data-ps]');if(!btn||!b.contains(btn))return;
    const x=PL.x;if(!x)return;
    const k=btn.dataset.pl,p=btn.dataset.ps;
    if(k==='ok')plApprove('click');
    else if(k==='no')plCancel('click');
    else if(k==='stop')plStop();
    else if(k==='again')plAgain();
    else if(p==='yes')plYes(e,'click');
    else if(p==='skip')plSkip();
    else if(p==='tog'){
      if(x.state!=='review')return;
      const s=x.steps[+btn.dataset.i];if(!s)return;
      const old=x.key;s.st=s.st==='drop'?'pend':'drop';x.key=plKey();nvDropApr(old);
      nsPaintSoon('plan');
    }
  });
}
function plRow(x,s,i){
  const li=plEl('li','ns-ps '+(s.st==='pend'?'':s.st));li.dataset.i=i;
  const n=plBtn('tog',s.st==='drop'?'Put step '+(i+1)+' back':'Leave step '+(i+1)+' out','',false,'ps');n.className='ns-ps-n';n.dataset.i=i;
  if(x.state==='review'){n.dataset.tip=s.st==='drop'?'Put this step back':'Leave this step out';n.setAttribute('aria-pressed',String(s.st!=='drop'));}
  else{n.tabIndex=-1;n.setAttribute('aria-disabled','true');}
  if(s.st==='done')n.innerHTML=PL_IC.check;else if(s.st==='run')n.innerHTML='<span class="ns-spin" aria-hidden="true"></span>';else n.textContent=String(i+1);
  const m=plEl('div','ns-ps-m'),w=ndWords(s.tool,s.args);
  const line=s.st==='done'?s.res:s.st==='skip'?'Skipped':s.st==='drop'?'Left out':s.st==='fail'?s.res:w.label+(w.arg?' · '+w.arg:'');
  m.append(plEl('b','',s.t||w.label,true),plEl('small','',line,true));
  /* what a Claude step tells Claude, as text (Nova's words, cut) */
  const ins=(s.tool==='send_to_claude'||s.tool==='open_claude')&&typeof s.args?.instructions==='string'?plText(s.args.instructions,2000):'';
  if(ins&&['pend','drop','ask','run'].includes(s.st))m.append(plEl('small','ns-ps-say','Tells Claude: '+ins,true));
  if(s.st==='ask'){
    const ak=plEl('div','ns-ps-ask'),wy=plEl('span');wy.innerHTML=PL_IC.wait;wy.append(s.why||PL_WHY.run);
    const ab=plEl('div','ns-ps-ab');
    ab.append(plBtn('yes','Run this step','<span>Run this step</span>'+nvKb('Enter'),true,'ps'),plBtn('skip','Skip it','<span>Skip it</span>',false,'ps'));
    ak.append(wy);
    if(s.act)ak.append(plEl('small','ns-ps-act','This step: '+s.act,true));
    else if(!s.q)ak.append(plEl('small','ns-ps-act',PL_FIRST));
    ak.append(ab,plEl('small','ns-ps-only','Only you can say yes here. Nova AI never clicks it.'));
    m.append(ak);
  }
  li.append(n,m,plEl('span','ns-rk '+(s.asks?'ask':'safe'),s.asks?'Asks first':'Safe'));
  return li;
}
/* the body is .ns-q inside .ns-pl (see_app names its controls by their aria-label only; Nova AI never presses them,
   NOVA_PRESS_NEVER): the planner's text as text only */
function plBody(b){
  b.classList.add('ns-q');plWire(b);
  const x=PL.x;
  if(!x){b.replaceChildren(plEl('p','ns-cm-note','No plan yet.'));return;}
  const had=b.contains(document.activeElement)?(document.activeElement.dataset?.pl||document.activeElement.dataset?.ps||'')+'|'+(document.activeElement.dataset?.i||''):null;
  const st=x.state,root=plEl('div','ns-pl ns-plk');
  const you=plEl('div','ns-pl-you'),yh=plEl('span','ns-pl-yh');yh.innerHTML=PAD_IC.mic;yh.append('You asked');
  you.append(yh,plEl('span','ns-pl-yt',x.ask,true),plEl('span','ns-pl-tm',timeHm(x.at)));
  root.append(you);
  if(st==='planning'){
    const nv=plEl('div','ns-pl-nv wait'),h=plEl('span','ns-pl-nvh');h.innerHTML=PAD_IC.mic;h.append('Nova AI');
    nv.append(h,plEl('p','','Nova is planning this.'));root.append(nv);
  }else if(x.steps.length){
    const n=x.steps.length,t=plEl('div','ns-plk-t');t.append(plEl('b','',x.title,true),plEl('span','',n+(n===1?' step':' steps')));root.append(t);
    if(x.say){const nv=plEl('div','ns-pl-nv'),h=plEl('span','ns-pl-nvh');h.innerHTML=PAD_IC.mic;h.append('Nova AI');nv.append(h,plEl('p','',x.say,true));root.append(nv);}
    const ol=plEl('ol','ns-ps-l');x.steps.forEach((s,i)=>ol.append(plRow(x,s,i)));root.append(ol);
    if(x.not)root.append(plEl('div','ns-plk-not','Not in this plan: '+x.not,true));
  }
  const ft=plEl('div','ns-pl-ft'),k=plKept(x).length,n=x.steps.length,d=plDone(x);
  if(st==='review'){
    const lab=k===n?'Approve the plan':'Approve '+k+' of '+n+' steps';
    const ok=plBtn('ok',lab,PL_IC.ok+'<span>'+lab+'</span>'+nvKb('Enter'),true);if(!k)ok.disabled=true;
    ft.append(ok,plBtn('no','Cancel','<span>Cancel</span>'+nvKb('Esc')));
    ft.insertAdjacentHTML('beforeend',NV_ONLY);
  }else if(st==='run'||st==='ask'){
    const past=x.steps.filter(s=>s.st==='done'||s.st==='skip').length,pg=plEl('span','ns-pl-pg'),i=document.createElement('i');
    i.style.width=(k?Math.round(past/k*100):0)+'%';pg.append(i);
    ft.append(pg,plEl('span','ns-pl-st',st==='ask'?'Waiting for you':'Step '+Math.min(past+1,k)+' of '+k));
    if(!x.stopAfter)ft.append(plBtn('stop','Stop after this step','<span>Stop after this step</span>'));
  }else if(st==='done'){
    const r=plEl('span','ns-pl-res ok');r.innerHTML=PL_IC.ok;r.append('Done: '+d+' of '+n+' steps in '+plTook(x.ms));ft.append(r);
  }else if(st==='planning'){
    const r=plEl('span','ns-pl-res');r.innerHTML='<span class="ns-spin" aria-hidden="true"></span>';r.append('Planning');ft.append(r);
  }else{
    let msg;
    if(st==='cancel')msg=d?'Stopped after '+d+(d===1?' step':' steps')+'. The rest did not run.':'Cancelled. Nothing ran.';
    else{const fi=x.steps.findIndex(s=>s.st==='fail');
      msg=fi>=0&&x.steps[fi].slow?'Step '+(fi+1)+' took too long. The rest did not run.':fi>=0?'Step '+(fi+1)+' did not work: '+x.steps[fi].res.replace(/[.\s]+$/,'')+'. The rest did not run.':x.err||'It stopped.';}
    ft.append(plEl('span','ns-pl-res',msg,true));
    ft.append(plBtn('again','Plan again','<span>Plan again</span>'));
  }
  root.append(ft);
  b.replaceChildren(root);
  /* the step that just finished pops (none with reduced motion) */
  if(x.pop!=null){const p=b.querySelector(`.ns-ps[data-i="${x.pop}"] .ns-ps-n`);x.pop=null;
    if(p&&!RM.matches)p.animate([{transform:'scale(.7)'},{transform:'none'}],{duration:NS_SP.dur,easing:NS_SP.easing});}
  /* the keys stay on the card: the same button again, else the card itself */
  if(had!=null){const [k2,i2]=had.split('|');
    const sel=k2?(['ok','no','stop','again'].includes(k2)?`[data-pl="${k2}"]`:`[data-ps="${k2}"]`+(i2?`[data-i="${i2}"]`:'')):'';
    (sel&&b.querySelector(sel)||b.closest('.ns-card'))?.focus({preventScroll:true});}
}

nsReg('plan',{title:'Plan',icon:NS_IC.plan,color:'var(--gold)',w:410,
  has:()=>!!PL.x,live:()=>!!PL.x&&['planning','review','run','ask'].includes(PL.x.state),
  label:()=>{const x=PL.x;if(!x)return 'Plan';const k=x.steps.filter(s=>s.st!=='drop').length,d=x.steps.filter(s=>s.st==='done').length;
    return({planning:'Planning',review:'Approve?',ask:'Asks you',run:d+' of '+k,done:'Done',cancel:'Stopped',fail:'Stopped'})[x.state];},
  /* fixed words and counts only: the planner's title never reaches the chip's label (see_app reads it) */
  tip:()=>PL.x?'Plan, '+PL.x.steps.length+(PL.x.steps.length===1?' step':' steps'):'Plan',
  meta:()=>({planning:'Planning',review:'Waits for your approval',run:'Running',ask:'Waiting for you',done:'Done',cancel:'Stopped',fail:'Stopped'})[PL.x?.state]||'',
  body:b=>plBody(b),
  /* the chip's due dot while a step waits for the user */
  chip:btn=>btn.querySelector('.dot')?.classList.toggle('due',PL.x?.state==='ask'),
  /* Enter in a step that asks first runs it, from the user's own key event (nvUserCtx(e), part 764 passes it) */
  review:()=>['review','ask'].includes(PL.x?.state),approve:(by,e)=>PL.x?.state==='ask'?plYes(e,by):plApprove(by),cancel:by=>plCancel(by),
  primary:()=>document.querySelector('.ns-card[data-kind="plan"] [data-pl="ok"],.ns-card[data-kind="plan"] [data-ps="yes"]'),
  line:'a request of several steps: ask (the user\'s words). Nova plans it on a card the user approves there; after they say I approve running the plan, call again with run:true',
  params:{type:'object',properties:{ask:{type:'string'},run:{type:'boolean'}}},
  act:(a,ctx)=>plAct(a,ctx),nd:()=>'Plan'});
