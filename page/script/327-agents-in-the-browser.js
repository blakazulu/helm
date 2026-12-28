/* ==================== agents in the inner browser (round 91 D) ====================
   Claude, Codex and OpenCode windows have browser tools (team.rs, brTools). The first time for each site the window asks:
   Yes (this window, this session), Always on this site, No. Only the user's own click answers. An agent works in a tab of
   its own; its window fills the board beside the panel and goes back when it is done. Take over makes it wait.
   On a window: t.br {tab, site, mine (the user has the page), last} while it works, t.brTab its tab, t.brOk the sites
   allowed for this session, t.brList {el, li, items} its list of steps, t.brNo the ones refused just now, t.brCard the open question, t.brFull filled by Nova. */
const brTools=()=>SET.agentWeb!==false;
const brColor=t=>t.kind==='agent'?CLAUDE:aiOf(t.ai)?.c||t.color||'var(--blue)';
const brBusy=t=>!!t?.by?.br&&t.by.br.tab===t&&!t.by.br.mine;
const BR_ACTS=['open','read','look','click','type','press','scroll','back'];
const BR_DONE=60000;
async function brCall(t,tool,x){
  const n=t.tmHold.n,here=()=>t.tmHold?.n===n&&tmLive(t),say=(s,bad,img)=>{if(here()){tmSay(t,s,!!bad,img);brRest(t);}};
  let what=tool.slice(8);if(!BR_ACTS.includes(what)){say('There is no such tool.',true);return;}
  if(!brTools()){say('The user turned the browser off for agents. Do not use it.',true);return;}
  let act={what},site;
  if(what==='open'){act.url=String(x.url||'');site=brSite(act.url);if(!site){say('Give the whole address, with http or https.',true);return;}}
  else{
    if(!t.brTab||!BR.tabs.includes(t.brTab)){say(t.brGone?'The user closed the page. Open it again only if you still need it.':'No page is open. Use browser_open first.',true);return;}
    Object.assign(act,{n:Math.max(0,x.n|0),text:String(x.text??''),enter:!!x.enter,key:String(x.key||''),down:x.down!==false});site=brSite(t.brTab.url);
    if(!site){say('That page is empty. Use browser_open.',true);return;}}
  let name='',st=null;const done=ok=>{brStepEnd(st,ok,name);st=null;};
  try{
    for(let i=0;i<5;i++){
      if(!await brMay(t,site,here)){say('The user did not allow '+site+'. Do not try it again; go on without it.',true);return;}
      if(!here())return;
      const u=brBegin(t,site);if(!u){say('Too many tabs are open in Nova\'s browser.',true);return;}
      /* the user closed the page while they had it: the call ends, or the agent could make no other one */
      while(u.mine){await u.mine.p;if(!here())return;if(t.br!==u){say('The user closed the page. Open it again only if you still need it.',true);return;}if(act.what!=='open')act={what:'read'};}
      if(!u.tab.id){await brUp();BR.wait.push(u.tab);try{u.tab.id=await brB().browserOpen();}finally{BR.wait=BR.wait.filter(z=>z!==u.tab);}brPaintNow();}
      if(BR.pt?.t===u.tab)await brPoint(false);
      brPlace();if(act.what==='open')u.tab.url=act.url;
      done(true);st=brStep(t,act);
      const r=await brB().browserAct(u.tab.id,site,{...act,color:brColor(t)});if(!here())return;
      name=r.name||name;
      /* it is on another site now: nothing of that one was read, and it has its own question */
      if('other' in r||r.at!==site){site=r.other||r.at;if(!site){done(false);say('The page is empty now.',true);return;}done(true);act={what:act.what==='look'?'look':'read'};continue;}
      if(r.text&&t.brList)t.brList.items=r.text;done(true);
      say((name?'Done: '+name+'\n\n':'')+(r.text||'A picture of the page.'),false,r.image);return;}
    done(false);say('The page keeps going to other sites.',true);
  }catch(e){done(false);say(brWhy(e),true);}}
