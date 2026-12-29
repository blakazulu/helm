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

/* ---- a team with several builders: Nova's own demo run (ttDemo) with the steps of a login page. Its map, cards, questions and end are
   the page's own code; only the plan, the words and the times are made up. A window that changes its size says its lines again, so no
   word is cut ---- */
/* one plan in every clip, so they can follow each other: ai ends when tasks 1 and 2 begin, teams starts when task 2 asks, and mockups
   when both are merged and task 3 asks */
__cap.tasks=[['1','Page layout','src/layout',[]],['2','Sign-in on the server','src/routes',[]],['3','Login page','src/pages/login',['1']],['4','Password reset','src/pages/reset',['2']],['5','Try it all together','tests',['3','4']]];
__cap.designs=['a-quiet','b-split','c-night'];
/* doing: what the cockpit reads off each agent's screen, on its card */
__cap.doing={};
__cap.steps=function(kind){
  const at=(S,id)=>S.agents.find(a=>a.id===id),task=(S,id)=>S.tasks.find(t=>t.id===id),FILES_OF={b1:['src/layout/page.tsx'],b2:['src/routes/session.ts'],b3:['src/pages/login/page.tsx','src/pages/login/page.css'],b4:['src/pages/reset/page.tsx'],b5:['tests/login.test.ts']};
  const agent=(S,id,role,opener,more)=>{S.agents.push({id,role,opener,t:null,task:'',dir:'',box:[],out:[],waits:'',round:0,mark:0,opens:0,told:0,quiet:0,since:0,last:'',...more});return id;};
  /* builder i takes task i */
  const build=(i,doing)=>S=>{const t=task(S,String(i));t.st='now';t.by='b'+i;__cap.doing['b'+i]=doing;return[agent(S,'b'+i,'builder','o',{task:t.id,step:'building'})];};
  const check=i=>S=>{at(S,'b'+i).step='checking';__cap.doing['b'+i]='Running npm test';};
  const review=(i,r,look)=>S=>{Object.assign(at(S,'b'+i),{step:'review',round:1});return[agent(S,'r'+r,'reviewer','b'+i,{task:String(i),step:'reading',look})];};
  const merged=i=>S=>{at(S,'b'+i).step='merged';task(S,String(i)).st='done';S.work.push(...FILES_OF['b'+i]);};
  const all=(...l)=>S=>l.flatMap(f=>f(S)||[]),name=i=>__cap.tasks[i-1][1].toLowerCase(),starts=i=>['b'+i,'Task: '+name(i)],reads=(r,i)=>['r'+r,'Reading '+FILES_OF['b'+i][0]],passed=(i,n)=>['b'+i,'Check passed, '+n+' tests. Opened a reviewer.'];
  const plan={say:[['o','The plan has 5 tasks. 1 and 2 can start now.\r\n'+__cap.tasks.map(t=>'  '+t[0]+'. '+t[1]).join('\r\n')]],f:S=>{S.tasks=__cap.tasks.map(([id,title,f,needs])=>({id,title,task:title,files:[f],needs,st:'next',by:'',round:0}));at(S,'o').step='watching';}};
  const two={say:[['o','Opened builder 1 and builder 2.'],starts(1),starts(2)],f:all(build(1,'Writing the page frame'),build(2,'Writing the session route'))};
  const three={say:[['o','Task 1 is merged. Opened builder 3.'],starts(3),['b3','Reading the page layout']],leave:['b1'],f:all(merged(1),build(3,'Writing the form'))};
  if(kind==='mockups')return[plan,two,three,
    {say:[['o','Task 2 is merged. Opened builder 4.'],starts(4)],leave:['b2'],f:all(merged(2),build(4,'Writing the email'))},
    {say:[['b3','Saved 3 designs of the login page in mockups.\r\n  Stopped until you choose.'],['o','Builder 3 waits for the user. Builder 4 goes on.']],f:S=>{
      const files=__cap.designs.map(n=>({file:'mockups/'+n+'.html',at:'mockups/Login-page/'+n+'.html'}));TMR.askUser(S,at(S,'b3'),null,{kind:'mockups',files,at:Date.now()});}},
    {hold:true,say:[['b3','The user chose. Building it.']],f:()=>{}}];
  /* a run that ends before its goal would say why: ai is held long before these two */
  return[plan,two,...kind==='ai'?[{say:[],f:()=>{}},{say:[],f:()=>{}}]:[three,
    {say:[['b2','How long should a sign-in last?\r\n  Stopped until you answer.'],['o','Builder 2 waits for the user. Builder 3 goes on.']],f:S=>{TMR.askUser(S,at(S,'b2'),null,{kind:'ask',text:'How long should a sign-in last?',choices:['30 days','Until the browser closes'],at:Date.now()});}},
    {hold:true,say:[['b2','The user answered. Building it.\r\n  Wrote src/routes/session.ts']],f:check(2)},
    {say:[passed(2,14),reads(1,2)],f:review(2,1,'does a wrong password stay out')},
    {say:[['o','Task 2 is merged, and the check passed. Opened builder 4.'],starts(4)],leave:['r1','b2'],f:all(merged(2),build(4,'Writing the email'))},
    {say:[passed(3,17),reads(2,3)],f:all(review(3,2,'does it work with a keyboard'),check(4))},
    {say:[passed(4,19),reads(3,4),['o','Task 3 is merged, and the check passed.']],leave:['r2','b3'],f:all(merged(3),review(4,3,'can an old link be used twice'))},
    {say:[['o','Task 4 is merged, and the check passed. Opened builder 5.'],starts(5)],leave:['r3','b4'],f:all(merged(4),build(5,'Signing in as a test user'))},
    {say:[passed(5,21),reads(4,5)],f:review(5,4,'does every step have a test')},
    {say:[['o','Task 5 is merged, and the check passed on all the work together.']],leave:['r4','b5'],f:merged(5)},
    {say:[['o','The goal is met.']],f:S=>{Object.assign(S,{st:'met',put:[...S.work],sum:'The login page works, and a sign-in lasts until the browser closes. 21 tests pass.'});at(S,'o').step='finishing';}}]];};
