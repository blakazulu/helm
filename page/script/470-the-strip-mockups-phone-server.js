/* ---- the strip: Mockups, Phone, Server ---- */
function svPvStrip(t){
  const pv=t.pv,sb=t.body.querySelector('.wv-sb');if(!pv.strip||!sb)return;
  /* the Mockups list notes what it drew (_key): another tab draws over it, so the note goes too */
  if(sb.dataset.tab!==pv.tab){sb.innerHTML='';sb._h=sb._key='';sb.dataset.tab=pv.tab;sb.classList.toggle('mk',pv.tab==='mockups');pv.cmds=null;pv.rdAc?.abort();}
  if(pv.tab==='mockups')svPvMocks(t,pv.mockDir,false,true);else svPvStripPaint(t);
}
function svPvStripPaint(t){
  const pv=t.pv,sb=t.body.querySelector('.wv-sb');if(!pv.strip||!sb||sb.dataset.tab==='mockups')return;const s=pv.mock?null:svPvServer(t);let h;
  if(pv.wait||!s)h=svPvEmpty(t);
  else if(pv.tab==='phone')h=`<div data-svk="${esc(s.k)}">${svQrHTML(s,true,pv.url)}</div>`;
  else h=`<div class="sv-in" data-svk="${esc(s.k)}">${svHead(s)}${s.other?svOtherNote(s):`<div class="sv-tail" data-svtail="${esc(s.k)}"></div>`}${svActs(s,'pv')}${svFoot(s)}</div>`;
  if(sb._h!==h){sb._h=h;sb.innerHTML=h;svFillTail(sb.querySelector('[data-svtail]'),s);}
  if(pv.tab==='phone')svLanSoon();
}
/* the Phone and Server tabs with nothing to show yet: what can be started from here */
function svPvEmpty(t){
  const pv=t.pv,phone=pv.tab==='phone',top=pv.top||svTopOf(rootPath),name=top?baseName(top):'';
  if(pv.wait)return `<div class="sv-qroff"><b>Starting the server</b><span>${esc(pv.wait.cmd)}</span><button class="mini" data-wvs="term">Show its terminal</button></div>`;
  if(pv.cmds?.top!==top){const c=pv.cmds={top,list:null};
    (top?svCommands(top):Promise.resolve([])).catch(()=>[]).then(l=>{c.list=l;if(tiles.includes(t)&&pv.cmds===c)svPvStripPaint(t);});}
  const cmds=pv.cmds.list,on=svState().servers.some(s=>s.st==='running');let h='';
  if(pv.mock)h+=`<div class="sv-qroff"><b>${phone?'Open this mockup on a phone':'This mockup is a file'}</b><span>${phone
    ?`Helm serves <code>${esc(baseName(FS.parent(pv.mock)))}</code> on your network, so anyone on your network can open that folder until you stop the server. Windows may ask to let Python through the firewall.`
    :`Serve <code>${esc(baseName(FS.parent(pv.mock)))}</code> to open it at an address, on this PC only.`} Needs Python.</span><button class="mini pri" data-wvs="serve">${svIc('play')}${phone?'Open on a phone':'Serve this mockup'}</button></div>`;
  h+=`<div class="sv-qroff"><b>${esc(!cmds?'Looking for what '+(name||'it')+' can run':cmds.length?'Start '+name:'Nothing to start in '+(name||'this folder'))}</b>${
    cmds&&!cmds.length?'<span>It has no dev, start, preview or serve script, and no index.html.</span>':''}${
    (cmds||[]).slice(0,4).map((c,i)=>`<button class="mini${pv.mock||i?'':' pri'}" data-wvs="run" data-i="${i}" data-tip="${esc(c.sub||'')}">${svIc('play')}${esc(c.label)}</button>`).join('')}<button class="mini" data-wvs="project">Another project…</button>${
    on?`<button class="mini" data-wvs="running">Pick a running server…</button>`:''}</div>`;
  return h;
}
/* a port nothing known listens on; a fixed one, so the address stays the same after Restart */
function svFreePort(){const used=new Set(SV.ports.map(p=>p.port).concat(svState().servers.map(s=>s.port)));
  for(let i=0;i<50;i++){const p=8100+Math.floor(Math.random()*800);if(!used.has(p))return p;}return 8999;}
