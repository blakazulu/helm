/* ==================== Nova AI's thinking pill (round 79 C, mockups/round79/c-step-line.html; the user, 2026-12-16) ====================
   While Nova AI thinks or one of her tools runs (the states 'thinking' and 'working', which Rust sets: thinking half a second after
   your words stop, working while a call runs), a glass pill above her ball says the step: "Thinking", then the tool's fixed words
   (NTK_STEPS, NTK_MAP_STEPS, NTK_CARDS; never her words or yours), with the seconds from NTK_SEC on. With no ball drawn (Nova AI
   hidden) it sits with the captions under NOVA AI (NOVA.capDock) and her ring button (novaRingEl: the dock's Nova AI, else NOVA AI)
   gets a small spinner. It goes on her voice, listening, rest or the talk's end. Text and place change only on a state, a step
   or a move (novaCapFit); the seconds once a second while it shows. Nothing is logged. */
const NTK_SEC=8;
const NTK_STEPS={nova_action:'Working in Nova',use_app:'Working in Nova',see_app:'Looking at Nova',list_windows:'Looking at the windows',
  list_projects:'Looking at your projects',recent_sessions:'Looking at recent sessions',open_claude:'Opening Claude',resume_claude:'Opening the session',
  open_terminal:'Opening a terminal',send_to_claude:'Sending it to Claude',claude_status:'Checking Claude',search_files:'Searching your files',
  open_file:'Opening the file',project_status:'Checking the project',files:'Working on the files',close_panel:'Closing it',
  nova_usage:"Checking today's use",ship:'Getting it ready to ship',scripts:'Running the script',media:'Controlling the media',end_conversation:'Saying goodbye',
  recall:'Checking my notes',remember:'Saving a note',forget:'Removing a note'};
/* nova_tool's tools, by args.tool */
const NTK_MAP_STEPS={web_search:'Searching the web',claude_usage:"Checking Claude's limits",codex_usage:"Checking Codex's limits",codex_model:"Setting Codex's model",claude_model:"Switching Claude's model",team:'Working with the team',browser:'Opening the browser',appearance:"Changing Nova's look"};
/* show's cards, by kind (answer and news are the Web card) */
const NTK_CARDS={pad:'To-dos card',time:'Time card',web:'Web card',digest:'Digest',error:'error card',claude:'What Claude did',plan:'plan',command:'command card',task:'task card'};
/* a var: novaSetState and novaCapFit (earlier parts) may run before this part did; they then find no NTK and do nothing */
var NTK={el:null,tx:null,sec:null,on:false,step:'',t0:0,iv:0,wh:null,pos:'',ring:null};

