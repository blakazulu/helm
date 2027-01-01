/* ---- the drawer and its cards ---- */
function wkDrawer(t){
  if(t.wkD)return t.wkD;
  const el=document.createElement('div');el.className='wk-d'+(WK.sm?' sm':'');el.inert=true;el.setAttribute('role','group');el.setAttribute('aria-label','Running under this Claude');
  el.innerHTML=`<button class="wk-hd" aria-expanded="${!WK.sm}" data-tip="Show more or less about each one"><span class="ar">▾</span>Running<em></em></button><div class="wk-g"></div>`;
  const hd=el.querySelector('.wk-hd');
  hd.onclick=()=>{WK.sm=!WK.sm;store.set('canvas-terminal-work-fold',WK.sm);for(const o of ckAgents())if(o.wkD){o.wkD.el.classList.toggle('sm',WK.sm);o.wkD.el.querySelector('.wk-hd').setAttribute('aria-expanded',String(!WK.sm));}};
  el.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();wkToggle(t,false,true);}});
  t.body.appendChild(el);
  const ro=new ResizeObserver(()=>{for(const x of t.wkList||[])if(!x.kind&&!x.gone){if(x.est)wkWalk(x);else if(t.wkOpen&&!x.air)wkPace(t,x);}});ro.observe(el.querySelector('.wk-g'));
  return t.wkD={el,grid:el.querySelector('.wk-g'),ro};
}
/* keys: app.escape (in the drawer: closes it) */
async function wkToggle(t,open,now){
  open=!!open;if(open===!!t.wkOpen||open&&!t.wkList?.length)return;
  const {el,grid}=wkDrawer(t),back=el.contains(document.activeElement);t.wkOpen=open;const turn=t.wkTurn=(t.wkTurn||0)+1;
  t.wkChip?.setAttribute('aria-expanded',String(open));t.wkX?.replaceChildren();
  for(const x of t.wkList){x.air=false;x.ic.style.opacity='';}
  el.inert=!open;el.style.visibility='visible';el.classList.add('on');
  if(!open&&back)t.wkChip?.focus({preventScroll:true});
  now=now||wkUnseen(t);
  if(now)for(const a of el.getAnimations({subtree:true}))if(a.effect.getTiming().iterations!==Infinity)a.cancel();
  wkTick();
  const shown={opacity:'1',transform:'none'},hidden={opacity:'0',transform:'translateY(18px) scale(.95)'},crabs=t.wkList.filter(x=>!x.kind&&!x.gone);
  if(open){
    for(const x of crabs)wkProgress(x);
    if(now||RM.matches){for(const x of crabs)if(!x.est)wkPace(t,x);await wkGo(t,el,shown,{now});return;}
    const r=el.getBoundingClientRect(),c=t.wkChip.getBoundingClientRect();el.style.setProperty('--ox',(c.left+c.width/2-r.left)+'px');
    const done=wkGo(t,el,shown,{duration:380,easing:WK_DRAWER});
    [...grid.children].slice(0,10).forEach((k,i)=>wkPlay(t,k,[{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'none'}],{duration:320,delay:60+i*50}));
    /* out of the row, one after the other, each onto its own line, then off to where its work is */
    crabs.forEach((x,i)=>wkEnter(t,x,80+Math.min(i,8)*90,turn));
    await done;
  }else{
    for(const x of crabs)x.pace?.forEach(a=>a.pause());
    if(!now&&!RM.matches){const from=crabs.map(x=>wkAt(t,x.ic));
      crabs.slice(0,10).forEach((x,i)=>{x.ic.style.opacity='0';wkLeap(t,x.type,from[i],wkChipAt(t,x),{delay:i*40,duration:340,h:46}).then(()=>{if(i===Math.min(crabs.length,10)-1&&turn===t.wkTurn)wkBump(t);});});}
    await wkGo(t,el,hidden,{duration:240,now});
    if(turn!==t.wkTurn)return;
    el.style.visibility='hidden';el.classList.remove('on');for(const x of crabs){x.ic.style.opacity='';x.pace?.forEach(a=>a.cancel());x.pace=null;}
  }
}
async function wkEnter(t,x,delay,turn){
  x.air=true;x.ic.style.opacity='0';x.pace?.forEach(a=>a.cancel());x.pace=null;const fly=620;
  if(x.est){const f=x.el.querySelector('.ln i'),o={duration:900,delay:delay+fly+120,easing:WK_MOVE};
    wkPlay(t,x.walk,[{transform:'translateX(0)'},{transform:x.walk.style.transform||'translateX(0)'}],o);wkPlay(t,f,[{transform:'scaleX(0)'},{transform:f.style.transform||'scaleX(0)'}],o);}
  await wkLeap(t,x.type,wkChipAt(t,x),wkHome(t,x),{delay,duration:fly,spin:360});
  if(turn!==t.wkTurn||!t.wkOpen)return;
  x.air=false;x.ic.style.opacity='';if(x.gone)return;wkLand(t,x.ic);wkWash(t,x);if(!x.est)wkPace(t,x);
}
const wkPct=x=>x.est?Math.min(.95,x.n/x.est):0;
function wkWalk(x,to){
  const lane=x.el.querySelector('.wk-l'),w=lane.clientWidth,cw=x.walk.offsetWidth;if(!w)return;const max=Math.max(0,w-cw-14),at=max*(to??wkPct(x));
  x.walk.style.transform=`translateX(${at.toFixed(1)}px)`;x.el.querySelector('.ln i').style.transform=`scaleX(${to===1?1:Math.min(1,(at+cw/2)/(w-14)).toFixed(3)})`;
}
function wkProgress(x){if(x.est&&!x.gone)wkWalk(x);}
/* no estimate: it paces up and down and turns around at each end */
function wkPace(t,x){
  x.pace?.forEach(a=>a.cancel());x.pace=null;if(wkStill(t)||x.gone)return;
  const l=x.el.querySelector('.wk-l').clientWidth-x.walk.offsetWidth;if(l<30)return;const o={duration:l*34,iterations:Infinity,easing:'linear'};
  x.pace=[x.walk.animate([{transform:'translateX(0)'},{transform:`translateX(${l}px)`,offset:.5},{transform:'translateX(0)'}],o),
    x.el.querySelector('.turn').animate([{transform:'scaleX(1)',offset:0},{transform:'scaleX(1)',offset:.49},{transform:'scaleX(-1)',offset:.51},{transform:'scaleX(-1)',offset:.99},{transform:'scaleX(1)',offset:1}],o)];
}
function wkCard(t,x){
  const el=document.createElement('div'),stop=x.stop?`<button class="wk-s" aria-label="Stop ${esc(x.title)}">Stop</button>`:'';
  if(x.kind){const [word,c]=wkMach(x.kind);el.className='wk-a o';el.style.setProperty('--c',c);
    el.innerHTML=`<span class="wk-ic">${wkMachine(x.kind)}</span><div class="l1"><b data-tip="${esc(x.title)}">${esc(x.title)}</b><span class="tm"></span>${stop}</div><div class="l2"><span>${esc(word)}</span><span class="x" data-tip="${esc(x.detail)}">${esc(x.detail)}</span></div>`;}
  else{const [hard,h]=WK_HARD[x.ef]||['',wkLook(x.type).body];el.className='wk-a';el.style.setProperty('--c',wkLook(x.type).body);el.style.setProperty('--h',h);
    el.innerHTML=`<span class="wk-w"></span><div class="l1"><b data-tip="${esc(x.title)}">${esc(x.title)}</b>${stop}</div><div class="l2"><span>${esc(x.type)}</span><span class="x"></span></div>
      <div class="l3"><span class="s">${x.n==null?'':`<i>${hard}</i> <span class="n">${x.n}</span><span class="es"></span> steps`}</span><span class="r"><span class="cx"></span> <span class="tm"></span></span></div>
      <div class="wk-l${x.est?'':' pace'}"><span class="ln"><i></i></span>${WK_FLAG}<span class="walk"><span class="turn"><span class="wk-ic">${wkCrab(x.type)}</span></span></span></div>`;
    x.walk=el.querySelector('.walk');}
  x.el=el;x.ic=el.querySelector('.wk-ic');const b=el.querySelector('.wk-s');if(b)b.onclick=()=>wkStop(t,x);
  wkText(t,x);return el;
}
/* what changes on a card while it runs */
function wkText(t,x){
  if(x.kind)return;const q=s=>x.el.querySelector(s),put=(e,v)=>{if(e&&e.textContent!==v)e.textContent=v;};
  put(q('.l2 .x'),[x.model,x.ef].filter(Boolean).join(', '));put(q('.es'),x.est?'/~'+x.est:'');put(q('.cx'),x.tokens?`ctx ${x.pct}%, ${slNum(x.tokens)}`:'');
  const [hard,h]=WK_HARD[x.ef]||[];if(hard){put(q('.l3 i'),hard);x.el.style.setProperty('--h',h);}
  q('.wk-l').classList.toggle('pace',!x.est);
}
function wkSpawn(t,x,quiet){
  const {grid}=wkDrawer(t);t.wkList.push(x);const el=wkCard(t,x),first=[...grid.children].find(c=>c.classList.contains('o'));
  wkFlip(t,t.wkOpen?grid.children:[],()=>grid.insertBefore(el,x.kind?null:first||null));
  if(!x.kind&&t.wkChip)wkFace(t,x,!quiet);
  if(x.kind){if(!quiet&&t.wkOpen)wkPlay(t,el,[{opacity:0,transform:'scale(.95)'},{opacity:1,transform:'none'}],{duration:280,fade:true});return;}
  wkProgress(x);if(quiet){if(t.wkOpen&&!x.est)wkPace(t,x);return;}
  if(t.wkChip&&!t.wkOpen)wkBump(t);
  if(t.wkOpen){wkPlay(t,el,[{opacity:0,transform:'scale(.95)'},{opacity:1,transform:'none'}],{duration:280,fade:true});
    if(!wkStill(t))requestAnimationFrame(()=>{if(t.wkOpen&&!x.gone&&x.el.isConnected){const turn=t.wkTurn;wkEnter(t,x,60,turn);}});
    const f=el.querySelector('.flag');if(x.est)wkPlay(t,f,[{transform:'scaleY(.2)',opacity:0},{transform:'none',opacity:1}],{duration:460,delay:500,easing:WK_POP});}
}
/* its small crab in the row */
function wkFace(t,x,pop){
  const s=document.createElement('span');s.dataset.k=x.k;s.innerHTML=wkCrab(x.type);
  wkFlip(t,t.wkChip.parentElement.children,()=>{t.wkChip.hidden=false;t.wkChip.querySelector('.mi').appendChild(s);});
  if(pop)wkPlay(t,s,[{transform:'translateY(14px) scale(.7)',opacity:0},{transform:'none',opacity:1}],{duration:460,easing:WK_POP});
}
function wkUpdate(t,x,d){
  const more=d.n!=null&&x.n!=null&&d.n>x.n,first=!x.est&&d.est;Object.assign(x,d);
  if(x.kind){const q=x.el.querySelector('.l2 .x');if(q.textContent!==x.detail){q.textContent=x.detail;q.dataset.tip=x.detail;}}
  else{wkText(t,x);if(first){x.pace?.forEach(a=>a.cancel());x.pace=null;}
    if(x.n!=null)wkRoll(t,x.el.querySelector('.n'),x.n);
    if(more){wkProgress(x);if(!t.wkOpen)wkHop(t,wkChipOf(t,x),4);
      else if(!x.air){wkHop(t,x.ic,11);ckSleep(380).then(()=>{if(x.gone||x.air||!t.wkOpen||wkStill(t))return;const p=wkAt(t,x.ic);wkBits(t,[p[0]-10,p[1]+p[2]*.36],['rgba(235,235,245,.5)'],{n:4,up:false});});}}}
  const b=x.el.querySelector('.wk-s'),s=t.wk?.busy?.['stop-'+x.id];
  if(x.stopping&&s?.phase==='fail'){x.stopping=false;b.disabled=false;b.textContent='Stop';toast('Could not stop it: '+wkS(s.text,60));}
  else if(x.stopping&&s?.phase==='done')b.textContent='Stopped';
}
function wkStop(t,x){
  if(x.gone||x.stopping)return;const b=x.el.querySelector('.wk-s');x.stopping=true;b.disabled=true;b.textContent='Stopping';wkClick(t,{act:'stop',id:x.id});
  log.info('agents','stop asked',{kind:x.kind||'agent'});
  setTimeout(()=>{if(x.stopping&&!x.gone&&x.el.isConnected){x.stopping=false;b.disabled=false;b.textContent='Stop';toast('Claude did not answer');}},WK.ANSWER);
}
function wkDrop(t,x){
  t.wkList=t.wkList.filter(y=>y!==x);x.pace?.forEach(a=>a.cancel());
  wkFlip(t,t.wkOpen?t.wkD.grid.children:[],()=>x.el.remove());
  if(!x.kind&&t.wkChip)wkFlip(t,t.wkChip.parentElement.children,()=>wkChipOf(t,x)?.remove());
  wkChipPaint(t);
}
/* it ended: finished work celebrates and its crab leaps home, a stopped one falls apart, anything else just goes */
async function wkLeave(t,x,how){
  if(x.gone)return;x.gone=true;x.pace?.forEach(a=>a.pause());const b=x.el.querySelector('.wk-s'),open=()=>t.wkOpen&&tiles.includes(t)&&x.el.isConnected;if(b){b.disabled=true;if(how==='stop')b.textContent='Stopped';}
  if(!x.kind&&!wkStill(t)){
    if(how==='done'&&open()&&!x.air){
      if(x.est){wkRoll(t,x.el.querySelector('.n'),Math.max(x.n,x.est));wkWalk(x,1);await ckSleep(900);}
      if(open()){const c=wkAt(t,x.ic),f=x.el.querySelector('.flag'),mid={transformOrigin:'50% 50%'};wkBits(t,c,WK_PARTY,{n:36});wkWash(t,x);
        if(x.est)wkPlay(t,f,[{transform:'none'},{transform:'skewX(-14deg)',offset:.25},{transform:'skewX(10deg)',offset:.55},{transform:'none'}],{duration:700});
        await wkPlay(t,x.ic,[{transform:'none',...mid},{transform:'translateY(-16px) rotate(200deg)',...mid,offset:.5},{transform:'rotate(360deg)',...mid}],{duration:640,easing:WK_MOVE});
        wkLand(t,x.ic);await ckSleep(300);}
      if(open()){const from=wkAt(t,x.ic);x.ic.style.opacity='0';await wkLeap(t,x.type,from,wkChipAt(t,x),{duration:460});wkBump(t);}
    }else if(how==='done'&&t.wkChip){wkHop(t,wkChipOf(t,x),12);const c=wkAt(t,t.wkChip);wkBits(t,[c[0],c[1]-8],WK_PARTY,{n:14});await ckSleep(420);}
    else if(how==='stop'&&open()){const l=wkLook(x.type),c=wkAt(t,x.ic);x.ic.style.opacity='0';wkBits(t,c,[l.body,l.body,l.dark,...Object.values(l.pal)],{n:34,up:false,spread:34});await ckSleep(520);}
  }
  if(open())await wkPlay(t,x.el,[{opacity:1,transform:'none'},{opacity:0,transform:'scale(.95)'}],{duration:200,fill:'both',fade:true});
  if(tiles.includes(t)&&t.wkList?.includes(x))wkDrop(t,x);
}
function wkClear(t){
  if(AM.t===t)amClose(true);
  t.wk=null;t.wkPend=null;t.wkWarm=false;if(!t.wkList)return;
  for(const x of t.wkList){x.gone=true;x.pace?.forEach(a=>a.cancel());x.el.remove();}
  t.wkList=null;t.wkChip?.querySelector('.mi').replaceChildren();t.wkX?.replaceChildren();
  if(t.wkOpen)t.wkList=[],t.wkOpen=true,wkToggle(t,false,true),t.wkList=null;
  if(t.wkChip)t.wkChip.hidden=true;
}
/* brings the cards in line with the newest reading; the first one, and a whole crowd at once, come in quietly */
function wkSync(t){
  if(!t.wk){wkClear(t);ckPaint();return;}
  slPaint(t);if(!t.slEl)return;
  const want=[...t.wk.agents,...t.wk.items],keys=new Map(want.map(x=>[x.k,x])),first=!t.wkList;
  if(first&&!want.length){wkCells(t);return;}
  t.wkList??=[];const fresh=want.filter(d=>!t.wkList.some(x=>x.k===d.k)),quiet=first||fresh.length>6;
  for(const x of [...t.wkList])if(!x.gone&&!keys.has(x.k))wkLeave(t,x,x.stopping?'stop':t.wk.ended.some(e=>e&&e.id===x.id&&e.ok===true)?'done':'');
  for(const x of t.wkList)if(!x.gone&&keys.has(x.k))wkUpdate(t,x,keys.get(x.k));
  for(const d of fresh)wkSpawn(t,{...d},quiet);
  wkChipPaint(t);wkCells(t);wkTick();
}
/* once a second while Nova has the focus (ckTick): times, the cache's minutes, a mod that went quiet */
function wkTick(){
  const now=Date.now();let quiet=false;
  for(const t of ckAgents()){
    if(!t.slEl)continue;wkCells(t);
    if(t.wk?.mod&&REAL&&!wkLive(t))quiet=true;
    if(t.wkOpen)for(const x of t.wkList||[]){const e=x.el.querySelector('.tm'),v=x.next?'next in '+ckFmt(Math.max(0,(x.next-now)/1000)):x.kind==='watch'?'watching':x.since?ckFmt((now-x.since)/1000):'';if(e.textContent!==v)e.textContent=v;}
  }
  if(quiet&&now-WK.again>10000){WK.again=now;wkRead();}
}