TMR.demo=()=>__cap.steps(__cap.kind).map(s=>({...s,f:S=>{for(const [id,x] of s.say)(__cap.said[id]??=[]).push(x);const r=s.f(S);setTimeout(__cap.retell,320);return r;}}));
/* the demo's windows say "Working in the team": here it is what each one does, as the app reads it off a real agent's screen */
(()=>{const of=ckOf;ckOf=t=>{const g=of(t),d=t.tm&&__cap.doing[t.tm];if(d&&g.st==='working')g.task=d;return g;};})();
__cap.retell=()=>{if(!TT)return;for(const a of TT.agents){const t=a.t,l=__cap.said[a.id];if(!t?.term||!t.ttQuiet||!l)continue;
  if(!t.__fit){t.__fit=true;let w=0;t.term.onResize(()=>{clearTimeout(w);w=setTimeout(__cap.retell,30);});}
  t.term.write('\x1b[2J\x1b[3J\x1b[H'+l.flatMap(x=>[...x.split(/\r?\n/).flatMap(y=>__cap.fit('  '+y.replace(/^ {2}(?=\S)/,''),t.term.cols-1)),'']).join('\r\n'));}};
/* kind: ai, teams or mockups. ms: from one step to the next, a number that no other timer of the page has (what is held
   is known by it). __cap.pace changes it while the run is held */
__cap.team=async function(kind,ms,began=23*60000+8000){__cap.kind=kind;TT_DEMO_MS=ms;__cap.said={};__cap.doing={};const T=await teamStart(DEMO_ROOT,'Build a login page',{manager:'claude',builder:'claude',reviewer:'codex'},0,'npm test',null,{lim:{builders:2,reviewers:1,all:5}});
  /* a run of a real length: the clip shows its end */
  T.began=Date.now()-began;return true;};
__cap.pace=ms=>{TT_DEMO_MS=ms;};
/* the project's own mockups folder has the designs, as after a real team copied them there */
__cap.mocks=o=>{for(const [n,x] of Object.entries(o)){const k='nebula-app/mockups/Login-page/'+n+'.html';FILES[k]=ORIG[k]=x;}};
/* a mockup that is served shows the file itself, as the app does (the demo has another sample page there). The address is made up and nothing
   listens: no server runs and no phone is reached */
