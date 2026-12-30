/* start of the app: asks whether to bring back the terminals that were open when Nova closed; "Start empty" forgets them */
async function offerRestore(saved,home){
  saved=saved.slice(0,12);
  const names=[...new Set(saved.map(s=>baseName(String(s.cwd||''))||'~'))];
  const list=names.slice(0,4).join(', ')+(names.length>4?' and '+(names.length-4)+' more':'');
  const cnt=(n,w)=>n?n+' '+w+(n===1?'':'s'):'',of=k=>saved.filter(s=>(s.agent?'claude':aiOf(s.ai)?s.ai:'')===k).length;
  const what=[cnt(of(''),'terminal'),...AIS.map(a=>cnt(of(a.id),a.s+' window'))].filter(Boolean).join(', ').replace(/, ([^,]*)$/,' and $1');
  const r=await askChoice('Open your last windows?',`${what} ${saved.length===1?'was':'were'} open when Nova closed (${list}).`,[['empty','Start empty'],['open','Open '+(saved.length===1?'it':'them'),true]]);
  if(r!=='open'){store.set('canvas-terminal-layout',[]);store.set(LAY_KEY,null);log.info('restore','declined',{n:saved.length});return;}
  const made=[];for(const s of saved){let cwd=s.cwd;try{if(!(await desktop.fs.exists(cwd)))cwd=home;}catch{cwd=home;}made.push(s.ai&&aiOf(s.ai)&&(await aiOpen(s.ai,cwd,{x:s.x,y:s.y,w:s.w,h:s.h,sid:s.sid}))||(s.agent?openAgent(cwd,{x:s.x,y:s.y,w:s.w,h:s.h,...(SESSION_ID.test(s.sid||'')?{cmd:'claude --resume '+s.sid}:{})}):createTerm({cwd,x:s.x,y:s.y,w:s.w,h:s.h,shell:shellById(s.shell)})));}
  saved.forEach((s,i)=>{if(s.link>=0&&made[s.link])made[i].link=made[s.link];});saved.forEach((s,i)=>{if(s.f&&made[i])made[i].float=true;});drawLinks();layRestore(made,saved.map(s=>s.o));saveLayout();front?.term?.focus();
  log.info('restore','reopened',{n:made.length});
}
async function startReal(){
  REAL=true;const t0=performance.now();
  /* a session left running by the page before this one (a reload) ends now */
  novaStop();
  const home=await desktop.os.homedir();const win=(await desktop.os.platform())==='win32';const sep=win?'\\':'/';
  FS={sep,home,norm:win?p=>p.replace(/\//g,'\\').replace(/\\+$/,'').toLowerCase():p=>p.replace(/\/+$/,''),
    async list(dir){const es=await desktop.fs.readdir(dir);return es.map(e=>({name:e.name,at:e.createdMs||0,dir:e.isDirectory||(e.isSymbolicLink&&!e.name.includes('.')),path:dir.replace(/[\\/]+$/,'')+sep+e.name}));},
    async load(p,cap=TEXT_MAX){const st=await desktop.fs.stat(p);
      if(st.size>cap)return{kind:'large',size:st.size};
      /* lossy: not valid UTF-8, so its bad bytes would become U+FFFD and a save would destroy them (shown read-only) */
      const {text,lossy}=await desktop.nova.readText(p);
      if(text.includes('\u0000'))return{kind:'binary'};return{kind:'text',text,lossy};},
    /* a file's bytes for the previews, raw (at most `cap`). Over `cap` it is "large" unless `head` asks for the
       first part (a big CSV). */
    async bytes(p,cap,head){const st=await desktop.fs.stat(p);if(st.size>cap&&!head)return{kind:'large',size:st.size};
      const bytes=new Uint8Array(await desktop.nova.readBytes(p,cap));
      return{kind:'bytes',bytes,size:Math.max(st.size,bytes.length),partial:st.size>bytes.length};},
    /* video and audio stream from disk (a token for this one file, media.rs) */
    async media(p){const mime=MEDIA_MIME[extOf(p)]||'application/octet-stream',cap=waveCap(p);
      /* the player may still have a read on its way when it lets go of a token: closed at once, that read is a 404 */
      const drop=id=>setTimeout(()=>desktop.nova.mediaClose(id).catch(()=>{}),2000);
      const o=await desktop.nova.mediaOpen(p);let open=true,id=o.id;
        const m={kind:'url',url:'http://novamedia.localhost/'+id,size:o.size,mime,stream:true,
          read:async()=>o.size<=cap?new Uint8Array(await desktop.nova.readBytes(p,cap)):null,
          /* a new token for the same file (the player lost its stream), the old one dropped */
          async reopen(){const n=await desktop.nova.mediaOpen(p);if(!open){desktop.nova.mediaClose(n.id).catch(()=>{});throw new Error('closed');}
            drop(id);id=n.id;return m.url='http://novamedia.localhost/'+id;},
          close(){if(open){open=false;drop(id);}}};return m;},
    async orig(p){const o=chgOf(p),repo=repoFor(p);if(!o||!repo)return null;if(o.st==='U'||o.st==='A')return '';
      const rel=p.slice(repo.top.length+1).replace(/\\/g,'/');
      const r=await desktop.childProcess.exec(`git show "HEAD:${rel}"`,{cwd:repo.top,timeout:8000});return r.code===0&&!r.truncated?r.stdout:null;},
    async write(p,text){await desktop.fs.writeFile(p,text,'utf8');},
    parent:p=>{const i=Math.max(p.lastIndexOf('\\'),p.lastIndexOf('/'));return i>0?(win&&i===2?p.slice(0,3):p.slice(0,i)):p;}};
  if(IN_TAURI)desktop.nova.scrollbarsAlways?.().then(on=>{if(!on)return;QSB.off=true;document.documentElement.classList.add('bars-always');
    for(const b of [...QSB.bars.values()])qsbDrop(b);tiles.forEach(termBarsAlways);log.info('scroll','always show scrollbars');}).catch(()=>{});
  /* the shells found last time are the list at once, and Nova looks again behind the start; the first start waits */
  ADMIN.mode=ADMIN.app?.elevated?'elevated':'none';
  if(shellsSet(store.get(SHELLS_KEY),false)||SHELLS[0]?.file)shellsDetect();else await shellsDetect();
  /* hook state files (the Nova app): the folder goes to every shell as NOVA_AGENT_DIR, so start it first */
  await ckHooksStart();
  makeSession=(cwd,cols,rows,sh,env)=>{
    /* the shell's own variables (pty.rs lets CHERE_INVOKING and VSCMD_START_DIR through beside NOVA_*) */
    sh=sh||defaultShell();const file=sh.file,args=sh.args?sh.args(cwd):[],own=sh.env?.(cwd),all=own||env?{...own,...env}:null;
    const s=withActivity(desktop.pty.spawn(file,args,{cwd,cols:clamp(2,cols||80,500),rows:clamp(1,rows||24,300),...(all?{env:all}:{})}));
    s.elevated=ADMIN.mode==='elevated';return s;};
  /* start claude once the shell has printed something (after any admin approval) */
  makeAgent=(cwd,cols,rows,sh,cmd,resumed,env,role)=>{const s=makeSession(cwd,cols,rows,sh,env);const on=s.onData;let sent=false;
    /* the user's own window may start without asking (agFree); never a team's or a helper's */
    const line=()=>{const c=slCmd(cmd||'claude',sh||defaultShell(),env?.NOVA_TEAM_ROLE),l=role?c:agFree('claude',c);log.debug('agents','start line',{agent:'claude',free:l!==c});return aiClaudeCmd(l,sh||defaultShell());};
    s.onData=f=>on(d=>{if(!sent){sent=true;setTimeout(()=>s.write(line()+(env?.NOVA_TEAM_KEY&&/^claude(\s|$)/.test(cmd||'claude')?tmArgs('claude',env.NOVA_TEAM_ROLE,sh||defaultShell(),/\s--resume\s/.test(cmd||'')):'')+'\r'),600);}f(d);});return s;};
  /* the sidebar starts on the Code folder (all projects); falls back to home.
     In the end-to-end sandbox it is always the sandbox folder, and no saved layout comes back. */
  let root=E2E_ROOT||store.get('canvas-terminal-root');
  if(!root){const code=win?'C:\\Code':home+'/Code';root=(await desktop.fs.exists(code).catch(()=>false))?code:home;}
  try{if(!(await desktop.fs.exists(root)))root=home;}catch{root=home;}
  setRoot(root);
  /* a terminal opened before this moment starts its real shell now */
  REAL_READY=true;realUp();
  aiLook();abWatch();
  /* the last terminals come back only when the user says so, and the board never starts with a blank one (the
     end-to-end sandbox still gets one: its tests start from a terminal) */
  const saved=E2E_ROOT?null:store.get('canvas-terminal-layout');
  if(E2E_ROOT)createTerm({cwd:root,x:28,y:56});
  else if(Array.isArray(saved)&&saved.length)offerRestore(saved,home).finally(teamBack);
  else{store.set(LAY_KEY,null);teamBack();}
  front?.term?.focus();
  mxStart();
  phase('startReal',{ms:Math.round(performance.now()-t0),shells:SHELLS.length,terminals:tiles.filter(t=>t.term).length});
}
/* real mode could not start (desktop app): say so instead of leaving an empty board */
function realFailed(e){
  const reason=e?.message??String(e);realDown(e);
  log.error('startup','real mode failed to start',{reason,stack:e?.stack});
  showGate('<h2>Nova could not start</h2><p>Nova could not open your shell and files: '+esc(reason)+'</p><p>Try again, or send the log from Settings &gt; Open logs folder.</p>',
    [['Try again',()=>location.reload()]]);
}
function showGate(html,actions){
  const g=document.createElement('div');g.className='gate';g.innerHTML=`<div class="card">${html}<div style="display:flex;gap:8px;flex-wrap:wrap" class="acts"></div></div>`;
  for(const [label,fn] of actions){const b=document.createElement('button');b.className='btn';b.textContent=label;b.onclick=()=>fn(g,b);g.querySelector('.acts').appendChild(b);}
  surface.appendChild(g);return g;
}