/* runs cmd in dir in a terminal and shows the server here once it answers (page: the file to open, else its first page) */
async function svPvStart(t,dir,cmd,page,mock){
  const pv=t.pv,r=svRun(dir,cmd),w=pv.wait={r,cmd},k='t'+r.aid;bringToFront(t);svPvStripPaint(t);
  for(const end=Date.now()+60000;Date.now()<end;){
    await ckSleep(250);if(!tiles.includes(t)||pv.wait!==w)return;
    const s=svFind(k);if(s?.st==='running'&&s.url){pv.wait=null;svPvShow(t,s,page,mock);return;}
    if(!tiles.includes(r)||r.state==='dead')break;}
  pv.wait=null;svPvStripPaint(t);toast('The server did not start. Its terminal shows why',4000);
}
/* mock: the mockup file this page is (kept as pv.sm, so the Mockups list still marks it) */
function svPvShow(t,s,page,mock){t.pv.k=s.k;svPvTop(t,s.top);
  svPvGo(t,page?new URL(page.split('/').map(encodeURIComponent).join('/'),svNormUrl(s.url)).href:s.url,true);t.pv.sm=mock||null;svPvStrip(t);svTailSync();}
/* the running python http.server of a terminal whose folder holds the file (not a PC-only one when the phone needs it) */
function svMockServer(t,p){const phone=t.pv.tab==='phone';
  return svState().servers.find(x=>x.st==='running'&&x.t?.kind==='term'&&x.cmd.startsWith('python -m http.server')&&x.t.cwd&&within(p,x.t.cwd)&&!(phone&&x.local))||null;}
const svMockPage=(p,root)=>p.slice(FS.norm(root).length+1).replace(/\\/g,'/');
/* the shown mockup over http: from a server that already serves its folder, else a new one. A new one serves the
   whole mockups folder (its rounds too), so every other mockup of it opens on the same server */
function svPvServe(t){
  const pv=t.pv,p=pv.mock,dir=pv.mockDir&&within(p,pv.mockDir)?pv.mockDir:FS.parent(p),phone=pv.tab==='phone';pv.viaHttp=true;
  const s=svMockServer(t,p);
  if(s)svPvShow(t,s,svMockPage(p,s.t.cwd),p);else svPvStart(t,dir,`python -m http.server ${svFreePort()} --bind ${phone?'0.0.0.0':'127.0.0.1'}`,svMockPage(p,dir),p);
}
function svPvProject(t,b){
  const r=b.getBoundingClientRect(),tops=[...REPOS.values()].map(x=>x.top).sort((x,y)=>NAME_CMP.compare(baseName(x),baseName(y)));
  openMenu(r.left,r.bottom+6,{title:tops.length?'Start from another project':'No projects found',noShells:true,
    groups:[{items:tops.map(p=>[chipCode(baseName(p)),baseName(p),pathColor(p),()=>{svPvTop(t,p);t.pv.cmds=null;svPvStripPaint(t);}])}]});
}
/* the HTML files of a folder of mockups (at most 80): its own, and for a mockups or mocks folder its subfolders' too
   (three deep). In rounds, the newest first: a round is the files of one folder made one after the other, so two
   rounds in one folder stay apart (a pause of SV_PAUSE starts the next). When they were made counts, not when they
   were last saved: an edit to an old one does not make it new. Without times, each folder is a round, the last by
   name first. Within a round, by name. */
