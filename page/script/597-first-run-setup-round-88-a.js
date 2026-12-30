/* ==================== the first run's setup (round 88 A) ====================
   The installer only installs (the user, 2026-12-24). A new user gets this once, in the app: projects folder, agents,
   what Nova adds to them, Nova AI with her key, her voice, look and terminals. It is Nova AI's wizard (part 595) with other
   steps: the shell, the key flows and the voice picks are the same code. Agents' own settings change only when the user
   leaves the Agent extras step with Continue. SU_KEY: 'open' until it is finished, so a closed Nova shows it again. */
const SU_KEY='canvas-terminal-setup';
const SU={want:{hooks:true,mods:true,codex:true},is:{},t:0,tries:0};
const suSw=(k,on,l,dis)=>`<button class="tg" role="switch" data-su="${k}" aria-checked="${!!on}" aria-pressed="${!!on}" aria-label="${l}"${dis?' disabled':''}></button>`;
const suRow=(b,s,c)=>`<div class="nwz-row"><div class="lb"><b>${b}</b><small>${s}</small></div>${c}</div>`;
const suSeg=(k,l,cur,name)=>`<span class="nwz-seg" role="group" aria-label="${name}">${l.map(([v,n])=>`<button data-su="${k}" data-v="${esc(String(v))}" aria-pressed="${v===cur}">${esc(n)}</button>`).join('')}</span>`;
const SU_SIZES=[[13,'Small'],[16,'Normal'],[19,'Large']];
const suUses=id=>AIC.on.includes(id)&&aiHere(id);
/* the extras of the agents that are on: [key, title, line]; own: the user has copies of their own */
function suExtras(){
  const l=[];
  if(suUses('claude'))l.push(['hooks','Claude Code: live status and questions','Nova knows when Claude works, finishes or asks, and you answer with one click.'],
    ['mods','Claude Code: auto-model',SU.is.own?'You have your own copy. Nova leaves it alone.':'Picks the right Claude model and effort for each task, also outside Nova.']);
  if(suUses('codex'))l.push(['codex','Codex: live status and alerts','Nova knows when Codex works, finishes or needs you. In a team it also stops Codex agents from running the Git commands that belong to Nova, such as a commit or a push. Codex asks you once to allow it: choose to trust the hooks.']);
  return l;
}
function suExtrasBody(){
  const l=suExtras();
  if(!l.length)return `<div class="nwz-banner info"><div>Nothing to add.<small>${AIC.on.length?'OpenCode runs in Nova as it is.':'Turn on Claude Code or Codex in the step before to see what Nova can add.'}</small></div></div>`;
  return `<div class="card">${l.map(([k,b,s])=>suRow(b,s,k==='mods'&&SU.is.own?'':suSw(k,SU.want[k],b))).join('')}</div>
   <p class="note">Continue adds these to each agent's own settings, after a backup. You can take them out in Settings &gt; Agents.${suUses('open')?' OpenCode has nothing to add yet.':''}${suUses('codex')?' Auto-model works only in Claude Code.':''}</p>`;
}
const SU_STEPS=[
 {id:'folder',n:'Your projects',h:'Where are your projects?',l:'Nova lists every project in this folder on the left.',
  body:()=>`<div class="card">${suRow('Projects folder',`<span class="ks">${esc(rootPath)}</span>${REPOS.size?`<br>${REPOS.size} ${REPOS.size===1?'project':'projects'} found so far`:''}`,'<button class="nwz-btn sm" data-su="folder">Change folder...</button>')}</div>`,sum:()=>baseName(rootPath)||rootPath},
 {id:'agents',n:'AI agents',h:'Which AI agents do you use?',l:'Nova opens them in windows on your board. Install the ones you are missing.',
  body:()=>'<div class="card"><div class="ai-list" data-ai-list></div></div><p class="note">None is fine too: Nova is then a terminal.</p>'+(!AIS.some(a=>agFreeOn(a.id))?'':`<p class="note">${AG_FREE_SAY.n}. ${AG_FREE_SAY.s} You can turn this off in Settings &gt; Agents.</p>`),after:()=>aiPaint(),sum:()=>aiOn().map(a=>a.s).join(', ')||'Only terminals'},
 {id:'extras',n:'Agent extras',h:'Let Nova work with your agents',l:'So Nova can show what each one is doing and tell you when it needs you.',body:suExtrasBody,
  /* what is really in, not what is ticked */
  sum:()=>{const n=suExtras().filter(([k])=>k==='mods'&&SU.is.own||SU.is[k]).length;return n?n+' on':'None';}},
 {id:'nova',also:['key','web'],n:'Nova AI',h:'Meet Nova AI, the voice in Nova',l:'Talk to Nova in English or Hebrew. Nova AI opens windows, runs Claude and tells you when something needs you.',
  body:()=>`<div class="card">${suRow('Use Nova AI','You can turn her on later in Settings.',suSw('nova',SET.nova!==false,'Use Nova AI'))}</div>`+(SET.nova===false?'':nwzGKey()+(nwzKey()&&nwzKey().checked&&!nwzCan()?nwzWeb():'')),
  sum:()=>SET.nova===false?'Off':nwzKey()?'On, key saved':'On, needs a key'},
 {id:'voice',also:['alerts'],n:'Voice and alerts',h:'How Nova AI sounds and speaks up',l:'Pick a voice and what she tells you about without being asked.',off:()=>SET.nova===false,
  body:()=>nwzVoice()+nwzAlerts(),sum:()=>novaVName(novaPrefs().voice)+(nwzWakeOn()?', Hey Nova on':'')},
 {id:'look',n:'Look and terminals',h:'Make Nova yours',l:'These already have good defaults.',
  body:()=>`<div class="card">${suRow('Mode','Light, dark, or as Windows is set.',suSeg('mode',LOOK_OPTS.mode,SET.mode,'Mode'))}
   ${suRow('Style','Glass has soft colors behind it. Quiet and flat is plain.',suSeg('look',LOOK_OPTS.look,SET.look,'Style'))}
   ${suRow('Terminals','Agent windows too.',suSeg('term',LOOK_OPTS.term,SET.term,'Terminals'))}</div>
   <div class="card">${suRow('Text size','For all of Nova.',suSeg('size',SU_SIZES,SET.size,'Text size'))}
   <div class="nwz-row su-wrap"><div class="lb"><b>Terminal</b><small>New terminals open with this.</small></div><div class="su-chips">${SHELLS.map(s=>`<button class="chip" data-su="shell" data-v="${esc(s.id)}" aria-pressed="${s.id===defaultShell().id}">${esc(s.name)}</button>`).join('')}</div></div>
   ${suRow('Notifications','Windows tells you when an agent finishes or needs you.',suSw('notify',SET.notify!==false,'Notifications'))}
   ${IN_TAURI?suRow('Start as administrator','Windows asks once each time Nova starts.',suSw('admin',ADMIN.start,'Start as administrator'))+suRow('Check for updates','Asks GitHub once at start. Downloads only after you click.',suSw('update',UPS.on,'Check for updates')):''}</div>`,
  sum:()=>LOOK_OPTS.mode.find(o=>o[0]===SET.mode)?.[1]+', '+defaultShell().name},
 {id:'ready',n:'Ready',h:'Nova is ready',l:'All of this is in Settings if you change your mind.',
  body:()=>`<div class="sum">${SU_STEPS.slice(0,-1).map((s,i)=>s.off?.()?'':`<div class="r"><span class="l">${s.n}</span><span class="v">${esc(s.sum())}</span><button class="nwz-btn sm nwz-ghost" data-step="${i}">Change</button></div>`).join('')}</div>
   <div class="try">New here? <button class="lnk" data-su="tour">Show me around</button> takes a minute.</div>`,sum:()=>''}];

