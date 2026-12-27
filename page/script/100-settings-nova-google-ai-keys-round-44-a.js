/* ---- Google AI keys (round 44 A; since round 69 E a card of Settings > Nova AI keys and usage, part 105, while the strip on Settings > Nova AI
   keeps its add row for no key yet; the Nova app's Rust nova.rs keeps each secret in Windows Credential Manager) ----
   A key goes from its password field straight to Rust on Save and test, and the field is emptied at once, success or not: the
   key is never kept in the page (not in the DOM, store, the log, a toast or a message). The page only sees a key's id, label
   and last four characters. Key actions (add with test, remove, the up arrow) act at once: they are not part of Apply. Remove
   asks inline, in its own row. The demo keeps made-up keys in memory (NOVA_DEMO_KEYS): same screen, nothing stored. */
const NOVA_AISTUDIO='https://aistudio.google.com/apikey';
/* the key list as Rust gave it last (null until read), and whether a Save is on its way */
const NOVA={keys:null,busy:false};
const NOVA_MISSING='This key is missing from Windows Credential Manager. Remove it and add it again.';
const NOVA_UNREADABLE='Cannot read this key from Windows Credential Manager right now.';
const NOVA_TEST={ok:'Works',invalid:'Google refused this key',quota:"Today's free limit is used up",network:'Cannot reach Google'};
const novaTestText=r=>NOVA_TEST[r?.reason]||'Google answered with an error'+(r?.status!=null?' (status '+r.status+')':'');
/* a Rust error as a sentence: ENOENT is a key whose secret is gone, EUNREAD one Credential Manager would not read
   (it may still be there); other codes lose their prefix */
const novaErr=e=>{const m=String(e?.message??e);return m.startsWith('ENOENT')?NOVA_MISSING:m.startsWith('EUNREAD')?NOVA_UNREADABLE:m.replace(/^[A-Z]+:\s*/,'');};
/* empty once trimmed and rid of one pair of quotes (Rust's clean_key refuses it too) */
const novaBlank=raw=>{let k=raw.trim();const q=k[0];if(k.length>=2&&(q==='"'||q==="'")&&k.endsWith(q))k=k.slice(1,-1).trim();return !k;};
/* the demo's keys: one made-up key, as its usage meter names it */
const NOVA_DEMO_KEYS=()=>[{id:'demo-1',label:'Personal',last4:'x7Qa',missing:false,search:false}];
/* a key's web search, as its last check said (round 71 A: the key test asks Google once with Google Search; Rust keeps the
   answer per key id): the row's words, '' when not checked yet */
const novaSearchFact=k=>k?.search===true?'Web search: yes':k?.search===false?'Cannot search the web':'';
const novaHasKey=()=>Array.isArray(NOVA.keys)&&NOVA.keys.length>0;
function novaKeysHTML(){
  const l=NOVA.keys;
  if(!l)return '<div class="pf-row"><div class="lb"><small>Loading...</small></div></div>';
  if(!l.length)return '<div class="pf-row nova-none"><div class="lb"><span class="nv-knone">No keys yet. A free key from AI Studio is all Nova AI needs.</span></div></div>';
  return l.map((k,i)=>NOVA.confirm===k.id?
    `<div class="pf-row nv-krow confirm" data-nova-id="${esc(k.id)}"><div class="lb">Remove "${esc(k.label)}"?<small>Nova removes it from Nova AI and from Windows Credential Manager.</small></div><button class="mini" data-act="nova-rm-no">Cancel</button><button class="mini warn" data-act="nova-rm-yes" data-id="${esc(k.id)}">Remove</button></div>`:
    `<div class="pf-row nv-krow" data-nova-id="${esc(k.id)}"><div class="lb">${esc(k.label)}<span class="nv-pos">${i===0?'used first':'backup'}</span>${k.missing?`<span class="nova-miss" data-tip="${esc(NOVA_MISSING)}">missing</span>`:k.unreadable?'<span class="nova-miss" data-nova-unread>unreadable</span>':''}<small>${k.missing?'Not in Windows Credential Manager':k.unreadable?esc(NOVA_UNREADABLE):'<span class="nv-ks">...'+esc(k.last4)+'</span><span class="nv-srch'+(k.search===false?' no':'')+'" data-nova-search>'+esc(novaSearchFact(k))+'</span>'}</small><small class="nova-st" data-nova-st role="status"></small></div>`+
    `<button class="mini nv-ord" data-act="nova-up" data-id="${esc(k.id)}" aria-label="Move ${esc(k.label)} up" data-tip="Use first"${i===0?' disabled':''}>&#8593;</button><button class="mini" data-act="nova-test" data-id="${esc(k.id)}">Test</button><button class="mini" data-act="nova-rm" data-id="${esc(k.id)}">Remove</button></div>`).join('');
}
/* the Google AI key actions that act only on the user's own click (pfClick; NOVA_PRESS_NEVER names the same buttons) */
const NOVA_KEY_ACTS=['nova-save','nova-test','nova-up','nova-rm','nova-rm-yes'];
/* the add row: in the keys group, and in the state strip while there is no key */
const novaAddHTML=strip=>strip?
  `<div class="nv-st-add" data-nova-add>${IN_TAURI?'<button class="mini" data-act="nova-studio">Open AI Studio</button>':`<a class="mini" href="${NOVA_AISTUDIO}" target="_blank" rel="noopener">Open AI Studio</a>`}<input data-nova="label" placeholder="Label (optional)" aria-label="Key label" maxlength="60" spellcheck="false" autocomplete="off"><input type="password" data-nova="key" placeholder="Paste your key" aria-label="Google AI key" spellcheck="false" autocomplete="off"><button class="mini pri" data-act="nova-save">Save and test</button></div>`:
  `<div class="pf-row nova-add" data-nova-add><div class="lb">Add a key</div><input data-nova="label" placeholder="Label" aria-label="Key label" maxlength="60" spellcheck="false" autocomplete="off"><input type="password" data-nova="key" placeholder="Paste your key" aria-label="Google AI key" spellcheck="false" autocomplete="off"><button class="mini" data-act="nova-save">Save and test</button></div>`;
/* the message of the last key action (Saving..., Saved Main. It works.), in every place that shows one */
function novaMsg(txt,cls){NOVA.kmsg=txt;NOVA.kcls=cls||'';for(const o of PF.el?.querySelectorAll('[data-out=novaMsg]')||[]){o.textContent=txt;o.className='nova-msg'+(cls?' '+cls:'');}}
/* re-reads the keys and redraws everything that shows them (the list, the strip, the summaries) */
async function pfNovaKeys(){
  if(!IN_TAURI){NOVA.keys=NOVA.keys||NOVA_DEMO_KEYS();novaKeysPaint();return;}
  try{NOVA.keys=await desktop.nova.novaKeys();}
  catch(e){NOVA.keys=NOVA.keys||[];novaMsg('Could not read the keys: '+novaErr(e),'bad');}
  novaKeysPaint();
}
function novaKeysPaint(){
  const box=PF.el?.querySelector('[data-out=novaKeys]');if(box)box.innerHTML=novaKeysHTML();
  novaStripPaint(true);novaPaint();novaNavDot();
}
/* adds a key (Rust cleans, checks and keeps it): its KeyInfo, or an Error whose message is the sentence to show.
   Shared by Settings, the Nova AI card of the tour (onbNovaSave) and the setup wizard. paste: Rust reads the key from the
   clipboard itself (nova_key_paste; round 71 A's Paste), so nothing of it reaches the page */
async function novaAddKey(label,key,paste){
  if(!paste&&novaBlank(key))throw new Error('The key is empty. Paste the key from AI Studio.');
  try{return await(paste?desktop.nova.novaKeyPaste(label):desktop.nova.novaKeyAdd(label,key));}
  catch(e){const m=String(e?.message??e);
    throw new Error(m.startsWith('ENOCLIP')?m.replace(/^[A-Z]+:\s*/,''):m.startsWith('EINVAL')?'That does not look like a key. Copy it again from AI Studio.':'Could not save the key: '+novaErr(e));}
}
/* whether a saved key can search the web (round 71 A, the user 2026-12-13: one small request with Google Search; Rust keeps
   the answer per key id): 'yes', 'no' or 'unknown'. The demo: a made-up key with "search" in it can, any other cannot */
async function novaKeySearch(id){
  if(!IN_TAURI){await ckSleep(350);const k=NOVA.keys?.find(x=>x.id===id);return k?.search===true?'yes':k?.search===false?'no':'unknown';}
  try{const r=await desktop.nova.novaKeySearch(id);return r==='yes'||r==='no'?r:'unknown';}
  catch(e){log.warn('nova','key search check failed',{reason:novaCode(e)});return 'unknown';}
}
/* tests a saved key: {ok, reason, txt, search} with Settings' sentence for the outcome; a key that works is also checked for
   web search (checking: called before that second request) and the page's copy of the key takes the answer */
async function novaTestKey(id,checking){
  let r;
  try{const t=await desktop.nova.novaKeyTest(id);r={ok:t?.reason==='ok',reason:t?.reason||'other',txt:novaTestText(t),search:''};}catch(e){return {ok:false,reason:'error',txt:novaErr(e),search:''};}
  if(r.ok){checking?.();r.search=await novaKeySearch(id);novaSearchNote(id,r.search);}
  return r;
}
/* a check's answer on the page's copy of the key (unknown keeps what was known) and on its row in Settings > Nova AI keys and usage */
function novaSearchNote(id,search){
  const k=NOVA.keys?.find(x=>x.id===id);if(!k||(search!=='yes'&&search!=='no'))return;
  k.search=search==='yes';
  const f=[...(PF.el?.querySelectorAll('[data-nova-id]')||[])].find(r=>r.dataset.novaId===id)?.querySelector('[data-nova-search]');
  if(f){f.textContent=novaSearchFact(k);f.classList.toggle('no',k.search===false);}
}
const NOVA_REFUSED='Google refused this key. It was not saved.';
/* adds a key and tests it at once (Settings' Save and test and the Nova AI card, one rule): a key Google refuses (invalid) is
   removed again, so it never sits first in the failover order or counts as a key; any other outcome (quota, network,
   an error) keeps it, since the key may be fine. {k, ok, reason, txt, removed}; throws (nothing saved) like
   novaAddKey. The message for a refused key is NOVA_REFUSED, or says it could not be removed */
async function novaAddTested(label,key,testing,o={}){
  if(!IN_TAURI)return novaAddTestedDemo(label,key,testing,o);
  const k=await novaAddKey(label,key,o.paste);
  testing?.();
  const r=await novaTestKey(k.id,o.checking);
  /* a key kept: Nova AI can talk, so the About you form may show (once; part 76951) */
  if(r.reason!=='invalid'){memAboutSoon();return {k,...r,removed:false};}
  try{await desktop.nova.novaKeyRemove(k.id);return {k,...r,removed:true,txt:NOVA_REFUSED};}
  catch(e){log.warn('nova','refused key not removed',{reason:e?.message??String(e)});return {k,...r,removed:false,txt:'Google refused this key, and it could not be removed: '+novaErr(e)};}
}
/* the demo's add and test (Settings and the setup wizard): a made-up test (a short paste is refused; "search" in the key
   can search the web), nothing stored but the page's list. Paste takes a sample key */
