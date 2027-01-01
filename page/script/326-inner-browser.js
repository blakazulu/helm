/* ==================== the inner browser: a side panel on the right (round 91 D) ====================
   One panel for all projects, opened and closed from the globe in the top bar. In the app each website is a view of its
   own (browser.rs): its own process and storage, no way to Nova, files or terminals, and always drawn over Nova's page.
   So while something of Nova's lies over the panel (brOver), a picture of the page takes its place and the view hides.
   A tab: {k, id (the view's; 0 on a new tab page), url, title, back, fwd, loading, dead, by (the agent it belongs to)}.
   Agents in the browser are in part 327. Never logged: addresses, titles, what is on a page. */
const BR_KEY='canvas-terminal-browser',BR_MIN=340,BR_BOARD=420,BR_TABS=20,BR_REC=40;
/* var: the shortcuts and tooltips above ask for it before this part has run */
var BR=(()=>{const s=store.get(BR_KEY)||{},l=a=>Array.isArray(a)?a:[];
  return{w:Number(s.w)||0,rec:l(s.rec).filter(r=>r&&typeof r.u==='string').slice(0,BR_REC),ok:l(s.ok).filter(x=>typeof x==='string'),
    el:null,open:false,tabs:[],cur:null,n:0,wait:[],up:null,keys:false,cover:false,snap:null,covT:0,pt:null,sent:'',box:null,raf:0,saveT:0};})();
const brSave=()=>{clearTimeout(BR.saveT);BR.saveT=setTimeout(()=>store.set(BR_KEY,{w:BR.w,rec:BR.rec,ok:BR.ok}),300);};
const brSite=u=>{try{const x=new URL(u);return /^https?:$/.test(x.protocol)?x.origin:'';}catch{return '';}};
const brHost=u=>{try{return new URL(u).host.replace(/^www\./,'');}catch{return '';}};
const brWhy=e=>e?.message??String(e);
/* while a website has the keyboard Nova's own page does not, but the user is still in Nova */
{const own=document.hasFocus.bind(document);document.hasFocus=()=>own()||BR.keys;
 BR.own=own;}

/* ---- the views: the app's (browser.rs), or the demo's made-up pages ---- */
const brB=()=>IN_TAURI?desktop.nova:BR_DEMO;
function brUp(){return BR.up??=brB().browserStart(brEv,brKeyList()).catch(e=>{BR.up=null;throw e;});}
async function brGo(t,url){
  t.url=url;t.title='';t.loading=true;t.dead=false;brPaint();
  try{
    if(t.id)await brB().browserGo(t.id,'url',url);
    else{await brUp();BR.wait.push(t);try{t.id=await brB().browserOpen(url);}finally{BR.wait=BR.wait.filter(x=>x!==t);}
      if(!BR.tabs.includes(t)){brB().browserClose(t.id).catch(()=>{});return;}
      /* its view is there now: something may lie over its place already */
      if(BR.cur===t)brLook(true);}
    brPaint();
  }catch(e){t.loading=false;t.dead=!t.id;toast('Could not open the page: '+brWhy(e),5000);log.warn('browser','open failed',{reason:brWhy(e)});brPaint();}}
const brDo=(t,what)=>{if(t?.id)brB().browserGo(t.id,what).catch(e=>log.warn('browser','step failed',{reason:brWhy(e)}));};
function brEv(m){
  if(m.k==='gone'){BR.up=null;BR.keys=false;for(const t of BR.tabs)if(t.id){t.id=0;t.dead=true;t.loading=false;}log.warn('browser','ended');brPaint();return;}
  if(m.k==='new'){
    if(!m.by){const t=BR.wait.shift();if(t)t.id=m.id;return;}
    /* a page opened another one: a tab beside its own; an agent's page's belongs to the agent too */
    const from=BR.tabs.find(t=>t.id===m.by);if(!from)return;
    const t={k:++BR.n,id:m.id,url:'',title:'',loading:true,by:from.by};BR.tabs.splice(BR.tabs.indexOf(from)+1,0,t);
    const u=from.by?.br;if(u?.tab===from){u.tab=from.by.brTab=t;u.mine?.from.push(from);}if(BR.cur===from)brShow(t);else brPaint();return;}
  const t=BR.tabs.find(t=>t.id===m.id);if(!t)return;
  if(m.k==='tab'){const at=t.url,was=t.loading;Object.assign(t,{url:m.url==='about:blank'?t.url:m.url,title:m.title,back:m.back,fwd:m.fwd,loading:m.loading,dead:false});
    if(!m.loading&&!t.by)brSeen(t);if(was&&!m.loading&&BR.cover&&BR.cur===t)brCoverPic();if(at!==t.url&&BR.pt?.t===t)brPoint(false);brPaint();}
  else if(m.k==='close'){t.id=0;brClose(t);}
  else if(m.k==='crash'){t.dead=true;t.loading=false;if(BR.pt?.t===t)brPoint(false);brPaint();}
  else if(m.k==='focus'||m.k==='blur'){const on=m.k==='focus';if(BR.keys===on)return;BR.keys=on;
    if(on&&menu)closeMenu();if(!BR.own())window.dispatchEvent(new Event(on?'focus':'blur'));}
  else if(m.k==='key')brKeyFrom(m);
  else if(m.k==='node')brPicked(t,m.node);
  else if(m.k==='unpoint'&&BR.pt?.t===t&&!BR.pt.info)brPoint(false);}