const MOCK_DIR=/^(?:mockups?|mocks)$/i,SV_PAUSE=4*60000;
function svRounds(files){
  const dirs=new Map();for(const f of files){const d=FS.parent(f.path);if(!dirs.has(d))dirs.set(d,[]);dirs.get(d).push(f);}
  const rounds=[];
  for(const [dir,list] of dirs){let cur=null;
    for(const f of [...list].sort((a,b)=>(a.at||0)-(b.at||0))){
      /* k: the round's key, the path of its first file, so it stays the same as the round grows */
      if(!cur||(f.at||0)-cur.at>SV_PAUSE){cur={dir,at:0,files:[],k:f.path};rounds.push(cur);}
      cur.files.push(f);cur.at=f.at||0;}}
  rounds.sort((a,b)=>b.at-a.at);
  for(const r of rounds)r.files.sort((a,b)=>NAME_CMP.compare(a.name,b.name));
  return rounds;
}
async function svMockFiles(dir){
  const out=[],deep=MOCK_DIR.test(baseName(dir));
  const scan=async(d,n)=>{let es;try{es=[...await FS.list(d)];}catch{return;}
    es.sort((a,b)=>NAME_CMP.compare(a.name,b.name));out.push(...es.filter(e=>!e.dir&&/\.html?$/i.test(e.name)));
    if(deep&&n<3)for(const e of es.filter(e=>e.dir&&!SV_SKIP.test(e.path)).reverse()){if(out.length>=400)break;await scan(e.path,n+1);}};
  await scan(dir,0);let left=80;const all=[];
  svRounds(out).forEach((r,i)=>{for(const f of r.files)if(left-->0)all.push({...f,round:i,made:r.at,rk:r.k});});return all;
}
/* the folder of mockups in a folder: the first of these with HTML files, else null */
async function svMockDir(at){for(const n of ['mockups','mocks','mockup']){const d=at+FS.sep+n;if((await svMockFiles(d)).length)return d;}return null;}
/* the default folder of mockups: the project's mockups (or mocks) folder, else the project */
async function svMockDefault(top){
  if(!top)return null;const html=async d=>{try{return (await FS.list(d)).filter(e=>!e.dir&&/\.html?$/i.test(e.name)).length;}catch{return 0;}};
  return await svMockDir(top)||((await html(top))?top:top+FS.sep+'mockups');
}
async function svPvMocks(t,dir,show,keep){
  const pv=t.pv;
  /* the default folder is looked up in the background: a folder set meanwhile (a mockup an agent wrote) wins */
  if(!dir){dir=pv.mockDir||await svMockDefault(pv.top||svTopOf(rootPath));if(pv.mockDir)dir=pv.mockDir;}
  if(!tiles.includes(t))return;
  if(!pv.strip&&show){pv.strip=SVP.strip=true;svSave();t.body.classList.remove('nostrip');t.body.querySelector('[data-wv=strip]').setAttribute('aria-pressed','true');}
  if(pv.tab!=='mockups'&&(show||!keep)){pv.tab=SVP.tab='mockups';svSave();for(const x of t.body.querySelectorAll('.wv-tabs button'))x.setAttribute('aria-pressed',String(x.dataset.wvt==='mockups'));}
  const changed=dir!==pv.mockDir;pv.mockDir=dir;
  const files=dir?await svMockFiles(dir):[];if(!tiles.includes(t)||pv.mockDir!==dir)return;
  pv.mockFiles=files.map(f=>f.path);pv.mockRounds=files;
  if(changed&&!pv.mockFiles.includes(pv.pick))pv.pick=null;
  const came=svRdTrack(pv,files,changed);
  if(!pv.top&&dir)svPvTop(t,svTopOf(dir));
  const sb=t.body.querySelector('.wv-sb');
  if(pv.strip&&pv.tab==='mockups'&&sb){sb.dataset.tab='mockups';sb.classList.add('mk');svPvMocksPaint(t,files);if(came)svPvRdNote(t,came+' just came in. Showing it.');}
  if(show&&files.length&&!pv.mock&&!pv.sm)svPvMockClick(t,files[0].path,true);
  else if(show&&!files.length&&!MOCK_DIR.test(baseName(dir||'')))toast('No HTML files in '+(dir?baseName(dir):'this project'));
}
/* the round chooser (round 59 A): with more than one round the strip lists only the shown one (pv.rd, a round's key,
   kept per window while it is open), picked from a compact menu at the header's right. A round is named by its
   folder: "Round 59" for a round59 folder, else the folder (the top folder by its own name) */
function svRdName(pv,f){const d=FS.parent(f.path),m=/^round[-_ ]?(\d+)$/i.exec(baseName(d));
  return m?'Round '+m[1]:!pv.mockDir||FS.norm(d)===FS.norm(pv.mockDir)?baseName(d):d.slice(pv.mockDir.length+1).replace(/\\/g,'/');}
/* the rounds of a list, newest first: key, place (0 is the latest), name, folder below the mockups folder, when, count */
function svRdList(pv,files){
  const out=[],by=new Map(),today=new Date().toDateString();
  for(const f of files){let r=by.get(f.rk);
    if(!r){const d=FS.parent(f.path),t=f.made?new Date(f.made):null,hm=t?String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0'):'';
      r={k:f.rk,i:f.round,name:svRdName(pv,f),dir:FS.norm(d)===FS.norm(pv.mockDir||'')?'':d.slice(pv.mockDir.length+1).replace(/\\/g,'/'),
        when:t?(t.toDateString()===today?hm:t.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+hm):'',n:0};
      by.set(f.rk,r);out.push(r);}
    r.n++;}
  return out;
}
/* which round shows: a new folder starts at the newest; a new round (a key not seen before, made after every round
   seen) switches to it and answers its name for the note; a round that went away falls back to the newest */