(()=>{const page=svDemoPage;svDemoPage=t=>{let f='';try{f=FILES['nebula-app/mockups'+decodeURIComponent(new URL(t.pv.url).pathname)];}catch{}return f?pvSrcdoc(f,false):page(t);};svFreePort=()=>8124;})();

/* the made-up run can be held between two steps (__cap.held), so a scene is set before it is filmed; go: on it goes */
(()=>{const later=window.setTimeout;window.setTimeout=(f,ms,...a)=>ms===TT_DEMO_MS&&TT?later(()=>{if(__cap.held)__cap.step=f;else f();},ms):later(f,ms,...a);
  __cap.go=()=>{const f=__cap.step;__cap.held=false;__cap.step=null;f?.();};})();

/* ---- the login page as the team built it: the picked design (designs/b-split.html) in the narrow panel, with a button that is too small.
   Only the look of the demo's page: its words and what it does stay ---- */
(()=>{const hill="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 220" preserveAspectRatio="xMidYMax slice"><circle cx="318" cy="84" r="62" fill="#ff9f7a"/><circle cx="318" cy="84" r="33" fill="#ffe2b8"/><path d="M0 130C150 60 260 80 390 135S620 175 700 110V220H0Z" fill="#3c2280"/><path d="M0 178C120 130 240 130 360 178S600 212 700 180V220H0Z" fill="#231653"/></svg>');
  const css='header{height:124px;align-items:flex-start!important;border:0!important;color:#fff;background:url("'+hill+'") center bottom/cover,linear-gradient(#5b3bb8,#e88aa0)}header b{font-size:18px}main{margin:24px auto 0!important}h1{font-size:32px!important;letter-spacing:-.025em}p{margin-bottom:18px!important}input{height:44px!important;border-color:#ddd5e4!important;border-radius:14px!important;background:#f6f3f8}.go{width:auto!important;height:30px!important;padding:0 16px;border-radius:99px!important;background:#d9482b!important;font-size:13px!important}';
  const paint=BR_DEMO.paint;BR_DEMO.paint=(el,t)=>{paint(el,t);const r=el.shadowRoot;if(!r||!r.querySelector('.go')||r.querySelector('.b-split'))return;const s=document.createElement('style');s.className='b-split';s.textContent=css;r.append(s);};})();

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
    if(a.what==='type'){e.style.cssText='outline:2px solid #5b3bb8;outline-offset:-1px';for(const c of a.text){e.value+=c;await wait(34);}e.style.cssText='';return{text:'[1] input Email\n[2] password Password\n[3] button Sign in',at:ok};}
    e.style.filter='brightness(.8)';await wait(160);
    r.querySelector('main').outerHTML='<main style="max-width:520px"><h1>Welcome back, Sam</h1><p>Your projects</p>'+[['Aurora','Deployed 2 hours ago'],['Comet','3 open tasks'],['Orbit','Draft']].map(([n,s])=>'<div style="display:flex;align-items:center;gap:14px;padding:15px 16px;margin-bottom:10px;border:1px solid #e2e2ea;border-radius:11px"><i style="width:30px;height:30px;border-radius:8px;background:#5b3bb8"></i><b style="font-weight:600">'+n+'</b><span style="margin-left:auto;color:#5b5e6d">'+s+'</span></div>').join('')+'</main>';
    r.querySelector('header').innerHTML='<b>Nebula</b><a>Projects</a><a>Sam</a>';return{text:'Page: Nebula, your projects',at:ok,name:'Sign in'};};
  let n=1e6;__cap.use=(t,tool,x)=>new Promise(res=>{const say=tmSay;tmSay=(w,s)=>{tmSay=say;w.tmHold=null;res(s);};t.tmHold={n:++n};brCall(t,'browser_'+tool,x);});})();

/* ---- a talk with Nova AI: the demo's talk, with these lines. s: state, d: seconds, w: who, c: the words ---- */
__cap.talk=l=>{NOVA_DEMO.splice(0,NOVA_DEMO.length,...l);if(!NOVA.demo)novaDemo();};
1`;
