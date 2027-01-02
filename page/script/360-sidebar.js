/* ==================== sidebar ==================== */
const EXPAND=new Set([DEMO_ROOT,DEMO_ROOT+'/src',DEMO_ROOT+'/src/routes',DEMO_ROOT+'/styles']);
/* The sidebar selection, as in Explorer: one row or many. A click selects one row, Ctrl+click adds or removes a
   row, Shift+click and Shift+arrows take the visible rows from the anchor to that row (Ctrl+Shift adds them).
   SEL holds the selected paths by FS.norm key; selPath is the lead (the row last clicked or reached with the
   keys), selAnchor is where a Shift range starts. Paths that go away (deleted, gone from a listing, folded
   away) leave the selection; moved ones follow (followMove). */
const SEL=new Map();let selPath=null,selAnchor=null;
const isSel=p=>SEL.has(FS.norm(p));
function paintSel(){for(const r of document.querySelectorAll('#tree .row,#deck-list .row'))r.classList.toggle('sel',SEL.has(FS.norm(r.dataset.path)));}
function selectRow(p){SEL.clear();if(p)SEL.set(FS.norm(p),p);selPath=selAnchor=p;paintSel();}
/* the anchor moves to the Ctrl+clicked row (as in Explorer); the lead only when it is now selected, so a row just
   taken out of the selection is never what an action uses */
function selToggle(p){const k=FS.norm(p);selAnchor=p;
  if(SEL.has(k)){SEL.delete(k);if(selPath&&FS.norm(selPath)===k)selPath=[...SEL.values()].pop()??null;}else{SEL.set(k,p);selPath=p;}paintSel();}
/* the rows you can see, top to bottom (rows of a folded folder do not count); the deck's cards and loose files in its deck view */
const visRows=()=>[...document.querySelectorAll(DECK?.on&&DECK.view==='deck'?'#deck-list .row':'#tree .row')].filter(r=>!r.closest('ul[hidden],.tf-off,#deck-list:not(.filtering)>li.fold-off'));
function selRange(p,add){
  const rs=visRows(),key=r=>FS.norm(r.dataset.path),kp=FS.norm(p),b=rs.findIndex(r=>key(r)===kp);if(b<0)return;
  let a=selAnchor?rs.findIndex(r=>key(r)===FS.norm(selAnchor)):-1;if(a<0){a=b;selAnchor=p;}
  if(!add)SEL.clear();for(const r of rs.slice(Math.min(a,b),Math.max(a,b)+1))SEL.set(key(r),r.dataset.path);
  selPath=p;paintSel();
}
/* Ctrl+A: the rows of the focused row's folder (that level only, as Explorer selects a folder's items), or of
   the sidebar's own folder when no row has the focus */
function selAll(row){
  const ul=row?.closest('ul')||(DECK?.on&&DECK.view==='deck'?$('#deck-list'):$('#tree')),rs=[...ul.querySelectorAll(':scope>li>.row')];if(!rs.length)return;
  SEL.clear();for(const r of rs)SEL.set(FS.norm(r.dataset.path),r.dataset.path);
  selAnchor=rs[0].dataset.path;selPath=row?.dataset.path??rs[rs.length-1].dataset.path;paintSel();
}
/* paths at or inside p leave the selection (inside only, with inner) */
function selDrop(p,inner){
  const out=q=>within(q,p)&&!(inner&&FS.norm(q)===FS.norm(p));let hit=false;
  for(const [k,q] of [...SEL])if(out(q)){SEL.delete(k);hit=true;}
  if(selPath&&out(selPath))selPath=null;if(selAnchor&&out(selAnchor))selAnchor=null;
  if(hit)paintSel();
}
/* after a folder is listed from scratch: paths inside it with no row any more leave the selection */
function selPrune(dir){let hit=false;for(const [k,q] of [...SEL])if(within(q,dir)&&FS.norm(q)!==FS.norm(dir)&&!rowFor(q)){SEL.delete(k);hit=true;}if(hit)paintSel();}
/* a folder and something inside it: only the folder (its contents go with it), as in Explorer */
const topOnly=ps=>{const keys=new Set(ps.map(p=>FS.norm(p))),seen=new Set();
  return ps.filter(p=>{const k=FS.norm(p);if(seen.has(k))return false;seen.add(k);
    /* walk up the parents; stop when a parent no longer gets shorter (the top) */
    for(let q=FS.parent(p),last=k;q;q=FS.parent(q)){const kq=FS.norm(q);if(kq.length>=last.length)break;if(keys.has(kq))return false;last=kq;}
    return true;});};
/* what an operation acts on, in the sidebar's order: the selection, or row alone when it is not in it (only a
   right-click or a drag passes a row, after selecting it; the keys always act on the selection) */
function selItems(row){
  if(row&&!isSel(row.dataset.path))return [{path:row.dataset.path,dir:row.classList.contains('dir')}];
  const its=visRows().filter(r=>isSel(r.dataset.path)).map(r=>({path:r.dataset.path,dir:r.classList.contains('dir')}));
  const keep=new Set(topOnly(its.map(x=>x.path)));return its.filter(x=>keep.has(x.path));
}
/* a click with Ctrl or Shift only changes the selection (no peek, no folder opening); true when it did */
/* keys: side.toggle side.range */
function selClick(e,p){if(!e.ctrlKey&&!e.shiftKey)return false;if(e.shiftKey)selRange(p,e.ctrlKey);else selToggle(p);return true;}
/* Arrow keys, Home and End move through the visible rows and select the one reached (with Shift: the range from
   the anchor, with Ctrl: the focus only, the lead stays a selected row); Ctrl+A selects the focused row's folder. Everywhere, demo included. */
/* keys: side.move side.extend side.focus side.all */
function sideNavKey(e){
  if(dialogOpen||menu||renaming||e.altKey||e.metaKey||e.target.matches('input,textarea,select'))return;
  const k=e.key,row=e.target.closest('.row');
  if(k==='ArrowUp'||k==='ArrowDown'||k==='Home'||k==='End'){
    const rs=visRows();if(!rs.length)return;e.preventDefault();
    const i=row?rs.indexOf(row):-1,down=k==='ArrowDown';
    const r=rs[k==='Home'?0:k==='End'?rs.length-1:i<0?(down?0:rs.length-1):clamp(0,i+(down?1:-1),rs.length-1)];
    r.focus();r.scrollIntoView({block:'nearest'});
    if(e.shiftKey)selRange(r.dataset.path,e.ctrlKey);else if(!e.ctrlKey)selectRow(r.dataset.path);
    return;}
  if(e.ctrlKey&&!e.shiftKey&&(e.code==='KeyA'||k.toLowerCase()==='a')){e.preventDefault();selAll(row);}
}
$('#tree').addEventListener('keydown',sideNavKey);
/* one name order for every listing: folders first, then numbers in names as numbers, case and accents ignored */
const NAME_CMP=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
const sortEntries=es=>es.slice().sort((a,b)=>(b.dir-a.dir)||NAME_CMP.compare(a.name,b.name));
const entryKey=(name,dir)=>(dir?'d:':'f:')+name;
async function renderDir(dir,ul){
  ul.innerHTML='<li class="note">Loading…</li>';
  let entries;
  try{entries=await FS.list(dir);}catch(e){const m=String(e&&e.message||e);ul.innerHTML=`<li class="note">${/EACCES|EPERM/.test(m)?'No access to this folder':'Cannot open this folder'}</li>`;return;}
  ul.innerHTML='';patchDir(ul,sortEntries(entries));selPrune(dir);
}
/* Brings a listed folder's rows in line with its entries (sorted): rows that went away are removed, new ones
   are put in their place, and the rest stay as they are, so open subfolders, the selection, the focus and
   the scroll position are kept. */
function patchDir(ul,entries){
  const want=entries.slice(0,400),have=new Map();
  for(const li of [...ul.children]){const r=li.querySelector(':scope>.row');if(!r){li.remove();continue;}li._gone=false;have.set(entryKey(baseName(r.dataset.path),r.classList.contains('dir')),li);}
  const keep=new Set(want.map(en=>entryKey(en.name,en.dir)));
  /* a folder that went may have been a project, or held some: they leave the rail once their folder is really gone.
     An item Nova AI's black hole still holds (li._hole, round 51 A) stays in its place, marked _gone, until the effect
     takes it (novaHoleTake) */
  for(const [k,li] of have)if(!keep.has(k)){if(li._hole)li._gone=true;else li.remove();have.delete(k);const row=li.querySelector(':scope>.row');selDrop(row.dataset.path);
    if(row.classList.contains('dir'))reposGoneUnder(row.dataset.path);}
  const added=[];let prev=null;
  for(const en of want){let li=have.get(entryKey(en.name,en.dir));if(!li){li=entryLi(en);added.push(en);}
    let next=prev?prev.nextSibling:ul.firstChild;while(next&&next._gone)next=next.nextSibling;
    if(li!==next)ul.insertBefore(li,next);prev=li;}
  if(!want.length)ul.insertAdjacentHTML('beforeend','<li class="note">Empty folder</li>');
  if(entries.length>400)ul.insertAdjacentHTML('beforeend',`<li class="note">${entries.length-400} more not shown</li>`);
  if(added.length){findRepos(added);if(SEL.size)paintSel();if(REPOS.size)projPaint();}
  updateBadges();tfPaint();
}
/* ---- folders open in place in the drawer (round 84 B and C) ----
   An open folder's row stays at the top of the list while its files scroll (CSS sticky, at most TREE_STICK of them); --d is
   a list's depth, which its rows' size, place and scroll margin come from. */
