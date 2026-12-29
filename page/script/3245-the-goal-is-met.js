/* ==================== the end of a team: the card under the plan ====================
   Round 96 B's words and round 103 C's place (docs/superpowers/specs/2026-12-28-team-map-design.md): at the end a card has the bottom
   of the group of a team with several builders, under the map, which stays as it is. When the goal is met it has what was done, a field
   for the next goal, and Close, Stay and Send. Stay folds it to one line, "Goal reached", and "What is next?" there brings it back with
   what was typed. While the orchestrator's window is there, Stay is "Back to the orchestrator" (TMR.STAY) and also opens that window over
   the map, with the keys in its terminal. While a window of the team lies over the map (ui.open) it is that line too. Its words are TMR's (goalMet, finished,
   unasking), a push is asked by the same code as in the team of three (teamShipSay) and answered by the same handler as the rest of the
   group (ttClick), and Send is ttNextGoal. It brings nothing to the front and never takes the keyboard by itself. A push, a next
   goal and the end of the team are one click here (with text in the field Close asks first, ttTyped), so a click counts only when it is the user's, and aimed at what shows now
   (ttPopTakes); Nova AI presses and types nothing in it (NOVA_PRESS_NEVER). A team that was stopped has another card, with what became of
   its work and, for work that was kept, "Put it in the project" (ttPutNow). On TT, for the view only: pop, the card of a goal that is met, which keeps the
   field with its text; popAt (ms), when it came, moved or changed; popOff, the user chose Stay; readAt (ms), the same as popAt for the card
   of a stopped team. On the elements: _told, _ship, _sig, what is drawn; _own, Claude Code's own permission mode, null until Nova knows it,
   and _guard, whether Codex has Nova's guard for Git, null when nobody asked (teamGuard) */
const ttPopTakes=e=>e.isTrusted===true&&!(e.detail>1)&&!e.repeat&&Date.now()-TT.popAt>=TT_TWICE;
const ttPopOn=T=>!!T?.pop?.classList.contains('on');
const ttPopSet=(e,x)=>{if(e.textContent!==x)e.textContent=x;e.hidden=!x;};

function ttPopMake(T){
  const el=T.pop=document.createElement('section');el.className='tt-end tt-pop new';el.hidden=true;el.setAttribute('aria-label','The goal is met');
  el.innerHTML='<div class="tt-told" tabindex="0"><div class="tt-ph"><svg class="tt-ring" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"></circle><path d="M16 27l7 7 13-15"></path></svg><div><h3>The goal is met</h3><p class="tt-sum" dir="auto"></p></div></div>'
    +'<div class="tt-cols"><div class="tt-put"></div><div class="tt-rest"></div></div><div class="tt-ship" hidden></div><div class="tt-more" hidden></div></div>'
    +'<div class="tt-next"><label>What is next?<textarea rows="2" dir="auto" spellcheck="true" placeholder="Give the team more to do, for example: add a search to the notes"></textarea></label>'
    +'<div class="tt-free" hidden><p id="tt-free"></p><details><summary>More</summary><p></p></details></div>'
    +'<div class="tt-pb"><button class="mini" data-g="close">Close the team</button><span></span><button class="mini" data-g="stay"></button><button class="mini pri" data-g="nextsend" aria-describedby="tt-free">Send to the team</button></div></div>';
  const f=el.querySelector('textarea');f.addEventListener('input',()=>ttPopCan(T));
  /* all of what the next goal may do opens over the buttons, which then stand elsewhere in a low group */
  el.querySelector('details').addEventListener('toggle',()=>{if(TT!==T)return;T.popAt=Date.now();T.askW='';ttFit();});
  /* a key that is held down acts once, and writes in the field only what began there */
  let own=false;el.addEventListener('keydown',e=>{if(e.key!=='Enter')return;if(!e.repeat)own=e.target===f;else if(!own||e.target!==f)e.preventDefault();});
  T.el.appendChild(el);ttPopOwn(T);T.el.querySelector('.tt-say').textContent='The goal is met.';}
/* what the agents' own settings say, which the user can change at any time: read again when the user comes back to Nova. Send waits for the first answer */
async function ttPopOwn(T){
  const el=T.pop,[{claude},guard]=await Promise.all([teamOwn(T.cwd),Object.values(T.who).includes('codex')?teamGuard():null]);
  if(TT!==T||T.pop!==el)return;el._own=claude;el._guard=guard;ttPopDraw();}
addEventListener('focus',()=>{if(ttPopOn(TT))ttPopOwn(TT);});

/* what the bottom of the group has at the end: the card, its line, or that of a stopped team. true: its height can have changed (ttFit reads
   it). now: also while Nova is still hidden */
