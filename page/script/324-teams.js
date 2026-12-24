/* ==================== a team: manager, builder and reviewer (round 89 C, E and F) ====================
   Three agent windows in one group on the board. The manager splits the user's goal into tasks; each goes to the
   builder, its result to the reviewer, the review back to the manager, until the manager says the goal is met. Their
   calls come through the agents' tool (part 136); here Helm passes the work on (TEAM.next holds what each is to get,
   teamGive hands it over once that member's call waits). One member works at a time (TEAM.turn). One team at a time.
   TEAM.st: run, paused, stuck (the same problem 3 times), limit (the rounds the user set are over), met, stopped.
   TEAM.mode: open, fold (only its bar), fill (the whole board) or min (one button in the bar of windows). */
let TEAM=null;
const TM_ROLE={manager:['Manager','Plans the tasks and decides what happens next'],builder:['Builder','Writes the code and runs the tests'],reviewer:['Reviewer','Checks finished work, cannot change files']};
const TM_KEYS=Object.keys(TM_ROLE),TM_BAR=74,TM_PAD=8,TM_STUCK=3;
const teamOver=()=>!TEAM||TEAM.st==='met'||TEAM.st==='stopped';
/* who was picked last, by role */
const TEAM_KEY='canvas-terminal-team';

/* ---- the setup ---- */
function teamSheet(cwd,goal='',then){
  if(TEAM){toast('One team at a time. Close the open team first.');teamMode('open');return;}
  const on=aiOn();if(!on.length){toast('No agent is on. Turn one on in Settings > Agents.');return;}
  closePrefs(true);closeShip(true);ckPanel(false,true);closeMenu(true);dialogOpen=true;
  const last=store.get(TEAM_KEY)||{},who={},ids=on.map(a=>a.id);let rounds=[0,3,5,10].includes(last.rounds)?last.rounds:0;
  TM_KEYS.forEach((k,i)=>who[k]=ids.includes(last[k])?last[k]:ids[i%ids.length]);
  const scrim=document.createElement('div');scrim.className='peek-scrim dlg-scrim';
  const d=document.createElement('div');d.className='dlg tm-sheet';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-label','Start a team');
  const seg=(k,list,v)=>`<div class="tm-seg" role="group" aria-label="${k}">${list.map(([id,h])=>`<button data-k="${k}" data-v="${id}" aria-pressed="${String(id)===String(v)}">${h}</button>`).join('')}</div>`;
  d.innerHTML=`<h3>Start a team</h3><p>Say what must be true when it is done. The manager works towards that.</p><textarea aria-label="Goal" rows="3" spellcheck="true" placeholder="For example: limit login to 5 tries a minute. It must survive a restart, and all tests must pass."></textarea>`
    +TM_KEYS.map(k=>`<div class="tm-ln"><div><b>${TM_ROLE[k][0]}</b><small>${TM_ROLE[k][1]}</small></div>${seg(k,on.map(a=>[a.id,aiMark(a)+a.s]),who[k])}</div>`).join('')
    +`<div class="tm-ln"><div><b>Rounds</b><small data-rn></small></div>${seg('rounds',[[0,'Until done'],[3,'3'],[5,'5'],[10,'10']],rounds)}</div><small class="tm-n">Helm asks you when the same problem comes back ${TM_STUCK} times. Nothing is committed.</small><div class="acts"><button class="btn ghosty" data-a="no">Cancel</button><button class="btn" data-a="go"></button></div>`;
  const ta=d.querySelector('textarea'),go=d.querySelector('[data-a=go]'),rn=()=>d.querySelector('[data-rn]').textContent=rounds?'Asks you after this many, even if there is more to fix':'Goes on until the manager says the goal is met';
  ta.value=goal;go.textContent='Start in '+baseName(cwd);rn();const ok=()=>go.disabled=!ta.value.trim();ok();ta.oninput=ok;
  const done=()=>{dialogOpen=false;document.removeEventListener('keydown',key,true);for(const e of [scrim,d])e.classList.remove('on');setTimeout(()=>{scrim.remove();d.remove();},220);};
  /* keys: app.dialog */
  const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done();}
    else if(e.key==='Tab'){const f=[...d.querySelectorAll('button:not(:disabled),textarea')],i=f.indexOf(document.activeElement);e.preventDefault();f[(i+(e.shiftKey?-1:1)+f.length)%f.length].focus();}};
  d.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
    if(b.dataset.k){if(b.dataset.k==='rounds')rounds=+b.dataset.v;else who[b.dataset.k]=b.dataset.v;for(const x of b.parentNode.children)x.setAttribute('aria-pressed',String(x===b));rn();}
    else if(b.dataset.a==='no')done();
    else if(b.dataset.a==='go'&&(e.isTrusted||!IN_TAURI)){const g=ta.value.trim();if(!g)return;store.set(TEAM_KEY,{...who,rounds});done();then?.();teamStart(cwd,g,who,rounds);}});
  scrim.onclick=done;surface.append(scrim,d);requestAnimationFrame(()=>{scrim.classList.add('on');d.classList.add('on');(goal?go:ta).focus({preventScroll:true});});
  document.addEventListener('keydown',key,true);}