/* ---- what waits on you, from the mod ---- */
/* as a question for the answer buttons; null when there is none, or it was just answered */
function wkAsk(t){
  const w=wkLive(t)?t.wk.waiting:[];if(!w.length||JSON.stringify(w)===t.wkDone)return null;
  const q=w.filter(x=>!x.step).length,s=w.length-q;
  return {kind:'work',q:w.length===1?w[0].t:[q?q+(q===1?' question':' questions'):'',s?s+(s===1?' step':' steps')+' for you':''].filter(Boolean).join(', '),opts:[],items:w};
}
const wkAnswer=(it,k)=>{if(it.step)return 'done';if(!it.opts.length)return k.replace(/\s+/g,' ').trim();const o=it.opts.find(x=>x.k===k);return o?.label?`${k} (${o.label})`:k;};
function wkAskHTML(k,picks,off){
  return `<div class="ck-mq ck-wq">${k.items.map((it,i)=>`<div class="ck-mq-row" style="--i:${i}"><span class="n">${i+1}</span><span class="t">${esc(it.t)}</span>`+
    (it.step||it.opts.length?`<span class="os">${(it.step?[{k:'done',label:'Done'}]:it.opts).map(o=>`<button class="ck-opt" data-ck="wk-pick"${off} data-i="${i}" data-v="${esc(o.k)}" aria-pressed="${picks[i]===o.k}">${esc(it.step?'Done':o.label?o.k+'  '+o.label:o.k)}</button>`).join('')}</span>`:k.items.length===1?'<small>type your answer below</small>':`<input class="ck-note-in ck-ans" data-ck-ans data-i="${i}" type="text" maxlength="2000" autocomplete="off" spellcheck="false" placeholder="Type your answer" value="${esc(picks[i]||'')}"${off}>`)+'</div>').join('')}</div>`;
}
/* one message with everything picked: "1: yes, 3: done"; a single one is just its answer */
function wkSend(t,el){
  const a=t.ag,k=a?.ask,p=a?.picks||[];if(k?.kind!=='work')return;
  const got=k.items.map((it,i)=>p[i]&&wkAnswer(it,p[i])?[i+1,wkAnswer(it,p[i])]:null).filter(Boolean),note=(a.note||'').replace(/\s+/g,' ').trim();if(!got.length&&!note)return;
  const picked=!got.length?'':k.items.length===1?got[0][1]:got.map(([n,v])=>n+': '+v).join(', ');
  const text=picked&&note?picked+' - '+note:picked||note;
  const from=t.ckTray?.contains(el)&&!wkStill(t)?wkAt(t,el):null,done=JSON.stringify(k.items);ckLock(el);
  if(!ckTryAnswer(t,el.closest('.ck-ask')?.dataset.key??'',{text}))return;
  t.wkDone=done;if(!from)return;
  /* the answer flies to the prompt */
  const s=document.createElement('span');s.className='said';s.textContent=text;wkFx(t).appendChild(s);
  const h=t.term.element.closest('.term'),x0=from[0]-60,y0=from[1]-14,x1=h.offsetLeft+24,y1=h.offsetTop+h.offsetHeight-90;
  wkPlay(t,s,Array.from({length:17},(_,i)=>{const n=i/16,q=1-Math.pow(1-n,3);return {transform:`translate(${(x0+(x1-x0)*q).toFixed(1)}px,${(y0+(y1-y0)*q-70*4*n*(1-n)).toFixed(1)}px) scale(${(1-.16*n).toFixed(3)})`,opacity:n>.86?(1-n)/.14:1};}),{duration:560,easing:'linear',fill:'both'}).then(()=>s.remove());
}