const TREE_STICK=4,TREE_FOLD_MS=240;
const treeDepth=li=>{let d=0;for(let u=li.parentElement;u&&u.id!=='tree';u=u.parentElement?.closest('ul'))d++;return d;};
/* a folder closed from its row at the top: the list goes to where the row really is, so it stays under the pointer */
function treeUnstick(li,row){const t=$('#tree'),d=row.getBoundingClientRect().top-li.getBoundingClientRect().top;if(d>1&&t.contains(li))t.scrollTop-=d;}
/* a folder's list grows open or shrinks shut; .closing keeps a hidden list drawn until it has */
function treeFold(ul,open){
  ul._fold?.cancel();if(RM.matches||!ul.isConnected)return;
  ul.classList.add(open?'opening':'closing');const h=ul.offsetHeight;
  const shut={height:'0px',paddingBottom:'0px',opacity:0},full={height:h+'px',opacity:1};
  const a=ul._fold=ul.animate(open?[shut,full]:[full,shut],{duration:TREE_FOLD_MS,easing:'cubic-bezier(.32,.72,0,1)'});
  a.onfinish=a.oncancel=()=>{if(ul._fold===a)ul._fold=null;ul.classList.remove(open?'opening':'closing');};
}
function entryLi(en){
    const li=document.createElement('li'),row=document.createElement('div');
    row.className='row '+(en.dir?'dir':'file');row.draggable=true;row.tabIndex=0;row.dataset.path=en.path;
    row.style.setProperty('--c',en.dir?hashColor(en.name):fileColor(en.name));
    row.innerHTML='<span class="caret">▸</span><span class="ic">'+fileIcon(en.name,en.dir)+'</span><span class="nm"></span><span class="br"></span><span class="badge"></span>';row.querySelector('.nm').textContent=en.name;row.dataset.tip=en.path;
    /* a selected row drags the whole selection (x-canvas-paths); an unselected one becomes the selection first,
       as in Explorer. x-canvas-path stays the row itself, for drops that take one item (board, Claude). */
    row.addEventListener('dragstart',e=>{if(!isSel(en.path))selectRow(en.path);
      const its=selItems(row),dt=e.dataTransfer;
      dt.setData('application/x-canvas-path',en.path);dt.setData('application/x-canvas-dir',en.dir?'1':'0');
      dt.setData('application/x-canvas-paths',JSON.stringify(its));
      /* text for other programs: the row's path, or quoted paths on one line for many (never one per line, which
         a terminal elsewhere would run as commands) */
      dt.setData('text/plain',its.length>1?its.map(x=>'"'+x.path+'"').join(' '):en.path);dt.effectAllowed='copyMove';sideDrag={path:en.path,dir:en.dir,items:its};if(en.dir)app.classList.add('armed');});
    li.appendChild(row);
    if(en.dir){const sub=document.createElement('ul');sub.hidden=true;li.appendChild(sub);row.setAttribute('aria-expanded','false');
      /* a folder opens in place, in the Fleet Deck's drawer too (round 84). One listed before and opened again is brought up
         to date (patched, not listed from scratch). quiet: no motion (a restart, a rename) */
      const toggle=async quiet=>{const open=sub.hidden;if(!open)treeUnstick(li,row);
        sub.hidden=!open;for(const x of [row,li])x.classList.toggle('open',open);row.setAttribute('aria-expanded',String(open));watchSoon();
        if(!open){selDrop(en.path,true);if(DECK?.on&&!quiet)treeFold(sub,false);deckOpenSave();return;}
        const d=treeDepth(li);sub.style.setProperty('--d',d+1);li.classList.toggle('deep',d>=TREE_STICK);
        if(!sub.dataset.loaded){sub.dataset.loaded='1';sub._load=renderDir(en.path,sub);await sub._load;updateBadges();}
        else if(SIDE_FILES()&&!renaming&&!sideDrag)FS.list(en.path).then(es=>{if(sub.isConnected&&!sub.hidden&&!renaming&&!sideDrag)patchDir(sub,sortEntries(es));},()=>{});
        if(DECK?.on&&!quiet&&!sub.hidden)treeFold(sub,true);deckOpenSave();};
      /* keys: side.open */
      /* the second click of a double-click does nothing, so a double-click opens a folder and leaves it open */
      row.addEventListener('click',e=>{if(DECK?.on&&(e.detail>1||deckGuarded()))return;if(selClick(e,en.path))return;selectRow(en.path);toggle();treeSearchDone();});
      row.addEventListener('keydown',e=>{if(dialogOpen||renaming)return;if((e.key==='Enter'||e.key===' ')&&!e.ctrlKey&&!e.altKey){e.preventDefault();if(!isSel(en.path))selectRow(en.path);toggle();treeSearchDone();}});
      row._open=quiet=>sub.hidden?toggle(quiet):sub._load;row._close=()=>sub.hidden?null:toggle();
      if(!REAL&&!DECK?.on&&EXPAND.has(en.path))toggle();
    } else {
      /* click peeks, double-click pins to the board; the click waits a beat so a double-click never flashes a peek */
      /* keys: file.peek file.window side.open */
      let clickT=0;
      row.addEventListener('click',e=>{if(e.detail>1||(DECK?.on&&deckGuarded()))return;clearTimeout(clickT);if(selClick(e,en.path))return;selectRow(en.path);clickT=setTimeout(()=>{if(row.isConnected)openPeek(en.path);},220);});
      row.addEventListener('dblclick',e=>{e.stopPropagation();clearTimeout(clickT);if(e.ctrlKey||e.shiftKey||(DECK?.on&&deckGuarded()))return;selectRow(en.path);if(peek&&peek.path===en.path)closePeek(true);openFileTile(en.path);});
      row.addEventListener('keydown',e=>{if(dialogOpen)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!isSel(en.path))selectRow(en.path);openPeek(en.path);}});
    }
    return li;
}
/* The sidebar follows the front window: a terminal's or Claude window's folder, or a file window's file, is opened and
   selected in the tree (only inside the sidebar's folder; nothing is clicked, focused or peeked). On/off: #follow-btn, SET.follow. */
/* Only after the person has used the app (the windows made at startup never move the tree), and not for 4 s after they
   touched the tree themselves (their own selection is never replaced under their hands). */
let followT=0,followArmed=false,treeTouch=0;
for(const ev of ['pointerdown','keydown'])document.addEventListener(ev,e=>{followArmed=true;if(e.target?.closest?.('#tree,#deck-list,.deck-head,.crumb-bar'))treeTouch=Date.now();},true);
const followOn=()=>SET.follow!==false;
async function sideReveal(p,how){
  if(DECK?.on)return deckReveal(p,how);
  const target=FS.norm(p);let ul=$('#tree'),row=null;
  if(!rootPath||!within(p,rootPath))return false;
  for(let i=0;i<40;i++){
    let next=null;for(const li of ul.children){const r=li.querySelector(':scope>.row');if(r&&within(target,r.dataset.path)){next=r;break;}}
    if(!next)return false;row=next;
    if(FS.norm(next.dataset.path)===target)break;
    if(!next.classList.contains('dir'))return false;
    await next._open?.();ul=next.parentElement.querySelector(':scope>ul');if(!ul)return false;}
  if(!row||FS.norm(row.dataset.path)!==target||row.closest('.tf-off'))return false;
  selectRow(row.dataset.path);row.scrollIntoView({block:'nearest'});return true;
}
function sideFollow(t){
  if(!followOn()||!t)return;
  const p=t.kind==='term'||t.kind==='agent'?t.cwd:t.kind==='file'?t.path:'';if(!p)return;
  clearTimeout(followT);followT=setTimeout(()=>{
    if(!followArmed||Date.now()-treeTouch<4000||front!==t||!tiles.includes(t)||renaming||sideDrag||SEL.size>1||document.activeElement?.closest?.('#tree,#deck-list'))return;
    sideReveal(p,'follow').catch(()=>{});},150);
}
function followPaint(){const b=$('#follow-btn');if(!b)return;const on=followOn();b.setAttribute('aria-pressed',String(on));
  b.dataset.tip=on?'Sidebar follows the focused window (click to turn off)':'Sidebar does not follow the focused window (click to turn on)';}
$('#follow-btn').addEventListener('click',()=>{SET.follow=!followOn();store.set('canvas-terminal-settings',SET);followPaint();if(followOn())sideFollow(front);});
followPaint();
/* A picture on the clipboard (a screenshot) pasted into a Claude window: Rust saves it as a PNG in Nova's temp folder
   (pictures older than a day are swept) and the file's path is typed, which is how Claude Code takes an image. Text on the
   clipboard always wins (Rust returns nothing then), and other terminals never get it. Only success or failure is logged. */
async function pasteImage(t,agent){
  if(!agent||!IN_TAURI)return null;
  try{const p=await desktop.nova.clipImage();if(!p)return null;const q=quotePaths(t,[p]);if(q==null)return null;
    picAdd(t,p);return picText(t,p,q);}
  catch(e){log.warn('clip','picture paste failed',{reason:String(e&&e.message||e).slice(0,120)});return null;}
}
/* The pictures a Claude window got, in a row at its bottom (round 15 variant 3): newest last, a green
   dot on the ones already sent (Enter pressed after the paste). A click peeks at one full size; Paste again types the
   newest one's path once more; Clear empties the strip (the files stay until the sweep). A picture whose file is gone
   drops out. Nothing is logged but that the strip was cleared. */
