function createTerm({cwd,x,y,w,h,link=null,type=null,pre=null,agent=false,shell=null,run=null,agentCmd=null,resumed=null,home=null,ai=null,role='',auto=false,behind=false}){
  const sh=shell||defaultShell();
  if(w==null||h==null){const s=newSize();w??=s.w;h??=s.h;}
  /* the link comes from the folder, not from the window that happened to be in front (the passed link is ignored) */
  /* ai: Codex or OpenCode in a terminal of its own (part 135) */
  const aiA=ai?aiOf(ai):null;
  const t=makeWindow({kind:agent?'agent':'term',title:agent?'✻ Claude · '+baseName(cwd):aiA?aiA.s+' · '+baseName(cwd):baseName(cwd),sub:cwd,color:agent?CLAUDE:aiA?aiA.c:hashColor(baseName(cwd)),x,y,w,h,link:homeTerm(cwd),behind});
  /* home: a session's place as it was left (this board may clamp it); one that filled the board fills it again */
  if(agent){t.home=home||{x:t.x,y:t.y,w:t.w,h:t.h,full:false};
    if(t.home.full){t.saved={x:home.x,y:home.y,w:t.w,h:t.h};board.scrollLeft=board.scrollTop=0;fillBoard(t);}}
  /* also when Nova's tool is off (tmEnv): such a window is in no saved layout and is not reopened */
  if(role)t.tmRole=role;
  t.cwd=cwd;t.shellId=sh.id;t.label=(agent?'Claude · ':aiA?aiA.s+' · ':'')+baseName(cwd);
  if(aiA){t.ai=ai;t.el.classList.add('k-ai');t.el.style.setProperty('--ac',aiA.c);t.el.querySelector('.bar b').insertAdjacentHTML('beforebegin',aiMark(aiA));}
  tileProj(t);relinkUnder(t);sideFollow(t);
  /* each window's id for Claude Code hooks (NOVA_AGENT_ID on its shell); the hook writes <dir>\<id>.json */
  t.aid='w'+Date.now().toString(36)+'-'+(++ckIds);
  const env=CK.dir?{NOVA_AGENT_ID:t.aid,NOVA_AGENT_DIR:CK.dir,...(ai==='codex'?{NOVA_AI:'codex'}:{}),...(agent||ai?tmEnv(t,agent?'claude':ai,role):{})}:null,run0=agentCmd||'claude';
  if(env&&auto)t.cxKey=env.NOVA_CODEX_KEY=crypto.randomUUID();
  /* auto: the line is made with the window's variables, and may take a moment */
  if(typeof run==='function')run=run(env);
  /* a window with a status row also shows what runs under it: a mod that would show it leaves it to Nova (wkTake) */
  if(env&&agent&&slCmd(run0,sh)!==run0){env.NOVA_WORK='1';t.wkOn=true;}
  if(agent)ckWindow(t);
  const host=document.createElement('div');host.className='term';t.body.appendChild(host);
  const term=new Terminal({fontFamily:codeFont().css,fontSize:SET.tsize,lineHeight:1.15,cursorBlink:true,allowTransparency:true,scrollback:SET.history,overviewRuler:{width:8},...termLook(),
    /* the search add-on's match decorations (terminal find) use xterm's decoration API, which is a proposed API */
    allowProposedApi:true,
    /* links a program prints (OSC 8, as Claude Code does): straight to the browser, no confirm() (xterm's own handler asks,
       then calls window.open, which does nothing in the app) */
    linkHandler:{activate:(e,uri)=>chatLink(uri,t,e),allowNonHttpProtocols:false}});
  webLinks(t,term);
  const fit=new FitAddon.FitAddon();term.loadAddon(fit);term.open(host);t.term=term;useGpu(t);
  /* xterm 6's own scrollbar in its "auto" mode, shown by Nova only while it scrolls or at its edge (qsbTerm*);
     with Windows' "Always show scrollbars" it stays (visible, 3) */
  QSB_TERMS.set(host,t);termLinks(t,term,host);if(agent)term.onRender(()=>picLook(t));
  /* right-click: copies the selected text, else pastes the clipboard (as Windows Terminal does), unless the program reads the mouse */
  /* keys: term.rclick */
  host.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();
    if(term.hasSelection()){navigator.clipboard?.writeText(term.getSelection()).then(()=>toast('Copied')).catch(()=>toast('Copy was blocked'));term.clearSelection();term.focus();return;}
    term.focus();
    /* a program that reads the mouse (Claude Code's fullscreen view) gets the right-click itself and pastes on its own:
       a paste here as well would put the text in twice */
    if(term.modes.mouseTrackingMode!=='none')return;
    if(IN_TAURI)desktop.nova.clipText().then(x=>{if(x)term.paste(x);else pasteKey();},()=>pasteKey());
    else navigator.clipboard?.readText().then(x=>{if(x)term.paste(x);}).catch(()=>toast('Paste was blocked'));});
  host.addEventListener('wheel',()=>qsbTermScrolled(t),{passive:true,capture:true});
  /* keys: term.scroll (xterm scrolls; this only shows the scrollbar) */
  host.addEventListener('keydown',e=>{if(e.shiftKey&&QSB_TERM_KEYS.has(e.key))qsbTermScrolled(t);},{passive:true,capture:true});
  if(QSB.off)termBarsAlways(t);
  try{fit.fit();}catch{}
  if(agent)t.agentCmd=agentCmd||'claude';
  const sess=agent?makeAgent(cwd,term.cols,term.rows,sh,t.agentCmd,resumed,env,role):makeSession(cwd,term.cols,term.rows,sh,env);t.sess=sess;
  t.elevated=sess.elevated??isElevated();
  const tag=document.createElement('span');tag.className='sh';tag.textContent=sh.name;tag.style.color=SHELL_C[shellBase(sh.id)]||'';
  t.el.querySelector('.bar b').after(tag);
  if(t.elevated){const a=document.createElement('span');a.className='adm';a.textContent='ADMIN';a.dataset.tip='Running as administrator';tag.after(a);}
  wgChip(t);capWin(t);if(!agent&&!ai)tfBarBtn(t);
  sess.onState(s=>{setState(t,s);if(ai==='codex'){aiEdge(t,s);if(s==='idle')aiSession(t);}});
  if(ai==='codex')term.onTitleChange(x=>aiTitle(t,x));
  /* a "run" command goes in once the shell has printed its first output (after any admin approval) */
  /* each chunk is acknowledged once xterm has parsed it (the Nova app's flow control; elsewhere ack is absent) */
  let ran=!run;sess.onData(d=>{if(sess.ack)term.write(d,()=>sess.ack(d.byteLength??d.length));else term.write(d);if(!firstTermLogged){firstTermLogged=true;phase('first terminal ready',{shell:sh.id});}if(!ran){ran=true;setTimeout(async()=>{const line=await run;if(t.state==='dead'||!tiles.includes(t))return;tfMark(t,'\r',true);sess.write(line+'\r');},REAL?500:300);}});
  sess.onExit(()=>{setState(t,'idle');t.state='dead';tmGone(t);cxaGone(t);t.el.querySelector('.bar .state').className='state dead';t.dev='';if(t.ag){t.ag.st='ended';t.ag.ask=null;CK.sess.delete(t.aid);ckDot(t);ckPaint();}renderStrip();drNeed();term.write('\r\n\x1b[38;2;152;152;157mShell ended. Close this window or open a new one.\x1b[0m\r\n');});
  sess.onProblem?.(m=>termProblem(t,m));
  sess.onError(e=>{log.error('term','shell could not start',{shell:sh.id,cwd,reason:String(e&&e.message||e)});setState(t,'idle');t.state='dead';t.el.querySelector('.bar .state').className='state dead';if(t.ag){t.ag.st='ended';ckDot(t);ckPaint();}renderStrip();term.write('\r\n\x1b[38;2;255;69;58mCould not start a shell here: '+(e&&e.message||e)+'\x1b[0m\r\n');});
  /* Ctrl+V in the Nova app: files on the clipboard (copied or cut in Explorer) paste as quoted paths;
     anything else goes to the shell as before (Ctrl+V, which PowerShell reads as paste). Keys typed
     while the clipboard is read wait their turn. */
  let held=null;
  /* the @ picker: the last character typed into this Claude window, to tell when an @ starts a word ('' = a fresh line).
     Only the class of the character is kept in mind, never the text. */
  let atPrev='',atEat=false;t.mnWrite=s=>{sess.write(s);atPrev=s.slice(-1);};
  /* The blank space a closed list leaves (claudeGap): once typing rests, Claude is asked to redraw with Ctrl+L, which
     keeps its input and conversation. Only with scrollback above (a new session's blank space is as it should be), at
     the bottom of it, never while Claude works or asks. At most once per GAP_COOL (older Claude Code ran /clear on a
     quick second Ctrl+L), and not again until the screen has scrolled since (a redraw that could not fill it). */
  let gapT=0,gapAt=0,gapY=-1;
  const gapCheck=()=>{const b=term.buffer.active;
    if(t.state==='dead'||!tiles.includes(t)||t.ag?.ask||t.ag?.st==='ended'||t.ag?.st==='working')return;
    if(b.type!=='normal'||b.baseY<1||b.viewportY!==b.baseY||b.baseY===gapY)return;
    const rows=[];for(let i=0;i<term.rows;i++)rows.push(b.getLine(b.baseY+i)?.translateToString(true)??'');
    if(!claudeGap(rows))return;
    const wait=gapAt+GAP_COOL-Date.now();if(wait>0){gapSoon(wait);return;}
    gapAt=Date.now();gapY=b.baseY;sess.write('\x0c');log.debug('term','redraw asked for blank space under the prompt');};
  const gapSoon=ms=>{clearTimeout(gapT);gapT=setTimeout(gapCheck,ms);};
  /* what the user types into an agent window is an edge too: one coalesced read soon after (never the text itself) */
  term.onData(d=>{held?held.push(d):sess.write(d);if(!agent)tfMark(t,d);
    /* a team's Codex or OpenCode: words sent to it count there as they do in a Claude window (ttHeard). What it asks itself is a menu */
    if(!agent&&t.tmRole&&t.aiSt!=='waiting')ckTyped(t,d);
    if(agent){gapSoon(GAP_WAIT);ckSoon(t,900);ckTyped(t,d);if(d.includes('\r'))picSent(t);
    if(d==='\r'||d==='\x03'||d==='\x15')atPrev='';else if(d==='\x7f')atPrev=' ';else if(d[0]!=='\x1b'&&d>=' ')atPrev=d[d.length-1];}});
  const pasteKey=()=>{if(held)return;held=[];
    desktop.nova.clipRead().then(async c=>{if(!c.paths.length){const ip=await pasteImage(t,agent);if(ip!=null)return ip;}if(!c.paths.length)return '';const q=quotePaths(t,c.paths);return q==null?'':q+' ';},e=>{log.warn('clip','terminal paste could not read the clipboard',{reason:e.message});return '';})
      .then(s=>{sess.write(s);const h=held;held=null;h.forEach(d=>sess.write(d));});};
  /* Nova AI's paste (nova_action term.paste): the clipboard's text as a right-click pastes it, else its files or picture */
  t.clipPaste=()=>IN_TAURI?desktop.nova.clipText().then(x=>{if(x)term.paste(x);else pasteKey();},()=>pasteKey())
    :navigator.clipboard?.readText().then(x=>{if(x)term.paste(x);}).catch(()=>toast('Paste was blocked'));
  /* its program draws all of it again (aiEdge) */
  term.onResize(({cols,rows})=>{t.drawnAt=Date.now();sess.resize(cols,rows);});
  /* keys: term.copy term.paste term.ctrlc term.undo (Ctrl+C itself is left to the shell). By the key's position
     too (other layouts), but never with Alt: Ctrl+Alt is AltGr on Windows, which types letters such as Polish Ć.
     Ctrl+/ stays the shell's (the user's decision): xterm 6 sends nothing for it, so it goes out as Ctrl+_ (0x1f),
     as other terminals send it (undo in bash); a key that types - = + or 0 there is Nova's text size instead. */
  term.attachCustomKeyEventHandler(e=>{
    /* keys: search.at
       An @ that starts a word in a Claude window opens the file picker instead of typing: xterm sees
       the keydown, keypress and keyup of that key, all three are held back. Anywhere else (an e-mail's @) it types. */
    if(agent&&e.key==='@'&&!e.metaKey&&!(e.ctrlKey&&!e.altKey)){
      if(e.type==='keydown'&&!held&&t.state!=='dead'&&!dialogOpen&&!PF.el&&(atPrev===''||/\s/.test(atPrev))){e.preventDefault();atEat=true;spOpen('names',{now:true,mention:t});return false;}
      if(atEat){if(e.type==='keyup')atEat=false;return false;}}
    /* keys: term.find
       Ctrl+F in a terminal opens find (round 63 B) and never reaches the shell; on the alternate screen (vim, less,
       htop) it stays the program's key */
    if(!agent&&e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&e.code==='KeyF'&&term.buffer.active.type==='normal'){
      /* stopped here: no page handler (a PDF's Ctrl+F, file.find) sees it as well */
      e.preventDefault();e.stopPropagation();if(e.type==='keydown')tfOpen(t);return false;}
    if(e.type==='keydown'&&e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&e.code==='Slash'&&!'-=+0'.includes(e.key)){e.preventDefault();term.input('');return false;}
    if(e.type==='keydown'&&e.ctrlKey&&e.shiftKey&&!e.altKey&&(e.code==='KeyC'||e.key==='C'||e.key==='c')){const s=term.getSelection();if(s)navigator.clipboard?.writeText(s).then(()=>toast('Copied')).catch(()=>toast('Copy was blocked'));return false;}
    /* Ctrl+C with text selected copies it (as Windows Terminal does); with nothing selected it goes to the shell */
    if(e.type==='keydown'&&e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&e.code==='KeyC'&&term.hasSelection()){const s=term.getSelection();navigator.clipboard?.writeText(s).then(()=>toast('Copied')).catch(()=>toast('Copy was blocked'));term.clearSelection();return false;}
    /* Ctrl+V: no preventDefault, so the browser's own paste puts clipboard text in (bracketed, as every terminal does);
       pasteKey only adds what the browser cannot: file paths and pictures, which come with no text */
    if(IN_TAURI&&e.type==='keydown'&&e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&(e.code==='KeyV'||e.key==='v'||e.key==='V')){pasteKey();return false;}
    return true;});
  t.onFit=()=>{if(t.mz)return;try{fit.fit();}catch{}};t.onClose=()=>{clearTimeout(t.mic?.timer);clearTimeout(t.aiLater);if(PIC_CARD.t===t)picCardHide();if(AM.t===t)amClose(true);clearTimeout(t.wkT);t.wkD?.ro.disconnect();t.slRO?.disconnect();try{sess.kill();}catch{}term.dispose();};
  if(type&&sess.type)sess.type(type);
  if(pre)setTimeout(()=>{const q=quotePaths(t,[pre]);if(q!=null)sess.write(q+' ');},REAL?600:200);
  /* drop a file or folder into this window: paste its path */
  let depth=0;
  t.el.addEventListener('dragenter',e=>{e.preventDefault();depth++;t.el.classList.add('over');});
  t.el.addEventListener('dragleave',()=>{if(--depth<=0){depth=0;t.el.classList.remove('over');}});
  t.el.addEventListener('dragover',e=>{e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';});
  t.el.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();depth=0;t.el.classList.remove('over');app.classList.remove('armed');
    /* a sidebar row or an OS file pastes its quoted path; selected text (from an editor or preview) pastes as-is */
    const p=e.dataTransfer.getData('application/x-canvas-path')||(e.dataTransfer.files[0]&&(e.dataTransfer.files[0].path||e.dataTransfer.files[0].name));
    if(p){const q=quotePaths(t,dragPaths(e.dataTransfer)||[p]);if(q!=null)sess.write(q+' ');term.focus();return;}
    const txt=e.dataTransfer.getData('text/plain');
    if(!txt)return;
    const clean=txt.replace(/\r\n/g,'\n').replace(/\n+$/,''),n=clean.split('\n').length,first=clean.split('\n')[0].trim();
    /* dropped text asks inside this window: Cancel or Paste. Paste leaves it at the prompt without pressing Enter. */
    if(dragFrom===t)return;
    bringToFront(t);
    (async()=>{const r=await askChoice('Paste into '+t.label+'?',(n>1?n+' lines, starting with: ':'')+(first.length>60?first.slice(0,60)+'…':first),[['cancel','Cancel'],['paste','Paste',true]],t.el);
      if(r==='paste')term.paste(clean);term.focus();})();});
  if(agent&&!REAL&&SET.claudeRow!==false){slTake([slDemo(t.aid)]);wkDemo(t);
    /* the demo's Claude took /model or /effort: a newer reading with it, as Claude Code's status line would send */
    t.sess.slash=(k,v)=>slTake([{...(t.sl||slDemo(t.aid)),ts:Date.now(),...(k==='model'?{model:v[0].toUpperCase()+v.slice(1)}:{effort:v})}]);}
  requestAnimationFrame(()=>{t.onFit();drawLinks();});
  renderStrip();saveLayout();return t;
}
/* the center of the visible board for a new window, stepped 28 px down-right past any window already there */
function boardSpot(w,h){
  const W=board.clientWidth,H=boardH();let cx=board.scrollLeft+Math.max(0,(W-w)/2),cy=board.scrollTop+Math.max(0,(H-h)/2);
  for(let i=0;i<8&&tiles.some(o=>!away(o)&&Math.abs(o.x-cx)<8&&Math.abs(o.y-cy)<8);i++){cx+=28;cy+=28;}
  return{x:Math.round(cx),y:Math.round(cy)};}
function openAgent(cwd,{x,y,w,h,cmd,resumed,role='',behind=false}={}){
  const W=board.clientWidth,s=newSize(),id=plcId(cmd),p=plcFor(id),home=[x,y,w,h].every(v=>v==null)?p:null;
  /* a session opened again: its last place (plcFor), but whatever the caller gives wins */
  if(p){x??=p.x;y??=p.y;w??=clamp(300,p.w,W);h??=clamp(170,p.h,boardH());}
  w??=s.w;h??=s.h;
  if(x==null||y==null){const p=boardSpot(w,h);x??=p.x;y??=p.y;}
  const t=createTerm({cwd,x,y,w,h,home,agent:true,role,behind,agentCmd:cmd,resumed,link:tiles.find(t=>t.kind==='term'&&t.cwd===cwd)||front,type:REAL||cmd||TT?.demo?null:demoTask(cwd).ask});
  plcSession(t,id);return t;
}

