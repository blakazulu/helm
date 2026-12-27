/* ---- Nova AI's moves: scroll and right-click menus ----
   The scroll move (spec "Nova AI uses all of Nova", piece 1). seeScan lists every scroll area that can scroll as a control
   of kind scroll, named by what it holds (SEE_SCROLLS), its state the place it is at (seeScrollAt: "Page 4 of 12",
   "Rows 40 to 62 of 180", "At the top", "At the bottom", "About 40% down"). use_app scroll moves one with scrollBy or
   scrollTo (instant, so the answer is where it ended), by a page (a view's height less a tenth), a line or n pages;
   at the end already it says so and nothing moves. The scroll handlers stay as they are: QSB sees the scroll event
   and draws its bar as for a wheel. A terminal is scrolled by nova_action term.scroll and a preview frame's page is
   another document: both are refused with the way that works. Never logged: the area's name. */
const SEE_SCROLLS=[
  {sel:'#tree',name:()=>'sidebar files'},
  {sel:'#deck-list',name:()=>'sidebar projects'},
  {sel:'.pdfv',name:()=>'PDF pages'},
  {sel:'.sp-vs,.sp-names',name:()=>'search results'},
  {sel:'.pf-nav',minor:true,name:el=>el.closest('.ccs')?'control center sections':el.closest('.ck-ship')?'ship projects':'Settings sections'},
  {sel:'.nv-list',minor:true,name:()=>'voices'},
  {sel:'[data-nv=personas]',minor:true,name:()=>'personas'},
  {sel:'.cp-list',name:()=>'recent Claude sessions'},
  {sel:'.ns-bi',name:()=>'Nova AI card'},
  {sel:'.ns-wb-ul',name:()=>'Web results'},
  {sel:'.ns-nw-sc',name:()=>'News story'},
  {sel:'.menu',name:()=>'menu items'},
  {sel:'.dlg p',name:()=>'question text'},
  {sel:'.dlg pre',minor:true,name:()=>'question detail'},
  {sel:'.am-p',name:()=>'models panel'},
  {sel:'.mdrop',name:()=>'Machine dropdown'},
  {sel:'.wk-d',minor:true,name:()=>'what runs under Claude'},
  {sel:'.ck-files',minor:true,name:()=>'changed files'},
  {sel:'.ck-step .co',minor:true,name:()=>'step output'},
  {sel:'.sp-code',minor:true,name:()=>'search preview'},
  /* replace in files: the review's changes (the region's main area while it shows) and its file list */
  {sel:'.sp-rhunks',name:()=>'changes to review'},
  {sel:'.sp-rl',minor:true,name:()=>'files to change'},
  {sel:'.mx .jlog,.mx .wdiff',minor:true,name:()=>'job or watch log'},
  {sel:'.wv-sb,.wv-list,.wv-rm',name:()=>'preview strip'},
  {sel:'.wn-body',name:()=>"what's new"},
  {sel:'.ck-tray',minor:true,name:()=>'question tray'},
  {sel:'#strip .items',name:()=>'window bar'},
  {sel:'.ed textarea',name:()=>'file editor'},
  {sel:'.pf-body',name:el=>el.closest('.ccs')?'control center section':el.closest('.ck-ship')?'ship section':'Settings section'},
  {sel:'.ck-body',name:()=>'cockpit tab'},
  /* the Inspector's body is clipped to nothing while the panel is closed */
  {sel:'.insp-in',minor:true,name:()=>'Inspector',ok:el=>el.parentElement.offsetWidth>8},
  {sel:'.ab-pick',name:()=>'private repos'},
  {sel:'.ab-diff .sbs',minor:true,name:()=>'what a restore changes'},
  {sel:'.md,.diff,.sbs,.docv,.grid',name:()=>'file'},
  {sel:'.dk-body',name:()=>'dock window'},
  {sel:'.nd-b',name:()=>'What Nova AI did'}];
const seeScrollable=el=>el.scrollHeight-el.clientHeight>1||el.scrollWidth-el.clientWidth>1;
const seeScrollShown=(el,S)=>seeShown(el)&&!el.closest(SEE_OUT)&&seeScrollable(el)&&(!S.ok||S.ok(el));
/* every shown element that scrolls (overflow auto or scroll, with more to see) and is not in SEE_OUT, with its SEE_SCROLLS
   name or '': the coverage test (e2e/tests/nova-coverage.spec.ts) fails on one without a name, so a new scroll area
   needs a SEE_SCROLLS row. Walks the whole page: for that test only, never per frame */