const PIC_MAX=12;
/* What puts a picture in the prompt. Sent as one paste (bracketed paste, when the program asked for it), Claude Code
   attaches the picture and shows [Image #1]; typed key by key, the path stays plain text. q: the quoted path to type. */
function picText(t,p,q){return t.term?.modes.bracketedPasteMode?'\x1b[200~'+p+'\x1b[201~':q+' ';}
function picAdd(t,p){
  if(!t||!p)return;t.pics=(t.pics||[]).filter(x=>FS.norm(x.path)!==FS.norm(p));t.pics.push({path:p,sent:false});
  if(t.pics.length>PIC_MAX)t.pics.splice(0,t.pics.length-PIC_MAX);picWait(t,p);picPaint(t);
}
function picSent(t){if(!t.pics?.some(x=>!x.sent))return;for(const x of t.pics)x.sent=true;picPaint(t);}
function picPaint(t){
  let ps=t.picEl;
  /* a picture that left the row takes its labels' color with it */
  if(t.picN)for(const [n,p] of t.picN)if(!t.pics?.some(x=>x.path===p))t.picN.delete(n);
  picLook(t);
  if(!t.pics?.length){if(ps){ps.remove();t.picEl=null;t.onFit();}return;}
  if(!ps){ps=document.createElement('div');ps.className='pic-ps';
    ps.innerHTML=`<span class="pic-ths"></span><span class="sp"></span><button class="mini" data-pic="again" data-tip="Put the newest picture in the prompt again">Paste again</button><button class="mini" data-pic="clear" data-tip="Take the pictures off this strip">Clear</button>`;
    ps.addEventListener('click',e=>picClick(t,e));
    t.term.element.closest('.term').after(ps);t.picEl=ps;t.onFit();}
  const box=ps.querySelector('.pic-ths'),have=new Map([...box.children].map(b=>[b.dataset.p,b]));
  for(const x of t.pics){let b=have.get(x.path);have.delete(x.path);
    if(!b){b=document.createElement('button');b.className='pic-th';b.dataset.p=x.path;b.dataset.tip=baseName(x.path);b.setAttribute('aria-label','See '+baseName(x.path));box.appendChild(b);picThumb(t,b,x.path);picHover(t,b,()=>x.path);}
    b.classList.toggle('sent',x.sent);
    const n=picNum(t,x.path);let e=b.querySelector('.n');if(!n)e?.remove();else{if(!e){e=document.createElement('span');e.className='n';b.appendChild(e);}e.textContent=n;}}
  for(const b of have.values())b.remove();
  /* in order, moving only what is out of place (a moved node would play its entrance again) */
  t.pics.forEach((x,i)=>{const b=[...box.children].find(c=>c.dataset.p===x.path);if(b&&box.children[i]!==b)box.insertBefore(b,box.children[i]||null);});
}
async function picThumb(t,b,p){
  try{const r=await FS.bytes(p,IMG_MAX);if(r.kind==='large'||!r.bytes)return;
    const img=new Image();img.alt='';img.draggable=false;img.decoding='async';img.src=await dataUrl(r.bytes,IMG_MIME[extOf(p)]||'image/png');b.appendChild(img);}
  catch{if(!tiles.includes(t))return;t.pics=(t.pics||[]).filter(x=>x.path!==p);picPaint(t);}
}
/* Claude Code numbers its labels itself (pasted text counts too, and /clear starts over), so a picture's number is read
   off the screen: what is there at the paste is old, and the next new labels go to the pictures waiting, in order.
   t.picN: label number -> path. t.picQ: the pictures waiting for a label, for at most 10 s. t.picSeen: the old numbers. */
