/* ==================== Nova AI's setup wizard (round 71 A, the user's pick 2026-12-13: mockups/round71/a-setup-wizard.html) ====================
   A stepped sheet, one topic per screen: Meet Nova AI, Google AI key, Web search, Voice and personality, Hey Nova and alerts,
   Ready. A step list on the left; Skip this step, Set up later, Back and Continue everywhere; nothing is required and
   everything is also in Settings > Nova AI and Nova AI keys and usage. A new user meets Nova AI in the first run's setup (part 597), which
   runs this same wizard with its own steps; this one opens from Settings > Nova AI's Set up Nova AI and from a click on
   NOVA AI with no key (at the Google AI key step).
   It reuses the existing flows, never a copy: the Google key through novaAddTested (Save and test, Paste read by Rust,
   nova_key_paste), whose test now also asks whether the key can search the web (novaTestKey, novaKeySearch: one small
   request; Rust keeps the answer per key id); the Tavily key through novaWebSave and novaWebTest (WS); voice, personality
   and humor through novaSet, Hey Nova through novaWakeSet, the five events through their SET keys (dgTellMode) and
   applySettings: saved at once, as Nova AI's own nova_settings does, so a Settings draft keeps its touched fields. Hear it
   and Play play what is saved here (novaPlay(key, over)). The key buttons act only on the user's own click or key
   (e.isTrusted) and use_app refuses them ([data-nwz-key] in NOVA_PRESS_NEVER). The key fields are password fields,
   emptied at once on Save; only the last four characters ever show. The orb is Nova AI's resting star (novaStarPoints) on its
   own canvas, drawn at 30 frames a second only while the wizard shows (one still frame with reduced motion).
   Logs: shown (via), how it ended and the step, counts; never a key, a voice or a choice. */