/* ---- the work ---- */
async function teamStart(cwd,goal,who,max){
  if(TEAM)return null;
  const T=TEAM={cwd,goal,who,max,st:'run',mode:'open',t:{},next:{},turn:'manager',rd:0,done:0,total:0,msg:null,task:null,quiet:0,rect:null,el:null,sig:''};
  T.next.manager='The goal, from the user:\n\n'+goal;
  teamFrame();
  for(const k of TM_KEYS){
    const t=await aiOpen(who[k],cwd,{role:k}).catch(()=>null);
    if(TEAM!==T){if(t)closeTile(t);return null;}
    if(!t){toast(aiOf(who[k]).n+' could not be started, so the team did not start.',5000);teamClose();return null;}
    T.t[k]=t;t.tm=k;t.el.classList.add('tm');tmBadge(t,TM_ROLE[k][0]);teamFit();}
  log.info('agents','team started',{manager:who.manager,builder:who.builder,reviewer:who.reviewer,rounds:max});
  T.timer=setInterval(teamTick,1000);layRefitSoon();teamRaise();teamPaint();if(!IN_TAURI)teamDemo(T);return T;}
/* hands a member its work, if its call waits and the team goes on */
function teamGive(k){
  const T=TEAM,t=T?.t[k];if(!t?.tmHold||T.st!=='run'||T.next[k]==null)return;
  const x=T.next[k];T.next[k]=null;T.turn=k;T.quiet=0;tmSay(t,x);teamPaint();}
/* work for k: whose turn it is, and the line on the bar */
function teamPass(from,k,text,line){const T=TEAM;T.next[from]=null;T.next[k]=text;T.turn=k;T.quiet=0;T.msg={from,to:k,line};teamGive(k);teamPaint();}
function tmMember(t,tool,x){
  const T=TEAM,k=t.tm;if(!T||T.t[k]!==t||teamOver()){tmSay(t,'The team is done. Stop here.');return;}
  if(tool==='get_work'){teamGive(k);teamPaint();return;}
  const n=v=>clamp(0,v|0,999),text=v=>String(v||'').trim();
  if(tool==='give_task'&&k==='manager'){
    if(!text(x.task)){tmSay(t,'The task is empty.',true);return;}
    T.next.manager=null;T.done=n(x.tasks_done);T.total=Math.max(n(x.tasks_total),T.done);T.task={title:text(x.title).slice(0,120)||'Next task',task:text(x.task)};
    const go=()=>{T.rd++;teamPass('manager','builder',T.task.title+'\n\n'+T.task.task,T.task.title);};
    if(n(x.same_problem)>=TM_STUCK)teamAsk('stuck',go);else if(T.max&&T.rd>=T.max)teamAsk('limit',()=>{T.max=0;go();});else go();
    return;}
  if(tool==='goal_met'&&k==='manager'){
    T.st='met';T.sum=text(x.summary);T.done=T.total;T.msg={from:'manager',line:T.sum||'The goal is met'};
    tmSay(t,'The user sees your summary. Stop here.');teamEnd('The goal is met. Stop here.');log.info('agents','team goal met',{rounds:T.rd});
    teamPaint();tmNote(t,'the team reached its goal');return;}
  if(tool==='finish_work'&&k==='builder'&&T.task){
    T.report=text(x.result);
    teamPass('builder','reviewer',`Check this task.\n\nThe user's goal:\n${T.goal}\n\nThe task:\n${T.task.title}\n${T.task.task}\n\nWhat the builder says it did:\n${T.report}`,'Ready for review: '+T.task.title);return;}
  if(tool==='finish_work'&&k==='reviewer'&&T.report!=null){
    const p=n(x.problems),r=T.report;T.report=null;
    teamPass('reviewer','manager',`The builder's report:\n${r}\n\nThe review (${p} ${p===1?'problem':'problems'}):\n${text(x.result)}`,p?p+(p===1?' problem':' problems')+' in '+T.task.title:'Nothing to fix in '+T.task.title);return;}
  tmSay(t,'It is not your turn for that. Call get_work.',true);}
