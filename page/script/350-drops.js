/* ==================== drops ==================== */
{
  for(const cd of [$('#claude-drop'),$('#rail-claude')]){let depth=0;
  cd.addEventListener('dragenter',e=>{e.preventDefault();e.stopPropagation();depth++;cd.classList.add('hot');});
  cd.addEventListener('dragleave',()=>{if(--depth<=0){depth=0;cd.classList.remove('hot');}});
  cd.addEventListener('dragover',e=>{e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';});
  /* keys: claude.drop */
  cd.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();depth=0;cd.classList.remove('hot');app.classList.remove('armed');closeCPop();
    const p=e.dataTransfer.getData('application/x-canvas-path'),dir=e.dataTransfer.getData('application/x-canvas-dir')==='1';
    if(!p){toast('Drag a folder from the sidebar');return;}openAgent(dir?p:FS.parent(p));});}
  let bd=0;
  board.addEventListener('dragenter',e=>{e.preventDefault();bd++;});
  board.addEventListener('dragleave',()=>{if(--bd<=0){bd=0;ghost.classList.remove('on');}});
  board.addEventListener('dragover',e=>{e.preventDefault();
    e.dataTransfer.dropEffect='copy';const pt=boardPoint(e);ghost.classList.add('on');ghost.style.transform=`translate(${pt.x-250}px,${pt.y-17}px)`;});
  board.addEventListener('drop',e=>{e.preventDefault();bd=0;ghost.classList.remove('on');app.classList.remove('armed');
    const p=e.dataTransfer.getData('application/x-canvas-path'),dir=e.dataTransfer.getData('application/x-canvas-dir')==='1';if(!p)return;
    const pt=boardPoint(e),hw=newSize().w/2,x=pt.x-hw,y=pt.y-17,link=nearestTile(pt.x,y+150);
    /* a sidebar drag of many opens each (folders as terminals, files as windows), cascaded, at most 8 */
    const its=dragItems(e.dataTransfer)||[{path:p,dir}],MAX=8;
    its.slice(0,MAX).forEach((it,i)=>{const ox=x+i*28,oy=y+i*28;
      if(it.dir)createTerm({cwd:it.path,x:ox,y:oy,link:i?null:link,type:REAL?null:'ls'});else openFileTile(it.path,{x:ox,y:oy});});
    if(its.length>MAX)toast('Opened '+MAX+' of '+itemsText(its.length));});
  /* keys: win.board-dbl */
  /* a Claude window in the sidebar folder, right where you double-clicked (the user's pick, 2026-12-06; it was a terminal) */
  board.addEventListener('dblclick',e=>{if(e.target!==board&&e.target!==svg)return;const pt=boardPoint(e);if(pt.onBar)return;
    openAgent(rootPath,{x:pt.x-newSize().w/2,y:pt.y-17});});
  document.addEventListener('dragend',()=>{app.classList.remove('armed');ghost.classList.remove('on');dragFrom=null;});
  /* remember which window a drag started in, so dropping text back into the same file stays a normal move */
  document.addEventListener('dragstart',e=>{const el=e.target.closest?.('.tile')||e.target.parentElement?.closest?.('.tile');dragFrom=el?tiles.find(t=>t.el===el)||null:null;},true);
}