function seeScrollAreas(){
  const out=[];
  for(const el of document.body.querySelectorAll('*')){
    if(el.scrollHeight-el.clientHeight<=1)continue;
    if(!/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)||!seeShown(el)||el.closest(SEE_OUT))continue;
    const S=SEE_SCROLLS.find(s=>el.matches(s.sel)&&seeScrollShown(el,s));
    out.push({el,name:S?ndCut(S.name(el),NOVA_SEE_NAME):''});
  }
  return out;
}
/* where a scroll area is: the page of a PDF (the one at the middle of the view, as the viewer's page box counts it),
   the sidebar's rows in view, else the top, the bottom or a percent */
function seeScrollAt(el){
  const max=el.scrollHeight-el.clientHeight;
  if(el.classList.contains('pdfv')){
    const pg=[...el.children].filter(c=>c.classList.contains('pg')),N=pg.length;
    if(N){let a=0;
      if(el.scrollTop+el.clientHeight<el.scrollHeight-2){const y=el.scrollTop+el.clientHeight*.5;let b=N-1;
        while(a<b){const m=(a+b+1)>>1;if(pg[m].offsetTop<=y)a=m;else b=m-1;}}
      else a=N-1;
      return 'Page '+(a+1)+' of '+N;}}
  if(el.id==='tree'){
    const rs=visRows(),n=rs.length,r=el.getBoundingClientRect();
    if(n){
      /* the rows are in order down the page: the first whose bottom is under the top, the last whose top is above the bottom */
      let lo=0,hi=n;while(lo<hi){const m=(lo+hi)>>1;if(rs[m].getBoundingClientRect().bottom>r.top+1)hi=m;else lo=m+1;}
      const first=lo;hi=n;while(lo<hi){const m=(lo+hi)>>1;if(rs[m].getBoundingClientRect().top<r.bottom-1)lo=m+1;else hi=m;}
      if(lo>first)return 'Rows '+(first+1)+' to '+lo+' of '+n;}}
  if(max<=1||el.scrollTop<=1)return 'At the top';
  if(el.scrollTop>=max-1)return 'At the bottom';
  return 'About '+Math.round(100*el.scrollTop/max)+'% down';
}
/* direction: up, down, top or bottom; amount: 'page', 'line' or a number of pages. Answers where it is now */
async function seeScroll(el,direction,amount){
  const max=el.scrollHeight-el.clientHeight;
  if(max<=1)return 'It does not scroll up or down.';
  const down=direction==='down'||direction==='bottom';
  if(down?el.scrollTop>=max-1:el.scrollTop<=1)return 'Already at the '+(down?'bottom':'top')+'.';
  if(direction==='top')el.scrollTo({top:0,behavior:'instant'});
  else if(direction==='bottom')el.scrollTo({top:max,behavior:'instant'});
  else{const page=Math.max(40,el.clientHeight*.9),by=amount==='line'?48:amount==='page'?page:page*amount;
    el.scrollBy({top:down?by:-by,behavior:'instant'});}
  await seeFrame();await seeFrame();
  return seeScrollAt(el);
}
const SEE_DIRS=['up','down','top','bottom'];
/* the regions that are not a layer over the board: a bare scroll with nothing on top goes by the front window */
const SEE_NOT_TOP=['sidebar','window','cockpit','bars','other'];
const SEE_SCROLL_TERM='Nova AI scrolls a terminal with nova_action term.scroll.',SEE_SCROLL_FRAME='Nova does not scroll the page inside a preview.';
/* use_app scroll: the area a ref or name picks, else the only one in where's region (or in front of Nova); {x} or {error} */
function seeScrollFind(a){
  const where=novaStr(a.where);
  if(novaStr(a.ref)||novaStr(a.name)){
    const f=seeFind(a,'scroll');if(f.error)return f;
    return f.x.kind==='scroll'?f:{error:seeQ(f.x.name)+' does not scroll. Call see_app and use a scroll area.'};}
  const s=seeScan({rows:true});
  let gs=seeWhere(s,where);if(gs?.error)return gs;
  if(s.modal)gs=(gs||[s.modal]).filter(g=>g===s.modal);
  let cands=seeCtrls(gs||seeDefault(s)).filter(c=>c.kind==='scroll');
  if(!where){
    /* nothing named: a sheet, menu, peek or search bar on top is the one meant; else a terminal or a preview in front is
       refused with its way (never another area instead, such as the sidebar) */
    const top=cands.filter(c=>!SEE_NOT_TOP.includes(c.g.R.id));
    if(top.length)cands=top;
    else if(hkLive(front)&&front.term)return{error:SEE_SCROLL_TERM};
    else if(hkLive(front)&&front.kind==='preview')return{error:SEE_SCROLL_FRAME};}
  if(!cands.length)return{error:'Nothing '+(where?'there':'Nova shows')+' scrolls right now.'};
  /* a file with its Inspector open: the file's own area is the one meant, the Inspector's by its name */
  /* a region's main area (a sheet's body, a file) is the one meant; the lists and panels inside or beside it (SEE_SCROLLS minor) by their names */
  if(cands.length>1&&cands.filter(c=>!c.minor).length===1)cands=cands.filter(c=>!c.minor);
  if(cands.length>1)return{error:'More than one area scrolls. Which one?',choices:cands.slice(0,10).map(c=>seeRef(c.el)+': '+c.name+' in '+c.g.short)};
  return{x:cands[0],s};
}
/* use_app {action:'scroll'}: {ok,said} or {error, choices?} */
async function seeUseScroll(a,ctx){
  const dir=novaStr(a.direction).toLowerCase()||'down';
  if(!SEE_DIRS.includes(dir))return{error:'Say up, down, top or bottom.'};
  const am=String(a.amount??'').trim().toLowerCase();let amount='page';
  if(am==='line')amount='line';
  else if(am&&am!=='page'){amount=parseFloat(am);if(!(amount>0&&amount<=50)||!/^[\d.]+(?:\s*pages?)?$/.test(am))return{error:'Say page, line or a number of pages.'};}
  /* a terminal or a preview named instead of an area: refused with the way that works */
  if(!novaStr(a.ref)){
    const said=novaStr(a.where)||novaStr(a.name),w=said?novaWins(said,false):null;
    if(SEE_TERMY.test(novaStr(a.name)+' '+novaStr(a.where))||(w&&!w.error&&w.ts[0]?.term))return{error:SEE_SCROLL_TERM};
    if(w&&!w.error&&w.ts[0]?.kind==='preview')return{error:SEE_SCROLL_FRAME};}
  const f=seeScrollFind(a);if(f.error)return f;
  const el=f.x.el,m=seeModal();
  if(m&&!m.contains(el))return{error:novaBusy};
  if(ctx)ctx.win=tiles.find(t=>t.el.contains(el))||null;
  const said=await seeScroll(el,dir,amount);
  if(ctx?.cancelled)return novaOff;
  return{ok:true,said};
}
/* the folder see_app {folder} names: the path from the sidebar folder, else a project's name and the rest, else the
   name of a folder the sidebar lists. Reveals it (a hidden sidebar comes back) and opens it. {row} or {error, choices?} */