const PIC_LAB=/\[Image #(\d+)\]/g,PIC_WAIT=10000;
function picWait(t,p){
  if(!t.term?.modes.bracketedPasteMode)return;
  t.picN=t.picN||new Map();t.picQ=(t.picQ||[]).filter(q=>Date.now()-q.at<PIC_WAIT);
  if(!t.picQ.length)t.picSeen=new Set(picLabels(t).map(l=>l.n));
  t.picQ.push({p,at:Date.now()});picLook(t);
}
const picNum=(t,p)=>{let n=0;for(const [k,v] of t.picN||[])if(v===p)n=Math.max(n,k);return n;};
/* the labels in view: their number, text, and cells (a wide character takes two, so cells are counted, not letters) */
function picLabels(t){
  const b=t.term.buffer.active,out=[];
  for(let y=0;y<t.term.rows;y++){
    const l=b.getLine(b.viewportY+y);if(!l)break;const s=l.translateToString(true);if(!s.includes('[Image #'))continue;
    for(const m of s.matchAll(PIC_LAB)){
      let x=0;for(let i=0;x<l.length&&i<m.index;x++){const c=l.getCell(x);if(c.getWidth())i+=c.getChars().length||1;}
      while(x<l.length&&!l.getCell(x).getWidth())x++;
      out.push({n:+m[1],s:m[0],x,y});}}
  return out;
}
/* Called after the terminal has drawn, and only reads while the window has pictures: at most once a frame, and the
   page is touched only when a label moved. */
function picLook(t){
  if(t.picRaf||!t.term||(!t.picN?.size&&!t.picQ?.length&&!t.picLayer))return;
  t.picRaf=requestAnimationFrame(()=>{t.picRaf=0;if(tiles.includes(t)&&!t.mz)picLabPaint(t);});
}
function picLabPaint(t){
  const all=picLabels(t),b=t.term.buffer.active;
  if(t.picQ?.length){
    t.picQ=t.picQ.filter(q=>Date.now()-q.at<PIC_WAIT);
    /* only at the end of the output: scrolling up to an old label must not give it away */
    if(b.viewportY===b.baseY){let got=false;
      for(const n of [...new Set(all.map(l=>l.n))].sort((x,y)=>x-y)){if(t.picSeen.has(n))continue;
        t.picSeen.add(n);const q=t.picQ.shift();if(!q)break;
        if(t.pics?.some(x=>x.path===q.p)){t.picN.set(n,q.p);got=true;}}
      if(got)picPaint(t);}}
  const list=t.picN?.size?all.filter(l=>t.picN.has(l.n)):[],sc=t.term.element?.querySelector('.xterm-screen');
  const w=sc?sc.clientWidth/t.term.cols:0,h=sc?sc.clientHeight/t.term.rows:0,o=t.term.options;
  const key=list.length&&w?JSON.stringify([list,w,h,o.fontFamily,o.fontSize]):'';
  if(key===(t.picKey||''))return;t.picKey=key;
  if(!key){t.picLayer?.remove();t.picLayer=null;picCardCheck();return;}
  /* inside xterm's own screen, so a drag, a click and the wheel on a label still reach the terminal */
  if(!t.picLayer){t.picLayer=document.createElement('div');t.picLayer.className='pic-labs';sc.appendChild(t.picLayer);}
  const box=t.picLayer;while(box.children.length>list.length)box.lastChild.remove();
  list.forEach((l,i)=>{let e=box.children[i];
    if(!e){e=document.createElement('span');e.className='pic-lab';box.appendChild(e);
      picHover(t,e,()=>t.picN?.get(+e.dataset.n));
      e.addEventListener('click',ev=>{const path=t.picN?.get(+e.dataset.n);
        if(!path||ev.detail>1||t.term.hasSelection()||ev.ctrlKey||ev.shiftKey||ev.altKey)return;
        /* no further: the page's click-outside would close the peek it just opened */
        ev.stopPropagation();picCardHide();openPeek(path);});}
    if(e.dataset.n!==String(l.n)&&PIC_CARD.a===e)picCardHide();
    e.dataset.n=l.n;e.textContent=l.s;
    e.style.cssText=`left:${l.x*w}px;top:${l.y*h}px;width:${l.s.length*w}px;height:${h}px;line-height:${h}px;font-size:${o.fontSize}px`;
    e.style.fontFamily=o.fontFamily;});
  picCardCheck();
}
/* pointing at a label or a thumbnail shows the picture above it, and marks both */
const PIC_CARD={el:null,a:null,t:null,wait:0};
function picHover(t,a,pathOf){
  a.addEventListener('pointerenter',()=>{clearTimeout(PIC_CARD.wait);PIC_CARD.wait=setTimeout(()=>picCardShow(t,a,pathOf()),PIC_CARD.a?0:120);});
  a.addEventListener('pointerleave',picCardHide);a.addEventListener('pointerdown',picCardHide);
}
function picCardShow(t,a,path){
  const th=path&&[...(t.picEl?.querySelectorAll('.pic-th')||[])].find(x=>x.dataset.p===path),src=th?.querySelector('img');
  if(!src?.naturalWidth||!a.isConnected||menu||dialogOpen)return;
  picMark(false);PIC_CARD.a=a;PIC_CARD.t=t;PIC_CARD.path=path;picMark(true);
  let c=PIC_CARD.el;if(!c){c=PIC_CARD.el=document.createElement('div');c.className='pic-card';c.setAttribute('aria-hidden','true');c.innerHTML='<img alt=""><p><b></b><span></span></p>';document.body.appendChild(c);}
  const n=+a.dataset.n||picNum(t,path);
  c.querySelector('img').src=src.src;c.querySelector('b').textContent=n?'Image '+n:'Picture';c.querySelector('span').textContent=src.naturalWidth+' x '+src.naturalHeight;
  /* laid out at the picture's own shape before its copy has loaded, so it never jumps */
  c.querySelector('img').style.aspectRatio=src.naturalWidth+' / '+src.naturalHeight;
  const r=a.getBoundingClientRect(),w=c.offsetWidth,h=c.offsetHeight,left=clamp(8,r.left,Math.max(8,innerWidth-w-8)),up=r.top-h-8>=8;
  c.style.left=left+'px';c.style.top=(up?r.top-h-8:Math.min(r.bottom+8,innerHeight-h-8))+'px';
  c.style.transformOrigin=(r.left+r.width/2-left)+'px '+(up?'100%':'0');c.classList.add('on');
}
function picMark(on){const {t,path}=PIC_CARD;if(!t||!path)return;
  t.picEl?.querySelectorAll('.pic-th').forEach(x=>x.classList.toggle('hot',on&&x.dataset.p===path));
  t.picLayer?.querySelectorAll('.pic-lab').forEach(x=>x.classList.toggle('hot',on&&t.picN?.get(+x.dataset.n)===path));}
function picCardHide(){clearTimeout(PIC_CARD.wait);if(!PIC_CARD.a)return;picMark(false);PIC_CARD.a=PIC_CARD.t=PIC_CARD.path=null;PIC_CARD.el.classList.remove('on');}
/* what it points at is gone (the label was sent or deleted, the window closed): no pointerleave comes for that */
function picCardCheck(){if(PIC_CARD.a&&!PIC_CARD.a.isConnected)picCardHide();}
addEventListener('blur',picCardHide);
function picClick(t,e){
  const th=e.target.closest('.pic-th'),a=e.target.closest('[data-pic]')?.dataset.pic;
  /* the click goes no further: the page's click-outside would close the peek it just opened */
  if(th){e.stopPropagation();picCardHide();openPeek(th.dataset.p);return;}
  if(a==='clear'){t.pics=[];t.picQ=[];picCardHide();picPaint(t);log.info('clip','picture strip cleared',{});t.term?.focus();}
  else if(a==='again'){const x=t.pics?.at(-1);if(!x)return;const q=quotePaths(t,[x.path]);if(q!=null){picWait(t,x.path);t.sess.write(picText(t,x.path,q));x.sent=false;picPaint(t);}t.term?.focus();}
}
/* ---- paths in terminal output: underlined on hover when they exist, a click gives a menu, Ctrl+click opens.
   Only the lines around the pointer are read (xterm asks per hovered line), never output as it arrives; results are cached for a
   few seconds. Paths are never logged. Executables ask before they run. ---- */
const TL_EXEC=/\.(exe|msi|msix|appx|bat|cmd|com|scr|ps1|vbs|wsf|lnk|reg|jar)$/i,TL_SEEN=new Map();
const TL_START=/^(?:[A-Za-z]:[\\/]|~[\\/]|\.{1,2}[\\/]|[\w.@+\-]+[\\/])/;
/* always a promise. The entry is in TL_SEEN before the question goes out (ask: the question on its way), so a word that
   is on the line several times, or is read again while the answer is on its way, is asked about once */
function pathKind(p){
  const k=FS.norm(p),hit=TL_SEEN.get(k);if(hit&&Date.now()-hit.at<4000)return hit.ask||Promise.resolve(hit.kind);
  if(TL_SEEN.size>400)TL_SEEN.clear();
  const e={kind:null,at:Date.now(),ask:null};TL_SEEN.set(k,e);
  e.ask=(async()=>{let kind=null;
    /* pathKind, not stat: the word comes from the screen, and a stat that finds nothing logs its path */
    try{if(REAL)kind=await desktop.fs.kind(p);
      else{const name=baseName(p),es=await FS.list(FS.parent(p));const x=es.find(x=>x.name===name);kind=x?(x.dir?'dir':'file'):null;}}catch{kind=null;}
    e.kind=kind;e.at=Date.now();e.ask=null;return kind;})();
  return e.ask;
}
/* The end of a path whose start the agent left out ("evidence\a.jpg" for one deep in the project): the file in the window's
   project that ends with it, the newest of several. Only for a folder and a file name with an extension that names nothing
   from the window's folder. And a file name alone ("cart.js"): every file in the project with that name (at most 12), and a
   click asks which. One question for all of a hover's words (at most TL_TAILS), kept for a few seconds */
const TL_NAME=/(?<![\p{L}\p{N}_\\/.:@+\-])[\p{L}\p{N}_][\p{L}\p{N}_.+@\-]*\.[A-Za-z][A-Za-z0-9]{0,7}(?![\p{L}\p{N}_\\/@\-])/gu;
const TL_TAILS=24,TL_TAIL=new Map(),TL_FILE=/^(?!\.\.)[^:]+[\\/][^\\/]*\.[\p{L}\p{N}]{1,8}$/u;
async function pathTails(cwd,tails){
  const key=x=>FS.norm(cwd)+'|'+FS.norm(x),now=Date.now(),miss=[...new Set(tails)].filter(x=>!(now-TL_TAIL.get(key(x))?.at<8000)).slice(0,TL_TAILS);
  if(TL_TAIL.size>400)TL_TAIL.clear();
  if(miss.length){const ask=(REAL?desktop.fs.tail(cwd,miss):demoTails(cwd,miss)).catch(()=>[]);
    miss.forEach((x,i)=>TL_TAIL.set(key(x),{at:now,p:ask.then(l=>l[i]||[])}));}
  return Promise.all(tails.map(x=>TL_TAIL.get(key(x))?.p||[]));
}
async function demoTails(dir,tails){
  const got=tails.map(()=>[]),dirs=[dir];
  for(let n=0;dirs.length&&n<200;n++){for(const x of await FS.list(dirs.shift()).catch(()=>[])){
    if(x.dir){if(!/^(\.git|node_modules)$/.test(x.name))dirs.push(x.path);continue;}
    tails.forEach((s,i)=>{if(got[i].length<12&&FS.norm(x.path).endsWith(FS.norm(FS.sep+s)))got[i].push(x.path);});}}
  return got;
}
/* A path with spaces in it ("C:\Work\Hotjar recordings - by area.xlsx") reads as several words. A word that starts a path
   also gets longer forms, across single spaces: at most TL_WORDS words each (a word of punctuation only, " - ", is not one
   of them) and TL_MORE forms a line (rooted ones first), and a hover asks about at most TL_BASE different words as they
   stand and tests at most TL_CALL longer forms, only for a word that does not exist as it stands. So prose with a slash in
   it costs a handful of checks, and still only a path that exists becomes a link. */
const TL_WORDS=8,TL_MORE=12,TL_CALL=24,TL_BASE=24;
/* what may follow a path and is not part of it: a line, a column or a range (x.ts:12, :12:3, :12-20, #L12, #L12C3-L14C9) */
const TL_LINE=/(?::\d+(?::\d+)?(?:[-\u2013]\d+(?::\d+)?)?|#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?)$/;
/* what stands before a path and is not part of it: everything up to a bracket that the token opens and never closes, as in
   a link Codex and OpenCode print, "label (src/a.ts:12)", a raw one, [label](src/a.ts), and Read(src/a.ts) */
function tlHead(s){
  const n=c=>s.split(c).length,m=/^[^\\/]*[(\[]/.exec(s),md=/^[^\\/]*\]\(/.exec(s);
  return md?md[0].length:m&&(n('(')>n(')')||n('[')>n(']'))?m[0].length:0;}
/* where a longer form ends: trailing punctuation goes, a closing bracket only when nothing in the path opened it */
function tlEnd(s){
  const open=(a,b)=>s.split(a).length>=s.split(b).length;
  for(;;){const c=s[s.length-1];if(!c)break;
    if('.,;:'.includes(c)||(c===')'&&!open('(',')'))||(c===']'&&!open('[',']')))s=s.slice(0,-1);else break;}
  return s.replace(TL_LINE,'');
}
/* candidates in one logical line: [start index, length, path, longer forms as [length, path], longest first] */
function pathsIn(text,cwd){
  const out=[],grow=[],re=/"[^"\n]+"|'[^'\n]+'|[^\s"'`<>|*?]+/g;let m;
  const full=tok=>{let abs=tok;
    if(tok[0]==='~')abs=(REAL&&FS.home?FS.home:'~')+tok.slice(1);
    else if(!/^[A-Za-z]:/.test(tok)&&!tok.startsWith('/')){if(!cwd)return null;abs=cwd+FS.sep+tok.replace(/^[.][\\/]/,'');}
    return abs.replace(/[\\/]+/g,FS.sep);};
  while((m=re.exec(text))){let tok=m[0],at=m.index;const bare=!/^["']/.test(tok);
    if(!bare){tok=tok.slice(1,-1);at+=1;}
    if(tok.length<3||tok.length>400||/^-|:\/\//.test(tok))continue;
    tok=tok.replace(/[.,;:]+$/,'').replace(/\(\d+(?:,\d+)?\)$/,'').replace(/[.,;:)\]]+$/,'');
    if(bare){const n=tlHead(tok);tok=tok.slice(n);at+=n;}
    const lined=TL_LINE.test(tok);tok=tok.replace(TL_LINE,'');
    if(!TL_START.test(tok))continue;
    const abs=full(tok);if(abs==null)continue;
    const c=[at,tok.length,abs,[]];out.push(c);
    /* a quoted path is whole as it is, and a line number ends a path */
    if(bare&&!lined)grow.push({c,end:re.lastIndex,rooted:/^(?:[A-Za-z]:|~)/.test(tok)});}
  let left=TL_MORE;const word=/ ([^\s"'`<>|*?]+)/y;
  for(const g of [...grow.filter(g=>g.rooted),...grow.filter(g=>!g.rooted)]){const c=g.c;let end=g.end;
    /* n counts the words with a letter or a digit in them; k every word read, so a run of dashes ends too */
    for(let n=0,k=0;n<TL_WORDS&&k<TL_WORDS*3&&left>0;k++){word.lastIndex=end;const w=word.exec(text);
      /* another rooted path or an address starts something new */
      if(!w||/^(?:[A-Za-z]:[\\/]|~[\\/])|:\/\//.test(w[1]))break;end=word.lastIndex;
      const s=tlEnd(text.slice(c[0],end));if(s.length>400)break;
      /* a word of punctuation only (" - ") ends no name, and is not one of the TL_WORDS words */
      if(!/[\p{L}\p{N}]/u.test(w[1]))continue;
      n++;if(s.length<=c[1]||(c[3][0]&&c[3][0][0]===s.length))continue;
      c[3].unshift([s.length,full(s)]);left--;}}
  return out;
}
/* The text around buffer row y (0-based) as logical lines. A row the terminal wrapped continues its line. A program such as
   Claude Code wraps long lines itself and indents the rest: a line that fills the width may continue on the next one
   (joined without that indent). Only a path that exists proves a join, so prose that merely fills a row links nothing new.
   xterm keeps its rows in a ring: past the last one getLine gives the first one again, so every reader stops at buf.length. */
const TL_EDGE=8,TL_JOIN=4;
function softLine(buf,y){
  let s=y;while(s>0&&buf.getLine(s)?.isWrapped)s--;
  let text='',n=s;for(;;n++){const ln=buf.getLine(n);if(!ln)break;const more=n+1<buf.length&&buf.getLine(n+1)?.isWrapped;text+=ln.translateToString(!more);if(!more)break;}
  /* a full-screen program fills its rows with spaces */
  return {s,e:n,text:text.trimEnd()};
}
function runsOn(a,b,cols){const last=a.text.length-(a.e-a.s)*cols;return last>=cols-TL_EDGE&&/\S$/.test(a.text)&&/^ {0,12}\S/.test(b.text);}
/* the joined lines through row y, or null when nothing joins: text (gap: what goes between two lines), and where each of
   its characters is on screen */
function joinedLine(buf,own,cols,gap=''){
  const parts=[own];
  for(let i=0;i<TL_JOIN&&parts[0].s>0;i++){const p=softLine(buf,parts[0].s-1);if(!runsOn(p,parts[0],cols))break;parts.unshift(p);}
  for(let i=0;i<TL_JOIN;i++){const a=parts[parts.length-1];if(a.e+1>=buf.length)break;const b=softLine(buf,a.e+1);if(!runsOn(a,b,cols))break;parts.push(b);}
  if(parts.length<2)return null;
  let text='';const segs=parts.map((p,i)=>{const skip=i?p.text.length-p.text.trimStart().length:0;if(i)text+=gap;const at=text.length;text+=p.text.slice(skip);return {at,skip,s:p.s};});
  return {text,segs,at:i=>{let g=segs[0];for(const x of segs)if(x.at<=i)g=x;const k=i-g.at+g.skip;return {x:k%cols+1,y:g.s+Math.floor(k/cols)+1};}};
}
/* web addresses printed as plain text in a chat or terminal, on the row the pointer is on (the same row only) */
function webLinks(t,term){
  term.registerLinkProvider({provideLinks(y,cb){
    const line=term.buffer.active.getLine(y-1)?.translateToString(true)||'';
    if(!/https?:\/\//i.test(line))return cb(undefined);
    const out=[];for(const m of line.matchAll(/https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]]/gi)){const uri=m[0];
      out.push({range:{start:{x:m.index+1,y},end:{x:m.index+uri.length,y}},text:uri,activate:(e)=>chatLink(uri,t,e)});}
    cb(out.length?out:undefined);}});}
function termLinks(t,term,host){
  const asked=linkFresh(term);
  term.registerLinkProvider({provideLinks(y,cb){
    asked(y-1);
    const buf=term.buffer.active,cols=term.cols,own=softLine(buf,y-1),found=[];
    /* pri: which line a candidate came from; the hovered row's own line gets the checks for longer forms first */
    const add=(line,at,crosses,pri)=>{if(line.text.length>800||!/[\\/]/.test(line.text))return;
      for(const [i,len,path,more] of pathsIn(line.text,t.cwd)){
        /* on this row, and for a joined line across a join (else the row's own line has it) */
        const span=(len,path)=>{if(crosses&&!line.segs.some(g=>g.at>i&&g.at<i+len))return null;
          const a=at(i),b=at(i+len-1);return y<a.y||y>b.y?null:{a,b,path,text:line.text.substr(i,len)};};
        const f={path,span:span(len,path),more:more.map(([l,p])=>span(l,p)).filter(Boolean),rooted:/^(?:[A-Za-z]:|~)/.test(line.text.substr(i,2)),pri};
        if(f.span||f.more.length)found.push(f);}};
    /* joined ones first: the whole path wins over the half of it on one row. A program that wraps at a space drops that
       space, so a joined line is read both ways: as it stands and with the space back */
    const joined=joinedLine(buf,own,cols);if(joined)add(joined,joined.at,true,2);
    const spaced=joined&&joinedLine(buf,own,cols,' ');if(spaced)add(spaced,spaced.at,true,1);
    add(own,i=>({x:i%cols+1,y:own.s+Math.floor(i/cols)+1}),false,0);
    const root=t.cwd?FS.norm(t.cwd)+FS.sep:'';
    const names=root?[...own.text.slice(0,800).matchAll(TL_NAME)].map(m=>{const i=m.index,at=i=>({x:i%cols+1,y:own.s+Math.floor(i/cols)+1});
      return {x:m[0],text:m[0],a:at(i),b:at(i+m[0].length-1)};}).filter(l=>y>=l.a.y&&y<=l.b.y):[];
    if(!found.length&&!names.length)return cb(undefined);
    (async()=>{
      /* as they stand: at most TL_BASE different words a hover, the row's own line first, then rooted ones; a word
         past that is no link this time and gets no longer forms */
      const base=new Array(found.length).fill(null),asked=new Set(),first=[];
      for(const i of found.map((f,i)=>i).sort((a,b)=>found[a].pri-found[b].pri||found[b].rooted-found[a].rooted)){
        const k=FS.norm(found[i].path);
        if(!asked.has(k)){if(asked.size>=TL_BASE){found[i].more=[];continue;}asked.add(k);}
        first.push(pathKind(found[i].path).then(kind=>{base[i]=kind;}));}
      await Promise.all(first);
      /* longer forms only for a word that does not exist as it stands: rooted ones first, then the row's own line */
      let left=TL_CALL;const tests=[];
      for(const f of found.filter((f,i)=>!base[i]).sort((a,b)=>b.rooted-a.rooted||a.pri-b.pri)){
        f.more=f.more.slice(0,left);left-=f.more.length;for(const m of f.more)tests.push(pathKind(m.path).then(k=>{m.kind=k;}));}
      await Promise.all(tests);
      const n=p=>(p.y-1)*cols+p.x,kept=[];
      found.forEach((f,i)=>{f.hit=base[i]?(f.span&&{...f.span,kind:base[i]}):f.more.find(m=>m.kind);});
      /* what names nothing from here may be the end of a path in this project */
      const ends=[];
      if(root)found.forEach((f,i)=>{if(base[i]||f.hit||f.rooted)return;
        for(const s of [f.span,...f.more])if(s&&FS.norm(s.path).startsWith(root)){const x=s.path.slice(root.length);if(TL_FILE.test(x))ends.push({f,s,x});}});
      if(ends.length||names.length){const got=await pathTails(t.cwd,[...ends,...names].map(e=>e.x));
        ends.forEach((e,i)=>{if(got[i].length&&!e.f.hit)e.f.hit={...e.s,path:got[i][0],kind:'file'};});
        /* the one in the window's own folder first */
        names.forEach((l,i)=>{const here=p=>FS.norm(p)===root+FS.norm(l.x),all=got[ends.length+i].slice().sort((a,b)=>here(b)-here(a));
          if(all.length)found.push({hit:{...l,path:all[0],kind:'file',all}});});}
      for(const l of [...found.filter(f=>f.rooted),...found.filter(f=>!f.rooted)].map(f=>f.hit))
        if(l&&!kept.some(k=>n(l.a)<=n(k.b)&&n(l.b)>=n(k.a)))kept.push(l);
      return kept.map(({a,b,path,text,kind,all})=>({range:{start:a,end:b},text,decorations:{underline:true,pointerCursor:true},
        hover:()=>{t.hoverLink={path,kind,all};},leave:()=>{if(t.hoverLink?.path===path)t.hoverLink=null;},
        activate:(ev)=>{if(ev.button!==0||!(ev.ctrlKey||ev.metaKey))return;if(all?.length>1)linkWhich(ev.clientX,ev.clientY,t,all,p=>linkOpen(p));else linkDefault(path,kind);}}));
    })().then(cb,()=>cb(undefined));}});
  /* The menu comes from a plain click only: a drag selects text, Shift+click extends a selection and a double-click selects
     the word (so the click waits a beat for a second one, as the sidebar's file rows do). Listened for on the way down, since
     a program that takes the mouse has xterm stop the event. */
  let down=null,wait=0;
  host.addEventListener('mousedown',ev=>{clearTimeout(wait);const h=t.hoverLink;
    down=h&&ev.button===0&&ev.detail<2&&!ev.ctrlKey&&!ev.metaKey&&!ev.shiftKey&&!ev.altKey?{x:ev.clientX,y:ev.clientY,h}:null;},true);
  host.addEventListener('click',ev=>{const d=down;down=null;
    if(!d||ev.button!==0||Math.hypot(ev.clientX-d.x,ev.clientY-d.y)>4||term.hasSelection())return;
    wait=setTimeout(()=>{if(tiles.includes(t)&&!dialogOpen&&!SP.open&&!term.hasSelection()){const h=d.h;if(h.all?.length>1)linkWhich(d.x,d.y,t,h.all,p=>linkMenu(d.x,d.y,t,p,'file'));else linkMenu(d.x,d.y,t,h.path,h.kind);}},220);},true);
}
/* xterm keeps what it found on the row under the pointer until the pointer is on another row. A full-screen program (Codex,
   OpenCode) scrolls by drawing its rows again, so a path that came in under the pointer was no link. When those rows have
   changed and no link is under the pointer, xterm is asked again (its own tracker: there is no public way), at most once
   every TL_FRESH ms and never while a button is held */
const TL_FRESH=120;
function linkFresh(term){
  let wait=0,was='';
  /* the row and its neighbors, as a wrapped path may run over them; was: as they stood when xterm last asked */
  const rows=y=>{const b=term.buffer.active;return [y-1,y,y+1].map(i=>i<0||i>=b.length?'':b.getLine(i)?.translateToString(true)||'').join('\n');};
  term.onRender(()=>{if(wait||term.buffer.active.type!=='alternate')return;
    wait=setTimeout(()=>{wait=0;try{
      const lk=term._core?.linkifier,ev=lk?._lastMouseEvent;if(!ev||lk._isMouseOut||lk.currentLink||ev.buttons)return;
      if(rows(lk._activeLine-1)===was)return;lk._wasResized=true;lk._lastBufferCell=undefined;lk._handleMouseMove(ev);
    }catch{}},TL_FRESH);});
  return y=>{was=rows(y);};
}
/* Ctrl+click: a folder is shown in the sidebar (else in Explorer); a file opens */
function linkDefault(p,kind){if(kind==='dir'){if(!sideShow(p))explorerShow(p,true);}else linkOpen(p);}
/* a web link from a terminal: http and https only, in the browser (the demo: a new tab). quiet: a source on one of
   Nova AI's cards, whose host Rust does not log (open_link's quiet) */
function openLink(uri,quiet=false){
  if(!/^https?:\/\//i.test(uri||''))return;
  if(SET.webIn&&brSite(uri)){brTo(uri);return;}
  if(IN_TAURI)desktop.nova.openLink(uri,quiet).catch(e=>toast('Could not open: '+e.message));
  else window.open(uri,'_blank','noopener,noreferrer');
}
/* a link clicked in a chat or terminal: a popup asks inline (Nova's browser) or the user's browser. "Remember" keeps the
   choice for that window only (memory). Never logs the address. */
function chatLink(uri,t,ev){
  if(!/^https?:\/\//i.test(uri||''))return;
  if(t?.linkPick){chatGo(t.linkPick,uri);return;}
  linkPop(uri,ev?.clientX??innerWidth/2,ev?.clientY??innerHeight/2,t);}
function chatGo(how,uri){
  log.debug('links','chat link',{how});
  if(how==='inline'){brTo(uri);return;}
  if(IN_TAURI)desktop.nova.openLink(uri,false).catch(e=>toast('Could not open: '+e.message));
  else window.open(uri,'_blank','noopener,noreferrer');}
function linkPop(uri,x,y,t){
  document.querySelector('.lk-pop')?.remove();
  const p=document.createElement('div');p.className='lk-pop';p.setAttribute('role','dialog');p.setAttribute('aria-label','Open link');
  p.innerHTML='<h4>Open this link</h4><p></p><div class="lk-b"><button class="p" data-w="inline">Inline in Nova</button><button data-w="ext">In my browser</button></div><label><input type="checkbox"> Remember my choice for this window</label>';
  p.querySelector('p').textContent=uri;surface.appendChild(p);
  const r=p.getBoundingClientRect();
  p.style.left=Math.max(8,Math.min(x+12,innerWidth-r.width-8))+'px';p.style.top=Math.max(8,Math.min(y+14,innerHeight-r.height-8))+'px';
  const close=()=>{p.remove();document.removeEventListener('pointerdown',away,true);document.removeEventListener('keydown',key,true);};
  const away=e=>{if(!p.contains(e.target))close();};
  /* keys: app.dialog */
  const key=e=>{if(e.key==='Escape'){e.preventDefault();close();}};
  p.addEventListener('click',e=>{const b=e.target.closest('[data-w]');if(!b)return;
    const how=b.dataset.w;if(p.querySelector('input').checked&&t)t.linkPick=how;close();chatGo(how,uri);});
  document.addEventListener('pointerdown',away,true);document.addEventListener('keydown',key,true);
  p.querySelector('[data-w=inline]').focus({preventScroll:true});}
async function linkOpen(p){
  if(TL_EXEC.test(p)){
    const r=await askChoice('Open '+baseName(p)+'?','This is a program or script. Opening it runs it with Windows, as double-clicking it in Explorer would.',[['cancel','Cancel'],['run','Open it',true]]);
    if(r!=='run')return;
    if(REAL)desktop.shell.openPath(p).catch(e=>toast('Could not open: '+e.message));else toast('Files open in their own apps in the installed Nova.');return;}
  openPeek(p);
}
function sideShow(p){if(!rootPath||!within(p,rootPath))return false;
  /* a hidden sidebar comes back first, open, so the row can be seen (as the keys into the file list do) */
  if(sideGone()){setHidden(false);if(SIDE.collapsed)setCollapsed(false);}
  sideReveal(p).then(ok=>{if(!ok)toast('Not found in the sidebar (a filter may hide it)');},()=>{});return true;}
function explorerShow(p,dir){
  if(!REAL){toast('Explorer opens in the installed Nova.');return;}
  if(dir)desktop.shell.openPath(p).catch(e=>toast('Could not open: '+e.message));
  else desktop.childProcess.exec('explorer.exe /select,"'+p+'"',{timeout:8000}).catch(()=>{});
}
/* several files have the name that was clicked: which one. Each row is the file's folder, seen from the window's */
function linkWhich(x,y,t,all,pick){
  const top=all.map(FS.parent).reduce((a,b)=>{while(!within(b,a)&&FS.parent(a)!==a)a=FS.parent(a);return a;});
  const label=p=>{const d=FS.parent(p);if(FS.norm(d)===FS.norm(t.cwd))return 'This folder';
    const r=d.slice(top.length).split(/[\\/]/).filter(Boolean);return r.length?(r.length>4?'...'+FS.sep:'')+r.slice(-4).join(FS.sep):baseName(top);};
  openMenu(x,y,{title:'Which '+baseName(all[0])+'?',noShells:true,groups:[{items:all.map(p=>['◉',label(p),fileColor(p),()=>pick(p)])}]});
}
function linkMenu(x,y,t,p,kind){
  const dir=kind==='dir',c=dir?hashColor(baseName(p)):fileColor(p),cwd=dir?p:FS.parent(p),items=[];
  if(!dir){items.push(['◉',TL_EXEC.test(p)?'Open (runs it)':'Open',c,()=>linkOpen(p)]);items.push(['⊞','Pin to board',c,()=>openFileTile(p)]);}
  if(rootPath&&within(p,rootPath))items.push(['⌖','Show in sidebar',c,()=>sideShow(p)]);
  items.push(['↗','Show in Explorer',c,()=>explorerShow(p,dir)]);
  items.push(['⧉','Copy path',c,()=>{navigator.clipboard?.writeText(p).then(()=>toast('Path copied'),()=>toast('Could not copy'));}]);
  items.push(['>_',dir?'Open in a new terminal':'Open its folder in a new terminal',c,()=>createTerm({cwd,x:40+tiles.length*28,y:56+tiles.length*28,link:t,type:REAL?null:'ls'})]);
  openMenu(x,y,{title:baseName(p)||p,noShells:true,groups:[{items}]});
}
function setRoot(p){selectRow(null);rootPath=p;if($('#tsearch-in').value)treeSearch(false);$('#root-in').value=p;if(REAL)store.set('canvas-terminal-root',p);if(DECK?.on)deckRootSet();else renderDir(p,$('#tree'));gitInit(p);
  SP.list=null;if(IN_TAURI&&REAL)idxSoon(p);}
/* keys: side.root */
$('#root-in').addEventListener('keydown',async e=>{if(e.key!=='Enter')return;let v=e.target.value.trim();if(!v)return;
  if(REAL&&v.startsWith('~'))v=FS.home+v.slice(1);
  try{if(!REAL||!(await desktop.fs.stat(v)).isDirectory)throw 0;setRoot(v);}catch{toast(REAL?'That folder does not exist':'The demo shows sample files only');e.target.value=rootPath;}});
/* Find a project folder: shows the folders whose name contains the text, at the top level and inside folders that only
   group projects (C:\Code\Work\project; never inside a project), with the folders above them. The folders to look
   through are listed once for a search (TF.dirs). A match's parents are opened, and folded again when the match
   goes or the field is emptied, unless the selected row is in them. Files stay hidden while a filter is on, except inside a
   match. tfPaint only sets classes (patchDir calls it for every listing); treeFilter does the listing and opening. */
const TF={dirs:null,root:'',seq:0,hits:null,opened:new Map()},TF_DEPTH=3,TF_MAX=3000,TF_SHOW=200;
async function tfList(root){
  const out=[];let level=[root];
  for(let d=0;d<TF_DEPTH&&level.length&&out.length<TF_MAX;d++){
    const lists=await Promise.all(level.map(p=>FS.list(p).catch(()=>[])));
    const kids=lists.flat().filter(e=>e.dir).slice(0,TF_MAX-out.length).map(e=>({path:e.path,name:e.name.toLowerCase()}));out.push(...kids);
    /* only folders that group others are looked into: no projects, build folders or dot folders */
    const next=kids.filter(k=>!k.name.startsWith('.')&&!SP_SKIP.has(k.name)&&!REPOS.has(FS.norm(k.path))).map(k=>k.path);
    const tops=new Set(REAL&&next.length?(await desktop.nova.findRepos(next).catch(()=>[])).map(p=>FS.norm(p)):[]);
    level=next.filter(p=>!tops.has(FS.norm(p)));}
  return out;
}
function tfPaint(){
  /* the Fleet Deck filters its own lists (deckFilter) */
  if(DECK?.on){if($('#tsearch-in').value.trim())deckFilter();else for(const li of document.querySelectorAll('#tree li.tf-off,#deck-list>li.tf-off'))li.classList.remove('tf-off');return;}
  const tree=$('#tree'),hits=TF.hits;tree.querySelector(':scope>.tf-none')?.remove();
  if(!hits){tree.querySelectorAll('.tf-off').forEach(li=>li.classList.remove('tf-off'));return;}
  const ups=new Set();for(const h of hits.keys())for(let q=h,i=0;i<=TF_DEPTH;i++){ups.add(q);const u=FS.norm(FS.parent(q));if(!u||u.length>=q.length)break;q=u;}
  const walk=ul=>{for(const li of ul.children){const r=li.querySelector(':scope>.row'),k=r&&FS.norm(r.dataset.path),hit=hits.has(k);
    li.classList.toggle('tf-off',!r||!r.classList.contains('dir')||!(hit||ups.has(k)));
    const sub=li.querySelector(':scope>ul');
    /* everything inside a match shows as usual, unless a match is in there too */
    if(sub&&hit)sub.querySelectorAll('.tf-off').forEach(x=>x.classList.remove('tf-off'));else if(sub&&ups.has(k))walk(sub);}};
  walk(tree);
  if(!hits.size&&TF.dirs)tree.insertAdjacentHTML('beforeend','<li class="note tf-none">No folder with that name</li>');
}
async function treeFilter(){
  if(DECK?.on)return deckFilter();
  const my=++TF.seq,q=$('#tsearch-in').value.trim().toLowerCase(),on=!!q,root=rootPath;
  if(TF.root!==root){TF.dirs=null;TF.opened.clear();}
  if(on&&!TF.dirs){const dirs=await tfList(root);if(my!==TF.seq)return;TF.dirs=dirs;TF.root=root;}
  const found=on?TF.dirs.filter(d=>d.name.includes(q)).slice(0,TF_SHOW):[];
  TF.hits=on?new Map(found.map(d=>[FS.norm(d.path),d.path])):null;
  /* the folders above the matches, nearest the root first */
  const need=new Map(),rk=FS.norm(root);
  for(const d of found){const up=[];for(let p=FS.parent(d.path),i=0;i<TF_DEPTH&&FS.norm(p)!==rk;i++,p=FS.parent(p))up.unshift(p);for(const p of up)need.set(FS.norm(p),p);}
  /* fold what an earlier search opened and this one does not need, the deepest first */
  for(const [k,p] of [...TF.opened].reverse())if(!need.has(k)){TF.opened.delete(k);if(!(selPath&&k!==FS.norm(selPath)&&within(selPath,p)))rowFor(p)?._close?.();}
  tfPaint();
  for(const [k,p] of need){const r=rowFor(p);if(!r||r.classList.contains('open'))continue;TF.opened.set(k,p);await r._open?.();if(my!==TF.seq)return;}
  tfPaint();
}
/* the field is always there (round 112 C): treeSearch(true) puts the keys in it, treeSearch(false) empties it */
function treeSearch(open){const inp=$('#tsearch-in');
  if(open)inp.focus();else if(inp.value){inp.value='';treeFilter();}}
/* a search is over once a folder is picked */
const treeSearchDone=()=>treeSearch(false);
/* each new search looks at the disk again, so new projects are found */
$('#tsearch-in').addEventListener('focus',e=>{if(!e.target.value){TF.dirs=null;DECK_TF.dirs=null;}});
$('#tsearch-in').addEventListener('input',treeFilter);
/* keys: app.escape */
$('#tsearch-in').addEventListener('keydown',e=>{if(e.key!=='Escape')return;e.stopPropagation();if(e.target.value)treeSearch(false);else e.target.blur();});
const newTerm=sh=>createTerm({cwd:rootPath,x:40+tiles.length*28,y:56+tiles.length*28,link:front,shell:sh});
/* + opens the shell picker: click a shell to open it (the default one is marked; Settings > Terminals changes it) */
let menu=null;
/* a sub-menu opens on top of the menu that opened it; closing the parent closes both */
let subMenu=null;
function closeSub(instant){if(!subMenu)return;const s=subMenu;subMenu=null;s.classList.remove('on');if(instant)s.remove();else setTimeout(()=>s.remove(),160);}
function closeMenu(instant){closeSub(instant);if(!menu)return;const m=menu;menu=null;m._closed?.();m.classList.remove('on');$('#new-btn').setAttribute('aria-expanded','false');$('#files-btn').setAttribute('aria-expanded','false');HUB?.over?.setAttribute('aria-expanded','false');if(instant)m.remove();else setTimeout(()=>m.remove(),160);peekRelease();}
function renderMenu(m,ctx){
  const def=defaultShell();
  m.innerHTML='<div class="hd"></div>';m.firstChild.textContent=ctx.title;
  /* mid: the item's id (data-mid), which use_app's approval tables name */
  const item=(g,label,color,fn,sub,mid)=>{const b=document.createElement('button');b.className='mi';b.setAttribute('role','menuitem');b.style.setProperty('--c',color);if(mid)b.dataset.mid=mid;
    b.innerHTML='<span class="g"></span><span class="nm"></span>'+(sub?'<span class="sub"></span>':'');if(String(g).startsWith('<svg'))b.querySelector('.g').innerHTML=g;else b.querySelector('.g').textContent=g;b.querySelector('.nm').textContent=label;
    if(sub){b.querySelector('.sub').textContent=sub;b.dataset.tip=sub;}
    /* fn.keep: the item opens a sub-menu beside it and the menu stays (the window's git menu) */
    if(fn.keep)b.dataset.keep='1';
    /* fn.path: the file the item acts on, for use_app's approval key (never shown, never logged) */
    if(fn.path)b._path=fn.path;
    /* the click goes to fn (a card opened by keyboard, detail 0, takes the keys) */
    b.onclick=e=>{if(fn.keep){fn(b);return;}closeMenu();fn(e);};m.appendChild(b);};
  const hd=t=>{if(!t)return;m.insertAdjacentHTML('beforeend','<div class="hd"></div>');m.lastChild.textContent=t;};
  if(ctx.before){ctx.before.forEach(x=>item(...x));if(!ctx.noShells||ctx.groups?.length)m.insertAdjacentHTML('beforeend','<hr>');}
  if(ctx.groups)ctx.groups.forEach((gr,i)=>{if(i)m.insertAdjacentHTML('beforeend','<hr>');hd(gr.title);gr.items.forEach(x=>item(...x));});
  if(ctx.noShells)return;
  /* the default shell is marked; Settings > Terminals changes it (the administrator switch is in Settings too) */
  if(ctx.shellsTitle){m.insertAdjacentHTML('beforeend','<hr>');hd(ctx.shellsTitle);}
  for(const sh of SHELLS){const b=document.createElement('button');b.className='mi';b.setAttribute('role','menuitem');b.style.setProperty('--c',shellColor(sh));
    b.innerHTML='<span class="g"></span><span class="nm"></span>';b.querySelector('.g').textContent=sh.g;b.querySelector('.nm').textContent=sh.name;
    if(sh.id===def.id)b.insertAdjacentHTML('beforeend','<span class="def on" data-tip="New terminals use this shell. Change it in Settings, under Shells">Default</span>');
    b.onclick=()=>{closeMenu();ctx.open(sh);};
    m.appendChild(b);}
  if(ctx.after){m.insertAdjacentHTML('beforeend','<hr>');ctx.after.forEach(x=>x==='-'?m.insertAdjacentHTML('beforeend','<hr>'):item(...x));}
}
/* one menu, opened from + or by right-click; grows out of the point that opened it */
function openMenu(x,y,ctx){
  if(ctx.sub)closeSub(true);else closeMenu(true);
  const app=$('#app'),ar=app.getBoundingClientRect();
  const m=document.createElement('div');m.className='menu';m.setAttribute('role','menu');renderMenu(m,ctx);
  m.style.visibility='hidden';app.appendChild(m);
  const w=m.offsetWidth,h=m.offsetHeight;let left=x-ar.left,top=y-ar.top,ox='left',oy='top';
  if(left+w>ar.width-8){left=Math.max(8,left-w);ox='right';}
  if(top+h>ar.height-8){top=Math.max(8,top-h);oy='bottom';}
  m.style.left=left+'px';m.style.top=top+'px';m.style.transformOrigin=oy+' '+ox;m.style.visibility='';
  if(ctx.sub){m.style.zIndex=81;subMenu=m;}else menu=m;
  requestAnimationFrame(()=>{m.classList.add('on');m.querySelector('.mi')?.focus({preventScroll:true});});
  return m;
}
/* the sidebar header's Settings and Keyboard shortcuts buttons (the demo; the app has them in its top bar) */
$('#set-btn').addEventListener('click',()=>togglePrefs('settings'));
/* the globe outside the app (the app has it in its top bar) */
for(const id of ['web-btn','rail-web'])$('#'+id).addEventListener('click',()=>brToggle());
$('#keys-btn').addEventListener('click',()=>togglePrefs('keys'));
$('#new-btn').addEventListener('click',e=>{
  e.stopPropagation();if(menu&&menu.dataset.from==='plus'){closeMenu();return;}
  const r=$('#new-btn').getBoundingClientRect(),ai=aiItems(a=>a.n,rootPath,undefined,true);
  const m=openMenu(r.left,r.bottom+6,{...(ai?{title:'New in '+baseName(rootPath),groups:[{title:'Agents',items:ai}],shellsTitle:'Terminals'}:{title:'New terminal in '+baseName(rootPath)}),open:sh=>newTerm(sh)});
  m.dataset.from='plus';$('#new-btn').setAttribute('aria-expanded','true');
});
document.addEventListener('pointerdown',e=>{
  if(subMenu&&!subMenu.contains(e.target)){if(menu&&menu.contains(e.target)){closeSub();return;}}
  if(menu&&!menu.contains(e.target)&&!(subMenu&&subMenu.contains(e.target))&&!(e.target.closest&&e.target.closest('#new-btn,#files-btn,.lay-btn,.hub-over,.bar .wg')))closeMenu();},true);
/* right-click on the empty board: a terminal right where you clicked */
/* keys: win.board-menu */
board.addEventListener('contextmenu',e=>{if(e.target!==board&&e.target!==svg)return;const pt=boardPoint(e);if(pt.onBar)return;e.preventDefault();
  const bx=pt.x,by=pt.y;
  openMenu(e.clientX,e.clientY,{title:'New window here, in '+baseName(rootPath),
    before:aiItems(a=>a.s+' here',rootPath,{x:bx-20,y:by-17},true),
    open:sh=>createTerm({cwd:rootPath,x:bx-20,y:by-17,link:nearestTile(bx,by),shell:sh}),
    after:[fullMenuItem()]});});
/* right-click on a sidebar row: open things in that folder (or the file's folder) */
/* what a file can run: package.json scripts (with the folder's package manager), or the file itself */
async function fileRunners(p){
  /* the command is typed into a new terminal with the default shell, so names are quoted for that shell */
  const name=baseName(p).toLowerCase(),e=extOf(p),dir=FS.parent(p),k=shellKind(defaultShell().id),q=quoteFor(k,p),win=FS.sep==='\\';
  if(q==null)return null;
  if(name==='package.json'){
    let scripts={};try{const r=await FS.load(p);scripts=JSON.parse(r.text||'{}').scripts||{};}catch{}
    const names=Object.keys(scripts);if(!names.length)return null;
    let pm='npm';
    if(REAL){for(const [f,m] of [['pnpm-lock.yaml','pnpm'],['yarn.lock','yarn'],['bun.lockb','bun'],['bun.lock','bun']])if(await desktop.fs.exists(dir+FS.sep+f).catch(()=>false)){pm=m;break;}}
    /* a script name comes from the file, so it is quoted like a path */
    const run=s=>pm+' run '+quoteFor(k,s);
    return{title:'Scripts ('+pm+')',items:names.slice(0,20).filter(s=>quoteFor(k,s)!=null).map(s=>['▶',s,'#30D158',()=>runIn(dir,run(s),s),String(scripts[s])])};
  }
  /* PowerShell runs a quoted path with &; other shells start PowerShell for a .ps1 */
  const ps1=k==='ps'?'& '+q:(win&&!SHELLS.some(s=>s.id==='pwsh')?'powershell -File ':'pwsh -File ')+q;
  const cmd={ps1,py:'python '+q,js:'node '+q,mjs:'node '+q,ts:'npx tsx '+q,sh:'bash '+q,bat:k==='ps'?'& '+q:q,cmd:k==='ps'?'& '+q:q,go:'go run '+q}[e];
  if(!cmd)return null;
  /* file.run: Nova AI's press asks first (NOVA_PRESS_ASK), keyed on the file (fn.path) */
  const go=()=>runIn(dir,cmd,baseName(p));go.path=p;
  return{title:'Run',items:[['▶','Run '+baseName(p),'#30D158',go,cmd,'file.run']]};
}
function runIn(cwd,cmd,label){
  const t=createTerm({cwd,x:40+tiles.length*28,y:56+tiles.length*28,link:front,run:cmd});
  toast('Running '+label+' in '+baseName(cwd));return t;
}
async function sideCtxMenu(e){if(e.target.closest('input'))return;let row=e.target.closest('.row');
  /* a listed subfolder's indent or note stands for that folder */
  const here=listDir(e.currentTarget);
  if(!row&&SIDE_FILES()){const f=folderAt(e.target);if(f&&FS.norm(f)!==FS.norm(here))row=rowFor(f);}
  const at=()=>({x:40+tiles.length*28,y:56+tiles.length*28}),x=e.clientX,y=e.clientY;
  /* empty sidebar space stands for the sidebar's own folder (the root; in the deck's drawer, the folder it shows), like the background of an Explorer window */
  if(!row){if(!SIDE_FILES())return;e.preventDefault();selectRow(null);
    const m=openMenu(x,y,{title:'Open in '+baseName(here),before:aiItems(a=>'Open with '+a.s,here),
      open:sh=>createTerm({cwd:here,...at(),link:front,shell:sh,type:REAL?null:'ls'}),
      after:[['↗','Show in File Explorer','#64D2FF',()=>explorerShow(here,true)],'-',...rootMenuItems(here),'-',sideHideItem()]});
    armPaste(m);return;}
  e.preventDefault();
  const p=row.dataset.path,dir=row.classList.contains('dir'),cwd=dir?p:FS.parent(p);
  /* a row of a selection of many: the menu for all of them (the Nova app: Copy, Cut, Delete); an unselected row
     is selected alone first, as in Explorer (so is any row in the demo, which has nothing to do with many) */
  if(SIDE_FILES()&&isSel(p)&&SEL.size>1){const its=selItems(row).map(x=>x.path);
    if(its.length>1){selPath=p;openMenu(x,y,{title:itemsText(its.length),noShells:true,groups:[{items:clipMenuItems(null,false,its)},{items:[deleteMenuItem(its)]}]});return;}}
  if(!isSel(p)||SEL.size>1)selectRow(p);
  /* the Nova app: Copy, Cut, Paste (folders), New folder (folders), Rename and Delete, as in Explorer */
  const clipItems=SIDE_FILES()?clipMenuItems(p,dir):[],manage=SIDE_FILES()?manageItems(p,dir):dir?[cloneMenuItem(p)]:[];
  /* keys: search.folder */
  const proj=repoFor(p),search=[[PF_IC.search,proj&&FS.norm(proj.top)===FS.norm(p)?'Search in '+baseName(p):'Search in this folder','#66D4CF',()=>spOpen('content',{scope:proj&&FS.norm(proj.top)===FS.norm(p)?{type:'project',path:p}:{type:'folder',path:p}}),'Ctrl+Shift+F'],
    ...(proj&&FS.norm(proj.top)!==FS.norm(p)&&within(p,proj.top)?[[chipCode(baseName(proj.top)),'Search in '+baseName(proj.top),hashColor(baseName(proj.top)),()=>spOpen('content',{scope:{type:'project',path:proj.top}})]]:[])];
  if(dir){
    /* opens at once; the dev server items (they read package.json) join it when they are ready */
    const ctx={title:'Open in '+baseName(p),
    before:aiItems(a=>'Open with '+a.s,cwd),
    open:sh=>createTerm({cwd,...at(),link:front,shell:sh,type:REAL?null:'ls'}),
    after:[...search,['↗','Show in File Explorer','#64D2FF',()=>explorerShow(p,false)],...(row.classList.contains('pcard')?[deckFavItem(p)]:[]),...(clipItems.length?['-',...clipItems]:[]),...(manage.length?['-',...manage]:[])]};
    const m=openMenu(x,y,ctx);if(SIDE_FILES())armPaste(m);
    /* m._late: Nova AI's right-click (seeMenuOpen) waits on it for these items */
    m._late=svMenuItems(p).then(dev=>{if(!dev.length||menu!==m)return;
      /* the new items join the open menu above "Search in"; the rest stays as it is (Paste keeps its state) */
      const tmp=document.createElement('div');renderMenu(tmp,{title:'',noShells:true,groups:[{items:dev}]});
      const at=[...m.querySelectorAll('.mi')].find(b=>b.querySelector('.nm')?.textContent.startsWith('Search in'));if(!at)return;
      const hr=document.createElement('hr');at.before(...tmp.querySelectorAll('.mi'),hr);}).catch(()=>{});
    return;}
  /* files: no shell list, just what you do with the file, plus anything it can run */
  const before=[['◉','Peek',fileColor(p),()=>openPeek(p)],['⊞','Pin to board',fileColor(p),()=>openFileTile(p)]];
  if(REAL)before.push(['↗','Open in its app',fileColor(p),()=>desktop.shell.openPath(p).catch(err=>toast('Could not open: '+err.message))]);
  before.push(['↗','Show in File Explorer','#64D2FF',()=>explorerShow(p,false)]);
  const runners=await fileRunners(p);
  const groups=runners?[runners]:[];if(manage.length)groups.unshift({items:manage});if(clipItems.length)groups.unshift({items:clipItems});
  openMenu(x,y,{title:baseName(p),noShells:true,before,groups});}
$('#tree').addEventListener('contextmenu',sideCtxMenu);
