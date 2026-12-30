/* ==================== Settings sheet ====================
   One glass sheet centered over a dimmed board (round 86 A, mockups/round86/a-grouped.html): eleven sections in four
   groups on the left, the chosen one on the right as plain rows with one short line each (the rest behind More). Built when it opens and removed when it closes, so nothing of
   it runs while it is shut. Opened from the top bar (the app) or the sidebar header and the rail (the
   demo), and with Ctrl+, (Settings) or Ctrl+/ (Keyboard shortcuts). Escape or a click on the dimmed
   board closes it. A click opens it with a spring; a key opens and closes it at once (no motion from the
   keyboard). Every change applies at once (applySettings) and is kept as before (canvas-terminal-settings,
   canvas-terminal-shell; Start as administrator in the app's settings file). */
const NOVA_REPO='https://github.com/blakazulu/nova';
const PF={el:null,scrim:null,cur:'appearance',last:'appearance',back:null,raf:0,version:null,closing:null,rec:null,msg:null,/* when the permission switches (agentFree) were last drawn or moved */freeAt:0};
/* the permission switch takes only the user's own click, once for a double click, and not one that was meant for what stood
   there before (TT_TWICE, part 3241) */
const pfFreeTakes=e=>e.isTrusted===true&&!(e.detail>1)&&Date.now()-PF.freeAt>=TT_TWICE;
const PF_IC={
 web:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.6 3.6 5.4 3.6 8.5s-1.2 5.9-3.6 8.5c-2.4-2.6-3.6-5.4-3.6-8.5S9.6 6.1 12 3.5z"/></svg>',
 gear:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
 keys:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17.5 10h.01M7.5 14h9"/></svg>',
 search:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
 type:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7V5h14v2M12 5v14M9 19h6"/></svg>',
 term:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8l4 4-4 4M12 17h7"/></svg>',
 stack:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5"/></svg>',
 shield:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6l8-3z"/></svg>',
 doc:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M9 13h6M9 17h6"/></svg>',
 info:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 11v6M12 7.5v.01"/></svg>',
 spark:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3 6.3 17.7"/></svg>',
 key:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12" r="4.4"/><path d="M12.4 12H22M18 12v4M21.2 12v2.8"/></svg>',
 nova:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c.8 5 4 8.2 9 9-5 .8-8.2 4-9 9-.8-5-4-8.2-9-9 5-.8 8.2-4 9-9Z"/></svg>',
 about:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/></svg>',
 cloud:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 19h10.2a3.9 3.9 0 0 0 .6-7.75 5.9 5.9 0 0 0-11.4-1.2A4.5 4.5 0 0 0 7 19z"/><path d="M12 16v-4.5M9.9 13.4 12 11.3l2.1 2.1"/></svg>',
 x:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
 ship:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>'};
/* g: its group in the list. k: words the search finds a section by */
const PF_SECTIONS=[
 {id:'general',name:'General',g:'Nova',ic:'gear',k:'start as administrator admin elevated uac restart notifications notify message mute needs you update updates check'},
 {id:'appearance',name:'Appearance',g:'Nova',ic:'type',k:'interface font typeface text size bigger smaller zoom sample reduce effects blur glass mica performance link flow lines dots frames cpu code font monospace'},
 {id:'keys',name:'Shortcuts',g:'Nova',ic:'keys',k:'keyboard shortcuts hotkeys keys hold ctrl tips'},
 {id:'terminal',name:'Terminals',g:'Work',ic:'term',k:'terminal history scrollback lines search find file names contents shift twice terminal index ripgrep default shell new terminal powershell cmd command prompt bash git wsl'},
 {id:'browser',name:'Browser',g:'Work',ic:'web',k:'browser web links websites sites agents allowed always cookies sign in clear browsing data history'},
 {id:'ship',name:'Pushing',g:'Work',ic:'ship',k:'ship push convention branches staging dev main master merge bump version changelog'},
 {id:'agents',name:'Agents',g:'AI',ic:'spark',k:'agents asking for permission without asking bypass permissions skip yolo auto-model mods watch codex opencode openai team together help orchestrator builder reviewer install opens first default claude code hooks cockpit install uninstall effort slider models gpt status row'},
 {id:'backup',name:'Backup',g:'AI',ic:'cloud',k:'backup back up restore save saved upload github repo private claude-config new pc other pc computer setup copy claude codex rules hooks skills memory'},
 {id:'nova',name:'Nova AI',g:'AI',ic:'nova',k:'nova voice voices assistant talk speak listen gemini personality persona humor jokes female male neutral microphone mic speaker headset audio device captions subtitles text wake word hey nova hands free background listening apply sample samples chime done finished tell do not disturb quiet hours memory remember notes profile about you folder'},
 {id:'novaapi',name:'Nova AI keys and usage',g:'AI',ic:'key',k:'nova api google ai key keys gemini free paid credential manager studio usage used today limit limits quota tokens minutes tavily web search answers internet browse'},
 {id:'about',name:'About and logs',g:'Help',ic:'about',k:'about version nova source code github link reset defaults update updates check latest detailed logs log files folder copy debug what is new changelog changes release notes history versions welcome tour'}];
/* shown without an item of their own: What's new (from About and logs) and the search's results */
const PF_MORE=[{id:'news',name:"What's new",at:'about'},{id:'find',name:'Results',at:''}];
/* the sections that moved into another one */
const PF_WAS={search:'terminal',shells:'terminal',admin:'general',logs:'about'};
const pfSections=()=>PF_SECTIONS;
/* a row's small print: one short line, and the whole story behind More */
const pfHint=(t,more)=>`<small>${t} <button class="pf-more" data-more aria-expanded="false">More</button></small><small class="long" hidden>${more}</small>`;
const pfOpts=(list,cur)=>list.map(f=>`<option value="${esc(f.id)}"${String(f.id)===String(cur)?' selected':''}>${esc(f.name)}</option>`).join('');
/* ---- the models the auto-model mod may use, and the highest effort of each (rounds 18 and 83) ----
   A choice is {models: on, efforts: {opus:'high'}, list: [{line,version}]}; efforts is null from an older mod, and then
   there are no sliders. AM.all: the choice for every session (Settings > Agents; null without the mod, then nothing is
   shown). A session's own choice is made in the gear panel (amOpen). The newer of the two counts, in the mod (its
   models.ts). AM.sl: levels moved but not saved yet, {box,e,t}. */
const AM={all:null,p:null,t:null,g:null,at:'',busy:false,sl:null};
const AM_MODELS=[['haiku','Haiku','Lookups and simple edits','#4ADE80'],['sonnet','Sonnet','Clear, well-defined tasks','#60A5FA'],['opus','Opus','Everything else, and when unsure','#D97757'],['fable','Fable','Big, open-ended work that needs judgment','#A78BFA']];
const AM_EF=[['low','Low'],['medium','Medium'],['high','High'],['xhigh','Extra high'],['max','Max']],amLv=e=>{const i=AM_EF.findIndex(x=>x[0]===e);return i<0?2:i;};
const AM_MORE='At least one stays on. A slider is the highest effort auto-model may pick for that model. Subagents never go above High. A model or effort you name yourself, as in !opus or !opus:max, runs whatever is set here, unless the conversation is too long to switch.';
const AM_FOUR=AM_MODELS.map(m=>({line:m[0],version:''}));
/* a model that came after this Nova still gets a row */
const amModel=l=>AM_MODELS.find(m=>m[0]===l)||[l,l[0].toUpperCase()+l.slice(1),'New, no guidance yet','#98989D'];
const amKnown=(l,list=AM_FOUR)=>Array.isArray(l)?list.map(m=>m.line).filter(m=>l.includes(m)):[];
/* what the mod or Rust says, checked: names and versions go into the page's HTML */
function amChoice(v){
  const seen=new Set(),list=(Array.isArray(v?.list)?v.list:[]).filter(m=>typeof m?.line==='string'&&/^[a-z][a-z0-9-]{0,23}$/.test(m.line)&&!seen.has(m.line)&&seen.add(m.line)).slice(0,12).map(m=>({line:m.line,version:/^[\d.]{1,12}$/.test(m.version)?m.version:''})),l=list.length?list:AM_FOUR,e=v?.efforts;
  return {models:amKnown(v?.models,l),efforts:e&&typeof e==='object'?Object.fromEntries(l.map(m=>[m.line,AM_EF[amLv(e[m.line])][0]])):null,list:l};
}
/* who does the work of a model that is off: the next stronger one that is on, else the strongest; a new one only when
   nothing else is on (as the mod's fit) */
function amFor(m,on){const n=AM_MODELS.map(x=>x[0]),i=n.indexOf(n.includes(m)?m:'opus'),k=n.filter(x=>on.includes(x)),to=k.find(x=>n.indexOf(x)>=i)||k.at(-1)||on[0];return to?amModel(to)[1]:'';}
const amAbout=(m,on)=>on.includes(m[0])?m[2]:!AM_MODELS.includes(m)?m[2]:'Off. '+amFor(m[0],on)+' does this work';
const amToggle=(on,m,list)=>{const l=on.includes(m)?on.filter(x=>x!==m):[...on,m];return l.length?amKnown(l,list):on;};
const amRows=c=>c.list.map(({line,version})=>{const m=amModel(line),on=c.models.includes(line);return `<div class="am-m" style="--c:${m[3]}"><i></i><b>${m[1]}${version?` <span>${version}</span>`:''}</b><small>${amAbout(m,c.models)}</small><span class="sp" aria-hidden="true"></span><button class="switch" role="switch" data-am-m="${line}" aria-label="${m[1]}" aria-checked="${on}"></button>${c.efforts?`<div class="am-e"><input type="range" min="0" max="4" step="1" data-am-e="${line}" aria-label="Highest effort for ${m[1]}"><output></output></div>`:''}</div>`;}).join('');
const amKey=c=>c.list.map(m=>m.line+m.version).join()+!!c.efforts;
/* the switches and sliders follow `c` in place, so they keep their motion; `wait` is the one that was changed. A level
   being moved stays where the hand put it */
function amPaint(box,c,wait,off){
  if(!box||!c)return;
  const k=amKey(c),on=c.models,ef=c.efforts&&{...c.efforts,...(AM.sl?.box===box?AM.sl.e:{})},at=document.activeElement;
  if(box._k!==k){box._k=k;box.innerHTML=amRows(c);}
  if(off&&at?.dataset?.amE&&box.contains(at))box._f=at.dataset.amE;
  for(const b of box.querySelectorAll('[data-am-m]')){const m=amModel(b.dataset.amM),is=on.includes(m[0]),last=is&&on.length===1,row=b.parentElement,s=row.querySelector('small'),txt=amAbout(m,on);
    b.setAttribute('aria-checked',String(is));b.disabled=!!off||last;b.dataset.tip=last?'At least one model stays on':'';
    row.classList.toggle('pend',wait===m[0]);b.setAttribute('aria-busy',String(wait===m[0]));if(s.textContent!==txt)s.textContent=txt;
    const r=row.querySelector('[data-am-e]');if(!r)continue;const v=amLv(ef[m[0]]);
    row.classList.toggle('off',!is);r.disabled=!!off||!is;if(+r.value!==v)r.value=v;r.style.setProperty('--p',v/4);r.setAttribute('aria-valuetext',AM_EF[v][1]);r.nextElementSibling.textContent=AM_EF[v][1];}
  /* a control loses the focus while it is disabled: it gets it back, unless the focus went elsewhere */
  if(!off&&box._f){const r=box.querySelector(`[data-am-e="${box._f}"]`);box._f='';const a=document.activeElement;if(r&&!r.disabled&&(!a||a===document.body||a===r))r.focus({preventScroll:true});}
}
/* the sliders of one box: `cur` is the choice now, `save(choice,line)` sends it. Moving only draws; it is saved 400 ms
   after the last move, and never under a finger that is still down */
function amSliders(box,cur,save){
  const send=()=>{const s=AM.sl;if(s?.box!==box)return;clearTimeout(s.t);AM.sl=null;const c=cur();if(!c?.efforts)return;
    const l=Object.keys(s.e).filter(m=>s.e[m]!==c.efforts[m]);if(l.length)save({...c,efforts:{...c.efforts,...s.e}},l.at(-1));};
  const wait=()=>{if(AM.sl?.box!==box)return;clearTimeout(AM.sl.t);AM.sl.t=setTimeout(send,400);};
  box.addEventListener('input',e=>{const m=e.target.dataset.amE,c=cur();if(!m||!c)return;e.stopPropagation();
    if(AM.sl&&AM.sl.box!==box)AM.sl.send();AM.sl??={box,e:{},t:0,send};clearTimeout(AM.sl.t);AM.sl.e[m]=AM_EF[+e.target.value][0];amPaint(box,c,'',false);});
  box.addEventListener('change',e=>{if(e.target.dataset.amE){e.stopPropagation();wait();}});
  box.addEventListener('pointerdown',e=>{if(e.target.dataset.amE&&AM.sl?.box===box)clearTimeout(AM.sl.t);});
  for(const n of ['pointerup','pointercancel'])box.addEventListener(n,wait);
}
/* the levels moved but not saved yet go along with a switch that is clicked */
function amWith(c,box){const s=AM.sl;if(s?.box!==box||!c.efforts)return c;clearTimeout(s.t);AM.sl=null;return {...c,efforts:{...c.efforts,...s.e}};}
const amAllBox=()=>PF.el?.querySelector('[data-am=all]');
async function amRead(){
  if(IN_TAURI&&!AM.busy)try{const l=await desktop.nova.autoModels(),was=!!AM.all;if(!AM.busy)AM.all=l?amChoice(l):null;
    if(was!==!!AM.all&&PF.el&&PF.cur==='agents'){const y=PF.el.querySelector('.pf-body').scrollTop;pfShow('agents',false);PF.el.querySelector('.pf-body').scrollTop=y;return;}}
    catch(e){log.warn('agents','auto models could not be read',{reason:e?.message??String(e)});}
  const box=amAllBox();if(box&&!box._s){box._s=true;amSliders(box,()=>AM.all,amSetAll);}
  amPaint(box,AM.all,'',AM.busy);
}
/* a change in Settings: for every session. Saved at once; each session takes it up within seconds */
async function amSetAll(next,m){
  const was=AM.all;if(!was||AM.busy)return;
  AM.busy=true;AM.all=next;amPaint(amAllBox(),next,m,true);
  try{if(IN_TAURI)AM.all=amChoice(await desktop.nova.setAutoModels(next.models,next.efforts||{}));else amDemoAll(next);log.info('agents','auto models saved',{models:next.models.length});}
  catch(e){AM.all=was;log.warn('agents','auto models not saved',{reason:e?.message??String(e)});toast('Could not save the models: '+(e?.message||e),5000);}
  AM.busy=false;amPaint(amAllBox(),AM.all,'',false);
}
function amAllClick(m){
  if(!AM.all||AM.busy)return;const c=amWith(AM.all,amAllBox()),models=amToggle(c.models,m,c.list);
  if(models!==c.models||c!==AM.all)amSetAll({...c,models},m);
}
const pfSwitch=(k,label,on,dis)=>`<button class="switch" role="switch" data-sw="${k}" aria-label="${esc(label)}" aria-checked="${!!on}"${dis?' disabled':''}></button>`;
function pfVersion(){
  if(!IN_TAURI)return 'Demo with sample files';
  if(PF.version)return 'Version '+PF.version;
  window.__TAURI__.app.getVersion().then(v=>{PF.version=v;const o=PF.el?.querySelector('[data-out=version]');if(o)o.textContent='Version '+v;}).catch(()=>{});
  return 'Version';
}
/* a choice of two or three, all in view: data-seg is the SET key */
const pfSeg=(k,l,name)=>`<span class="pf-seg" role="group" aria-label="${name}">${l.map(([v,n])=>`<button data-seg="${k}" data-v="${v}" aria-pressed="${SET[k]===v}">${n}</button>`).join('')}</span>`;
const pfSize=(k,name,hint)=>`<div class="pf-row"><div class="lb">${name}<small>${hint}</small></div><div class="pf-range"><input type="range" min="11" max="24" step="1" value="${SET[k]}" data-set="${k}" aria-label="${name}"><output data-out="${k}">${SET[k]}px</output></div></div>`;
const PF_ROW={
 /* Settings > Backup (part 082): the page draws itself */
 abPage:()=>'<div class="ab" data-ab-box><div role="alert" data-ab-err></div><div data-ab-in></div></div><div class="ab-say" role="status" data-ab-say></div>',
 mode:()=>`<div class="pf-row"><div class="lb">Mode<small>Match Windows follows the light or dark setting of this PC</small></div>${pfSeg('mode',LOOK_OPTS.mode,'Mode')}</div>`,
 look:()=>`<div class="pf-row"><div class="lb">Style<small>Glass has soft colors behind it. Quiet and flat is plain</small></div>${pfSeg('look',LOOK_OPTS.look,'Style')}</div>`,
 term:()=>`<div class="pf-row"><div class="lb">Terminals${pfHint('Claude, Codex and OpenCode windows too','A program that is already running may keep its old colors until you start it again.')}</div>${pfSeg('term',LOOK_OPTS.term,'Terminals')}</div>`,
 ui:()=>`<div class="pf-row"><div class="lb">Interface font</div><select data-set="ui" aria-label="Interface font">${pfOpts(UI_FONTS,SET.ui)}</select></div>`,
 size:()=>pfSize('size','Nova text size','Everything but the text inside terminals'),
 tsize:()=>pfSize('tsize','Terminal text size','Agent windows too. From a terminal, Ctrl+=, Ctrl+- and Ctrl with the wheel change it'),
 sample:()=>`<div class="pf-sample"><span>Nova keeps your terminals in view.</span><span class="code">PS ~/nebula-app&gt; git status</span></div>`,
 keytips:()=>`<div class="pf-row"><div class="lb">Hold Ctrl to show shortcut keys<small>Each button shows its key while you hold Ctrl</small></div>${pfSwitch('keytips','Hold Ctrl to show shortcut keys',!KT.off)}</div>`,
 lite:()=>`<div class="pf-row"><div class="lb">Reduce effects<small>Turns off the glass blur${IN_TAURI?' and Mica':''}. Animations stay the same</small></div>${pfSwitch('lite','Reduce effects',SET.lite)}</div>`,
 flow:()=>`<div class="pf-row"><div class="lb">Link flow${pfHint('The moving dots between linked windows','Fewer frames use far less CPU while Nova sits idle.')}</div><select data-set="flow" aria-label="Link flow">${pfOpts(FLOW_OPTS,SET.flow)}</select></div>`,
 code:()=>`<div class="pf-row"><div class="lb">Code font<small>Terminals, the editor and diffs</small></div><select data-set="code" aria-label="Code font">${pfOpts(CODE_FONTS,SET.code)}</select></div>`,
 history:()=>`<div class="pf-row"><div class="lb">Terminal history<small>Lines you can scroll back to</small></div><select data-set="history" aria-label="Terminal history">${pfOpts(HISTORY_OPTS.map(n=>({id:n,name:n.toLocaleString('en-US')+' lines'})),SET.history)}</select></div>`,
 shells:()=>{const def=defaultShell().id;
  return `<div class="pf-shells">${SHELLS.map(sh=>`<div class="pf-shell" style="--c:${shellColor(sh)}"><span class="g">${esc(sh.g)}</span><span class="nm">${esc(sh.name)}</span>${sh.file?`<span class="pt" data-tip="${esc(sh.file)}">${esc(sh.file)}</span>`:''}<button class="def${sh.id===def?' on':''}" data-shell="${esc(sh.id)}" aria-pressed="${sh.id===def}" aria-label="Make ${esc(sh.name)} the default shell">${sh.id===def?'Default':'Set default'}</button></div>`).join('')}</div>`;},
 shellsFind:()=>`<div class="pf-row"><div class="lb">Look for shells again<small data-out="shellNote"${shellLost()?' class="warn"':''}>${esc(shellNote())}</small></div><button class="mini" data-act="shells-detect">Detect again</button></div>`,
 startAdmin:()=>`<div class="pf-row top"><div class="lb">Start as administrator<small data-out="adminNote">${esc(adminNote())}</small><button class="mini pri restart" data-act="restart"${adminMismatch()?'':' hidden'}>Restart now</button></div>${pfSwitch('startAdmin','Start Nova as administrator',ADMIN.start)}</div>`,
 shiftSearch:()=>`<div class="pf-row"><div class="lb">Shift twice works inside a terminal or editor${pfHint('Opens the file search there too','While off, in a terminal, the editor or a text field, Shift goes to them and the file search stays closed.')}</div>${pfSwitch('shiftSearch','Shift twice works inside a terminal or editor',SET.shiftSearch)}</div>`,
 index:()=>`<div class="pf-row"><div class="lb">Index<small data-out="index">${esc(spIndexText())}</small></div></div>`,
 dlog:()=>`<div class="pf-row"><div class="lb">Detailed logs${pfHint('For finding a problem','Adds step-by-step lines to the log. Never terminal output, file contents or anything you type.')}</div>${pfSwitch('detailedLogs','Detailed logs',SET.detailedLogs)}</div>`,
 logs:()=>log.tauri?`<div class="pf-row"><div class="lb">Log files<small>One file per day, the last 14 days</small></div><button class="mini" data-act="logs">Open logs folder</button></div>`
  :`<div class="pf-row"><div class="lb">Log<small>The last 500 lines, kept while Nova is open</small></div><button class="mini" data-act="copylog">Copy log</button></div>`,
 about:()=>`<div class="pf-about"><img src="${drawIcon()}" alt=""><div><b>Nova</b><small data-out="version">${esc(pfVersion())}</small><small>Terminals, files and Claude on one board</small>${IN_TAURI?'<small data-out="wake-credit">Hey Nova listens with models from openWakeWord. The hey_nova.onnx model is CC BY-NC-SA 4.0 (non-commercial).</small>':''}</div></div>`,
 updateStart:()=>`<div class="pf-row"><div class="lb">Check for updates when Nova starts${pfHint('Downloads only after you click','Nova asks GitHub once at start. It downloads only after you click.')}</div>${pfSwitch('updateStart','Check for updates when Nova starts',UPS.on)}</div>`,
 news:()=>'<div data-out="news">Loading...</div>',
 newsRow:()=>`<div class="pf-row"><div class="lb">What's new<small>The changes in every version</small></div><button class="mini" data-sec="news" aria-label="Show what's new">Show</button></div>`,
 updateNow:()=>`<div class="pf-row"><div class="lb">Updates<small data-out="updMsg">${esc(UPS.msg)}</small></div><button class="mini" data-act="updatenow">Check now</button></div>`,
 aboutUrl:()=>`<div class="pf-row"><div class="lb">Source code<small class="url">${NOVA_REPO.replace(/^https:\/\//,'')}</small></div>${IN_TAURI?'<button class="mini" data-act="openrepo">Open</button>':`<a class="mini" href="${NOVA_REPO}" target="_blank" rel="noopener">Open</a>`}</div>`,
 tour:()=>`<div class="pf-row"><div class="lb">Welcome tour<small>A short walk through Nova</small></div><button class="mini" data-act="tour">Show</button></div>`,
 reset:()=>`<div class="pf-row"><div class="lb">Reset to defaults<small>Look, fonts, text size, history, effects and logs</small></div><button class="mini" data-act="reset">Reset</button></div>`,
 /* Agents: notifications, and Claude Code hooks (the Nova app; only on a click, after showing what changes) */
 notify:()=>`<div class="pf-row"><div class="lb">Notifications${pfHint('When an agent finishes, fails or needs you and Nova is out of sight',"Also when a watch's output changes, or one of Nova AI's timers or reminders comes due, while Nova is in the background or its window is out of sight. The bell on a Claude window mutes that window.")}</div>${pfSwitch('notify','Notifications',SET.notify!==false)}</div>`,
 notifyText:()=>`<div class="pf-row"><div class="lb">Show the message in notifications${pfHint('Adds the question itself, not only the project name',"Off: a notification says only the project and what happened (\"alpha needs you\"). On: it also shows the question or the last line from that Claude's screen (for a watch, its new output), which Windows may keep in its notification list.")}</div>${pfSwitch('notifyText','Show the message in notifications',SET.notifyText)}</div>`,
 /* only with the auto-model mod (AM.all): the choice for every session */
 autoModels:()=>`<div data-am="all">${AM.all?amRows(AM.all):''}</div><p class="am-n">For every Claude session. The gear in a Claude window changes only that one. <button class="pf-more" data-more aria-expanded="false">More</button></p><p class="am-n long" hidden>This applies right away, to subagents too, and also to a session that has its own choice. ${AM_MORE}</p>`,
 /* found: in the search's results, which are drawn on every key, so nothing is started to look for the agents */
 ais:found=>{if(!found)aiLook(true);return `<div class="ai-list" data-ai-list>${aiRows(true)}</div>`+(found?PF_ROW.freeNote():'');},
 claudeRow:()=>`<div class="pf-row"><div class="lb">Claude status in Nova${pfHint('Model, context and what is running, under each Claude window',"It takes the place of Claude Code's status line, and your limits are at the top of Nova. Your own status line command still runs, unseen, in case it does more than draw. Claude Code outside Nova, and its settings, stay as they are. Applies to new Claude windows.")}</div>${pfSwitch('claudeRow','Claude status in Nova',SET.claudeRow!==false)}</div>`,
 hooks:()=>IN_TAURI?`<div class="pf-row top"><div class="lb">Claude Code hooks${pfHint('Claude tells Nova the moment it needs you',"Claude Code tells Nova when it starts, waits and stops (a small file per window, never your prompts). The hooks also say which subagents and background commands run, and tell each Claude in a Nova window to save HTML mockups in the project's mockups folder, where Nova shows them. Install adds six entries to Claude Code's settings.json, after a backup (kept with Nova's own data); nothing else changes. Applies to new Claude sessions.")}<small data-out="hooks">Checking…</small></div><button class="mini" data-act="hooks-install" hidden>Install…</button><button class="mini" data-act="hooks-uninstall" hidden>Uninstall</button></div>`
  :`<div class="pf-row top"><div class="lb">Claude Code hooks<small>In the Nova desktop app, Claude Code hooks can tell Nova when an agent waits. Here Nova reads each Claude window's screen.</small></div></div>`,
 /* only with more than one agent on (part 136) */
 agentHelp:()=>`<div class="pf-row"><div class="lb">Agents can ask each other for help${pfHint('Tell one agent to get help from another, and Nova opens it','Nova asks you before a second agent starts. Each agent window Nova opens gets a small tool for this; the settings of the agents themselves do not change. Applies to new windows.')}</div>${pfSwitch('agentHelp','Agents can ask each other for help',SET.agentHelp!==false)}</div>`,
 /* under the agents and their permission switches (aiRows, agFree, part 135) */
 freeNote:()=>`<p class="am-n">A permission switch counts for the windows you open from now on. <button class="pf-more" data-more aria-expanded="false">More</button></p><p class="am-n long" hidden>With it on, a command could reach anything on this PC. A team does not follow these switches: it has its own, in the window that starts it.</p>`,
 /* the inner browser (parts 326 and 327) */
 webIn:()=>`<div class="pf-row"><div class="lb">Open web links in Nova<small>Off: they open in your own browser</small></div>${pfSwitch('webIn','Open web links in Nova',SET.webIn)}</div>`,
 agentWeb:()=>`<div class="pf-row"><div class="lb">Agents can use the browser${pfHint('They ask you first for each site, except in a team that works without asking','This is for Claude, Codex and OpenCode. A team with "Work without asking me for permission" on opens websites without a question. Agents open pages, read them, click and type, in a tab of their own beside their window. You can take over at any time. Applies to new windows.')}</div>${pfSwitch('agentWeb','Agents can use the browser',SET.agentWeb!==false)}</div>`,
 webSites:()=>BR.ok.length?BR.ok.map((s,i)=>`<div class="pf-row"><div class="lb">${esc(s.replace(/^https?:\/\//,''))}<small>Agents use it without asking</small></div><button class="mini" data-act="web-forget" data-i="${i}" aria-label="Ask again on ${esc(s)}">Ask again</button></div>`).join(''):'<div class="pf-row"><div class="lb"><small>None. Choose Always on this site when an agent asks</small></div></div>',
 webClear:()=>`<div class="pf-row"><div class="lb">Browsing data<small>Sign-ins, saved passwords and Recent. Your own browser shares nothing with it</small></div><button class="mini" data-act="web-clear">Clear...</button></div>`,
 codexHooks:()=>`<div class="pf-row top"><div class="lb">Codex live status${pfHint('Nova knows when Codex works, finishes or needs you','Adds Nova to the hooks.json of Codex, next to your own hooks, after a backup. In a team, one of them also stops Codex agents from running the Git commands that belong to Nova, such as a commit or a push. Codex asks you once to trust them. New Codex windows use them.')}<small data-out="codexhooks">Looking...</small></div><button class="mini" data-act="codex-hooks" hidden></button></div>`,
 codexAuto:()=>`<div class="pf-row"><div class="lb">Auto-model${pfHint('Nova picks a model and effort for each message','In Codex windows Nova opens, also after a restart. A quick question to Luna picks for each new task, which uses a little of your Codex limit and adds a few seconds. A follow-up keeps the model it has. A model you choose with /model stays for that conversation. It uses a part of Codex that OpenAI still calls experimental; if it does not work, Codex opens as usual. Codex also chooses a model for the helper agents it starts, within what is on below; the first new window asks you once to trust that. Team windows keep the model below. Applies to new Codex windows.')}</div>${pfSwitch('codexAuto','Auto-model for Codex',SET.codexAuto)}</div>`,
 codexModels:()=>`<div data-cxm-box></div><p class="am-n"><span data-cxm-n>One model is on at a time: Codex starts with it. Each keeps its own effort. </span><button class="pf-more" data-more aria-expanded="false">More</button></p><p class="am-n long" hidden>Saved in Codex's own settings (config.toml), so it also counts outside Nova. Nothing else in that file changes, and Nova keeps a copy from before. An open session keeps its model; type /model in it to change it. With auto-model on, what you set here changes only what Nova may pick.</p>`,
 /* auto-model and the watch mod (the app; only on a click) */
 mods:()=>`<div class="pf-row top"><div class="lb">Auto-model${pfHint('Picks the right Claude model and effort for each task','Installs two small Claude Code mods, auto-model and watch, in the mods folder of Claude Code and adds them to its settings after a backup. They work in every Claude session, also outside Nova. A quick call to Haiku picks the model for each new task. Watch tells Nova what runs under a Claude window. New Claude windows use them.')}<small data-out="mods">Looking...</small></div><button class="mini" data-act="mods-install" hidden>Install</button><button class="mini" data-act="mods-remove" hidden>Remove</button></div>`,
 conv:()=>`<div class="ck-conv"><div class="ck-conv-row h"><span>Project folder</span><span>Branches, in order</span><span>Before the push</span><span data-tip="For a project whose pre-push hook stops the first push by design">Push twice</span><span></span></div>${SHIPCONV.map((r,i)=>`<div class="ck-conv-row"><input data-conv="${i}" data-f="p" value="${esc(r.p||'')}" aria-label="Project folder" spellcheck="false"><input data-conv="${i}" data-f="br" value="${esc(r.br||'')}" placeholder="main" aria-label="Branches" spellcheck="false"><input data-conv="${i}" data-f="before" value="${esc(r.before||'')}" placeholder="nothing" aria-label="Command before the push" spellcheck="false"><label><input type="checkbox" data-conv="${i}" data-f="twice"${r.twice?' checked':''}> twice</label><button class="rm" data-act="conv-rm" data-i="${i}" data-tip="Remove" aria-label="Remove ${esc(r.p||'this row')}">×</button></div>`).join('')}</div>`,
 convBtns:()=>`<div class="pf-row"><div class="lb">Other projects<small>Push the branch they are on</small></div><button class="mini" data-act="conv-add">Add project</button><button class="mini" data-act="conv-reset">Reset</button></div>`,
 /* Nova AI (see "Settings > Nova AI" below): the whole page, round 44 A (the state strip, the try-out row, Voice and Personality, the folded groups) */
 novaPage:()=>novaPageHTML(),
 /* Nova AI API (round 69 E, part 105): the Google AI keys, Web answers and Today's Gemini use as plain titled cards */
 novaApi:()=>novaApiHTML()};
/* the hooks row: installed or not, from Claude Code's settings.json */
async function pfHooks(){
  if(!IN_TAURI||!PF.el)return;const out=PF.el.querySelector('[data-out=hooks]');if(!out)return;
  try{const p=await desktop.nova.hooksPlan();if(!PF.el)return;
    out.textContent=p.other?'Installed for another Nova program ('+p.other.replace(/\s+--agent-hook$/,'')+'). Install points them at this one. '+p.path:(p.installed?'Installed':p.partial?'Partly installed':'Not installed')+' in '+p.path;
    PF.el.querySelector('[data-act=hooks-install]').hidden=p.installed;PF.el.querySelector('[data-act=hooks-uninstall]').hidden=!p.installed&&!p.partial;}
  catch(e){out.textContent='Cannot read Claude Code settings: '+(e.message||e);}
}
async function pfMods(l){
  if(!IN_TAURI||!PF.el)return;const q=s=>PF.el?.querySelector(s);if(!q('[data-out=mods]'))return;
  try{l=l||await desktop.nova.modsLook();}catch(e){const o=q('[data-out=mods]');if(o)o.textContent='Cannot read Claude Code settings: '+(e.message||e);return;}
  const o=q('[data-out=mods]');if(!o)return;const n=s=>l.filter(m=>m.state===s).length;
  o.textContent=n('own')===l.length?'You have your own copies. Nova leaves them alone':n('off')?(n('on')||n('own')?'Partly installed':'Not installed'):'Installed'+(n('own')?', next to your own copy':'');
  q('[data-act=mods-install]').hidden=!n('off');q('[data-act=mods-remove]').hidden=!n('on');
}
async function pfCodex(on){
  if(!IN_TAURI||!PF.el?.querySelector('[data-out=codexhooks]'))return;let bad='';
  try{on=on??await desktop.nova.codexHooksLook();}catch(e){bad='Cannot read the hooks of Codex: '+(e.message||e);}
  const o=PF.el?.querySelector('[data-out=codexhooks]'),b=PF.el?.querySelector('[data-act=codex-hooks]');if(!o)return;
  o.textContent=bad||(on?'Installed':'Not installed');b.hidden=!!bad;b.textContent=on?'Remove':'Install';b.dataset.on=on?'1':'';
}
async function codexHooksDo(on){
  try{pfCodex(await desktop.nova.codexHooksSet(on));toast(on?'Installed. The next Codex window asks you once to trust it':'Removed from Codex',5000);}
  catch(e){toast('Could not change the hooks of Codex: '+(e.message||e),6000);}
}
async function modsDo(on){
  if(!on&&await askChoice('Remove auto-model?','Nova backs up Claude Code\'s settings.json, then takes out only the mods it installed. Files you changed stay.',[['cancel','Cancel'],['remove','Remove',true]])!=='remove')return;
  try{pfMods(await(on?desktop.nova.modsInstall():desktop.nova.modsRemove()));toast(on?'Auto-model installed. New Claude windows use it':'Auto-model removed. Open Claude windows keep it until they close',5000);}
  catch(e){toast((on?'Could not install auto-model: ':'Could not remove auto-model: ')+(e.message||e),6000);}
}
async function hooksInstall(){
  let p;try{p=await desktop.nova.hooksPlan();}catch(e){toast('Cannot read Claude Code settings: '+(e.message||e),5000);return;}
  const r=await askChoice('Install Nova hooks?',(p.exists?'Nova backs up '+p.path+' first, then adds these entries to it. Nothing is removed.':'Nova creates '+p.path+' with these entries.'),[['cancel','Cancel'],['install','Install',true]],surface,null,p.adds);
  if(r!=='install')return;
  try{const d=await desktop.nova.hooksInstall();log.info('agents','hooks installed',{backup:!!d.backup});toast('Hooks installed'+(d.backup?'. Backup: '+baseName(d.backup):''),5000);}
  catch(e){log.warn('agents','hooks install failed',{reason:e.message||String(e)});toast('Could not install the hooks: '+(e.message||e),6000);}
}
async function hooksUninstall(){
  const r=await askChoice('Remove Nova hooks?','Nova backs up Claude Code\'s settings.json, then removes only its own entries.',[['cancel','Cancel'],['remove','Remove',true]]);
  if(r!=='remove')return;
  try{const d=await desktop.nova.hooksUninstall();log.info('agents','hooks removed',{backup:!!d.backup});toast('Hooks removed'+(d.backup?'. Backup: '+baseName(d.backup):''),5000);}
  catch(e){toast('Could not remove the hooks: '+(e.message||e),6000);}
}
/* Settings > Agents: an agent's own settings show only while it is on. Auto-model and its models are Claude Code's */
function pfAgentGroups(){
  const on=id=>AIC.on.includes(id);
  /* a third item: the section folds (part 081), and these are the titled groups in it */
  return [...(on('claude')?[['Claude Code',['claudeRow','hooks',...(IN_TAURI?['mods']:[])],{id:'claude',more:AM.all?[[AM.all.efforts?'Highest effort for each Claude model':'Claude models auto-model may use',['autoModels']]]:[]}]]:[]),
    ...(on('codex')?[['Codex',IN_TAURI?['codexHooks']:[],{id:'codex',more:[['Models and effort',['codexAuto','codexModels']]]}]]:[]),...(AIC.on.length>1?[['Working together',['agentHelp']]]:[])];}
const pfGroupHTML=([t,rows,f])=>f?pfFoldHTML(f.id,t,(rows.length?pfGroupHTML(['',rows]):'')+f.more.map(pfGroupHTML).join('')):(t?`<div class="pf-card-t">${t}</div>`:'')+`<div class="pf-card">${rows.map(r=>PF_ROW[r]()).join('')}</div>`;
/* an agent was turned on or off while its page shows: only what is under the list changes, so the switch keeps the focus */
function pfAgents(){
  const card=PF.cur==='agents'&&PF.el?.querySelector('[data-ai-list]')?.closest('.pf-card');if(!card)return;
  while(card.nextSibling)card.nextSibling.remove();
  card.insertAdjacentHTML('afterend',pfAgentGroups().map(pfGroupHTML).join(''));pfHooks();pfMods();pfCodex();amRead();cxmRead();}
const convSave=()=>store.set(SHIP_KEY,SHIPCONV);
function pfGroups(id){
  return {general:[...(IN_TAURI?[['Start',['startAdmin','updateStart']]]:[]),['Notifications',['notify','notifyText']]],
    appearance:[['Look',['mode','look','term']],['Text',['ui','code','size','tsize','sample']],['Effects',['lite','flow']]],
    terminal:[['',['history']],[REAL?'Shells on this computer':'Shells',REAL?['shells','shellsFind']:['shells']],['Search',['shiftSearch','index']]],
    news:[['',['news']]],
    browser:[['',['webIn','agentWeb']],['Sites agents may always use',['webSites']],['Privacy',['webClear']]],
    agents:[['Your agents',['ais','freeNote']],...pfAgentGroups()],
    backup:[[null,['abPage']]],ship:[['Rules for each project',['conv','convBtns']]],nova:[[null,['novaPage']]],novaapi:[[null,['novaApi']]],
    about:[['',['about']],['Nova',[...(IN_TAURI?['updateNow','newsRow']:[]),'tour','aboutUrl']],['Logs',['logs','dlog']],['Reset',['reset']]]}[id];
}
/* the sheet is at least 1024 x 768 (less only when the window is smaller) and grows from a corner grip; it stays centered, so a drag changes each side by half. Kept in canvas-terminal-prefs-size */
const PF_SIZE='canvas-terminal-prefs-size';
function pfGrip(el,grip){
  grip.addEventListener('pointerdown',e=>{
    if(e.button)return;e.preventDefault();grip.setPointerCapture(e.pointerId);
    const r=el.getBoundingClientRect(),x0=e.clientX,y0=e.clientY,w0=r.width,h0=r.height;let raf=0,w=w0,h=h0;
    const move=ev=>{w=Math.max(1024,Math.min(innerWidth-40,w0+2*(ev.clientX-x0)));h=Math.max(768,Math.min(innerHeight-60,h0+2*(ev.clientY-y0)));
      if(!raf)raf=requestAnimationFrame(()=>{raf=0;el.style.setProperty('--pfw',w+'px');el.style.setProperty('--pfh',h+'px');});};
    const up=()=>{grip.removeEventListener('pointermove',move);grip.removeEventListener('pointerup',up);grip.removeEventListener('pointercancel',up);
      cancelAnimationFrame(raf);el.style.setProperty('--pfw',w+'px');el.style.setProperty('--pfh',h+'px');store.set(PF_SIZE,{w:Math.round(w),h:Math.round(h)});};
    grip.addEventListener('pointermove',move);grip.addEventListener('pointerup',up);grip.addEventListener('pointercancel',up);});
}
/* every control of the open sheet follows the settings (a key such as Ctrl+= changes them too) */
function pfSync(){
  const el=PF.el;if(!el)return;
  for(const c of el.querySelectorAll('[data-set]')){const v=String(SET[c.dataset.set]);if(c.value!==v)c.value=v;}
  for(const o of el.querySelectorAll('[data-out=size],[data-out=tsize]'))o.textContent=SET[o.dataset.out]+'px';
  for(const b of el.querySelectorAll('[data-seg]'))b.setAttribute('aria-pressed',String(SET[b.dataset.seg]===b.dataset.v));
  const on={lite:!!SET.lite,detailedLogs:!!SET.detailedLogs,shiftSearch:!!SET.shiftSearch,notify:SET.notify!==false,notifyText:!!SET.notifyText,claudeRow:SET.claudeRow!==false,codexAuto:!!SET.codexAuto,agentHelp:SET.agentHelp!==false,agentWeb:SET.agentWeb!==false,webIn:!!SET.webIn,nova:SET.nova!==false,startAdmin:ADMIN.start,updateStart:UPS.on,keytips:!KT.off};
  for(const b of el.querySelectorAll('[data-sw]'))if(Object.hasOwn(on,b.dataset.sw))b.setAttribute('aria-checked',String(!!on[b.dataset.sw]));
  aiFreeSync();
  /* Nova AI's page: its switches show the draft, which follows what changed outside where the user did not touch it */
  novaPaint();novaNavDot();abNavDot();
  for(const n of el.querySelectorAll('[data-out=adminNote]'))n.textContent=adminNote();
  for(const b of el.querySelectorAll('[data-act=restart]'))b.hidden=!adminMismatch();
  const def=defaultShell().id;
  for(const b of el.querySelectorAll('[data-shell]')){const d=b.dataset.shell===def;b.classList.toggle('on',d);b.textContent=d?'Default':'Set default';b.setAttribute('aria-pressed',String(d));}
}
/* ---- the search over all sections: the rows that match, under their section's name, and they work right there; the best
   match first. Every word counts, in any order, and may be in the row, in PF_WORDS or in the title over the row. What works
   only on its own page (Nova AI's, the shortcuts, the push rules, the models) gives a row that opens it at its place */
const PF_FIND_OUT=['freeNote','sample','about','conv','convBtns','autoModels','codexAuto','codexModels','news','novaPage','novaApi','abPage'];
/* other words for a row */
const PF_WORDS={
 mode:'theme dark mode light mode night colors',look:'theme colors',term:'theme colors',ui:'typeface',size:'font zoom bigger smaller',tsize:'font zoom bigger smaller',lite:'performance transparency',flow:'lines fps performance',code:'monospace typeface',
 history:'scrollback buffer',shells:'default shell new terminal powershell cmd command prompt bash git wsl',shellsFind:'detect',shiftSearch:'search find file names',index:'search files ripgrep',
 startAdmin:'admin elevated uac',notify:'notify message mute alerts',updateStart:'version latest',updateNow:'version latest check for updates',newsRow:'changelog release notes history versions',dlog:'debug',logs:'debug folder',aboutUrl:'github repo',
 webIn:'browser websites urls',agentWeb:'web websites',webSites:'websites allowed',webClear:'cookies clear history passwords',
 ais:'agents permissions skip dangerously install default',claudeRow:'statusline',hooks:'cockpit',codexHooks:'hooks install',mods:'models install',agentHelp:'team together'};
/* the settings on a page of their own: name, other words, and the place that Open goes to (pfPlace) */
const pfPlaces=id=>({
 agents:[...(AIC.on.includes('claude')&&AM.all?[['Claude models and effort','auto-model haiku sonnet opus fable slider highest','claude']]:[]),
  ...(AIC.on.includes('codex')?[['Codex models and effort','auto-model gpt openai slider highest','codex']]:[])],
 nova:[['Voice','voices female male neutral sound speak',''],['Personality and humor','persona jokes style character',''],[NWK_LABEL,'wake word hands free background listening','listen'],
  ['Microphone','mic headset audio device input','listen'],['Speaker','headset audio sound device output','listen'],['Show Nova AI on the board','hide','board'],['Show what you and Nova AI say','captions subtitles text','board'],
  ['Tell me when it is done','alerts notify finished failed needs you timers reminders speak','tell'],['Chime','sound alerts','tell'],['Do not disturb','dnd mute silent','tell'],['Quiet hours','night mute silent','tell'],['Memory','remember notes profile about you folder','memory']],
 novaapi:[['Google AI keys','gemini api free paid credential manager studio','keys'],['Web answers','tavily web search internet browse api key','web'],["Today's Gemini use",'usage used limit limits quota tokens minutes','usage']]}[id]||[]);
/* Open in a result: the page comes up with that place open, in view and with the keys */
function pfPlace(id,to){
  if(id==='nova')NOVA.fold=to;else if(id==='novaapi')NOVA_API.go=to;
  else if(id==='agents'){store.set(PF_FOLD,{...(store.get(PF_FOLD)||{}),[to]:false});
    return ()=>{const h=PF.el?.querySelector(`[data-act=ag-fold][data-f="${to}"]`);h?.scrollIntoView({block:'start'});h?.focus({preventScroll:true});};}
}
/* a row's text: what it shows, and what waits behind More. Two elements never make one word */
function pfText(h){
  const d=document.createElement('template');d.innerHTML=h.replace(/</g,' <');const l=[...d.content.querySelectorAll('.long')];for(const x of l)x.remove();
  return [d.content.textContent.toLowerCase(),l.map(x=>x.textContent).join(' ').toLowerCase()];}
/* how well the word w fits the text t: 3 a word of it (with or without an s at the end), 2 the start of one, 1 inside one, 0 not */
function pfHit(t,w){
  const s=/^\p{L}{3,}s$/u.test(w)?w.slice(0,-1):w;let n=0;
  for(let i=t.indexOf(s);i>=0&&n<3;i=t.indexOf(s,i+1))
    n=Math.max(n,!i||!/[\p{L}\p{N}]/u.test(t[i-1])?(/^s?(?![\p{L}\p{N}])/u.test(t.slice(i+s.length,i+s.length+2))?3:2):s.length>3?1:0);
  return n;}
function pfFind(q){
  const words=q.toLowerCase().split(/\s+/).filter(Boolean),all=t=>Math.min(...words.map(w=>pfHit(t,w)));
  /* own: a row's text, long: behind its More, over: the titles above it, which help but do not make a match alone */
  const fit=(own,long,over)=>{let n=3,mine=false;
    for(const w of words){const a=pfHit(own,w)||Math.min(1,pfHit(long,w)),b=pfHit(over,w);if(!a&&!b)return 0;mine||=!!a;n=Math.min(n,Math.max(a,b));}
    return mine?n:0;};
  return pfSections().map(s=>{
    const name=s.name.toLowerCase(),named=all(name)>1?all(name):0,rows=[];let best=named;
    const add=(n,h)=>{if(n){rows.push(h);best=Math.max(best,n);}};
    const open=(n,t,note,to)=>add(n,`<div class="pf-row"><div class="lb">${t}${note?`<small>${note}</small>`:''}</div><button class="mini" data-sec="${s.id}"${to?` data-to="${to}"`:''} aria-label="Open ${esc(t)}">Open</button></div>`);
    for(const [t,ids] of s.id==='keys'?[['',['keytips']]]:pfGroups(s.id)){
      const title=(t||'').toLowerCase(),titled=title&&all(title)>1?all(title):0;
      for(const x of ids)if(!PF_FIND_OUT.includes(x)){const h=PF_ROW[x](true),[own,long]=pfText(h);add(Math.max(named,titled,fit(own+' '+(PF_WORDS[x]||''),long,name+' '+title)),h);}}
    for(const [t,k,to] of pfPlaces(s.id))open(Math.max(named,fit((t+' '+k).toLowerCase(),'',name)),t,'',to);
    const keys=s.id==='keys'?KEYS.reduce((n,g)=>n+keysHere(g).filter(it=>keyFits(it,g,q)).length,0):0;
    if(keys||named&&s.id==='keys')open(named||1,s.name,keys?`${keys} ${keys===1?'shortcut matches':'shortcuts match'}`:'');
    /* found by its words only: a way in */
    else if(!rows.length)open(named||Math.min(2,all(name+' '+s.k)),s.name);
    return {s,rows,best};}).filter(x=>x.rows.length).sort((a,b)=>b.best-a.best);
}
function pfFindClear(){const i=PF.el?.querySelector('[data-navq]');if(i)i.value='';for(const b of PF.el?.querySelectorAll('.pf-it.dim')||[])b.classList.remove('dim');}
/* the buttons that open the sheet show which part is open */
function pfButtons(){
  const s=!!PF.el&&PF.cur!=='keys',k=!!PF.el&&PF.cur==='keys';
  for(const id of ['tb-set','set-btn','rail-set'])document.getElementById(id)?.setAttribute('aria-expanded',String(s));
  for(const id of ['tb-keys','keys-btn'])document.getElementById(id)?.setAttribute('aria-expanded',String(k));
}
function pfShow(id,anim,q){
  id=PF_WAS[id]||id;
  const el=PF.el,sec=PF_SECTIONS.find(s=>s.id===id)||PF_MORE.find(s=>s.id===id),at=sec.at??id;PF.cur=id;novaUsageStop();abStop();if(id!=='keys'&&at)PF.last=at;PF.rec=PF.msg=null;
  for(const b of el.querySelectorAll('.pf-it'))b.setAttribute('aria-current',String(b.dataset.sec===at));
  el.querySelector('.pf-head h2').textContent=sec.name;
  el.setAttribute('aria-label',id==='keys'?'Keyboard shortcuts':'Settings');
  const ks=el.querySelector('.pf-head .pf-search'),body=el.querySelector('.pf-body');ks.hidden=id!=='keys';
  /* Nova AI's page keeps its own look (round 44 A); every other one is plain rows */
  body.innerHTML=`<div class="pf-pane${anim?' in':''}${id==='nova'?'':' flat'}">`+(id==='find'?q.map(({s,rows})=>`<div class="pf-card-t">${s.name}</div><div class="pf-card">${rows.join('')}</div>`).join('')||'<div class="pf-empty">No setting matches</div>':
    id==='keys'?`<div class="pf-card">${PF_ROW.keytips()}</div><div class="pf-keys-top"><small>To change a window, layout or Needs you shortcut, click its keys and press new ones. Keys go by their position on the keyboard.</small><button class="mini" data-act="keys-reset"${Object.keys(HKB).length?'':' disabled'}>Reset all</button></div><div class="pf-keys">${keysHTML('')}</div>`:
    /* a group titled null is drawn without a card (Settings > Nova AI's studio and Nova AI API draw their own) */
    pfGroups(id).map(g=>g[0]===null?g[1].map(r=>PF_ROW[r]()).join(''):pfGroupHTML(g)).join(''))+'</div>';
  body.scrollTop=0;PF.freeAt=Date.now();
  /* Nova AI's on/off switch sits in the head, by the name; its page has the Apply bar at the sheet's bottom */
  /* Settings > Nova AI's head: Set up Nova AI (the wizard again, round 71 A) beside the switch */
  el.querySelector('.pf-head .pf-hsw').innerHTML=id==='nova'?'<button class="mini nv-setup" data-act="nova-setup">Set up Nova AI</button>'+pfSwitch('nova','Nova AI on',SET.nova!==false):id==='news'?'<button class="mini" data-sec="about">Back</button>':'';
  el.querySelector('.nv-abwrap')?.remove();body.classList.toggle('hasbar',id==='nova');
  if(id==='nova')el.querySelector('.pf-main').insertAdjacentHTML('beforeend','<div class="nv-abwrap"><div class="nv-ab" role="region" aria-label="Changes not applied" aria-hidden="true"><span class="ad"></span><div class="at"><b data-nv-abt></b><small data-nv-abs></small></div><button class="mini" data-act="nova-discard">Discard</button><button class="mini pri" data-act="nova-apply">Apply</button></div></div>');
  if(id!=='nova')novaPlayStop();
  if(id==='keys'){const i=ks.querySelector('input');i.value='';}
  if(id==='news')pfNews();
  if(id==='agents'){pfHooks();pfMods();pfCodex();amRead();pfFoldSums();cxmRead();}
  if(id==='find'){pfHooks();pfMods();pfCodex();}
  /* a shell installed since Nova started shows up here (pfShells repaints the list when it changed) */
  if(id==='terminal')shellsDetect();
  if(id==='nova'){novaStudioLoad();mcdLoad();novaListScroll();if(NOVA.fold)requestAnimationFrame(()=>{if(PF.el&&PF.cur==='nova'&&NOVA.fold)novaFoldGo(NOVA.fold);});}
  if(id==='novaapi')novaApiPaint();
  if(id==='backup')abOpen();
  novaNavDot();abNavDot();
  pfButtons();
}
/* which: 'keys' opens Keyboard shortcuts, anything else Settings at the last section shown;
   now: opened from the keyboard, so it shows at once */
function openPrefs(which,now){
  if(dialogOpen)return;
  /* the old Google AI keys section is Nova AI API's keys now (round 69 E) */
  if(PF.last==='novakeys'){PF.last='novaapi';NOVA_API.go='keys';}
  /* a Nova AI draft kept from a forced close: Settings opens at Nova AI, with the Apply bar */
  if(which!=='keys'&&novaChanged().length)PF.last='nova';
  const id=which==='keys'?'keys':PF.last;
  if(PF.el){pfFindClear();pfShow(id,!now);if(id==='keys')PF.el.querySelector('[data-keyq]').focus({preventScroll:true});return;}
  wnClose();closeMenu(true);closeCPop();hideGit();ccClose(true);mdClose(true);ugClose(true);amClose(true);
  const focus=()=>PF.el&&(PF.cur==='keys'?PF.el.querySelector('[data-keyq]'):PF.el.querySelector('.pf-it[aria-current=true]'))?.focus({preventScroll:true});
  /* opened again while it fades out: the same sheet turns back from where it is (no second sheet or scrim) */
  if(PF.closing){const c=PF.closing;PF.closing=null;clearTimeout(c.t);
    PF.el=c.el;PF.scrim=c.sc;PF.back=c.back;$('#app').inert=true;pfFindClear();pfShow(id,false);
    for(const x of [c.el,c.sc])x.classList.toggle('now',!!now);c.el.classList.remove('out');c.el.classList.add('on');c.sc.classList.add('on');focus();
    if(now)requestAnimationFrame(()=>{c.el.classList.remove('now');c.sc.classList.remove('now');});
    return;}
  PF.back=document.activeElement;
  const scrim=document.createElement('div');scrim.className='pf-scrim';
  const el=document.createElement('div');el.className='prefs set';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');
  el.innerHTML=`<nav class="pf-nav" aria-label="Settings sections"><label class="pf-search">${PF_IC.search}<input data-navq placeholder="Search settings" aria-label="Search settings" spellcheck="false" autocomplete="off"></label>`+
    pfSections().map((s,i,l)=>(s.g!==l[i-1]?.g?`<div class="pf-ng">${s.g}</div>`:'')+`<button class="pf-it" data-sec="${s.id}" aria-current="false"><span class="sq">${PF_IC[s.ic]}</span>${esc(s.name)}${s.id==='nova'||s.id==='backup'?'<span class="nd"></span>':''}</button>`).join('')+
    `</nav><div class="pf-main"><div class="pf-head"><h2></h2><span class="pf-hsw"></span><label class="pf-search" hidden>${PF_IC.search}<input data-keyq placeholder="Search shortcuts" aria-label="Search shortcuts" spellcheck="false" autocomplete="off"></label><button class="pf-x" data-close data-tip="Close (Esc)" aria-label="Close Settings">${PF_IC.x}</button></div>`+
    `<div class="pf-body"></div><div class="toast" role="status"></div></div>`;
  const grip=document.createElement('div');grip.className='pf-grip';grip.setAttribute('aria-hidden','true');el.append(grip);pfGrip(el,grip);
  const sz=store.get(PF_SIZE);if(sz&&sz.w>=1024&&sz.h>=768){el.style.setProperty('--pfw',sz.w+'px');el.style.setProperty('--pfh',sz.h+'px');}
  PF.el=el;PF.scrim=scrim;
  scrim.addEventListener('click',()=>pfTryClose());
  el.addEventListener('click',pfClick);
  el.addEventListener('input',pfInput);
  el.addEventListener('change',pfChange);
  /* keys: nova.custom nova.keysave
     Ctrl+Enter in the box for your own words applies Nova AI's changes; Enter in a key field saves and tests the key, only
     when the user pressed it (e.isTrusted: never a made-up key event) */
  el.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.target.matches?.('[data-nv-custom]')){e.preventDefault();novaApplyDraft();return;}
    if(e.key==='Enter'&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.metaKey&&e.target.matches?.('[data-nova=key]')){e.preventDefault();if(e.isTrusted)novaSave(e.target);}});
  document.body.append(scrim,el);
  if(id!=='backup')abCheck();
  /* the app behind it takes no clicks, focus or keys while it is open (the app's top bar stays usable) */
  $('#app').inert=true;
  pfShow(id,false);
  if(now){scrim.classList.add('now','on');el.classList.add('now','on');focus();requestAnimationFrame(()=>{scrim.classList.remove('now');el.classList.remove('now');});}
  /* closed again before this frame (a double-click on its button): it stays closed */
  else requestAnimationFrame(()=>{if(PF.el!==el)return;scrim.classList.add('on');el.classList.add('on');focus();});
  log.debug('settings','opened',{section:id,from:now?'key':'click'});
}
/* now: closed from the keyboard (or for a dialog), at once; the focus goes back where it was. A sheet fading
   out is kept in PF.closing for its 220 ms, so opening again in that time turns it back (see openPrefs) */