async function seeFolderOpen(folder,ctx){
  const sep=FS.sep,top=String(rootPath).replace(/[\\/]+$/,'');
  const q=folder.replace(/\\/g,'/').replace(/^\.?\/+|\/+$/g,'');
  const abs=/^(?:[a-z]:|~)?\//i.test(folder.replace(/\\/g,'/'))&&within(folder,rootPath);
  const segs=q.split('/').filter(Boolean);if(!segs.length)return{error:'Say which folder.'};
  if(sideGone()){setHidden(false);if(SIDE.collapsed)setCollapsed(false);}
  const tries=[];
  if(abs)tries.push(folder);
  tries.push(top+sep+segs.join(sep));
  /* sideReveal brings the folder's own row into view: a folder already open, with some of it in view, keeps the place
     the sidebar was scrolled to (after a scroll the next call lists the next rows); one out of view is revealed */
  const shown=r=>{const li=r?.parentElement;if(!li)return false;const a=li.getBoundingClientRect(),b=$('#tree').getBoundingClientRect();
    return a.height>0&&a.bottom>b.top+1&&a.top<b.bottom-1;};
  const done=async p=>{
    /* the Fleet Deck: a project is its drawer; a folder in one opens in place there, as below */
    if(DECK?.on){const top=deckTopOf(p);if(!top)return null;
      if(FS.norm(top)===FS.norm(p)){await deckStep(top,'','reveal');await seeFrame();return{list:$('#tree')};}}
    const tree=$('#tree'),st=tree.scrollTop,r0=rowFor(p),was=!!r0?.classList.contains('open')&&shown(r0);
    if(!await sideReveal(p).catch(()=>false))return null;
    if(was)tree.scrollTop=st;
    const row=rowFor(p);if(!row)return null;
    if(!row.classList.contains('dir'))return{error:seeQ(baseName(p))+' is a file, not a folder.'};
    await row._open?.();
    /* its rows slide open: read and scrolled only once they have their places (at most half a second) */
    const li=row.parentElement;await Promise.race([Promise.all((li.getAnimations?.({subtree:true})||[]).filter(a=>a.effect?.getComputedTiming().endTime<1000).map(a=>a.finished.catch(()=>{}))),ckSleep(500)]);
    await seeFrame();return{row};};
  for(const p of tries){const r=await done(p);if(r)return r;}
  if(ctx?.cancelled)return novaOff;
  /* a folder the sidebar already lists, by its name (in the Fleet Deck: the drawer's own folder too) */
  if(segs.length===1&&DECK?.on){const lv=deckLevelPath();if(lv&&baseName(lv).toLowerCase()===segs[0].toLowerCase()){await seeFrame();return{list:$('#tree')};}}
  if(segs.length===1){
    const same=[...document.querySelectorAll('#tree .row.dir,#deck-list .pcard')].filter(r=>baseName(r.dataset.path).toLowerCase()===segs[0].toLowerCase());
    if(same.length>1)return{error:'More than one folder is called that. Which one?',choices:same.slice(0,10).map(r=>pathTail(r.dataset.path))};
    if(same.length){const r=await done(same[0].dataset.path);if(r)return r;}}
  /* a project by name, then the rest of the path inside it */
  const pr=await novaMatch('project',segs[0],null,ctx);
  if(pr.choices)return pr;
  if(pr.item){const r=await done(pr.item+(segs.length>1?sep+segs.slice(1).join(sep):''));if(r)return r;}
  return{error:'The sidebar has no folder '+seeQ(folder)+' (a filter may hide it). Say its name or its path from the sidebar folder.'};
}
/* The right-click move (spec "Nova AI uses all of Nova", piece 1). use_app menu sends a control what a right-click sends
   (seeMenuOpen) and answers the menu that opened as see_app's menu line, its items with refs; with item it picks
   there by name, and each next item in the sub-menu the pick opened (Switch branch, Merge into). Without a control
   it works on the menu that is open (one a press opened, as the window git chip's). A pick is a press: NOVA_PRESS_NEVER
   refuses, NOVA_PRESS_ASK waits for the user's spoken approval (the item's data-mid), a window it closes closes into
   Nova AI (NOVA.pressing), and an item Nova asks about (Delete) still asks on screen. An item that is not there presses
   nothing. Never logged: the control's or the items' names. */
