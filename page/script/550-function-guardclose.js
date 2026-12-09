function guardClose(){
  const win=window.__TAURI__.window.getCurrentWindow();let asking=false,reqs=[];
  const unsavedPaths=()=>[...(peek?.v?.dirty?[peek.path]:[]),...tiles.filter(t=>t.kind==='file'&&t.view?.dirty).map(t=>t.path)];
  const front=async()=>{if(await win.isMinimized().catch(()=>false))await win.unminimize().catch(()=>{});await win.setFocus().catch(()=>{});};
  win.onCloseRequested(async e=>{
    plcFlush();
    const unsaved=unsavedPaths();
    try{window.__TAURI__.core.invoke('close_ack',{unsaved}).catch(()=>{});}catch{}
    if(asking||dialogOpen){
      const now=Date.now();reqs=reqs.filter(t=>now-t<5000);if(!reqs.length||now-reqs[reqs.length-1]>=1000)reqs.push(now);
      if(reqs.length>=3){log.warn('window','closing without waiting for the prompt',{requests:reqs.length,unsaved:unsaved.length,files:unsaved.join('; ')||null});await log.flush();return;}
      e.preventDefault();front();return;}
    /* the log is written in batches: what is queued goes out before the window does */
    if(!unsaved.length&&!pasting&&!novaChanged().length&&!cloneRun().length){log.info('window','closing');await log.flush();return;}
    asking=true;let ok=true;
    try{await front();
      /* a paste still running would stop partway: say so first (Wait keeps Helm open) */
      if(pasting){ok=(await askChoice('A paste is in progress','Closing Helm now stops it partway, so some items may not be pasted yet.',[['wait','Wait',true],['close','Close anyway']]))==='close';
        if(ok)log.warn('window','closing during a paste');}
      if(ok)ok=await confirmUnsavedAll();}
    catch(err){log.error('window','close prompt failed',{reason:err?.message??String(err)});}
    finally{asking=false;reqs=[];}
    if(ok){log.info('window','closing',{unsaved:unsaved.length>0});await log.flush();}else{e.preventDefault();log.info('window','close cancelled');log.flush();}
  }).catch(err=>log.error('window','close requests unavailable',{reason:err?.message??String(err)}));
  /* a held Alt+F4: only the first press asks to close (Windows may still repeat it; the 1 s rule covers that) */
  addEventListener('keydown',e=>{if(e.repeat&&e.altKey&&e.key==='F4')e.preventDefault();},true);
}
/* the Helm app is an app, not a browser tab:
   - F5, Ctrl+R, Ctrl+Shift+R and Ctrl+F5 would reload the page and end every shell and unsaved edit. Their
     default is blocked (Rust also turns WebView2's browser keys off) but the keys still go on, so a terminal
     gets Ctrl+R for its reverse search.
   - The browser's own right-click menu (Back, Reload, Print...) does not show; text fields keep theirs.
   - Files dragged in from Explorer onto a spot that does not take them do nothing (a webview would open
     the file in place of Helm). Helm's own drop spots handle their drops before this. */
/* keys: app.reload */
function guardPage(){
  addEventListener('keydown',e=>{const k=e.key;
    if(k==='F5'||k==='BrowserRefresh'||((e.ctrlKey||e.metaKey)&&!e.altKey&&(e.code==='KeyR'||k==='r'||k==='R')))e.preventDefault();},true);
  document.addEventListener('contextmenu',e=>{if(!e.defaultPrevented&&!e.target?.closest?.('input,textarea,[contenteditable]:not([contenteditable=false])'))e.preventDefault();});
  const files=e=>[...(e.dataTransfer?.types||[])].includes('Files');
  document.addEventListener('dragover',e=>{if(files(e)&&!e.defaultPrevented){e.preventDefault();e.dataTransfer.dropEffect='none';}});
  document.addEventListener('drop',e=>{if(files(e))e.preventDefault();});
}
if(IN_TAURI){document.documentElement.dataset.backdrop='mica';buildTopbar();guardClose();guardPage();}
