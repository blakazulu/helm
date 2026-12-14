/* ==================== peek, then pin ==================== */
let peek=null;
/* line and find: a search match (the editor at that line, its matches marked, a counter to step through them) */
/* programs and other binaries with nothing to show: no preview (the row's menu opens or shows them) */
const NO_PEEK=/\.(exe|dll|msi|msix|appx|com|scr|sys|lnk|jar|bin|obj|pdb|lib|o|so|dylib|iso|img)$/i;
async function openPeek(path,{tab,line,find}={}){
  if(isSel(path))selPath=path;else selectRow(path);
  if(NO_PEEK.test(path)){toast(baseName(path)+' has no preview. Right-click it to open it or show it in File Explorer');return;}
  recentAdd(path);
  if(peek&&peek.path===path){if(line){peek.v.goto(line,find);peekFind(peek);}return;}
  if(peek){await closePeek(!peek.v.dirty);if(peek)return;}
  const scrim=document.createElement('div');scrim.className='peek-scrim';
  const card=document.createElement('div');card.className='peek';card.setAttribute('role','dialog');card.setAttribute('aria-label','Preview of '+baseName(path));card.style.setProperty('--c',fileColor(path));
  card.innerHTML=`<div class="peek-head"><span class="ic">${fileIcon(baseName(path),false)}</span><b></b><span class="pp"><bdi></bdi></span><div class="acts">${REAL?`<button class="mini open"${hkAttrs('file.app','Open in its app')}>Open in its app</button>`:''}<button class="mini close">Close<kbd>Esc</kbd></button></div></div>`;
  card.querySelector('b').textContent=baseName(path);card.querySelector('.pp bdi').textContent=path;card.querySelector('.pp').dataset.tip=path;
  const v=fileView(path,{tab,line,find,pin:v=>peekPin(v)});
  card.appendChild(v.el);surface.append(scrim,card);
  requestAnimationFrame(()=>{scrim.classList.add('on');card.classList.add('on');});
  scrim.onclick=()=>closePeek();card.querySelector('.close').onclick=()=>closePeek();
  card.querySelector('.open')?.addEventListener('click',()=>v.openApp());
  peek={path,scrim,card,v};watchSoon();
  if(line){card.tabIndex=-1;card.focus({preventScroll:true});peekFind(peek);}
}
/* the match counter of a peek opened from search: "2 of 5 lines" with previous and next (Shift+Enter, Enter),
   Ctrl+Enter pins it at the line (fvKey, for every peek). Built once the text is loaded. */
const PK_UP='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5L6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const PK_DOWN='<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function peekFind(p){
  p.v.ready.then(()=>{if(peek!==p||!p.v.find||p.v.kind!=='text')return;
    /* the matching lines are the ones search returned */
    const hits=[...new Set((p.v.find.lines||[]).map(x=>x[0]))].sort((a,b)=>a-b);
    p.hits=hits;const acts=p.card.querySelector('.acts');acts.querySelector('.pk-find')?.remove();if(!hits.length)return;
    const w=document.createElement('span');w.className='pk-find';w.style.display='contents';
    w.innerHTML=`<span class="mc"></span><button class="mini ico" data-pk="prev" aria-label="Previous match (Shift+Enter)" data-tip="Previous match (Shift+Enter)">${PK_UP}</button><button class="mini ico" data-pk="next" aria-label="Next match (Enter)" data-tip="Next match (Enter)">${PK_DOWN}</button>`;
    acts.prepend(w);
    const count=()=>{const i=hits.indexOf(p.v.line);w.querySelector('.mc').textContent=(i<0?'-':i+1)+' of '+nf(hits.length)+(hits.length===1?' line':' lines');};count();
    p.go=d=>{let i=hits.indexOf(p.v.line);if(i<0){i=d>0?hits.findIndex(n=>n>p.v.line):hits.length-1-[...hits].reverse().findIndex(n=>n<p.v.line);if(i<0||i>=hits.length)i=d>0?0:hits.length-1;}else i=(i+d+hits.length)%hits.length;
      p.v.goto(hits[i]);count();};
    w.addEventListener('click',e=>{const b=e.target.closest('[data-pk]');if(b)p.go(b.dataset.pk==='next'?1:-1);});
    if(!p.keys){p.keys=true;
      /* keys: search.next */
      p.card.addEventListener('keydown',e=>{if(!p.go||e.target.closest?.('textarea,input,select'))return;
        if(e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();e.stopPropagation();p.go(e.shiftKey?-1:1);}});}
  });
}
/* Pin to board (its button, Ctrl+Enter): the peek becomes a window, which takes the keys. Unsaved edits go with it.
   A window of that file with other unsaved edits: which to keep is asked first, over the peek, so Esc (or a click
   beside the question) cancels the pin and leaves the peek open with its edits. */