const NWZ_KEY='canvas-terminal-nova-setup',NWZ_WAIT=3000,NWZ_TRIES=20;
const NWZ={el:null,i:0,dir:1,done:new Set(),skipped:new Set(),res:{},adding:false,adding2:false,later:false,busy:false,back:null,via:'',orb:null,greet:0,t:0,tries:0,su:false};
const NWZ_SVG=p=>`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const NWZ_IC={
 play:'<svg viewBox="0 0 10 10"><path d="M2.5 1.5v7l6-3.5z" fill="currentColor"/></svg>',
 check:'<svg viewBox="0 0 12 12"><path d="M2.5 6.4 5 8.8l4.6-5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 paste:'<svg viewBox="0 0 14 14"><rect x="3" y="2.5" width="8" height="10" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.2 2.5V1.8h3.6v.7" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
 lock:'<svg viewBox="0 0 14 14"><rect x="2.5" y="6" width="9" height="6.5" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.6 6V4.4a2.4 2.4 0 0 1 4.8 0V6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
 talk:NWZ_SVG('<path d="M3 4.5h10v6H8l-3 2.5v-2.5H3z"/>'),act:NWZ_SVG('<rect x="2" y="3" width="5" height="10" rx="1.2"/><rect x="9" y="3" width="5" height="10" rx="1.2"/>'),
 claude:NWZ_SVG('<path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4"/>'),card:NWZ_SVG('<rect x="2.5" y="3" width="11" height="10" rx="1.6"/><path d="M5 6.5h6M5 9h4"/>'),
 bell:NWZ_SVG('<path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.2H3zM6.6 13.6a1.5 1.5 0 0 0 2.8 0"/>'),time:NWZ_SVG('<circle cx="8" cy="8.5" r="5"/><path d="M8 6v2.7l1.8 1.2M6.5 2h3"/>'),
 web:NWZ_SVG('<circle cx="8" cy="8" r="5.6"/><path d="M2.4 8h11.2M8 2.4c1.8 2 1.8 9.2 0 11.2M8 2.4c-1.8 2-1.8 9.2 0 11.2"/>'),ask:NWZ_SVG('<path d="M8 2.2 13 4v4c0 3-2.3 5-5 5.8C5.3 13 3 11 3 8V4z"/><path d="M6 8l1.5 1.5L10.3 6.6"/>')};
const NWZ_CAPS=[
 ['talk','var(--gold)','Talks with you','English or Hebrew, by voice. Click NOVA AI or say Hey Nova.','Hey Nova, what needs me?'],
 ['act','var(--blue)','Acts in Nova','Every shortcut, windows, files and search.','Put my windows side by side.'],
 ['claude','var(--claude)','Runs Claude sessions','Opens Claude with your instructions and tracks it. Never answers Claude for you.','Open Claude in nebula-app and fix the failing test.'],
 ['card','var(--purple)','Shows cards','She says the short version; the card holds the rest.','Make a checklist for the release.'],
 ['bell','var(--orange)','Tells you what happened','Claude finished, failed or needs you, CI and deploys. You pick for each.','Claude needs you in nova.'],
 ['time','var(--yellow)','Timers and reminders','A chip counts down in her dock.','Remind me at four to call Dana.'],
 ['web','var(--teal)','Answers from the web','With sources on a card. Nova sets up the search to fit your key.','What changed in Node 24?'],
 ['ask','var(--green)','Asks before it matters','Deleting, pasting into a terminal and stopping need your spoken yes.','Delete notes.txt.']];
/* the round's defaults-only subset of Settings > Nova AI's voices (all 30 stay in Settings), with its short descriptions */
const NWZ_VOICES=[['charon','Charon','Male','Informative and steady, low pitch'],['kore','Kore','Female','Firm, direct and authoritative'],
 ['puck','Puck','Male','Upbeat, energetic and cheerful'],['aoede','Aoede','Female','Breezy, light and relaxed'],
 ['sulafat','Sulafat','Female','Warm, inviting and comforting'],['pulcherrima','Pulcherrima','Neutral','Forward, confident and direct']];
/* the personalities as the round words them (NOVA_PERSONAS' ids), with their sample lines */
const NWZ_PERSONAS=[
 ['plain','Straight','Short, clear answers, no frills.','Good morning. Two Claude windows are waiting for you, and nova has three changes not committed.'],
 ['wise','Wisecracker','Funny jabs and sarcasm. Teases you, never the people you work with.','Morning, sunshine. Two Claude windows have been staring at you like abandoned puppies. Bold strategy.'],
 ['butler','Butler AI','Calm, polished, dry wit.','Good morning, sir. Two Claude sessions await your attention. Shall I bring them up?'],
 ['coach','Coach','Upbeat and encouraging. Keeps you moving.',"Good morning! Two Claude windows are ready and nova has three changes to ship. Let's go!"],
 ['custom','Your own','Describe how Nova AI should talk, in your own words.','(Nova AI answers the way your description says.)']];
const NWZ_STEPS=[
 {id:'meet',n:'Meet Nova AI',h:'Meet Nova AI, the voice inside Nova',l:'Talk to Nova instead of hunting for the button. Nova AI does what you ask, puts the long version on a card, and tells you when your work needs you.',body:()=>nwzMeet()},
 {id:'key',n:'Google AI key',h:'Give Nova AI a Google AI key',l:'Nova AI talks through Google Gemini, on your own key. Any key works. When you test it, Nova also checks whether it can search the web, so you do not need to know what kind of key you have.',body:()=>nwzGKey()},
 {id:'web',n:'Web search',h:'Let Nova AI look things up',l:'Your Google key cannot search the web, so Nova AI uses Tavily, a web search service, for that. A free key takes a minute.',body:()=>nwzWeb()},
 {id:'voice',n:'Voice and personality',h:'How Nova AI sounds and talks',l:'Pick a voice and a personality. You can change both any time, or just ask her: "Hey Nova, be a butler".',body:()=>nwzVoice()},
 {id:'alerts',n:'Hey Nova and alerts',h:'When Nova AI listens and speaks up',l:'Wake her with your voice, and choose what she tells you about without being asked.',body:()=>nwzAlerts()},
 {id:'ready',n:'Ready',h:'Nova AI is set up',l:'Here is what you chose. All of it is in Settings > Nova AI and Nova AI keys and usage.',body:()=>nwzReady()}];
/* the first run's setup (part 597) runs this wizard with its own steps; a step there may hold several of these (also) */
const nwzList=()=>NWZ.su?SU_STEPS:NWZ_STEPS;
const nwzIs=(s,id)=>s.id===id||!!s.also?.includes(id);
const nwzHas=id=>nwzIs(nwzList()[NWZ.i],id);
const nwzMark=id=>{const i=nwzList().findIndex(s=>nwzIs(s,id));NWZ.done.add(i);NWZ.skipped.delete(i);};
/* passed over: web search when the key can do it, the setup's Nova AI steps while she is off */
const nwzPass=s=>!!s&&(s.id==='web'&&nwzCan()||!!s.off?.());
/* the plain result of a key test: it works, and whether it can search the web (the test decides; the user need not know
   the key's kind). unknown: the check got no answer that says */
const NWZ_RESULT={yes:{t:'Key works. Web search: yes.',s:'Nova AI answers from the web with Google Search. No other key needed.'},
  no:{t:'Key works. This key cannot search the web, so Nova AI uses a free Tavily key for that.',s:'Talking, acting, cards and alerts all work. Google refuses web search on some keys, such as keys without billing.'},
  unknown:{t:'Key works.',s:'Nova could not check whether it can search the web. Test it again in Settings > Nova AI keys and usage.'}};
const NWZ_REFUSED='Google refused this key. Copy it again from AI Studio and paste it here.';

/* ---- state read from the flows it reuses ---- */
/* the key in use (the first one Rust lists that can be read) as the wizard shows it: label, last four, search ('yes', 'no',
   'unknown'), checked (a test said), fail (a test that did not say it works) */
function nwzKey(){
  const k=(NOVA.keys||[]).find(x=>!x.missing&&!x.unreadable);if(!k)return null;
  const r=NWZ.res[k.id],s=r?.search||(k.search===true?'yes':k.search===false?'no':'unknown');
  return {id:k.id,label:k.label,last4:k.last4,search:s,checked:!!r||s!=='unknown',fail:r?.fail||''};
}
/* the Tavily key when it works (WS: Rust's view and the last check) */
const nwzTav=()=>wsLane()==='ok'?{last4:String(WS.view?.last4||''),check:WS.check}:null;
const nwzCan=()=>nwzKey()?.search==='yes';
async function nwzKeys(){
  if(!IN_TAURI){NOVA.keys=NOVA.keys||NOVA_DEMO_KEYS();return;}
  try{NOVA.keys=await desktop.nova.novaKeys();}catch(e){NOVA.keys=NOVA.keys||[];log.warn('nova','setup: keys could not be read',{reason:novaCode(e)});}
}
async function nwzLoad(){
  await Promise.allSettled([nwzKeys(),IN_TAURI?novaPrefsRead():null,IN_TAURI?novaWakeRead():null,novaWebRead()]);
  if(!NWZ.el)return;
  if(nwzKey()?.checked)nwzMark('key');
  if(nwzTav()&&!NWZ.su)nwzMark('web');
  if(!NWZ.later)nwzGo(NWZ.i,0);
}

/* ---- opening and closing ---- */
/* opens the wizard (at: the step; via: settings, nova; su: the first run's setup, part 597); true when it shows */
function nwzOpen({at=0,via='settings',su=false}={}){
  if(NWZ.el){if(NWZ.su)return true;nwzGo(at,at<NWZ.i?-1:1);return true;}
  if(ONB||dialogOpen)return false;
  closePrefs(true);closeShip(true);ckPanel(false,true);closeMenu(true);
  NWZ.back=document.activeElement;dialogOpen=true;
  Object.assign(NWZ,{i:0,dir:1,done:new Set(at>0?[0]:[]),skipped:new Set(),res:{},adding:false,adding2:false,later:false,busy:false,via,greet:0,su});
  const el=document.createElement('div');el.className='nwz'+(su?' su':'');
  el.innerHTML=`<div class="nwz-dim"></div><div class="wz glass" role="dialog" aria-modal="true" aria-label="${su?'Set up Nova':'Set up Nova AI'}">
  <aside class="nwz-rail"><div class="orb" data-nwz="orb"></div><h2>${su?'Set up Nova':'Set up Nova AI'}</h2>${su?'':'<p class="sub">About three minutes. Nothing here is required to use Nova.</p>'}<ol class="steps" data-nwz="steps"></ol>
   <div class="later"><button class="nwz-btn nwz-ghost sm" data-go="later" style="padding-left:6px">${su?'Skip to the end':'Set up later'}</button><p>${su?'You can change everything later in Settings.':'Everything here is also in Settings &gt; Nova AI and Nova AI keys and usage.'}</p></div></aside>
  <section class="main"><div class="mh"><div class="k" data-nwz="k"></div><h3 data-nwz="t"></h3><p data-nwz="l"></p></div><div class="mb" data-nwz="mb"></div>
   <div class="mf"><button class="nwz-btn nwz-ghost" data-go="back">Back</button><span class="sp"></span><button class="nwz-btn nwz-ghost" data-go="skip">Skip this step</button><button class="nwz-btn pri" data-go="next">Continue</button></div></section></div>${su?'<button class="nwz-btn pri su-back" data-su="back">Back to the setup</button>':''}`;
  NWZ.el=el;document.body.appendChild(el);
  el.addEventListener('click',nwzClick);
  document.addEventListener('keydown',nwzKey2,true);
  if(!su)nwzOrbStart();
  nwzGo(at,1);
  el.querySelector('[data-go=next]').focus({preventScroll:true});
  log.info('nova','setup shown',{via,step:at+1});
  nwzLoad();
  return true;
}
/* how: done, later, skipped (Esc on the later screen), covered (a question took its place) */
function nwzEnd(how){
  if(!NWZ.el)return;
  const el=NWZ.el;NWZ.el=null;NWZ.later=false;
  document.removeEventListener('keydown',nwzKey2,true);
  nwzOrbStop();novaPlayStop();el.remove();
  dialogOpen=false;if(!NWZ.su)store.set(NWZ_KEY,1);
  log.info('nova','setup '+how,{step:NWZ.i+1,done:NWZ.done.size,skipped:NWZ.skipped.size});
  const b=NWZ.back;NWZ.back=null;
  if(front?.term)front.term.focus();else if(b?.isConnected)b.focus?.({preventScroll:true});
  const su=NWZ.su;NWZ.su=false;if(su&&how==='done')suDone();
}

/* ---- painting ---- */
const nwzQ=n=>NWZ.el?.querySelector(`[data-nwz="${n}"]`);
function nwzRail(){
  const box=nwzQ('steps');if(!box)return;
  box.innerHTML=nwzList().map((s,i)=>{const d=NWZ.done.has(i),k=NWZ.skipped.has(i),cov=s.id==='web'&&nwzCan(),off=!!s.off?.();
    return `<li><button class="${d||cov?'done':k?'skipped':''}" data-step="${i}"${off?' disabled':''} ${i===NWZ.i&&!NWZ.later?'aria-current="step"':''}><span class="n">${d||cov?NWZ_IC.check:i+1}</span>${s.sum?`<span class="su-t">${s.n}${d||k||off?`<small>${esc(off?'Nova AI is off':s.sum())}</small>`:''}</span>`:s.n}${cov?'<span class="st">Covered by your key</span>':k&&!s.sum?'<span class="st">Skipped</span>':''}</button></li>`;}).join('');
}
/* shows step i (dir: 1 forward, -1 back, 0 the same step again, with no motion); the web step is passed over when the key
   can search */
function nwzGo(i,dir){
  if(!NWZ.el)return;
  const L=nwzList();while(dir&&nwzPass(L[i]))i+=dir>0?1:-1;
  NWZ.later=false;NWZ.i=Math.max(0,Math.min(L.length-1,i));NWZ.dir=dir;
  const s=L[NWZ.i],last=NWZ.i===L.length-1,el=NWZ.el,mb=nwzQ('mb');
  nwzQ('k').textContent=last?'Done':`Step ${NWZ.i+1} of ${L.length}`;nwzQ('t').textContent=s.h;nwzQ('l').textContent=s.l;
  /* a field being typed into keeps its key: the step is drawn again only when the field is empty */
  const f=mb.querySelector('input[type=password]');
  if(!(dir===0&&f&&f.value&&document.activeElement===f)){mb.className='mb'+(dir<0?' back':dir===0?' still':'');mb.innerHTML=s.body();if(dir!==0)mb.scrollTop=0;s.after?.();}
  el.querySelector('[data-go=back]').style.visibility=NWZ.i?'visible':'hidden';
  el.querySelector('[data-go=skip]').style.display=NWZ.i===0||last||NWZ.su?'none':'';
  el.querySelector('[data-go=next]').textContent=last?'Start using Nova':NWZ.i===0&&!NWZ.su?'Set up Nova AI':'Continue';
  nwzRail();
}
/* Set up later: with no key it asks first (the mockup's screen); with a key nothing is left that stops Nova AI, so it closes */
function nwzLater(){
  if(!NWZ.el)return;
  if(NWZ.su){if(NWZ.i===SU_STEPS.length-1)nwzEnd('done');else nwzGo(SU_STEPS.length-1,1);return;}
  if(NWZ.later||nwzKey()){nwzEnd('later');return;}
  NWZ.later=true;
  nwzQ('t').textContent='Set up later?';nwzQ('l').textContent='Nova AI stays off until she has a key. Click NOVA AI at the top, or open Settings > Nova AI, to come back here.';
  nwzQ('k').textContent='';nwzQ('mb').innerHTML='';
  const el=NWZ.el;el.querySelector('[data-go=next]').textContent='Close';el.querySelector('[data-go=skip]').style.display='none';el.querySelector('[data-go=back]').style.visibility='visible';
  nwzRail();el.querySelector('[data-go=next]').focus({preventScroll:true});
}
function nwzMeet(){
  return `<div class="caps">${NWZ_CAPS.map(([ic,c,t,d,q])=>`<div class="nwz-cap" style="--c:${c}"><span class="ic">${NWZ_IC[ic]}</span><b>${t}</b><span>${d}</span><q>${q}</q></div>`).join('')}</div>
  <p class="foot-note">Nova AI is part of Nova, not a separate app, and acts only inside Nova. Set her up now or later: Nova works the same without her.</p>`;
}
const nwzLink=(act,href,label)=>IN_TAURI?`<button class="nwz-btn sm ext" data-act="${act}">${label}</button>`:`<a class="nwz-btn sm ext" href="${href}" target="_blank" rel="noopener">${label}</a>`;
function nwzGKey(){
  const k=nwzKey(),show=k&&!NWZ.adding;
  let box='';
  if(show){
    if(k.fail)box=`<div class="saved part"><span class="dot" style="--c:var(--orange)"></span><div class="t">Key saved. ${esc(k.fail.replace(/[.]?$/,'.'))}<small>Saved as ${esc(k.label)} <span class="ks">...${esc(k.last4)}</span>. Test it again in Settings &gt; Nova AI keys and usage.</small></div><button class="nwz-btn sm" data-act="gtest" data-nwz-key>Test</button><button class="nwz-btn sm" data-act="rekey" data-nwz-key>Use another key</button></div>`;
    else if(!k.checked)box=`<div class="saved part"><span class="dot" style="--c:var(--teal)"></span><div class="t">Key saved.<small>Test it so Nova can check whether it can search the web. Saved as ${esc(k.label)} <span class="ks">...${esc(k.last4)}</span>.</small></div><button class="nwz-btn sm" data-act="gtest" data-nwz-key>Test</button><button class="nwz-btn sm" data-act="rekey" data-nwz-key>Use another key</button></div>`;
    else{const r=NWZ_RESULT[k.search],can=k.search==='yes';
      box=`<div class="saved${can?'':' part'}"><span class="dot" style="--c:${can?'var(--green)':'var(--teal)'}"></span><div class="t">${r.t}<small>${r.s} Saved as ${esc(k.label)} <span class="ks">...${esc(k.last4)}</span>.</small></div><button class="nwz-btn sm" data-act="rekey" data-nwz-key>Use another key</button></div>`+
        (k.search==='no'?'<p class="nx">Next: a free Tavily key, so Nova AI can look things up.</p>':'');}
  }else box=`<div class="kf">${nwzLink('studio',NOVA_AISTUDIO,'Open AI Studio')}<button class="nwz-btn sm" data-act="gpaste" data-nwz-key>${NWZ_IC.paste} Paste</button><input class="inp" type="password" data-nwz-f="gk" placeholder="Paste your Google AI key" aria-label="Google AI key" spellcheck="false" autocomplete="off"><button class="nwz-btn pri sm" data-act="gsave" data-nwz-key>Save and test</button></div>
   <div class="nwz-msg" data-nwz="gmsg" role="status"></div>`;
  return `<div class="gives"><div><b>Talk and act</b>Voice, every shortcut, Claude sessions</div><div><b>Cards and alerts</b>Timers, checklists, what needs you</div><div><b>Web search</b>Nova checks it when you test the key</div></div>
  <div class="getkey"><ol><li><i>1</i>Open AI Studio</li><li><i>2</i>Click Create API key, then copy it</li><li><i>3</i>Paste it here and test it</li></ol>${box}
   <div class="kept">${NWZ_IC.lock}Kept in Windows Credential Manager. Nova never shows it again, only its last four characters.</div></div>
  <p class="foot-note">Google sets each key's limits. On its free tier Google may use what you say to improve its products.</p>`;
}
function nwzWeb(){
  if(!nwzKey())return `<div class="nwz-banner info"><span class="dot" style="--c:var(--orange);margin-top:5px"></span><div>Add a Google key first.<small>When Nova tests it, it checks whether the key can search the web. Only if it cannot, Nova AI needs a free Tavily key, and this step asks for it.</small></div></div><button class="nwz-btn sm" data-step="1">Back to the Google key</button>`;
  const flow=`<div class="flow"><div class="fb"><b>You ask</b>"Hey Nova, what is new in Tauri 2.2?"</div><span class="ar"></span>
   <div class="fb"><b>Nova AI searches</b>With Tavily. Only the search words leave Nova, never your files, terminals or keys.</div><span class="ar"></span>
   <div class="fb"><b>An answer card</b>The short answer out loud; sources on the card, under a line that says Tavily found them.</div></div>`;
  const t=NWZ.adding2?null:nwzTav();
  let tav;
  if(t){const c=t.check,lim=c?.limit||1000,used=c?.used??null,p=used!=null&&lim?Math.max(0,Math.min(100,used/lim*100)):0;
    tav=`<div class="saved"><div class="ring" style="--p:${p.toFixed(1)}"><span>${used!=null?esc(wsK(used)):''}</span></div><div class="t">Tavily key works <span class="ks">tvly-...${esc(t.last4)}</span><small>${used!=null?`${esc(wsNum(used))} of ${esc(wsNum(lim))} free searches used this month. `:''}One search, one credit.</small></div><button class="nwz-btn sm" data-act="retav" data-nwz-key>Use another key</button></div>`;}
  else tav=`<div class="kf">${nwzLink('tavsite',WS_SITE,'Open tavily.com')}<button class="nwz-btn sm" data-act="tpaste" data-nwz-key>${NWZ_IC.paste} Paste</button><input class="inp" type="password" data-nwz-f="tk" placeholder="Paste your Tavily key (tvly-...)" aria-label="Tavily key" spellcheck="false" autocomplete="off"><button class="nwz-btn pri sm" data-act="tsave" data-nwz-key>Save and test</button></div><div class="nwz-msg" data-nwz="tmsg" role="status"></div>`;
  return (NWZ.su?'':flow)+`<div class="lane"><h4><span class="nwz-tl">T</span>Tavily <span class="pill no">Free, no card</span></h4>
   <p>1,000 free searches a month. Sign up at tavily.com, copy the API key from your dashboard (it starts with tvly-) and paste it here. Skip it and Nova AI still talks and acts; she just says she cannot look things up.</p>${tav}
   <div class="kept">${NWZ_IC.lock}Kept in Windows Credential Manager, like the Google key.</div></div>`;
}
const nwzPrefs=()=>({...novaPrefs()});
const nwzPName=id=>(NWZ_PERSONAS.find(p=>p[0]===id)||NWZ_PERSONAS[0])[1];
function nwzVoice(){
  const p=nwzPrefs(),pr=NWZ_PERSONAS.find(x=>x[0]===p.persona)||NWZ_PERSONAS[0];
  const rows=NWZ_VOICES.map(([id,n,g,d],i)=>`<div class="vrow" role="button" tabindex="0" aria-pressed="${p.voice===id}" data-nv-v="${id}"><button class="pl" data-act="nova-play" data-tip="Play a sample" aria-label="Play ${n}">${NWZ_IC.play}<span class="bars"><i></i><i></i><i></i></span></button><span><span class="nm">${n}</span>${i===0?' <span class="pill blue">Default</span>':''}<span class="ds">${d}</span></span><span class="g">${g}</span></div>`).join('');
  return `<div class="two"><div class="col"><h5>Voice</h5><div data-nwz="vl">${rows}</div><p class="note">All 30 of Google's voices are in Settings &gt; Nova AI.</p></div>
   <div class="col"><h5>Personality</h5><div class="pers">${NWZ_PERSONAS.map(([id,n,d])=>`<button aria-pressed="${p.persona===id}" data-nwz-p="${id}"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
   <div class="hum">Humor <span class="nwz-seg">${NOVA_HUMOR.map((h,i)=>`<button aria-pressed="${i===p.humor}" data-nwz-h="${i}">${h}</button>`).join('')}</span></div></div></div>
   <div class="sample"><div class="q"><small>${esc(novaVName(p.voice))}, ${pr[1]}</small><span>"${esc(pr[3])}"</span></div><button class="nwz-btn sm" data-act="nova-hear">${NWZ_IC.play} <span class="hl">Hear it</span></button></div>
   <div class="nwz-msg wait" data-nwz="vmsg"></div>`;
}
const nwzWakeOn=()=>IN_TAURI&&!!NWK.on;
function nwzAlerts(){
  const ev=NOVA_TELL.map(([k,e,c,d])=>{const n=NOVA_F[k][0],v=dgTellMode(e);
    return `<div class="ev"><div class="lb"><b><span class="dot" style="--c:${c}"></span>${n}</b><small>${d}</small></div><span class="nwz-seg" role="group" aria-label="${n}">${NOVA_TELL_V.map(([x,l])=>`<button aria-pressed="${x===v}" data-nwz-ev="${k}" data-v="${x}">${l}</button>`).join('')}</span></div>`;}).join('');
  return `<div class="card"><div class="nwz-row"><div class="lb"><b>Wake on "Hey Nova"</b><small>Say it to start a talk, also while Nova is in the background; Nova comes to the front. Nova downloads the small listening model (about 3.3 MB) once. Until you say it, nothing you say leaves this PC. Words that sound like it can start a talk too.${IN_TAURI?'':' This demo has no microphone.'}</small></div><button class="tg" data-nwz="wake" aria-pressed="${nwzWakeOn()}" aria-label="Wake on Hey Nova"${IN_TAURI?'':' disabled'}></button></div></div>
   <div class="sec">What Nova AI tells you</div><div class="card">${ev}</div>
   <p class="note">Nothing: it only shows in While you were away. Chime: a sound and a glow. Speak: the chime, and Nova AI says it, also outside a talk. Do not disturb and quiet hours are in Settings &gt; Nova AI.</p>`;
}
function nwzReady(){
  const k=nwzKey(),t=nwzTav(),p=nwzPrefs(),wake=nwzWakeOn();
  const SHORT=['Claude finished','Claude failed','Claude needs you','CI and deploys','Timers'];
  const said=NOVA_TELL.map(([,e],i)=>[SHORT[i],dgTellMode(e)]).filter(x=>x[1]!=='off').map(x=>`${x[0]} (${x[1]})`).join(', ');
  const web=k?.search==='yes'?'Covered by your Google key':t?'Tavily, 1,000 free searches a month':'<span class="faint">Not set. Nova AI can talk but not look things up.</span>';
  const kv=k?`${esc(k.label)} <span class="ks">...${esc(k.last4)}</span>, ${k.search==='yes'?'works, can search the web':k.search==='no'?'works, cannot search the web':k.fail?'saved, not working yet':'saved'}`:
    '<span class="pill warn">Skipped</span> <span class="faint">Nova AI needs a key to talk. Add it in Settings &gt; Nova AI keys and usage.</span>';
  return `<div class="sum">
   <div class="r"><span class="l">Google AI key</span><span class="v">${kv}</span></div>
   <div class="r"><span class="l">Web search</span><span class="v">${web}</span></div>
   <div class="r"><span class="l">Voice</span><span class="v">${esc(novaVName(p.voice))}, ${nwzPName(p.persona)}, humor ${NOVA_HUMOR[p.humor].toLowerCase()}</span></div>
   <div class="r"><span class="l">Hey Nova</span><span class="v">${wake?'On':'Off. Click NOVA AI to talk.'}</span></div>
   <div class="r"><span class="l">Nova AI tells you</span><span class="v">${said||'Nothing out loud'}</span></div></div>
   ${k?`<div class="try">Try it now: click <b>NOVA AI</b> at the top${wake?', or say <q>Hey Nova, what needs me?</q>':'.'}</div>`:'<div class="try">Whenever you are ready, click <b>NOVA AI</b> at the top: it opens the key step again.</div>'}`;
}

/* ---- the key flows (the user's own click or key only) ---- */
const nwzSay=n=>(t,c)=>{const m=nwzQ(n);if(m){m.textContent=t;m.className='nwz-msg'+(c?' '+c:'');}};
/* Save and test, or Paste (Rust reads the clipboard): novaAddTested, one rule with Settings and the tour */
async function nwzGSave(paste){
  if(NWZ.busy||NOVA.busy)return;
  const f=NWZ.el?.querySelector('[data-nwz-f=gk]'),say=nwzSay('gmsg');
  let key=paste?'':f?.value||'';if(f)f.value='';
  if(!paste&&novaBlank(key)){key='';say('Paste a key first.','bad');return;}
  const had=(NOVA.keys||[]).length,label=had?'':'Personal';
  NWZ.busy=NOVA.busy=true;say('Saving...','wait');let outcome='not saved';
  try{
    const r=await novaAddTested(label,key,()=>say('Testing the key with Google...','wait'),{paste,checking:()=>say('Checking whether it can search the web...','wait')});key='';
    if(r.removed){outcome='refused';say(NWZ_REFUSED,'bad');}
    else{
      outcome=r.ok?'works':'kept';
      if(IN_TAURI)await nwzKeys();
      /* a key added with Use another key goes first, so Nova AI uses it (the up arrow's own path) */
      await nwzFirst(r.k.id);
      NWZ.res[r.k.id]=r.ok?{search:r.search||'unknown'}:{search:'unknown',fail:r.txt};
      NWZ.adding=false;
      if(r.ok){nwzMark('key');NWZ.greet=performance.now()+1800;}
      if(NWZ.el&&nwzHas('key')&&!NWZ.later)nwzGo(NWZ.i,0);
    }
  }catch(e){say(e.message,'bad');}
  key='';NWZ.busy=NOVA.busy=false;
  log.info('nova','setup key',{outcome,paste:!!paste});
}
async function nwzFirst(id){
  const i=(NOVA.keys||[]).findIndex(k=>k.id===id);if(i<1)return;
  if(!IN_TAURI){const l=[...NOVA.keys],[k]=l.splice(i,1);NOVA.keys=[k,...l];return;}
  try{for(let n=0;n<i;n++)await desktop.nova.novaKeyUp(id);}catch(e){log.warn('nova','setup: key not moved first',{reason:novaCode(e)});}
  await nwzKeys();
}
/* Test for a key saved before (no check yet, or a test that did not say it works) */
async function nwzGTest(){
  const k=nwzKey();if(!k||NWZ.busy)return;
  NWZ.busy=true;const btn=NWZ.el?.querySelector('[data-act=gtest]');if(btn){btn.disabled=true;btn.textContent='Testing...';}
  let r;
  if(IN_TAURI)r=await novaTestKey(k.id);
  else{await ckSleep(400);r={ok:true,search:await novaKeySearch(k.id)};}
  NWZ.res[k.id]=r.ok?{search:r.search||'unknown'}:{search:'unknown',fail:r.txt};
  if(r.ok){nwzMark('key');NWZ.greet=performance.now()+1800;}
  NWZ.busy=false;log.info('nova','setup key',{outcome:r.ok?'works':'test failed',paste:false});
  if(NWZ.el&&nwzHas('key')&&!NWZ.later)nwzGo(NWZ.i,0);
}
/* the Tavily key: novaWebSave (Settings' own flow) with the wizard's field and message line */
async function nwzTSave(op){
  if(WS.busy)return;
  const say=nwzSay('tmsg');
  const outcome=await novaWebSave(op,{field:()=>NWZ.el?.querySelector('[data-nwz-f=tk]'),say:(t,c)=>say(t,c||(t==='Saving...'?'wait':''))});
  log.info('nova','setup web key',{outcome:outcome||'not saved'});
  if(outcome==='ok'){NWZ.adding2=false;nwzMark('web');if(NWZ.el&&nwzHas('web')&&!NWZ.later)nwzGo(NWZ.i,0);}
}

/* ---- clicks and keys ---- */
function nwzClick(e){
  const el=NWZ.el;if(!el)return;
  const t=e.target;
  /* the key buttons act only on the user's own click (a script's click() is not trusted; use_app refuses them too) */
  const kb=t.closest('[data-nwz-key]');if(kb&&!e.isTrusted)return;
  if(NWZ.su&&suClick(e))return;
  const st=t.closest('[data-step]');if(st){const i=+st.dataset.step;nwzGo(i,i<NWZ.i?-1:1);return;}
  const g=t.closest('[data-go]');
  if(g){const o=g.dataset.go;
    if(o==='later'){nwzLater();return;}
    if(NWZ.later){if(o==='back')nwzGo(NWZ.i,0);else if(o==='next')nwzEnd('later');return;}
    if(o==='back'){nwzGo(NWZ.i-1,-1);return;}
    if(o==='skip'){NWZ.skipped.add(NWZ.i);NWZ.done.delete(NWZ.i);nwzGo(NWZ.i+1,1);return;}
    if(o==='next'){
      if(NWZ.i===nwzList().length-1){nwzEnd('done');return;}
      if(NWZ.su&&nwzHas('extras'))suApply();
      if(NWZ.i>0){if((nwzHas('key')&&!nwzKey()&&SET.nova!==false)||(nwzList()[NWZ.i].id==='web'&&!nwzTav()))NWZ.skipped.add(NWZ.i);else{NWZ.done.add(NWZ.i);NWZ.skipped.delete(NWZ.i);}}else NWZ.done.add(0);
      nwzGo(NWZ.i+1,1);return;}
    return;}
  /* the voice step: Play and Hear it play what is saved; a pick saves at once (novaSet) */
  const pl=t.closest('[data-act=nova-play],[data-act=nova-hear]');
  if(pl){const say=nwzSay('vmsg');
    if(!nwzKey()){say('Samples play once a Google AI key is saved.','wait');return;}
    const hear=pl.dataset.act==='nova-hear';novaPlay(hear?'hear':'v:'+pl.closest('[data-nv-v]').dataset.nvV,nwzPrefs());
    if(hear)NWZ.greet=performance.now()+1800;
    return;}
  const ready=novaReady();
  const v=t.closest('[data-nv-v]');if(v){if(!ready)return;novaSet({voice:v.dataset.nvV});nwzGo(NWZ.i,0);return;}
  const p=t.closest('[data-nwz-p]');
  if(p){if(!ready)return;novaSet({persona:p.dataset.nwzP});nwzGo(NWZ.i,0);
    if(p.dataset.nwzP==='custom'&&!novaPrefs().custom)nwzSay('vmsg')('Write your own words in Settings > Nova AI.','wait');return;}
  const h=t.closest('[data-nwz-h]');if(h){if(!ready)return;novaSet({humor:+h.dataset.nwzH});nwzGo(NWZ.i,0);return;}
  /* Hey Nova and the five events: saved at once, as Settings' Apply saves them */
  if(t.closest('[data-nwz=wake]')){if(!IN_TAURI||NWK.busy)return;novaWakeSet(!NWK.on).then(()=>{if(NWZ.el&&nwzHas('alerts'))nwzGo(NWZ.i,0);});return;}
  const ev=t.closest('[data-nwz-ev]');
  if(ev){const x=NOVA_TELL.find(r=>r[0]===ev.dataset.nwzEv);if(x&&NOVA_TELL_V.some(y=>y[0]===ev.dataset.v)){SET[x[5]]=ev.dataset.v;applySettings(true);nwzGo(NWZ.i,0);}return;}
  const a=t.closest('[data-act]');if(!a)return;
  const act=a.dataset.act;
  if(act==='studio'||act==='tavsite'){desktop.nova.openLink(act==='studio'?NOVA_AISTUDIO:WS_SITE,true).then(()=>{a.textContent='Opened in your browser';}).catch(er=>toast('Could not open: '+(er?.message||er)));return;}
  if(act==='gsave')nwzGSave(false);
  else if(act==='gpaste')nwzGSave(true);
  else if(act==='gtest')nwzGTest();
  else if(act==='rekey'){NWZ.adding=true;nwzGo(NWZ.i,0);NWZ.el.querySelector('[data-nwz-f=gk]')?.focus({preventScroll:true});}
  else if(act==='tsave')nwzTSave('save');
  else if(act==='tpaste')nwzTSave('paste');
  else if(act==='retav'){NWZ.adding2=true;nwzGo(NWZ.i,0);NWZ.el.querySelector('[data-nwz-f=tk]')?.focus({preventScroll:true});}
}
/* keys: app.escape nova.keysave
   The wizard's keys, before the page's own (dialogOpen keeps the rest of Nova's keys away too): Esc is Set up later (on its
   screen it closes), Tab stays inside, Enter in a key field saves (the user's own key only), a voice row takes Enter and
   Space; nothing reaches the page behind. */
function nwzKey2(e){
  const el=NWZ.el;if(!el||el.classList.contains('away'))return;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();nwzLater();return;}
  if(e.key==='Tab'){const bs=[...el.querySelectorAll('.wz button,.wz input,.wz a[href],.wz [role=button]')].filter(b=>b.offsetParent&&!b.disabled);if(!bs.length)return;
    const at=bs.indexOf(document.activeElement),n=e.shiftKey?(at<=0?bs.length-1:at-1):(at+1)%bs.length;e.preventDefault();e.stopPropagation();bs[n].focus();return;}
  const f=e.target.closest?.('[data-nwz-f]');
  if(f&&el.contains(f)){e.stopPropagation();if(e.key==='Enter'){e.preventDefault();if(e.isTrusted){if(f.dataset.nwzF==='gk')nwzGSave(false);else nwzTSave('save');}}return;}
  if((e.key==='Enter'||e.key===' ')&&e.target.classList?.contains('vrow')&&el.contains(e.target)){e.preventDefault();e.stopPropagation();e.target.click();return;}
  if(!el.contains(e.target)||!(e.key==='Enter'||e.key===' ')){e.stopPropagation();e.preventDefault();}
}

/* ---- the orb: Nova AI's resting star (round 82 B, novaStarPoints), small, its own canvas and loop, only while the wizard shows ---- */
const NWZ_ORB_N=900;
function nwzOrbStart(){
  const host=nwzQ('orb');if(!host)return;
  const c=document.createElement('canvas');host.appendChild(c);
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const O=NWZ.orb={c,raf:0,last:0,a:0,t:0,reduce};
  const draw=ms=>{
    O.raf=reduce?0:requestAnimationFrame(draw);
    if(!reduce&&ms-O.last<32)return;
    const dt=O.last?Math.min(.1,(ms-O.last)/1000):0;O.last=ms;
    const r=host.getBoundingClientRect(),dpr=devicePixelRatio||1,W=Math.round(r.width*dpr),H=Math.round(r.height*dpr);
    if(!W||!H)return;
    if(c.width!==W||c.height!==H){c.width=W;c.height=H;c.style.width=r.width+'px';c.style.height=r.height+'px';}
    const g=c.getContext('2d'),on=performance.now()<NWZ.greet,S=200*dpr,R=S*NOVA_K*(on?1.04:1),cx=W/2,cy=H/2;
    O.a+=dt*(on?.5:.12);O.t+=dt;
    g.clearRect(0,0,W,H);
    const hg=g.createRadialGradient(cx,cy,0,cx,cy,R*.75);hg.addColorStop(0,`rgba(255,200,60,${on?.35:.22})`);hg.addColorStop(1,'rgba(255,200,60,0)');
    g.fillStyle=hg;g.fillRect(cx-R,cy-R,2*R,2*R);
    const ca=Math.cos(O.a),sa=Math.sin(O.a),tilt=.35,ct=Math.cos(tilt),st=Math.sin(tilt),dot=Math.max(1,1.3*dpr);
    const buckets=[[],[],[],[]];
    const L=novaStarPoints('resting',NWZ_ORB_N,reduce?0:O.t),P=L.out;
    for(let i=0;i<NWZ_ORB_N;i++){const x=P[i*3],y=P[i*3+1],z=P[i*3+2],x1=x*ca+z*sa,z1=-x*sa+z*ca,y1=y*ct-z1*st,z2=y*st+z1*ct,k=NOVA_CAM/(NOVA_CAM-z2);
      buckets[Math.min(3,Math.max(0,Math.floor((z2+1)*2)))].push(cx+x1*k*R,cy-y1*k*R);}
    buckets.forEach((b,i)=>{g.fillStyle=`rgba(255,200,60,${[.22,.42,.7,on?1:.92][i]})`;for(let j=0;j<b.length;j+=2)g.fillRect(b[j],b[j+1],dot,dot);});
  };
  if(reduce)requestAnimationFrame(draw);else O.raf=requestAnimationFrame(draw);
}
function nwzOrbStop(){const O=NWZ.orb;if(!O)return;cancelAnimationFrame(O.raf);NWZ.orb=null;}