/* ---- the demo: a Claude window with work under it, which goes on while its drawer is open ---- */
function wkDemo(t){
  const now=Date.now(),a=(id,type,title,model,ef,n,est,ago)=>({k:'a'+id,id,type,title,model,ef,n,est,tokens:6000*(n+1),pct:3*(n+1),since:now-ago*1000,stop:true});
  wkSet(t,{mod:true,ts:now,session:'demo',cache:{at:now-18*60000,tokens:120000,held:0,ping:0},auto:{on:true,label:'Opus, medium',why:'Several files, and a mistake would be costly',...(AM.all??=amChoice({models:['haiku','sonnet','opus'],efforts:{},list:[['haiku','5.5'],['sonnet','5.6'],['opus','5.6'],['fable','5.2']].map(([line,version])=>({line,version}))})),own:false},waiting:[],busy:{},ended:[],
    agents:[a('1','Explore','Find every reader of the rate limit','Haiku 5.5','low',4,12,38),a('2','general-purpose','Fix the flaky signup test','Sonnet 5.5','medium',6,14,131),a('3','code-simplifier','Tidy the new handler','Opus 5.5','high',3,0,54)],
    items:[{k:'i4',id:'4',kind:'shell',title:'Watch the build',detail:'npm run build -- --watch',since:now-134000,next:0,stop:true},{k:'i5',id:'5',kind:'cron',title:'Check the deploy',detail:'every 5 minutes',since:now,next:now+192000,stop:true}]});
  let i=0;const next=()=>{if(!tiles.includes(t)||!t.wk)return;
    if(t.wkOpen&&!document.hidden&&t.wk.agents.length){const g=t.wk.agents,x=g[i++%g.length],over=x.est?x.n+1>=x.est:x.n>=12;
      wkSet(t,{...t.wk,agents:over?g.filter(y=>y!==x):g.map(y=>y===x?{...y,n:y.n+1,tokens:y.tokens+6000,pct:Math.min(95,y.pct+3)}:y),ended:over?[{id:x.id,ok:true}]:[]});}
    t.wkT=setTimeout(next,1400);};t.wkT=setTimeout(next,1400);
}
/* a choice in Settings is the newest one, so every session follows it */
function amDemoAll(c){for(const t of ckAgents())if(t.wk?.auto)wkSet(t,{...t.wk,auto:{...t.wk.auto,...c,own:false}});}
function wkDemoClick(t,c){
  setTimeout(()=>{if(!tiles.includes(t)||!t.wk)return;const w=t.wk,now=Date.now();
    if(c.act==='stop')wkSet(t,{...w,agents:w.agents.filter(x=>x.id!==c.id),items:w.items.filter(x=>x.id!==c.id)});
    else if(c.act==='models')wkSet(t,{...w,auto:{...w.auto,...(c.models.length?{models:c.models,efforts:{...w.auto.efforts,...c.efforts}}:AM.all),own:!!c.models.length}});
    else wkSet(t,c.act==='hold'?{...w,cache:{...w.cache,held:c.on?now+6*36e5:0}}:{...w,auto:{...w.auto,on:c.on}});},500);
}
/* ---- the timer: only while Nova has the focus, and only working agents you can see ---- */
function ckTimerSync(){
  const on=!document.hidden&&document.hasFocus();
  if(on&&!CK.timer)CK.timer=setInterval(()=>{for(const t of ckAgents())if(t.state==='busy'&&!away(t))ckScan(t);},1500);
  else if(!on&&CK.timer){clearInterval(CK.timer);CK.timer=0;}
  ckTickSync();
}
addEventListener('focus',ckTimerSync);addEventListener('blur',ckTimerSync);document.addEventListener('visibilitychange',ckTimerSync);
/* the elapsed times tick once a second while Nova is visible and something shows one */
function ckTickSync(){
  /* only while Nova has the focus: nobody reads a ticking clock in a window in the background */
  const need=!document.hidden&&document.hasFocus()&&(ckAgents().length||tiles.some(t=>t.busySince||t.dev));
  if(need&&!CK.ticker)CK.ticker=setInterval(ckTick,1000);
  else if(!need&&CK.ticker){clearInterval(CK.ticker);CK.ticker=0;}
}
function ckTick(){
  const now=Date.now();
  for(const el of document.querySelectorAll('[data-ck-t0]')){const t1=+el.dataset.ckT1||now;el.textContent=ckFmt((t1-el.dataset.ckT0)/1000);}
  for(const el of document.querySelectorAll('[data-ck-w]'))el.textContent='waiting '+ckAgo(+el.dataset.ckW);
  ckCounts();wkTick();
  /* a terminal busy for 10 s joins Running */
  if(CK.panel&&CK.tab==='run')ckRenderRun();
}
/* ---- notifications: when an agent finishes, fails or starts waiting ---- */
function ckSeen(t){
  /* a race lies over every window (770) */
  if(DR?.up||away(t)||!t.el.isConnected)return false;
  const r=t.el.getBoundingClientRect(),br=board.getBoundingClientRect();
  const x=clamp(br.left+4,r.left+r.width/2,br.right-4),y=clamp(br.top+4,r.top+Math.min(r.height/2,60),br.bottom-4);
  if(r.right<br.left||r.left>br.right||r.bottom<br.top||r.top>br.bottom)return false;
  const hit=document.elementFromPoint(x,y);return !!hit&&t.el.contains(hit);
}
function ckPing(t,kind){
  const b=[...strip.querySelectorAll('.items button')].find(x=>x._tile===t);if(!b)return;
  b.style.setProperty('--pc',kind==='failed'?'var(--red)':kind==='done'?'var(--green)':'var(--amber)');
  b.classList.remove('ck-ping');void b.offsetWidth;b.classList.add('ck-ping');setTimeout(()=>b.classList.remove('ck-ping'),820);
}
/* "finished" only when it is: the Stop hook says so at once. The screen alone is not enough, since it can read idle for a
   moment in the middle of a turn (a long tool call), so then: no ping while the hooks say a turn is open (an interrupted
   turn sends no Stop, and needs no ping), else only if it still reads done after DONE_WAIT. Never per output chunk.
   Agents and workflows that still run (the Stop hook's own list) hold it: they wake Claude, and the Stop after that says
   it (ckApply). a.owed: the session whose next Stop that is. Commands hold nothing, since a dev server never ends: the
   note counts them instead. */