/* the team waits for the user: what Continue does */
function teamAsk(st,go){TEAM.st=st;TEAM.go=go;teamPaint();tmNote(TEAM.t.manager,'the team needs you');}
function teamPause(){if(TEAM?.st==='run'){TEAM.st='paused';log.info('agents','team paused');teamPaint();}}
function teamGo(){
  const T=TEAM;if(!T)return;const go=T.go;T.go=null;
  if(T.st!=='run'){if(teamOver())return;T.st='run';log.info('agents','team goes on');go?.();teamGive(T.turn);teamPaint();return;}
  /* the member whose turn it is stopped before it finished: told to go on, in its own window, by the user's click */
  if(teamNeeds()==='quiet'){T.quiet=0;const t=T.t[T.turn];t.sess?.write('Go on with your work, then call the helm tool again.');setTimeout(()=>t.sess?.write('\r'),120);teamPaint();}}
function teamEnd(word){for(const k of TM_KEYS){const t=TEAM.t[k];if(t?.tmHold)tmSay(t,word);TEAM.next[k]=null;}clearInterval(TEAM.timer);}
/* Stop: the one at work is interrupted (Esc), the others are told */
function teamStop(){
  const T=TEAM;if(!T||teamOver())return;const t=T.t[T.turn],busy=t&&!t.tmHold&&tmLive(t);
  T.st='stopped';T.msg=null;teamEnd('The user stopped the team. Stop here.');if(busy)t.sess?.write('\x1b');log.info('agents','team stopped',{rounds:T.rd});teamPaint();}
/* what the member at work needs from the user: ask (its own question), look (it never called: a sign-in or another
   screen of its own is up, so nothing is typed into it), quiet (it stopped before it finished) or '' */
function teamNeeds(){
  const T=TEAM;if(!T||T.st!=='run')return '';const t=T.t[T.turn];if(!t)return '';
  if(t.ag?.st==='waiting'||t.aiSt==='waiting')return 'ask';
  return T.quiet<(t.ai==='open'?90:15)?'':t.tmMet?'quiet':'look';}
/* once a second while a team works: a member at rest that holds no call has stopped (a usage limit, Esc, an error). A
   call that waits is not a stop: Claude shows its turn as done while a long call goes on behind it */
function teamTick(){
  const T=TEAM;if(!T||T.st!=='run')return;const t=T.t[T.turn];
  const rest=t&&!t.tmHold&&t.state!=='busy'&&!(t.kind==='agent'&&t.ag?.st==='working')&&t.aiSt!=='working';
  T.quiet=rest?T.quiet+1:0;teamPaint();}
function tmMemberOff(){teamPaint();}
function tmMemberGone(t){
  const T=TEAM,k=t.tm;t.tm=null;t.el.classList.remove('tm','tm-act','tm-rest','tm-need');if(!T||T.t[k]!==t)return;
  delete T.t[k];if(!teamOver()){T.st='stopped';teamEnd('The team was stopped. Stop here.');}teamUngroup();}
/* the group goes, its windows stay on the board as ordinary ones */
function teamUngroup(){
  const T=TEAM;if(!T)return;clearInterval(T.timer);if(T.mode!=='open')teamMode('open');TEAM=null;T.el?.remove();
  for(const t of Object.values(T.t)){t.tm=null;t.el.classList.remove('tm','tm-act','tm-rest','tm-need');}
  renderStrip();drawLinks();layRefitSoon();}
