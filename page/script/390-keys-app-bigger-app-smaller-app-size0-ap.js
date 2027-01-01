/* keys: app.bigger app.smaller app.size0 app.wheelsize app.escape app.menu-keys */
/* keys: agent.panel agent.next agent.next-term
   The cockpit's keys. Ctrl+. (by the key's position) works everywhere, terminals included: shells and Claude Code
   have no use for it, and xterm sends nothing for it. Ctrl+J stays the terminal's while a terminal has the focus
   (a new line in Claude Code, Enter in shells); Ctrl+Shift+J works there too. From the keyboard the panel shows and
   hides at once, with no motion. */
function ckKey(e){
  if(!e.ctrlKey||e.altKey||e.metaKey||SH.el)return false;
  if(!e.shiftKey&&(e.code==='Period'||((!e.code||e.code==='Unidentified')&&e.key==='.'))){e.preventDefault();e.stopPropagation();if(!e.repeat)HK_RUN['agent.panel']();return true;}
  if(e.code==='KeyJ'||((!e.code||e.code==='Unidentified')&&(e.key==='j'||e.key==='J'))){
    if(!e.shiftKey&&e.target?.closest?.('.xterm'))return false;
    e.preventDefault();e.stopPropagation();if(!e.repeat)HK_RUN['agent.next']();return true;}
  return false;
}
/* keys: win.new win.claude win.close win.fold win.minimize win.max win.next win.prev win.jump win.grid win.cols win.rows win.cascade win.focus win.free agent.inbox
   The window, layout and Needs you keys, each read from its bound combo (hkGet), by the key's position (the
   Hebrew layout too) and never with AltGr (no combo has Ctrl+Alt). Taken everywhere, terminals included (the
   defaults are Ctrl+Shift keys, which xterm sends nothing for), except a combo a terminal needs: inside a
   terminal that one stays the shell's. Not while Settings, the Control center, the Ship sheet or a question is
   up. Layouts glide on arrange's springs, as from the bar's menu; nothing else moves. */