async function novaAddTestedDemo(label,key,testing,o){
  if(o.paste)key='AIzaSyD4-sample-key-x7Qa';
  if(novaBlank(key))throw new Error('The key is empty. Paste the key from AI Studio.');
  await ckSleep(250);testing?.();await ckSleep(450);
  if(key.trim().length<8)return {k:null,ok:false,reason:'invalid',txt:NOVA_REFUSED,removed:true,search:''};
  const n=(NOVA.keys||[]).length,name=label.trim()||(n?'Key '+(n+1):'Main');
  const k={id:'demo-'+Date.now(),label:name,last4:key.trim().slice(-4),missing:false,search:/search/i.test(key)};
  NOVA.keys=[...(NOVA.keys||[]),k];
  o.checking?.();await ckSleep(350);
  memAboutSoon();
  return {k,ok:true,reason:'ok',txt:'Works',removed:false,search:k.search?'yes':'no'};
}
/* Save and test (from the button or Enter in the key field); `from`: the element inside the add row it belongs to */
async function novaSave(from){
  const el=PF.el;if(!el||NOVA.busy)return;
  const box=from?.closest?.('[data-nova-add]')||el.querySelector('[data-nova-add]');
  const lf=box?.querySelector('[data-nova=label]'),kf=box?.querySelector('[data-nova=key]');if(!lf||!kf)return;
  let key=kf.value;const label=lf.value;kf.value='';
  if(novaBlank(key)){key='';novaMsg('The key is empty. Paste the key from AI Studio.','bad');return;}
  const had=novaHasKey();
  NOVA.busy=true;novaMsg('Saving...');let outcome='not saved',said='';
  if(!IN_TAURI){
    /* the demo: novaAddTested's made-up test (a short paste is refused), nothing stored */
    const r=await novaAddTested(label,key,()=>novaMsg('Testing...'));key='';
    if(r.removed){outcome='refused';novaMsg(NOVA_REFUSED,'bad');}
    else{outcome='works';lf.value='';said='Saved '+r.k.label+'. It works.';novaMsg(said,'ok');}
    NOVA.busy=false;log.info('nova','settings key',{outcome});novaKeysPaint();
    if(!had&&outcome==='works')toast(said+' Nova AI is ready.');
    return;}
  try{
    const r=await novaAddTested(label,key,()=>novaMsg('Testing...'));key='';
    if(r.removed){outcome='refused';novaMsg(r.txt,'bad');}
    else{outcome=r.ok?'works':'kept';lf.value='';said='Saved '+r.k.label+'. '+(r.ok?'It works.':r.txt.replace(/[.]?$/,'.'));novaMsg(said,r.ok?'ok':'bad');}
  }catch(e){novaMsg(e.message,'bad');}
  log.info('nova','settings key',{outcome});
  key='';NOVA.busy=false;
  await pfNovaKeys();
  if(!had&&outcome==='works'&&novaHasKey())toast(said+' Nova AI is ready.');
}
async function novaTest(id){
  const st=()=>[...(PF.el?.querySelectorAll('[data-nova-id]')||[])].find(r=>r.dataset.novaId===id)?.querySelector('[data-nova-st]');
  let s=st();if(s){s.className='nova-st';s.textContent='Testing...';}
  const r=IN_TAURI?await novaTestKey(id):(await ckSleep(600),{ok:true,txt:'Works'});
  if(!IN_TAURI)novaSearchNote(id,await novaKeySearch(id));
  s=st();if(s){s.textContent=r.txt;s.classList.add(r.ok?'ok':'bad');}
}
/* Remove asks in the key's own row (Settings stays open); Remove there removes it at once */
function novaRemoveAsk(id){NOVA.confirm=id;novaKeysPaint();PF.el?.querySelector('[data-act=nova-rm-no]')?.focus({preventScroll:true});}
async function novaRemove(id){
  const k=NOVA.keys?.find(x=>x.id===id);NOVA.confirm='';if(!k){novaKeysPaint();return;}
  if(!IN_TAURI){NOVA.keys=NOVA.keys.filter(x=>x.id!==id);if(!NOVA.keys.length)novaPlayStop();log.info('nova','key removed',{left:NOVA.keys.length});novaKeysPaint();return;}
  try{await desktop.nova.novaKeyRemove(id);NOVA.keys=NOVA.keys.filter(x=>x.id!==id);if(!NOVA.keys.length)novaPlayStop();}
  catch(e){novaMsg('Could not remove the key: '+novaErr(e),'bad');}
  await pfNovaKeys();
}
/* the up arrow: one place up in the failover order */
async function novaKeyUp(id){
  const i=NOVA.keys?.findIndex(x=>x.id===id)??-1;if(i<1)return;
  if(!IN_TAURI){const l=[...NOVA.keys];[l[i-1],l[i]]=[l[i],l[i-1]];NOVA.keys=l;novaKeysPaint();return;}
  try{await desktop.nova.novaKeyUp(id);}catch(e){novaMsg('Could not change the order: '+novaErr(e),'bad');}
  await pfNovaKeys();
}
/* everything that sends the user to the keys (no key yet, a refused key, the tour): Settings > Nova AI keys and usage with its Google AI
   keys in view (round 69 E; the section Google AI keys went in round 44 A) */
function novaKeysOpen(){novaApiOpen('keys');}

/* ---- Settings > Nova AI keys and usage, "Web answers" (round 69 C, the user's pick 2026-12-11: mockups/round69/c-search-two-paths.html;
   plan 2026-12-11-nova-tavily-web-search.md, Task 6; moved from Settings > Nova AI into Nova AI API by Task 7, round 69 E) ----
   How Nova AI looks things up on the web, two lanes side by side: Google Search (comes with a paid Google AI key, inside the
   talk; its state is only what Nova saw in this run, Rust's nova_search_key google: on, refused, unknown) and Tavily (the
   user's own key: no key, in use, standby while Google Search is in use, used up this month, refused, missing or
   unreadable). Key actions act at once, as the Gemini keys (not part of Apply): Paste key asks Rust to read the clipboard
   (nova_search_key_paste; nothing of the clipboard reaches the page), the password field goes to Rust on Save and test and
   is emptied at once, success or not; then the key is checked (nova_search_key_test: Tavily's usage call, which also
   gives the month's credits). The page only ever sees the key's last four characters: never the key in the DOM, store,
   the log, a toast or a message. The month's credits are memory only and never polled: on Test, after a save, and at
   most once per WS_CHECK_EVERY when the group opens. Links open only on the user's click (openLink quietly; the demo an
   <a target=_blank>). The demo acts on WS.demoKey and WS.demoGoogle with the same words. State: WS (part 7671). */
const WS_SITE='https://app.tavily.com',WS_CHECK_EVERY=600000;
const WS_NOT_KEY='That is not a Tavily key. Tavily keys start with tvly-.';
const WS_TEST_SAY={network:'Cannot reach Tavily.',rate:'Tavily asks to wait a moment. Test again soon.',busy:'Test again in a few seconds.',
  missing:NOVA_MISSING,unreadable:NOVA_UNREADABLE};
const wsTestText=r=>r==='ok'||r==='invalid'||r==='limit'?'':WS_TEST_SAY[r]||'Tavily answered with an error. Test again later.';
/* the demo's key as Rust would answer nova_search_key */
const wsDemoView=()=>{const k=WS.demoKey,g=WS.demoGoogle;
  return {has:!!k.has,last4:k.has?String(k.last4||''):'',missing:false,unreadable:false,state:k.has&&['ok','refused','limit'].includes(k.state)?k.state:'unknown',
    google:g,...(g==='refused'?{google_key:NOVA.keys?.[0]?.label||'Personal'}:{})};};
