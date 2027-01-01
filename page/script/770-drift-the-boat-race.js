/* ==================== Drift: the boat race ====================
   The bridge between Nova and the game (design: docs/superpowers/specs/2026-12-31-drift-boat-race-design.md). The game is
   one file of Nova's own, lib/drift/drift.js, built from drift/ and loaded the first time a race starts; it draws in
   .dr-stage and says through on.* what happened (the head of drift/src/index.js lists it all). Off, nothing of it is
   there: no element, no loop, no sound, no key listener of its own (065 only looks at DR.up).
   st: '' off, 'up' over the board, 'hold' the board is back and the race waits. The board, the sidebar and every window
   stay as they are underneath: inert, and once they have faded the board stands out of view, where xterm draws nothing by
   itself. No size changes, and nothing is hidden with display:none. */
/* var, not const: ebPaint, the key gate, toast and hubCenter read DR before this part has run.
   race: the game's handle. el: #drift. from: what had the keys. top: the window in front then. under: what was made inert. seen: the questions the user
   races on from (the keys of drWaits). card: the one that the race's card names. n: the start this is. away: the board is not in its place (it steps back, is covered or comes back). out: its fade while it steps back. calm: until then no plain key does anything (065, drCalm) */
var DR={st:'',get on(){return this.st!=='';},get up(){return this.st==='up';},race:null,el:null,host:null,from:null,top:null,under:[],seen:new Set(),card:null,n:0,away:false,awayT:0,out:[],calm:0,test:false};
const DR_MS=200;

/* ---- what stays between starts ---- */
/* {v:2, map: of the last race, kind: the weapons asked for, level and by: auto or user, sound, best: {map: seconds}, mem: what
   the draw remembers, course: 2}. course counts the changes of the courses: laps of another one are not kept (1, without the
   stunts, had no number). The names are the game's (its ORDER in looks.js, KIND in runs.js, LEVEL in scene.js); one that is not
   here is not kept. The game before this one left {best}: without v:2 nothing counts, and the first save drops it */
const DR_KEY='canvas-terminal-drift',DR_NAMES={map:['fjord','lagoon','storm'],kind:['any','silly','wild'],level:['high','medium','low']};
/* always whole, whatever is stored: each part that is wrong gives its own default. A level that is no level is not the user's either */
function drKept(){
  const s=store.get(DR_KEY),o=s?.v===2?s:{},one=k=>DR_NAMES[k].includes(o[k])?o[k]:null,level=one('level'),best={};
  if(o.course===2)for(const m of DR_NAMES.map){const t=o.best?.[m];if(Number.isFinite(t)&&t>0)best[m]=t;}
  return{v:2,course:2,map:one('map'),kind:one('kind')||'any',level:level||(liteOn()?'low':'high'),by:level&&o.by==='user'?'user':'auto',
    sound:o.sound!==false,best,mem:o.mem&&typeof o.mem==='object'&&!Array.isArray(o.mem)?o.mem:{}};
}
/* v: only what changed. A level that the race chose because it was slow never replaces the user's, and a lap replaces only a slower one */
function drKeep({level,by,best,...v}){
  const k=drKept();Object.assign(k,v);
  if(level&&(by==='user'||k.by!=='user'))Object.assign(k,{level,by});
  for(const m in best)if(best[m]>0&&best[m]<(k.best[m]??Infinity))k.best[m]=best[m];
  store.set(DR_KEY,k);
}

/* ---- the game's file, once ---- */
let drLibP=null;
function drLib(){
  if(window.NovaDrift)return Promise.resolve();
  return drLibP||(drLibP=new Promise((ok,fail)=>{
    const s=document.createElement('script');s.src='lib/drift/drift.js';
    /* without the game in it the file is as good as missing: the next start asks for it again */
    const no=()=>{drLibP=null;s.remove();fail(new Error('no game'));};
    s.onload=()=>window.NovaDrift?ok():no();s.onerror=no;
    document.head.appendChild(s);
  }));
}

