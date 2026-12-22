/* ==================== Settings sheet ====================
   One glass sheet centered over a dimmed board, like System Settings: sections on the left, the chosen
   one on the right, Keyboard shortcuts last. Built when it opens and removed when it closes, so nothing of
   it runs while it is shut. Opened from the top bar (the app) or the sidebar header and the rail (the
   demo), and with Ctrl+, (Settings) or Ctrl+/ (Keyboard shortcuts). Escape or a click on the dimmed
   board closes it. A click opens it with a spring; a key opens and closes it at once (no motion from the
   keyboard). Every change applies at once (applySettings) and is kept as before (canvas-terminal-settings,
   canvas-terminal-shell; Start as administrator in the app's settings file). */
const HELM_REPO='https://github.com/blakazulu/helm';
const PF={el:null,scrim:null,cur:'appearance',last:'appearance',back:null,raf:0,version:null,closing:null,rec:null,msg:null};
const PF_IC={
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
 ship:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>'};
/* k: words the left search finds a section by. app: only in the Helm desktop app */
const PF_SECTIONS=[
 {id:'appearance',name:'Appearance',c:'#0A84FF',ic:'type',k:'interface font typeface text size bigger smaller zoom sample reduce effects blur glass mica performance link flow lines dots frames cpu hold tips'},
 {id:'terminal',name:'Terminal',c:'#30D158',ic:'term',k:'code font monospace terminal history scrollback lines'},
 {id:'search',name:'Search',c:'#66D4CF',ic:'search',k:'search find file names contents shift twice terminal index ripgrep'},
 {id:'shells',name:'Shells',c:'#FF9F0A',ic:'stack',k:'default shell new terminal powershell cmd command prompt bash git wsl'},
 {id:'admin',name:'Administrator',c:'#FFD60A',ic:'shield',k:'start as administrator admin elevated uac restart',app:true},
 {id:'agents',name:'Agents',c:'#D97757',ic:'spark',k:'agents claude code hooks notifications mute needs you cockpit install uninstall effort slider models'},
 {id:'ship',name:'Ship',c:'#30D158',ic:'ship',k:'ship push convention branches staging dev main master merge bump version changelog'},
 {id:'nova',name:'Nova',c:'#64D2FF',ic:'spark',k:'nova voice voices assistant talk speak listen gemini personality persona humor jokes female male neutral microphone mic speaker headset audio device captions subtitles text wake word hey nova hands free background listening apply sample samples chime done finished tell do not disturb quiet hours memory remember notes profile about you folder'},
 {id:'novaapi',name:'Nova API',c:'#5E5CE6',ic:'key',k:'nova api google ai key keys gemini free paid credential manager studio usage used today limit limits quota tokens minutes tavily web search answers internet browse'},
 {id:'logs',name:'Logs',c:'#98989D',ic:'doc',k:'detailed logs log files folder copy debug'},
 {id:'about',name:'About',c:'#5E5CE6',ic:'info',k:'about version helm source code github link reset defaults update updates check latest'},
 {id:'news',name:"What's new",c:'#BF5AF2',ic:'doc',k:'what is new changelog changes release notes history versions',app:true},
 {id:'keys',name:'Keyboard shortcuts',c:'#64D2FF',ic:'keys',k:'keyboard shortcuts hotkeys keys'}];
const pfSections=()=>PF_SECTIONS.filter(s=>!s.app||IN_TAURI);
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
/* a model that came after this Helm still gets a row */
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
  if(IN_TAURI&&!AM.busy)try{const l=await desktop.helm.autoModels(),was=!!AM.all;if(!AM.busy)AM.all=l?amChoice(l):null;
    if(was!==!!AM.all&&PF.el&&PF.cur==='agents'){const y=PF.el.querySelector('.pf-body').scrollTop;pfShow('agents',false);PF.el.querySelector('.pf-body').scrollTop=y;return;}}
    catch(e){log.warn('agents','auto models could not be read',{reason:e?.message??String(e)});}
  const box=amAllBox();if(box&&!box._s){box._s=true;amSliders(box,()=>AM.all,amSetAll);}
  amPaint(box,AM.all,'',AM.busy);
}
/* a change in Settings: for every session. Saved at once; each session takes it up within seconds */
async function amSetAll(next,m){
  const was=AM.all;if(!was||AM.busy)return;
  AM.busy=true;AM.all=next;amPaint(amAllBox(),next,m,true);
  try{if(IN_TAURI)AM.all=amChoice(await desktop.helm.setAutoModels(next.models,next.efforts||{}));else amDemoAll(next);log.info('agents','auto models saved',{models:next.models.length});}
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
const PF_ROW={
 ui:()=>`<div class="pf-row"><div class="lb">Interface font</div><select data-set="ui" aria-label="Interface font">${pfOpts(UI_FONTS,SET.ui)}</select></div>`,
 size:()=>`<div class="pf-row"><div class="lb">Text size<small>Ctrl+= and Ctrl+- work anywhere</small></div><div class="pf-range"><input type="range" min="11" max="24" step="1" value="${SET.size}" data-set="size" aria-label="Text size"><output data-out="size">${SET.size}px</output></div></div>`,
 sample:()=>`<div class="pf-sample"><span>Helm keeps your terminals in view.</span><span class="code">PS ~/nebula-app&gt; git status</span></div>`,
 keytips:()=>`<div class="pf-row top"><div class="lb">Hold Ctrl to show shortcut keys<small>Each button shows its key while you hold Ctrl</small></div>${pfSwitch('keytips','Hold Ctrl to show shortcut keys',!KT.off)}</div>`,
 lite:()=>`<div class="pf-row top"><div class="lb">Reduce effects<small>${IN_TAURI?'Turns off the glass blur and Mica, the heaviest things to draw.':'Turns off the glass blur, the heaviest thing to draw.'} Animations stay the same.</small></div>${pfSwitch('lite','Reduce effects',SET.lite)}</div>`,
 flow:()=>`<div class="pf-row"><div class="lb">Link flow<small>The moving dots on the lines between linked windows. Fewer frames use far less CPU while Helm sits idle.</small></div><select data-set="flow" aria-label="Link flow">${pfOpts(FLOW_OPTS,SET.flow)}</select></div>`,
 code:()=>`<div class="pf-row"><div class="lb">Code font<small>Terminals, the editor and diffs</small></div><select data-set="code" aria-label="Code font">${pfOpts(CODE_FONTS,SET.code)}</select></div>`,
 history:()=>`<div class="pf-row"><div class="lb">Terminal history<small>Lines each terminal keeps to scroll back</small></div><select data-set="history" aria-label="Terminal history">${pfOpts(HISTORY_OPTS.map(n=>({id:n,name:n.toLocaleString('en-US')+' lines'})),SET.history)}</select></div>`,
 shells:()=>{const def=defaultShell().id;
  return `<div class="pf-shells">${SHELLS.map(sh=>`<div class="pf-shell" style="--c:${shellColor(sh)}"><span class="g">${esc(sh.g)}</span><span class="nm">${esc(sh.name)}</span>${sh.file?`<span class="pt" data-tip="${esc(sh.file)}">${esc(sh.file)}</span>`:''}<button class="def${sh.id===def?' on':''}" data-shell="${esc(sh.id)}" aria-pressed="${sh.id===def}" aria-label="Make ${esc(sh.name)} the default shell">${sh.id===def?'Default':'Set default'}</button></div>`).join('')}</div>`;},
 shellsFind:()=>`<div class="pf-row"><div class="lb">Look for shells again<small data-out="shellNote"${shellLost()?' class="warn"':''}>${esc(shellNote())}</small></div><button class="mini" data-act="shells-detect">Detect again</button></div>`,
 startAdmin:()=>`<div class="pf-row top"><div class="lb">Start as administrator<small data-out="adminNote">${esc(adminNote())}</small><button class="mini pri restart" data-act="restart"${adminMismatch()?'':' hidden'}>Restart now</button></div>${pfSwitch('startAdmin','Start Helm as administrator',ADMIN.start)}</div>`,
 shiftSearch:()=>`<div class="pf-row top"><div class="lb">Shift twice works inside a terminal or editor<small>Off: in a terminal, the editor or a text field, Shift goes to them and the file search stays closed</small></div>${pfSwitch('shiftSearch','Shift twice works inside a terminal or editor',SET.shiftSearch)}</div>`,
 index:()=>`<div class="pf-row top"><div class="lb">Index<small data-out="index">${esc(spIndexText())}</small></div></div>`,
 dlog:()=>`<div class="pf-row top"><div class="lb">Detailed logs<small>Adds step-by-step lines to the log. Never terminal output, file contents or anything you type.</small></div>${pfSwitch('detailedLogs','Detailed logs',SET.detailedLogs)}</div>`,
 logs:()=>log.tauri?`<div class="pf-row"><div class="lb">Log files<small>One file per day, the last 14 days</small></div><button class="mini" data-act="logs">Open logs folder</button></div>`
  :`<div class="pf-row"><div class="lb">Log<small>The last 500 lines, kept while Helm is open</small></div><button class="mini" data-act="copylog">Copy log</button></div>`,
 about:()=>`<div class="pf-about"><img src="${drawIcon()}" alt=""><div><b>Helm</b><small data-out="version">${esc(pfVersion())}</small><small>Terminals, files and Claude on one board</small>${IN_TAURI?'<small data-out="wake-credit">Hey Nova listens with models from openWakeWord. The hey_nova.onnx model is CC BY-NC-SA 4.0 (non-commercial).</small>':''}</div></div>`,
 updateStart:()=>`<div class="pf-row top"><div class="lb">Check for updates when Helm starts<small>Helm asks GitHub once at start. It downloads only after you click.</small></div>${pfSwitch('updateStart','Check for updates when Helm starts',UPS.on)}</div>`,
 news:()=>'<div data-out="news">Loading...</div>',
 updateNow:()=>`<div class="pf-row"><div class="lb">Updates<small data-out="updMsg">${esc(UPS.msg)}</small></div><button class="mini" data-act="updatenow">Check now</button></div>`,
 aboutUrl:()=>`<div class="pf-row"><div class="lb">Source code<small class="url">${HELM_REPO.replace(/^https:\/\//,'')}</small></div>${IN_TAURI?'<button class="mini" data-act="openrepo">Open</button>':`<a class="mini" href="${HELM_REPO}" target="_blank" rel="noopener">Open</a>`}</div>`,
 tour:()=>`<div class="pf-row"><div class="lb">Welcome tour<small>A short walk through the board, Claude windows, the Control center and previews</small></div><button class="mini" data-act="tour">Show</button></div>`,
 reset:()=>`<div class="pf-row"><div class="lb">Reset to defaults<small>Fonts, text size, history, effects and logs</small></div><button class="mini" data-act="reset">Reset</button></div>`,
 /* Agents: notifications, and Claude Code hooks (the Helm app; only on a click, after showing what changes) */
 notify:()=>`<div class="pf-row top"><div class="lb">Notifications<small>When an agent finishes, fails or starts waiting, a watch's output changes, or one of Nova's timers or reminders comes due, while Helm is in the background or its window is out of sight. The bell on a Claude window mutes that window.</small></div>${pfSwitch('notify','Notifications',SET.notify!==false)}</div>`,
notifyText:()=>`<div class="pf-row top"><div class="lb">Show the message in notifications<small>Off: a notification says only the project and what happened ("alpha needs you"). On: it also shows the question or the last line from that Claude's screen (for a watch, its new output), which Windows may keep in its notification list.</small></div>${pfSwitch('notifyText','Show the message in notifications',SET.notifyText)}</div>`,
 /* only with the auto-model mod (AM.all): the choice for every session */
 autoModels:()=>`<div data-am="all">${AM.all?amRows(AM.all):''}</div><p class="am-n">For every Claude session and its subagents, right away, also for a session that has its own choice. The gear in a Claude window's row changes only that session, until you change this again. ${AM_MORE}</p>`,
 claudeRow:()=>`<div class="pf-row top"><div class="lb">Claude status in Helm<small>Each Claude window shows its model, context, git and your limits in a row of its own, in place of Claude Code's status line, and what runs under it in a drawer. Your own status line command still runs, unseen, in case it does more than draw. Claude Code outside Helm, and its settings, stay as they are. Applies to new Claude windows.</small></div>${pfSwitch('claudeRow','Claude status in Helm',SET.claudeRow!==false)}</div>`,
 hooks:()=>IN_TAURI?`<div class="pf-row top"><div class="lb">Claude Code hooks<small>More reliable states: Claude Code tells Helm when it starts, waits and stops (a small file per window, never your prompts). They also say which subagents and background commands run, and tell each Claude in a Helm window to save HTML mockups in the project's mockups folder, where Helm shows them. Helm's installer adds six entries to Claude Code's settings.json (or Helm does at its start), after a backup (kept with Helm's own data); nothing else changes, and an Uninstall stays. Applies to new Claude sessions.</small><small data-out="hooks">Checking…</small></div><button class="mini" data-act="hooks-install" hidden>Install…</button><button class="mini" data-act="hooks-uninstall" hidden>Uninstall</button></div>`
  :`<div class="pf-row top"><div class="lb">Claude Code hooks<small>In the Helm desktop app, Claude Code hooks can tell Helm when an agent waits. Here Helm reads each Claude window's screen.</small></div></div>`,
 conv:()=>`<div class="ck-conv"><div class="ck-conv-row h"><span>Project folder</span><span>Branches, in order</span><span>Before the push</span><span>Push twice</span><span></span></div>${SHIPCONV.map((r,i)=>`<div class="ck-conv-row"><input data-conv="${i}" data-f="p" value="${esc(r.p||'')}" aria-label="Project folder" spellcheck="false"><input data-conv="${i}" data-f="br" value="${esc(r.br||'')}" placeholder="main" aria-label="Branches" spellcheck="false"><input data-conv="${i}" data-f="before" value="${esc(r.before||'')}" placeholder="nothing" aria-label="Command before the push" spellcheck="false"><label><input type="checkbox" data-conv="${i}" data-f="twice"${r.twice?' checked':''}> twice</label><button class="rm" data-act="conv-rm" data-i="${i}" data-tip="Remove" aria-label="Remove ${esc(r.p||'this row')}">×</button></div>`).join('')}</div>`,
 convBtns:()=>`<div class="pf-row"><div class="lb">Other projects<small>Push their current branch only. "Push twice": the project's pre-push hook stops the first push by design.</small></div><button class="mini" data-act="conv-add">Add project</button><button class="mini" data-act="conv-reset">Reset</button></div>`,
 /* Nova (see "Settings > Nova" below): the whole page, round 44 A (the state strip, the try-out row, Voice and Personality, the folded groups) */
 novaPage:()=>novaPageHTML(),
 /* Nova API (round 69 E, part 105): the Google AI keys, Web answers and Today's Gemini use as plain titled cards */
 novaApi:()=>novaApiHTML()};
/* the hooks row: installed or not, from Claude Code's settings.json */
async function pfHooks(){
  if(!IN_TAURI||!PF.el)return;const out=PF.el.querySelector('[data-out=hooks]');if(!out)return;
  try{const p=await desktop.helm.hooksPlan();if(!PF.el)return;
    out.textContent=p.other?'Installed for another Helm program ('+p.other.replace(/\s+--agent-hook$/,'')+'). Install points them at this one. '+p.path:(p.installed?'Installed':p.partial?'Partly installed':'Not installed')+' in '+p.path;
    PF.el.querySelector('[data-act=hooks-install]').hidden=p.installed;PF.el.querySelector('[data-act=hooks-uninstall]').hidden=!p.installed&&!p.partial;}
  catch(e){out.textContent='Cannot read Claude Code settings: '+(e.message||e);}
}
async function hooksInstall(){
  let p;try{p=await desktop.helm.hooksPlan();}catch(e){toast('Cannot read Claude Code settings: '+(e.message||e),5000);return;}
  const r=await askChoice('Install Helm hooks?',(p.exists?'Helm backs up '+p.path+' first, then adds these entries to it. Nothing is removed.':'Helm creates '+p.path+' with these entries.'),[['cancel','Cancel'],['install','Install',true]],surface,null,p.adds);
  if(r!=='install')return;
  try{const d=await desktop.helm.hooksInstall();log.info('agents','hooks installed',{backup:!!d.backup});toast('Hooks installed'+(d.backup?'. Backup: '+baseName(d.backup):''),5000);}
  catch(e){log.warn('agents','hooks install failed',{reason:e.message||String(e)});toast('Could not install the hooks: '+(e.message||e),6000);}
}
async function hooksUninstall(){
  const r=await askChoice('Remove Helm hooks?','Helm backs up Claude Code\'s settings.json, then removes only its own entries.',[['cancel','Cancel'],['remove','Remove',true]]);
  if(r!=='remove')return;
  try{const d=await desktop.helm.hooksUninstall();log.info('agents','hooks removed',{backup:!!d.backup});toast('Hooks removed'+(d.backup?'. Backup: '+baseName(d.backup):''),5000);}
  catch(e){toast('Could not remove the hooks: '+(e.message||e),6000);}
}
const convSave=()=>store.set(SHIP_KEY,SHIPCONV);
function pfGroups(id){
  return {appearance:[['Fonts',['ui','size','sample']],['Effects',['lite','flow']],['Shortcut keys',['keytips']]],terminal:[['Terminals',['code','history']]],search:[['Search',['shiftSearch','index']]],
    shells:[[REAL?'Shells found on this computer':'Shells',REAL?['shells','shellsFind']:['shells']]],
    news:[['Versions',['news']]],
    admin:[['Elevation',['startAdmin']]],agents:[['Agents',['notify','notifyText','claudeRow','hooks']],...(AM.all?[['Models auto-model may use',['autoModels']]]:[])],ship:[['Push conventions',['conv']],['',['convBtns']]],nova:[[null,['novaPage']]],novaapi:[[null,['novaApi']]],logs:[['Logging',['dlog','logs']]],about:[['',['about']],...(IN_TAURI?[['Updates',['updateStart','updateNow']]]:[]),['Links',['aboutUrl']],['Welcome',['tour']],['',['reset']]]}[id];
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
  for(const o of el.querySelectorAll('[data-out=size]'))o.textContent=SET.size+'px';
  const on={lite:!!SET.lite,detailedLogs:!!SET.detailedLogs,shiftSearch:!!SET.shiftSearch,notify:SET.notify!==false,notifyText:!!SET.notifyText,claudeRow:SET.claudeRow!==false,nova:SET.nova!==false,startAdmin:ADMIN.start,updateStart:UPS.on,keytips:!KT.off};
  for(const b of el.querySelectorAll('[data-sw]'))if(Object.hasOwn(on,b.dataset.sw))b.setAttribute('aria-checked',String(!!on[b.dataset.sw]));
  /* Nova's page: its switches show the draft, which follows what changed outside where the user did not touch it */
  novaPaint();novaNavDot();
  for(const n of el.querySelectorAll('[data-out=adminNote]'))n.textContent=adminNote();
  for(const b of el.querySelectorAll('[data-act=restart]'))b.hidden=!adminMismatch();
  const def=defaultShell().id;
  for(const b of el.querySelectorAll('[data-shell]')){const d=b.dataset.shell===def;b.classList.toggle('on',d);b.textContent=d?'Default':'Set default';b.setAttribute('aria-pressed',String(d));}
}
/* the buttons that open the sheet show which part is open */
function pfButtons(){
  const s=!!PF.el&&PF.cur!=='keys',k=!!PF.el&&PF.cur==='keys';
  for(const id of ['tb-set','set-btn','rail-set'])document.getElementById(id)?.setAttribute('aria-expanded',String(s));
  for(const id of ['tb-keys','keys-btn'])document.getElementById(id)?.setAttribute('aria-expanded',String(k));
}
function pfShow(id,anim){
  const el=PF.el,sec=PF_SECTIONS.find(s=>s.id===id);PF.cur=id;novaUsageStop();if(id!=='keys')PF.last=id;PF.rec=PF.msg=null;
  for(const b of el.querySelectorAll('.pf-it'))b.setAttribute('aria-current',String(b.dataset.sec===id));
  el.querySelector('.pf-head h2').textContent=sec.name;
  el.setAttribute('aria-label',id==='keys'?'Keyboard shortcuts':'Settings');
  const ks=el.querySelector('.pf-head .pf-search'),body=el.querySelector('.pf-body');ks.hidden=id!=='keys';
  body.innerHTML=`<div class="pf-pane${anim?' in':''}">`+(id==='keys'?`<div class="pf-keys-top"><small>To change a window, layout or Needs you shortcut, click its keys and press new ones. Keys go by their position on the keyboard.</small><button class="mini" data-act="keys-reset"${Object.keys(HKB).length?'':' disabled'}>Reset all</button></div><div class="pf-keys">${keysHTML('')}</div>`:
    /* a group titled null is drawn without a card (Settings > Nova's studio and Nova API draw their own) */
    pfGroups(id).map(([t,rows])=>t===null?rows.map(r=>PF_ROW[r]()).join(''):(t?`<div class="pf-card-t">${t}</div>`:'')+`<div class="pf-card">${rows.map(r=>PF_ROW[r]()).join('')}</div>`).join(''))+'</div>';
  body.scrollTop=0;
  /* Nova's on/off switch sits in the head, by the name; its page has the Apply bar at the sheet's bottom */
  /* Settings > Nova's head: Set up Nova (the wizard again, round 71 A) beside the switch */
  el.querySelector('.pf-head .pf-hsw').innerHTML=id==='nova'?'<button class="mini nv-setup" data-act="nova-setup">Set up Nova</button>'+pfSwitch('nova','Nova on',SET.nova!==false):'';
  el.querySelector('.nv-abwrap')?.remove();body.classList.toggle('hasbar',id==='nova');
  if(id==='nova')el.querySelector('.pf-main').insertAdjacentHTML('beforeend','<div class="nv-abwrap"><div class="nv-ab" role="region" aria-label="Changes not applied" aria-hidden="true"><span class="ad"></span><div class="at"><b data-nv-abt></b><small data-nv-abs></small></div><button class="mini" data-act="nova-discard">Discard</button><button class="mini pri" data-act="nova-apply">Apply</button></div></div>');
  if(id!=='nova')novaPlayStop();
  if(id==='keys'){const i=ks.querySelector('input');i.value='';}
  if(id==='news')pfNews();
  if(id==='agents'){pfHooks();amRead();}
  /* a shell installed since Helm started shows up here (pfShells repaints the list when it changed) */
  if(id==='shells')shellsDetect();
  if(id==='nova'){novaStudioLoad();mcdLoad();novaListScroll();if(NOVA.fold)requestAnimationFrame(()=>{if(PF.el&&PF.cur==='nova'&&NOVA.fold)novaFoldGo(NOVA.fold);});}
  if(id==='novaapi')novaApiPaint();
  novaNavDot();
  pfButtons();
}
/* which: 'keys' opens Keyboard shortcuts, anything else Settings at the last section shown;
   now: opened from the keyboard, so it shows at once */
function openPrefs(which,now){
  if(dialogOpen)return;
  /* the old Google AI keys section is Nova API's keys now (round 69 E) */
  if(PF.last==='novakeys'){PF.last='novaapi';NOVA_API.go='keys';}
  /* a Nova draft kept from a forced close: Settings opens at Nova, with the Apply bar */
  if(which!=='keys'&&novaChanged().length)PF.last='nova';
  const id=which==='keys'?'keys':PF.last;
  if(PF.el){pfShow(id,!now);if(id==='keys')PF.el.querySelector('[data-keyq]').focus({preventScroll:true});return;}
  wnClose();closeMenu(true);closeCPop();hideGit();ccClose(true);mdClose(true);amClose(true);
  const focus=()=>PF.el&&(PF.cur==='keys'?PF.el.querySelector('[data-keyq]'):PF.el.querySelector('.pf-it[aria-current=true]')).focus({preventScroll:true});
  /* opened again while it fades out: the same sheet turns back from where it is (no second sheet or scrim) */
  if(PF.closing){const c=PF.closing;PF.closing=null;clearTimeout(c.t);
    PF.el=c.el;PF.scrim=c.sc;PF.back=c.back;$('#app').inert=true;pfShow(id,false);
    for(const x of [c.el,c.sc])x.classList.toggle('now',!!now);c.el.classList.remove('out');c.el.classList.add('on');c.sc.classList.add('on');focus();
    if(now)requestAnimationFrame(()=>{c.el.classList.remove('now');c.sc.classList.remove('now');});
    return;}
  PF.back=document.activeElement;
  const scrim=document.createElement('div');scrim.className='pf-scrim';
  const el=document.createElement('div');el.className='prefs';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');
  el.innerHTML=`<nav class="pf-nav" aria-label="Settings sections"><div class="pf-lights"><button class="x" data-close data-tip="Close (Esc)" aria-label="Close Settings"></button><span></span><span></span></div>`+
    `<label class="pf-search">${PF_IC.search}<input data-navq placeholder="Search" aria-label="Search settings" spellcheck="false" autocomplete="off"></label>`+
    pfSections().map(s=>(s.id==='keys'?'<hr>':'')+`<button class="pf-it" data-sec="${s.id}" aria-current="false" style="--c:${s.c}"><span class="sq">${PF_IC[s.ic]}</span>${esc(s.name)}${s.id==='nova'?'<span class="nd"></span>':''}</button>`).join('')+
    `</nav><div class="pf-main"><div class="pf-head"><h2></h2><span class="pf-hsw"></span><label class="pf-search" hidden>${PF_IC.search}<input data-keyq placeholder="Search shortcuts" aria-label="Search shortcuts" spellcheck="false" autocomplete="off"></label></div>`+
    `<div class="pf-body"></div><div class="toast" role="status"></div></div>`;
  const grip=document.createElement('div');grip.className='pf-grip';grip.setAttribute('aria-hidden','true');el.append(grip);pfGrip(el,grip);
  const sz=store.get(PF_SIZE);if(sz&&sz.w>=1024&&sz.h>=768){el.style.setProperty('--pfw',sz.w+'px');el.style.setProperty('--pfh',sz.h+'px');}
  PF.el=el;PF.scrim=scrim;
  scrim.addEventListener('click',()=>pfTryClose());
  el.addEventListener('click',pfClick);
  el.addEventListener('input',pfInput);
  el.addEventListener('change',pfChange);
  /* keys: nova.custom nova.keysave
     Ctrl+Enter in the box for your own words applies Nova's changes; Enter in a key field saves and tests the key, only
     when the user pressed it (e.isTrusted: never a made-up key event) */
  el.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.target.matches?.('[data-nv-custom]')){e.preventDefault();novaApplyDraft();return;}
    if(e.key==='Enter'&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.metaKey&&e.target.matches?.('[data-nova=key]')){e.preventDefault();if(e.isTrusted)novaSave(e.target);}});
  document.body.append(scrim,el);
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
  /* Nova's draft is never dropped or applied here (round 44 A review): Settings' own close asked first (pfTryClose) and
     emptied it on Discard; a close the user did not make with Settings' own close (the Control center, Ship, What's new,
     the tour, a question, an update, Nova's actions) keeps it in memory: one toast per kept draft, and the next open
     shows it with the Apply bar. A question still open is answered Keep editing */
  NOVA.ask?.done('keep');const kept=novaChanged().length>0;
  NOVA.confirm='';NOVA.kmsg='';WS.confirm=false;WS.msg='';WS.cls='';NOVA.done=false;clearTimeout(NOVA.doneT);novaPlayStop();
  const el=PF.el,sc=PF.scrim,back=PF.back;PF.el=PF.scrim=PF.back=null;PF.rec=PF.msg=null;cancelAnimationFrame(PF.raf);novaUsageStop();
  $('#app').inert=false;
  if(now){el.remove();sc.remove();}
  else{el.classList.add('out');el.classList.remove('on');sc.classList.remove('on');
    PF.closing={el,sc,back,t:setTimeout(()=>{if(PF.closing?.el===el)PF.closing=null;el.remove();sc.remove();},220)};}
  pfButtons();
  if(back?.isConnected&&back!==document.body)back.focus({preventScroll:true});
  if(kept&&!NOVA.keptSaid){NOVA.keptSaid=true;log.info('nova','draft kept',{changes:novaChanged().length});toast('Nova settings have changes not applied. Open Settings to apply them.',5000);}
  return true;
}
/* the buttons toggle: a second click on the one that opened the sheet closes it */
function togglePrefs(which){if(PF.el&&(PF.cur==='keys')===(which==='keys')){pfTryClose();return;}openPrefs(which);}
function pfInput(e){
  const t=e.target;
  if(t.matches('[data-keyq]')){PF.el.querySelector('.pf-keys').innerHTML=keysHTML(t.value);return;}
  if(t.matches('[data-navq]')){
    /* the left search finds a section by its words (and Keyboard shortcuts by any shortcut) and shows the first one found */
    const q=t.value.trim().toLowerCase();let first=null;
    for(const b of PF.el.querySelectorAll('.pf-it')){const s=PF_SECTIONS.find(x=>x.id===b.dataset.sec);
      const hit=!q||s.name.toLowerCase().includes(q)||s.k.includes(q)||(s.id==='keys'&&KEYS.some(g=>keysHere(g).some(it=>it.d.toLowerCase().includes(q))));
      b.classList.toggle('dim',!hit);if(hit&&!first)first=s.id;}
    if(q&&first&&first!==PF.cur)pfShow(first,false);
    return;}
  if(t.matches('[data-nv-custom]')){if(novaReady())novaEdit('custom',t.value.slice(0,NOVA_CUSTOM_MAX));return;}
  if(t.matches('[data-nv-dev]'))return;
  if(t.dataset.conv!=null){const r=SHIPCONV[+t.dataset.conv];if(!r)return;r[t.dataset.f]=t.type==='checkbox'?t.checked:t.value;convSave();ckPaint();return;}
  const k=t.dataset.set;if(!k)return;
  if(k==='size'){const n=+t.value;PF.el.querySelector('[data-out=size]').textContent=n+'px';cancelAnimationFrame(PF.raf);PF.raf=requestAnimationFrame(()=>setSize(n));return;}
  SET[k]=k==='history'?+t.value:t.value;applySettings(true);
}
/* a device picked (Settings > Nova's Listening), or Tell me when it is done's quiet hours' times: into the draft */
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
  const sec=t.closest('[data-sec]');if(sec){if(sec.dataset.sec!==PF.cur)pfShow(sec.dataset.sec,e.detail>0);if(PF.cur==='keys')PF.el.querySelector('[data-keyq]').focus({preventScroll:true});return;}
  const am=t.closest('[data-am-m]');if(am){amAllClick(am.dataset.amM);return;}
  if(novaStudioClick(t,e))return;
  const sw=t.closest('[data-sw]');
  if(sw){const k=sw.dataset.sw;
    if(k==='lite'||k==='detailedLogs'||k==='shiftSearch'){SET[k]=!SET[k];applySettings(true);}
    else if(k==='notify'){SET.notify=SET.notify===false;applySettings(true);}
    else if(k==='notifyText'){SET.notifyText=!SET.notifyText;applySettings(true);}
    else if(k==='claudeRow'){SET.claudeRow=SET.claudeRow===false;applySettings(true);}
    else if(k==='nova'){SET.nova=SET.nova===false;applySettings(true);}
    /* Nova's page: into the draft (Apply sets them) */
    else if(k==='novaShow'||k==='novaCaps'){const f=k==='novaShow'?'show':'caps';novaEdit(f,!novaDraft()[f]);}
    else if(k==='novaChime'||k==='novaDnd'||k==='novaQuiet'){const f={novaChime:'chime',novaDnd:'dnd',novaQuiet:'quiet'}[k];novaEdit(f,!novaDraft()[f]);}
    else if(k==='novaWake'){if(!sw.disabled)novaEdit('wake',!novaDraft().wake);}
    else if(k==='keytips'){KT.off=!KT.off;store.set(KT_KEY,KT.off?'0':'1');if(KT.off)keyTipsHide(true);pfSync();}
    else if(k==='updateStart'){const on=!UPS.on;UPS.on=on;pfSync();
      desktop.helm.updateSettings(on).catch(err=>{UPS.on=!on;pfSync();toast('Could not save the setting: '+(err.message||err));});}
    else if(k==='startAdmin'){
      /* the Helm app: one switch for the whole app, kept in its settings file and applied on the next launch */
      const on=!ADMIN.start;ADMIN.start=on;pfSync();
      ADMIN.saving=ADMIN.saving.then(()=>desktop.helm.setStartAdmin(on)).catch(err=>{ADMIN.start=!on;pfSync();toast('Could not save the setting: '+(err.message||err));});}
    return;}
  const sh=t.closest('[data-shell]');
  if(sh){const s=SHELLS.find(x=>x.id===sh.dataset.shell);if(s&&s.id!==defaultShell().id){store.set('canvas-terminal-shell',s.id);pfSync();pfShells();toast(s.name+' is now the default');}return;}
  const a=t.closest('[data-act]')?.dataset.act;
  /* a Google AI key's buttons act only on the user's own click (a script's click() or dispatchEvent is not trusted;
     use_helm refuses them too, NOVA_PRESS_NEVER; the user, 2026-12-13) */
  if(NOVA_KEY_ACTS.includes(a)&&!e.isTrusted)return;
  if(a==='shells-detect'){const b=t.closest('[data-act]');if(b.disabled)return;b.disabled=true;b.textContent='Looking…';
    shellsDetect().then(()=>{const now=PF.el?.querySelector('[data-act=shells-detect]');if(now){now.disabled=false;now.textContent='Detect again';}
      pfShells();toast(SHELLS.length+(SHELLS.length===1?' shell found':' shells found'));});return;}
  if(a==='logs')window.__TAURI__.core.invoke('log_open_folder').catch(()=>toast('Could not open the logs folder'));
  else if(a==='copylog')navigator.clipboard?.writeText(log.text()).then(()=>toast('Log copied')).catch(()=>toast('Copy was blocked'));
  else if(a==='updatenow')upCheckNow();
  else if(a==='openrepo')desktop.helm.openWeb(HELM_REPO).catch(e=>toast('Could not open: '+e.message));
  else if(a==='tour'){closePrefs(true);onbStart(true);}
  else if(a==='nova-setup'){closePrefs(true);nwzOpen({via:'settings'});}
  else if(a==='reset'){Object.assign(SET,SET_DEFAULT);applySettings(true);toast('Settings reset to defaults');}
  else if(a==='keys-reset'){HKB={};hkSaved();hkApply();PF.rec=PF.msg=null;hkPaint();toast('Shortcuts reset to defaults');}
  else if(a==='restart')restartApp();
  else if(a==='hooks-install')hooksInstall();
  else if(a==='hooks-uninstall')hooksUninstall();
  else if(a==='nova-save')novaSave(t);
  else if(a==='nova-test')novaTest(t.closest('[data-act]').dataset.id);
  else if(a==='nova-rm')novaRemoveAsk(t.closest('[data-act]').dataset.id);
  else if(a==='nova-rm-no'){NOVA.confirm='';novaKeysPaint();}
  else if(a==='nova-rm-yes')novaRemove(t.closest('[data-act]').dataset.id);
  else if(a==='nova-up')novaKeyUp(t.closest('[data-act]').dataset.id);
  else if(a==='nova-studio')desktop.helm.openLink(NOVA_AISTUDIO).catch(e=>toast('Could not open: '+e.message));
  else if(a==='nova-usage-studio')desktop.helm.openLink(NOVA_AISTUDIO_USAGE).catch(e=>toast('Could not open: '+e.message));
  else if(a==='nova-wake-retry')novaWakeFetch();
  else if(a==='nova-wake-folder')desktop.helm.novaWakeFolder().catch(e=>toast('Could not open the folder: '+(e?.message||e)));
  else if(a==='conv-add'||a==='conv-rm'||a==='conv-reset'){
    if(a==='conv-add')SHIPCONV.push({p:'',br:'main',before:'',twice:false});
    else if(a==='conv-rm')SHIPCONV.splice(+t.closest('[data-act]').dataset.i,1);
    else SHIPCONV=SHIP_DEFAULT.map(r=>({...r}));
    convSave();pfShow('ship',false);ckPaint();
    if(a==='conv-add')PF.el.querySelector('.ck-conv-row:last-child input')?.focus();}
}
/* keys: app.settings app.shortcuts app.escape
   Ctrl+, works everywhere except while a dialog asks something (and inside an HTML preview's frame, whose keys
   never reach Helm), terminals included. Ctrl+/ too, except in a terminal (agent windows included): there it
   stays the shell's (xterm sends it as Ctrl+_, undo), as the user decided. The key's position counts, so they also work on the Hebrew
   layout; but a key that types one of Helm's own text size signs (- = + 0) is that key (Ctrl+- on the German
   and Spanish layouts is on the Slash key and still makes the text smaller). While
   the sheet is open it holds the keyboard. Escape clears its search or closes it, Tab stays inside, and only
   the text size keys still reach Helm (the sheet follows them). True when the key was the sheet's. */