function svRdTrack(pv,files,changed){
  const top=files[0],keys=new Set(files.map(f=>f.rk));let came='';
  if(changed||!pv.rdSeen){pv.rd=top?.rk||'';pv.rdSeen=new Set();pv.rdAt=0;}
  else if(top&&keys.size>1&&pv.rdSeen.size&&!pv.rdSeen.has(top.rk)&&(!top.made||top.made>pv.rdAt)){pv.rd=top.rk;came=svRdName(pv,top);}
  for(const k of keys)pv.rdSeen.add(k);pv.rdAt=Math.max(pv.rdAt,top?.made||0);
  if(!keys.has(pv.rd))pv.rd=top?.rk||'';
  return came;
}
/* switching rounds is instant (it is clicked often): the groups are all drawn, only hidden; thumbnails of a hidden
   round load when it shows (the IntersectionObserver) */
function svPvRdShow(t,k){
  const pv=t.pv;if(pv.rd===k||!pv.mockRounds?.some(f=>f.rk===k))return;
  pv.rd=k;svPvMocksPaint(t,pv.mockRounds);const l=t.body.querySelector('.wv-list');if(l)l.scrollTop=0;
}
/* the note when a new round comes in (about 2.6 s); a list drawn again meanwhile keeps it */
function svPvRdNote(t,text){
  const pv=t.pv;if(text){pv.noteText=text;pv.noteUntil=Date.now()+2600;}
  const n=t.body.querySelector('.wv-sb .wv-rnote'),left=(pv.noteUntil||0)-Date.now();if(!n||left<=0)return;
  n.querySelector('span').textContent=pv.noteText;n.classList.add('on');
  clearTimeout(pv.noteT);pv.noteT=setTimeout(()=>n.classList.remove('on'),left);
}
/* the menu of rounds: newest first, each with its time and count, the shown one checked, Latest tagged, a dot on the
   round that holds the pick. Opens in 160 ms (CSS; a fade only with reduced motion); a press outside closes it */