const HK_RUN={
  'win.new':()=>newTerm(),
  'win.claude':()=>{aiOpenFirst();},
  /* keys: app.drift */
  'app.drift':()=>drToggle(),
  /* keys: app.nova */
  'app.nova':()=>novaKey(),
  'win.close':()=>hkClose(),
  /* fold, minimize and fill are the group's while a team with several builders is in front (ttUp, part 3244) */
  'win.fold':()=>{if(!ttUp())return hkOn(t=>{const was=t.el.classList.contains('min');fold(t);
    if(was)hkFocus(t);else if(t.el.contains(document.activeElement))document.activeElement.blur();});ttMode('fold');if(TT.mode!=='fold')ttKeys();},
  'win.minimize':()=>ttUp()?ttMode('min'):hkOn(t=>{if(canMin(t))minimize(t,true);else{fold(t);if(t.el.contains(document.activeElement))document.activeElement.blur();}}),
  'win.max':()=>ttUp()?ttMode('fill'):hkOn(t=>t.el.querySelector('.l-max').click()),
  'win.next':()=>hkStep(1),
  'win.prev':()=>hkStep(-1),
  'win.jump':n=>{const t=hkOrder()[n-1];if(t)hkShow(t);else toast('No window '+n);},
  'win.grid':()=>arrange('grid'),'win.cols':()=>arrange('cols'),'win.rows':()=>arrange('rows'),'win.cascade':()=>arrange('cascade'),'win.focus':()=>arrange('focus'),'win.free':()=>layFree(),
  'agent.inbox':()=>{ckPanel(true,true);ckTab('need');for(const p of document.querySelectorAll('.ck-pane.in'))p.classList.remove('in');
    document.querySelector('.ck-tabs [data-v=need]')?.focus({preventScroll:true});},
  /* keys: br.toggle */
  'br.toggle':()=>brToggle(),
  /* keys: win.foldall */
  'win.foldall':()=>hkFoldAll(),
  /* keys: claude.list */
  'claude.list':()=>{if(cpAnchor){closeCPop();return;}if(NARROW.matches)$('#app').classList.add('show-side');
    /* a hidden sidebar: the list opens from the sidebar shown as a peek over the board, which stays while the list does */
    if(sideGone())rp.show();
    openCPop(SIDE.collapsed&&!NARROW.matches&&!sideGone()?$('#rail-claude'):$('#claude-drop'));},
  /* keys: win.git */
  'win.git':()=>hkOn(t=>{if(!t.wg||!wgRepo(t)?.branch){toast('No git repository in this window');return;}if(t.mz)jump(t,true);wgMenu(t);}),
  /* keys: win.mockups */
  'win.mockups':()=>hkOn(t=>hkMockups(t)),
  /* keys: ship.open */
  'ship.open':()=>openShip('all'),
  /* keys: agent.servers */
  'agent.servers':()=>{ckPanel(true,true);ckTab('servers');for(const p of document.querySelectorAll('.ck-pane.in'))p.classList.remove('in');
    document.querySelector('.ck-tabs [data-v=servers]')?.focus({preventScroll:true});},
  /* keys: side.focus-list */
  'side.focus-list':()=>hkSideList(),
  /* the Fleet Deck's Back and Forward (part 406); nothing with the old tree */
  'side.back':()=>{if(DECK?.on)deckBack();},'side.forward':()=>{if(DECK?.on)deckForward();},
  /* keys: win.talk */
  'win.talk':()=>IN_TAURI?hkOn(t=>{if(t.kind!=='agent'){toast('Talk works in a Claude window');return;}
    if(!t.mic||t.state==='dead'){toast('Talk is not ready in this window yet');return;}if(t.mz)jump(t,true);micClick(t,true);}):toast('Talk to Claude needs the Nova app'),
  /* keys: nova.talk */
  'nova.talk':()=>novaTalkKey(),
  /* keys: nova.dock */
  'nova.dock':()=>nsDockKey(),
  /* keys: nova.chime */
  'nova.chime':()=>nsChimeKey(),
  /* The fixed keys' actions that need no input, here so Nova AI runs them too (nova_action; "Nova AI acts" below). Their
     key handlers call them and keep their own "keys:" comments; ones that act on what has the keys (a file view, the
     preview window) use the peek or the front window here. A failure toasts, as from the keys (Nova AI says the toast) */
  'app.settings':()=>openPrefs('settings',true),
  'app.shortcuts':()=>openPrefs('keys',true),
  'app.control':()=>{if(CC.el)ccClose(true);else ccOpen(null,true);},
  /* a peek becomes the open sidebar; a hidden sidebar comes back as it was left; otherwise fold or unfold */
  'app.sidebar':()=>{if(dialogOpen||renaming)return;closeCPop();hideGit();
    if(rp.on){rp.hide(true);setHidden(false);setCollapsed(false);}else if(sideGone())setHidden(false);else sideToggle();},
  'app.fullscreen':()=>fullSet(),
  /* keys: app.side-hide */
  'app.side-hide':()=>{if(dialogOpen||renaming)return;closeCPop();hideGit();
    if(NARROW.matches){$('#app').classList.toggle('show-side');return;}
    setHidden(!SIDE.hidden);},
  'app.bigger':()=>hkSize(1),'app.smaller':()=>hkSize(-1),'app.size0':()=>hkSize(0),
  /* the welcome tour from the start; while it is open, its next step */
  'app.tour':()=>{if(ONB){if(!ONB.intro)onbGo(ONB.i+1);return;}closePrefs(true);onbStart(true);},
  'win.fill':()=>ttUp()?ttMode('fill'):hkOn(t=>t.el.querySelector('.l-max').click()),
  'win.layouts':()=>stripMenu(null),
  'file.save':()=>hkFile(async v=>{if(!v.dirty)return{said:'No unsaved changes in '+baseName(v.path)};
    if(await v.save())return{said:'Saved '+baseName(v.path)};if(v.lossy)return{error:'Nova cannot save this file without changing it'};}),
  'file.inspector':()=>hkFile(v=>{if(!v.pv){toast('No preview with an Inspector in front');return;}setInsp(!INSP.open,null);}),
  'file.wrap':()=>hkFile(v=>{if(!v.wrapKey())toast('Word wrap is for the Edit view of a text file');}),
  'file.pin':()=>{const b=peek?.v.el.querySelector('.fv-pin');if(!b){toast('No peek open');return;}b.click();},
  'file.app':()=>hkFile(v=>v.openApp()),
  'search.names':()=>spOpen('names',{now:true}),
  'search.content':()=>spOpen('content',{now:true}),
  'search.close':()=>{spClose(true);},
  'side.edge':()=>{SIDE.w=SIDE_DEF;const was=SIDE.collapsed||SIDE.hidden;SIDE.collapsed=SIDE.hidden=false;app.classList.remove('collapsed','side-hidden');sideGoneSync();sideSave();if(was)onCollapse();stab.sync();sideAim(sideW());},
  'claude.open':()=>{if(!cpAnchor){toast('The Claude list is not open');return;}const r=cpRows()[cpAct];if(!r){toast('Nothing is highlighted in the Claude list');return;}cpChoose(r);},
  'claude.close':()=>{closeCPop();},
  'agent.panel':()=>ckPanel(undefined,true),
  'agent.next':()=>ckCycle(true),
  'prev.reload':()=>hkOn(t=>{if(t.kind!=='preview'||!t.pv){toast('The front window is not a preview window');return;}
    const b=t.body.querySelector('[data-wv=reload]');if(b&&!b.disabled)b.click();})};
