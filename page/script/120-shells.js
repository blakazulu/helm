/* ==================== shells ==================== */
const SHELL_C={pwsh:'#0A84FF',powershell:'#5E5CE6',cmd:'#98989D',gitbash:'#FF9F0A',wsl:'#30D158',nu:'#4EC9B0',msys2:'#BF5AF2',cygwin:'#64D2FF',vsps:'#DA8FFF',vscmd:'#DA8FFF',login:'#64D2FF',zsh:'#64D2FF',bash:'#FF9F0A',fish:'#30D158'};
/* a shell's kind is its id up to a colon: each WSL distro is its own shell, "wsl:Ubuntu" */
const shellBase=id=>String(id||'').split(':')[0];
const shellColor=sh=>SHELL_C[shellBase(sh?.id)]||'#98989D';
/* the demo's list; the app replaces it with the shells found on this computer (detectShells, shellsSet) */
let SHELLS=[{id:'pwsh',name:'PowerShell 7',g:'PS'},{id:'powershell',name:'Windows PowerShell',g:'PS'},{id:'cmd',name:'Command Prompt',g:'C:'},{id:'gitbash',name:'Git Bash',g:'$'}];
/* Start as administrator (the Helm app): app is what Rust reported (elevated, start_admin, launched_admin, declined,
   deelevate_failed), start the setting now, launched its value when this Helm started. Restart now shows while the
   setting and the running Helm differ. mode: 'elevated' or 'none' in the app, 'demo' in the demo. */
const ADMIN={mode:'demo',app:null,start:true,launched:true,saving:Promise.resolve()};
/* "wsl" (kept from before each distro had its own entry) is the first distro */
const shellFind=id=>SHELLS.find(s=>s.id===id)||(id==='wsl'?SHELLS.find(s=>shellBase(s.id)==='wsl'):null)||null;
const defaultShell=()=>shellFind(store.get('canvas-terminal-shell')||'pwsh')||SHELLS[0];
const shellById=id=>shellFind(id)||defaultShell();
const isElevated=()=>ADMIN.mode==='elevated';
const adminMismatch=()=>ADMIN.start!==(ADMIN.mode==='elevated');
function adminNote(){const el=ADMIN.mode==='elevated';
  if(!adminMismatch())return el?'Helm is running as administrator, so every shell is admin. A change applies when Helm restarts.'
    :'When on, Windows asks once for admin approval as Helm opens. A change applies when Helm restarts.';
  return el?'Helm is still running as administrator. Restart Helm to run without admin.'
    :'Helm is running without admin. Restart Helm to ask Windows for admin approval.';}
/* The kinds of shell Helm knows: the name and glyph the menus show, and how each starts. A found shell is plain data,
   {id, file} plus the distro (WSL) or the Visual Studio folder (the Developer shells), so the last list can be kept
   (canvas-terminal-shells) and the menus are right at once on the next start; shellMake gives it its name, arguments
   and variables.
   THE FOLDER IS NEVER PART OF A COMMAND. Every shell starts in its folder because the pty starts there; no start line
   holds a "cd" or a Set-Location with the folder in it, so a folder's name can never run (cmd reads "&" in
   "cmd /k cd /d <folder>", PowerShell ends a quoted string at a curly quote as well). The folder appears only where a
   program takes it as a value: an argument of its own (pwsh -WorkingDirectory, wsl --cd) or a variable (VSCMD_START_DIR).
   bash is told through CHERE_INVOKING not to go home (Git Bash, MSYS2 and Cygwin all read it). A new kind keeps this rule
   (e2e/tests/shells.spec.ts checks every kind with hostile folder names). */