const DONE_WAIT=8000;
function ckDoneNote(t,h){
  const a=t.ag;clearTimeout(a.doneT);
  if(a.src==='hooks'&&h?.event==='Stop')return ckDoneSay(t);
  if(h?.event==='UserPromptSubmit'){a.owed=h.session||'';log.debug('agents','finish not shown',{why:'turn still open'});return;}
  a.doneT=setTimeout(()=>{if(t.ag===a&&a.st==='done')ckDoneSay(t);},DONE_WAIT);
}
const ckJobs=n=>n+(n===1?' command':' commands')+' still running';
function ckDoneSay(t){
  const a=t.ag,s=a.stop;clearTimeout(a.doneT);
  if(s?.agents){a.owed=s.session||'';log.debug('agents','finish not shown',{why:'agents still run',agents:s.agents,jobs:s.jobs||0});return;}
  a.owed='';ckNotify(t,'done',a.last||'',s?.jobs||0);
}
function ckNotify(t,kind,text,jobs=0){
  const a=t.ag;if(!a||ckKeeper(t))return;dgAgent(t,kind,jobs);if(a.muted)return;
  ckPing(t,kind);
  const away=document.hidden||!document.hasFocus()||!ckSeen(t);
  if(!away||SET.notify===false)return;
  /* by default only the project and its state: the screen's text goes out only with Settings > General > Show the message */
  const name=ckName(t),title={waiting:name+' needs you',done:jobs?name+' replied, '+ckJobs(jobs):name+' finished',failed:name+' failed'}[kind],body=SET.notifyText?String(text||'').slice(0,180):'';
  const rec={kind,title,body,id:t.aid,at:Date.now(),os:IN_TAURI};CK.sent.push(rec);if(CK.sent.length>50)CK.sent.shift();
  /* a click on it brings Nova forward (Rust) and shows this window */
  if(IN_TAURI)desktop.nova.notify(kind,title,body,()=>{log.info('agents','notification clicked',{kind});if(tiles.includes(t))ckFocus(t);}).then(shown=>{rec.shown=shown;}).catch(e=>log.warn('agents','notification failed',{reason:e?.message??String(e)}));
  else ckNoteCard(kind,title,body,t);
}
function ckNoteCard(kind,title,body,t){
  const box=$('#ck-notes'),n=document.createElement('button');n.className='ck-note '+kind;n.type='button';
  n.innerHTML='<span class="nd"></span><span class="nm"><b></b><span></span></span>';n.querySelector('b').textContent=title;n.querySelector('.nm span').textContent=body;
  const go=()=>{n.classList.add('out');setTimeout(()=>n.remove(),240);};
  n.onclick=()=>{go();if(tiles.includes(t))ckFocus(t);};
  box.appendChild(n);while(box.children.length>4)box.firstChild.remove();
  requestAnimationFrame(()=>n.classList.add('on'));setTimeout(go,5200);
}
/* ---- actions: one set, used by the tray, the panel, the bar and the keys ---- */
/* never answers on its own: every answer comes from a click (or a key) on one of its buttons */
/* the question a button was drawn for (`key`) must still be the one on screen: Nova reads the screen again
   first and refuses (with a note) if it changed, so a stale tray never answers a newer question */