/* text size from a key or Nova AI, one step (0: the default): in a terminal window the terminals' text, anywhere else
   Nova's. The size toasts, and Nova AI says it */
const sizeTerm=el=>!!el?.closest?.('section.tile.k-term,section.tile.k-agent');
function hkSize(step,term=sizeTerm(document.activeElement)){
  const k=term?'tsize':'size',name=term?'Terminal text size ':'Nova text size ';
  setSize(step?SET[k]+step:SET_DEFAULT[k],k);toast(name+SET[k]+'px');return{said:name+SET[k]+' pixels'};}
/* Ctrl and the wheel: what is under the pointer, no click needed. A notch is one step, a touchpad's small moves add up.
   A picture zooms by it as before, and Nova AI is sized by the wheel alone */
let sizeRoll=0;
addEventListener('wheel',e=>{
  if(!e.ctrlKey||e.target.closest?.('.imv,.nova-hit'))return;
  e.preventDefault();e.stopPropagation();
  /* over a race it would change the text of a board that nobody sees */
  if(DR?.up){sizeRoll=0;return;}
  sizeRoll+=e.deltaY*(e.deltaMode===1?33:1);if(Math.abs(sizeRoll)<50)return;
  const step=sizeRoll<0?1:-1;sizeRoll=0;hkSize(step,sizeTerm(e.target));
},{capture:true,passive:false});
/* the file view Nova AI's file actions go to: the open peek, else the front window when it is a file window */
function hkFile(f){
  const v=peek?peek.v:front?.kind==='file'&&hkLive(front)&&!front.mz&&!front.el.classList.contains('min')&&front.view?front.view:null;
  if(!v){toast('No file open in front');return;}
  return f(v);
}
/* Fold all windows; when every one is folded already, unfold them all (the bar menu's Fold all and Unfold all).
   Minimized ones stay as they are: they are not on the board. dir (Nova AI): 'fold' or 'unfold' them all, whatever they are */