/* what is in already: the switches start from it, and on for what a new user has not decided */
async function suLook(){
  if(!IN_TAURI)return;
  const [h,m,c]=await Promise.allSettled([desktop.nova.hooksPlan(),desktop.nova.modsLook(),desktop.nova.codexHooksLook()]);
  SU.is={hooks:!!h.value?.installed,mods:!!m.value?.some(x=>x.state==='on'),own:!!m.value?.length&&m.value.every(x=>x.state==='own'),codex:!!c.value};
  suAgain('extras');
}
const suAgain=id=>{if(NWZ.su&&NWZ.el&&nwzHas(id))nwzGo(NWZ.i,0);};
/* Continue on the extras step: puts in or takes out only what differs, one after the other (they share one settings file) */
async function suApply(){
  if(!IN_TAURI){Object.assign(SU.is,SU.want);return;}
  const h=desktop.nova,want=SU.want,show=new Set(suExtras().map(x=>x[0])),bad=[];
  const run=async(k,n,on,off)=>{if(!show.has(k)||!!SU.is[k]===want[k])return;try{await(want[k]?on():off());SU.is[k]=want[k];}catch(e){bad.push(n);log.warn('agents','setup: extra not changed',{extra:k,reason:e?.message??String(e)});}};
  await run('hooks','live status for Claude Code',()=>h.hooksInstall(),()=>h.hooksUninstall());
  if(!SU.is.own)await run('mods','auto-model',()=>h.modsInstall(),()=>h.modsRemove());
  await run('codex','live status for Codex',()=>h.codexHooksSet(true),()=>h.codexHooksSet(false));
  if(NWZ.su&&NWZ.el){nwzRail();suAgain('ready');}
  if(bad.length)toast('Could not change '+bad.join(' and ')+'. Try again in Settings > Agents.',7000);
}