/* may this agent use this site? Asks once; a refusal holds for two minutes */
function brMay(t,site,here){
  if(BR.ok.includes(site)||t.brOk?.has(site))return true;
  if(Date.now()-(t.brNo?.get(site)||0)<120000)return false;
  return new Promise(res=>{
    const host=site.replace(/^https?:\/\//,''),n=tmName(t),el=document.createElement('div');el.className='tm-ask br-ask';el.setAttribute('role','group');
    el.innerHTML='<b></b><p></p><div class="tm-b"><button class="mini pri" data-bk="yes">Yes</button><button class="mini" data-bk="always">Always on this site</button><button class="mini txt" data-bk="no">No</button></div>';
    el.querySelector('b').textContent=`Let ${n} use the browser on ${host}?`;el.querySelector('p').textContent='It can click, type and read on this site only, also where you are signed in.';el.setAttribute('aria-label',el.querySelector('b').textContent);
    const end=ok=>{el.remove();t.brCard=null;t.tmWait=false;ckDot(t);res(ok);};
    t.brCard=()=>end(false);
    el.addEventListener('pointerdown',e=>e.stopPropagation());
    /* only the user's own click (Nova AI's press is refused too, NOVA_PRESS_NEVER) */
    el.addEventListener('click',e=>{const k=e.target.closest('[data-bk]')?.dataset.bk;if(!k||!e.isTrusted&&IN_TAURI)return;
      if(k==='always'){BR.ok.push(site);brSave();}else if(k==='yes')(t.brOk??=new Set()).add(site);else(t.brNo??=new Map()).set(site,Date.now());
      log.info('browser','an agent asked',{agent:tmAi(t),answer:k});end(k!=='no');});
    t.el.appendChild(el);t.tmWait=true;ckDot(t);tmNote(t,n+' wants to use the browser');});}
/* ---- its steps, as a list at the top of its window (round 91 D): each one as it starts, ticked once done. In memory
   only, gone when the agent is done with the page; a password shows as its field's name only ---- */
const BR_STEPS=60;
function brStepText(t,a,name){
  const line=a.n?(t.brList?.items||'').match(new RegExp('^\\['+a.n+'\\] (\\S+) ?(.*)$','m')):null,
    what=name||(line?.[2]||'').replace(/ = .*$| \((?:on|off|filled|disabled|scroll)\)/g,'').trim(),cut=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s;
  if(a.what==='open')return 'Open '+cut(a.url.replace(/^https?:\/\/(www\.)?|\/$/g,''),70);
  if(a.what==='click')return 'Click '+(cut(what,60)||'an item');
  if(a.what==='type')return (line?.[1]==='password'||!line?'Fill in '+(cut(what,60)||'a field'):'Type "'+cut(a.text,50)+'" in '+(cut(what,40)||'a field'))+(a.enter?' and press Enter':'');
  return {read:'Read the page',look:'Look at the page',press:'Press '+cut(a.key||'',20),scroll:a.down?'Scroll down':'Scroll up',back:'Go back'}[a.what];
}
function brStep(t,a){
  if(!t.br)return null;
  let L=t.brList;
  if(!L){const el=document.createElement('ol');el.className='br-steps';el.setAttribute('aria-label','What '+tmName(t)+' does in the browser');el.style.setProperty('--ag',brColor(t));el.tabIndex=0;
    el.addEventListener('pointerdown',e=>e.stopPropagation());
    L=t.brList={el,n:0,items:''};t.el.querySelector('.term').before(el);requestAnimationFrame(()=>t.onFit());}
  const li=document.createElement('li'),i=document.createElement('i'),s=document.createElement('span');li.className='now';i.textContent=++L.n;s.textContent=brStepText(t,a);li.append(i,s);
  L.el.append(li);while(L.el.children.length>BR_STEPS)L.el.firstChild.remove();L.el.scrollTop=L.el.scrollHeight;
  return {li,t,a};
}
function brStepEnd(st,ok,name){
  if(!st)return;const [i,s]=st.li.children;st.li.className=ok?'done':'bad';i.textContent=ok?'✓':'✕';
  if(ok&&st.a.what==='click'&&name)s.textContent=brStepText(st.t,st.a,name);
}
function brStepsGone(t){const L=t.brList;if(!L)return;t.brList=null;L.el.remove();if(tiles.includes(t))requestAnimationFrame(()=>t.onFit());}
/* the agent is at work in its tab: the panel opens and its window comes beside it */
function brBegin(t,site){
  let tab=BR.tabs.includes(t.brTab)?t.brTab:null;
  if(!tab){if(BR.tabs.length>=BR_TABS)return null;tab=t.brTab=brTab(t);}
  t.brGone=false;tab.by=t;
  if(!t.br){t.br={tab,site,mine:null,last:Date.now()};log.info('browser','an agent started',{agent:tmAi(t)});
    /* the user is in a website of their own: it stays, and the agent's tab shows it works */
    if(!BR.keys||!BR.cur?.id||BR.cur===tab){BR.cur=tab;brPic(null);}
    if(!BR.open)brOpen(true);brFill(t);}
  t.br.site=site;clearTimeout(t.br.timer);if(t.br.tab!==tab)t.br.tab=tab;brPaint();return t.br;}
/* between two steps the agent thinks; long after the last one it is done with the page */
function brRest(t){const u=t.br;if(!u)return;u.last=Date.now();clearTimeout(u.timer);u.timer=setTimeout(()=>{if(t.br===u&&!u.mine)brEnd(t);},tmAi(t)==='open'?BR_DONE:BR_DONE*3);}
function brEnd(t){
  const u=t.br;if(!u)return;t.br=null;clearTimeout(u.timer);u.mine?.go();u.tab.by=null;brStepsGone(t);brUnfill(t);
  if(u.tab.id&&BR.tabs.includes(u.tab))brB().browserAct(u.tab.id,u.site,{what:'end'}).catch(()=>{});
  log.info('browser','an agent finished',{agent:tmAi(t)});brPaint();}
/* its turn ended (ckDot, every change of an agent's state) */
function brTold(t){if(!t.br||t.tmHold||t.br.mine)return;if(['done','idle','failed','ended'].includes(t.ag?.st||t.aiSt)&&Date.now()-t.br.last>1200)brEnd(t);}
/* the program gave up on its call, its window closed, or the user closed the tab */
function brOff(t){t.brCard?.();}
function brGone(t){t.brCard?.();brEnd(t);}
function brTabGone(tab){for(const t of tiles)if(t.brTab===tab){t.brTab=null;t.brGone=true;if(t.br)brEnd(t);}}
/* ---- its window fills the board beside the panel, unless the user types in another window ---- */
const BR_TYPED={t:null,at:0};
document.addEventListener('keydown',e=>{const el=e.target?.closest?.('.tile');if(!el)return;BR_TYPED.at=Date.now();BR_TYPED.t=el;},{capture:true,passive:true});
function brFill(t){
  if(!BR.open||t.tm||t.saved||away(t)||tiles.some(o=>o.brFull)||t.kind==='watch')return;
  if(BR_TYPED.t!==t.el&&BR_TYPED.t?.isConnected&&Date.now()-BR_TYPED.at<8000)return;
  t.stop.forEach(s=>s());t.stop=[];t.brFull=true;t.saved={x:t.x,y:t.y,w:t.w,h:t.h};board.scrollLeft=board.scrollTop=0;
  t.el.classList.add('br-lead');t.el.style.setProperty('--ag',brColor(t));fillBoard(t);bringToFront(t);requestAnimationFrame(()=>{t.onFit();drawLinks();});}
function brUnfill(t){
  t.el.classList.remove('br-lead');if(!t.brFull)return;t.brFull=false;if(!t.saved||!tiles.includes(t))return;
  Object.assign(t,t.saved);t.saved=null;t.el.style.width=t.w+'px';t.el.style.height=t.h+'px';pullIn(t);requestAnimationFrame(()=>{t.onFit();drawLinks();});layRefitSoon();fitBoardSoon();}
/* the panel opened or closed while an agent works */
function brAgentsFit(){for(const t of tiles)if(t.br){if(BR.open)brFill(t);else brUnfill(t);}}
/* ---- who has the page ---- */
function brDrive(){
  const t=BR.cur?.by,on=!!t?.br&&t.br.tab===BR.cur,d=BR.el.querySelector('.br-drive'),was=d.hidden;d.hidden=!on;BR.el.classList.toggle('using',on&&!t.br.mine);
  if(on){const n=tmName(t);BR.el.style.setProperty('--ag',brColor(t));d.classList.toggle('mine',!!t.br.mine);d.querySelector('span').textContent=t.br.mine?`You have the page. ${n} waits.`:`${n} is using this page`;d.querySelector('button').textContent=t.br.mine?`Hand back to ${n}`:'Take over';}
  if(was!==d.hidden)brPlace();}
function brMine(){
  const u=BR.cur?.by?.br;if(!u)return;
  if(u.mine){const m=u.mine;u.mine=null;m.go();brRest(BR.cur.by);}else{let go;u.mine={p:new Promise(r=>{go=r;}),go:()=>go()};clearTimeout(u.timer);}
  log.info('browser',u.mine?'the user took over':'handed back');brPaint();}