function teamClose(){
  const T=TEAM;if(!T)return;if(!teamOver()){T.st='stopped';teamEnd('The user closed the team. Stop here.');}
  const ts=Object.values(T.t);teamUngroup();for(const t of ts)closeTile(t);}
async function teamAskClose(){
  if(!TEAM)return;const T=TEAM;
  if(!teamOver()){const r=await askChoice('Close the team?',TM_ROLE[T.turn][0]+' is still at work. This closes all three windows. Files already changed stay as they are.',[['cancel','Keep it'],['close','Close team',true]]);if(r!=='close'||TEAM!==T)return;}
  teamClose();}
/* one member's window: the team cannot go on without it */
async function teamCloseOne(t){
  const T=TEAM;if(!T)return;
  if(!teamOver()){const r=await askChoice('Close the '+TM_ROLE[t.tm][0].toLowerCase()+'?','The team stops. The other two windows stay open.',[['cancel','Keep it'],['close','Close and stop',true]]);if(r!=='close'||TEAM!==T)return;teamStop();}
  closeTile(t);}

/* ---- the group on the board ---- */
function teamFrame(){
  const T=TEAM,el=T.el=document.createElement('section');el.className='tmg';el.setAttribute('aria-label','Team in '+baseName(T.cwd));
  el.innerHTML='<svg class="tm-wire" aria-hidden="true">'+TM_KEYS.map(k=>`<path data-l="${k}"/>`).join('')+`</svg><div class="tm-bar"><div class="lights"><button class="l-close" data-g="close" aria-label="Close the team" data-tip="Close the team">×</button><button class="l-min" data-g="min" aria-label="Minimize the team" data-tip="Minimize the team">−</button><button class="l-max" data-g="fill" aria-label="Fill the board with the team" data-tip="Fill the board with the team, again to restore">+</button></div><div class="tm-who">${TM_KEYS.map(k=>`<button data-g="show" data-k="${k}" style="--c:${aiOf(T.who[k]).c}">${aiSvg(aiOf(T.who[k]))}<span>${TM_ROLE[k][0]}</span></button>`).join('')}</div><span class="tm-num"></span><div class="tm-acts"></div></div><p class="tm-now" role="status"></p><i class="tm-grip" aria-hidden="true"></i>`;
  el.addEventListener('click',e=>{const b=e.target.closest('[data-g]');if(!b)return;const g=b.dataset.g;
    if(g==='close')teamAskClose();else if(g==='min')teamMode('min');else if(g==='fill')teamMode(T.mode==='fill'?'open':'fill');else if(g==='fold')teamMode(T.mode==='fold'?'open':'fold');
    else if(g==='show'){const t=T.t[b.dataset.k];if(t)jump(t);}
    else if(g==='pause')teamPause();else if(g==='go'){if(e.isTrusted||!IN_TAURI)teamGo();}else if(g==='stop')teamStop();
    else if(g==='diff')openShip(T.cwd);
    else if(g==='ans'&&(e.isTrusted||!IN_TAURI)){const t=T.t[T.turn];ckTryAnswer(t,b.dataset.q,{opt:b.dataset.o});}});
  el.addEventListener('pointerdown',()=>teamRaise(),true);
  /* moved by its bar, or by the bar of any of its windows (part 260); sized by its corner */
  el.querySelector('.tm-bar').addEventListener('pointerdown',e=>{if(!e.target.closest('button'))teamDrag(e);});
  el.querySelector('.tm-bar').addEventListener('dblclick',e=>{if(!e.target.closest('button'))teamMode(T.mode==='fill'?'open':'fill');});
  el.querySelector('.tm-grip').addEventListener('pointerdown',e=>teamDrag(e,true));
  board.appendChild(el);
  const W=board.clientWidth,H=boardH(),free=!tiles.some(t=>!t.mz&&!t.tm&&t.kind!=='watch'),w=free?W-24:Math.round(clamp(Math.min(760,W-24),W*.68,W-24)),h=H-24;
  T.rect={x:Math.round((W-w)/2),y:12,w,h};}