const shQ=s=>String(s).replace(/'/g,"''"),shStay=()=>({CHERE_INVOKING:'1'});
const SHELL_KINDS={
  pwsh:{name:'PowerShell 7',g:'PS',args:(d,cwd)=>['-NoLogo','-WorkingDirectory',cwd]},
  powershell:{name:'Windows PowerShell',g:'PS',args:()=>['-NoLogo']},
  cmd:{name:'Command Prompt',g:'C:',args:()=>[]},
  gitbash:{name:'Git Bash',g:'$',args:()=>['-l','-i'],env:shStay},
  msys2:{name:'MSYS2',g:'$',args:()=>['-l','-i'],env:shStay},
  cygwin:{name:'Cygwin',g:'$',args:()=>['-l','-i'],env:shStay},
  nu:{name:'Nushell',g:'nu',args:()=>[]},
  wsl:{name:d=>'WSL ('+d.distro+')',g:'~$',args:(d,cwd)=>['-d',d.distro,'--cd',cwd]},
  /* Developer PowerShell for Visual Studio: what its own shortcut runs; -SkipAutomaticLocation keeps the folder the
     pty started in. Only the Visual Studio folder is in the line, and shellMake lets no quote into it (SHELL_INST) */
  vsps:{name:'Developer PowerShell',g:'VS',args:d=>['-NoLogo','-NoExit','-Command',
    `Import-Module '${shQ(d.inst)}\\Common7\\Tools\\Microsoft.VisualStudio.DevShell.dll'; Enter-VsDevShell -VsInstallPath '${shQ(d.inst)}' -SkipAutomaticLocation -DevCmdArguments '-no_logo'`]},
  /* Developer Command Prompt: "call" comes first on purpose. cmd /k drops the quotes around a line that starts with
     one and has brackets in it ("C:\Program Files (x86)\..."); a line that starts with a word is read as it is.
     The script ends in %USERPROFILE%\source when that folder exists, unless VSCMD_START_DIR names the folder
     (vsdevcmd_end.bat: cd /d "%VSCMD_START_DIR%", between quotes, and no folder name holds a quote) */
  vscmd:{name:'Developer Command Prompt',g:'VS',args:d=>['/k','call',d.inst+'\\Common7\\Tools\\VsDevCmd.bat','-no_logo'],env:(d,cwd)=>({VSCMD_START_DIR:cwd})}};
const SHELL_DISTRO=/^[\w.-]{1,80}$/;
/* a Visual Studio folder cmd reads as one word between quotes: letters, digits, space . : \ ( ) - _ */
const SHELL_INST=/^[A-Za-z]:\\[\w .:\\()-]{1,300}$/;
function shellMake(d){
  const kind=shellBase(d?.id),K=SHELL_KINDS[kind];
  if(!K||typeof d.file!=='string'||!d.file||d.file.length>400)return null;
  if(kind==='wsl'?(!SHELL_DISTRO.test(d.distro||'')||d.id!=='wsl:'+d.distro):d.id!==kind)return null;
  if((kind==='vsps'||kind==='vscmd')&&!SHELL_INST.test(d.inst||''))return null;
  const data={id:d.id,file:d.file,...(d.distro?{distro:d.distro}:{}),...(d.inst?{inst:d.inst}:{})};
  return {id:d.id,name:typeof K.name==='function'?K.name(data):K.name,g:K.g,file:d.file,args:cwd=>K.args(data,cwd),env:cwd=>K.env?K.env(data,cwd):null,data};
}
/* a shell's name from its id alone (a default that is no longer installed) */
const shellName=id=>{const k=shellBase(id),K=SHELL_KINDS[k];return !K?'':typeof K.name==='function'?K.name({distro:String(id).slice(k.length+1)}):K.name;};
/* The shells on this computer, as plain data: PowerShell 7, Windows PowerShell, Command Prompt, Git Bash, MSYS2, Cygwin,
   Nushell, every WSL distro (not Docker Desktop's own), and the Developer PowerShell and Developer Command Prompt of the
   newest Visual Studio (vswhere). Nothing here is logged.
   A look that got no answer changes nothing: a command that could not start or ran out of time, and a file on a drive
   that does not answer, are "cannot tell" (null below), and the shells of that kind in prev (the list as it is now) stay.
   Only a clean "not there" (the command ended and found nothing, the file's drive answers and the file is not on it)
   removes a shell. Returns {list, kept}: kept counts the kinds nobody could tell about. */
async function detectShells(prev){
  prev=(Array.isArray(prev)?prev:[]).filter(d=>d&&typeof d.id==='string');
  /* an answer is the output of a command that ended well, '' of one that ended otherwise (where: nothing found) */
  const ex=c=>desktop.childProcess.exec(c,{timeout:6000}).then(r=>r.code==null?null:r.code===0?r.stdout:'',()=>null);
  const first=s=>(s||'').split(/\r?\n/).map(x=>x.trim()).find(Boolean)||'';
  const has=p=>desktop.fs.state(p).then(s=>s?.state==='there'?true:s?.state==='gone'?false:null,()=>null);
  const firstOf=async ps=>{let sure=true;for(const p of ps){const h=await has(p);if(h)return p;if(h===null)sure=false;}return sure?'':null;};
  const [pw,ps,cs,wl,nu,vs,git,msys,cyg]=await Promise.all([ex('where pwsh'),ex('where powershell'),ex('echo %ComSpec%'),ex('wsl.exe --list --quiet'),ex('where nu'),
    ex('"%ProgramFiles(x86)%\\Microsoft Visual Studio\\Installer\\vswhere.exe" -latest -products * -property installationPath'),
    firstOf(['C:\\Program Files\\Git\\bin\\bash.exe','C:\\Program Files (x86)\\Git\\bin\\bash.exe']),firstOf(['C:\\msys64\\usr\\bin\\bash.exe']),
    firstOf(['C:\\cygwin64\\bin\\bash.exe','C:\\cygwin\\bin\\bash.exe'])]);
  const list=[];let kept=0;
  const old=k=>prev.filter(d=>shellBase(d.id)===k),keep=k=>{kept++;list.push(...old(k));};
  /* file: a path, '' (not there) or null (cannot tell) */
  const add=(id,file,more)=>{if(file===null)keep(id);else if(file)list.push({id,file,...more});return file===null?old(id)[0]?.file||'':file;};
  add('pwsh',pw===null?null:first(pw));const psFile=add('powershell',ps===null?null:first(ps));
  /* %ComSpec% comes back as it is when it is not set */
  const cmd=add('cmd',cs===null?null:/\.exe$/i.test(first(cs))?first(cs):'');
  add('gitbash',git);add('msys2',msys);add('cygwin',cyg);add('nu',nu===null?null:first(nu));
  /* wsl.exe prints UTF-16; anything that is not a plain distro name (its help text when WSL is not set up) is skipped */
  if(wl===null)keep('wsl');
  else for(const name of wl.replace(/\u0000/g,'').split(/\r?\n/).map(x=>x.trim()).filter(x=>SHELL_DISTRO.test(x)&&!/^docker-desktop/i.test(x)).slice(0,12))
    list.push({id:'wsl:'+name,file:'wsl.exe',distro:name});
  const inst=vs===null?null:first(vs);
  if(inst===null){keep('vsps');keep('vscmd');}
  else if(SHELL_INST.test(inst)){
    const [dll,bat]=await Promise.all([has(inst+'\\Common7\\Tools\\Microsoft.VisualStudio.DevShell.dll'),has(inst+'\\Common7\\Tools\\VsDevCmd.bat')]);
    if(dll===null)keep('vsps');else if(dll&&psFile)list.push({id:'vsps',file:psFile,inst});
    if(bat===null)keep('vscmd');else if(bat&&cmd)list.push({id:'vscmd',file:cmd,inst});
  }
  /* Helm can always open a terminal: Command Prompt is there even when nothing answered */
  if(!list.length)list.push({id:'cmd',file:'cmd.exe'});
  return {list,kept};
}
/* What was found becomes the list every menu and Settings > Shells show. Helm looks at every start, when Settings > Shells
   opens and from its Detect again button, so a shell installed later appears; the list is kept for the next start. */
const SHELLS_KEY='canvas-terminal-shells';
const shellsKey=l=>l.map(s=>s.id+'\n'+s.file+'\n'+(s.data?.inst||'')).join('\n\n');
function shellsSet(found,keep){
  const list=(Array.isArray(found)?found:[]).slice(0,40).map(shellMake).filter(Boolean),ids=new Set();
  const next=list.filter(s=>!ids.has(s.id)&&ids.add(s.id));if(!next.length)return false;
  const changed=shellsKey(next)!==shellsKey(SHELLS);SHELLS=next;
  if(keep)store.set(SHELLS_KEY,next.map(s=>s.data));
  if(changed)pfShells();
  return changed;
}
/* the saved default when it is not among the shells found ('' otherwise): Settings says so, and new terminals use the first */
const shellLost=()=>{const id=store.get('canvas-terminal-shell');return REAL&&id&&!shellFind(id)?(shellName(id)||'The default shell you picked'):'';};
const shellNote=()=>{const lost=shellLost();return lost?lost+' is no longer installed, so new terminals use '+SHELLS[0].name+'.':'Helm looks for shells when it starts and when this page opens.';};
let shellsBusy=null;
function shellsDetect(){
  if(!REAL)return Promise.resolve(false);
  return shellsBusy||(shellsBusy=(async()=>{const t0=performance.now();
    try{const {list,kept}=await detectShells(SHELLS.map(s=>s.data)),changed=shellsSet(list,true);
      log.info('shell','shells detected',{count:SHELLS.length,changed,kept,ms:Math.round(performance.now()-t0)});return changed;}
    catch(e){log.warn('shell','shell detection failed',{reason:e?.name||'Error'});return false;}
    finally{shellsBusy=null;}})());
}
/* Settings > Shells while it shows: the list and its note */
function pfShells(){
  if(!PF.el||PF.cur!=='shells')return;
  const box=PF.el.querySelector('.pf-shells');if(box)box.outerHTML=PF_ROW.shells();
  for(const n of PF.el.querySelectorAll('[data-out=shellNote]')){n.textContent=shellNote();n.classList.toggle('warn',!!shellLost());}
}