function hkFoldAll(dir){
  const ts=tiles.filter(t=>hkLive(t)&&!hkMz(t)&&hkOwn(t));if(!ts.length){toast('No windows');return;}
  const open=ts.filter(t=>!hkMin(t));
  if(dir?dir==='fold':open.length){for(const t of open)fold(t);if(open.some(t=>t.el.contains(document.activeElement)))document.activeElement.blur();}
  else{for(const t of ts)if(hkMin(t))fold(t);if(ttUp())ttKeys();else if(hkLive(front)&&!front.mz)hkFocus(front);}
}
/* the front window's project mockups, as its title bar's mockup button; only when the project has a mockups folder */
async function hkMockups(t){
  const cwd=t.cwd,top=svTopOf(cwd);
  if(!top||!(await svMockDir(cwd)||(FS.norm(cwd)!==FS.norm(top)&&await svMockDir(top)))){toast('No mockups folder in this project');return;}
  if(tiles.includes(t))ckMockups(t);
}
/* the keys go into the sidebar's file list: the selected row (else the first one), the sidebar unfolded first */
function hkSideList(){
  if(NARROW.matches)$('#app').classList.add('show-side');else{if(SIDE.hidden)setHidden(false);if(SIDE.collapsed)setCollapsed(false);}
  const rs=visRows();if(!rs.length){sideListEl().focus({preventScroll:true});return;}
  const r=(selPath&&rs.find(x=>FS.norm(x.dataset.path)===FS.norm(selPath)))||rs[0];
  r.focus({preventScroll:true});r.scrollIntoView({block:'nearest'});if(!SEL.size)selectRow(r.dataset.path);
}
/* held down, only next and previous repeat */
const HK_REPEAT=new Set(['win.next','win.prev']);
const hkLive=t=>t&&tiles.includes(t)&&!t.el.classList.contains('closing');
/* minimized, and folded: a window of a team with several builders is that with its group, whether it shows or not */
const hkMz=t=>ttOf(t)?TT.mode==='min':!!t.mz,hkMin=t=>ttOf(t)?TT.mode==='fold':t.el.classList.contains('min');
/* no other agent's window of such a team: the group is one stop, at its orchestrator's place (ttTile, part 3244) */
const hkOwn=t=>!ttOf(t)||t===ttTile();
/* the windows in the bar's order, then the open files (the Files list); hkAll: every agent's of a team too, for Nova AI's names */
const hkOrder=()=>hkAll().filter(hkOwn),hkAll=()=>{const ts=tiles.filter(t=>hkLive(t)&&t.kind!=='watch');return [...ts.filter(t=>t.kind!=='file'),...ts.filter(t=>t.kind==='file')];};
function hkOn(f){if(hkLive(front))f(front);else toast('No window in front');}
/* the keys go to the window: its terminal, or the window itself (a file), or the card at a team's end (part 3245), or the group of a team when
   its window does not show */
function hkFocus(t){if(ttPopKeys(t))return;if(t.mz&&ttOf(t)){ttKeys();return;}if(t.term){t.term.focus();return;}if(!t.el.hasAttribute('tabindex'))t.el.tabIndex=-1;t.el.focus({preventScroll:true});}
function hkShow(t){jump(t,true);hkFocus(t);}
function hkStep(d){const o=hkOrder();if(!o.length){toast('No windows');return;}const i=o.indexOf(ttUp()?ttTile():front);hkShow(o[i<0?(d>0?0:o.length-1):(i+d+o.length)%o.length]);}
/* closes the front window (asking first for unsaved changes); the next one up takes the front and the keys (hkNext). The group of
   a team with no window in front closes as with its red light, and then ttUndraw (part 3244) does that */
async function hkClose(){
  const t=front;if(!t&&ttUp()){await ttAskClose();return;}if(!hkLive(t)){toast('No window in front');return;}
  await requestClose(t,true);if(t.el.classList.contains('closing'))hkNext();
}
/* what was in front is closed: the next one up, a window or the group of a team, takes the front and the keys. out: windows that are about to
   close too */