/* the words for a call: fixed text only */
function ntkWords(name,args){
  const a=args&&typeof args==='object'&&!Array.isArray(args)?args:{};
  if(name==='show'){const k=nsKindOf(novaStr(a.kind));return 'Opening the '+(Object.hasOwn(NTK_CARDS,k)?NTK_CARDS[k]:'card');}
  if(name==='nova_tool'){const t=novaStr(a.tool);return Object.hasOwn(NTK_MAP_STEPS,t)?NTK_MAP_STEPS[t]:'Working on it';}
  return Object.hasOwn(NTK_STEPS,name)?NTK_STEPS[name]:'Working on it';
}
function ntkMount(){
  if(NTK.el)return;
  const el=document.createElement('div');el.className='nova-think';el.setAttribute('aria-hidden','true');
  el.innerHTML='<i class="sn"></i><span class="tx"></span><span class="sec"></span>';
  Object.assign(NTK,{el,tx:el.querySelector('.tx'),sec:el.querySelector('.sec')});
}
/* Nova AI's state changed (novaSetState, the demo's script) */
function ntkState(s){
  if(!NTK)return;
  const on=(s==='thinking'||s==='working')&&(NOVA.live||!!NOVA.demo);
  /* a step is the working stretch's; thinking again (the call answered) says Thinking */
  if(s==='thinking'||!on)NTK.step='';
  if(on&&!NTK.on){
    ntkMount();NTK.on=true;NTK.t0=performance.now();NTK.sec.textContent='';
    clearInterval(NTK.iv);NTK.iv=setInterval(ntkTick,1000);
    ntkText(s==='working'?NTK.step||'Working on it':'Thinking');ntkHome();
    void NTK.el.offsetWidth;NTK.el.classList.add('on');
  }else if(!on&&NTK.on){
    NTK.on=false;clearInterval(NTK.iv);NTK.iv=0;NTK.el.classList.remove('on','work');ntkRing();
  }else if(on)ntkText(s==='working'?NTK.step||'Working on it':'Thinking');
  if(NTK.on)NTK.el.classList.toggle('work',s==='working');
}
/* a call starts (novaToolCall, the demo's script): its words, shown at once while the pill is up */
function ntkStep(name,args){
  if(!NTK)return;
  NTK.step=ntkWords(name,args);
  if(NTK.on){ntkText(NTK.step);NTK.el.classList.add('work');}
}
function ntkText(t){
  if(NTK.tx.textContent===t)return;
  NTK.tx.textContent=t;NTK.tx.classList.remove('sw');void NTK.tx.offsetWidth;NTK.tx.classList.add('sw');
  NTK.wh=null;ntkFit();
}
function ntkTick(){
  if(!NTK.on)return;
  const s=(performance.now()-NTK.t0)/1000,t=s>=NTK_SEC?Math.floor(s)+' s':'';
  if(NTK.sec.textContent!==t){NTK.sec.textContent=t;NTK.wh=null;ntkFit();}
}
/* its place: above the ball while Nova AI shows, else with the captions under NOVA AI (from novaCapHome) */
function ntkHome(){
  if(!NTK?.el||!NOVA.el)return;
  const home=novaVisible()?NOVA.el:NOVA.capDock;
  if(NTK.el.parentNode!==home){
    if(home===NOVA.capDock)home.prepend(NTK.el);else home.appendChild(NTK.el);
    NTK.el.style.left=NTK.el.style.top='';NTK.pos='';NTK.wh=null;
  }
  ntkFit();ntkRing();
}
/* above the ball, inside the board (sideways shifted in, never over the board's top); from novaCapFit on every move */
function ntkFit(){
  if(!NTK)return;
  const el=NTK.el;if(!NTK.on||!el||!NOVA.el||el.parentNode!==NOVA.el)return;
  if(!NTK.wh)NTK.wh={w:el.offsetWidth,h:el.offsetHeight};
  const S=NOVA.cur||NOVA.size,W=board.clientWidth,e=novaEdge(),{w,h}=NTK.wh;
  if(!S||!W)return;
  const gap=Math.round(8*(SET.size||13)/13);
  let top=NOVA.y-S*.34-gap-h;
  /* captions showing over the ball (no room under her): the pill goes above them */
  const c=NOVA.cap;
  if(c?.parentNode===NOVA.el&&c.classList.contains('on')&&NOVA.capPos&&NOVA.capWH){
    const ct=NOVA.y-S/2+parseFloat(NOVA.capPos.split('|')[1]);
    if(ct<NOVA.y)top=Math.min(top,ct-gap-h);
  }
  top=Math.max(e,top);
  const cx=W<w+2*e?W/2:clamp(e+w/2,NOVA.x,W-e-w/2);
  const pos=(cx-NOVA.x+S/2).toFixed(1)+'px|'+(top-NOVA.y+S/2).toFixed(1)+'px';
  if(pos===NTK.pos)return;NTK.pos=pos;
  const [l,t]=pos.split('|');el.style.left=l;el.style.top=t;
}
/* the spinner on her button while the pill is under NOVA AI (no ball drawn) */
function ntkRing(){
  const want=NTK.on&&NTK.el?.parentNode===NOVA.capDock?novaRingEl():null;
  if(NTK.ring&&NTK.ring!==want)NTK.ring.classList.remove('nova-thinking');
  if(want)want.classList.add('nova-thinking');
  NTK.ring=want;
}