function ttEndDraw(T,now){
  if(!ttOver())return false;const up=T.mode==='open'||T.mode==='fill';
  if(!TMR.won(T))return ttHaltDraw(T,up&&!T.ui.open);
  if(!T.pop){if(T.popOff||!up||document.hidden&&!now)return false;ttPopMake(T);}
  const on=up&&!T.popOff&&!T.ui.open;return[ttPopFill(T),ttPopShow(T,on),ttPopLine(T,up&&!on)].includes(true);}
/* the same from outside a draw of the group */
function ttPopDraw(now){const T=TT;if(T?.el&&ttEndDraw(T,now)){T.askW='';ttNow();}}
/* only what changed, and never the field. Whatever changes makes the buttons wait again */
function ttPopFill(T){
  const el=T.pop,q=s=>el.querySelector(s),x=TMR.goalMet(T),more=TMR.finished(T).parts.filter(p=>p.head),told=JSON.stringify([x,more]),S=T.ship&&T.ship.st!=='wait'?T.ship:null,ship=S?S.st+S.n:'';
  const free=TMR.unasking(T.free,T.who,el._own,{web:brTools(),guard:el._guard??null}),say=JSON.stringify(free);let news=false;
  if(el._told!==told){
    el._told=told;news=true;ttPopSet(q('.tt-sum'),x.text);
    const put=q('.tt-put'),add=ttAdd(put);for(const e of [put,q('.tt-rest'),q('.tt-more')])e.replaceChildren();
    add('h4','','In your project');
    if(x.put.l.length){const ul=add('ul','');for(const l of x.put.l)ttAdd(ul)('li','',l);}
    for(const l of [x.put.more,x.put.small])if(l)add('p','',l);
    ttParts(q('.tt-rest'),x.rest);ttParts(q('.tt-more'),more);q('.tt-more').hidden=!more.length;}
  if(el._ship!==ship){
    const box=q('.tt-ship'),had=box.contains(document.activeElement);el._ship=ship;news=true;box.replaceChildren();box.hidden=!S;if(S)teamShipSay(ttAdd(box),S);
    if(had)q('.tt-told').focus({preventScroll:true});}
  if(el._free!==say){
    const d=q('details');el._free=say;news=true;q('.tt-free').hidden=!free.head;q('#tt-free').textContent=free.head;d.hidden=!free.more;d.lastElementChild.textContent=free.more;}
  const stay=q('[data-g=stay]'),name=TMR.STAY[ttWinOf(ttLead())?'chat':'fold'];if(stay.textContent!==name){stay.textContent=name;news=true;}
  if(news)T.popAt=Date.now();ttPopCan(T);return news;}
/* while Nova looks whether the next goal can begin, the text and the card stay as they are */
function ttPopCan(T){const q=s=>T.pop.querySelector(s),f=q('textarea'),busy=!!T.nexting;f.readOnly=q('[data-g=stay]').disabled=busy;q('[data-g=nextsend]').disabled=busy||T.ship?.st==='run'||T.pop._own==null||!f.value.trim();}
/* it comes as a question of Nova's does, and makes place at once. The ring is drawn once */
function ttPopShow(T,on){
  const el=T.pop;if(on===ttPopOn(T))return false;el.hidden=!on;
  if(on){T.popAt=Date.now();void el.offsetWidth;el.classList.add('on');}else el.classList.remove('on','new');return true;}
/* the line that it is after Stay. Its button only opens the card, so it is not part of that: Nova AI may press it */
function ttPopLine(T,on){
  let el=T.el.querySelector('.tt-off');if(!el){if(!on)return false;
    el=document.createElement('div');el.className='tt-end tt-off';el.hidden=true;el.innerHTML='<svg class="tt-ring" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"></circle><path d="M16 27l7 7 13-15"></path></svg><b></b><button class="mini pri" data-g="next">What is next?</button>';
    el.querySelector('b').textContent=TMR.finished(T).title;T.el.appendChild(el);}
  if(el.hidden!==on)return false;el.hidden=!on;return true;}
/* the card of a stopped team. Its button waits again whenever it came, changed or moved (readAt, ttClick) */
function ttHaltDraw(T,on){
  let el=T.el.querySelector('.tt-halt');if(!el){if(!on)return false;
    el=document.createElement('section');el.className='tt-end tt-halt';el.hidden=true;el.innerHTML='<div class="tt-told" tabindex="0"><h3></h3><p class="tt-sum" dir="auto"></p><div class="tt-more"></div></div><div class="tt-pb" hidden><button class="mini pri" data-g="putin">Put it in the project</button></div>';T.el.appendChild(el);}
  const q=s=>el.querySelector(s),x=TMR.finished(T),put=T.how==='keep'&&ttLoose(T),sig=JSON.stringify([x,put]);let news=el.hidden===on;
  if(el._sig!==sig){
    const had=q('.tt-pb').contains(document.activeElement);el._sig=sig;news=true;el.setAttribute('aria-label',x.title);q('h3').textContent=x.title;ttPopSet(q('.tt-sum'),x.text);
    q('.tt-more').replaceChildren();ttParts(q('.tt-more'),x.parts);q('.tt-pb').hidden=!put;if(had&&!put)q('.tt-told').focus({preventScroll:true});}
  if(news){el.hidden=!on;T.readAt=Date.now();}return news;}