/* the Tavily lane's state: '' (not read yet), none, missing, unreadable, refused, limit or ok */
function wsLane(){
  const v=WS.view;if(!v)return '';
  if(v.missing)return 'missing';if(v.unreadable)return 'unreadable';if(!v.has)return 'none';
  const s=WS.tstate||v.state;return s==='refused'||s==='limit'?s:'ok';
}
const wsGoogle=()=>{const g=WS.view?.google;return {s:g==='on'||g==='refused'||g==='no'?g:'unknown',label:String(WS.view?.google_key||'')};};
const wsNum=n=>Number(n).toLocaleString('en-US');
const wsK=n=>n>=1000?+(n/1000).toFixed(1)+'k':String(n);
const wsHM=t=>{const d=new Date(t);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
const wsLink=()=>IN_TAURI?'<button class="ws-lnk" data-act="ws-site">Get a free key at tavily.com</button>':`<a class="ws-lnk" href="${WS_SITE}" target="_blank" rel="noopener">Get a free key at tavily.com</a>`;
const wsPill=(cls,t)=>`<span class="ws-pill ${cls}">${t}</span>`;
const wsHead=(ic,bg,name,pill)=>`<div class="ws-lh"><span class="ws-ic" style="background:${bg}">${ic}</span><b>${name}</b>${pill}</div>`;
const wsField=paste=>`<div class="ws-row"><button class="mini pri" data-act="ws-paste">${paste}</button><input class="ws-inp" type="password" data-ws="key" placeholder="or type it" aria-label="Tavily key" spellcheck="false" autocomplete="off"><button class="mini" data-act="ws-save">Save and test</button></div>`;
const WS_CONFIRM='<div class="ws-row ws-confirm"><div class="ws-cr grow">Remove the Tavily key?<small>Nova removes it from Nova AI and from Windows Credential Manager.</small></div><button class="mini" data-act="ws-rm-no">Cancel</button><button class="mini warn" data-act="ws-rm-yes">Remove</button></div>';
function novaGoogleLaneHTML(){
  const g=wsGoogle();
  if(g.s==='on')return `<div class="ws-lane use" data-ws-lane="google">${wsHead('G','var(--teal)','Google Search',wsPill('ok','In use'))}<p>Comes with your paid Google AI key, inside the talk.</p></div>`;
  if(g.s==='refused')return `<div class="ws-lane dim" data-ws-lane="google">${wsHead('G','#98989D','Google Search',wsPill('none','Not now'))}<p>Comes with a paid Google AI key, inside the talk. Google refused search on your key "${esc(g.label)}" in this run (free keys cannot search).</p><p class="ws-faint">Nothing to set up here.</p></div>`;
  /* the key test's check said this key cannot search (round 71 A) */
  if(g.s==='no')return `<div class="ws-lane dim" data-ws-lane="google">${wsHead('G','#98989D','Google Search',wsPill('none','Not now'))}<p>Comes with a paid Google AI key, inside the talk. Your key "${esc(g.label)}" cannot search the web, so Nova AI uses Tavily for that.</p><p class="ws-faint">Nothing to set up here.</p></div>`;
  return `<div class="ws-lane" data-ws-lane="google">${wsHead('G','#98989D','Google Search',wsPill('none','Not known yet'))}<p>Comes with a paid Google AI key, inside the talk. Nova sees whether your key can search at your first talk.</p></div>`;
}
function novaTavilyLaneHTML(){
  const v=WS.view,s=wsLane();
  if(!s)return `<div class="ws-lane" data-ws-lane="tavily">${wsHead('T','#98989D','Tavily','')}<p>Loading...</p></div>`;
  const lane=(cls,bg,pill,body)=>`<div class="ws-lane${cls}" data-ws-lane="tavily">${wsHead('T',bg,'Tavily',pill)}${body}</div>`;
  if(s==='none')return lane('','#98989D',wsPill('none','No key'),'<p>With no search key and a free Google key, Nova AI cannot look things up on the web. A free Tavily key gives about 1,000 searches a month.</p>'+wsField('Paste key')+wsLink());
  if(s==='missing'||s==='unreadable'||s==='refused'){
    const t=s==='missing'?NOVA_MISSING:s==='unreadable'?NOVA_UNREADABLE:'Tavily refused this key. Paste a new key from tavily.com.';
    return lane('','var(--red)',wsPill('bad',s==='refused'?'Refused':novaCap(s)),`<p class="ws-bad">${esc(t)}</p>`+
      (WS.confirm?WS_CONFIRM:'<div class="ws-row"><button class="mini pri" data-act="ws-paste">Paste new key</button><button class="mini" data-act="ws-rm">Remove</button></div>'));
  }
  if(s==='limit'){const lim=WS.check?.limit||1000;
    return lane('','var(--orange)',wsPill('lim','Used up'),`<div class="ws-row"><div class="ws-ring full"><span>${esc(wsK(lim))}</span></div><div class="ws-cr grow ws-limt">This month's free credits are used up.<small>Search comes back when Tavily's month starts over.</small></div><button class="mini" data-act="ws-test">Test</button></div>`);}
  const standby=wsGoogle().s==='on',c=WS.check;
  const key=WS.confirm?WS_CONFIRM:`<div class="ws-row"><div class="ws-cr grow">Key <span class="ws-ks">tvly-...${esc(v.last4||'')}</span><small>Kept in Windows Credential Manager</small></div><button class="mini" data-act="ws-test">Test</button><button class="mini" data-act="ws-rm">Remove</button></div>`;
  const p=c&&c.limit?Math.max(0,Math.min(100,c.used/c.limit*100)):0;
  const credits=c&&c.used!=null?`<div class="ws-row"><div class="ws-ring" style="--p:${p.toFixed(1)}"><span>${esc(wsK(c.used))}</span></div><div class="ws-cr grow"><b class="ws-num">${esc(wsNum(c.used))}</b>${c.limit?` of <span class="ws-num">${esc(wsNum(c.limit))}</span>`:''} free credits used this month<small>One credit per search. Checked ${esc(wsHM(c.at))}.</small></div></div>`:
    '<p class="ws-faint">Test to see this month\'s credits.</p>';
  return lane(standby?' dim':' use',standby?'#98989D':'var(--teal)',standby?wsPill('none','Standby'):wsPill('ok','In use'),key+credits+wsField('Paste new key'));
}
const novaWebLanesHTML=()=>`<div class="ws-lanes">${novaGoogleLaneHTML()}${novaTavilyLaneHTML()}</div>`;
function novaWebHTML(){
  return `<div data-out="novaWeb">${novaWebLanesHTML()}</div><div class="nova-msg ws-msg${WS.cls?' '+WS.cls:''}" data-out="novaWebMsg" role="status">${esc(WS.msg)}</div>`+
    `<p class="ws-rule"><b>Which one:</b> Google Search when your Google key allows it, else Tavily. What you ask Nova AI to look up goes to Tavily, a web search service: only the search words, never your files, terminals or keys. ${wsLink()}</p>`;
}
function novaWebMsg(txt,cls){WS.msg=txt;WS.cls=cls||'';const o=PF.el?.querySelector('[data-out=novaWebMsg]');if(o){o.textContent=txt;o.className='nova-msg ws-msg'+(cls?' '+cls:'');}}
/* redraws the lanes; a key being typed into the field is never wiped (it is drawn again after the action) */
function novaWebPaint(){
  const box=PF.el?.querySelector('[data-out=novaWeb]');if(!box)return;
  const f=box.querySelector('[data-ws=key]');
  if(!(f&&f.value&&document.activeElement===f))box.innerHTML=novaWebLanesHTML();
}
/* reads the key's state (the app: Rust, never the key; the demo: WS.demoKey) */
async function novaWebRead(){
  if(!IN_TAURI)WS.view=wsDemoView();
  else{try{WS.view=await desktop.nova.novaSearchKey();}catch(e){WS.view=WS.view||{has:false,last4:'',missing:false,unreadable:false,state:'unknown',google:'unknown'};log.warn('nova','web key could not be read',{reason:novaCode(e)});}}
  novaWebPaint();
}
/* checks the saved key (Tavily's usage call): the reason word (ok, invalid, limit, network, rate, busy, missing,
   unreadable, other); notes the key's state and the month's credits. after: right after a save, so a check refused for
   Rust's 10 s turn waits for the turn once */
async function novaWebTest(after){
  let r;
  if(!IN_TAURI){await ckSleep(300);const k=WS.demoKey;r=!k.has?{reason:'missing'}:k.state==='refused'?{reason:'invalid',status:401}:k.state==='limit'?{reason:'limit',status:432}:{reason:'ok',used:37,limit:1000};}
  else for(let i=0;;i++){
    try{r=await desktop.nova.novaSearchKeyTest();break;}
    catch(e){const c=novaCode(e);
      if(c==='EBUSY'&&after&&!i){await ckSleep(10500);continue;}
      r={reason:c==='EBUSY'?'busy':c==='ENOENT'?'missing':c==='EUNREAD'?'unreadable':'other'};break;}
  }
  const why=String(r?.reason||'other');
  if(why!=='busy')WS.checkAt=Date.now();
  /* an ok check with every credit used is the month used up (Tavily refuses searches then) */
  if(why==='ok'){WS.check=r.used!=null?{used:+r.used,limit:r.limit!=null?+r.limit:null,at:Date.now()}:WS.check;
    WS.tstate=WS.check?.limit&&WS.check.used>=WS.check.limit?'limit':'ok';}
  else if(why==='invalid'){WS.tstate='refused';WS.check=null;}
  else if(why==='limit'){WS.tstate='limit';}
  log.info('nova','web key',{op:'tested',outcome:why});
  return why;
}
/* Paste key and Save and test: one key action at a time */
/* ui (the setup wizard, round 71 A): {field, say} in place of Settings' field and message line; the outcome word comes back
   ('' when nothing was done) */
async function novaWebSave(op,ui){
  if(WS.busy)return '';
  const say=ui?.say||novaWebMsg;
  let key='';
  if(op==='save'){const f=ui?ui.field():PF.el?.querySelector('[data-ws=key]');key=f?f.value:'';if(f)f.value='';
    if(novaBlank(key)){key='';say(WS_NOT_KEY,'bad');return '';}}
  WS.busy=true;WS.confirm=false;say('Saving...');let outcome='not saved';
  try{
    if(!IN_TAURI){
      await ckSleep(250);const k=op==='paste'?'tvly-demo-k3Qf':key.trim();key='';
      if(!/^tvly-[A-Za-z0-9_-]+$/.test(k))throw new Error('EINVAL: '+WS_NOT_KEY);
      Object.assign(WS.demoKey,{has:true,last4:k.slice(-4),state:/^tvly-bad-/.test(k)?'refused':/^tvly-limit-/.test(k)?'limit':'ok'});
      WS.view=wsDemoView();
    }else{WS.view=await(op==='paste'?desktop.nova.novaSearchKeyPaste():desktop.nova.novaSearchKeySave(key));key='';}
    WS.tstate='';WS.check=null;novaWebPaint();
    outcome=await novaWebTest(true);
    say(outcome==='ok'?'Saved. It works.':wsTestText(outcome)||(outcome==='invalid'?'Tavily refused this key. Paste a new key from tavily.com.':outcome==='limit'?"This month's free credits are used up.":''),outcome==='ok'?'ok':'bad');
  }catch(e){key='';const m=String(e?.message??e);
    say(/^(EINVAL|ENOCLIP)\b/.test(m)?m.replace(/^[A-Z]+:\s*/,''):'Could not save the key: '+novaErr(e),'bad');}
  key='';WS.busy=false;log.info('nova','web key',{op:op==='paste'?'pasted':'saved',outcome});novaWebPaint();
  return outcome;
}
async function novaWebTestNow(){
  if(WS.busy)return;WS.busy=true;novaWebMsg('Testing...');
  const r=await novaWebTest(false);
  novaWebMsg(wsTestText(r),'bad');WS.busy=false;novaWebPaint();
}
async function novaWebRemove(){
  if(WS.busy)return;WS.confirm=false;WS.busy=true;
  try{
    if(!IN_TAURI){Object.assign(WS.demoKey,{has:false,last4:'',state:'unknown'});WS.view=wsDemoView();}
    else WS.view=await desktop.nova.novaSearchKeyRemove();
    WS.tstate='';WS.check=null;novaWebMsg('');log.info('nova','web key',{op:'removed',outcome:'ok'});
  }catch(e){novaWebMsg('Could not remove the key: '+novaErr(e),'bad');log.info('nova','web key',{op:'removed',outcome:'failed'});}
  WS.busy=false;novaWebPaint();
}
/* Nova AI API opened: the key's state, and the month's credits when the last check is older than WS_CHECK_EVERY */
async function novaWebOpened(){
  await novaWebRead();
  const s=wsLane();
  if(WS.busy||!WS.view?.has||!['ok','limit','refused'].includes(s)||(WS.checkAt&&Date.now()-WS.checkAt<WS_CHECK_EVERY))return;
  WS.busy=true;await novaWebTest(false);WS.busy=false;novaWebPaint();
}
/* a click in the group; true when it was the group's. The key actions act only on the user's own click (e.isTrusted: a
   script's click() or dispatchEvent never does; use_app refuses them too, NOVA_PRESS_NEVER); every one empties the key
   field (Save reads it first) */
const WS_KEY_ACTS=['ws-paste','ws-save','ws-test','ws-rm','ws-rm-yes'];
function novaWebClick(t,e){
  const a=t.closest('[data-act]')?.dataset.act;
  if(WS_KEY_ACTS.includes(a)){
    if(!e?.isTrusted)return true;
    if(a!=='ws-save'){const f=PF.el?.querySelector('[data-ws=key]');if(f)f.value='';}
  }
  if(a==='ws-paste')novaWebSave('paste');
  else if(a==='ws-save')novaWebSave('save');
  else if(a==='ws-test')novaWebTestNow();
  else if(a==='ws-rm'){if(WS.busy)return true;WS.confirm=true;novaWebPaint();PF.el?.querySelector('[data-act=ws-rm-no]')?.focus({preventScroll:true});}
  else if(a==='ws-rm-no'){WS.confirm=false;novaWebPaint();}
  else if(a==='ws-rm-yes')novaWebRemove();
  else if(a==='ws-site')desktop.nova.openLink(WS_SITE,true).catch(e=>toast('Could not open: '+(e?.message||e)));
  else return false;
  return true;
}
/* everything that sends the user to the search key (the later onboarding, W20): Settings > Nova AI keys and usage with Web answers in
   view (round 69 E) */
function novaWebOpen(){novaApiOpen('web');}

/* ---- Settings > Nova AI (round 44 A, mockups/round44/a-one-page.html; the user: "it should not change after a pick, only after
   apply") ----
   One page: the state strip (ready, needs a key with the add row, talking; the key count and today's use, each opening its
   group in Settings > Nova AI keys and usage, round 69 E), the try-out row (the phrase, what plays, Hear it), Voice and Personality side
   by side, and three folded groups with a one-line summary each (Listening, On the board, Tell me when it is done; one open
   at a time, NOVA.low). The Google AI keys, Web answers and Today's Gemini use live in Nova AI API (part 105).
   Draft and Apply: a pick changes only NOVA.edit (the fields the user touched: voice, persona, humor, custom, mic, speaker,
   wake, show, caps, and Tell me when it is done's tellDone, tellFail, tellAsk, tellCi, tellTime (round 70 A: one choice per event,
   SET.novaTellDone and the rest, read through dgTellMode), chime, dnd, quiet, qfrom, qto: SET.novaDnd and the rest). The draft is what is in use (novaInUse: the saved prefs, the wake switch, SET.novaShow, SET.novaCaps)
   with NOVA.edit on top, so a change from outside (the right-click menu, NOVA AI, Nova AI's nova_settings, app.nova) shows at
   once in every field the user did not touch, and a touched field keeps its draft value. Apply (novaApplyDraft) saves the
   prefs once, sets the switches and, during a talk, asks Rust for one restyle (a voice change speaks her line, a style-only
   change is quiet). The bar shows while the draft differs. Leaving the section keeps the draft (a purple dot by Nova AI in the
   side list); closing Settings with changes asks Apply, Discard or Keep editing (pfTryClose, novaAsk); a close by anything else
   keeps the draft (closePrefs: one toast, shown again on the next open). The "Nova AI on" switch in the head, key actions and Detect act at once. NOVA.prefs ({voice,persona,humor,
   custom,mic,speaker}): in the app Rust keeps it in Nova's settings file (nova_prefs_get/set, checked there), in the demo
   store keeps it (canvas-terminal-nova-prefs). NOVA.voices is Google's list of the 30 named Live voices from Rust (its
   built-in copy without a key, network or in sandbox mode), the demo's NOVA_VOICES otherwise. Play and Hear it play the
   draft (novaPlay). The user's own text and device names are never logged. */
const NOVA_PREFS_KEY='canvas-terminal-nova-prefs';
const NOVA_PREFS_DEF={voice:'charon',persona:'plain',humor:1,custom:'',mic:null,speaker:null};
const NOVA_CUSTOM_MAX=1000,NOVA_DEVICE_MAX=200;
/* the built-in 30 (as nova.rs's NOVA_VOICES): id, gender, pitch, description */
const NOVA_VOICES=[['achernar','female','high','Soft, calm, and soothing voice with a higher pitch'],['achird','male','low','Friendly, approachable, and warm voice with a lower-middle pitch'],['algenib','male','low','Gravelly, grounded, and hard-hitting voice with a low pitch'],['algieba','male','low','Smooth, relaxed, and polished voice with a low pitch'],['alnilam','male','low','Firm, direct, and commanding voice with a lower-middle pitch'],['aoede','female','medium','Breezy, light, and relaxed voice with a medium pitch'],['autonoe','female','medium','Bright, positive, and enthusiastic voice with a medium pitch'],['callirrhoe','female','medium','Easy-going, relaxed, and casual voice with a medium pitch'],['charon','male','low','Informative and steady voice with a low pitch'],['despina','female','medium','Smooth, mellow, and polished voice with a medium pitch'],['enceladus','male','low','Breathy, intimate, and soft-spoken voice with a low pitch'],['erinome','female','medium','Clear, articulate, and precise voice with a medium pitch'],['fenrir','male','low','Excitable, high-energy, and passionate voice with a lower-middle pitch'],['gacrux','female','medium','Mature, authoritative, and professional voice with a medium pitch'],['iapetus','male','low','Clear, crisp, and articulate voice with a lower-middle pitch'],['kore','female','medium','Firm, direct, and authoritative voice with a medium pitch'],['laomedeia','female','high','Upbeat, energetic, and positive voice with a higher pitch'],['leda','female','high','Youthful, vibrant, and energetic voice with a higher pitch'],['orus','male','low','Firm, serious, and no-nonsense voice with a lower-middle pitch'],['puck','male','low','Upbeat, energetic, and cheerful voice with a rich, approachable tone'],['pulcherrima','neutral','medium','Forward, confident, and direct voice with a medium pitch'],['rasalgethi','male','medium','Informative and measured voice with a medium pitch'],['sadachbia','male','low','Lively, animated, and engaging voice with a low pitch'],['sadaltager','male','medium','Knowledgeable and steady voice with a medium pitch'],['schedar','male','low','Even, balanced, and steady voice with a lower-middle pitch'],['sulafat','female','medium','Warm, inviting, and comforting voice with a medium pitch'],['umbriel','male','low','Easy-going, laid-back, and casual voice with a lower-middle pitch'],['vindemiatrix','female','medium','Gentle, mild, and calming voice with a medium pitch'],['zephyr','female','high','Bright, positive, and forward-looking voice with a higher pitch'],['zubenelgenubi','male','low','Casual, conversational, and laid-back voice with a lower-middle pitch']]
  .map(([id,gender,pitch,description])=>({id,name:id[0].toUpperCase()+id.slice(1),gender,pitch,description}));
/* the presets and the sample lines (round 35's shared.js) */
const NOVA_PERSONAS=[
 {id:'plain',name:'Straight',d:'Short, clear answers, no frills.',
  en:'Good morning. Two Claude windows are waiting for you, and nova has three changes not committed.',
  he:'בוקר טוב. שני חלונות של Claude מחכים לך, ול-nova יש שלושה שינויים שלא נשמרו ב-commit.'},
 {id:'wise',name:'Wisecracker',d:'Funny jabs, sarcasm, breaks the fourth wall. Teases you, never the people you work with.',
  en:"Morning, sunshine. Two Claude windows have been staring at you like abandoned puppies, and nova has three uncommitted changes. Bold strategy. Let's see if it pays off.",
  he:'בוקר טוב, שמש. שני חלונות של Claude בוהים בך כמו גורים נטושים, ול-nova יש שלושה שינויים בלי commit. אסטרטגיה נועזת.'},
 {id:'butler',name:'Butler AI',d:'Calm, polished, dry wit. Calls you "sir" or "ma\'am" if you like.',
  en:'Good morning, sir. Two Claude sessions await your attention, and nova holds three changes not yet committed. Shall I bring them up?',
  he:'בוקר טוב, אדוני. שני חלונות של Claude ממתינים לך, ול-nova שלושה שינויים שטרם נשמרו. להציג אותם?'},
 {id:'coach',name:'Coach',d:'Upbeat and encouraging. Keeps you moving.',
  en:"Good morning! Two Claude windows are ready for you and nova has three changes to ship. Let's go!",
  he:'בוקר טוב! שני חלונות של Claude מוכנים, ול-nova שלושה שינויים לשחרר. יאללה!'},
 {id:'custom',name:'Your own',d:'Describe how Nova AI should talk, in your own words.',
  en:'(Nova AI answers the way your description says.)',he:'(נובה עונה כמו שכתבת בתיאור.)'}];
const NOVA_HUMOR=['None','A little','Plenty','Merciless'];
const NOVA_GENDERS=['all','female','male','neutral'];
const NOVA_PLAY='<svg class="gp" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg><svg class="gs" viewBox="0 0 12 12" aria-hidden="true"><rect x="2.5" y="2.5" width="7" height="7" rx="1.2" fill="currentColor"/></svg><span class="gr"></span>';
const NOVA_CHEV='<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/* the fields of the draft: label (the bar, the question) and group (the purple dots on the folds) */
const NOVA_F={voice:['Voice','voice'],persona:['Personality','persona'],humor:['Humor','persona'],custom:['Own words','persona'],
  wake:['Wake on Hey Nova','listen'],mic:['Microphone','listen'],speaker:['Speaker','listen'],show:['Show Nova AI on the board','board'],caps:['Captions','board'],
  tellDone:['Claude finished','tell'],tellFail:['Claude failed','tell'],tellAsk:['Claude needs you','tell'],tellCi:['CI and deploys','tell'],tellTime:['Timers and reminders','tell'],
  chime:['Chime','tell'],dnd:['Do not disturb','tell'],quiet:['Quiet hours','tell'],qfrom:['Quiet from','tell'],qto:['Quiet to','tell']};
/* Tell me when it is done (slice 3, Task 7; round 70 A, mockups/round70/a-one-choice-per-event.html, the user 2026-12-13):
   one choice per event (draft field, dgTellMode's event, dot color, description, the summary's word, SET key), the choices
   (Nothing, Chime, Speak), and the quiet hours' times, every 30 minutes */
const NOVA_TELL=[['tellDone','done','var(--green)','A Claude window is done with its turn.','finished','novaTellDone'],
  ['tellFail','fail','var(--red)','A Claude window stopped on an error.','failed','novaTellFail'],
  ['tellAsk','ask','var(--orange)','It asks a question or wants your approval.','needs you','novaTellAsk'],
  ['tellCi','ci','var(--blue)','A check or a deploy of a project ends.','CI and deploys','novaTellCi'],
  ['tellTime','time','var(--yellow)','One of yours comes due.','timers and reminders','novaTellTime']];
const NOVA_TELL_V=[['off','Nothing'],['chime','Chime'],['speak','Speak']];
const novaTellKey=k=>NOVA_TELL.some(x=>x[0]===k);
const NOVA_HM=Array.from({length:48},(_,i)=>String(Math.floor(i/2)).padStart(2,'0')+(i%2?':30':':00'));
const NOVA_STYLE=['voice','persona','humor','custom'];
/* prefsState (the app): '' not read yet, 'reading', 'read', 'failed'. Until it is 'read' the page takes no picks and
   applies nothing, so the saved prefs are never overwritten with the defaults it shows meanwhile */
Object.assign(NOVA,{prefs:null,prefsState:'',voices:null,voicesBusy:false,g:'all',lang:'en',saveP:null,devs:null,devsBusy:false,
  edit:{},play:{key:'',st:'',tok:0},low:'',fold:'',confirm:'',kmsg:'',kcls:'',ask:null,applying:null,doneT:0,done:false,kept:new Set()});
const novaReady=()=>!IN_TAURI||NOVA.prefsState==='read';
const novaCap=s=>s?s[0].toUpperCase()+s.slice(1):'';
/* the prefs as the page keeps them: known persona, humor 0..3, text capped (Rust checks again) */
function novaCleanPrefs(p){
  const d=NOVA_PREFS_DEF,o=p&&typeof p==='object'?p:{};
  return {voice:typeof o.voice==='string'&&o.voice?o.voice:d.voice,persona:NOVA_PERSONAS.some(x=>x.id===o.persona)?o.persona:d.persona,
    humor:Number.isInteger(o.humor)?Math.max(0,Math.min(3,o.humor)):d.humor,custom:typeof o.custom==='string'?o.custom.slice(0,NOVA_CUSTOM_MAX):'',
    mic:novaDevName(o.mic),speaker:novaDevName(o.speaker)};
}
/* a picked device by name (at most 200 characters, as Rust keeps it); null is the Windows default */
function novaDevName(v){return typeof v==='string'&&v.trim()?[...v].slice(0,NOVA_DEVICE_MAX).join(''):null;}
const novaPrefs=()=>NOVA.prefs||(NOVA.prefs=novaCleanPrefs(IN_TAURI?null:store.get(NOVA_PREFS_KEY)));
const novaVoiceList=()=>NOVA.voices||NOVA_VOICES;
const novaDesc=d=>{const s=String(d||'').trim();return s&&!/[.!?]$/.test(s)?s+'.':s;};
const novaVName=id=>novaVoiceList().find(v=>v.id===id)?.name||novaCap(id);
const novaPName=id=>(NOVA_PERSONAS.find(p=>p.id===id)||NOVA_PERSONAS[0]).name;
/* ---- the draft (pure: tests call these) ---- */
/* what is in use now */
function novaInUse(){
  const p=novaPrefs();
  return {voice:p.voice,persona:p.persona,humor:p.humor,custom:p.custom,mic:p.mic,speaker:p.speaker,
    wake:IN_TAURI?!!NWK.on:false,show:SET.novaShow!==false,caps:SET.novaCaps!==false,
    ...Object.fromEntries(NOVA_TELL.map(([k,ev])=>[k,dgTellMode(ev)])),chime:SET.novaChime!==false,dnd:SET.novaDnd===true,quiet:SET.novaQuiet===true,
    qfrom:dgHmText(SET.novaQFrom,'22:00'),qto:dgHmText(SET.novaQTo,'07:00')};
}
/* the fields of `edit` that differ from `use`, in NOVA_F's order */
const novaDiff=(use,edit)=>Object.keys(NOVA_F).filter(k=>Object.hasOwn(edit,k)&&edit[k]!==use[k]);
const novaDraft=()=>({...novaInUse(),...NOVA.edit});
const novaChanged=()=>novaDiff(novaInUse(),NOVA.edit);
/* a value as the bar and the question say it */
const novaValText=(k,v)=>k==='voice'?novaVName(v):k==='persona'?novaPName(v):k==='humor'?NOVA_HUMOR[v].toLowerCase():k==='custom'?'edited':
  (k==='mic'||k==='speaker')?(v||'Default'):novaTellKey(k)?(NOVA_TELL_V.find(x=>x[0]===v)||NOVA_TELL_V[0])[1].toLowerCase():
  (k==='qfrom'||k==='qto')?String(v):(v?'on':'off');
/* a pick: into the draft only (back to what is in use: out of it). Voice, personality and humor warm their sample */
function novaEdit(k,v){
  if(!Object.hasOwn(NOVA_F,k))return;
  if(v===novaInUse()[k])delete NOVA.edit[k];else NOVA.edit[k]=v;
  NOVA.done=false;NOVA.keptSaid=false;clearTimeout(NOVA.doneT);
  if(k==='voice'||k==='persona'||k==='humor')novaWarm();
  novaPaint();novaNavDot();
}
/* Discard: the draft goes, everything shows what is in use */
function novaDiscard(){NOVA.edit={};NOVA.keptSaid=false;novaPlayStop();const ta=PF.el?.querySelector('[data-nv-custom]');if(ta)ta.value=novaPrefs().custom;novaPaint();novaNavDot();log.info('nova','draft discarded');}
/* Apply: the prefs saved once, the switches set, and during a talk one restyle (Rust: she switches when she finishes
   speaking, with one line when the voice changed). True when everything that changed is in use (a field that could not be
   applied stays in the draft) */
function novaApplyDraft(){
  if(NOVA.applying)return NOVA.applying;
  const run=(async()=>{
    const ch=novaChanged();if(!ch.length)return true;
    const d=novaDraft(),pk=ch.filter(k=>Object.hasOwn(NOVA_PREFS_DEF,k));
    if(pk.length&&!novaReady()){toast("Nova AI's settings are not read yet. Try again in a moment.");return false;}
    /* each part on its own: a part that fails stays in the draft and is named, the others are in use (and a running talk
       still switches to saved style fields) */
    let saved=false;
    if(pk.length){const was={...novaPrefs()};Object.assign(novaPrefs(),Object.fromEntries(pk.map(k=>[k,d[k]])));
      saved=await novaPrefsSave();if(!saved)Object.assign(novaPrefs(),was);}
    if(saved&&pk.some(k=>NOVA_STYLE.includes(k))&&IN_TAURI&&NOVA.live)novaRestyleSend();
    if(ch.includes('wake'))await novaWakeSet(d.wake);
    /* the chime as the card's bell and the key set it (dgChimeSet), so all three stay in step */
    if(ch.includes('chime'))dgChimeSet(d.chime,'settings');
    const sk={show:'novaShow',caps:'novaCaps',...Object.fromEntries(NOVA_TELL.map(x=>[x[0],x[5]])),dnd:'novaDnd',quiet:'novaQuiet',qfrom:'novaQFrom',qto:'novaQTo'};
    const sc=ch.filter(k=>Object.hasOwn(sk,k));
    if(sc.length){for(const k of sc)SET[sk[k]]=d[k];applySettings(true);}
    const left=novaChanged();for(const k of ch)if(!left.includes(k))delete NOVA.edit[k];
    NOVA.doneCh=ch.filter(k=>!left.includes(k));
    if(left.length)toast('Could not apply: '+left.map(k=>NOVA_F[k][0]).join(', ')+'. It stays in your changes.',5000);
    log.info('nova','applied',{changed:ch.filter(k=>!left.includes(k)).join(','),left:left.length,live:!!NOVA.live});
    if(!left.length){NOVA.done=true;clearTimeout(NOVA.doneT);NOVA.doneT=setTimeout(()=>{NOVA.done=false;novaPaint();},1600);}
    novaPaint();novaNavDot();novaStripPaint(true);
    return !left.length;
  })();
  NOVA.applying=run;run.finally(()=>{if(NOVA.applying===run)NOVA.applying=null;});
  return run;
}
/* Settings closes with changes not applied: Apply, Discard or Keep editing, asked inside the sheet. 'apply', 'discard' or
   'keep' (Esc keeps editing). One question at a time */
function novaAsk(){
  if(NOVA.ask)return NOVA.ask.p;
  const el=PF.el;if(!el)return Promise.resolve('discard');
  const ch=novaChanged(),d=novaDraft(),u=novaInUse();
  const sc=document.createElement('div');sc.className='nv-dlg-scrim';
  sc.innerHTML=`<div class="nv-dlg" role="alertdialog" aria-modal="true" aria-labelledby="nv-dlg-t"><h3 id="nv-dlg-t">Apply your changes to Nova AI?</h3><p>${ch.length+(ch.length===1?' change is':' changes are')} not applied yet.</p>`+
    `<ul>${ch.map(k=>`<li>${esc(NOVA_F[k][0])}: ${esc(novaValText(k,u[k]))} to ${esc(novaValText(k,d[k]))}</li>`).join('')}</ul>`+
    `<div class="bt"><button class="mini" data-act="nv-dlg-keep">Keep editing</button><button class="mini" data-act="nv-dlg-discard">Discard</button><button class="mini pri" data-act="nv-dlg-apply">Apply</button></div></div>`;
  el.append(sc);
  let done;const p=new Promise(r=>done=r);
  NOVA.ask={p,sc,back:document.activeElement,done:v=>{if(NOVA.ask?.sc!==sc)return;const back=NOVA.ask.back;NOVA.ask=null;sc.remove();if(v==='keep'&&back?.isConnected)back.focus({preventScroll:true});log.info('nova','close question',{answer:v});done(v);}};
  sc.querySelector('[data-act=nv-dlg-apply]').focus({preventScroll:true});
  return p;
}
/* the close request of the sheet (X, Esc, the scrim, the button that opened it): asks first when Nova AI has changes */
async function pfTryClose(now){
  if(!PF.el)return false;
  if(!novaChanged().length)return closePrefs(now);
  const r=await novaAsk();
  if(r==='keep'||!PF.el)return false;
  if(r==='apply'&&!await novaApplyDraft())return false;
  if(r==='discard')novaDiscard();
  return closePrefs(now);
}
/* the app closing (confirmUnsavedAll): the same question; false keeps Nova open */
async function novaUnappliedOk(){
  if(!novaChanged().length)return true;
  /* a draft kept from a forced close: Settings opens at Nova AI so the question shows over it */
  if(!PF.el){PF.last='nova';openPrefs(undefined,true);if(!PF.el)return true;}
  else if(PF.cur!=='nova')pfShow('nova',false);
  const r=await novaAsk();
  if(r==='keep')return false;
  if(r==='apply')return await novaApplyDraft();
  novaDiscard();return true;
}
/* ---- painting: everything follows the draft in place (the list keeps its scroll, the text area its caret) ---- */
function novaVoicesHTML(){
  return novaVoiceList().filter(v=>NOVA.g==='all'||v.gender===NOVA.g).map(v=>`<div class="nv-v" data-nv-v="${esc(v.id)}"><button class="nv-play" data-act="nova-play" aria-label="Play ${esc(v.name)}" data-tip="Play ${esc(v.name)}">${NOVA_PLAY}</button><button class="pick" aria-pressed="false"><span class="nm">${esc(v.name)}</span><span data-nv-mk></span><small data-tip="${esc(novaDesc(v.description))}">${esc(novaDesc(v.description))}</small></button><span class="nv-lv" aria-hidden="true"><i></i><i></i><i></i></span><span class="nv-tag ${esc(v.gender)}">${esc(v.gender)}</span><span class="nv-pg"></span></div>`).join('')
    ||'<p class="nv-q">No voices of this kind.</p>';
}
const novaFoldHTML=(id,title,body,o={})=>`<section class="nv-fg${o.open?' open':''}" data-nv-fold="${id}"><button class="nv-fh" aria-expanded="${!!o.open}" data-nv-fh="${id}">${NOVA_CHEV}<span class="ft">${title}</span>${o.dot===false?'':`<span class="nv-dotc" data-nv-dot="${id}"></span>`}<span class="fs${o.hideOpen?' hide-open':''}" data-nv-sum="${id}"></span>${o.hint?`<span class="hint">${o.hint}</span>`:''}</button><div class="nv-fb">${body}</div></section>`;
const novaSwRow=(k,sw,label,sub,hk)=>`<div class="pf-row${sub?' top':''}" data-nv-row="${k}"><div class="lb"${hk||''}>${label}<span data-nv-mk></span>${sub?`<small>${sub}</small>`:''}</div>${pfSwitch(sw,label,false)}</div>`;
function novaPageHTML(){
  const p=novaPrefs(),ok=novaReady();
  const voice=`<div class="nv-vh"><div class="nv-chips" role="group" aria-label="Voices to show">${NOVA_GENDERS.map(g=>`<button class="nv-chip" data-nv-g="${g}" aria-pressed="${NOVA.g===g}">${novaCap(g)}</button>`).join('')}</div></div><div class="nv-list" data-nv="list">${novaVoicesHTML()}</div>`;
  const persona=`<div data-nv="personas"><div class="nv-plist">${NOVA_PERSONAS.map(x=>`<button class="nv-p" data-nv-p="${x.id}" aria-pressed="false" data-tip="${esc(x.d)}"><b>${esc(x.name)}</b><span data-nv-mk></span><small>${esc(x.d)}</small></button>`).join('')}</div>`+
    `<div class="nv-custom" hidden><textarea data-nv-custom${ok?'':' disabled'} rows="2" maxlength="${NOVA_CUSTOM_MAX}" aria-label="How Nova AI should talk" placeholder="For example: Talk like a sarcastic movie antihero. Short sentences, lots of jabs at me, still get the work done." spellcheck="false">${esc(novaDraft().custom)}</textarea></div>`+
    `<div class="nv-hum"><span class="hl">Humor</span><div class="nv-chips" role="group" aria-label="Humor">${NOVA_HUMOR.map((h,i)=>`<button class="nv-chip" data-nv-h="${i}" aria-pressed="false">${h}</button>`).join('')}</div></div></div>`;
  const listen=`<div class="pf-card">${novaWakeHTML()}<div class="pf-row" data-nv-row="mic"><div class="lb">Microphone<span data-nv-mk></span></div><select data-nv-dev="mic" aria-label="Microphone"${ok?'':' disabled'}>${novaDevOpts('mic')}</select></div>`+
    `<div class="pf-row" data-nv-row="speaker"><div class="lb">Speaker<span data-nv-mk></span></div><select data-nv-dev="speaker" aria-label="Speaker"${ok?'':' disabled'}>${novaDevOpts('speaker')}</select></div>`+
    `<div class="pf-row"><div class="lb"><small>${IN_TAURI?'Nova AI lists the devices Windows has now.':'The demo has no audio devices.'}</small></div>${IN_TAURI?'<button class="mini" data-act="nova-devices">Detect again</button>':''}</div></div>`;
  const board=`<div class="pf-card">${novaSwRow('show','novaShow','Show Nova AI on the board','',hkAttrs('app.nova','Show Nova AI on the board'))}${novaSwRow('caps','novaCaps','Show what you and Nova AI say','Captions under Nova AI while you talk')}</div>`;
  const qOpts=NOVA_HM.map(t=>`<option value="${t}">${t}</option>`).join('');
  const evRow=([k,,c,sub])=>{const n=NOVA_F[k][0];
    return `<div class="pf-row" data-nv-row="${k}"><div class="lb"><span class="nv-ev"><span class="nv-evd" style="--c:${c}"></span>${n}<span data-nv-mk></span></span><small class="nv-evs">${sub}</small></div>`+
      `<span class="nv-seg" role="group" aria-label="${n}">${NOVA_TELL_V.map(([v,l])=>`<button type="button" data-nv-tell="${k}" data-v="${v}" aria-pressed="false">${l}</button>`).join('')}</span></div>`;};
  const tell=`<div class="nv-sec">What Nova AI tells you</div><div class="pf-card">${NOVA_TELL.map(evRow).join('')}</div>`+
    `<p class="nv-note">Chime: a sound and a glow. Speak: the chime, and Nova AI says it. Everything still shows in While you were away.</p>`+
    `<p class="nv-note">In a talk Nova AI says every event set to Chime or Speak. Speak outside a talk uses one Gemini request each time.</p>`+
    `<div class="nv-sec">Quiet</div><div class="pf-card">`+
    `${novaSwRow('chime','novaChime','Chime','Turns every chime on or off',hkAttrs('nova.chime','Chime'))}`+
    `${novaSwRow('dnd','novaDnd','Do not disturb','No chime and no voice. The glow and the digest stay.')}`+
    `${novaSwRow('quiet','novaQuiet','Quiet hours','No chime and no voice between these times.')}`+
    `<div class="pf-row" data-nv-row="qfrom"><div class="lb">From<span data-nv-mk></span></div><select data-nv-sel="qfrom" aria-label="Quiet hours from">${qOpts}</select></div>`+
    `<div class="pf-row" data-nv-row="qto"><div class="lb">To<span data-nv-mk></span></div><select data-nv-sel="qto" aria-label="Quiet hours to">${qOpts}</select></div></div>`;
  const low=id=>NOVA.low===id;
  return `<div class="nva" data-nv="page"><div data-nv="strip">${novaStripHTML()}</div>`+
    `<div class="nv-tryc"><div class="nv-try"><span class="nv-q">Samples say</span><div class="nv-chips" role="group" aria-label="Try-out phrase">${[['en','"Good morning"'],['he','"בוקר טוב"']].map(([l,t])=>`<button class="nv-chip" data-nv-l="${l}" aria-pressed="${NOVA.lang===l}"${l==='he'?' dir="rtl"':''}>${t}</button>`).join('')}</div>`+
    `<span class="nv-who" data-nv="who"></span><button class="nv-hear" data-act="nova-hear"><span class="nv-play">${NOVA_PLAY}</span><span class="hl">Hear it</span><span class="nv-pg"></span></button></div></div>`+
    `<p class="nv-err" data-nv="err" role="status" hidden>Could not read Nova AI's settings, so nothing here can change yet. <button class="mini" data-act="nova-reread">Try again</button></p>`+
    `<div class="nv-vp${ok?'':' wait'}" data-nv="cols">${novaFoldHTML('voice','Voice',voice,{open:true,hideOpen:true,hint:'how Nova AI sounds'})}${novaFoldHTML('persona','Personality',persona,{open:true,hideOpen:true,hint:'how Nova AI talks'})}</div>`+
    `<div class="nv-low">${novaFoldHTML('listen','Listening',listen,{open:low('listen')})}${novaFoldHTML('board','On the board',board,{open:low('board')})}${novaFoldHTML('tell','Tell me when it is done',tell,{open:low('tell')})}${novaFoldHTML('memory','Memory',memSetHTML(),{open:low('memory'),dot:false})}</div></div>`;
}
/* the state strip: needs a key (with the add row), talking, off, or ready; its facts open their group in Settings > Nova AI keys and usage */
function novaStripHTML(){
  const u=novaInUse(),n=NOVA.keys?.length??0,r=NOVA.usage,mins=r&&!(IN_TAURI&&NOVA.usageErr)?novaMins(r.secs):'';
  const facts=`<div class="nv-st-facts"><button class="nv-fact" data-nv-goto="keys"><b>${n}</b> ${n===1?'key':'keys'}</button>${mins?`<button class="nv-fact" data-nv-goto="usage"><b>${esc(mins)}</b> today</button>`:''}</div>`;
  if(Array.isArray(NOVA.keys)&&!n)return `<div class="nv-st need" role="status" data-nv-st="need"><span class="nv-st-dot"></span><div class="nv-st-t"><b>Nova AI needs a Google AI key</b><small>The key is free. Open AI Studio, click Get API key, copy the key and paste it here. Then pick a voice.</small></div>`+
    `${novaAddHTML(true)}<div class="nova-msg${NOVA.kcls?' '+NOVA.kcls:''}" data-out="novaMsg" role="status">${esc(NOVA.kmsg)}</div></div>`;
  if(NOVA.live||NOVA.starting)return `<div class="nv-st talk" role="status" data-nv-st="talk"><span class="nv-st-dot"></span><div class="nv-st-t"><b>Nova AI is talking</b><small>What you apply now is used when she finishes speaking.</small></div>${facts}</div>`;
  if(SET.nova===false)return `<div class="nv-st off" role="status" data-nv-st="off"><span class="nv-st-dot"></span><div class="nv-st-t"><b>Nova AI is off</b><small>Turn it on with the switch by the name.</small></div>${facts}</div>`;
  const who=`${novaVName(u.voice)}, ${novaPName(u.persona)}, humor ${NOVA_HUMOR[u.humor].toLowerCase()}.`;
  return `<div class="nv-st" role="status" data-nv-st="ready"><span class="nv-st-dot"></span><div class="nv-st-t"><b>Nova AI is ready</b><small>${esc(who)}${u.wake?' Say "Hey Nova" or click NOVA AI.':' Click NOVA AI to talk.'}</small></div>${facts}</div>`;
}
/* the strip is redrawn only when what it says changed (`force`: the key rows' inputs were rebuilt anyway) */
function novaStripPaint(force){
  const box=PF.el?.querySelector('[data-nv=strip]');if(!box)return;
  const h=novaStripHTML();if(!force&&box._h===h)return;
  /* a key being typed into the strip's add row is never wiped by a repaint */
  if(box.contains(document.activeElement)&&document.activeElement.matches('input')&&box._h&&!force)return;
  box._h=h;box.innerHTML=h;
}
const NOVA_SUM={
  voice:d=>novaVName(d.voice),persona:d=>novaPName(d.persona)+', humor '+NOVA_HUMOR[d.humor].toLowerCase(),
  listen:d=>`Hey Nova ${d.wake?'on':'off'}. Mic: ${String(d.mic||'Default').replace(/ \(.*/,'')}. Speaker: ${String(d.speaker||'Default').replace(/ \(.*/,'')}.`,
  board:d=>`Nova AI ${d.show?'shown':'hidden'}, captions ${d.caps?'on':'off'}.`,
  /* the events by choice, Speak first then Chime (Nothing goes unsaid), then do not disturb and quiet hours */
  tell:d=>{const by=v=>NOVA_TELL.filter(x=>d[x[0]]===v).map(x=>x[4]),sp=by('speak'),ch=by('chime');
    return [sp.length?'Speak: '+sp.join(', '):'',ch.length?'Chime: '+ch.join(', '):'',!sp.length&&!ch.length?'Nothing':'',d.dnd?'Do not disturb':'',
      d.quiet?(d.qfrom===d.qto?'Quiet hours off (same times)':`Quiet ${d.qfrom} to ${d.qto}`):''].filter(Boolean).join('. ');}};
const novaMark=(el,use,pick)=>{const m=el.querySelector('[data-nv-mk]');if(!m)return;const h=pick?'<span class="nv-mk draft">Not applied yet</span>':use?'<span class="nv-mk use">In use</span>':'';if(m.innerHTML!==h)m.innerHTML=h;};
function novaPaint(){
  const el=PF.el;if(!el||PF.cur!=='nova')return;
  const ok=novaReady(),u=novaInUse(),d=novaDraft(),ch=novaChanged(),groups=new Set(ch.map(k=>NOVA_F[k][1])),key=novaHasKey()||!Array.isArray(NOVA.keys);
  /* until the saved prefs are read nothing shows as picked, and the columns take no clicks */
  for(const r of el.querySelectorAll('[data-nv-v]')){const id=r.dataset.nvV,use=ok&&u.voice===id,pick=ok&&d.voice===id&&!use;
    r.classList.toggle('use',use);r.classList.toggle('pick',pick);novaMark(r,use,pick);r.querySelector('.pick').setAttribute('aria-pressed',String(ok&&d.voice===id));
    const pb=r.querySelector('.nv-play');pb.disabled=!key;pb.dataset.tip=key?'Play '+novaVName(id):'Samples need a Google AI key';}
  for(const b of el.querySelectorAll('[data-nv-p]')){const id=b.dataset.nvP,use=ok&&u.persona===id,pick=ok&&d.persona===id&&!use;
    b.classList.toggle('use',use);b.classList.toggle('pick',pick);novaMark(b,use,pick);b.setAttribute('aria-pressed',String(ok&&d.persona===id));}
  for(const b of el.querySelectorAll('[data-nv-h]')){const i=+b.dataset.nvH,diff=d.humor!==u.humor;
    b.setAttribute('aria-pressed',String(ok&&d.humor===i));b.classList.toggle('draft',ok&&diff&&d.humor===i);b.classList.toggle('use',ok&&diff&&u.humor===i);
    b.dataset.tip=u.humor===i?'In use':diff&&d.humor===i?'Not applied yet':'';}
  const cols=el.querySelector('[data-nv=cols]');if(cols){cols.classList.toggle('wait',!ok);cols.setAttribute('aria-busy',String(NOVA.prefsState==='reading'));}
  const ta=el.querySelector('[data-nv-custom]');if(ta){ta.disabled=!ok;if(ta.value!==d.custom&&document.activeElement!==ta)ta.value=d.custom;}
  const er=el.querySelector('[data-nv=err]');if(er)er.hidden=NOVA.prefsState!=='failed';
  for(const b of el.querySelectorAll('[data-nv-g]'))b.setAttribute('aria-pressed',String(b.dataset.nvG===NOVA.g));
  for(const b of el.querySelectorAll('[data-nv-l]'))b.setAttribute('aria-pressed',String(b.dataset.nvL===NOVA.lang));
  const cu=el.querySelector('.nv-custom');if(cu)cu.hidden=d.persona!=='custom';
  const who=el.querySelector('[data-nv=who]');
  if(who)who.textContent=!ok?(NOVA.prefsState==='failed'?'':"Reading Nova AI's settings..."):`${novaVName(d.voice)}, ${novaPName(d.persona)}, humor ${NOVA_HUMOR[d.humor].toLowerCase()}`+(ch.some(k=>NOVA_STYLE.includes(k))?' (not applied yet)':'');
  for(const h of el.querySelectorAll('[data-act=nova-hear]')){h.disabled=!key;h.dataset.tip=key?'Plays the voice and personality picked here, applied or not':'Samples need a Google AI key';}
  /* the switches and pickers of the lower groups show the draft */
  for(const b of el.querySelectorAll('[data-nv-row] [data-sw]')){const k={novaShow:'show',novaCaps:'caps',novaWake:'wake',novaChime:'chime',novaDnd:'dnd',novaQuiet:'quiet'}[b.dataset.sw];if(k)b.setAttribute('aria-checked',String(!!d[k]));}
  for(const r of el.querySelectorAll('[data-nv-row]')){const k=r.dataset.nvRow,c=ok&&ch.includes(k);novaMark(r,false,c);}
  for(const s of el.querySelectorAll('[data-nv-dev]')){const h=novaDevOpts(s.dataset.nvDev);if(s._opts!==h){s._opts=h;s.innerHTML=h;}
    const v=d[s.dataset.nvDev]??'';if(s.value!==v)s.value=v;s.disabled=!ok;}
  /* Tell me when it is done: each event's choice, and the quiet hours' times (off while quiet hours are off) */
  for(const b of el.querySelectorAll('[data-nv-tell]')){const on=String(d[b.dataset.nvTell]===b.dataset.v);if(b.getAttribute('aria-pressed')!==on)b.setAttribute('aria-pressed',on);}
  for(const s of el.querySelectorAll('[data-nv-sel]')){const k=s.dataset.nvSel,v=String(d[k]??'');if(s.value!==v)s.value=v;s.disabled=!d.quiet;}
  for(const x of el.querySelectorAll('[data-nv-dot]'))x.classList.toggle('has',groups.has(x.dataset.nvDot));
  for(const x of el.querySelectorAll('[data-nv-sum]')){const t=NOVA_SUM[x.dataset.nvSum]?.(d)||'';if(x.textContent!==t)x.textContent=t;}
  novaWakePaint();novaStripPaint();novaPlayPaint();novaBarPaint(ch);
}
/* the Apply bar (in .pf-main, at the sheet's bottom): "N changes not applied", the list (during a talk: when she switches),
   Discard, Apply; "Applied" for a moment after */
function novaBarPaint(ch){
  const ab=PF.el?.querySelector('.nv-ab');if(!ab)return;
  ch=ch||novaChanged();const talk=IN_TAURI&&(NOVA.live||NOVA.starting),t=ab.querySelector('[data-nv-abt]'),s=ab.querySelector('[data-nv-abs]');
  if(NOVA.done&&!ch.length){const dc=NOVA.doneCh||[],style=dc.some(k=>NOVA_STYLE.includes(k)),dev=dc.includes('mic')||dc.includes('speaker');
    ab.classList.add('on','done');t.textContent='Applied';
    s.textContent=style?(talk?'Nova AI switches when she finishes speaking.':'Nova AI uses these from her next reply.'):talk&&dev?'The microphone and speaker change from the next talk.':'In use now.';return;}
  NOVA.done=false;ab.classList.remove('done');ab.classList.toggle('on',ch.length>0);ab.setAttribute('aria-hidden',String(!ch.length));
  if(ch.length){const d=novaDraft();t.textContent=ch.length+(ch.length===1?' change':' changes')+' not applied';
    s.textContent=talk&&ch.some(k=>NOVA_STYLE.includes(k))?'Nova AI switches when she finishes speaking.':ch.map(k=>NOVA_F[k][0]+(novaTellKey(k)?': ':' ')+novaValText(k,d[k])).join(', ');}
}
/* the side list's dot by Nova AI: purple while the draft has changes (also from another section), orange while there is no key */
function novaNavDot(){
  const n=PF.el?.querySelector('.pf-it[data-sec=nova] .nd');if(!n)return;
  const draft=novaChanged().length>0,need=Array.isArray(NOVA.keys)&&!NOVA.keys.length;
  n.classList.toggle('draft',draft);n.classList.toggle('on',!draft&&need);
  n.dataset.tip=draft?'Changes not applied':need?'Needs a Google AI key':'';
}
/* a group opens or folds; the lower three one at a time. novaFoldGo: open it, scroll it into view and focus its header (the
   keys, Web answers and today's use are Nova AI API's, round 69 E: novaApiOpen) */
function novaFold(id,open){
  const el=PF.el;if(!el)return;const g=el.querySelector(`[data-nv-fold="${id}"]`);if(!g)return;
  const low=!!g.closest('.nv-low');
  if(open&&low)for(const o of el.querySelectorAll('.nv-low .nv-fg.open'))if(o!==g){o.classList.remove('open');o.querySelector('[data-nv-fh]').setAttribute('aria-expanded','false');}
  g.classList.toggle('open',open);g.querySelector('[data-nv-fh]').setAttribute('aria-expanded',String(open));
  if(low)NOVA.low=open?id:NOVA.low===id?'':NOVA.low;
  if(open&&low)g.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}
function novaFoldGo(id){if(NOVA_API_GROUPS.includes(id)){NOVA.fold='';novaApiOpen(id);return;}novaFold(id,true);PF.el?.querySelector(`[data-nv-fh="${id}"]`)?.focus({preventScroll:true});NOVA.fold='';}
/* the options of a device picker: Default (null), the devices Rust listed, and a saved or picked one that is not connected now */
function novaDevOpts(kind){
  const list=(kind==='mic'?NOVA.devs?.inputs:NOVA.devs?.outputs)||[],cur=[novaInUse()[kind],NOVA.edit[kind]].filter(Boolean);
  const opts=[['','Default'],...list.map(n=>[n,n])];
  for(const c of new Set(cur))if(!list.includes(c))opts.push([c,NOVA.devs?c+' (not connected)':c]);
  return opts.map(([v,n])=>`<option value="${esc(v)}">${esc(n)}</option>`).join('');
}
/* the devices for the pickers (the app: Rust, by name; the demo has none, so Default only) */
async function novaDevicesRead(){
  if(!IN_TAURI){NOVA.devs={inputs:[],outputs:[]};novaPaint();return;}
  if(NOVA.devsBusy)return;NOVA.devsBusy=true;
  try{const d=await desktop.nova.novaDevices();NOVA.devs={inputs:Array.isArray(d?.inputs)?d.inputs.map(String):[],outputs:Array.isArray(d?.outputs)?d.outputs.map(String):[]};
    log.info('nova','devices',{inputs:NOVA.devs.inputs.length,outputs:NOVA.devs.outputs.length});}
  catch(e){log.warn('nova','devices could not be read',{reason:e?.message??String(e)});}
  NOVA.devsBusy=false;novaPaint();
}
/* ---- Play and Hear it (round 44 A: "clicking play takes a while to play, it should be quicker, it should show a loading") ----
   Both play the draft: Hear it its voice, a voice's Play that voice, each with the draft's personality and humor, saying the
   try-out phrase (kind 'hear'; one sample per voice and style, which the warm-up fetched ahead). NOVA.play {key:'hear' or
   'v:<id>', st:'loading'|'playing'|'', tok}: loading shows within the click's frame (a ring inside the button, so the row never
   moves), playing when Rust says the first audio sounds (the stop glyph, level bars; a thin progress line when its length is
   known, a kept sample), then idle when Rust answers. A second press stops it (nova_sample_stop; never a talk), another one
   stops the first. Rust keeps a played sample (nova_samples.rs), so a replay plays at once with no request. The demo plays
   nothing: 700 ms loading the first time, then about 3 s "playing". Logs: the kind, the cache's answer, ms from the press to
   the first audio */
const NOVA_DEMO_LOAD=700,NOVA_DEMO_PLAY=3200;
const novaPlayVoice=key=>key==='hear'?novaDraft().voice:key.slice(2);
function novaPlayPaint(){
  const {key,st}=NOVA.play;
  /* Settings > Nova AI and the setup wizard's voice step (round 71 A) */
  for(const el of [PF.el,NWZ.el])if(el)for(const b of el.querySelectorAll('[data-act=nova-play],[data-act=nova-hear]')){
    const hear=b.dataset.act==='nova-hear',id=hear?'hear':'v:'+b.closest('[data-nv-v]')?.dataset.nvV,host=hear?b:b.closest('[data-nv-v]')||b,on=!!st&&id===key;
    if(on){if(host.dataset.ps!==st)host.dataset.ps=st;host.classList.toggle('nv-dur',st==='playing'&&NOVA.play.dur>0);if(NOVA.play.dur)host.style.setProperty('--dur',NOVA.play.dur+'ms');}
    else if(host.dataset.ps){delete host.dataset.ps;host.classList.remove('nv-dur');}
    if(hear){const l=b.querySelector('.hl'),t=on?(st==='loading'?'Loading':'Stop'):'Hear it';if(l.textContent!==t)l.textContent=t;}
    else b.setAttribute('aria-label',(on?'Stop ':'Play ')+novaVName(id.slice(2)));
    b.setAttribute('aria-busy',String(on&&st==='loading'));}
}
/* the sample stops (the second press, another sample, Discard, no key left, Settings closing) */
function novaPlayStop(){
  if(!NOVA.play.st)return;
  clearTimeout(NOVA.play.t);
  NOVA.play={key:'',st:'',tok:NOVA.play.tok+1};novaPlayPaint();
  if(IN_TAURI)desktop.nova.novaSampleStop().catch(e=>log.warn('nova','sample stop not sent',{reason:novaCode(e)}));
}
/* over: the prefs to play instead of the draft (the setup wizard plays what it saved, round 71 A) */
async function novaPlay(key,over){
  if(Array.isArray(NOVA.keys)&&!NOVA.keys.length)return;
  if(NOVA.play.key===key&&NOVA.play.st){novaPlayStop();log.info('nova','sample stopped',{kind:key==='hear'?'hear':'voice'});return;}
  novaPlayStop();
  const d=over||novaDraft(),voice=key==='hear'?d.voice:novaPlayVoice(key),tok=NOVA.play.tok+1,t0=performance.now(),kind=key==='hear'?'hear':'voice';
  NOVA.play={key,st:'loading',tok,t0,dur:0};novaPlayPaint();
  const sid=[voice,d.persona,d.humor,d.persona==='custom'?d.custom:'',NOVA.lang].join('|');
  if(!IN_TAURI){
    if(!NOVA.demoHeard){NOVA.demoHeard=true;toast('Hear the voices in the Nova app. This demo plays nothing.');}
    const go=()=>{if(NOVA.play.tok!==tok)return;NOVA.kept.add(sid);NOVA.play.st='playing';NOVA.play.dur=NOVA_DEMO_PLAY;novaPlayPaint();
      NOVA.play.t=setTimeout(()=>{if(NOVA.play.tok===tok){NOVA.play={key:'',st:'',tok};novaPlayPaint();}},NOVA_DEMO_PLAY);};
    const hit=NOVA.kept.has(sid);NOVA.lastCache=hit?'hit':'miss';
    if(hit)go();else NOVA.play.t=setTimeout(go,NOVA_DEMO_LOAD);
    log.info('nova','sample',{kind,cache:NOVA.lastCache});
    return;}
  let outcome='played',cache='',ms=null;
  const prefs={voice,persona:d.persona,humor:d.humor,custom:d.custom,mic:d.mic,speaker:d.speaker};
  try{cache=await desktop.nova.novaSample('hear',voice,NOVA.lang,prefs,m=>{
      if(m?.t!=='playing'||NOVA.play.tok!==tok)return;ms=Math.round(performance.now()-t0);
      NOVA.play.st='playing';NOVA.play.dur=+m.dur_ms||0;novaPlayPaint();});
    NOVA.lastCache=cache;}
  catch(e){const r=novaCode(e);outcome=r;
    /* during a talk a sample plays and the talk waits for it (Rust holds it); EBUSY is only another sample that would not stop */
    if(NOVA.play.tok===tok){
      /* stopped: a newer Play, the stop or a talk starting took over (nothing to say) */
      if(r==='stopped'){}
      else if(r==='EBUSY')toast('Another sample is still playing.');
      else if(r==='ENOKEY')novaKeysOpen();
      else if(r==='silent')toast('Google sent no sound. Try again.');
      else if(r==='limit')toast("Today's free voice limit is used up.");
      else if(r==='refused')toast('Google refused your key. Check it in Settings > Nova AI keys and usage.');
      else toast('Could not play the sample. Try again.');}}
  if(NOVA.play.tok===tok){NOVA.play={key:'',st:'',tok};novaPlayPaint();}
  log.info('nova','sample',{kind,lang:NOVA.lang,outcome,cache:cache||null,ms});
}
/* the draft's sample is fetched ahead (a voice, personality or humor picked), so its Play and Hear it sound at once. Rust
   waits 400 ms after the last pick, runs one at a time (a newer pick stops the older), at most 6 a minute, never during a
   talk or without a key, and counts each as a request in today's use. The demo marks it kept after the same wait */
function novaWarm(){
  if(!novaReady()||(Array.isArray(NOVA.keys)&&!NOVA.keys.length)||NOVA.live||NOVA.starting)return;
  const d=novaDraft();
  if(!IN_TAURI){clearTimeout(NOVA.warmT);const sid=[d.voice,d.persona,d.humor,d.persona==='custom'?d.custom:'',NOVA.lang].join('|');NOVA.warmT=setTimeout(()=>NOVA.kept.add(sid),450);return;}
  desktop.nova.novaSampleWarm({voice:d.voice,persona:d.persona,humor:d.humor,custom:d.custom,mic:d.mic,speaker:d.speaker},NOVA.lang)
    .then(w=>{NOVA.lastWarm=w;}).catch(e=>log.warn('nova','warm-up failed',{reason:novaCode(e)}));
}
/* opening the section: paints at once from what is known; in the app the saved prefs, the voices, the keys (the strip's
   count), today's use (the strip's minutes) and the devices are read apart (the voice list may wait on Google for seconds, the prefs only on Nova's settings file) */
function novaStudioLoad(){novaPaint();novaPrefsRead();novaVoicesRead();novaDevicesRead();novaUsageRead();novaWakeRead();pfNovaKeys();}
async function novaPrefsRead(){
  if(!IN_TAURI||NOVA.prefsState==='read'||NOVA.prefsState==='reading')return;
  NOVA.prefsState='reading';novaPaint();
  try{NOVA.prefs=novaCleanPrefs(await desktop.nova.novaPrefsGet());NOVA.prefsState='read';}
  catch(e){NOVA.prefsState='failed';log.warn('nova','prefs could not be read',{reason:e?.message??String(e)});}
  novaPaint();
}
async function novaVoicesRead(){
  if(!IN_TAURI||NOVA.voices||NOVA.voicesBusy)return;
  NOVA.voicesBusy=true;
  try{const v=await desktop.nova.novaVoices();if(Array.isArray(v)&&v.length){NOVA.voices=v;novaList();novaPaint();}}
  catch(e){log.warn('nova','voices could not be read',{reason:e?.message??String(e)});}
  NOVA.voicesBusy=false;
}
const novaList=()=>{const l=PF.el?.querySelector('[data-nv=list]');if(l){l.innerHTML=novaVoicesHTML();novaListScroll();}};
/* the list shows the picked voice in its middle (once, when it is drawn) */
function novaListScroll(){requestAnimationFrame(()=>{const l=PF.el?.querySelector('[data-nv=list]'),r=l?.querySelector(`[data-nv-v="${CSS.escape(novaDraft().voice)}"]`);if(r)l.scrollTop=r.offsetTop-l.clientHeight/2+r.offsetHeight/2;});}
/* saves NOVA.prefs (the app: Rust; the demo: store). True when saved. The log names which settings changed, never values */
async function novaPrefsSave(){
  if(!novaReady())return false;const p={...novaPrefs()};
  if(!IN_TAURI){const old=store.get(NOVA_PREFS_KEY)||{};store.set(NOVA_PREFS_KEY,p);
    log.info('nova','prefs saved',{changed:Object.keys(p).filter(k=>JSON.stringify(old[k])!==JSON.stringify(p[k])).join(',')});return true;}
  const run=(async()=>{
    try{await desktop.nova.novaPrefsSet(p);return true;}
    catch(e){log.warn('nova','prefs not saved',{reason:e?.message??String(e)});toast("Could not save Nova AI's settings: "+(e?.message||e),5000);return false;}
  })();
  /* the save on its way (novaPrefsFlush waits for it) */
  NOVA.saveP=run;run.finally(()=>{if(NOVA.saveP===run)NOVA.saveP=null;});
  return run;
}
/* a save on its way is waited for */
async function novaPrefsFlush(){if(NOVA.saveP)await NOVA.saveP;}
/* asks Rust to restyle the running talk with what is saved; the number comes back in its restyled event */
function novaRestyleSend(){
  const seq=NOVA.svSeq=(NOVA.svSeq||0)+1;
  desktop.nova.novaRestyle(seq).catch(e=>log.warn('nova','restyle not sent',{reason:novaCode(e)}));
  return seq;
}
/* a change from outside Settings' draft (Nova AI's own nova_settings): saved at once, and a talk running switches to it; the
   page's untouched fields follow */
function novaSet(ch){
  if(!novaReady())return;Object.assign(novaPrefs(),ch);novaPaint();novaNavDot();
  novaPrefsSave().then(ok=>{if(ok&&IN_TAURI&&NOVA.live&&NOVA_STYLE.some(k=>Object.hasOwn(ch,k)))novaRestyleSend();});
}
/* a click on the Nova AI page; true when it was the page's */
function novaStudioClick(t,e){
  /* the Memory group (part 76951) */
  if(t.closest('[data-nv-fold=memory] .nv-fb')&&memSetClick(t,e))return true;
  const pl=t.closest('[data-act=nova-play]');if(pl){if(!pl.disabled)novaPlay('v:'+(pl.closest('[data-nv-v]')?.dataset.nvV||novaDraft().voice));return true;}
  const hr=t.closest('[data-act=nova-hear]');if(hr){if(!hr.disabled)novaPlay('hear');return true;}
  if(t.closest('[data-act=nova-reread]')){novaPrefsRead();return true;}
  if(t.closest('[data-ws-lane],.ws-rule')&&novaWebClick(t,e))return true;
  const fh=t.closest('[data-nv-fh]');if(fh){const g=fh.closest('.nv-fg');novaFold(fh.dataset.nvFh,!g.classList.contains('open'));return true;}
  /* the strip's facts: the keys and today's use, in Settings > Nova AI keys and usage (round 69 E) */
  const go=t.closest('[data-nv-goto]');if(go){novaApiOpen(go.dataset.nvGoto);return true;}
  const g=t.closest('[data-nv-g]');if(g){NOVA.g=g.dataset.nvG;novaList();novaPaint();return true;}
  const l=t.closest('[data-nv-l]');if(l){if(NOVA.lang!==l.dataset.nvL){NOVA.lang=l.dataset.nvL;novaPlayStop();novaWarm();}novaPaint();return true;}
  /* no pick before the saved prefs are read (the columns take no clicks then; this stops keys too) */
  if(!novaReady()&&t.closest('[data-nv-v],[data-nv-p],[data-nv-h]'))return true;
  const v=t.closest('[data-nv-v]');if(v){novaEdit('voice',v.dataset.nvV);return true;}
  const p=t.closest('[data-nv-p]');if(p){novaEdit('persona',p.dataset.nvP);if(p.dataset.nvP==='custom')PF.el?.querySelector('[data-nv-custom]')?.focus({preventScroll:true});return true;}
  const h=t.closest('[data-nv-h]');if(h){novaEdit('humor',+h.dataset.nvH);return true;}
  /* an event's choice (round 70 A): into the draft */
  const tb=t.closest('[data-nv-tell]');if(tb){if(novaTellKey(tb.dataset.nvTell)&&NOVA_TELL_V.some(x=>x[0]===tb.dataset.v))novaEdit(tb.dataset.nvTell,tb.dataset.v);return true;}
  const a=t.closest('[data-act]')?.dataset.act;
  if(a==='nova-apply'){novaApplyDraft();return true;}
  if(a==='nova-discard'){novaDiscard();return true;}
  if(a==='nv-dlg-keep'||a==='nv-dlg-discard'||a==='nv-dlg-apply'){NOVA.ask?.done(a.slice(7));return true;}
  if(a==='nova-devices'){novaDevicesRead();return true;}
  return false;
}

/* ---- Settings > Nova AI, "Wake on Hey Nova" (the wake word) ----
   The Nova app listens for the phrase in Rust (nova_wake.rs: the microphone in shared mode, three small models run on
   this PC, nothing sent anywhere) only while this switch is on, the model files are there and a Google AI key is saved ("nokey" otherwise). It is on
   until the user chooses (the user, 2026-12-07; nova_wake.on with nova_wake.chosen, Rust's is_on) and kept in Nova's
   settings file (the threshold and the patience live there too, with no control yet). The models are not part of Nova:
   Rust reads melspectrogram.onnx, embedding_model.onnx and hey_nova.onnx from <app data>\wake and downloads the missing
   ones on first use (about 3.3 MB, each pinned by size and SHA-256): by itself a moment after Nova starts with the
   switch on (once per run), when the switch is turned on, from Try again, and from Nova AI's nova_settings. Its progress
   comes on the wake channel ({t:'fetch',file,done,total} at most every 100 ms, then {t:'fetch_ok'} or
   {t:'fetch_failed',reason}: offline, blocked, mismatch, disk, or cancelled when the switch went off); the row shows it
   as round 49 A (mockups/round49/a-note.html): a note under the description ("Downloading the wake word, 1.2 of 3.3 MB")
   and a thin bar along the row's bottom, repainted at most once a frame (novaWakePaintSoon); a failure says why in
   orange with Try again. Open folder shows only for model files that would not load (state error).
   NWK is what Rust said last ({on, installed, missing, state, fetch}); it is read when Nova starts, when the section
   opens and when Nova gets the focus while the section shows. Rust also tells every change of the listener's state on
   the wake channel ({t:'state',s}: off, starting, listening, paused, nomic, error, other), so the open row follows at
   once; a state told while an answer was on its way wins over that answer (NWK.seq). "other": another Nova on this PC
   is the one that listens.
   A wake (novaWakeHeard; Rust brought Nova's window to the front) starts the talk a click on Nova AI starts, marked as a
   wake talk (novaStart's third argument: Rust plays a chime, hands over what was said since the phrase and ends the
   talk soon when nobody speaks to Nova AI; a click never passes it). It never ends a talk, and Nova AI stays shown or hidden
   as it was. Rust closes the microphone while a talk runs and for two seconds after a wake; the page tells it to hold
   (novaWakeHold) while Nova AI is switched off, the tour holds Nova AI or Claude's dictation records.
   The demo has no microphone: the row shows there with its switch off and disabled. The log gets states, byte counts and
   reason words only. */
const NWK={known:false,on:false,installed:false,missing:[],state:'off',busy:false,held:null,seq:0,
  fetch:{running:false,done:0,total:0,failed:null},paintF:0};
const NWK_LABEL='Wake on Hey Nova';
/* the size of the three files, for the notes before a download said its own total */
const NWK_MB=3.3;
const NWK_WHY={offline:'Could not download the wake word: no internet.',blocked:'Could not download the wake word: the download was refused.',
  mismatch:'Could not download the wake word: the file was not the expected one.',disk:'Could not save the wake word: its folder cannot be written.'};
const novaWakeMiss=()=>NWK.known&&!NWK.installed;
const nwkMB=n=>(Math.max(0,n)/1e6).toFixed(1);
/* a download runs, or failed and waits for Try again (only while the switch is on and a file is still missing) */
const novaWakeFetching=()=>novaWakeMiss()&&NWK.fetch.running;
const novaWakeFailed=()=>novaWakeMiss()&&NWK.on&&!NWK.fetch.running&&!!NWK.fetch.failed;
/* the folder button shows only for model files that would not load */
const novaWakeFolderShown=()=>NWK.on&&NWK.state==='error';
/* the switch takes no click before Rust answered or while a change is on its way */
const novaWakeLocked=()=>!NWK.known||NWK.busy;
function novaWakeFetchNote(){
  const f=NWK.fetch;
  return `Downloading the wake word, ${nwkMB(f.done)} of ${f.total?nwkMB(f.total):NWK_MB.toFixed(1)} MB`;
}
function novaWakeNotes(){
  if(novaWakeFetching())return `<small class="nw-note" data-nw="fetch">${novaWakeFetchNote()}</small>`;
  if(novaWakeFailed())return `<small class="nu-hit" data-nw="failed">${esc(NWK_WHY[NWK.fetch.failed]||'Could not download the wake word.')} Nova tries again when it next starts.</small>`;
  if(novaWakeMiss())return NWK.on?`<small data-nw="note">Nova downloads the wake word first, about ${NWK_MB} MB.</small>`
    :`<small data-nw="note">Turning it on downloads the wake word, about ${NWK_MB} MB.</small>`;
  /* Rust's state wins once the listener is on (a key added in another Nova counts); the page's key list only speaks for a
     draft that turns it on */
  if((NWK.on&&NWK.state==='nokey')||(!NWK.on&&novaDraft().wake&&Array.isArray(NOVA.keys)&&!NOVA.keys.length))return '<small data-nw="note">Nova listens once a Google AI key is saved.</small>';
  if(NWK.on&&NWK.state==='nomic')return '<small class="nu-hit" data-nw="note">No microphone found. Nova tries again every few seconds.</small>';
  if(NWK.on&&NWK.state==='error')return '<small class="nu-hit" data-nw="note">The wake word model could not be loaded. Check the files in Nova\'s wake folder.</small>';
  if(NWK.on&&NWK.state==='other')return '<small data-nw="note">Another Nova window is listening.</small>';
  return '';
}
const nwkBar=()=>NWK.fetch.total?Math.min(1,NWK.fetch.done/NWK.fetch.total):0;
function novaWakeHTML(){
  if(!IN_TAURI)return `<div class="pf-row top" data-nw="row" data-nv-row="wake"><div class="lb">${NWK_LABEL}<span data-nv-mk></span><small>In the Nova app, saying "Hey Nova" starts a talk without a click. This demo has no microphone.</small></div>${pfSwitch('novaWake',NWK_LABEL,false,true)}</div>`;
  return `<div class="pf-row top" data-nw="row" data-nv-row="wake"><div class="lb">${NWK_LABEL}<span data-nv-mk></span><small>Say "Hey Nova" to start a talk without a click. The microphone stays open while Nova runs, and nothing leaves this PC until the phrase is heard. Words that sound like it can start a talk too.</small><span data-nw="notes">${novaWakeNotes()}</span></div>`+
    `<button class="mini" data-act="nova-wake-retry"${novaWakeFailed()?'':' hidden'}>Try again</button><button class="mini" data-act="nova-wake-folder"${novaWakeFolderShown()?'':' hidden'}>Open folder</button>${pfSwitch('novaWake',NWK_LABEL,novaDraft().wake,novaWakeLocked())}`+
    `<div class="nw-bar" data-nw="bar"${novaWakeFetching()?'':' hidden'}><i style="transform:scaleX(${nwkBar()})"></i></div></div>`;
}
/* the open row follows NWK in place (the switch keeps its motion and shows Settings' draft, round 44 A) */
function novaWakePaint(){
  const row=IN_TAURI&&PF.el?.querySelector('[data-nw=row]');if(!row)return;
  const n=row.querySelector('[data-nw=notes]'),h=novaWakeNotes();if(n&&n._h!==h){n._h=h;n.innerHTML=h;}
  const f=row.querySelector('[data-act=nova-wake-folder]');if(f)f.hidden=!novaWakeFolderShown();
  const r=row.querySelector('[data-act=nova-wake-retry]');if(r)r.hidden=!novaWakeFailed();
  const b=row.querySelector('[data-nw=bar]');if(b){b.hidden=!novaWakeFetching();const i=b.firstElementChild,x=`scaleX(${nwkBar()})`;if(i&&i._x!==x){i._x=x;i.style.transform=x;}}
  const sw=row.querySelector('[data-sw=novaWake]');if(sw){sw.setAttribute('aria-checked',String(novaDraft().wake));sw.disabled=novaWakeLocked();}
}
/* the download's progress repaints the row at most once a frame */
function novaWakePaintSoon(){
  if(NWK.paintF)return;
  NWK.paintF=requestAnimationFrame(()=>{NWK.paintF=0;novaWakePaint();});
}
/* an answer of Rust. seq: NWK.seq when it was asked for; a state or download event Rust told meanwhile is the newer one
   and stays */
function novaWakeTake(i,seq){
  if(!i||typeof i!=='object')return;
  const stale=seq!==undefined&&seq!==NWK.seq,state=stale?NWK.state:String(i.state||'off');
  const f=i.fetch&&typeof i.fetch==='object'?i.fetch:{};
  Object.assign(NWK,{known:true,on:!!i.on,installed:!!i.installed,missing:Array.isArray(i.missing)?i.missing.map(String):[],state,
    fetch:stale?NWK.fetch:{running:!!f.running,done:+f.done||0,total:+f.total||0,failed:typeof f.failed==='string'?f.failed:null}});
  novaWakePaint();nkPaintSoon();if(PF.el){novaPaint();novaNavDot();}
}
/* Rust's state event: the listener's state changed (it found the microphone, loaded no model, another Nova listens...) */
function novaWakeState(s){
  NWK.seq++;NWK.state=String(s||'off');
  novaWakePaint();
}
/* the download's events: progress only changes NWK and asks for a frame; its end reads the files again (the listener
   starts by itself once they are in) */
function novaWakeFetchEvent(m){
  const f=NWK.fetch;NWK.seq++;
  /* the Nova AI check card's Hey Nova row follows the download too (nkPaintSoon: once a frame, only with its chip there) */
  if(m.t==='fetch'){f.running=true;f.failed=null;f.done=+m.done||0;f.total=+m.total||0;novaWakePaintSoon();nkPaintSoon();return;}
  f.running=false;
  if(m.t==='fetch_ok'){f.failed=null;f.done=f.total;log.info('nova','wake model downloaded',{bytes:f.total});}
  else{const r=String(m.reason||'');f.failed=r==='cancelled'?null:r;log.info('nova','wake model not downloaded',{reason:r});}
  novaWakePaintSoon();nkPaintSoon();novaWakeRead();
}
async function novaWakeRead(){
  if(!IN_TAURI||!desktop)return;
  const seq=NWK.seq;
  try{novaWakeTake(await desktop.nova.novaWakeGet(),seq);}
  catch(e){log.warn('nova','wake state could not be read',{reason:novaCode(e)});}
}
/* Try again: one more download (Rust joins a running one) */
async function novaWakeFetch(){
  if(!IN_TAURI||!desktop)return;
  NWK.fetch.failed=null;NWK.fetch.running=true;NWK.fetch.done=0;novaWakePaint();
  const seq=NWK.seq;
  try{novaWakeTake(await desktop.nova.novaWakeFetch(),seq);}
  catch(e){NWK.fetch.running=false;log.warn('nova','wake model download did not start',{reason:novaCode(e)});toast('Could not download the wake word: '+(e?.message||e),5000);novaWakeRead();}
}
/* the switch (Settings, Nova AI's own nova_settings): Rust saves it and starts or ends the listener; turned on without the
   model files it downloads them first. True when it is as asked */
async function novaWakeSet(on){
  on=!!on;if(!IN_TAURI||!desktop||NWK.busy)return false;
  const was=NWK.on,seq=NWK.seq;NWK.busy=true;NWK.on=on;novaWakePaint();
  let ok=true;
  /* the listener starts on its own thread: whether it found the microphone and loaded the models comes as state events */
  try{const i=await desktop.nova.novaWakeSet(on);NWK.busy=false;novaWakeTake(i,seq);log.info('nova','wake switch',{on:NWK.on,state:NWK.state,fetch:NWK.fetch.running});}
  catch(e){ok=false;NWK.busy=false;NWK.on=was;const c=novaCode(e);log.warn('nova','wake switch not saved',{reason:c});
    toast('Could not save the setting: '+(e?.message||e),5000);}
  novaWakePaint();return ok&&NWK.on===on;
}
/* tells Rust when the listener must not hear: Nova AI switched off, the tour holding Nova AI, Claude's dictation recording
   (one microphone at a time). Only a change is sent */
function novaWakeHold(){
  if(!IN_TAURI||!desktop)return;
  const on=SET.nova===false||!!NOVA.held||tiles.some(t=>t.mic&&t.mic.st!=='idle');
  if(on===NWK.held)return;NWK.held=on;
  desktop.nova.novaWakeHold(on).catch(e=>{NWK.held=null;log.warn('nova','wake hold not sent',{reason:novaCode(e)});});
}
/* Claude's dictation has the microphone: Nova's own Talk button knows it (t.mic.st), and dictation started with
   Claude's own key shows only on the Claude window's screen, which is read here (micScreen), once per wake */
function novaWakeDictating(){
  return tiles.some(t=>{
    if(t.mic&&t.mic.st!=='idle')return true;
    if(t.kind!=='agent'||!t.term||t.state==='dead')return false;
    try{return micScreen(t)==='rec';}catch(e){return false;}
  });
}
/* the phrase was heard (Rust's wake event): a talk starts as from a click, marked as a wake talk. Never while one runs
   or starts (a wake never ends a talk), while Nova AI is off or held by the tour, or while Claude's dictation records */
function novaWakeHeard(){
  const why=NOVA.live||NOVA.starting?'talking':!novaCanTalk()?'off':novaWakeDictating()?'dictation':'';
  log.info('nova','wake heard',why?{start:false,why}:{start:true});
  if(!why)novaOnTalk(true);
}
/* from novaInit (the app): the hold first, then the page's channel for wakes and state changes, which also starts the
   listener when its switch is on */
async function novaWakeInit(){
  if(!IN_TAURI||!desktop)return;
  novaWakeHold();
  const seq=NWK.seq;
  try{novaWakeTake(await desktop.nova.novaWakeWatch(m=>{if(m?.t==='wake')novaWakeHeard();else if(m?.t==='state')novaWakeState(m.s);
      else if(m?.t==='fetch'||m?.t==='fetch_ok'||m?.t==='fetch_failed')novaWakeFetchEvent(m);}),seq);
    log.info('nova','wake ready',{on:NWK.on,installed:NWK.installed,state:NWK.state});}
  catch(e){log.warn('nova','wake could not start',{reason:novaCode(e)});}
}