/* Recent, on the new tab page */
function brSeen(t){
  if(!brSite(t.url))return;const at=BR.rec.findIndex(r=>r.u===t.url);if(at>=0)BR.rec.splice(at,1);
  BR.rec.unshift({u:t.url.slice(0,600),t:(t.title||'').slice(0,90)});BR.rec.length=Math.min(BR.rec.length,BR_REC);brSave();}

/* ---- tabs ---- */
function brTab(by){const t={k:++BR.n,id:0,url:'',title:'',by:by||null};BR.tabs.push(t);return t;}
function brNew(url){
  if(BR.tabs.length>=BR_TABS){toast('That is a lot of tabs. Close one first');return null;}
  const t=brTab();brOpen(true);brShow(t);if(url)brGo(t,url);else BR.el.querySelector('.br-url').focus();return t;}
function brShow(t){if(BR.cur!==t){if(BR.pt)brPoint(false);BR.cur=t;brPic(null);BR.el.querySelector('.br-url').value=t.url;if(BR.cover)brCoverPic();}brPaint();brLook(true);svSync();}
function brClose(t){
  const i=BR.tabs.indexOf(t);if(i<0)return;if(BR.pt?.t===t)brPoint(false);BR.tabs.splice(i,1);
  if(t.id)brB().browserClose(t.id).catch(()=>{});
  brTabGone(t);
  if(BR.cur===t){BR.cur=null;const n=BR.tabs[Math.min(i,BR.tabs.length-1)];if(n)brShow(n);else if(BR.open)brOpen(false);}
  brPaint();}