/* ---- the board steps back, and comes back ---- */
/* everything beside the race takes no click and no Tab. #app itself stays: the notes in it lie over the race */
function drUnder(on){
  if(!on){for(const el of DR.under)el.inert=false;DR.under=[];return;}
  for(const h of[document.body,app])for(const c of h.children){
    if(c===app||c.inert||/^(SCRIPT|STYLE)$/.test(c.tagName)||['drift','topbar','ck-notes'].includes(c.id))continue;
    c.inert=true;DR.under.push(c);}
}
const drBoard=()=>[$('#side'),surface],drOut=()=>{for(const a of DR.out)a.cancel();DR.out=[];};
function drCover(){
  const a=document.activeElement;DR.from=a;DR.top=front;if(a&&a!==document.body)a.blur();
  drUnder(true);shiftReset();
  /* a website of the inner browser may have the keys (Nova AI can start a race): they come back to Nova's page */
  if(BR.keys){BR.keys=false;desktop.nova.browserBlur().catch(()=>{});}
  clearTimeout(DR.awayT);DR.away=true;document.documentElement.classList.add('dr-up');
  DR.out=drBoard().map(el=>el.animate([{},RM.matches?{opacity:0}:{opacity:0,scale:'.97'}],{duration:DR_MS,easing:'ease-out',fill:'forwards'}));
  DR.awayT=setTimeout(()=>{app.classList.add('dr-gone');drOut();},DR_MS);
  DR.el.hidden=false;ebPaint();drBtn();brLook(true);
}
function drUncover(){
  clearTimeout(DR.awayT);
  /* from where it stands: a race that is left at once never makes the board blink */
  const gone=app.classList.contains('dr-gone'),from=drBoard().map(el=>{const s=getComputedStyle(el),f={opacity:gone?0:s.opacity};if(!RM.matches)f.scale=gone?'.97':s.scale;return f;});
  app.classList.remove('dr-gone');document.documentElement.classList.remove('dr-up');drOut();
  drBoard().forEach((el,i)=>el.animate([from[i],{}],{duration:DR_MS,easing:'ease-out'}));
  DR.awayT=setTimeout(()=>{DR.away=false;hubCenter();},DR_MS);
  drUnder(false);shiftReset();DR.el.querySelector('.toast').classList.remove('on');
  ebPaint();drBtn();nsPaintSoon('web');
  /* the keys go back to what had them, else to the window in front. A terminal that came to the front in the race has them too, as
     after any jump to it: what the user types next goes to the window they see */
  let f=DR.from;DR.from=null;
  if(front!==DR.top&&hkLive(front)&&front.term?.textarea)f=front.term.textarea;
  DR.top=null;
  if(f?.isConnected&&!f.closest('.closing')&&f.checkVisibility({visibilityProperty:true}))f.focus({preventScroll:true});
  else{f=hkLive(front)?front.term?.textarea||front.el:null;if(f)hkFocus(front);}
  /* a sheet that was opened over the race keeps the keys, and gives them there when it closes: the race it would give them to is away */
  for(const s of[PF,CC,SH,WN])if(s.el&&f&&(!s.back||s.back===document.body||DR.el.contains(s.back)))s.back=f;
}
/* plain keys rest for a moment. With a sheet over the race (Settings) nobody steers, and what is typed there counts */
const drCalm=()=>{if(!drUnderSheet())DR.calm=performance.now()+800;};