function teamDrag(e,size){
  const T=TEAM;if(!T||e.button||T.mode==='fill')return;e.preventDefault();
  const on=e.currentTarget,x0=e.clientX,y0=e.clientY,r0={...teamRect()};let go=false;try{on.setPointerCapture(e.pointerId);}catch{}
  const mv=ev=>{const dx=ev.clientX-x0,dy=ev.clientY-y0;if(!go&&Math.hypot(dx,dy)<4)return;
    if(!go){go=true;layEnd();T.rect={...r0,h:T.mode==='fold'?T.rect.h:r0.h};}
    const W=board.clientWidth,H=boardH();
    if(size){T.rect.w=clamp(640,r0.w+dx,W-r0.x);T.rect.h=clamp(420,r0.h+dy,H-r0.y);}
    else{T.rect.x=clamp(0,r0.x+dx,Math.max(0,W-r0.w));T.rect.y=clamp(0,r0.y+dy,Math.max(0,H-(T.mode==='fold'?TM_BAR:r0.h)));}
    teamFit();};
  const up=()=>{on.removeEventListener('pointermove',mv);on.removeEventListener('pointerup',up);on.removeEventListener('pointercancel',up);};
  on.addEventListener('pointermove',mv);on.addEventListener('pointerup',up);on.addEventListener('pointercancel',up);}
/* where the group is now: the whole board, a layout's place for it, or its own */
function teamRect(){
  const T=TEAM,W=board.clientWidth,H=boardH();
  if(T.mode==='fill')return{x:8,y:8,w:W-16,h:H-16};
  const r=LAY.mode&&T.lay||T.rect;return T.mode==='fold'?{...r,h:TM_BAR}:r;}
/* the layout ended: the team stays where it is */
function teamStay(){const T=TEAM;if(T?.lay){T.rect=T.lay;T.lay=null;}}
/* a layout makes room for the team (arrange, part 320): it takes the left two thirds, or a row while folded, and what is
   left is given back. n: how many other windows the layout holds */
function teamRoom(a,n){
  const T=TEAM;if(!T||T.mode==='min'||T.mode==='fill')return a;const g=10;
  if(T.mode==='fold'){T.lay={x:a.x,y:a.y,w:a.w,h:a.h};teamFit();return{x:a.x,y:a.y+TM_BAR+g,w:a.w,h:Math.max(170,a.h-TM_BAR-g)};}
  const w=n?Math.round(Math.max(Math.min(640,a.w-310),a.w*.68)):a.w;T.lay={x:a.x,y:a.y,w,h:a.h};teamFit();
  return{x:a.x+w+g,y:a.y,w:Math.max(300,a.w-w-g),h:a.h};}
/* the frame, the three windows in it, and the lines between them */
function teamFit(){
  const T=TEAM;if(!T?.el)return;const r=teamRect(),el=T.el,wide=r.w>=1050,shut=T.mode==='fold'||T.mode==='min';
  el.hidden=T.mode==='min';el.className='tmg '+T.mode+(wide?' wide':'');
  el.style.transform=`translate(${r.x}px,${r.y}px)`;el.style.width=r.w+'px';el.style.height=r.h+'px';
  if(shut){drawLinks();return;}
  const P=TM_PAD,gx=wide?Math.min(230,Math.round(r.w*.17)):26,gy=wide?64:26,iw=r.w-2*P,ih=r.h-TM_BAR-P,lw=Math.round((iw-gx)*.47),rw=iw-gx-lw,bh=Math.round((ih-gy)*.56);
  const box={manager:[P,TM_BAR,lw,ih],builder:[P+lw+gx,TM_BAR,rw,bh],reviewer:[P+lw+gx,TM_BAR+bh+gy,rw,ih-gy-bh]};
  for(const k of TM_KEYS){const t=T.t[k];if(!t||t.saved)continue;const [x,y,w,h]=box[k],big=t.w!==w||t.h!==h;
    t.stop.forEach(s=>s());t.stop=[];Object.assign(t,{x:r.x+x,y:r.y+y,w,h});
    if(big){t.el.style.width=w+'px';t.el.style.height=h+'px';}place(t);if(big)t.onFit();}
  const x1=P+lw,x2=x1+gx,yb=TM_BAR+Math.round(bh*.45),yr=TM_BAR+bh+gy+Math.round((ih-gy-bh)*.6),xm=x2+Math.round(rw/2);
  const d={manager:`M${x1},${yb}H${x2}`,builder:`M${xm},${TM_BAR+bh}V${TM_BAR+bh+gy}`,reviewer:`M${x2},${yr}H${x1}`};
  for(const p of el.querySelectorAll('.tm-wire path'))p.setAttribute('d',d[p.dataset.l]);
  /* the message sits on its line when there is room, else on the bar */
  el.style.setProperty('--mw',Math.min(230,gx-14)+'px');T.at={manager:[x1+gx/2,yb-54],builder:[xm,TM_BAR+bh+gy/2],reviewer:[x1+gx/2,yr-54]};teamCard();drawLinks();}