/* a page for the user: in the new tab page that shows, or in a tab of its own */
function brTo(url){brOpen(true);const t=BR.cur;if(t&&!t.id&&!t.url&&!t.by)brGo(t,url);else brNew(url);}
/* what is in the address field: an address, or words to search for */
function brWants(s){
  s=s.trim();if(!s)return '';if(/^https?:\/\//i.test(s))return brSite(s)?s:'';
  const local=/^(localhost|127\.0\.0\.1|\[::1\]|\d{1,3}(\.\d{1,3}){3})(:\d+)?([/?#]|$)/i.test(s);
  if(local||/^[^\s/?#@]+\.[^\s/?#.@\d][^\s/?#@]*([/?#]\S*)?$/.test(s)){const u=(local?'http://':'https://')+s;if(brSite(u))return u;}
  return 'https://www.google.com/search?q='+encodeURIComponent(s);}

/* ---- the panel ---- */
const BR_IC={point:'<path d="M5 4l6 15 2.2-6.2L19.500 10.500z"/>',plus:'<path d="M12 5v14M5 12h14"/>'};
const brIc=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BR_IC[k]||SV_IC[k]}</svg>`;
function brBuild(){
  const g=document.createElement('div'),el=document.createElement('section');BR.edge=g;BR.el=el;
  g.className='br-edge';g.tabIndex=0;g.setAttribute('role','separator');g.setAttribute('aria-orientation','vertical');g.setAttribute('aria-label','Browser width');g.dataset.tip='Drag to resize, double-click for half';
  el.className='brw';el.id='browser';el.setAttribute('aria-label','Browser');
  const b=(k,tip,ic,key)=>`<button class="br-b" data-br="${k}" aria-label="${tip}" data-tip="${tip}"${key?` data-kbd="${key}"`:''}>${brIc(ic)}</button>`;
  el.innerHTML=`<div class="br-top"><div class="br-tabs" role="tablist" aria-label="Tabs"></div>${b('new','New tab','plus','Ctrl+T')}</div>
<div class="br-nav">${b('back','Back','back')}${b('fwd','Forward','fwd')}${b('reload','Reload','reload','F5')}<input class="br-url" aria-label="Address or search" placeholder="Search or type an address" spellcheck="false" autocomplete="off"><button class="br-pt" data-br="point" aria-pressed="false" data-tip="Point at something on the page and say what should change">${brIc('point')}<span>Point</span></button>${b('out','Open in your own browser','ext')}</div>
<div class="br-drive" hidden><span></span><button class="mini" data-br="mine"></button></div>
<div class="br-stage"><div class="br-new" hidden></div><div class="br-demo" hidden></div><div class="br-dead" hidden><b>This page stopped.</b><button class="mini pri" data-br="again">Load it again</button></div><img class="br-pic" alt="" hidden></div><div class="br-w" hidden></div>`;
  surface.after(g,el);BR.stage=el.querySelector('.br-stage');
  el.addEventListener('click',brClick);
  el.addEventListener('auxclick',e=>{const b=e.target.closest('.br-t');if(b&&e.button===1){e.preventDefault();brClose(b._t);}});
  el.addEventListener('keydown',brKey);
  const u=el.querySelector('.br-url');u.addEventListener('focus',()=>requestAnimationFrame(()=>{if(document.activeElement===u)u.select();}));u.addEventListener('blur',()=>{u.value=BR.cur?.url||'';});
  /* its width: a drag, the arrow keys, a double click for half */
  g.addEventListener('pointerdown',e=>{if(e.button||!BR.open)return;e.preventDefault();if(side.br)brSettle();g.setPointerCapture(e.pointerId);g.classList.add('drag');const x=e.clientX,w=el.offsetWidth;
    const move=m=>brWide(w+x-m.clientX),up=()=>{g.classList.remove('drag');g.removeEventListener('pointermove',move);g.removeEventListener('pointerup',up);g.removeEventListener('pointercancel',up);};
    g.addEventListener('pointermove',move);g.addEventListener('pointerup',up);g.addEventListener('pointercancel',up);});
  g.addEventListener('dblclick',()=>BR.open&&brWide((surface.offsetWidth+el.offsetWidth)/2));
  new ResizeObserver(()=>{if(!BR.open||side.br)return;app.style.setProperty('--brw',el.offsetWidth+'px');brPlace();}).observe(BR.stage);
  BR.mo=new MutationObserver(()=>brLook());}
let brWT=0;
function brWide(w){
  if(!BR.open)return;
  const max=surface.offsetWidth+BR.el.offsetWidth-BR_BOARD;BR.w=Math.round(clamp(BR_MIN,w,Math.max(BR_MIN,max)));BR.el.style.flexBasis=BR.w+'px';brSave();
  const l=BR.el.querySelector('.br-w');l.hidden=false;l.textContent=BR.el.offsetWidth+' px';clearTimeout(brWT);brWT=setTimeout(()=>{l.hidden=true;},700);}
const brStill=()=>RM.matches||document.documentElement.classList.contains('lite');
/* The panel slides as the sidebar does (the user, 2026-12-24): one spring drives the room it takes (BR.sx, from nothing
   to its width and the gap), its contents keep their full width and ride in from the right edge, and the windows move on
   the sidebar's own offset springs. Meanwhile side.br holds the board's refit back, and the website, which Windows draws
   over Nova's page and cannot slide along, comes once the panel stands still (brPlace). */
/* tuned in brSlide: the sidebar's tune() is defined further down the page */
const BRS={x:0,v:0};
let brRaf=0,brLast=0;
function brSlideRender(){
  const g=BR.gap,w=Math.max(0,BRS.x-g),fw=Math.round(44*sk()),op=w<fw?(w/fw).toFixed(3):'';
  BR.el.style.flexBasis=w+'px';BR.el.style.marginLeft=Math.min(0,BRS.x-g)+'px';BR.el.style.opacity=BR.edge.style.opacity=op;
  app.style.setProperty('--brw',w+'px');}
function brSlideTick(now){
  brRaf=0;let dt=Math.min(.064,(now-brLast)/1000);brLast=now;
  while(dt>0){const h=Math.min(dt,1/240);BRS.v+=(-BRS.k*(BRS.x-BR.to)-BRS.c*BRS.v)*h;BRS.x+=BRS.v*h;dt-=h;}
  if(Math.abs(BRS.x-BR.to)<.3&&Math.abs(BRS.v)<5){brSettle();return;}
  brSlideRender();brRaf=requestAnimationFrame(brSlideTick);}
/* at rest: the panel as the style sheet lays it out (or gone), then one refit of the board */
function brSettle(){
  if(brRaf)cancelAnimationFrame(brRaf);brRaf=0;side.br=false;BRS.x=BR.open?BR.to:0;BRS.v=0;
  BR.el.classList.remove('br-sliding');BR.el.style.marginLeft=BR.el.style.opacity=BR.edge.style.opacity='';BR.el.style.flexBasis=BR.w+'px';
  if(!BR.open)app.classList.remove('br-on');
  clampAll();
  if(!BR.open)return;
  brAgentsFit();app.style.setProperty('--brw',BR.el.offsetWidth+'px');
  for(const t of tiles)if(t.brWas)t.brWas.at={x:t.x,y:t.y};
  brPlace();brLook(true);drawLinks();}
/* from where it is now to open or shut; a slide under way turns around with its speed */
function brSlide(on){
  if(!side.br){
    if(!app.classList.contains('br-on'))BRS.x=0;
    app.classList.add('br-on');BR.gap=parseFloat(getComputedStyle(app).columnGap)||0;
    if(BR.el.offsetWidth)BR.full=BR.el.offsetWidth;
    BRS.x=BRS.x?BR.full+BR.gap:0;BRS.v=0;}
  BR.to=on?BR.full+BR.gap:0;tune(BRS,.42,1);
  if(brStill()||!BR.full){BRS.x=BR.to;brSettle();return;}
  side.br=true;BR.el.classList.add('br-sliding');BR.el.style.setProperty('--brfull',BR.full+'px');brSlideRender();
  if(!brRaf){brLast=performance.now();brRaf=requestAnimationFrame(brSlideTick);}}
function brOpen(on){
  if(on===BR.open){if(on)brPaint();return;}
  if(!BR.el)brBuild();BR.open=on;
  if(on){
    /* where the free windows are now: they go back there when the panel closes, unless the user moved them */
    for(const t of tiles)t.brWas=t.tm||t.kind==='watch'?null:{x:t.x,y:t.y,w:t.w,h:t.h,at:null};
    if(!BR.w)BR.w=Math.round(surface.offsetWidth*.46);
    if(!side.br)BR.el.style.flexBasis=BR.w+'px';
    for(const h of [document.body,app]){BR.mo.observe(h,{childList:true});for(const c of h.children)if(brAbove(c))brWatch(c);}
    if(!BR.cur){if(!BR.tabs.length)brTab();BR.cur=BR.tabs[0];}
  }else{BR.mo.disconnect();if(BR.pt)brPoint(false);BR.keys=false;BR.cover=false;BR.snap=null;clearTimeout(BR.covT);brPic(null);if(IN_TAURI&&BR.up)desktop.nova.browserBlur().catch(()=>{});
    brAgentsFit();}
  brSlide(on);
  /* the windows ride along on their own springs: pulled in as the panel comes, back where they were as it goes */
  const bw=board.clientWidth-(side.br?BR.to-BRS.x:0);tuneTiles(false);
  for(const t of tiles){
    if(on){if(t.saved||t.tm||t.kind==='watch'||t.mz||LAY.mode&&layIn(t)||!t.brWas)continue;
      const max=Math.max(0,bw-t.el.offsetWidth);if(t.x>max){if(side.br)t.off=(t.off||0)+t.x-max;t.x=max;place(t);}}
    else{const w=t.brWas;t.brWas=null;if(w?.at&&!t.saved&&!LAY.mode&&!t.mz&&Math.abs(t.x-w.at.x)<2&&Math.abs(t.y-w.at.y)<2){
      if(side.br)t.off=(t.off||0)+t.x-w.x;t.x=w.x;t.y=w.y;place(t);}}}
  if(side.br){if(LAY.mode)layRefit();sideKick();}
  brPaint();brPlace();brLook(true);svSync();drawLinks();}
/* a race lies over the panel (the globe in the top bar is above it): it goes on hold first, and a panel that is open under it stays */
const brToggle=()=>{const stay=DR?.up&&BR.open;drHold('browser');if(stay)return;brOpen(!BR.open);if(BR.open&&BR.cur&&!BR.cur.id&&!BR.cur.url)BR.el.querySelector('.br-url').focus();log.info('browser',BR.open?'opened':'closed');};
function brClick(e){
  const b=e.target.closest('[data-br]');if(!b)return;const k=b.dataset.br,t=BR.cur;
  if(k==='tab')brShow(b._t);else if(k==='x')brClose(b.closest('.br-t')._t);else if(k==='new')brNew();
  else if(k==='open')brGo(t,b.dataset.u);
  else if(k==='back'||k==='fwd')brDo(t,k);
  else if(k==='reload')brDo(t,t?.loading?'stop':'reload');
  else if(k==='again'){if(t.id){t.dead=false;brDo(t,'reload');brPaint();}else brGo(t,t.url);}
  else if(k==='out'){if(t?.url){if(IN_TAURI)desktop.nova.openLink(t.url,false).catch(x=>toast('Could not open: '+brWhy(x)));else window.open(t.url,'_blank','noopener,noreferrer');}}
  else if(k==='point')brPoint(!BR.pt);
  else if(k==='mine')brMine();}
/* what shows of the tabs, once a frame */
function brPaint(){if(!BR.raf)BR.raf=requestAnimationFrame(()=>{BR.raf=0;brPaintNow();});}
function brPaintNow(){
  brGlobe();const el=BR.el;if(!el)return;if(!BR.open){brPlace();return;}const c=BR.cur,box=el.querySelector('.br-tabs');
  const have=new Map([...box.children].map(b=>[b._t,b]));
  BR.tabs.forEach((t,i)=>{
    let b=have.get(t);have.delete(t);
    if(!b){b=document.createElement('div');b.className='br-t';b._t=t;b.innerHTML='<button role="tab" data-br="tab"><i></i><span></span></button><button class="x" data-br="x" aria-label="Close the tab">×</button>';b.firstChild._t=t;}
    if(box.children[i]!==b)box.insertBefore(b,box.children[i]||null);
    const n=t.title||brHost(t.url)||'New tab',s=b.querySelector('span');if(s.textContent!==n){s.textContent=n;b.firstChild.dataset.tip=n;}
    b.classList.toggle('on',t===c);b.classList.toggle('busy',!!t.by?.br&&t.by.br.tab===t);b.firstChild.setAttribute('aria-selected',String(t===c));
    b.style.setProperty('--fc',t.by?.br?brColor(t.by):t.url?hashColor(brHost(t.url)):'var(--i300)');});
  for(const b of have.values())b.remove();
  const q=k=>el.querySelector(`[data-br="${k}"]`),u=el.querySelector('.br-url'),blank=!!c&&!c.id&&!c.url,dead=!!c?.dead;
  q('back').disabled=!c?.back;q('fwd').disabled=!c?.fwd;q('reload').disabled=!c?.id;q('out').disabled=!brSite(c?.url||'');
  const stop=!!c?.loading&&!!c.id,r=q('reload');if(r._s!==stop){r._s=stop;r.innerHTML=brIc(stop?'kill':'reload');r.dataset.tip=stop?'Stop':'Reload';r.setAttribute('aria-label',r.dataset.tip);}
  if(document.activeElement!==u&&u.value!==(c?.url||''))u.value=c?.url||'';
  const p=q('point');p.disabled=!c?.id||dead||brBusy(c);p.setAttribute('aria-pressed',String(!!BR.pt));
  el.querySelector('.br-dead').hidden=!dead;
  const nw=el.querySelector('.br-new');nw.hidden=!blank;if(blank)brNewPage(nw);
  if(!IN_TAURI)BR_DEMO.paint(el.querySelector('.br-demo'),blank||dead?null:c);
  brDrive();brPlace();}
/* the new tab page: servers that run now, and the pages of last time */
function brNewPage(nw){
  const row=(u,n,d)=>`<button data-br="open" data-u="${esc(u)}" style="--fc:${hashColor(brHost(u))}"><i></i><span>${esc(n)}</span><small>${esc(d)}</small></button>`;
  const run=SV.b?svState().servers.filter(s=>s.st==='running'&&brSite(s.url)).slice(0,8):[],rec=BR.rec.slice(0,8);
  const h=(run.length?`<h3>Running now</h3>${run.map(s=>row(s.url,s.name,'localhost:'+s.port)).join('')}`:'')+(rec.length?`<h3>Recent</h3>${rec.map(r=>row(r.u,r.t||brHost(r.u),brHost(r.u))).join('')}`:'');
  const out=h||'<p>Type an address or a search above. A dev server you start in Nova shows up here.</p>';if(nw._h!==out){nw._h=out;nw.innerHTML=out;}}
/* the globe: pressed while the panel is open; a dot in the agent's color while one works behind a closed panel */
function brGlobe(){
  const w=tiles.find(t=>t.br&&!t.br.mine);
  for(const id of ['tb-web','web-btn','rail-web']){const b=document.getElementById(id);if(!b)continue;b.setAttribute('aria-pressed',String(BR.open));
    b.classList.toggle('busy',!!w&&!BR.open);if(w)b.style.setProperty('--ag',brColor(w));}}

/* ---- the view's place, and Nova's own things over it (the app) ---- */
function brPlace(){
  if(!IN_TAURI||!BR.up||!BR.stage)return;const c=BR.cur,r=BR.stage.getBoundingClientRect(),d=devicePixelRatio,p=v=>Math.round(v*d);
  if(BR.open&&!side.br&&r.width>1)BR.box={x:p(r.left),y:p(r.top),w:p(r.right)-p(r.left),h:p(r.bottom)-p(r.top),r:p(10)};
  const show=BR.open&&!side.br&&!!c?.id&&!c.dead&&!BR.cover&&!BR.pt?.info,at={id:c?.id||0,...(BR.box||{x:0,y:0,w:900,h:700,r:0}),show,live:BR.tabs.filter(t=>t.id&&(brBusy(t)||t===BR.snap)).map(t=>t.id)};
  const s=JSON.stringify(at);if(s===BR.sent)return;BR.sent=s;
  desktop.nova.browserPlace(at).catch(e=>{BR.sent='';log.warn('browser','place failed',{reason:brWhy(e)});});}
const brAbove=c=>!(c===app||c===surface||c===BR.el||c===BR.edge||c.id==='side'||c.id==='side-edge'||c.id==='topbar'||/^(SCRIPT|STYLE|CANVAS)$/.test(c.tagName)||c.matches('.tip,.brw'));
const brWatch=c=>BR.mo.observe(c,{attributes:true,attributeFilter:['class','style','hidden']});
/* does something of Nova's lie over the page's place? */
function brOver(){
  const a=BR.stage.getBoundingClientRect();if(a.width<2)return false;
  for(const h of [document.body,app])for(const c of h.children){if(!brAbove(c))continue;
    const r=c.getBoundingClientRect();if(r.width<4||r.height<4||r.right<=a.left||r.left>=a.right||r.bottom<=a.top||r.top>=a.bottom)continue;
    const s=getComputedStyle(c);if(s.visibility!=='hidden'&&s.display!=='none'&&(s.opacity!=='0'||c.matches('.on,.menu,.pf-scrim,#drift')))return true;}
  return false;}
/* asked when such an element comes, goes or changes; again when its own movement is over */
const brLT=[];
function brLook(now){
  if(!IN_TAURI||!BR.open)return;for(const h of [document.body,app])for(const c of h.children)if(brAbove(c)&&!c._brw){c._brw=true;brWatch(c);}
  for(const t of brLT.splice(0))clearTimeout(t);const go=()=>brCover(!!BR.cur?.id&&brOver());
  if(now)go();else queueMicrotask(go);brLT.push(setTimeout(go,80),setTimeout(go,280));}
function brCover(on){
  if(on===BR.cover)return;BR.cover=on;clearTimeout(BR.covT);
  if(on){brCoverPic();BR.covT=setTimeout(()=>log.info('browser','covered for long',{picture:!BR.el.querySelector('.br-pic').hidden}),8000);}
  else{BR.snap=null;brPlace();if(!BR.pt?.info)setTimeout(()=>{if(!BR.cover&&!BR.pt?.info)brPic(null);},70);}}
/* The picture of the tab that shows, while its place is covered: also of one switched to meanwhile, whose view was
   hidden. A hidden view draws nothing and so gives no picture: until it came the view works out of sight (BR.snap, one
   of brPlace's live ones). A page on the screen stays there for up to 200 ms, so that its picture takes over unseen */
async function brCoverPic(){
  const t=BR.cur;if(!t?.id||t.dead)return;
  const here=()=>BR.cover&&BR.cur===t&&BR.snap===t;BR.snap=t;
  const s=BR.sent?JSON.parse(BR.sent):{};if(!(s.show&&s.id===t.id))brPlace();
  const p=brShot(t);let b=await Promise.race([p,ckSleep(200)]);if(!here())return;
  if(!b){brPlace();b=await p;if(!here())return;}
  BR.snap=null;if(b)brPic(b);else log.warn('browser','no picture of a covered page');brPlace();}
const brShot=t=>t?.id?brB().browserShot(t.id).catch(()=>null):Promise.resolve(null);
function brPic(b){const i=BR.el?.querySelector('.br-pic');if(!i)return;i.hidden=!b;if(b)i.src='data:image/jpeg;base64,'+b;else i.removeAttribute('src');}

/* ---- keys: Nova's own work while a website has the keyboard, and the browser's own in the panel ---- */
const BR_VK={Comma:188,Period:190,Slash:191,Semicolon:186,Quote:222,BracketLeft:219,BracketRight:221,Backslash:220,Minus:189,Equal:187,Backquote:192,Tab:9,Enter:13,Space:32,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Home:36,End:35,PageUp:33,PageDown:34,Insert:45,Delete:46,Backspace:8};
const brVk=c=>/^Key[A-Z]$/.test(c)?c.charCodeAt(3):/^Digit\d$/.test(c)?c.charCodeAt(5):/^F\d+$/.test(c)?111+ +c.slice(1):BR_VK[c]||0;
const BR_FIX=['F11','Ctrl+Comma','Ctrl+Period','Ctrl+Shift+KeyM','Ctrl+Shift+KeyF','Ctrl+Shift+KeyJ','Ctrl+KeyL','Ctrl+KeyT','Ctrl+KeyW'];
const brCombos=()=>[...HK_BOUND.map(x=>x[1]),...BR_FIX].flatMap(c=>c.endsWith('+Digit')?[1,2,3,4,5,6,7,8,9].map(n=>c+n):[c]).map(c=>{const p=c.split('+'),code=p.pop();
  return{code,vk:brVk(code),mods:(p.includes('Ctrl')?1:0)|(p.includes('Shift')?2:0)|(p.includes('Alt')?4:0)};}).filter(c=>c.vk);
const brKeyList=()=>brCombos().map(c=>[c.vk,c.mods]);
/* a shortcut was changed */
function brKeysNew(){if(IN_TAURI&&BR.up)desktop.nova.browserKeys(brKeyList()).catch(()=>{});}
async function brKeyFrom(m){
  const c=brCombos().find(c=>c.vk===m.vk&&c.mods===m.mods);if(!c)return;
  await desktop.nova.browserBlur().catch(()=>{});BR.keys=false;
  if(m.mods===1&&brOwn(c.code))return;
  document.body.dispatchEvent(new KeyboardEvent('keydown',{code:c.code,key:/^Key/.test(c.code)?c.code[3].toLowerCase():/^Digit/.test(c.code)?c.code[5]:c.code,ctrlKey:!!(m.mods&1),shiftKey:!!(m.mods&2),altKey:!!(m.mods&4),bubbles:true,cancelable:true}));}
/* keys: br.address br.new br.close */
function brOwn(code){
  if(code==='KeyL'){BR.el.querySelector('.br-url').focus();return true;}
  if(code==='KeyT'){brNew();return true;}
  if(code==='KeyW'){if(BR.cur)brClose(BR.cur);return true;}
  return false;}
/* keys: br.address br.new br.close br.reload br.go br.nav br.width br.note */
function brKey(e){
  const u=e.target.closest('.br-url'),plain=!e.ctrlKey&&!e.altKey&&!e.shiftKey;let did=true;
  if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&brOwn(e.code)){}
  else if(e.key==='F5'&&plain)brDo(BR.cur,'reload');
  else if(e.altKey&&!e.ctrlKey&&!e.shiftKey&&(e.key==='ArrowLeft'||e.key==='ArrowRight'))brDo(BR.cur,e.key==='ArrowLeft'?'back':'fwd');
  else if(u&&e.key==='Enter'&&!e.isComposing){const to=brWants(u.value);if(to){let t=BR.cur;if(!t){t=brTab();BR.cur=t;}u.blur();brGo(t,to).then(()=>{if(BR.cur===t)brDo(t,'focus');});}}
  else if(u&&e.key==='Escape'){u.value=BR.cur?.url||'';u.blur();}
  else if(BR.pt&&e.key==='Escape')brPoint(false);
  else if(e.target.closest('.br-note textarea')&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing)brSend();
  else did=false;
  if(did){e.preventDefault();e.stopPropagation();}}
document.addEventListener('keydown',e=>{
  if(e.target!==BR.edge)return;const d={ArrowLeft:24,ArrowRight:-24}[e.key];if(d){e.preventDefault();e.stopPropagation();if(side.br)brSettle();brWide(BR.el.offsetWidth+d);}},true);

/* ---- Point: pick something on the page, say what should change, and an agent gets it with its place ---- */
async function brPoint(on){
  const t=BR.cur,was=BR.pt;
  if(!on){if(!was)return;BR.pt=null;BR.el.querySelectorAll('.br-hl,.br-note').forEach(x=>x.remove());if(was.t.id)brB().browserPoint(was.t.id,false).catch(()=>{});
    if(!BR.cover)setTimeout(()=>{if(!BR.pt&&!BR.cover)brPic(null);},70);brPaint();brPlace();return;}
  if(!t?.id||brBusy(t))return;BR.pt={t};brPaint();
  try{await brB().browserPoint(t.id,true);}catch(e){toast('Point does not work on this page: '+brWhy(e));brPoint(false);}}
async function brPicked(t,node){
  const pt=BR.pt;if(!pt||pt.t!==t||pt.info||pt.got)return;pt.got=true;
  const [i,b]=await Promise.all([brB().browserNode(t.id,node).catch(()=>null),brShot(t)]);
  if(BR.pt!==pt)return;if(!i){pt.got=false;return;}
  brB().browserPoint(t.id,false).catch(()=>{});pt.info=i;if(b)brPic(b);
  const s=BR.stage,W=s.clientWidth,H=s.clientHeight,k=W/(i.vw||W),x=clamp(0,i.x*k,W-8),y=clamp(0,i.y*k,H-8),w=Math.min(i.w*k,W-x),h=Math.min(i.h*k,H-y);
  const hl=document.createElement('div'),n=document.createElement('div');hl.className='br-hl';hl.style.cssText=`left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  const who=brWho(t);pt.to=who[0]||null;n.className='br-note';n.setAttribute('role','dialog');n.setAttribute('aria-label','What should change here?');
  n.innerHTML=`<b>What should change here?</b><code></code><textarea aria-label="What should change here?"></textarea><div>${who.length>1?`<select aria-label="Send to">${who.map((a,j)=>`<option value="${j}">${esc(tmName(a)+', '+baseName(a.cwd))}</option>`).join('')}</select>`:''}<button class="mini" data-n="no">Cancel</button><button class="mini pri" data-n="go"></button></div>`;
  n.querySelector('code').textContent=i.text?'"'+i.text.slice(0,60)+'"':i.sel;
  const go=n.querySelector('[data-n=go]'),name=()=>{go.textContent=pt.to?'Send to '+tmName(pt.to):'Copy';};name();
  n.querySelector('select')?.addEventListener('change',e=>{pt.to=who[+e.target.value];name();});
  n.addEventListener('click',e=>{const a=e.target.closest('[data-n]')?.dataset.n;if(a==='no')brPoint(false);else if(a==='go'&&(e.isTrusted||!IN_TAURI))brSend();});
  s.append(hl,n);const nh=n.offsetHeight,nw=n.offsetWidth;n.style.left=clamp(8,x,Math.max(8,W-nw-8))+'px';n.style.top=(y+h+12+nh<H?y+h+12:y-nh-12>0?y-nh-12:Math.max(8,H-nh-8))+'px';
  brPlace();if(IN_TAURI)await desktop.nova.browserBlur().catch(()=>{});n.querySelector('textarea').focus();}
/* who can get it: the agents of the page's own project first, then the one in front */
function brWho(t){
  const port=(()=>{try{return +new URL(t.url).port;}catch{return 0;}})(),top=port&&SV.b?svState().servers.find(s=>s.port===port)?.top:null,z=a=>+a.el.style.zIndex||0;
  const l=tiles.filter(a=>(a.kind==='agent'||a.ai)&&a.sess&&a.state!=='dead'&&a.ag?.st!=='ended'&&!a.el.classList.contains('closing')&&(!a.tm||a.tm==='builder'||ttOf(a)?.role==='builder'));
  const near=a=>top&&within(a.cwd,top)?1:0;return l.sort((a,b)=>near(b)-near(a)||z(b)-z(a));}
async function brSend(){
  const pt=BR.pt,i=pt?.info;if(!i)return;const say=BR.el.querySelector('.br-note textarea').value.replace(/\s+/g,' ').trim(),to=pt.to;
  if(!say){BR.el.querySelector('.br-note textarea').focus();return;}
  const text=(`On the page ${i.url}, at ${i.sel}${i.text?` (it says "${i.text}")`:''}: ${say}`).replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
  if(!to){navigator.clipboard?.writeText(text).then(()=>toast('Copied. Paste it to your agent')).catch(()=>toast('Copy was blocked'));brPoint(false);return;}
  /* a question on its screen would take the words as an answer */
  if(!tiles.includes(to)||to.state==='dead'){toast(tmName(to)+' has closed');return;}
  if(to.kind==='agent'){ckApply(to,AGP.screen(ckLines(to)));}
  if((to.ag?.st||to.aiSt)==='waiting'||to.tmWait||tmTrust(to)){toast(tmName(to)+' is asking you something. Answer it first, then send');return;}
  brPoint(false);to.sess.write(picText(to,text,text));if(to.kind==='agent')ckTyped(to,text.slice(0,64));await ckSleep(90);to.sess.write('\r');
  if(to.kind==='agent')ckSoon(to,500);ping(to);toast('Sent to '+tmName(to)+' in '+baseName(to.cwd));log.info('browser','a note was sent',{to:tmAi(to)});}

/* ---- the demo: two made-up pages, no network ---- */
const BR_DEMO=(()=>{
  let n=0,on=null;const P=new Map(),say=m=>setTimeout(()=>on?.(m),0);
  const app_='<header><b>Nebula</b><a>Pricing</a><a>Sign up</a></header><main><h1>Sign in</h1><p>Good to see you again.</p><label>Email<input></label><label>Password<input type="password"></label><button class="go">Sign in</button></main>';
  const css='<style>:host{all:initial}*{box-sizing:border-box}.pg{height:100%;overflow:auto;background:#fff;color:#20222c;font:15px/1.5 "Segoe UI",system-ui,sans-serif}header{display:flex;gap:20px;align-items:center;padding:15px 26px;border-bottom:1px solid #e8e8ee}header b{margin-right:auto}main{max-width:350px;margin:46px auto;padding:0 18px}h1{font-size:27px;line-height:1.2;margin:0 0 6px}p{color:#5b5e6d;margin:0 0 22px}label{display:block;font-weight:600;margin-bottom:14px}input{display:block;width:100%;height:42px;margin-top:6px;padding:0 13px;border:1px solid #c9cad5;border-radius:9px;font:inherit}.go{width:100%;height:44px;border:0;border-radius:9px;background:#4b45d6;color:#fff;font:600 15px "Segoe UI"}.pick *{cursor:crosshair}.pick :is(h1,p,label,.go,header b,header a):hover{outline:2px solid #0a6cff;outline-offset:3px}</style>';
  const tell=(id,load)=>{const p=P.get(id);if(p)say({k:'tab',id,url:p.h[p.i],title:/localhost/.test(p.h[p.i])?'Nebula':brHost(p.h[p.i]),back:p.i>0,fwd:p.i<p.h.length-1,loading:!!load});};
  const go=(id,u)=>{const p=P.get(id);p.h.length=p.i+1;p.h.push(u);p.i++;p.v++;tell(id,true);setTimeout(()=>tell(id),250);};
  return{async browserStart(f){on=f;},async browserOpen(u){const id=++n;P.set(id,{h:[],i:-1,v:0});if(u)go(id,u);return id;},
    async browserGo(id,w,u){const p=P.get(id);if(!p)return;if(w==='url')go(id,u);else if(w==='back'&&p.i>0||w==='fwd'&&p.i<p.h.length-1){p.i+=w==='back'?-1:1;p.v++;tell(id);}else if(w==='reload'){p.v++;tell(id);}},
    async browserClose(id){P.delete(id);},async browserShot(){return null;},
    async browserPoint(id,v){const h=BR.el.querySelector('.br-demo').shadowRoot?.querySelector('.pg');if(!h)return;h.classList.toggle('pick',v);h.onclick=v?e=>{e.preventDefault();BR_DEMO.at=e.target;on({k:'node',id,node:1});}:null;},
    async browserNode(id){const e=BR_DEMO.at,r=e.getBoundingClientRect(),s=BR.stage.getBoundingClientRect();return{x:r.x-s.x,y:r.y-s.y,w:r.width,h:r.height,vw:s.width,vh:s.height,sel:e.tagName.toLowerCase()+(e.className?'.'+e.className:''),text:(e.innerText||'').trim().slice(0,160),url:P.get(id).h[P.get(id).i]};},
    async browserAct(id,ok,a){if(a.what==='open')await this.browserGo(id,'url',a.url);return{text:'Page: Nebula',at:ok};},async browserClear(){},
    paint(el,t){const p=t&&P.get(t.id);el.hidden=!p;if(!p)return;const s=t.id+':'+p.v;if(el._s===s)return;el._s=s;const r=el.shadowRoot||el.attachShadow({mode:'open'}),u=p.h[p.i]||'';
      r.innerHTML=css+'<div class="pg">'+(/localhost|127\.0\.0\.1/.test(u)?app_:'<main><h1></h1><p>This is a demo of Nova, so it does not open websites. The installed Nova does.</p></main>')+'</div>';if(!/localhost|127\.0\.0\.1/.test(u))r.querySelector('h1').textContent=brHost(u);}};})();
/* Settings > Browser: everything websites and the panel kept */
async function brClear(){
  if(await askChoice('Clear browsing data?','You are signed out of every website in Nova\'s browser, and its saved passwords and Recent are deleted. Your own browser is not touched.',[['cancel','Cancel'],['clear','Clear',true]],PF.el||surface)!=='clear')return;
  try{if(IN_TAURI){await brUp();await desktop.nova.browserClear();}BR.rec=[];brSave();brPaint();toast('Browsing data cleared');log.info('browser','data cleared');}
  catch(e){toast('Could not clear it: '+brWhy(e),5000);log.warn('browser','clear failed',{reason:brWhy(e)});}}