async function peekPin(v){
  const p=peek;if(!p||p.v!==v||p.pinning)return;
  const st={tab:v.tab,draft:v.dirty?v.draft:null,line:v.line,find:v.find};
  const ex=tiles.find(t=>t.kind==='file'&&hkLive(t)&&FS.norm(t.path)===FS.norm(v.path));
  if(ex&&st.draft!=null){
    p.pinning=true;
    try{await ex.view.ready;
      const w=ex.view;
      if(w.kind==='text'&&!w.lossy&&w.dirty&&w.draft!==st.draft&&st.draft!==w.text){
        const r=await askChoice('Two sets of unsaved edits','The window and the peek of '+baseName(v.path)+' both have changes. Keep which?',[['window',"Keep the window's"],['peek',"Use the peek's",true]]);
        if(r==='cancel'||peek!==p||!hkLive(ex))return;
        st.use=r==='peek';}
      st.draft=v.dirty?v.draft:null;
    }finally{p.pinning=false;}
    if(peek!==p)return;}
  closePeek(v.dirty);
  const t=openFileTile(v.path,st);
  if(t){bringToFront(t);hkFocus(t);}
}
async function closePeek(instant){if(!peek||dialogOpen)return;const p=peek;
  if(p.v.dirty&&!instant){const r=await askSave(baseName(p.path));if(r==='cancel')return;if(r==='save'&&!(await p.v.save()))return;if(peek!==p)return;}
  peek=null;watchSoon();p.v.destroy();p.scrim.classList.remove('on');p.card.classList.remove('on');
  setTimeout(()=>{p.scrim.remove();p.card.remove();},instant?0:260);}
function openFileTile(path,{tab,x,y,draft,line,find,use}={}){
  recentAdd(path);
  /* a window of this file that is closing (its 190 ms fade) is not reused: it is gone a moment later */
  const ex=tiles.find(t=>t.kind==='file'&&!t.el.classList.contains('closing')&&FS.norm(t.path)===FS.norm(path));
  if(ex){bringToFront(ex);ping(ex);
    /* unsaved edits handed in (a peek pinned over a window of the same file) are never dropped: the window takes them.
       use: the answer peekPin already got (true: the peek's, false: the window's); without it the question is asked here */
    const v=ex.view;
    if(draft!=null||line||tab)v.ready.then(async()=>{
      if(draft!=null&&v.kind==='text'&&!v.lossy&&draft!==v.draft&&draft!==v.text){
        if(use==null){use=true;
          if(v.dirty&&v.draft!==draft)use=(await askChoice('Two sets of unsaved edits','The window and the peek of '+baseName(path)+' both have changes. Keep which?',[['window',"Keep the window's"],['peek',"Use the peek's",true]],ex.el))==='peek';}
        if(use)v.takeDraft(draft);}
      if(line)v.goto(line,find);else if(tab)v.show(tab);});
    return ex;}
  /* every file window (text or preview) opens at 1280 x 1024, or the board's size when that is smaller */
  const W=board.clientWidth,H=boardH(),{w,h}=newSize(true),n=tiles.filter(t=>t.kind==='file').length;
  const link=homeTerm(path);
  const t=makeWindow({kind:'file',title:baseName(path),sub:path,color:fileColor(path),x:x??(W-w)/2+n*26,y:y??(H-h)/2-20+n*26,w,h,link});
  t.path=path;sideFollow(t);const v=fileView(path,{tab,draft,line,find});t.view=v;t.body.appendChild(v.el);
  v.onDirty=d=>{t.el.querySelector('.bar b').textContent=baseName(t.path)+(d?'  ●':'');renderStrip();};
  t.onClose=()=>v.destroy();
  /* text dragged here from another window: ask inside this window, then paste at its cursor */
  let depth=0;const isText=e=>!e.dataTransfer.types.includes('application/x-canvas-path')&&e.dataTransfer.types.includes('text/plain')&&dragFrom!==t;
  t.el.addEventListener('dragenter',e=>{if(!isText(e))return;e.preventDefault();depth++;t.el.classList.add('over');});
  t.el.addEventListener('dragleave',e=>{if(!isText(e))return;if(--depth<=0){depth=0;t.el.classList.remove('over');}});
  t.el.addEventListener('dragover',e=>{if(!isText(e))return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';});
  t.el.addEventListener('drop',async e=>{if(!isText(e))return;e.preventDefault();e.stopPropagation();depth=0;t.el.classList.remove('over');ghost.classList.remove('on');
    const txt=e.dataTransfer.getData('text/plain').replace(/\r\n/g,'\n');if(!txt||v.kind!=='text'||v.lossy)return;
    bringToFront(t);const n=txt.split('\n').length,first=txt.split('\n')[0].trim();
    const r=await askChoice('Paste into '+baseName(t.path)+'?',(n>1?n+' lines, starting with: ':'')+(first.length>60?first.slice(0,60)+'…':first),[['cancel','Cancel'],['paste','Paste',true]],t.el);
    if(r==='paste'){v.insertText(txt);toast('Pasted into '+baseName(t.path));}});
  ping(t);renderStrip();return t;
}