function closePrefs(now){
  if(!PF.el)return false;
  if(AM.sl&&PF.el.contains(AM.sl.box))AM.sl.send();
  /* Nova AI's draft is never dropped or applied here (round 44 A review): Settings' own close asked first (pfTryClose) and
     emptied it on Discard; a close the user did not make with Settings' own close (the Control center, Ship, What's new,
     the tour, a question, an update, Nova AI's actions) keeps it in memory: one toast per kept draft, and the next open
     shows it with the Apply bar. A question still open is answered Keep editing */
  NOVA.ask?.done('keep');const kept=novaChanged().length>0;
  NOVA.confirm='';NOVA.kmsg='';WS.confirm=false;WS.msg='';WS.cls='';NOVA.done=false;clearTimeout(NOVA.doneT);novaPlayStop();
  const el=PF.el,sc=PF.scrim,back=PF.back;PF.el=PF.scrim=PF.back=null;PF.rec=PF.msg=null;cancelAnimationFrame(PF.raf);novaUsageStop();abStop();
  $('#app').inert=false;
  if(now){el.remove();sc.remove();}
  else{el.classList.add('out');el.classList.remove('on');sc.classList.remove('on');
    PF.closing={el,sc,back,t:setTimeout(()=>{if(PF.closing?.el===el)PF.closing=null;el.remove();sc.remove();},220)};}
  pfButtons();
  if(back?.isConnected&&back!==document.body)back.focus({preventScroll:true});
  if(kept&&!NOVA.keptSaid){NOVA.keptSaid=true;log.info('nova','draft kept',{changes:novaChanged().length});toast('Nova AI settings have changes not applied. Open Settings to apply them.',5000);}
  return true;
}
/* the buttons toggle: a second click on the one that opened the sheet closes it */
function togglePrefs(which){if(PF.el&&(PF.cur==='keys')===(which==='keys')){pfTryClose();return;}openPrefs(which);}
function pfInput(e){
  const t=e.target;
  if(t.matches('[data-keyq]')){PF.el.querySelector('.pf-keys').innerHTML=keysHTML(t.value);return;}
  if(t.matches('[data-navq]')){
    /* the results replace the page while something is typed; emptied, the page comes back */
    const q=t.value.trim().toLowerCase();
    if(!q){pfFindClear();if(PF.cur==='find')pfShow(PF.last,false);return;}
    const l=pfFind(q);pfShow('find',false,l);
    for(const b of PF.el.querySelectorAll('.pf-it'))b.classList.toggle('dim',!l.some(x=>x.s.id===b.dataset.sec));
    return;}
  if(t.matches('[data-nv-custom]')){if(novaReady())novaEdit('custom',t.value.slice(0,NOVA_CUSTOM_MAX));return;}
  if(t.matches('[data-nv-dev]'))return;
  if(t.dataset.conv!=null){const r=SHIPCONV[+t.dataset.conv];if(!r)return;r[t.dataset.f]=t.type==='checkbox'?t.checked:t.value;convSave();ckPaint();return;}
  const k=t.dataset.set;if(!k)return;
  if(k==='size'||k==='tsize'){const n=+t.value;PF.el.querySelector('[data-out='+k+']').textContent=n+'px';cancelAnimationFrame(PF.raf);PF.raf=requestAnimationFrame(()=>setSize(n,k));return;}
  SET[k]=k==='history'?+t.value:t.value;applySettings(true);
}
/* a device picked (Settings > Nova AI's Listening), or Tell me when it is done's quiet hours' times: into the draft */
function pfChange(e){const t=e.target;
  if(t.matches?.('[data-nv-dev]')&&novaReady())novaEdit(t.dataset.nvDev,novaDevName(t.value));
  else if(t.matches?.('[data-nv-sel]')){const k=t.dataset.nvSel;
    if(NOVA_HM.includes(t.value))novaEdit(k,t.value);}}
