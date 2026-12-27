/* ==================== file view: preview, edit, diff ==================== */
const views=new Set();
function fileView(path,opts={}){
  let ext=extOf(path),md=ext==='md',pk=pvKind(path);
  const el=document.createElement('div');el.className='fv';el.tabIndex=-1;
  el.innerHTML=`<div class="fv-bar"><div class="seg"></div><span class="fv-tools"></span><span class="fv-stat"></span><span class="tg fv-insp" hidden><button class="ib insp-tog" data-tip="Inspector (Ctrl+I)" aria-label="Inspector" aria-pressed="false">${pic('panel')}</button></span><button class="mini fv-save" data-tip="Save (Ctrl+S)" disabled hidden>Save</button>${opts.pin?`<button class="mini pri fv-pin"${hkAttrs('file.pin','Pin to board')}>Pin to board</button>`:''}</div><div class="fv-body"><div class="msg">Loading…</div></div>`;
  const v={path,el,tab:null,dirty:false,draft:opts.draft??null,kind:null,text:'',orig:null,eol:'\n',onDirty:()=>{},line:opts.line||0,find:opts.find||null};
  const seg=el.querySelector('.seg'),body=el.querySelector('.fv-body'),stat=el.querySelector('.fv-stat'),saveBtn=el.querySelector('.fv-save');
  const tools=el.querySelector('.fv-tools'),inspWrap=el.querySelector('.fv-insp'),inspBtn=inspWrap.firstChild;
  const cur=()=>v.draft??v.text;
  /* word wrap: the editor's button (the Edit tab only: tables, pictures, documents and the Markdown preview have their own
     layout); one choice for every file (WRAP), so every open editor follows it */
  const wrapBox=document.createElement('span');wrapBox.className='tg fv-wrap';
  wrapBox.innerHTML=`<button class="ib"${hkAttrs('file.wrap','Word wrap')} aria-label="Word wrap" aria-pressed="${WRAP.on}">${pic('wrap')}</button>`;
  wrapBox.firstChild.onclick=()=>setWrap(!WRAP.on);
  v.wrapSync=()=>{wrapBox.firstChild.setAttribute('aria-pressed',String(WRAP.on));v.edWrap?.();};
  /* Alt+Z and Nova AI: only where the editor shows */
  v.wrapKey=()=>{if(v.tab!=='Edit'||!body.querySelector('.ed'))return false;setWrap(!WRAP.on);return true;};
  /* kind "doc": a file shown only as a preview (PDF, Word, Excel, the head of a large CSV) */
  const tabs=()=>v.kind==='doc'?['Preview']:v.kind!=='text'?[]:[...(md||pk?['Preview']:[]),'Edit',...(v.orig!=null&&chgOf(path)?['Diff']:[])];
  const setDirty=d=>{v.dirty=d;saveBtn.disabled=!d;v.onDirty(d);updStat();};
  async function load(){
    v.bytes=null;v.partial=false;
    v.why=null;
    try{if(pk==='image'&&ext!=='svg'){const r=await FS.bytes(path,IMG_MAX);v.size=r.size;if(r.kind==='large')v.kind='large';else{v.kind='doc';v.bytes=r.bytes;
          const d=imgDims(r.bytes,ext);if(d&&d.w*d.h>IMG_PIXELS){v.kind='large';v.bytes=null;v.why=`This image is ${nf(d.w)} x ${nf(d.h)} pixels, more than Nova previews.`;log.warn('preview','image refused',{type:ext,bytes:r.size,mp:Math.round(d.w*d.h/1e6)});}}}
      /* video and audio: a stream (the Nova app) or a data URL; the token is closed with the view or on reload */
      else if(pk==='video'||pk==='audio'){v.media?.close();v.media=null;const r=await FS.media(path);v.size=r.size;if(r.kind==='large')v.kind='large';else{v.kind='doc';v.media=r;}}
      else if(pk&&PV_MAX[pk]){const r=await FS.bytes(path,PV_MAX[pk]);v.size=r.size;if(r.kind==='large')v.kind='large';else{v.kind='doc';v.bytes=r.bytes;}
        if(v.kind==='doc'&&pk!=='pdf'){const z=zipSafe(v.bytes);if(!z.ok){v.kind='large';v.bytes=null;v.why='This file unpacks to '+fmtSize(z.us)+', more than Nova previews.';
          log.warn('preview','zip refused',{type:pk,bytes:v.size,unpacked:z.us});}}}
      else{const r=await FS.load(path);v.kind=r.kind;v.info=r.info;v.src=r.src;v.size=r.size;
      /* a CSV or TSV too large to edit: its first part as a table */
      if(r.kind==='large'&&(pk==='csv'||pk==='tsv')){const b=await FS.bytes(path,PV_HEAD,true);v.size=b.size;if(b.kind!=='large'){v.kind='doc';v.bytes=b.bytes;v.partial=!!b.partial;}}
      if(r.kind==='text'){v.size=r.size??new Blob([r.text]).size;v.eol=r.text.includes('\r\n')?'\r\n':'\n';v.text=r.text.replace(/\r\n/g,'\n');}
      /* not UTF-8: read-only, since saving the text would replace its other bytes for good */
      v.lossy=r.kind==='text'&&!!r.lossy;if(v.lossy)v.draft=null;}}
    catch(e){v.kind='error';v.err=String(e&&e.message||e);}
    v.orig=null;
    if(v.kind==='text'&&chgOf(path)){try{const o=await FS.orig(path);v.orig=o==null?null:o.replace(/\r\n/g,'\n');}catch{}}
    saveBtn.hidden=v.kind!=='text'||v.lossy;
  }
  /* each tab has its place in Alt+1 (Preview), Alt+2 (Edit), Alt+3 (Diff), whether the file has it or not */
  const TAB_N={Preview:1,Edit:2,Diff:3};
  function renderSeg(){seg.innerHTML='';for(const n of tabs()){const b=document.createElement('button');b.textContent=n;b.setAttribute('aria-pressed',String(n===v.tab));b.onclick=()=>show(n);
    b.dataset.key='file.view';b.dataset.keyN=TAB_N[n];b.dataset.tl=n;hkHint(b);seg.appendChild(b);}}
  function updStat(){
    if(v.tab==='Preview'&&pk&&(v.kind==='doc'||v.kind==='text')){stat.classList.remove('ro');stat.textContent=v.pv?v.pv.stat():'';stat.dataset.tip=stat.textContent;return;}
    if(v.kind!=='text'){stat.textContent='';return;}
    stat.classList.toggle('ro',!!v.lossy);stat.dataset.tip='';
    if(v.lossy){stat.textContent='Not UTF-8: open it in its app to edit';stat.dataset.tip='This file is not UTF-8 text, so Nova shows it read-only: saving it here would change its characters.';return;}
    const o=chgOf(path),st=o?({M:'modified',U:'new file',A:'added',D:'deleted'}[o.st]):'';
    stat.textContent=cur().split('\n').length+' lines'+(st?'  ·  '+st:'')+(v.dirty?'  ·  unsaved':'');}
  function message(text,withOpen){const w=document.createElement('div');w.className='msg';w.innerHTML='<span></span>';w.firstChild.textContent=text;
    if(withOpen&&REAL){const b=document.createElement('button');b.className='mini pri';b.textContent='Open in its app';b.dataset.key='file.app';b.dataset.tl='Open in its app';hkHint(b);b.onclick=v.openApp;w.appendChild(b);}
    return w;}
  /* the large-file card: icon, size, Open in its app (in the demo it says where that works) */
  function bigView(){const w=pvDiv('big');w.innerHTML=`<div class="bigic">${fileIcon(baseName(path),false)}</div><b></b><span></span><button class="mini pri"${REAL?hkAttrs('file.app','Open in its app'):''}>Open in its app</button>`;
    w.querySelector('b').textContent=v.why||'This file is too large to preview ('+fmtSize(v.size)+').';w.querySelector('span').textContent=(ext?ext.toUpperCase()+' file':'File')+'  ·  '+fmtSize(v.size);
    w.querySelector('button').onclick=()=>REAL?v.openApp():toast('Files open in their own apps in the installed Nova.');return w;}
  /* Preview of a PDF, Word, HTML, CSV or Excel file: the viewer next to the Inspector */
  let split=null;
  const iwFull=()=>Math.round(300*sk());
  const IW=sval(INSP.open?iwFull():0,(w,done)=>{if(!split)return;split.style.setProperty('--iw',w+'px');if(done)split.classList.toggle('insp-off',w===0);});
  v.inspSync=anim=>{inspBtn.setAttribute('aria-pressed',String(INSP.open));if(!split)return;const ins=split.querySelector('.insp');ins.inert=!INSP.open;
    if(INSP.open)split.classList.remove('insp-off');const t=INSP.open?iwFull():0;if(anim)IW.to(t);else IW.jump(t);if(INSP.open)v.pv?.onInsp?.();};
  inspBtn.onclick=()=>setInsp(!INSP.open,v);
  function pvClose(){if(v.pvTok)v.pvTok.dead=true;v.pvTok=null;v.pv?.destroy();v.pv=null;split=null;tools.replaceChildren();inspWrap.hidden=true;mmKill();}
  /* minimaps of the current tab (the editor, Markdown, diff, PDF, Word, sheets) */
  const mms=[];const mmKill=()=>{mms.splice(0).forEach(m=>m.destroy());};
  const mmAdd=o=>{const m=minimap(o);mms.push(m);return m;};
  async function pvMount(){
    split=pvDiv('split');const main=pvDiv('main'),ins=pvDiv('insp'),mySplit=split;ins.setAttribute('aria-label','Inspector');split.append(main,ins);body.appendChild(split);
    main.appendChild(pvDiv('msg','Loading…'));inspWrap.hidden=false;v.inspSync(false);
    const tok=v.pvTok={dead:false};
    const host={kind:pk,name:baseName(path),path,size:v.size,partial:v.partial,bytes:v.bytes,media:v.media,text:v.kind==='text'?cur():null,dead:()=>tok.dead};
    let pv;try{pv=await makePreview(host);}
    catch(e){if(tok.dead)return;log.warn('preview','could not open',{type:pk,bytes:v.size,reason:e?.name||'Error'});
      main.replaceChildren(message('Cannot preview this file. '+String(e?.message||e).slice(0,200),true));return;}
    if(tok.dead||!pv){pv?.destroy();return;}
    v.pv=pv;main.replaceChildren(pv.el);const P=inspPanel(host,pv);pv.panel=P;ins.appendChild(P);
    tools.replaceChildren(...(pv.tools?.()||[]));pv.ev.on(()=>updStat());if(split===mySplit)v.inspSync(false);updStat();
    const sc=pv.type==='pdf'||pv.type==='doc'?pv.el:pv.type==='sheet'?pv.el.querySelector('.grid'):null;
    if(sc)mmAdd({box:sc,sc,draw:pv.type==='pdf'?MM_PDF:pv.type==='doc'?MM_DOC:MM_SHEET});}
  function show(n){
    const ts=tabs();if(!ts.includes(n))n=ts[0];v.tab=n;renderSeg();pvClose();v.edWrap=null;v.edRO?.disconnect();v.edRO=null;body.innerHTML='';
    if(v.kind==='error')body.appendChild(message('Cannot open this file. '+v.err,true));
    else if(v.kind==='binary')body.appendChild(message('This is a binary file, so there is nothing to preview here.',true));
    else if(v.kind==='large')body.appendChild(bigView());
    else if(n==='Preview'&&pk&&(v.kind==='doc'||v.kind==='text'))pvMount();
    else if(n==='Preview'){const w=document.createElement('div');w.className='md';body.appendChild(w);const m=mmAdd({box:w,sc:w,draw:MM_MD});mdMount(w,cur(),path,()=>w.isConnected,()=>m.redraw());}
    else if(n==='Diff'){
      /* side by side: before on the left, now on the right; removed and added runs are paired line by line */
      const w=document.createElement('div');w.className='sbs';const a=v.orig?v.orig.split('\n'):[];
      const cell=(c,side)=>c?`<span class="ln ${c[2]}">${c[0]}</span><span class="tx ${c[2]}">${hl(c[1],ext)||' '}</span>`:`<span class="ln nil"></span><span class="tx nil"></span>`;
      let html=`<div class="sbs-h"><span>${REAL?'Last commit':'Before'}${v.orig===''?' (new file)':''}</span><span>Now${v.dirty?' (unsaved)':''}</span></div>`;
      for(const r of sideRows(diffLines(a,cur().split('\n'))))html+=r[0]==='gap'?`<div class="sr gap">${r[1]} unchanged lines</div>`:`<div class="sr">${cell(r[0])}${cell(r[1])}</div>`;
      w.innerHTML=html;body.appendChild(w);mmAdd({box:w,sc:w,draw:MM_DIFF});}
    else{const ed=editor();body.appendChild(ed);tools.replaceChildren(wrapBox);const ta=ed.querySelector('textarea'),rows=ed.querySelector('.ed-rows');
      v.mmEd=mmAdd({box:ed.querySelector('.ed-main'),sc:ta,draw:mmText(()=>ta.value,ta,()=>ed.classList.contains('wrap')?rows.children:null),watch:false});}
    updStat();}
  function editor(){
    const w=document.createElement('div');w.className='ed';
    w.innerHTML='<div class="gut"></div><div class="ed-main"><div class="ed-rows" aria-hidden="true"></div><div class="ed-cur" hidden></div><pre class="ed-find" aria-hidden="true"></pre><pre class="ed-hl"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea></div>';
    const ta=w.querySelector('textarea'),pre=w.querySelector('.ed-hl'),gut=w.querySelector('.gut'),band=w.querySelector('.ed-cur'),fnd=w.querySelector('.ed-find'),rows=w.querySelector('.ed-rows');ta.value=cur();ta.setAttribute('aria-label',(v.lossy?'Read-only: ':'Edit ')+baseName(path));ta.readOnly=!!v.lossy;
    /* line numbers are one text node, rebuilt only when the line count changes */
    /* wrapped: .ed-rows gets a block per line instead. Only the lines that changed are replaced (typing changes one),
       so a long file is not built again on every key */
    let wrap=false,shown=null;
    const mirror=()=>{
      const L=ta.value.split('\n'),old=shown||[],m=Math.min(L.length,old.length);let a=0,b=0;
      while(a<m&&L[a]===old[a])a++;while(b<m-a&&L[L.length-1-b]===old[old.length-1-b])b++;
      /* the changed run leaves in one step: rows holds nothing but the line blocks, so a range from child a to child
         old.length-b is exactly that run. (Removing them one by one through rows.children was a walk of the list for
         each line: 4 s for a paste over 50,000 lines.) */
      if(!a&&!b)rows.textContent='';
      else if(old.length-b>a){const cut=document.createRange();cut.setStart(rows,a);cut.setEnd(rows,old.length-b);cut.deleteContents();}
      const add=document.createDocumentFragment();for(let i=a;i<L.length-b;i++){const d=document.createElement('div');d.textContent=L[i];add.appendChild(d);}
      rows.insertBefore(add,rows.childNodes[a]||null);shown=L;};
    let raf=0,lines=-1;const paint=v.repaint=()=>{pre.innerHTML=hl(ta.value,ext)+'\n';if(wrap){mirror();return;}
      let n=1;for(let i=ta.value.indexOf('\n');i!==-1;i=ta.value.indexOf('\n',i+1))n++;
      if(n!==lines){lines=n;gut.textContent=Array.from({length:n},(_,i)=>i+1).join('\n');}};
    const lh=()=>parseFloat(getComputedStyle(ta).lineHeight)||20,padTop=()=>parseFloat(getComputedStyle(ta).paddingTop)||0;
    /* where line n (from 1) starts and how tall it is: wrapped, its block says; else every line is one row */
    /* line n's block, found once (a walk of the list) and kept while the rows are the same and it is still among them */
    let rowN=0,rowEl=null,rowOf=null;
    const rowAt=n=>{if(!wrap)return null;if(rowN!==n||rowOf!==shown||!rowEl?.isConnected){rowN=n;rowOf=shown;rowEl=rows.children[n-1]||null;}return rowEl;};
    const lineTop=n=>{const r=rowAt(n);return r?r.offsetTop:padTop()+(n-1)*lh();};
    const lineH=n=>{const r=rowAt(n);return r?r.offsetHeight:lh();};
    /* the first line in view (from 1) */
    const topLine=()=>{const y=ta.scrollTop+1;if(!wrap)return Math.floor(y/lh())+1;
      const c=rows.children,at=y+padTop();let lo=0,hi=c.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(c[mid].offsetTop<=at)lo=mid;else hi=mid-1;}return lo+1;};
    const sync=()=>{pre.scrollTop=fnd.scrollTop=gut.scrollTop=rows.scrollTop=ta.scrollTop;pre.scrollLeft=fnd.scrollLeft=ta.scrollLeft;};
    /* opened from a search match: a band on that line and every match marked (until the first edit) */
    const place=()=>{if(!v.line){band.hidden=true;return;}band.hidden=false;band.style.height=lineH(v.line)+'px';band.style.transform=`translateY(${lineTop(v.line)-ta.scrollTop}px)`;};
    /* word wrap on or off: the line at the top of the view stays there */
    v.edWrap=first=>{const on=WRAP.on;if(on===wrap&&first!==true)return;
      const at=first===true||!w.isConnected?0:topLine();
      wrap=on;w.classList.toggle('wrap',on);ta.wrap=on?'soft':'off';
      if(on)gut.textContent='';else{rows.textContent='';shown=null;}
      lines=-1;paint();
      if(at){ta.scrollTop=Math.max(0,lineTop(at)-padTop());sync();place();v.mmEd?.redraw(0);}};
    v.edWrap(true);
    /* a wrapped line's height follows the width: the band is placed again, once a frame */
    let rzq=0;v.edRO=new ResizeObserver(()=>{if(!rzq)rzq=requestAnimationFrame(()=>{rzq=0;if(wrap&&v.line&&w.isConnected)place();});});v.edRO.observe(ta);
    v.goLine=(n,flash)=>{v.line=n;const h=lineH(n);ta.scrollTop=Math.max(0,lineTop(n)-ta.clientHeight/2+h/2);sync();place();
      if(flash&&!pvRM()){band.classList.remove('flash');void band.offsetWidth;band.classList.add('flash');}};
    v.marks=()=>{fnd.innerHTML=v.find?findHTML(ta.value,v.find):'';fnd.scrollTop=ta.scrollTop;fnd.scrollLeft=ta.scrollLeft;};
    v.marks();if(v.line)requestAnimationFrame(()=>v.goLine(v.line,true));
    ta.addEventListener('input',()=>{if(v.find){v.find=null;fnd.innerHTML='';}v.draft=ta.value;if(v.dirty!==(ta.value!==v.text))setDirty(ta.value!==v.text);
      /* recolor once per frame; big files (over ~60 KB) wait for a pause in typing instead */
      cancelAnimationFrame(raf);clearTimeout(raf);const go=()=>{paint();updStat();if(wrap&&v.line)place();};raf=ta.value.length>60000?setTimeout(go,150):requestAnimationFrame(go);v.mmEd?.redraw(400);});
    /* a scroll only asks for a frame; the layers follow and the band is placed (its block's place is read) in it */
    let scq=0;ta.addEventListener('scroll',()=>{if(!scq)scq=requestAnimationFrame(()=>{scq=0;sync();if(v.line)place();});});
    const keep=()=>{v.caret=ta.selectionEnd;};['keyup','mouseup','select','blur'].forEach(ev=>ta.addEventListener(ev,keep));
    if(v.caret!=null){const c=Math.min(v.caret,ta.value.length);requestAnimationFrame(()=>{ta.focus();ta.setSelectionRange(c,c);});}
    /* keys: file.tab */
    ta.addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.ctrlKey){e.preventDefault();if(ta.readOnly)return;ta.setRangeText('  ',ta.selectionStart,ta.selectionEnd,'end');ta.dispatchEvent(new Event('input'));}});
    return w;}
  v.save=async()=>{if(v.lossy)return false;if(!v.dirty)return;const text=v.draft;
    try{await FS.write(path,v.eol==='\n'?text:text.replace(/\n/g,v.eol));}catch(e){toast('Could not save: '+(e.message||e));return false;}
    v.text=text;v.draft=null;setDirty(false);svChanged(path);v.selfSave=true;await refreshFor(path);v.selfSave=false;
    if(chgOf(path)&&v.orig==null){try{const o=await FS.orig(path);v.orig=o==null?null:o.replace(/\r\n/g,'\n');}catch{}}
    renderSeg();updStat();toast('Saved '+baseName(path));return true;};
  v.show=show;v.tabs=tabs;
  /* the file in its own program (Ctrl+O, and the buttons that say so); the app only */
  v.openApp=()=>desktop.shell.openPath(v.path).catch(e=>toast('Could not open: '+e.message));
  /* a search match: the editor at that line with its matches marked (find: {src,flags}) */
  v.goto=(line,find)=>{v.line=line||0;if(find)v.find=find;if(v.kind!=='text')return;
    if(v.tab!=='Edit'||!body.querySelector('.ed'))show('Edit');else{v.marks?.();v.goLine?.(v.line,true);}};
  /* the file was renamed or moved (sidebar): the view follows it */
  /* the editor stays as it is (caret, selection, undo); the tabs and the status line follow the new name */
  v.move=np=>{const was=ext;path=np;v.path=np;ext=extOf(np);md=ext==='md';pk=pvKind(np);if(v.kind){renderSeg();updStat();}
    const ta=body.querySelector('textarea');if(ta){ta.setAttribute('aria-label',(v.lossy?'Read-only: ':'Edit ')+baseName(np));if(ext!==was)v.repaint?.();}};
  /* insert text at the last cursor spot in this file (the end if it was never clicked), switching to Edit */
  /* edits from elsewhere (a peek pinned over this window): they become this view's draft, marked unsaved */
  v.takeDraft=d=>{if(v.kind!=='text'||v.lossy)return;v.draft=d;setDirty(d!==v.text);show('Edit');};
  v.insertText=txt=>{if(v.kind!=='text'||v.lossy)return false;const c=cur(),at=v.caret==null?c.length:Math.min(v.caret,c.length);
    const pre=at&&c[at-1]!=='\n'&&v.caret==null?'\n':'';v.draft=c.slice(0,at)+pre+txt+c.slice(at);v.caret=at+pre.length+txt.length;
    setDirty(v.draft!==v.text);show('Edit');return true;};
  v.refresh=async()=>{if(v.dirty||v.selfSave)return;const was=v.kind==='text'?{text:v.text,orig:v.orig,tabs:tabs().join()}:null;
    await load();v.draft=null;
    /* only the git status changed (a new file, a commit), not the text: the view stays as it is (a preview keeps
       Run scripts and its device width); the tabs and the diff follow */
    if(was&&v.kind==='text'&&v.text===was.text&&tabs().includes(v.tab)){
      if(tabs().join()!==was.tabs)renderSeg();
      if(v.orig!==was.orig&&v.tab==='Diff')show('Diff');
      updStat();return;}
    show(v.tab);};
  v.destroy=()=>{views.delete(v);pvClose();v.edRO?.disconnect();v.edRO=null;IW.stop();v.media?.close();v.media=null;};
  saveBtn.addEventListener('click',v.save);
  /* keys: file.save */
  el.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&!e.altKey&&(e.code==='KeyS'||e.key.toLowerCase()==='s')){e.preventDefault();e.stopPropagation();v.save();}});
  if(opts.pin)el.querySelector('.fv-pin').onclick=()=>opts.pin(v);
  v.ready=load().then(()=>{if(v.draft!=null&&v.draft!==v.text)setDirty(true);show(v.line&&v.kind==='text'?'Edit':opts.tab||(v.kind==='doc'||(pk&&v.kind==='text')?'Preview':'Edit'));});
  views.add(v);return v;
}
/* the editor's match layer: the text with the ranges search found marked (find: {lines:[[n,[[a,b],...]],...]},
   UTF-16 offsets in each line). The user's pattern never runs again here: Rust's regex is not the browser's
   (a pattern can be fine there and hang here), so only what the search returned is marked. */
function findHTML(text,find){const by=new Map(find?.lines||[]);if(!by.size)return '';
  const L=text.split('\n');let out='';
  for(let i=0;i<L.length;i++){const t=L[i],r=by.get(i+1);
    if(r){let p=0;for(const [a,b] of r){if(a<p||a>=t.length)continue;const z=Math.min(b,t.length);out+=esc(t.slice(p,a))+'<mark>'+esc(t.slice(a,z))+'</mark>';p=z;}out+=esc(t.slice(p));}
    else out+=esc(t);
    out+='\n';}
  return out;}
function fileChanged(p){const k=FS.norm(p);views.forEach(v=>{if(FS.norm(v.path)===k)v.refresh();});}