/* ---- start, leave, hold and back: each does nothing in the wrong state ---- */
/* not while a sheet, a question, the tour or the setup wizard is open: it would lie over the race, and the shortcut waits then too (hkKey) */
async function drStart(by){
  if(DR.on||drUnderSheet())return;
  DR.st='up';DR.n++;DR.seen.clear();DR.card=null;
  const el=DR.el=document.createElement('div');el.id='drift';el.innerHTML='<div class="dr-stage"></div><div class="toast" role="status"></div>';
  DR.host=el.firstChild;el.addEventListener('focusout',e=>{if(!el.contains(e.relatedTarget))drLost();});
  document.body.appendChild(el);drCover();
  await drRun(by);
}
/* the file and the game, once the board has stepped back. Left meanwhile: nothing starts. On hold: drBack starts it */
async function drRun(by){
  const n=DR.n,here=()=>n===DR.n&&DR.on;
  try{await Promise.all([drLib(),ckSleep(DR_MS)]);}
  catch{if(here()){log.warn('drift','failed',{reason:'file'});drFail();}return;}
  if(!here()||!DR.up||DR.race)return;
  try{
    const {map:last,kind,level,sound,best,mem}=drKept();
    const race=DR.race=NovaDrift.mount(DR.host,{last,kind,level,sound,best,mem,test:DR.test,
      /* a quarter of its volume during a talk, so Nova AI hears the user */
      quiet:()=>!!(NOVA.live||NOVA.starting),on:{
      /* to the one the card names */
      goTo:()=>{const w=DR.card;drHold('go');w?.go();},
      /* the user races on without an answer: all that waits now stays quiet */
      raceOn:()=>{for(const w of drWaits())for(const k of w.keys)DR.seen.add(k);DR.card=null;},left:()=>drStop(),
      keep:drKeep,
      log:(what,data)=>log[what==='failed'?'warn':'info']('drift',what,data),
      /* without 3D graphics, or when they are lost, the game shows a card of its own */
      fail:why=>{if(why==='threw'&&DR.race===race)drFail();}}});
    /* its start screen; a race is built once the user presses Race there */
    const up=race.start(!!by);
    /* what waits already: its card comes over that screen */
    drNeed();
    /* Nova lost the keyboard while the file was loading */
    if(mxAway())drLost();
    await up;
  }catch{if(here()){log.warn('drift','failed',{reason:'start'});drFail();}}
}
function drFail(){drStop('fail');toast('Drift could not start');}
/* by: who ends it, when it is not the user's own key or click (nova, fail): the keys that steer rest then, as after a hold. The
   user's own way out leaves them alone: what they type next is meant for the board */
function drStop(by){
  if(!DR.on)return;
  const up=DR.up,race=DR.race,el=DR.el;DR.st='';DR.race=null;
  if(up){DR.calm=0;if(by)drCalm();}
  /* the board comes back whatever the game does */
  try{race?.stop();}catch{log.warn('drift','failed',{reason:'stop'});}
  if(up)drUncover();else{ebPaint();drBtn();}
  el.remove();DR.el=DR.host=DR.from=DR.card=null;brLook(true);log.info('drift','stopped');
}
/* the board is back and the race waits, until the user returns to it. why: a fixed word for the log (go jump ask nova browser menu tour).
   What jumps to a window or asks something in Nova calls it first */
function drHold(why){
  if(!DR?.up)return;
  DR.st='hold';
  /* whatever the reason: also after a click (Go to it, a notification, the globe) the other hand may still steer and fire, and the
     window that gets the keys may be one where an agent asks */
  drCalm();
  /* the board first: a game that cannot wait ends here (drFail), and the caller still finds the board and the keys in place */
  drUncover();DR.el.hidden=true;brLook(true);DR.race?.hold();
  if(DR.on)log.info('drift','on hold',{why});
}
/* by: as in drStop */
function drBack(by){
  if(DR.st!=='hold'||drUnderSheet())return;
  DR.st='up';DR.calm=0;drCover();
  if(DR.race){DR.race.back(!!by);drNeed();}else drRun(by);
}
function drToggle(by){
  /* the shortcut and the button say why nothing starts (the first run's setup can be put aside with the board in reach); Nova AI says it herself */
  const no=by?'':NOVA_WHY['app.drift']();if(no){toast(no);return;}
  if(DR.up)drStop(by);else if(DR.on)drBack(by);else drStart(by);}

/* the race lost the keyboard (a click in the top bar, another program): it lets go of the keys and shows its pause menu */
function drLost(){if(!DR.up||!DR.race)return;DR.race.release();DR.race.pause();}
addEventListener('blur',drLost);
document.addEventListener('visibilitychange',()=>{if(document.hidden)drLost();});
/* ---- what waits for the user ---- */
/* oldest first: Claude windows, windows of other agents, an agent's question on a card of Nova's (a website, a helper: t.tmWait),
   and what a team asks. A window of a team at work is left out: what its program asks is one of the team's calls. All the calls
   count, not only the one the team shows (TMR.need), or a new one behind that would never stop a race that goes on. The team of
   three asks for itself only to push or when it stopped (teamAsks); its windows ask like any other, but not at rest behind that.
   One entry for a window. keys: its questions; go: to where they are answered */
