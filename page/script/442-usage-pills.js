/* ---- usage pills (round 85 A2, mockups/round85/a2-pill-per-ai.html): one pill for each AI in the app's top bar, before
   the window buttons: its 5-hour and 7-day limits, account-wide. Claude's come from SL.lim (the status line of its
   windows), Codex's from its own session files (codex_limits, codex.rs), so both are the last known reading. A pill shows
   only once there is a reading; a limit that started over since shows "-". A click opens its card (UG.card). The demo has
   no top bar: Claude's limits stay in its status row there (slPaint). Memory only; logs nothing but failures. ---- */
const CXL={lim:null},UG={host:null,card:null,who:'',timer:0,sig:''},UG_EVERY=60000;
const ugList=()=>[['claude','Claude','#DE7356',SET.claudeRow===false?null:SL.lim],['codex','Codex','#7AA2FF',CXL.lim]].filter(a=>a[3]&&(a[3].five||a[3].seven));
const ugPct=l=>slLive(l)?Math.round(l.pct):null;
function ugMount(bar){
  const h=UG.host=bar.querySelector('#tb-use');
  /* like the bar's other buttons, a click leaves the keyboard focus where it was */
  h.addEventListener('mousedown',e=>e.preventDefault());
  h.addEventListener('click',e=>{const b=e.target.closest('.u');if(b)ugOpen(b.dataset.who);});
  new ResizeObserver(ugFit).observe(bar);
}
/* Codex's newest reading: at the start, when Helm gets the focus, and once a minute while it has it */
async function cxRead(){
  if(!IN_TAURI)return;
  try{const l=await desktop.helm.codexLimits(),ts=l?Date.parse(l.ts):0;if(ts&&ts>=(CXL.lim?.ts||0))CXL.lim={ts,five:l.five,seven:l.seven};}
  catch(e){log.warn('agents','codex limits could not be read',{reason:e?.message??String(e)});}
  ugPaint();
}
function cxStart(){
  if(!IN_TAURI)return;
  cxRead();setInterval(()=>{if(!mxAway())cxRead();},UG_EVERY);addEventListener('focus',()=>cxRead());
}
function ugPaint(){
  if(!UG.host)return;
  const now=Date.now(),list=ugList();
  const html=list.map(([id,name,c,l])=>{
    const p=[ugPct(l.five),ugPct(l.seven)],one=(n,k,v)=>k?`<span class="ul">${n}<span class="tr"><i style="width:${v??0}%;--lc:${slCol(v??0)}"></i></span><b${v>=80?' class="hot"':''}>${v===null?'-':v+'%'}</b></span>`:'';
    const say=(n,k,v)=>k?`, ${n} ${v===null?'not known since it started over':v+'% used'}`:'';
    return `<button class="u${Math.max(p[0]??0,p[1]??0)>=80?' hot':''}" data-who="${id}" aria-haspopup="dialog" aria-label="${name} usage${say('5-hour limit',l.five,p[0])}${say('7-day limit',l.seven,p[1])}"><span class="n" style="--c:${c}">${name}</span>${one('5h',l.five,p[0])}${one('7d',l.seven,p[1])}</button>`;}).join('');
  if(html!==UG.sig){
    /* a pill that had the keys keeps them */
    const had=UG.host.contains(document.activeElement)?document.activeElement.dataset.who:'';
    UG.sig=html;UG.host.innerHTML=html;ugFit();if(had)ugBtn(had)?.focus({preventScroll:true});}
  for(const b of UG.host.children)b.setAttribute('aria-expanded',String(!!UG.card&&b.dataset.who===UG.who));
  if(UG.card){if(ugBtn(UG.who))ugFill();else ugClose(true);}
  /* the next limit that starts over */
  clearTimeout(UG.timer);
  const at=list.flatMap(a=>[a[3].five,a[3].seven]).filter(l=>l?.at&&slLive(l)).map(l=>l.at*1000);
  if(at.length)UG.timer=setTimeout(ugPaint,Math.min(Math.min(...at)-now+1000,864e5));
}
const ugBtn=who=>UG.host?.querySelector(`.u[data-who="${who}"]`);
/* the room between the cockpit's pills and the globe, NOVA AI's whole label in it (centered while it can be): shorter bars,
   then no bars, then only the 5-hour limit (the card has both). The AI's name always shows (the user, 2026-12-24) */