function teamCard(){
  const T=TEAM,m=T.msg,on=T.mode!=='fold'&&T.mode!=='min'&&T.el.classList.contains('wide')&&m?.to;let c=T.el.querySelector('.tm-msg');
  if(!on){c?.remove();return;}
  if(!c){c=document.createElement('div');c.className='tm-msg';c.innerHTML='<b></b><p></p>';T.el.appendChild(c);}
  const [x,y]=T.at[m.from],b=TM_ROLE[m.from][0]+' to '+TM_ROLE[m.to][0].toLowerCase();c.style.setProperty('--c',aiOf(T.who[m.from]).c);
  if(c.firstChild.textContent!==b)c.firstChild.textContent=b;if(c.lastChild.textContent!==m.line)c.lastChild.textContent=m.line;
  c.classList.toggle('low',m.from==='builder');c.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-50%)`;}
/* the frame under its windows, all above the rest */
function teamRaise(){
  const T=TEAM;if(!T?.el)return;const ts=Object.values(T.t).sort((a,b)=>(+a.el.style.zIndex||0)-(+b.el.style.zIndex||0));
  if(ts.length&&+T.el.style.zIndex===z-ts.length&&ts.every(t=>+t.el.style.zIndex>+T.el.style.zIndex))return;
  T.el.style.zIndex=++z;for(const t of ts)t.el.style.zIndex=++z;}
function teamMode(m){
  const T=TEAM;if(!T||T.mode===m)return;const was=T.mode;T.mode=m;
  const ts=Object.values(T.t),hide=m==='min'||m==='fold';
  /* filled: the other windows wait in the bar, and come back with it */
  if(m==='fill'){T.down=tiles.filter(t=>!t.tm&&!t.mz&&canMin(t));T.down.forEach(t=>minimize(t));}
  else if(was==='fill'){for(const t of T.down||[])if(tiles.includes(t))restore(t);T.down=null;}
  for(const t of ts){t.saved=null;if(hide)minimize(t,true);else if(t.mz)restore(t,true);}
  teamFit();teamPaint();renderStrip();if(!hide)teamRaise();layRefitSoon();log.debug('agents','team view',{mode:m});}
/* words and colors, only what changed. The member at work stands out; the other two rest */
function teamPaint(){
  const T=TEAM;if(!T?.el)return;const need=teamNeeds(),over=teamOver(),wait=need||T.st==='stuck'||T.st==='limit',t=T.t[T.turn],name=TM_ROLE[T.turn][0];
  const ask=need==='ask'&&t.ag?.ask?.menu?t.ag.ask:null;
  const now=T.st==='met'?'Goal reached. '+(T.sum||''):T.st==='stopped'?'Stopped. Files already changed stay as they are.':T.st==='paused'?(t?.tmHold?'Paused.':'Paused. '+name+' finishes what it does now.')
    :T.st==='stuck'?`The same problem came back ${TM_STUCK} times. Continue, or stop and look.`:T.st==='limit'?T.max+' rounds are over and there is more to do. Continue until done?'
    :need==='ask'?name+' asks you something. Only you can answer it.':need==='look'?name+' has not started yet. Look at its window: it may ask you something.':need==='quiet'?name+' stopped before it finished.':T.msg?.to?TM_ROLE[T.msg.from][0]+' to '+TM_ROLE[T.msg.to][0].toLowerCase()+': '+T.msg.line:'The manager reads the project and plans.';
  const num=(T.total?`${T.done} of ${T.total} tasks`:'')+(T.rd?(T.total?', ':'')+'round '+T.rd+(T.max?' of '+T.max:''):'');
  const sig=[T.st,T.mode,T.turn,need,now,num,ask&&t.ag.askKey].join('|');if(sig===T.sig)return;T.sig=sig;
  const q=s=>T.el.querySelector(s);q('.tm-now').textContent=now;q('.tm-num').textContent=num;
  T.el.classList.toggle('need',!!wait);T.el.classList.toggle('met',T.st==='met');
  const b=(g,l,c='')=>`<button class="mini ${c}" data-g="${g}">${l}</button>`;
  q('.tm-acts').innerHTML=(ask&&T.mode==='fold'?ask.opts.slice(0,3).map(o=>`<button class="mini" data-g="ans" data-q="${esc(t.ag.askKey)}" data-o="${esc(String(o.k))}">${esc(o.t||o.label||String(o.k))}</button>`).join(''):'')
    +(over?b('diff','See changes'):(T.st==='run'&&need!=='quiet'?b('pause','Pause'):b('go','Continue','pri'))+b('stop','Stop'))+b('fold',T.mode==='fold'?'Open':'Fold');
  for(const k of TM_KEYS){const w=T.t[k],act=!over&&k===T.turn;q(`.tm-who [data-k=${k}]`).classList.toggle('on',act);
    if(w){w.el.classList.toggle('tm-act',act);w.el.classList.toggle('tm-need',act&&need!=='');w.el.classList.toggle('tm-rest',!act&&!over);}
    const p=q(`.tm-wire [data-l=${k}]`);p.classList.toggle('on',!over&&T.msg?.from===k&&!!T.msg.to&&T.st==='run');p.style.stroke=aiOf(T.who[k]).c;}
  teamCard();const sb=strip.querySelector('.tm-sb');if(sb)sb.lastChild.textContent=teamShort();sb?.classList.toggle('waiting',!!wait);}
const teamShort=()=>'Team: '+(TEAM.st==='met'?'goal reached':TEAM.st==='stopped'?'stopped':TEAM.el.classList.contains('need')?'needs you':TEAM.st==='paused'?'paused':TM_ROLE[TEAM.turn][0].toLowerCase()+' at work');
/* its button in the bar of windows, in place of its three windows' */
function teamStrip(box){
  if(!TEAM)return;const b=document.createElement('button');b.className='tm-sb'+(TEAM.mode==='min'?' mz':'')+(TEAM.el.classList.contains('need')?' waiting':'');b.style.setProperty('--c',aiOf(TEAM.who[TEAM.turn]).c);
  b.innerHTML='<span class="g">⇄</span><span></span>';b.lastChild.textContent=teamShort();b.dataset.tip='The team';b.onclick=()=>{if(TEAM.mode==='min')teamMode('open');teamRaise();};box.prepend(b);}
/* the demo: a made-up run of the whole loop */
function teamDemo(T){
  const say=(k,s)=>T.t[k]?.term?.write('\r\n'+s+'\r\n'),call=(k,tool,x)=>{T.t[k].tmHold={n:0,tool};tmMember(T.t[k],tool,x);};
  const task=(title,done,same=0)=>['manager','give_task',{title,task:title,tasks_done:done,tasks_total:2,same_problem:same}];
  const steps=[task('Limit login to 5 tries a minute',0),['builder','finish_work',{result:'Done, 18 tests pass'}],['reviewer','finish_work',{result:'The limit resets on a restart',problems:1}],
    task('Keep the count in the database',0),['builder','finish_work',{result:'Done'}],['reviewer','finish_work',{result:'Good',problems:0}],
    task('Test a blocked address',1),['builder','finish_work',{result:'19 tests pass'}],['reviewer','finish_work',{result:'Good',problems:0}],['manager','goal_met',{summary:'Login stops after 5 tries a minute, also after a restart. 19 tests pass.'}]];
  let i=0;const step=()=>{if(TEAM!==T||teamOver())return;if(T.st==='run'){const [k,tool,x]=steps[i++];say(k,'  '+(x.title||x.result||x.summary));call(k,tool,x);if(i>=steps.length)return;}T.dt=setTimeout(step,TEAM_DEMO_MS);};
  T.dt=setTimeout(step,TEAM_DEMO_MS);}
let TEAM_DEMO_MS=3200;