function svPvRounds(t,on){
  const pv=t.pv,sb=t.body.querySelector('.wv-sb'),btn=sb?.querySelector('.wv-rc'),menu=sb?.querySelector('.wv-rm');
  pv.rdAc?.abort();pv.rdAc=null;if(!btn||!menu)return;
  if(!on){menu.classList.remove('open');btn.setAttribute('aria-expanded','false');return;}
  const files=pv.mockRounds||[],rds=svRdList(pv,files),cur=(rds.find(r=>r.k===pv.rd)||rds[0])?.k,pk=pv.pick?files.find(f=>f.path===pv.pick)?.rk:null;
  menu.innerHTML=rds.map(r=>`<button role="menuitemradio" aria-checked="${r.k===cur}" data-rd="${esc(r.k)}"><span class="ck">${r.k===cur?svIc('check'):''}</span><b>${esc(r.name)}</b><span class="tg">${r.i?'':'<span class="tag">Latest</span>'}${r.k===pk?'<span class="pk" data-tip="Your pick is in this round"></span>':''}</span><span class="meta">${esc([r.when,r.n].filter(x=>x!=='').join(', '))}</span></button>`).join('');
  /* never past the list's bottom, where the window would cut it */
  const room=Math.round(sb.querySelector('.wv-list').getBoundingClientRect().bottom-btn.getBoundingClientRect().bottom-10);
  menu.style.maxHeight=`min(calc(300px*var(--k)),${Math.max(120,room)}px)`;
  menu.classList.add('open');btn.setAttribute('aria-expanded','true');
  const c=menu.querySelector('[aria-checked=true]')||menu.querySelector('button');
  if(c){c.focus({preventScroll:true});if(c.offsetTop+c.offsetHeight>menu.clientHeight)menu.scrollTop=c.offsetTop-4;}
  const ac=pv.rdAc=new AbortController(),box=btn.parentElement;
  document.addEventListener('pointerdown',e=>{if(!box.contains(e.target))svPvRounds(t,false);},{capture:true,signal:ac.signal});
  /* keys: app.menu-keys app.escape */
  menu.addEventListener('keydown',e=>{const items=[...menu.querySelectorAll('button')],i=items.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();const n=items[e.key==='ArrowDown'?Math.min(items.length-1,i+1):Math.max(0,i-1)];
      n?.focus({preventScroll:true});if(n&&(n.offsetTop<menu.scrollTop||n.offsetTop+n.offsetHeight>menu.scrollTop+menu.clientHeight))menu.scrollTop=e.key==='ArrowDown'?n.offsetTop+n.offsetHeight-menu.clientHeight+4:n.offsetTop-4;}
    else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();svPvRounds(t,false);btn.focus({preventScroll:true});}},{signal:ac.signal});
}
function svPvMocksPaint(t,files){
  const pv=t.pv,sb=t.body.querySelector('.wv-sb'),rel=pv.mockDir?(pv.top&&within(pv.mockDir,pv.top)&&FS.norm(pv.mockDir)!==FS.norm(pv.top)?pv.mockDir.slice(pv.top.length+1):baseName(pv.mockDir)).replace(/\\/g,'/'):'';
  /* a file in a subfolder is named with it ("round15/3-bottom-row") */
  const label=f=>(pv.mockDir&&within(f.path,pv.mockDir)?f.path.slice(pv.mockDir.length+1).replace(/\\/g,'/'):f.name);
  /* a line before the round, when there is more than one: which folder, when, and which one is the latest */
  files=pv.mockRounds||files;const many=files.some(f=>f.round),rds=many?svRdList(pv,files):[];
  const line=r=>`<div class="sv-rd${r.i?'':' new'}" role="heading" aria-level="3">${r.i?'':'<b>Latest</b>'}<span>${esc([r.dir,r.when,r.n+(r.n===1?' mockup':' mockups')].filter(Boolean).join(', '))}</span></div>`;
  const mk=f=>`<button class="sv-mk" data-mk="${esc(f.path)}" aria-pressed="false" data-tip="${esc(label(f))}"><span class="lab"><b>${esc(label(f).replace(/\.html?$/i,''))}</b><span class="ok">${svIc('check')}</span></span><span class="sv-thumb"></span></button>`;
  const groups=()=>many?rds.map(r=>`<div class="sv-rg" data-rk="${esc(r.k)}">${line(r)}${files.filter(f=>f.rk===r.k).map(mk).join('')}</div>`).join(''):files.map(mk).join('');
  const key=JSON.stringify([pv.mockDir,files.map(f=>[f.path,f.round])]);
  if(sb._key!==key){sb._key=key;pv.io?.disconnect();pv.rdAc?.abort();pv.rdAc=null;
    if(IN_TAURI)for(const id of pv.thumbs.values())if(id)desktop.helm.previewDrop(id).catch(()=>{});pv.thumbs.clear();
    sb.innerHTML=`<div class="wv-mh">${svIc('folder')}<code data-tip="${esc(pv.mockDir||'')}">${esc(rel||'No folder')}</code><span class="sp"></span><button class="ib" data-wv="folder" data-tip="Choose the folder of mockups" aria-label="Choose the folder of mockups">${svIc('folder')}</button>${many?'<div class="wv-rds"><button class="wv-rc" data-wv="rounds" aria-haspopup="menu" aria-expanded="false" data-tip="Pick a round"></button><div class="wv-rm" role="menu" aria-label="Rounds"></div></div>':''}</div>
      ${many?'<div class="wv-rnote" role="status" aria-live="polite"><i></i><span></span></div>':''}<div class="wv-list"><div class="wv-mk">${files.length?groups():MOCK_DIR.test(baseName(pv.mockDir||''))?`<div class="sv-qroff"><b>No mockups yet</b><span>HTML mockups that Claude saves in <code>${esc(rel)}</code> show up here. Or pick another folder.</span></div>`:`<div class="sv-qroff"><b>No mockups here</b><span>Pick a folder with HTML files.</span></div>`}</div>
      ${files.length?'<p class="wv-hint">Click to view it full size. Click it again to pick it.</p>':''}</div><div class="wv-send"></div>`;
    pv.io=new IntersectionObserver(es=>{for(const en of es)if(en.isIntersecting){pv.io.unobserve(en.target);svPvThumb(t,en.target);}},{root:sb.querySelector('.wv-list')});
    for(const m of sb.querySelectorAll('.sv-mk'))pv.io.observe(m);
    svPvRdNote(t);}
  /* only the shown round's group; the button names it */
  const shown=many?rds.find(r=>r.k===pv.rd)||rds[0]:null;
  if(shown){for(const g of sb.querySelectorAll('.sv-rg')){const off=g.dataset.rk!==shown.k;if(g.hidden!==off)g.hidden=off;}
    const rc=sb.querySelector('.wv-rc'),h=`<span class="nm"><b>${esc(shown.name)}</b>${shown.i?'':'<span class="lt">, latest</span>'}</span><span class="chev">▾</span>`;
    if(rc&&rc._h!==h){rc._h=h;rc.innerHTML=h;}}
  for(const m of sb.querySelectorAll('.sv-mk')){m.setAttribute('aria-pressed',String(m.dataset.mk===pv.pick));m.classList.toggle('cur',m.dataset.mk===(pv.mock||pv.sm));}
  /* a pick in another round stays picked; the button names its round */
  const who=svSendTarget(t),send=sb.querySelector('.wv-send'),name=pv.pick?baseName(pv.pick):'',pf=shown&&pv.pick?files.find(f=>f.path===pv.pick):null;
  const other=pf&&pf.rk!==shown.k?' ('+svRdName(pv,pf).replace(/^Round /,'round ')+')':'';
  const h=`<span class="who"><span class="state ${who?who.ag?.st==='working'?'busy':who.state:'dead'}"></span>${who?'To Claude in '+esc(ckName(who))+(pv.target?'':', who made them'):'No Claude window'}</span><button class="ib" data-wv="target" data-tip="Send to another Claude window" aria-label="Send to another Claude window">▾</button>
    <button class="mini cl" data-wv="send"${pv.pick&&who?'':' disabled'}>${svIc('send')}${pv.pick?'Send '+esc(name+other):'Pick one to send'}</button>`;
  if(files.length&&send&&send._h!==h){send._h=h;send.innerHTML=h;}
}
/* a thumbnail: the mockup in a frame with no scripts and no network, scaled down */
async function svPvThumb(t,btn){
  const pv=t.pv,p=btn.dataset.mk,box=btn.querySelector('.sv-thumb');let text='';
  try{const r=await FS.load(p);text=r.kind==='text'?r.text:'';}catch{}
  if(!tiles.includes(t)||!btn.isConnected)return;
  const fr=document.createElement('iframe');fr.setAttribute('sandbox','');fr.setAttribute('referrerpolicy','no-referrer');fr.setAttribute('allow','');fr.tabIndex=-1;fr.title='';
  const doc=pvSrcdoc(text,false);
  if(IN_TAURI&&desktop?.helm?.previewPut){try{const id=await desktop.helm.previewPut(doc,false);pv.thumbs.set(p,id);fr.src=window.__TAURI__.core.convertFileSrc(id,'helmpreview');}catch{return;}}
  else fr.srcdoc=doc;
  const fit=()=>{const w=box.clientWidth;if(w)fr.style.transform=`scale(${w/1000})`;};box.appendChild(fr);fit();requestAnimationFrame(fit);
}
function svPvMockClick(t,p,quiet){
  const pv=t.pv;
  /* Helm shows it (an agent's new mockup, the first one): the strip shows its round */
  if(quiet){const f=pv.mockRounds?.find(x=>x.path===p);if(f)pv.rd=f.rk;}
  if((pv.mock===p||pv.sm===p)&&!quiet){pv.pick=pv.pick===p?null:p;}
  else{
    /* once a mockup was opened over http, the others open the same way while a server holds them: no new Serve click */
    const s=pv.viaHttp&&REAL?svMockServer(t,p):null;
    if(s)svPvShow(t,s,svMockPage(p,s.t.cwd),p);else{pv.mock=p;pv.sm=null;svPvLoad(t);}}
  svPvMocksPaint(t,pv.mockFiles.map(x=>({path:x,name:baseName(x)})));svPvLayout(t);
}
async function svPvFolderMenu(t,b){
  const top=t.pv.top||svTopOf(rootPath),cands=[];
  const scan=async(d,depth)=>{let es=[];try{es=await FS.list(d);}catch{return;}
    if(es.some(e=>!e.dir&&/\.html?$/i.test(e.name)))cands.push(d);
    if(depth<2)for(const e of es.filter(e=>e.dir&&!/^(node_modules|\.git|dist|build|target|\.next)$/i.test(e.name)).slice(0,30)){if(cands.length>=14)break;await scan(e.path,depth+1);}};
  if(top)await scan(top,0);
  const r=b.getBoundingClientRect(),rel=d=>top&&within(d,top)&&FS.norm(d)!==FS.norm(top)?d.slice(top.length+1).replace(/\\/g,'/'):baseName(d);
  openMenu(r.left,r.bottom+6,{title:'Folders with HTML files',noShells:true,groups:[{title:'',items:cands.length?cands.map(d=>[svIc('folder'),rel(d),'#D97757',()=>{t.pv.mock=null;svPvMocks(t,d,true);}]):[['·','None found in '+(top?baseName(top):'this project'),'#98989D',()=>{}]]}]});
}
/* who gets the pick: a Claude window picked here, else the one in the project whose screen names the folder (it made
   them), else the project's front-most one */