function ckTryAnswer(t,key,ans){
  if(!t?.ag)return false;
  ckScan(t);
  /* its program asks whether to trust the folder: an agent's is answered in its window only */
  if(ttFirst(t)){toast('Answer this one in its window',3600);return false;}
  /* a second click (a double-click) on a question just answered: the screen may still show it for a moment */
  if(key===t.ag.answeredKey&&Date.now()<(t.ag.quietUntil||0)){log.info('agents','repeat answer ignored');return false;}
  if(t.ag.st!=='waiting'||t.ag.askKey!==key){toast('The question changed. Read it again before answering',3600);log.info('agents','stale answer refused');ckPaint();return false;}
  /* words of the user's own (words) are typed with Enter, which in a menu takes the choice that is marked */
  if(ans.words&&t.ag.ask?.menu){toast('Pick one of the choices, or answer in the window',3600);log.info('agents','words for a menu refused');return false;}
  ckAnswer(t,ans);return true;
}
async function ckAnswer(t,ans){
  const a=t.ag;if(!a||a.st!=='waiting'||!t.sess)return;
  const ask=a.ask,keys=[];
  if(ask?.menu&&ans.opt!=null){
    /* a select menu: Claude Code picks an option on its number key (checked against its own menu), so up to 9
       options get the digit alone, never arrows counted from a highlight read earlier */
    const want=+ans.opt;
    if(ask.opts.length<=9&&want>=1&&want<=9)keys.push(String(want));
    else{const cur=ask.sel??+ask.opts[0].k,d=want-cur;for(let i=0;i<Math.abs(d);i++)keys.push(d>0?'\x1b[B':'\x1b[A');keys.push('\r');}}
  else{const txt=String(ans.text??ans.opt??'').replace(/[\r\n]+/g,' ').trim();if(!txt)return;keys.push(txt,'\r');}
  a.st='working';a.since=Date.now();a.ask=null;a.src='screen';a.quietUntil=Date.now()+2500;a.answeredKey=a.askKey;a.picks=[];a.note='';a.pickKey='';t.ckFresh='';ckDot(t);ckPaint();
  dgAnswered(t,a.answeredKey);
  log.info('agents','answered',{kind:ask?.kind||'none',how:ask?.menu?'menu':'text'});
  for(const k of keys){t.sess.write(k);await ckSleep(80);}
  /* words for a team's agent that waits for the user are its answer */
  if(!ask?.menu)ttHeard(t);
  ckSoon(t,500);
}
function ckFocus(t,instant){
  if(!tiles.includes(t))return;
  t.el.classList.toggle('pa',t.ag?.st==='waiting');jump(t,instant);
  /* a question that was hidden comes back (the Needs you pill and Ctrl+J land here) */
  if(t.ag?.st==='waiting'&&t.ag.trayOff){t.ag.trayOff=false;ckPaint();}
  /* a waiting window: its tray takes the focus (not an answer button, so Ctrl+J then Enter never answers) */
  if(t.ag?.st==='waiting')requestAnimationFrame(()=>{const tr=t.el.querySelector('.ck-tray.on');if(tr&&!ttPopKeys(t))tr.focus({preventScroll:true});});
}
function ckCycle(instant){
  const w=ckWaiting();if(!w.length){CK.cyc=-1;toast('Nothing is waiting on you');ckCounts();return;}
  CK.cyc=(CK.cyc+1)%w.length;ckFocus(w[CK.cyc],instant);ckCounts();
}
function ckMute(t){const a=ckOf(t);a.muted=!a.muted;const b=t.el.querySelector('.ck-bell');b?.setAttribute('aria-pressed',String(a.muted));if(b)b.dataset.tip=a.muted?'Notifications are off for this window (click to turn on)':'Mute notifications for this window';
  toast((a.muted?'Muted ':'Unmuted ')+t.label);ckPaint();}
function ckEnd(t){
  if(t.state==='dead')return;
  try{t.sess.kill();}catch{}
  setState(t,'idle');t.state='dead';t.el.querySelector('.bar .state').className='state dead';t.dev='';t.busySince=0;
  if(t.ag){t.ag.st='ended';t.ag.ask=null;CK.sess.delete(t.aid);ckDot(t);}
  renderStrip();ckPaint();
}
/* Stop: Ctrl+C to the terminal; if it still runs, end it after asking */
async function ckStop(t){
  if(!t?.sess||t.state==='dead')return;
  t.tmSentAt=0;t.tmEnded=Date.now();t.sess.write('\x03');log.info('agents','stop sent',{kind:t.kind});
  /* give it up to 4 s to stop (a shell can take a moment to show its prompt again) */
  const still=()=>t.kind==='agent'?t.ag?.st==='working':(t.state==='busy'||!!t.dev);
  for(let i=0;i<10;i++){await ckSleep(400);if(!tiles.includes(t)||t.state==='dead')return;ckScan(t);if(!still())return;}
  const r=await askChoice('End '+t.label+'?','It is still running after Ctrl+C. End its terminal? Whatever it runs stops at once.',[['cancel','Keep it'],['end','End it',true]]);
  if(r==='end'){log.info('agents','ended after stop',{kind:t.kind});ckEnd(t);}
}
/* ---- views ---- */
const CK_BELL='<svg class="on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/></svg><svg class="off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2H8"/><path d="M10 21h4M4 4l16 16"/></svg>';
const CK_MOCK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>';
/* the title bar's mockup button: the mockups of that window's project in a preview window (the one that shows them
   already, if any; one on a dev server keeps its page). Nothing is typed. Claude learns where to save mockups from
   Nova's SessionStart hook (agents.rs), and mockWritten opens what it saves there. */