/* a click in the setup's own controls; true: handled (part 595's nwzClick asks first) */
function suClick(e){
  const b=e.target.closest('[data-su]');if(!b)return false;const k=b.dataset.su;
  /* what changes an agent's settings or starts Windows' prompt is the user's own click only */
  if(!e.isTrusted&&IN_TAURI&&!E2E_ROOT)return true;
  if(k in SU.want)SU.want[k]=!SU.want[k];
  else if(k==='nova'){SET.nova=SET.nova===false;applySettings(true);}
  else if(k==='notify'){SET.notify=SET.notify===false;applySettings(true);}
  else if(k in LOOK_OPTS){SET[k]=b.dataset.v;applySettings(true);}
  else if(k==='size'){SET.size=SET.tsize=+b.dataset.v;applySettings(true);}
  else if(k==='shell')store.set('canvas-terminal-shell',b.dataset.v);
  else if(k==='update'){const on=!UPS.on;UPS.on=on;desktop.nova.updateSettings(on).catch(x=>{UPS.on=!on;suAgain('look');toast('Could not save the setting: '+(x.message||x));});}
  else if(k==='admin'){const on=!ADMIN.start;ADMIN.start=on;ADMIN.saving=ADMIN.saving.then(()=>desktop.nova.setStartAdmin(on)).catch(x=>{ADMIN.start=!on;suAgain('look');toast('Could not save the setting: '+(x.message||x));});}
  else if(k==='folder'){suFolder();return true;}
  else if(k==='tour'){SU.tour=true;nwzEnd('done');return true;}
  else if(k==='back'){suBack();return true;}
  nwzGo(NWZ.i,0);NWZ.el?.querySelector(`[data-su="${k}"]${b.dataset.v!=null?`[data-v="${CSS.escape(b.dataset.v)}"]`:''}`)?.focus({preventScroll:true});
  return true;
}
async function suFolder(){
  if(!IN_TAURI){toast('The demo shows sample files only');return;}
  let p;try{p=await desktop.nova.clonePick(rootPath,true);}catch(e){toast('Could not open the folder picker: '+(e.message||e),5000);return;}
  if(p&&FS.norm(p)!==FS.norm(rootPath)){setRoot(p);setTimeout(()=>suAgain('folder'),1500);}
  suAgain('folder');
}
/* the board (an install's terminal) with a button back */
function suAway(){NWZ.el.classList.add('away');dialogOpen=false;}
function suBack(){if(!NWZ.el?.classList.contains('away'))return;NWZ.el.classList.remove('away');dialogOpen=true;NWZ.el.querySelector('[data-go=next]').focus({preventScroll:true});}

function suOpen(){
  if(!nwzOpen({su:true,via:'setup'}))return false;
  store.set(SU_KEY,'open');Object.assign(SU,{want:{hooks:true,mods:true,codex:true},is:{},tour:false});
  if(IN_TAURI)desktop.nova.setupSeen().catch(e=>log.warn('agents','setup not noted',{reason:e?.message??String(e)}));
  /* what is on this PC starts turned on */
  if(!store.get(AI_ASKED))aiLook(true).then(()=>{if(!NWZ.su||!NWZ.el)return;AIC.on=AIS.map(a=>a.id).filter(aiHere);AIC.first=AIC.on[0]||'';store.set(AI_ASKED,1);aiSaved();suAgain('extras');});
  else aiLook(true);
  suLook();return true;
}
/* finished: the tour when asked for, else the agent that opens first */
function suDone(){
  for(const k of [SU_KEY,ONB_KEY,NWZ_KEY])store.set(k,1);
  if(SU.tour)onbStart(true);else if(AIC.first)aiOpenFirst();
}
/* a new user, or a setup that was left open; waits (bounded) while a question is up. Never under automation (the caller) */
function suMaybe(isNew){
  if(!isNew&&store.get(SU_KEY)!=='open')return;
  if(!suOpen()&&++SU.tries<=NWZ_TRIES)SU.t=setTimeout(()=>suMaybe(isNew),NWZ_WAIT);
}