/* how high it is with the gap under it, 0 without one. r: the group's place, over: the height of the popup above it. The map keeps a part of
   the group; what does not fit in the rest scrolls, and the buttons stay at the edge. A question about a push is shown again when what scrolls is another one */
function ttEndFit(T,r,over){
  const el=[...T.el.querySelectorAll('.tt-end')].find(e=>!e.hidden);if(!el||T.mode==='fold')return 0;
  const room=r.h-TT_BAR-2*TT_PAD-over,max=Math.max(140,Math.round(room-clamp(60,room*.3,180)));
  el.style.maxHeight=max+'px';el.classList.toggle('slim',r.w<640);const low=max<SET.size*20;if(el===T.pop&&el.classList.contains('low')!==low)el._seen=null;el.classList.toggle('low',low);return el.offsetHeight+TT_PAD;}
/* the question about the push in it. keys: the user clicked "Look at it" */
function ttPopShip(T,keys){const b=T.pop.querySelector('.tt-told');/* in a low group all of the card scrolls */for(const e of [b,T.pop])e.scrollTop=T.pop.querySelector('.tt-ship').offsetTop-12;T.popAt=Date.now();if(keys)b.focus({preventScroll:true});}
/* a question that came must be seen, when all has its place: here it lies under the list that names it */
function ttPopSeen(T){const S=T.ship;if(S?.st==='ask'&&ttPopOn(T)&&T.pop._seen!==S){T.pop._seen=S;ttPopShip(T,false);}}

/* the user came to the team with the keys, or to its window t: while the card shows they go to its field. Never to a button, and
   the buttons wait again. False: it does not show, or t is no window of the team */
function ttPopKeys(t){
  const T=TT;if(t&&!ttOf(t))return false;ttPopDraw(true);if(!ttPopOn(T))return false;
  const f=T.pop.querySelector('textarea');T.popAt=Date.now();f.focus({preventScroll:true});f.scrollIntoView({block:'nearest'});return true;}
/* "What is next?" in the line. A window that lies over the map goes away, so without
   the user's click (own, which brings the keys to the field) nothing comes here while the user types in that (ttKeysHeld) */
function ttPopOpen(own){const T=TT;T.popOff=false;T.ui.open='';if(T.pop)ttPopOwn(T);ttNow();if(own)ttPopKeys();}
/* the key that moved the keys into a program can still be down, and what it repeats would arrive there, where it can stop a turn or answer a
   question. Repeats and nothing else are eaten, until that key is let go, another one is pressed, or Nova loses the keys (the release can get lost) */
function ttPopEatRepeats(){
  const eat=k=>{if(k.repeat){k.preventDefault();k.stopPropagation();}else if(k.type==='keydown')off();},up=k=>{if(k.key==='Enter'||k.key==='Escape')off();};
  const off=()=>{for(const n of ['keydown','keypress'])removeEventListener(n,eat,true);removeEventListener('keyup',up,true);removeEventListener('blur',off);};
  for(const n of ['keydown','keypress'])addEventListener(n,eat,true);addEventListener('keyup',up,true);addEventListener('blur',off);}
/* e, the click or the key: back to the orchestrator's own chat while its window is there. The keys go into it for the user only, after a key
   too, where ttOpen would not: here the user asked for that chat, to write in it, and what the held key repeats is eaten */
function ttPopStay(e){
  const T=TT,had=T.pop.contains(document.activeElement),t=ttWinOf(ttLead());T.popOff=true;
  if(t){ttOpen('o',e);if(e.isTrusted===true){if(!e.detail)ttPopEatRepeats();t.term?.focus();}return;}
  ttNow();
  if(had){const b=T.el.querySelector('.tt-off [data-g=next]');if(b)b.focus({preventScroll:true});else ttKeys();}}
/* refused, the text is still there, and a toast says why */
async function ttPopSend(e){
  const T=TT,b=T.pop.querySelector('[data-g=nextsend]'),f=T.pop.querySelector('textarea');
  /* a button that is off loses the keys */
  if(document.activeElement===b)f.focus({preventScroll:true});
  const going=ttNextGoal(e,f.value);ttPopCan(T);await going;if(TT===T&&T.pop)ttPopCan(T);}
/* Esc is Stay with the keys in the card or nowhere: one in a terminal, a menu or a sheet is meant for that */
/* keys: app.escape */
document.addEventListener('keydown',e=>{
  const T=TT,f=document.activeElement;if(e.key!=='Escape'||!ttPopOn(T)||e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||hkCovered()||f&&f!==document.body&&!T.pop.contains(f))return;
  if(ttPopTakes(e)&&!T.nexting){e.preventDefault();ttPopStay(e);}});