async function ckMockups(t){
  const cwd=t.cwd,top=svTopOf(cwd);if(!top)return;
  const dir=await svMockDir(cwd)||(FS.norm(cwd)!==FS.norm(top)&&await svMockDir(top))||top+FS.sep+'mockups';
  if(await svMockOpen(top,dir))log.info('agents','mockups opened',{});
}
const CK_SHIP='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>';
const CK_PANEL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3.5"/><path d="M14.5 4.5v15"/><path d="M17 9h1.5M17 12h1.5"/></svg>';
/* an agent window's extras: the NEEDS YOU tag, the bell (mute), the status strip and the answer tray */
function ckWindow(t){
  const a=ckOf(t),bar=t.el.querySelector('.bar');
  const tag=document.createElement('span');tag.className='ck-tag';tag.textContent='NEEDS YOU';bar.querySelector('.path').before(tag);
  const bell=document.createElement('button');bell.className='ck-bell';bell.type='button';bell.innerHTML=CK_BELL;bell.setAttribute('aria-pressed','false');bell.dataset.tip='Mute notifications for this window';bell.setAttribute('aria-label','Mute notifications for this window');
  bell.addEventListener('pointerdown',e=>e.stopPropagation());bell.addEventListener('click',e=>{e.stopPropagation();ckMute(t);});
  const mk=document.createElement('button');mk.className='ck-mock';mk.type='button';mk.innerHTML=CK_MOCK;mk.dataset.key='win.mockups';mk.dataset.tl='Open this project\'s mockups';hkHint(mk);mk.setAttribute('aria-label','Open this project\'s mockups');
  mk.addEventListener('pointerdown',e=>e.stopPropagation());mk.addEventListener('click',e=>{e.stopPropagation();ckMockups(t);});bar.appendChild(mk);bar.appendChild(bell);
  /* filled now, at its final height, so the terminal fits under it from the start */
  const st=document.createElement('div');st.className='ck-st starting';t.body.prepend(st);t.ckSt=st;st.innerHTML=ckStripHTML(t);
  const tray=document.createElement('div');tray.className='ck-tray';tray.setAttribute('role','group');tray.setAttribute('aria-label','Answer');tray.tabIndex=-1;t.body.appendChild(tray);t.ckTray=tray;
  tray.addEventListener('click',ckClick);
  /* a tray kept up for its answer box (ckRender) goes once the box loses the focus */
  tray.addEventListener('focusout',()=>ckPaint());
  /* a hidden question comes back from the NEEDS YOU tag in the title bar or the label in the status strip */
  tag.addEventListener('pointerdown',e=>{if(t.el.classList.contains('tray-off'))e.stopPropagation();});
  tag.addEventListener('click',e=>{if(!t.el.classList.contains('tray-off'))return;e.stopPropagation();ckFocus(t);});
  st.addEventListener('click',e=>{if(e.target.closest('[data-ck=show-tray]'))ckFocus(t);});
  /* the note box: kept in a.note without a redraw (a pick redraws the tray and puts it back); Enter is Send */
  /* the note, and a typed answer to a row with no options (kept in picks, as a pick is; no redraw while typing) */
  tray.addEventListener('input',e=>{const el=e.target;
    if(el.matches('[data-ck-ans]')){(a.picks||(a.picks=[]))[+el.dataset.i]=el.value.trim()?el.value:'';}
    else if(el.matches('[data-ck-note]'))a.note=el.value;else return;
    const b=tray.querySelector('[data-ck=wk-send]');if(b&&!b.dataset.lock)b.disabled=!(a.picks?.some(Boolean)||(a.note||'').trim());});
  /* keys: agent.send */
  tray.addEventListener('keydown',e=>{if(!e.target.matches?.('[data-ck-note],[data-ck-ans]'))return;e.stopPropagation();if(e.key==='Enter'&&!e.isComposing){e.preventDefault();const b=tray.querySelector('[data-ck=wk-send]');if(b&&!b.disabled)b.click();}});
  a.sig='';ckTickSync();
}
/* one click per question: its answer buttons turn off at once (a double-click sends one answer) */
function ckLock(el){for(const b of el.closest('.ck-ask')?.querySelectorAll('[data-ck=answer],[data-ck=send-picks]')||[])b.disabled=true;}
function ckAskHTML(t,where){
  const a=t.ag,k=a.ask&&ttFirst(t)?{kind:'hook',q:a.ask.q}:a.ask;if(!k)return '';
  const off=a.askKey===a.answeredKey&&Date.now()<(a.quietUntil||0)?' disabled':'';
  const name=ckName(t),picks=a.picks||[];let body='';
  if(k.cmd)body+=`<div class="ck-cmd">${esc((k.head&&!/^bash/i.test(k.head)?k.head+': ':'')+k.cmd)}</div>`;
  /* keys: agent.answer */
  if(k.opts?.length)body+=`<div class="ck-opts">${k.opts.map(o=>`<button class="ck-opt${/^no\b/i.test(o.label)?' no':''}${k.menu&&+o.k===k.sel?' sel':''}" data-ck="answer"${off} data-opt="${esc(o.k)}"${k.menu?'':` data-text="${esc(o.k)}"`} data-tip="${esc(o.label)}"><kbd>${esc(o.k)}</kbd><span>${esc(o.label)}</span></button>`).join('')}</div>`;
  if(k.kind==='multi')body+=`<div class="ck-mq">${k.items.map((q,i)=>`<div class="ck-mq-row"><span class="n">${i+1}</span><span class="t">${esc(q)}</span><span class="ck-seg"><button data-ck="pick" data-i="${i}" data-v="yes" aria-pressed="${picks[i]==='yes'}">yes</button><button data-ck="pick" data-i="${i}" data-v="no" aria-pressed="${picks[i]==='no'}">no</button></span></div>`).join('')}</div>`;
  if(k.kind==='work')body+=wkAskHTML(k,picks,off)+`<input class="ck-note-in" data-ck-note type="text" maxlength="2000" autocomplete="off" spellcheck="false" placeholder="${k.items.length>1||k.items.some(it=>it.step||it.opts.length)?'Add a note (optional)':'Type your answer'}" value="${esc(a.note||'')}"${off}>`;
  let quick='';
  if(k.kind==='work')quick=`<button class="ck-qk pri" data-ck="wk-send"${off||(picks.some(Boolean)||(a.note||'').trim()?'':' disabled')}>Send</button><span class="ck-qn">Nothing is sent until you press Send</span>`;
  else if(k.kind==='multi')quick=`<button class="ck-qk pri" data-ck="answer"${off} data-text="${esc(k.items.map((_,i)=>(i+1)+': yes').join(', '))}">yes to all</button><button class="ck-qk ck-ghost" data-ck="send-picks"${off}>Send picks</button>`;
  else if(k.kind==='permission'){const y=k.opts?.find(o=>/^yes\b/i.test(o.label));if(y)quick=`<button class="ck-qk pri" data-ck="answer"${off} data-opt="${esc(y.k)}">yes</button>`;}
  else if(!k.menu&&k.kind!=='hook')quick=['yes','continue','do it'].map((x,i)=>`<button class="ck-qk${(k.yesno?i===0:i===2&&!k.opts.length)?' pri':''}" data-ck="answer"${off} data-text="${x}">${x}</button>`).join('');
  /* a wait known only from the hooks (no menu or question on screen): nothing to answer from here, only Show */
  const side=where==='panel'?`<button class="ck-qk ck-ghost" data-ck="focus" aria-label="Show this window">Show</button>`:k.kind==='hook'?`<button class="ck-qk" data-ck="show-term" aria-label="Show the terminal" data-tip="Show the terminal to answer there">Show</button>`:`<button class="ck-qk ck-ghost" data-ck="tray-off" aria-label="Hide this question" data-tip="Hide this until the next question">Hide</button>`;
  return `<div class="ck-ask" data-key="${esc(a.askKey||'')}"><div class="ck-ask-h">${projChip(name,t.cwd)}<b>${esc(name)}</b><span class="ck-kind">${esc(CK_KIND[k.kind]||'Question')}</span><span class="ck-ago" data-ck-w="${a.since}">waiting ${ckAgo(a.since)}</span></div>`+
    `${k.kind==='work'&&k.items.length===1?'':`<div class="ck-q">${esc(k.q||'')}</div>`}${body}<div class="ck-quick">${quick}<span class="sp"></span>${side}</div></div>`;
}
function ckStripHTML(t){
  /* an agent of a team with several builders: the word and the state are the tree's, so both say the same (ttWord) */
  const a=t.ag,g=ttWord(t),st=g?.st||a.st,word=(g?.w||CK_LABEL[st]).toUpperCase();
  const tk=g?.q?g.q:st==='waiting'?(a.ask?.q||'Needs you'):st==='failed'?(a.err||a.last||'Failed'):(a.todo?.cur&&(!a.task||/^\w+$/.test(a.task))?a.todo.cur:a.task)||(a.st==='starting'?'Starting Claude Code':g?'':st==='ended'?'Claude Code ended':st==='done'?'Finished':st==='idle'?'Ready for a prompt':'Working');
  const p=a.todo?a.todo.done/a.todo.total:st==='done'?1:0;
  const ln=(a.todo?a.todo.done+'/'+a.todo.total+(a.last?' · ':''):'')+(a.last?'● '+a.last:'');
  const lb=st==='waiting'&&a.trayOff&&a.ask?`<button type="button" class="ck-lb ${st} btn" data-ck="show-tray" data-tip="Show the question again">${word}</button>`:`<span class="ck-lb ${st}"${g?.long?` data-tip="${esc(g.w)}"`:''}>${word}</span>`;
  return `<div class="r1${g?.long?' tt-long':''}">${lb}<span class="tk">${esc(tk)}</span>${ckTimeHTML(a)}<span class="ck-cx">${t.sl?'':ckRing(a.ctx)}</span></div><div class="pb" style="--p:${p.toFixed(3)}"><i></i></div><div class="ln">${esc(ln)||'&nbsp;'}</div>`;
}
let ckRaf=0;
function ckPaint(){if(!ckRaf)ckRaf=requestAnimationFrame(()=>{ckRaf=0;ckRender();});}
function ckRender(){
  deckSoon();
  for(const t of ckAgents()){
    const a=ckOf(t);if(!t.ckSt)continue;
    const g=ttWord(t),sig=[g?.w,g?.st,g?.q,a.st,a.task,a.todo&&a.todo.done+'/'+a.todo.total+a.todo.cur,a.last,a.ctx,a.err,a.runAt,a.endAt,a.since,a.muted,!!t.sl,!!a.trayOff].join('\u0001');
    t.el.classList.toggle('tray-off',a.st==='waiting'&&!!a.ask&&!!a.trayOff);
    slPaint(t);if(TT&&t.tm)ttCard(t);
    if(sig!==t.ckSig){t.ckSig=sig;t.ckSt.className='ck-st '+(g?.st||a.st);t.ckSt.innerHTML=ckStripHTML(t);}
    const on=a.st==='waiting'&&!!a.ask&&!a.trayOff,asig=on?JSON.stringify([a.ask,a.picks,a.since]):'';
    /* typing or dictating in the tray's answer box: the tray stays as it is (the same box, so the focus, Windows voice
       typing and an IME go on) while Claude works on its own for a moment (a background task finished) and when the
       same question comes back; it goes once the box loses the focus or its answer is sent (ckAnswer). A new question
       still comes in. */
    const ae=document.activeElement,keep=t.ckTray.classList.contains('on')&&t.ckTray.contains(ae)&&!!ae.matches?.('[data-ck-note],[data-ck-ans]')&&
      a.st!=='ended'&&t.state!=='dead'&&!!t.ckFresh&&(!on||t.ckFresh===a.askKey);
    if(keep){if(on){t.ckAsk=asig;t.ckTray.querySelector('.ck-ago')?.setAttribute('data-ck-w',a.since);}}
    else if(asig!==t.ckAsk){t.ckAsk=asig;
      if(on){
        /* a new question comes in with its rows; a pick only redraws, and keeps the focus on its button */
        const f=t.ckTray.contains(document.activeElement)?document.activeElement.dataset:null;
        t.ckTray.classList.toggle('fresh',t.ckFresh!==a.askKey);if(t.ckFresh!==a.askKey&&t.wkOpen)wkToggle(t,false);t.ckFresh=a.askKey;
        t.ckTray.innerHTML=ckAskHTML(t,'tray');
        if(f?.ck==='wk-pick')[...t.ckTray.querySelectorAll('[data-ck="wk-pick"]')].find(b=>b.dataset.i===f.i&&b.dataset.v===f.v)?.focus({preventScroll:true});
        else if(f&&'ckAns' in f){const n=t.ckTray.querySelector(`[data-ck-ans][data-i="${f.i}"]`);if(n){n.focus({preventScroll:true});n.setSelectionRange(n.value.length,n.value.length);}}
        else if(f&&'ckNote' in f){const n=t.ckTray.querySelector('[data-ck-note]');if(n){n.focus({preventScroll:true});n.setSelectionRange(n.value.length,n.value.length);}}}
      else t.ckFresh='';}
    t.ckTray.classList.toggle('on',on||keep);
  }
  ckSum();ckCounts();
  if(CK.panel)ckRenderPanel();
  if(CK.hc)ckCardPaint();
  if(SH.el)shipRender();
  svPaint();
  drNeed();
}
/* the bar's summary: working and waiting */
function ckSum(){
  const sum=strip.querySelector('.items .sum');if(!sum)return;
  const items=tiles.filter(x=>x.kind!=='file'),busy=items.filter(x=>x.state==='busy'&&x.ag?.st!=='waiting').length,n=ckWaiting().length;
  const html=(busy?busy+' working':'')+(busy&&n?' · ':'')+(n?`<em>${n} need${n>1?'':'s'} you</em>`:'')+(!busy&&!n?'All idle':'');
  if(sum._h!==html){sum._h=html;sum.innerHTML=html;hubRefit();}
}
function ckRunItems(){
  const now=Date.now(),ag=[],subs=[],cmds=[];
  for(const t of tiles){
    if(t.kind==='agent'&&ckAlive(t)){ag.push({k:'a'+t.aid,t});for(const [i,s] of (t.ag.subs||[]).entries())subs.push({k:'s'+t.aid+i,t,s});}
    else if(t.kind==='term'&&!t.ai&&t.state!=='dead'){if(t.dev)cmds.push({k:'d'+t.aid,t,dev:t.dev});else if(t.state==='busy'&&t.busySince&&now-t.busySince>10000)cmds.push({k:'c'+t.aid,t});}
  }
  return{ag,subs,cmds};
}
function ckCounts(){
  const n=ckWaiting().length,run=ckRunItems(),nr=run.ag.filter(x=>!ckKeeper(x.t)&&(x.t.ag.st==='working'||x.t.ag.st==='waiting')).length+run.subs.length+run.cmds.length,ns=shipList().length;
  if(CK.cyc>=n)CK.cyc=n-1;
  for(const el of document.querySelectorAll('[data-ckn]')){if(el.dataset.ckn==='servers')continue;const v=el.dataset.ckn==='need'?n:el.dataset.ckn==='run'?nr:ns;if(el.textContent!==String(v)){el.textContent=v;}el.dataset.n=v;if(el.dataset.ckn==='ship')el.closest('[data-ck=pushall]')?.setAttribute('aria-label','Push all '+v);}
  const pill=$('#ck-need');if(pill){pill.classList.toggle('zero',!n);const of=pill.querySelector('.of'),t=n&&CK.cyc>=0?(CK.cyc+1)+' of '+n:'';if(of.textContent!==t)of.textContent=t;
    pill.dataset.tl=n?n+' waiting on you. Click or press {k} for the next one':'Nothing is waiting on you';hkHint(pill);}
}
/* ---- the pills: Needs you, Running, Ship and the panel ---- */
function ckPills(){
  const p=document.createElement('div');p.className='ck-pills';p.id='ck-pills';
  /* keys: agent.next */
  p.innerHTML=`<button class="ck-pill need zero" id="ck-need" data-ck="cycle" data-key="agent.next" data-tl="Nothing is waiting on you" data-tip="Nothing is waiting on you"><span class="state waiting"></span>Needs you <b data-ckn="need">0</b><span class="of"></span></button>`+
    `<button class="ck-pill" data-ck="open-run" data-tip="Running agents, commands and servers">Running <b data-ckn="run">0</b></button>`+
    `<button class="ck-pill" data-ck="open-ship" data-key="ship.open" data-tl="Ship: push each project by its convention" data-tip="Ship: push each project by its convention">${CK_SHIP}Ship <b data-ckn="ship">0</b></button>`+
    `<button class="ck-pill ic" data-ck="panel" aria-expanded="false" aria-label="Cockpit" data-key="agent.panel" data-tl="Cockpit" data-tip="Cockpit (Ctrl+.)">${CK_PANEL}Cockpit<span class="bd" data-ckn="need">0</span></button>`;
  hkHints(p);p.addEventListener('click',ckClick);
  if(IN_TAURI){for(const b of p.querySelectorAll('button'))b.addEventListener('mousedown',e=>e.preventDefault());($('#tb-cc')||$('#tb-keys')).after(p);}
  else strip.appendChild(p);
}
/* ---- the panel ---- */
function ckPanel(on,now){
  on=on??!CK.panel;if(on===CK.panel)return;CK.panel=on;const el=$('#ck-panel');
  el.classList.toggle('now',!!now);el.classList.toggle('on',on);if(now)requestAnimationFrame(()=>el.classList.remove('now'));
  for(const b of document.querySelectorAll('[data-ck=panel][aria-expanded]'))b.setAttribute('aria-expanded',String(on));
  if(on)ckRenderPanel();
  else if(el.contains(document.activeElement)){if(ttUp())ttKeys();else front?.term?.focus();}
  svSync();
}
function ckTab(v){
  CK.tab=v;for(const b of document.querySelectorAll('.ck-tabs button'))b.setAttribute('aria-pressed',String(b.dataset.v===v));
  for(const p of document.querySelectorAll('.ck-pane')){const on=p.dataset.pane===v;if(on&&p.hidden){p.hidden=false;p.classList.remove('in');void p.offsetWidth;p.classList.add('in');}else if(!on)p.hidden=true;}
  ckRenderPanel();svSync();
}
/* a keyed list: rows come and go with a short animation, unchanged rows stay as they are */
function ckSync(box,items,render,sigf){
  if(!box)return;const keep=new Set(items.map(x=>x.k));
  for(const el of [...box.children])if(!keep.has(el.dataset.k)&&!el.classList.contains('out')){el.classList.add('out');setTimeout(()=>el.remove(),210);}
  let prev=null;
  for(const it of items){
    let el=[...box.children].find(e=>e.dataset.k===it.k&&!e.classList.contains('out'));const sig=sigf?sigf(it):'';
    if(!el||el._sig!==sig){const w=document.createElement('div');w.innerHTML=render(it);const n=w.firstElementChild;n.dataset.k=it.k;n._sig=sig;
      if(el){n.classList.remove('ck-li');el.replaceWith(n);}else if(prev)prev.after(n);else box.prepend(n);el=n;}
    prev=el;}
}
function ckRenderPanel(){
  if(!CK.panel)return;
  if(CK.tab==='need')ckSync($('#ck-needs'),ckWaiting().map(t=>({k:t.aid,t})),it=>`<div class="ck-card ck-li" data-aid="${it.t.aid}">${ckAskHTML(it.t,'panel')}</div>`,it=>JSON.stringify([it.t.ag.ask,it.t.ag.picks,it.t.ag.since]));
  else if(CK.tab==='run')ckRenderRun();
  else if(CK.tab==='servers')svRenderTab();
  else ckSync($('#ck-ship'),shipList().map(top=>({k:FS.norm(top),top})),it=>`<div class="ck-card ck-sh ck-li"><div class="ck-sc" data-ck="ship" data-top="${esc(it.top)}">${projChip(baseName(it.top),it.top)}<div class="m"><b>${esc(baseName(it.top))}</b><small class="${shipStatus(it.top).c}">${esc(shipStatus(it.top).t)}</small></div><span aria-hidden="true">›</span></div></div>`,it=>JSON.stringify(shipStatus(it.top)));
}
function ckRenderRun(){
  const box=$('#ck-run');if(!box)return;const {ag,subs,cmds}=ckRunItems();
  if(!box.dataset.ok){box.dataset.ok='1';box.innerHTML=`<div class="ck-rh">Agents <span class="n" data-rn="0"></span></div><div class="ck-list" data-rg="0"></div><div class="ck-rh">Subagents <span class="n" data-rn="1"></span><small>read from the screen</small></div><div class="ck-list" data-rg="1"></div><div class="ck-rh">Commands and servers <span class="n" data-rn="2"></span></div><div class="ck-list" data-rg="2"></div>`;}
  const row=it=>{const t=it.t;
    if(it.s)return `<div class="ck-rr ck-li" data-aid="${t.aid}" data-ck="focus"><span class="ic sa">◆</span><div class="m"><b>${esc(it.s.name+': '+it.s.desc)}</b><small>subagent of Claude · ${esc(ckName(t))}</small></div></div>`;
    if(t.kind==='agent'){const a=t.ag,g=ttWord(t),w=(g?.st||a.st)==='waiting';
      return `<div class="ck-rr ck-li" data-aid="${t.aid}" data-ck="focus"><span class="ic ag">✻</span><div class="m"><b>Claude · ${esc(ckName(t))}</b><small class="${w?'w':''}">${esc(w?(g?.w||'Needs you')+': '+(g?.q||a.ask?.q||''):(g?.w||CK_LABEL[a.st])+(a.task&&a.st==='working'?': '+a.task:a.todo?' '+a.todo.done+'/'+a.todo.total:''))}</small></div><span class="ck-cx">${ckRing(a.ctx)}</span><span class="el">${ckTimeHTML(a)}</span><button class="ck-stop" data-ck="stop" data-tip="Stop (Ctrl+C)" aria-label="Stop"><i></i></button></div>`;}
    return `<div class="ck-rr ck-li" data-aid="${t.aid}" data-ck="focus"><span class="ic ${it.dev?'sv':''}">${it.dev?'●':'&gt;_'}</span><div class="m"><b>${it.dev?'Dev server':'Long command'}</b><small>${esc(baseName(t.cwd)+(it.dev?' · '+it.dev:' · busy'))}</small></div><span class="el">${it.dev?'':`<span class="ck-tm" data-ck-t0="${t.busySince}">${ckFmt((Date.now()-t.busySince)/1000)}</span>`}</span><button class="ck-stop" data-ck="stop" data-tip="Stop (Ctrl+C)" aria-label="Stop"><i></i></button></div>`;};
  [ag,subs,cmds].forEach((its,i)=>{ckSync(box.querySelector(`[data-rg="${i}"]`),its,row,it=>it.t.kind==='agent'&&!it.s?[ttWord(it.t)?.w,it.t.ag.st,it.t.ag.task,it.t.ag.ask?.q,it.t.ag.ctx].join():it.dev||'');box.querySelector(`[data-rn="${i}"]`).textContent=its.length;});
}
/* ---- the hover card over an agent's bar button ---- */
function ckCardPaint(){
  const t=CK.hc,c=$('#ck-hcard');if(!t||!tiles.includes(t)){ckCardHide(true);return;}
  const a=ckOf(t),g=ttWord(t),name=ckName(t),st=g?.st||a.st,word=g?.w||CK_LABEL[st];
  const task=g?.q?g.q:st==='waiting'?(a.ask?.q||'Needs you'):(a.todo?.cur&&(!a.task||/^\w+$/.test(a.task))?a.todo.cur:a.task)||word;
  const html=`<div class="ck-hc-h"><span class="state ${st==='working'?'busy':st}"></span><b>✻ Claude · ${esc(name)}</b><span class="ck-lb ${st}">${word.toUpperCase()}</span></div><div class="ck-hc-task">${esc(task)}</div>`+
    (a.todo?`<div class="ck-hc-todo"><span>${a.todo.done}/${a.todo.total}</span><span class="pb" style="--p:${(a.todo.done/a.todo.total).toFixed(3)}"><i></i></span><span>${esc(a.todo.cur||'')}</span></div>`:'')+
    (a.last?`<div class="ck-hc-last">● ${esc(a.last)}</div>`:'')+
    `<div class="ck-hc-meta"><span>${ckTimeHTML(a)}</span>${a.ctx!=null?`<span class="ck-cx">${ckRing(a.ctx)} context</span>`:''}<span class="mu">${a.muted?'Muted':'Notifies'}</span></div><div class="ck-hc-hint">${st==='waiting'?'Click to show the window and answer':'Click to show the window'}</div>`;
  if(c._h!==html){c._h=html;c.innerHTML=html;}
}
function ckCardShow(t,b){
  CK.hc=t;const c=$('#ck-hcard');ckCardPaint();
  const ar=app.getBoundingClientRect(),r=b.getBoundingClientRect(),w=c.offsetWidth;
  c.style.left=clamp(8,r.left-ar.left+r.width/2-w/2,ar.width-w-8)+'px';c.style.bottom=(ar.bottom-r.top+10)+'px';c.style.top='auto';
  c.classList.add('on');
}
function ckCardHide(now){CK.hc=null;const c=$('#ck-hcard');c.classList.remove('on');if(now)c._h='';}
{
  let showT=0,hideT=0,shown=false;
  /* the status card: after a short rest on an agent's button, then at once while moving along the bar */
  strip.addEventListener('pointerover',e=>{const b=e.target.closest('.items button');if(!b?._tile||b._tile.kind!=='agent')return;clearTimeout(hideT);clearTimeout(showT);
    const go=()=>{if(b.isConnected&&!menu){ckCardShow(b._tile,b);shown=true;}};if(shown)go();else showT=setTimeout(go,380);});
  strip.addEventListener('pointerout',e=>{const b=e.target.closest('.items button');if(!b||b.contains(e.relatedTarget))return;clearTimeout(showT);hideT=setTimeout(()=>{ckCardHide();shown=false;},120);});
  strip.addEventListener('pointerdown',()=>{clearTimeout(showT);ckCardHide();shown=false;});
}
/* ---- one click handler for every cockpit button (tray, panel, pills, notes) ---- */
function ckClick(e){
  const el=e.target.closest('[data-ck]');if(!el)return;
  const host=el.closest('[data-aid]'),t=host?tiles.find(x=>x.aid===host.dataset.aid):tiles.find(x=>x.ckTray&&x.ckTray.contains(el));
  const act=el.dataset.ck;
  /* in a window of a team: not in the first moment after the question, or its card, came */
  if(t&&['answer','send-picks','wk-send'].includes(act)&&ttCardHeld(t)){log.info('agents','early answer ignored');return;}
  switch(act){
    case 'answer':if(t){ckLock(el);ckTryAnswer(t,el.closest('.ck-ask')?.dataset.key??'',el.dataset.text!=null?{text:el.dataset.text}:{opt:el.dataset.opt});}break;
    case 'pick':if(t){const a=t.ag,p=a.picks||(a.picks=[]);p[+el.dataset.i]=el.dataset.v;ckPaint();}break;
    case 'wk-pick':if(t){const a=t.ag,p=a.picks||(a.picks=[]),i=+el.dataset.i;p[i]=p[i]===el.dataset.v?'':el.dataset.v;ckPaint();}break;
    case 'wk-send':if(t)wkSend(t,el);break;
    case 'send-picks':if(t){const a=t.ag,k=a.ask;if(!k?.items)break;const p=a.picks||[];if(k.items.some((_,i)=>!p[i])){toast('Pick yes or no for each question');break;}ckLock(el);ckTryAnswer(t,el.closest('.ck-ask')?.dataset.key??'',{text:k.items.map((_,i)=>(i+1)+': '+p[i]).join(', ')});}break;
    case 'show-tray':if(t)ckFocus(t);break;
    case 'tray-off':case 'show-term':if(t){t.ag.trayOff=true;ckPaint();t.term?.focus();}break;
    case 'focus':if(t)ckFocus(t);break;
    case 'stop':e.stopPropagation();if(t)ckStop(t);break;
    case 'cycle':ckCycle();break;
    case 'panel':ckPanel();break;
    case 'tab':ckTab(el.dataset.v);break;
    case 'open-run':ckPanel(true);ckTab('run');break;
    case 'open-ship':openShip('all');break;
    case 'ship':openShip(el.dataset.top);break;
    case 'pushall':openShip('all');break;
  }
}
$('#ck-panel').addEventListener('click',ckClick);