function svSendTarget(t){
  const pv=t.pv;if(pv.target&&tiles.includes(pv.target)&&pv.target.state!=='dead')return pv.target;
  /* an agent of a team asks about this one */
  const q=ttMockOf(pv.pick);if(q)return q.t;
  const top=pv.top||svTopOf(pv.mockDir),dn=pv.mockDir?baseName(pv.mockDir):'';
  const ags=ckAgents().filter(a=>a.state!=='dead'&&(!top||within(a.cwd,top)||within(top,a.cwd)));
  const made=dn?ags.find(a=>ckLines(a,200).some(l=>l.includes(dn))):null;
  return made||ags.sort((x,y)=>(+y.el.style.zIndex||0)-(+x.el.style.zIndex||0))[0]||null;
}
function svPvTargetMenu(t,b){
  const r=b.getBoundingClientRect(),ags=ckAgents().filter(a=>a.state!=='dead');
  openMenu(r.left,r.top-6,{title:'Send the pick to',noShells:true,groups:[{title:'',items:ags.length?ags.map(a=>['✻','Claude · '+ckName(a),CLAUDE,()=>{t.pv.target=a;svPvMocksPaint(t,t.pv.mockFiles.map(x=>({path:x,name:baseName(x)})));},baseName(a.cwd)]):[['·','No Claude window is open','#98989D',()=>{}]]}]});
}
/* only the user's own click, and not the second half of a double click: it says which mockup they want. For an agent of a team with
   several builders it is the answer to its question about them (ttAnswer, which takes none that comes right after the question
   came or moved), or nothing: a line and Enter could answer something else there. Any other window gets it typed */
