/* ==================== the goal is met: what is next? ====================
   Round 96 B (mockups/round96/b-result-and-next.html): over the group of a team with several builders whose goal is met lies a
   popup with what was done, a field for the next goal, and Close, Stay and Send. Stay puts it away, and "What is next?" in the
   bar of the group brings it back with what was typed. Its words are TMR's (goalMet, unasking), a push is asked by the same code as in the
   team of three (teamShipSay) and answered by the same handler as the bar (ttClick), and Send is ttNextGoal. It is an element of the board, since the
   team's windows lie over the group's frame. It brings nothing to the front and never takes the keyboard by itself. A push, a next
   goal and the end of the team are one click here (with text in the field Close asks first, ttTyped), so a click counts only when it is the user's, and aimed at what shows now
   (ttPopTakes); Nova AI presses and types nothing in it (NOVA_PRESS_NEVER). On TT, for the view only: pop, the element, which keeps the
   field with its text; popAt (ms), when it came, moved or changed; popOff, the user chose Stay. On the element: _at, _told, _ship,
   what is drawn; _own, Claude Code's own permission mode, null until Nova knows it */
const ttPopTakes=e=>e.isTrusted===true&&!(e.detail>1)&&!e.repeat&&Date.now()-TT.popAt>=TT_TWICE;
const ttPopOn=T=>!!T?.pop?.classList.contains('on');
const ttPopSet=(e,x)=>{if(e.textContent!==x)e.textContent=x;e.hidden=!x;};

function ttPopMake(T){
  const el=T.pop=document.createElement('section');el.className='tt-pop new';el.hidden=el.inert=true;el.setAttribute('role','dialog');el.setAttribute('aria-label','The goal is met');
  el.innerHTML='<div class="tt-dim"></div><div class="tt-card"><div class="tt-told" tabindex="0"><div class="tt-ph"><svg class="tt-ring" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"></circle><path d="M16 27l7 7 13-15"></path></svg><div><h3>The goal is met</h3><p class="tt-sum" dir="auto"></p></div></div>'
    +'<div class="tt-cols"><div class="tt-put"></div><div class="tt-rest"></div></div><div class="tt-ship" hidden></div></div>'
    +'<div class="tt-next"><label>What is next?<textarea rows="2" dir="auto" spellcheck="true" placeholder="Give the team more to do, for example: add a search to the notes"></textarea></label><p class="tt-free" id="tt-free" hidden></p>'
    +'<div class="tt-pb"><button class="mini" data-g="close">Close the team</button><span></span><button class="mini" data-g="stay">Stay, I will say later</button><button class="mini pri" data-g="nextsend" aria-describedby="tt-free">Send to the team</button></div></div></div>';
  el.addEventListener('click',ttClick);el.addEventListener('pointerdown',()=>teamRaise(),true);
  const f=el.querySelector('textarea');f.addEventListener('input',()=>ttPopCan(T));
  /* a key that is held down acts once, and writes in the field only what began there */
  let own=false;el.addEventListener('keydown',e=>{if(e.key!=='Enter')return;if(!e.repeat)own=e.target===f;else if(!own||e.target!==f)e.preventDefault();});
  board.appendChild(el);ttPopOwn(T);T.el.querySelector('.tt-say').textContent='The goal is met.';}
/* Claude Code's own settings, which the user can change at any time: read again when the user comes back to Nova. Send waits for the first answer */
async function ttPopOwn(T){const el=T.pop,{claude}=await teamOwn(T.cwd);if(TT!==T||T.pop!==el)return;el._own=claude;ttPopDraw();}
addEventListener('focus',()=>{if(ttPopOn(TT))ttPopOwn(TT);});

/* only what changed, and never the field. Whatever changes makes the buttons wait again. now: also while Nova is still hidden */
function ttPopDraw(now){
  const T=TT;if(!T?.el||!TMR.won(T))return;
  if(!T.pop){if(T.popOff||T.mode==='fold'||T.mode==='min'||document.hidden&&!now)return;ttPopMake(T);}
  const el=T.pop,q=s=>el.querySelector(s),x=TMR.goalMet(T),told=JSON.stringify(x),S=T.ship&&T.ship.st!=='wait'?T.ship:null,ship=S?S.st+S.n:'',free=TMR.unasking(T.free,T.who.builder,el._own);
  if(el._told!==told){
    el._told=told;T.popAt=Date.now();ttPopSet(q('.tt-sum'),x.text);
    const put=q('.tt-put'),rest=q('.tt-rest');put.replaceChildren();rest.replaceChildren();
    let add=ttAdd(put);add('h4','','In your project');
    if(x.put.l.length){const ul=add('ul','');for(const l of x.put.l)ttAdd(ul)('li','',l);}
    for(const l of [x.put.more,x.put.small])if(l)add('p','',l);
    add=ttAdd(rest);for(const p of x.rest){add('h4','',p.head);for(const l of p.l)add('p','',l);}}
  if(el._ship!==ship){
    const box=q('.tt-ship'),had=box.contains(document.activeElement);el._ship=ship;T.popAt=Date.now();box.replaceChildren();box.hidden=!S;if(S)teamShipSay(ttAdd(box),S);
    if(had)q('.tt-told').focus({preventScroll:true});}
  if(q('.tt-free').textContent!==free){ttPopSet(q('.tt-free'),free);T.popAt=Date.now();}
  ttPopCan(T);ttPopFit(teamRect());
  /* a question must be seen: here it lies over the list that names it */
  if(S?.st==='ask'&&el._seen!==S&&ttPopOn(T)){el._seen=S;ttPopShip(T,false);}}
