/* Runs in the demo page before a capture. Everything it puts on the screen is made up. It uses Nova's own code for what the
   demo leaves out because it needs the installed app: the top bar with the usage pills, and an agent's steps on a web page. */
export const SEED = String.raw`
var __cap={said:{},fit(s,w){/* word wrap, as Claude Code and Codex do it; colors take no room */
  const out=[];for(const l of s.split(/\r?\n/)){const pad=/^(?:\x1b\[[\d;]*m)*( *(?:[⎿●•└│❯›] *)?)/.exec(l)[1].length,len=x=>x.replace(/\x1b\[[\d;]*m/g,'').length;
    if(len(l)<=w){out.push(l);continue;}let c='';for(const p of l.split(/(?<=\S)(?= )/)){if(c&&len(c+p)>w){out.push(c);c=' '.repeat(Math.min(pad,8))+p.trimStart();}else c+=p;}out.push(c);}return out;}};
/* the limits every capture shows, and one model name in every window */
(()=>{const s=x=>Math.floor(Date.now()/1000)+x,take=slTake;
  __cap.lim={claude:{five:{pct:42,at:s(7920)},seven:{pct:17,at:s(324000)}},codex:{five:{pct:83,at:s(4380)},seven:{pct:36,at:s(442800)}}};
  slTake=l=>take(l.map(x=>({...x,...__cap.lim.claude,model:x.model.replace('5.5','5.6')})));})();
/* every project's checks and deploys are done, so no window has a badge that its title bar cuts off */
for(const x of Object.values(DEMO_REMOTE)){if(x.ci)Object.assign(x.ci,{state:'ok',summary:'3 checks passed',detail:'',note:''});if(x.deploy)Object.assign(x.deploy,{state:'ok',summary:'Live on Netlify'});for(const p of x.prs)p.checks='ok';}
REM.by.clear();rmPoll(true);
__cap.start=function(side){
  const c=document.createElement('div');c.id='cap-cur';
  c.innerHTML='<svg width="24" height="24" viewBox="0 0 22 22"><path d="M3 2l15 9-6.5 1.6L8.5 19z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';
  document.body.append(c);window.__cur=(x,y)=>{c.style.transform='translate('+(x-3)+'px,'+(y-2)+'px)';};
  window.__ring=(x,y)=>{const r=document.createElement('div');r.className='cap-ring';r.style.left=x+'px';r.style.top=y+'px';document.body.append(r);setTimeout(()=>r.remove(),600);};
  /* the installed app's top bar */
  const p=()=>Promise.resolve(false);window.__TAURI__={window:{getCurrentWindow:()=>({minimize:p,toggleMaximize:p,close:p,isMaximized:p,isFullscreen:p,onResized:p})}};
  document.documentElement.classList.add('tauri');NOVA.btn?.remove();NOVA.btn=null;NOVA.btnOn=undefined;buildTopbar();novaBtnMount();
  /* its sidebar has no name and no buttons that the top bar has */
  const b=document.querySelector('.deck-brand');if(b){b.after(document.getElementById('side-btn'));b.style.display='none';}
  /* Nova AI rests in the hub, as in the app (a browser that is driven by a script starts without her) */
  SET.novaShow=SET.novaCaps=false;novaApply();NOVA.cap.classList.add('nocap');NOVA.auto=false;novaApply();novaHubSync();
  tiles.slice().forEach(t=>closeTile(t));setCollapsed(!side);
  SL.lim={ts:Date.now(),...__cap.lim.claude};CXL.lim={ts:Date.now(),...__cap.lim.codex};ugPaint();dispatchEvent(new Event('resize'));};

/* ---- agents ---- */
/* the demo's Claude, with its words wrapped at spaces; or, while __cap.plan is set, one that a scene writes line by line (__cap.a) */
makeAgent=(cwd,cols,rows,...more)=>{
  let W=cols||80,H=rows||24;
  if(!__cap.plan){
    const s=demoAgent(cwd,cols,rows,...more),on=s.onData,size=s.resize;
    s.resize=(c,r)=>{W=c;H=r;size(c,r);};
    s.onData=cb=>on(d=>{const l=d.replace(/^\x1b\[H\x1b\[2J/,'').replace(C('#8E8E93','  demo'),'').split('\r\n').flatMap(x=>/─{20}/.test(x)?[C('#8E8E93','─'.repeat(Math.max(10,W-2)))]:__cap.fit(x,W-2));cb('\x1b[H\x1b[2J'+l.slice(-H).join('\r\n'));});
    return s;}
  __cap.plan=false;let out=()=>{},st=()=>{},spin=0,timer=0,task='',todos=[],t0=0,box='';const tr=[C(CLAUDE,'✻ ')+'\x1b[1mClaude Code\x1b[0m',C('#8E8E93',cwd),''];
  const draw=()=>{const rule=C('#8E8E93','─'.repeat(Math.max(10,W-2))),b=[];
    if(task){b.push(C(CLAUDE,'·✢✳✶✻✽'[spin%6])+' '+task+'… '+C('#8E8E93','('+Math.floor((Date.now()-t0)/1000)+'s · esc to interrupt)'));todos.forEach((x,i)=>b.push((i?'     ':'  ⎿  ')+(x[1]?'☒ ':'☐ ')+x[0]));b.push('');}
    b.push(rule,...__cap.fit(C(CLAUDE,'❯ ')+box,W-2),rule,C('#8E8E93','  ? for shortcuts'));const a=tr.flatMap(x=>__cap.fit(x,W-2));
    out('\x1b[H\x1b[2J'+[...a.slice(-Math.max(1,H-b.length)),...b].join('\r\n'));};
  __cap.a={idle(){st('idle');},say(...l){tr.push(...l,'');draw();},work(x,l){task=x;todos=l.map(y=>[y,false]);t0=Date.now();st('busy');clearInterval(timer);timer=setInterval(()=>{spin++;draw();},160);draw();},
    tick(){const x=todos.find(y=>!y[1]);if(x)x[1]=true;draw();},result(l){todos=[];task='Finishing';tr.push(l,'');draw();}};
  return{onData(f){out=f;setTimeout(draw,0);},onState(f){st=f;},onExit(){},onError(){},kill(){clearInterval(timer);},type(){},resize(c,r){W=c;H=r;draw();},
    /* a note from the page: it is in the box, and Enter sends it */
    write(d){if(d!=='\r'){box+=d.replace(/\x1b\[20[01]~/g,'').trim();draw();return;}if(!box)return;const x=box;box='';this.a.say(C(CLAUDE,'❯ ')+x);this.a.work('Working on it',[]);},a:__cap.a};};
/* a Codex window at work: its own screen, and the state Codex's hooks would tell Nova */
__cap.codex=async function(cwd,box,ask,lines,task){
  const was=makeSession;makeSession=(c,cols,rows)=>{let W=cols||80,H=rows||24,out=()=>{},n=0,t=0;const t0=Date.now()-41000,dim=x=>C('#8E8E93',x);
    const draw=()=>{const a=['  '+dim('>_ ')+'\x1b[1mOpenAI Codex\x1b[0m','  '+dim(cwd),'',C('#7AA2FF','› ')+'\x1b[1m'+ask+'\x1b[0m','',...lines,'',(n++%2?dim('• '):'• ')+task+' '+dim('('+Math.floor((Date.now()-t0)/1000)+'s • esc to interrupt)')].flatMap(x=>__cap.fit(x,W-2)),b=['',C('#7AA2FF','› ')+dim('Ask Codex to do anything')];
      out('\x1b[H\x1b[2J'+[...a.slice(-Math.max(1,H-b.length)),...b].join('\r\n'));};
    return{onData(f){out=f;t=setInterval(draw,600);draw();},onState(){},onExit(){},onError(){},kill(){clearInterval(t);},write(){},type(){},resize(c,r){W=c;H=r;draw();}};};
  const t=await aiOpen('codex',cwd,box);makeSession=was;aiState(t,'working');return t;};

/* ---- a team with several builders: the demo's own run. A window that changes its size says its lines again, so no word is cut ---- */
/* its goal is a login page here: the same steps, with other words */
__cap.words=[['Limit login to 5 tries a minute','Login page'],['limit login to 5 tries a minute','login page'],['Login history page','Sign-in on the server'],['login history page','sign-in on the server'],
  ['Should the history be a table or a timeline?','How long should a sign-in last?'],['A table','30 days'],['A timeline','Until the browser closes'],['src/pages/history/page.ts','src/routes/session.ts'],['src/pages/history','src/routes'],
  ['src/auth/limit.ts','src/pages/login.tsx'],['src/auth/login.ts','src/pages/login.css'],['src/auth','src/pages'],['can the limit be got around','does it work with a keyboard'],['does it show every login','does a wrong password stay out'],
  ['Login stops after 5 tries a minute, and there is a page with the login history.','The login page works, and a sign-in lasts until the browser closes.']];
__cap.word=x=>typeof x==='string'?__cap.words.reduce((s,[a,b])=>s.replaceAll(a,b),x):x;
__cap.reword=o=>{for(const k of Object.keys(o)){if(k==='t'||k==='id'||k==='goal')continue;const v=o[k];if(typeof v==='string')o[k]=__cap.word(v);else if(v&&typeof v==='object'&&(Array.isArray(v)||Object.getPrototypeOf(v)===Object.prototype))__cap.reword(v);}};
(()=>{const run=TMR.demo;TMR.demo=()=>run().map(s=>{const f=s.f;s.say=s.say.map(([id,x])=>[id,__cap.word(x)]);return{...s,f:S=>{for(const [id,x] of s.say)(__cap.said[id]??=[]).push(x);const r=f(S);for(const k of ['tasks','agents','asks','work','put'])if(S[k])__cap.reword(S[k]);if(S.sum)S.sum=__cap.word(S.sum);setTimeout(__cap.retell,320);return r;}};});
  __cap.retell=()=>{if(!TT)return;for(const a of TT.agents){const t=a.t,l=__cap.said[a.id];if(!t?.term||!t.ttQuiet||!l)continue;
    if(!t.__fit){t.__fit=true;let w=0;t.term.onResize(()=>{clearTimeout(w);w=setTimeout(__cap.retell,30);});}
    t.term.write('\x1b[2J\x1b[3J\x1b[H'+l.flatMap(x=>[...x.split(/\r?\n/).flatMap(y=>__cap.fit('  '+y.replace(/^ {2}(?=\S)/,''),t.term.cols-1)),'']).join('\r\n'));}};})();
__cap.team=async function(goal,ms,began=17*60000+12000){TT_DEMO_MS=ms;__cap.said={};const T=await teamStart(DEMO_ROOT,goal,{manager:'claude',builder:'claude',reviewer:'codex'},0,'npm test',null,{lim:{builders:2,reviewers:1,all:5}});
  /* a run of a real length: the clip shows its end */
  T.began=Date.now()-began;return true;};

/* the made-up run can be held between two steps (__cap.held), so a scene is set before it is filmed; go: on it goes */
(()=>{const later=window.setTimeout;window.setTimeout=(f,ms,...a)=>ms===TT_DEMO_MS&&TT?later(()=>{if(__cap.held)__cap.step=f;else f();},ms):later(f,ms,...a);
  __cap.go=()=>{const f=__cap.step;__cap.held=false;__cap.step=null;f?.();};})();

/* ---- an agent on a page: the demo's page answers the calls, with the pointer the app draws there (POINTER in browser.rs) ---- */
(()=>{const at=n=>{const r=BR.el.querySelector('.br-demo').shadowRoot;return[r,[r.querySelector('input'),r.querySelector('input[type=password]'),r.querySelector('.go')][n-1]];},wait=ms=>new Promise(r=>setTimeout(r,ms));
  const aim=async(r,e,c)=>{let v=r.querySelector('.ptr');const pg=r.querySelector('.pg').getBoundingClientRect();
    if(!v){v=document.createElement('div');v.className='ptr';v.style.cssText='position:absolute;left:0;top:0;width:24px;height:24px;z-index:9;transition:transform 420ms cubic-bezier(.77,0,.175,1);filter:drop-shadow(0 2px 3px #0006)';v.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 3l7 18 2.6-7.4L21 11z" fill="'+c+'" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      v.style.transform='translate('+pg.width/2+'px,'+pg.height*.8+'px)';r.append(v);v.getBoundingClientRect();}
    const b=e.getBoundingClientRect();v.style.transform='translate('+(b.x-pg.x+Math.min(b.width*.72,b.width-30))+'px,'+(b.y-pg.y+b.height*.55)+'px)';await wait(460);};
  const act=BR_DEMO.browserAct;
  BR_DEMO.browserAct=async function(id,ok,a){
    if(a.what==='open'){await act.call(this,id,ok,a);await wait(700);return{text:'Page: Nebula\n[1] input Email\n[2] password Password\n[3] button Sign in',at:ok};}
    if(a.what!=='type'&&a.what!=='click')return{text:'',at:ok};
    const [r,e]=at(a.n);await aim(r,e,a.color);
    if(a.what==='type'){e.style.cssText='outline:2px solid #4b45d6;outline-offset:-1px';for(const c of a.text){e.value+=c;await wait(34);}e.style.cssText='';return{text:'[1] input Email\n[2] password Password\n[3] button Sign in',at:ok};}
    e.style.filter='brightness(.8)';await wait(160);
    r.querySelector('main').outerHTML='<main style="max-width:520px"><h1>Welcome back, Sam</h1><p>Your projects</p>'+[['Aurora','Deployed 2 hours ago'],['Comet','3 open tasks'],['Orbit','Draft']].map(([n,s])=>'<div style="display:flex;align-items:center;gap:14px;padding:15px 16px;margin-bottom:10px;border:1px solid #e2e2ea;border-radius:11px"><i style="width:30px;height:30px;border-radius:8px;background:#4b45d6"></i><b style="font-weight:600">'+n+'</b><span style="margin-left:auto;color:#5b5e6d">'+s+'</span></div>').join('')+'</main>';
    r.querySelector('header').innerHTML='<b>Nebula</b><a>Projects</a><a>Sam</a>';return{text:'Page: Nebula, your projects',at:ok,name:'Sign in'};};
  let n=1e6;__cap.use=(t,tool,x)=>new Promise(res=>{const say=tmSay;tmSay=(w,s)=>{tmSay=say;w.tmHold=null;res(s);};t.tmHold={n:++n};brCall(t,'browser_'+tool,x);});})();

/* ---- a talk with Nova AI: the demo's talk, with these lines. s: state, d: seconds, w: who, c: the words ---- */
__cap.talk=l=>{NOVA_DEMO.splice(0,NOVA_DEMO.length,...l);if(!NOVA.demo)novaDemo();};
1`;