function ugFit(){
  const h=UG.host,bar=h?.parentNode;if(!h?.children.length){novaBtnFit();return;}
  const nova=bar.querySelector('#nova-ai'),l=bar.querySelector('#ck-pills')||bar.querySelector('#tb-cc'),r=bar.querySelector('#tb-web')||bar.querySelector('.tb-ctl');
  h.style.display='none';nova?.classList.remove('short');
  const mid=bar.getBoundingClientRect().left+bar.clientWidth/2,n=nova?.offsetWidth||0,from=l.getBoundingClientRect().right+8,to=r.getBoundingClientRect().left-10;
  h.style.display='';
  const room=to-(from<=mid-n/2?mid+n/2:from+n)-8;
  for(let i=0;i<4;i++){h.dataset.fit=i;if(h.offsetWidth<=room)break;}
  novaBtnFit();
}
const ugLeft=at=>{const m=Math.max(1,Math.round((at*1000-Date.now())/60000)),d=Math.floor(m/1440),h=Math.floor(m%1440/60);return d?`${d}d ${h}h`:h?`${h}h ${m%60}m`:`${m}m`;};
function ugFill(){
  const a=ugList().find(x=>x[0]===UG.who);if(!a)return;const [,name,c,l]=a;
  const one=(n,k)=>{if(!k)return '';const p=ugPct(k);
    return `<div class="up-l"><span>${n}</span><b${p>=80?' class="hot"':''}>${p===null?'-':p+'%'}</b><span class="tr"><i style="width:${p??0}%;--lc:${slCol(p??0)}"></i></span><small>${p===null?`Started over ${slReset(k.at)}. No reading since`:k.at?`Resets ${slReset(k.at)}, in ${ugLeft(k.at)}`:''}</small></div>`;};
  const old=Date.now()-l.ts>CLU_OLD?`<p>Last reading ${slReset(l.ts/1000)}. ${name} reports its usage while you use it</p>`:'';
  const h=`<h3 style="--c:${c}">${name}</h3>${one('5 hours',l.five)}${one('7 days',l.seven)}${old}`;
  if(UG.card._h!==h){UG.card._h=h;UG.card.innerHTML=h;}
}
function ugOpen(who){
  if(UG.card){const same=UG.who===who;ugClose(!same);if(same)return;}
  const b=ugBtn(who);if(!b||dialogOpen)return;closeMenu(true);mdClose(true);
  const el=document.createElement('div');el.className='upcard';el.setAttribute('role','dialog');el.setAttribute('aria-label',who==='codex'?'Codex usage':'Claude usage');
  UG.card=el;UG.who=who;ugFill();document.body.appendChild(el);
  const r=b.getBoundingClientRect(),x=Math.max(12,Math.min(innerWidth-el.offsetWidth-12,r.left));
  el.style.left=x+'px';el.style.top=r.bottom+8+'px';el.style.transformOrigin=r.left+r.width/2-x+'px 0';
  b.setAttribute('aria-expanded','true');
  requestAnimationFrame(()=>{if(UG.card===el)el.classList.add('on');});
  if(who==='codex')cxRead();
}
function ugClose(now){
  const el=UG.card;if(!el)return;UG.card=null;ugBtn(UG.who)?.setAttribute('aria-expanded','false');
  if(now||RM.matches)el.remove();else{el.classList.remove('on');setTimeout(()=>el.remove(),150);}
}
addEventListener('pointerdown',e=>{if(UG.card&&!UG.card.contains(e.target)&&!e.target.closest?.('#tb-use .u'))ugClose();},true);
addEventListener('resize',()=>ugClose(true));