async function svPvSend(t,e){
  const pv=t.pv,a=svSendTarget(t);if(!pv.pick||!a||IN_TAURI&&e?.isTrusted!==true||e?.detail>1)return;
  const q=ttMockOf(pv.pick),g=ttOf(a);
  if(g&&q?.t!==a){toast('Nothing was sent. '+TMR.short(g)+' has no open question about this mockup. Pick another window, or write in its own.',5000);return;}
  if(g){
    if(ttAnswer(e,q.id,{pick:q.pick})){log.info('servers','mockup sent to a team agent',{files:pv.mockFiles.length});toast('Sent '+baseName(pv.pick)+' to '+TMR.short(g));
      /* used up: the next click has nothing to send */
      pv.pick=null;svPvMocksPaint(t,pv.mockFiles.map(x=>({path:x,name:baseName(x)})));}
    else{if(['min','fold'].includes(TT.mode))teamMode('open');toast('Nothing was sent. The question is in the team: look at it there, then answer or click Send again.',5000);}
    return;}
  if(tmTrust(a)){toast('Nothing was sent. '+tmName(a)+' asks whether to trust this folder. Answer it first, then send',4000);return;}
  const text=svSendText(pv.pick,pv.top);
  log.info('servers','mockup sent to Claude',{files:pv.mockFiles.length});
  a.sess.write(text.replace(/[\r\n]+/g,' '));await ckSleep(TM_ENTER);a.sess.write('\r');
  toast('Sent '+baseName(pv.pick)+' to Claude in '+ckName(a));jump(a);ckSoon(a,500);
}
/* starts once the world is known (mxStart): the backend; nothing polls until something shows ports */
function svInit(){SV.b=svBackend();log.info('servers','ready',{kind:SV.b.kind});svPaint();}