/* the wait for a sub-menu: its items may need git (the branches) */
const NOVA_SUB_WAIT=5000;
const SEE_MENU_R=SEE_REGIONS.find(R=>R.id==='menu');
/* an open menu as an outline group (as seeScan's, read from the menu itself, so a menu still fading in counts) */
function seeMenuGroup(m){
  const g={R:SEE_MENU_R,el:m,label:SEE_MENU_R.name(m),short:SEE_MENU_R.short(m),info:'',ctrls:[],answers:0};
  for(const c of m.querySelectorAll(SEE_CTRL)){
    if(c.parentElement?.closest('button,a[href]')||!c.getClientRects().length)continue;
    const x=seeCtrl(c);if(x.name){x.g=g;g.ctrls.push(x);}}
  return g;
}
const seeMenuOn=el=>!!el?.isConnected&&!!(menu?.contains(el)||subMenu?.contains(el));
/* a folder's dev server items join its menu late (svMenuItems): waited for, at most NOVA_USE_WAIT */
async function seeMenuLate(m,ctx){if(m._late)await Promise.race([m._late.catch(()=>{}),ckSleep(novaLeft(ctx,NOVA_USE_WAIT))]);}
/* a right-click on el at its center, the path a mouse's takes (#tree's handler, the bar's stripMenu, the board,
   #files-btn, novaMenuAt); a sidebar row out of sight is brought into view first. The menu that opened, or {error} */