/* while Nova looks whether the next goal can begin, the text and the popup stay as they are */
function ttPopCan(T){const q=s=>T.pop.querySelector(s),f=q('textarea'),busy=!!T.nexting;f.readOnly=q('[data-g=stay]').disabled=busy;q('[data-g=nextsend]').disabled=busy||T.ship?.st==='run'||T.pop._own==null||!f.value.trim();}
/* the question about the push in it. keys: "Look at it" was clicked */
function ttPopShip(T,keys){const b=T.pop.querySelector('.tt-told');/* in a low group all of the card scrolls */for(const e of [b,b.parentElement])e.scrollTop=T.pop.querySelector('.tt-ship').offsetTop-12;T.popAt=Date.now();if(keys)b.focus({preventScroll:true});}

/* its place, r: the group's (teamRect), and the size of the text, which moves the buttons too. It shows while the group is open, until the user puts it away */
function ttPopFit(r){
  const T=TT,el=T?.pop;if(!el)return;const up=T.mode==='open'||T.mode==='fill',on=up&&!T.popOff,at=[r.x,r.y,r.w,r.h,SET.size].join();
  if(up&&el._at!==at){el._at=at;T.popAt=Date.now();el.style.transform=`translate(${r.x}px,${r.y}px)`;el.style.width=r.w+'px';el.style.height=r.h+'px';el.classList.toggle('slim',r.w<640);el.classList.toggle('low',r.h<460);}
  if(!up)el.hidden=true;if(on===ttPopOn(T))return;el.inert=!on;
  if(on){el.hidden=false;T.popAt=Date.now();ttPopOver(T);void el.offsetWidth;el.classList.add('on');}
  /* the ring is drawn once. It fades as a question of Nova's does */
  else{el.classList.remove('on','new');setTimeout(()=>{if(!ttPopOn(T))el.hidden=true;},200);}}
/* over the team's windows. Windows that lie above the team go one up, so the popup passes none of them (then teamRaise keeps it there) */
function ttPopOver(T){const n=e=>+e.style.zIndex||0,top=Math.max(n(T.el),...teamTiles(T).map(t=>n(t.el)));for(const t of tiles)if(n(t.el)>top)t.el.style.zIndex=n(t.el)+1;z++;T.pop.style.zIndex=top+1;}

/* the user came to the team with the keys, or to its window t: while the popup shows they go to its field. Never to a button, and
   the buttons wait again. False: it does not show, or t is no window of the team */
function ttPopKeys(t){
  const T=TT;if(t&&!ttOf(t))return false;ttPopDraw(true);if(!ttPopOn(T))return false;
  const f=T.pop.querySelector('textarea');T.popAt=Date.now();f.focus({preventScroll:true});f.scrollIntoView({block:'nearest'});return true;}
/* "What is next?" in the bar. own: the user's click, which brings the keys to the field */
function ttPopOpen(own){const T=TT;T.popOff=false;if(T.pop)ttPopOwn(T);ttNow();if(own)ttPopKeys();}
function ttPopStay(){
  const T=TT,had=T.pop.contains(document.activeElement);T.popOff=true;ttNow();
  if(had){const b=T.el.querySelector('.tm-acts [data-g=next]');if(b)b.focus({preventScroll:true});else ttKeys();}}
/* refused, the text is still there, and a toast says why */
async function ttPopSend(e){
  const T=TT,b=T.pop.querySelector('[data-g=nextsend]'),f=T.pop.querySelector('textarea');
  /* a button that is off loses the keys */
  if(document.activeElement===b)f.focus({preventScroll:true});
  const going=ttNextGoal(e,f.value);ttPopCan(T);await going;if(TT===T&&T.pop)ttPopCan(T);}
/* Esc is Stay with the keys in the popup or nowhere: one in a terminal, a menu or a sheet is meant for that */
/* keys: app.escape */
document.addEventListener('keydown',e=>{
  const T=TT,f=document.activeElement;if(e.key!=='Escape'||!ttPopOn(T)||e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||hkCovered()||f&&f!==document.body&&!T.pop.contains(f))return;
  if(ttPopTakes(e)&&!T.nexting){e.preventDefault();ttPopStay();}});