function drWaits(){
  const l=[],three=teamAsks(),own=t=>ttOf(t)?ttOver():!(three&&t.tm&&!t.tmWait&&!tmMenu(t));
  const add=(t,key,at)=>{const w=l.find(w=>w.t===t);if(w){w.keys.push(key);w.at=Math.min(w.at,at);return;}
    const who=tmName(t);l.push({t,keys:[key],at,title:who+' is asking',text:`${who} in ${ckName(t)} needs an answer from you.`,go:()=>{if(tiles.includes(t))jump(t);}});};
  /* askN, and a hook that came after the wait began: another question took the place of the first while it waited */
  for(const t of ckWaiting())if(own(t))add(t,'c:'+t.aid+':'+t.ag.since+':'+(t.ag.askN||0),t.ag.since);
  for(const t of tiles)if(t.state!=='dead'&&own(t)){
    if(t.kind!=='agent'&&t.aiSt==='waiting')add(t,'a:'+t.wid+':'+t.aiSince+':'+(t.aiTs>t.aiSince?t.aiTs:0),t.aiSince);
    if(t.tmWait)add(t,'w:'+t.wid+':'+t.tmWaitAt,t.tmWaitAt);}
  const team=(key,at,title,go)=>l.push({keys:['t:'+key],at,title:'Your team needs you',text:title,go:()=>{if(!teamOn())return;if(['min','fold'].includes(teamOn().mode))teamMode('open');go();}});
  if(three)team(TEAM.st+':'+three.at,three.at,three.title,()=>{const t=TEAM.t.manager;if(t)jump(t);else teamRaise();});
  if(TT){
    /* the calls keep the team's own order; a push and a silent agent have no time of their own */
    let at=0;const asks=TMR.asks(TT);
    for(const c of TMR.calls(TT)){const a=TT.agents.find(a=>a.id===c.agent);at=Math.max(at,asks.find(q=>q.id===c.id)?.at||a?.site?.at||+a?.looked||0);
      team(c.id,at,c.title,()=>{ttFront();ttKeys();});}}
  return l.sort((a,b)=>a.at-b.at);
}
/* the race's card says who waits. Called from ckRender, aiState, aiHook, ttPaint, teamPaint, and where a card of Nova's comes or
   goes in a window, so it is nothing without a race. On hold only the game hears it: it shows the card when the race comes back */
function drNeed(){
  if(!DR?.on)return;
  const l=drWaits();for(const k of DR.seen)if(!l.some(w=>w.keys.includes(k)))DR.seen.delete(k);
  const [w,...more]=l.filter(w=>w.keys.some(k=>!DR.seen.has(k))),n=more.length;DR.card=w||null;
  DR.race?.ask(w?{title:w.title,text:w.text,more:n?`${n} more ${n===1?'waits':'wait'} after this.`:''}:null);
}

/* the button, and the pill it is on an empty dock: its own words from the markup, others while a race is on hold */
const DR_BTN=$('#drift-btn'),DR_SAYS=[DR_BTN.dataset.tl,DR_BTN.querySelector('.dl').textContent,DR_BTN.querySelector('.dsub').textContent];
function drBtn(){
  const b=DR_BTN,[tip,line,sub]=DR.st==='hold'?['Back to the race','Back to the race','On hold']:DR_SAYS;
  b.classList.toggle('on',DR.on);b.setAttribute('aria-pressed',String(DR.on));
  b.dataset.tl=tip;hkHint(b);b.querySelector('.dl').textContent=line;b.querySelector('.dsub').textContent=sub;hubFitSoon();
}
DR_BTN.addEventListener('mousedown',e=>e.preventDefault());
DR_BTN.addEventListener('click',()=>drToggle());