function hkNext(out=[]){
  if(ttUp()){ttFront();ttKeys();return;}
  const top=tiles.filter(x=>hkLive(x)&&!x.mz&&x.kind!=='watch'&&!out.includes(x)).sort((a,b)=>(+b.el.style.zIndex||0)-(+a.el.style.zIndex||0))[0];
  if(top){bringToFront(top);hkFocus(top);}
}
function hkKey(e){
  /* every combo has Ctrl or Alt, or is an F key: plain typing leaves at once */
  if(!e.ctrlKey&&!e.altKey&&!/^F([1-9]|1[0-2])$/.test(e.code||e.key))return false;
  if(e.metaKey||PF.el||SH.el||CC.el||['Control','Shift','Alt','Meta','AltGraph'].includes(e.key))return false;
  /* a key that types one of Nova's text size signs (- = + 0) with Ctrl is that key (see prefsKey) */
  if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.key?.length===1&&'-=+0'.includes(e.key))return false;
  /* a text field or the editor keeps every combo without Shift (Ctrl+K, Alt+1 ...): they edit text there */
  if(!e.shiftKey&&e.code!=='Tab'&&e.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])'))return false;
  const c=hkOfEvent(e),inTerm=!!e.target?.closest?.('.xterm');
  for(const [id,b] of HK_BOUND){
    let n=0;
    if(b.endsWith('Digit')){const m=/^(.*)Digit([1-9])$/.exec(c);if(m&&m[1]===b.slice(0,-5))n=+m[2];}
    else if(c===b)n=1;
    if(!n)continue;
    if(inTerm&&hkTermNeeds(c))return false;
    e.preventDefault();e.stopPropagation();
    if(e.repeat&&!HK_REPEAT.has(id))return true;
    closeMenu(true);HK_RUN[id](n);return true;
  }
  return false;
}
/* the Ship sheet holds Escape (it closes at once from the keyboard) */
function shipKey(e){
  if(!SH.el)return false;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeShip(true);return true;}
  return false;
}
document.addEventListener('keydown',e=>{
  if(fullKey(e))return;
  if(dialogOpen)return;
  if(prefsKey(e))return;
  if(ccKey(e))return;
  if(spKey(e))return;
  if(shipKey(e))return;
  if(ckKey(e))return;
  if(hkKey(e))return;
  if(fvKey(e)||pvwKey(e)||tabsKey(e))return;
  if(e.key==='Escape'&&CK.panel&&$('#ck-panel').contains(document.activeElement)){e.preventDefault();ckPanel(false,true);return;}
  if(sideKey(e))return;
  if(pvKey(e))return;
  if(pvEscape(e))return;
  if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&(e.key==='='||e.key==='+'||e.key==='-'||e.key==='0')){e.preventDefault();e.stopPropagation();HK_RUN[e.key==='0'?'app.size0':e.key==='-'?'app.smaller':'app.bigger']();}
  if(e.key==='Escape'&&subMenu){e.preventDefault();closeSub();menu?.querySelector('.mi')?.focus({preventScroll:true});return;}
  /* a menu that names where it came from (m._back: a Nova AI chip, the tray, a pad row's Send) gives the keys back there;
     m._backFind finds that place again after a repaint drew it anew */
  if(e.key==='Escape'&&menu){e.preventDefault();const back=menu._back?.isConnected?menu._back:menu._backFind?.();closeMenu();(back?.isConnected&&back.getClientRects().length?back:$('#new-btn')).focus({preventScroll:true});return;}
  if(e.key==='Escape'&&sideEscape()){e.preventDefault();return;}
  if(e.key==='Escape'&&peek){e.preventDefault();closePeek();}
  else if(e.key==='Escape'&&rp.on&&!renaming){e.preventDefault();rp.hide();}
  /* the end of the chain: the open Nova AI cards that are not pinned fold (nsEscEnd says when) */
  else if(e.key==='Escape')nsEscEnd(e);
  if(menu&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();const its=[...(subMenu||menu).querySelectorAll('.mi:not(:disabled)')],i=its.indexOf(document.activeElement);its[(i+(e.key==='ArrowDown'?1:its.length-1))%its.length]?.focus();}
},true);
window.addEventListener('resize',()=>clampAll());
/* the board can change size without a window resize too (layout, the app's top strip): same refit, once per size */
boardSize=board.offsetWidth+'x'+board.offsetHeight;
new ResizeObserver(()=>{if(!sideBusy()&&board.offsetWidth+'x'+board.offsetHeight!==boardSize)clampAll();}).observe(surface);