function pfClick(e){
  const t=e.target;
  if(t.closest('[data-close]')){pfTryClose();return;}
  /* a changeable shortcut's keys: record new ones (a second click stops) */
  const rb=t.closest('[data-rb]');
  if(rb){const id=rb.dataset.rb;PF.rec=PF.rec===id?null:id;PF.msg=null;hkPaint();return;}
  if(PF.rec){PF.rec=null;hkPaint();}
  const mo=t.closest('[data-more]');
  if(mo){const l=mo.parentElement.nextElementSibling;l.hidden=!l.hidden;mo.textContent=l.hidden?'More':'Less';mo.setAttribute('aria-expanded',String(!l.hidden));PF.freeAt=Date.now();return;}
  const sec=t.closest('[data-sec]');
  if(sec){const q=PF.cur==='find'?PF.el.querySelector('[data-navq]').value:'',inNav=sec.matches('.pf-it');pfFindClear();
    const go=sec.dataset.to&&pfPlace(sec.dataset.sec,sec.dataset.to);
    if(sec.dataset.sec!==PF.cur)pfShow(sec.dataset.sec,e.detail>0);
    if(PF.cur==='keys'){const i=PF.el.querySelector('[data-keyq]');if(q&&!inNav){i.value=q;PF.el.querySelector('.pf-keys').innerHTML=keysHTML(q);}i.focus({preventScroll:true});}
    else if(!inNav)PF.el.querySelector('.pf-it[aria-current=true]')?.focus({preventScroll:true});
    go?.();return;}
  const cx=t.closest('[data-cxm]');if(cx){cxmClick(cx.dataset.cxm);return;}
  const am=t.closest('[data-am-m]');if(am){amAllClick(am.dataset.amM);return;}
  if(novaStudioClick(t,e)||abClick(t,e))return;
  const sg=t.closest('[data-seg]');if(sg){SET[sg.dataset.seg]=sg.dataset.v;applySettings(true);return;}
  const sw=t.closest('[data-sw]');
  if(sw){const k=sw.dataset.sw;
    if(k==='lite'||k==='detailedLogs'||k==='shiftSearch'){SET[k]=!SET[k];applySettings(true);}
    else if(k==='notify'){SET.notify=SET.notify===false;applySettings(true);}
    else if(k==='notifyText'){SET.notifyText=!SET.notifyText;applySettings(true);}
    else if(k==='codexAuto')cxaSwitch(!SET.codexAuto);
    else if(k==='agentHelp'){SET.agentHelp=SET.agentHelp===false;applySettings(true);}
    else if(k==='agentWeb'){SET.agentWeb=SET.agentWeb===false;applySettings(true);if(!brTools())ttSitesOff();}
    else if(k==='webIn'){SET.webIn=!SET.webIn;applySettings(true);}
    else if(k==='claudeRow'){SET.claudeRow=SET.claudeRow===false;applySettings(true);ugPaint();}
    else if(k==='nova'){SET.nova=SET.nova===false;applySettings(true);}
    /* Nova AI's page: into the draft (Apply sets them) */
    else if(k==='novaShow'||k==='novaCaps'){const f=k==='novaShow'?'show':'caps';novaEdit(f,!novaDraft()[f]);}
    else if(k==='novaChime'||k==='novaDnd'||k==='novaQuiet'){const f={novaChime:'chime',novaDnd:'dnd',novaQuiet:'quiet'}[k];novaEdit(f,!novaDraft()[f]);}
    else if(k==='novaWake'){if(!sw.disabled)novaEdit('wake',!novaDraft().wake);}
    else if(k==='keytips'){KT.off=!KT.off;store.set(KT_KEY,KT.off?'0':'1');if(KT.off)keyTipsHide(true);pfSync();}
    else if(k==='updateStart'){const on=!UPS.on;UPS.on=on;pfSync();
      desktop.nova.updateSettings(on).catch(err=>{UPS.on=!on;pfSync();toast('Could not save the setting: '+(err.message||err));});}
    else if(k==='startAdmin'){
      /* the Nova app: one switch for the whole app, kept in its settings file and applied on the next launch */
      const on=!ADMIN.start;ADMIN.start=on;pfSync();
      ADMIN.saving=ADMIN.saving.then(()=>desktop.nova.setStartAdmin(on)).catch(err=>{ADMIN.start=!on;pfSync();toast('Could not save the setting: '+(err.message||err));});}
    return;}
  const sh=t.closest('[data-shell]');
  if(sh){const s=SHELLS.find(x=>x.id===sh.dataset.shell);if(s&&s.id!==defaultShell().id){store.set('canvas-terminal-shell',s.id);pfSync();pfShells();toast(s.name+' is now the default');}return;}
  const a=t.closest('[data-act]')?.dataset.act;
  /* a Google AI key's buttons act only on the user's own click (a script's click() or dispatchEvent is not trusted;
     use_app refuses them too, NOVA_PRESS_NEVER; the user, 2026-12-13) */
  if(NOVA_KEY_ACTS.includes(a)&&!e.isTrusted)return;
  if(a==='shells-detect'){const b=t.closest('[data-act]');if(b.disabled)return;b.disabled=true;b.textContent='Looking…';
    shellsDetect().then(()=>{const now=PF.el?.querySelector('[data-act=shells-detect]');if(now){now.disabled=false;now.textContent='Detect again';}
      pfShells();toast(SHELLS.length+(SHELLS.length===1?' shell found':' shells found'));});return;}
  if(a==='logs')window.__TAURI__.core.invoke('log_open_folder').catch(()=>toast('Could not open the logs folder'));
  else if(a==='copylog')navigator.clipboard?.writeText(log.text()).then(()=>toast('Log copied')).catch(()=>toast('Copy was blocked'));
  else if(a==='updatenow')upCheckNow();
  else if(a==='openrepo')desktop.nova.openWeb(NOVA_REPO).catch(e=>toast('Could not open: '+e.message));
  else if(a==='tour'){closePrefs(true);onbStart(true);}
  else if(a==='nova-setup'){closePrefs(true);nwzOpen({via:'settings'});}
  /* whether agents ask is no part of it: only their own switches change that, and Nova AI may press Reset */
  else if(a==='reset'){Object.assign(SET,SET_DEFAULT,{agentFree:SET.agentFree});applySettings(true);toast('Settings reset to defaults');}
  else if(a==='keys-reset'){HKB={};hkSaved();hkApply();PF.rec=PF.msg=null;hkPaint();toast('Shortcuts reset to defaults');}
  else if(a==='restart')restartApp();
  else if(a==='hooks-install')hooksInstall();
  else if(a==='hooks-uninstall')hooksUninstall();
  else if(a==='codex-hooks')codexHooksDo(!t.closest('[data-act]').dataset.on);
  else if(a==='web-forget'){BR.ok.splice(+t.closest('[data-act]').dataset.i,1);brSave();pfShow('browser');}
  else if(a==='ag-fold')pfFoldGo(t.closest('[data-act]'));
  else if(a==='cxm-old'){CXM.old=!CXM.old;cxmPaint();PF.el?.querySelector('[data-act=cxm-old]')?.focus({preventScroll:true});}
  else if(a==='web-clear')brClear();
  else if(a==='mods-install')modsDo(true);
  else if(a==='mods-remove')modsDo(false);
  else if(a==='nova-save')novaSave(t);
  else if(a==='nova-test')novaTest(t.closest('[data-act]').dataset.id);
  else if(a==='nova-rm')novaRemoveAsk(t.closest('[data-act]').dataset.id);
  else if(a==='nova-rm-no'){NOVA.confirm='';novaKeysPaint();}
  else if(a==='nova-rm-yes')novaRemove(t.closest('[data-act]').dataset.id);
  else if(a==='nova-up')novaKeyUp(t.closest('[data-act]').dataset.id);
  else if(a==='nova-studio')desktop.nova.openLink(NOVA_AISTUDIO).catch(e=>toast('Could not open: '+e.message));
  else if(a==='nova-usage-studio')desktop.nova.openLink(NOVA_AISTUDIO_USAGE).catch(e=>toast('Could not open: '+e.message));
  else if(a==='nova-wake-retry')novaWakeFetch();
  else if(a==='nova-wake-folder')desktop.nova.novaWakeFolder().catch(e=>toast('Could not open the folder: '+(e?.message||e)));
  else if(a==='conv-add'||a==='conv-rm'||a==='conv-reset'){
    if(a==='conv-add')SHIPCONV.push({p:'',br:'main',before:'',twice:false});
    else if(a==='conv-rm')SHIPCONV.splice(+t.closest('[data-act]').dataset.i,1);
    else SHIPCONV=SHIP_DEFAULT.map(r=>({...r}));
    convSave();pfShow('ship',false);ckPaint();
    if(a==='conv-add')PF.el.querySelector('.ck-conv-row:last-child input')?.focus();}
}
/* keys: app.settings app.shortcuts app.escape
   Ctrl+, works everywhere except while a dialog asks something (and inside an HTML preview's frame, whose keys
   never reach Nova), terminals included. Ctrl+/ too, except in a terminal (agent windows included): there it
   stays the shell's (xterm sends it as Ctrl+_, undo), as the user decided. The key's position counts, so they also work on the Hebrew
   layout; but a key that types one of Nova's own text size signs (- = + 0) is that key (Ctrl+- on the German
   and Spanish layouts is on the Slash key and still makes the text smaller). While
   the sheet is open it holds the keyboard. Escape clears its search or closes it, Tab stays inside, and only
   the text size keys still reach Nova (the sheet follows them). True when the key was the sheet's. */