async function seeMenuOpen(el,ctx,name){
  const row=el.matches('#tree .row')?el:null;
  if(row){const tr=$('#tree').getBoundingClientRect(),r=row.getBoundingClientRect();
    if(r.top<tr.top||r.bottom>tr.bottom)await sideReveal(row.dataset.path).catch(()=>false);}
  if(!el.isConnected)return{error:'That control is not shown any more. Call see_app again.'};
  /* a right-click elsewhere closes an open menu first (as the mouse's press does), so the menu after it is el's */
  if(!seeMenuOn(el))closeMenu(true);
  const m0=menu,s0=subMenu,r=el.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
  const e=new MouseEvent('contextmenu',{bubbles:true,cancelable:true,composed:true,view:window,clientX:cx,clientY:cy,screenX:cx,screenY:cy,button:2,buttons:2});
  el.dispatchEvent(e);
  /* a menu may open late (a file's menu reads what it can run first); nothing took the event: none comes */
  const end=performance.now()+novaLeft(ctx,NOVA_USE_WAIT);let m=null;
  for(;;){
    m=subMenu&&subMenu!==s0&&subMenu.isConnected?subMenu:menu&&menu!==m0&&menu.isConnected?menu:null;
    if(m||!e.defaultPrevented||ctx.cancelled||performance.now()>=end)break;
    await seeFrame();}
  if(!m)return{error:seeQ(name||seeCtrl(el).name||'That')+' has no right-click menu.'};
  await seeMenuLate(m,ctx);
  return m;
}
/* use_app {action:'menu'}: {ok, outline}, the pick's answer, or {error, choices?} */
async function seeUseMenu(a,ctx){
  const items=(Array.isArray(a.item)?a.item:[a.item]).map(novaStr).filter(Boolean).slice(0,4);
  const named=!!(novaStr(a.ref)||novaStr(a.name)),w=novaStr(a.where).toLowerCase().replace(/^the\s+/,'');let m,gs;
  if(!named&&(!w||w==='menu')){
    if(!menu?.isConnected)return{error:'No menu is open. Say what to right-click: a ref from see_app, or its name.'};
    if(seeModal())return{error:novaBusy};
    m=menu;gs=[menu];if(subMenu?.isConnected)gs.unshift(subMenu);
    await seeMenuLate(m,ctx);}
  else{
    /* a control, else where's region itself (the window bar, the sidebar) */
    let el,name='';
    if(named){const f=seeFind(a,'menu');if(f.error)return f;el=f.x.el;}
    else{const s=seeScan();let g=seeWhere(s,a.where);if(g?.error)return g;
      /* "window bar" among the bars: the one by that name */
      if(g.length>1)g=g.filter(x=>x.label.toLowerCase()===w);
      if(g.length!==1)return{error:'Say which control to right-click: a ref from see_app, or its name.'};
      el=g[0].el;name=g[0].short;}
    const q=seeModal();
    if(q&&!q.contains(el))return{error:novaBusy};
    /* a terminal's right-click pastes */
    if(el.closest('.xterm'))return{error:SEE_TERM};
    if(ctx)ctx.win=tiles.find(t=>t.el.contains(el))||null;
    m=await seeMenuOpen(el,ctx,name);if(m.error)return m;gs=[m];}
  if(ctx.cancelled)return novaOff;
  if(!items.length)return{ok:true,outline:seeText(null,gs.map(seeMenuGroup),true).text};
  let g=seeMenuGroup(m);
  /* the open sub-menu has the first item: the pick is there */
  if(!named&&gs.length>1){const sg=seeMenuGroup(gs[0]);if(seeHits(items[0],sg.ctrls).length)g=sg;}
  for(let i=0;i<items.length;i++){
    const last=i===items.length-1,hits=seeHits(items[i],g.ctrls);
    if(!hits.length)return{error:'No item '+seeQ(items[i])+' in that menu; nothing was pressed. Its items: '+ndCut(g.ctrls.map(c=>c.name).join(', '),300).replace(/[^.]$/,'$&.')};
    if(hits.length>1)return{error:'More than one item is called that. Which one?',choices:hits.slice(0,10).map(c=>seeRef(c.el)+': '+c.name+' in '+c.g.short)};
    const x=hits[0],el=x.el,q=seeQ(x.name);
    const never=seeNever(el,'press');if(never)return{error:never};
    if(x.st.includes('disabled'))return{error:q+' is turned off right now.'};
    if(!el.dataset.keep){
      if(!last)return{error:q+' opens no sub-menu; nothing was pressed. Say just '+q+'.'};
      let approved=false;const ask=seeAsk(x);
      if(ask){const gate=await novaApprove(ctx,ask);if(gate)return gate;approved=true;
        if(ctx.cancelled)return novaOff;
        if(!seeMenuOn(el))return{error:'That menu closed; nothing was pressed.'};}
      if(ctx.cancelled)return novaOff;
      const [r]=await seeAct('press',x,ctx,{approved,q0:seeModal()});
      return r;}
    /* an item that opens a sub-menu: pressed, then the sub-menu it opens (or what Nova says) */
    const s0=subMenu,tap=[];TOAST_TAPS.add(tap);let sub=null;
    try{
      NOVA.pressing=(NOVA.pressing||0)+1;try{seePress(el);}finally{NOVA.pressing--;}
      const end=performance.now()+novaLeft(ctx,NOVA_SUB_WAIT);
      while(!ctx.cancelled&&performance.now()<end){
        if(subMenu?.isConnected&&(subMenu!==s0||subMenu.dataset.at===el.textContent)){sub=subMenu;break;}
        if(tap.length||!seeMenuOn(el))break;
        await seeFrame();}}
    finally{TOAST_TAPS.delete(tap);}
    if(ctx.cancelled)return novaOff;
    if(!sub)return{error:tap.length?'Nova says: '+ndCut(tap[tap.length-1],200):q+' opened nothing.'};
    g=seeMenuGroup(sub);
    if(last)return{ok:true,outline:seeText(null,[g],true).text};}
}
Object.assign(NOVA_TOOLS,{
  see_app:{
    decl:{name:'see_app',description:"Lists what Nova shows now, top layer first: each region with its controls (buttons, switches, tabs, fields, selects), their state and a ref like b4 for use_app. Never terminal text or file contents.",
      parameters:{type:'object',properties:{where:{type:'string',description:'Leave out for the front of Nova; or all, a region (question, menu, settings, toast, cockpit, sidebar, search, bars, windows) or a window id or name'},
        folder:{type:'string',description:"A sidebar folder's name or its path from the sidebar folder: opens it and lists its files"}}}},
    run:async(a,ctx)=>{
      const t0=performance.now(),folder=novaStr(a.folder);let where=novaStr(a.where),sub=null;
      /* a folder: reveal and open it, then the outline is the sidebar's rows inside it */
      if(folder){const f=await seeFolderOpen(folder,ctx);if(f.error)return f;sub=f.list||f.row.nextElementSibling;where='sidebar';}
      const s=seeScan({rows:folder?true:/^(?:the\s+)?(?:sidebar|files)$/i.test(where)});
      const w=seeWhere(s,where);if(w?.error)return w;
      if(w?.length===1&&ctx)ctx.win=seeWin(w[0].el)||null;
      /* the folder's rows from the first one in view down: after a scroll the next call brings the next rows */
      if(sub){const top=$('#tree').getBoundingClientRect().top+1;
        for(const g of w)g.ctrls=g.ctrls.filter(x=>x.kind==='scroll'||(x.kind==='row'&&sub.contains(x.el)&&x.el.getBoundingClientRect().bottom>top));}
      const o=seeText(s,w||seeDefault(s),!!w);
      const more=sub&&/ and \d+ more/.test(o.text)?' Say scroll for more.':'';
      log.info('nova','see',{regions:(w||seeDefault(s)).length,controls:o.count,unnamed:s.unnamed,chars:o.text.length,folder:!!folder,ms:Math.round(performance.now()-t0)});
      return{ok:true,outline:o.text+more,count:o.count};}},
  use_app:{
    decl:{name:'use_app',description:"Presses, types into, picks in, switches, scrolls or right-clicks (menu) a control see_app lists, by ref or name, for what no other tool does. Scroll takes just where for a region's one scroll area. Never types into a terminal: for a shell command call show with kind command.",
      parameters:{type:'object',properties:{action:{type:'string',enum:NOVA_USE_ACTS},ref:{type:'string',description:'A ref from see_app, like b4'},
        name:{type:'string',description:"Or the control's name"},where:{type:'string',description:"The name's region or window"},
        direction:{type:'string',enum:SEE_DIRS,description:'scroll: which way (default down)'},amount:{type:'string',description:'scroll: page (default), line or a number of pages'},
        text:{type:'string',description:'type: the words'},enter:{type:'boolean',description:'type: press Enter after'},
        option:{type:'string',description:'pick: the option'},on:{type:'boolean',description:'toggle: on or off; leave out to flip'},
        item:{type:'array',items:{type:'string'},description:"menu: the item, then the sub-menu's item"}},required:['action']}},
    run:async(a,ctx)=>{
      const t0=performance.now(),act=novaStr(a.action).toLowerCase();
      const done=(r,how)=>{log.info('nova','use',{action:NOVA_USE_ACTS.includes(act)?act:'other',outcome:how,ms:Math.round(performance.now()-t0)});return r;};
      if(!NOVA_USE_ACTS.includes(act))return done({error:'Say press, type, pick, toggle, scroll or menu.'},'error');
      if(act==='scroll'){const r=await seeUseScroll(a,ctx);return done(r,r.error?(r.choices?'ask':'error'):'ok');}
      if(act==='menu'){const r=await seeUseMenu(a,ctx);return done(r,r.needs_approval||r.choices?'ask':r.error?'error':'ok');}
      const f=seeFind(a,act);
      /* "type ls in the terminal": a terminal or Claude window named (no field of that name) is refused with the way
         that works */
      if(act==='type'&&!novaStr(a.ref)&&(f.error||f.x.kind!=='field')){
        const said=novaStr(a.where)||novaStr(a.name),w=said?novaWins(said,false):null;
        if(SEE_TERMY.test(novaStr(a.name)+' '+novaStr(a.where))||(w&&!w.error&&w.ts[0]?.term))return done({error:SEE_TERM},'refused');}
      if(f.error)return done(f,'error');
      const x=f.x,el=x.el,q=seeQ(x.name);
      if(ctx)ctx.win=tiles.find(t=>t.el.contains(el))||null;
      const m=seeModal();if(m&&!m.contains(el))return done({error:novaBusy},'refused');
      const never=seeNever(el,act);if(never)return done({error:never},'refused');
      if(x.kind==='scroll')return done({error:q+' is a scroll area; say scroll.'},'error');
      if(x.st.includes('disabled'))return done({error:q+' is turned off right now.'},'error');
      if(act==='type'&&x.kind!=='field')return done({error:q+' is not a text field.'},'error');
      if(act==='pick'&&x.kind!=='select')return done({error:q+' is not a select box; press the option by its name.'},'error');
      if(act==='toggle'&&x.kind!=='switch'&&x.kind!=='checkbox')return done({error:q+' is not a switch.'},'error');
      let want=null,opt=null;const text=act==='type'?String(a.text??'').slice(0,2000):null;
      if(act==='toggle'){
        const on=x.st.includes('on');
        if(a.on!=null&&a.on!==''){want=novaBool(a.on);if(want==null)return done({error:'Say on or off.'},'error');}else want=!on;
        if(on===want)return done({ok:true,said:q+' is '+(want?'on':'off')+' already.'},'ok');}
      if(act==='pick'){
        const os=[...el.options].filter(o=>!o.disabled);
        const p=novaPick(novaStr(a.option),os.map(o=>({names:[o.text,o.value],label:seeClean(o.text),v:o})));
        if(p.error)return done(p.choices?{error:novaStr(a.option)?'More than one option fits. Which one?':'Say which option.',choices:p.choices}:{error:q+' has no option '+seeQ(a.option)+'.'},'error');
        opt=p.item;if(el.value===opt.value)return done({ok:true,said:q+' is '+seeQ(opt.text)+' already.'},'ok');}
      let approved=false;
      if(act==='press'||act==='toggle'){
        const ask=seeAsk(x);
        if(ask){const g=await novaApprove(ctx,ask);if(g)return done(g,g.needs_approval?'ask':'error');approved=true;
          if(ctx.cancelled)return done(novaOff,'error');
          /* what the approval was for must still be what the press does (the ticks, the plan, the file) */
          if(seeAsk(x)?.key!==ask.key)return done({error:'What that press does changed while it waited, so nothing was pressed. Ask again.'},'error');
          const m2=seeModal();if(!seeShown(el)||(m2&&!m2.contains(el)))return done({error:'That control is not shown any more; nothing was pressed.'},'error');}}
      if(ctx.cancelled)return done(novaOff,'error');
      const [r,how]=await seeAct(act,x,ctx,{approved,q0:m,want,text,opt,enter:novaBool(a.enter)===true});
      return done(r,how);}}});

