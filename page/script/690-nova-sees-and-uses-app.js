/* ==================== Nova AI sees and uses Nova (see_app, use_app) ====================
   Spec: docs/superpowers/specs/2026-12-08-nova-sees-and-uses-app-design.md, pieces 1 and 2. The user's goal
   (2026-12-08): whatever can be done with a mouse and a keyboard inside Nova can be done by Nova AI, nothing outside it.
   see_app reads Nova's own page only when it is called (never per frame, never per output): the controls shown
   (buttons, links, switches, checkboxes, tabs, menu items, selects, text fields), grouped by region, top layer first
   (SEE_REGIONS: Nova's question, a menu, the sheets and popovers, toasts, the front window, the cockpit, the sidebar,
   the bars; anything else is "other"), each with a ref (b1, b2...) valid until the next outline; at most
   NOVA_SEE_CTRLS controls and about NOVA_SEE_CHARS characters, the rest summarized. A name is the control's
   aria-label, else its visible text, else its title. Never in it: anything inside a terminal (.xterm) or a frame (the
   preview's page is another document), file contents (the editor), a password or key field's value, and Claude's own
   words in the cockpit (SEE_QUIET: there a control is named by its label only; the answers to Claude's question are
   only counted). A field's value only for Nova's own fields (search boxes, Settings), cut to NOVA_SEE_VAL.
   use_app presses, types in, picks or toggles one control, by ref or by name (case-insensitive, else as novaScore;
   where narrows it to a region or a window; two that fit answer choices with refs, so Nova AI asks). press sends what a
   mouse click sends at the control's center (pointer and mouse down and up, click), so a menu that closes on an
   outside press sees an inside one. type sets a field's value with the input events typing sends (+ Enter), never
   into a terminal, the editor or a key field. Afterwards Nova reads the page again (two frames, then up to
   NOVA_USE_WAIT): when nothing changed the answer is ok + unverified. Approvals: NOVA_PRESS_NEVER is refused with its
   reason, NOVA_PRESS_ASK needs the user's spoken approval (novaApprove, as files delete), both by Nova's own ids; an
   answer to Nova's own question on screen (askChoice) other than its cancel asks too, unless the approved press
   opened that question just now (NOVA_SEE.cover). While a question is up only its own controls take presses. The log
   gets counts, sizes, times, the action kind and the outcome; never a name, typed text or the outline. */
const NOVA_SEE_CTRLS=60,NOVA_SEE_CHARS=2500,NOVA_SEE_VAL=60,NOVA_SEE_NAME=48,NOVA_USE_WAIT=500,NOVA_SEE_WINS=6;
/* refs of the last outline (ref -> element), the next number, and the question an approved press opened */
const NOVA_SEE={refs:new Map(),n:0,cover:null};
const NOVA_USE_ACTS=['press','type','pick','toggle','scroll','menu'];
const SEE_CTRL='button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button],[role=switch],[role=checkbox],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=option],[role=radio],[role=link]';
/* never read: terminals (screen text), the key tips overlay, what is hidden from screen readers */
const SEE_OUT='.xterm,#keytips,[aria-hidden="true"]';
/* Claude's own words (its question, its last lines, what runs under it, Ship's steps), those of a team's agents (their
   questions, the map and the Status panel), and the files and repos of Settings > Backup: named by their label only */
const SEE_QUIET='.ck-tray,.ck-list,.ck-row,.ck-hcard,#ck-notes,#ck-run,.ck-pane,.ck-ask,.ck-steps,.wk-d,.wk-a,.wk-x,.ns-q,.ns-qt,.ns-pl,.tt-need,.tt-over,.tt-map,.st-wrap,.ab-q';
/* the answers to Claude's question: counted, never listed (only the user answers Claude) */
const SEE_ANSWER='[data-ck="answer"],[data-ck="pick"],[data-ck="wk-pick"],[data-ck="wk-send"],[data-ck="send-picks"],[data-ck-ans],[data-ck-note],.tmg [data-g="tta"]';
/* fields whose value is never said */
const SEE_SECRET='input[type=password],[data-nova=key],[data-onb-key],.ed textarea,[data-ck-ans],[data-ck-note],.tt-pop textarea';
const seeQ=s=>'"'+ndCut(s,60)+'"';
/* a menu's title ("Open in nova"); a sub-menu's after its menu's ("nova · main > Switch branch") */
function seeMenuTitle(el){
  const t=el.querySelector('.hd')?.textContent||'';
  return el===subMenu&&menu?.isConnected?(menu.querySelector('.hd')?.textContent||'')+' > '+t:t;
}
const seeWin=el=>tiles.find(t=>t.el===el);
/* the regions, top layer first. name: the outline's label; short: how a phrase or a choice says where */
const SEE_REGIONS=[
  {id:'dialog',sel:'.dlg',top:true,name:el=>'question '+seeQ(el.getAttribute('aria-label')||el.querySelector('h3,h2')?.textContent||''),short:()=>'the question'},
  /* named by its title, a sub-menu by its menu's too: an approval's key and phrase say which menu (seeAsk) */
  {id:'menu',sel:'.menu',top:true,name:el=>'menu '+seeQ(seeMenuTitle(el)),short:el=>'the menu '+seeQ(seeMenuTitle(el))},
  {id:'gate',sel:'.gate',top:true,name:()=>'start-up message',short:()=>'the start-up message'},
  {id:'setup',sel:'.nwz.su:not(.away)',name:()=>'set up Nova',short:()=>'the setup'},
  {id:'tour',sel:'.onb',name:()=>'welcome tour',short:()=>'the tour'},
  {id:'settings',sel:'.prefs',
    name:el=>{const k=el.classList.contains('ccs')?'control center':el.classList.contains('ck-ship')?'ship':'settings',h=el.querySelector('.pf-head h2')?.textContent?.trim();return k+(h&&h.toLowerCase()!==k?' > '+ndCut(h,40):'');},
    short:el=>el.classList.contains('ccs')?'the control center':el.classList.contains('ck-ship')?'ship':'settings'},
  {id:'update',sel:'.wn,#upd',name:el=>el.id==='upd'?'update card':"what's new",short:el=>el.id==='upd'?'the update card':"what's new"},
  {id:'search',sel:'.spot',name:()=>'search bar',short:()=>'the search bar'},
  {id:'popover',sel:'#cpop,#gpop,#svcard,#clone-card,.pinpop,.cap-win,.mdrop,.upcard,#rpeek,.nd,.am-p',name:el=>ndCut(el.getAttribute('aria-label')||'popover',40),short:el=>ndCut(el.getAttribute('aria-label')||'the popover',40)},
  {id:'peek',sel:'.peek',name:el=>ndCut(el.getAttribute('aria-label')||'peek',60),short:()=>'the peek'},
  {id:'toast',sel:'#ck-notes,.toast',name:el=>el.id==='ck-notes'?'notifications':'toast',short:el=>el.id==='ck-notes'?'the notification':'the toast',
    info:el=>el.id==='ck-notes'?'':seeQ(el.textContent)},
  /* Nova AI's cards (a card by its title; what a card holds is the user's: .ns-q, label only); her chips are the Nova AI hub's
     right wing and belong to the hub below */
  {id:'cards',sel:'.ns-card',name:el=>'card '+seeQ(el.querySelector('.ns-t')?.textContent||''),
    short:el=>'the card '+seeQ(el.querySelector('.ns-t')?.textContent||'')},
  {id:'window',sel:'.tile',
    name:el=>{const t=seeWin(el);if(!t)return 'window';const i=novaWinInfo(t);return 'window '+i.id+' '+i.kind+' '+seeQ(i.title)+(i.state?' '+i.state:'')+(i.front?' (front)':'')+(i.folded?' (folded)':'');},
    short:el=>{const t=seeWin(el);return t?novaWinsSay([t]):'a window';}},
  {id:'cockpit',sel:'#ck-panel',name:()=>'cockpit',short:()=>'the cockpit'},
  {id:'sidebar',sel:'#side',name:()=>'sidebar',short:()=>'the sidebar',
    info:()=>{let n=0;for(const r of document.querySelectorAll('#tree .row'))if(r.getClientRects().length)n++;return 'folder '+seeQ(baseName(String(rootPath).replace(/[\\/]+$/,''))||rootPath)+', '+novaS(n,'item','items');}},
  /* the app's top bar (NOVA AI is in it; the demo has NOVA AI and its banner on their own), the window bar, the edges */
  {id:'bars',sel:'#topbar,#strip,#nova-ai,#surface>.banner,#side-tab,#menu-btn,#drift',
    name:el=>el.id==='topbar'?'top bar':el.id==='strip'?'window bar':el.id==='nova-ai'?'NOVA AI':el.classList.contains('banner')?'demo banner':el.id==='drift'?'Drift':'edge',
    short:el=>el.id==='topbar'?'the top bar':el.id==='strip'?'the window bar':el.id==='nova-ai'?'NOVA AI':el.classList.contains('banner')?'the demo banner':el.id==='drift'?'Drift':'the edge',
    /* the race's own buttons are the user's (they are in its shadow root): only that it is up */
    info:el=>el.id==='drift'?'the race is up':''},
  /* the Nova AI hub (round 73 C): the dock on the board's bottom edge; its windows wing is the window bar above (#strip,
     found first), so only the hub button and the chips wing are the hub's own */
  {id:'bars',sel:'#hub',name:()=>'Nova AI hub',short:()=>'the Nova AI hub'}];
/* what "where" may name (see_app and use_app): a region id, or a test on a group */
const SEE_WHERE={dialog:'dialog',question:'dialog',gate:'gate',menu:'menu',tour:'tour',settings:'settings','control center':g=>g.label.startsWith('control center'),
  ship:g=>g.label.startsWith('ship'),update:'update',"what's new":'update',search:'search','search bar':'search',popover:'popover',peek:'peek',
  toast:'toast',toasts:'toast',notification:'toast',notifications:'toast',dock:g=>g.R.id==='cards'||g.el?.id==='hub',chips:g=>g.R.id==='cards'||g.el?.id==='hub',cards:'cards',card:'cards',window:'window',windows:'window',cockpit:'cockpit','agent panel':'cockpit',
  sidebar:'sidebar',files:'sidebar',bar:'bars',bars:'bars','top bar':'bars','window bar':'bars',hub:'bars','nova hub':'bars',other:'other'};
/* on the way out (or not in yet): a layer without its shown class, a window closing. By class, not by opacity: a menu
   or a question fading in is still at opacity 0 in its first frames, and a window's hover buttons are see-through
   until the pointer comes */
const SEE_GONE='.menu:not(.on),.dlg:not(.on),.prefs:not(.on),.wn:not(.on),.upd:not(.in),.spot:not(.on),.peek:not(.on),.toast:not(.on),.ck-note:not(.on),'+
  '#cpop:not(.on),#gpop:not(.on),#svcard:not(.on),.mdrop:not(.on),#rpeek:not(.on),.am-p:not(.on),.ck-panel:not(.on),.nd.pre,.tile.closing';
/* shown: laid out, not hidden (also by an ancestor), not on its way out, not behind an open sheet (inert) */
const seeShown=el=>el.isConnected&&el.getClientRects().length>0&&(!el.checkVisibility||el.checkVisibility({visibilityProperty:true}))&&!el.closest('[inert]')&&!el.closest(SEE_GONE);
const seeClean=s=>String(s??'').replace(/\s+/g,' ').trim();
function seeKind(c){
  const tag=c.tagName,role=c.getAttribute('role')||'',type=String(c.type||'').toLowerCase();
  if(tag==='SELECT')return 'select';
  if(tag==='INPUT'){if(type==='checkbox')return 'checkbox';if(type==='radio')return 'option';if(type==='range')return 'slider';
    if(/^(button|submit|reset|image|color|file)$/.test(type))return 'button';return 'field';}
  if(tag==='TEXTAREA')return 'field';
  if(role==='switch')return 'switch';if(role==='checkbox'||role==='menuitemcheckbox')return 'checkbox';if(role==='tab')return 'tab';
  if(role==='option'||role==='radio')return 'option';if(role==='menuitem')return 'item';
  if(tag==='A'||role==='link')return 'link';
  if(c.matches('#tree .row'))return 'row';
  return 'button';
}
/* a control's name: aria-label, else its visible text, else its tip (data-tip) (Claude's words: the label or the bold title) */
function seeName(c,kind){
  /* a sidebar row: the file or folder name (its title is the full path) */
  if(kind==='row')return ndCut(seeClean(c.querySelector('.nm')?.textContent),NOVA_SEE_NAME);
  const field=kind==='field'||kind==='select'||kind==='slider'||c.tagName==='INPUT',quiet=!!c.closest(SEE_QUIET);
  let n=seeClean(c.getAttribute('aria-label'));
  if(!n&&c.labels?.length)n=seeClean(c.labels[0].innerText);
  /* a menu item: its name, not the hint beside it ("Push", not "Push ↑2 to push") */
  if(!n&&c.classList.contains('mi'))n=seeClean(c.querySelector('.nm')?.textContent);
  if(!n&&!field)n=quiet?seeClean(c.querySelector('b,strong')?.textContent):seeClean(c.innerText);
  /* the tip (data-tip: what title was before the page's one tooltip; never inside Claude's words) */
  if(!n&&!quiet)n=seeClean(c.dataset.tip||c.getAttribute('placeholder'));
  if(!n)n=seeClean(String(c.dataset.tl||'').replace(/\s*\(?\{k\}\)?/g,''));
  if(!n&&c.dataset.key)n=seeClean(hkItem(c.dataset.key)?.d);
  if(!n&&field)n=seeClean(c.closest('.pf-row')?.querySelector('.lb')?.firstChild?.textContent);
  return ndCut(n,NOVA_SEE_NAME);
}
/* a field's value may be said: Nova's own fields only, never a secret */
const seeValOk=c=>!c.matches(SEE_SECRET)&&!c.closest(SEE_QUIET)&&(!!c.closest('.prefs,#side,.spot,#cpop,.mdrop,.dlg')||/search|find|filter/i.test((c.getAttribute('aria-label')||'')+' '+(c.placeholder||'')));
function seeCtrl(c){
  const kind=seeKind(c),on=a=>c.getAttribute(a)==='true',st=[];let val=null;
  if(kind==='switch'||kind==='checkbox')st.push((c.tagName==='INPUT'?c.checked:on('aria-checked'))?'on':'off');
  else if(kind==='option'){if(c.tagName==='INPUT'?c.checked:on('aria-selected')||on('aria-checked'))st.push('selected');}
  else if(kind==='tab'){if(on('aria-selected')||on('aria-pressed')||c.getAttribute('aria-current')==='true')st.push('selected');}
  else if(kind==='button'||kind==='item'||kind==='link'){if(on('aria-pressed'))st.push('pressed');if(on('aria-expanded'))st.push('open');
    const cur=c.getAttribute('aria-current');if(cur&&cur!=='false')st.push('current');}
  if(kind==='select')val=seeClean(c.selectedOptions?.[0]?.text);
  else if(kind==='slider')val=String(c.value);
  else if(kind==='field'&&seeValOk(c))val=c.value;
  else if(kind==='row'&&c.classList.contains('dir')){const u=c.nextElementSibling;st.push(u&&u.tagName==='UL'&&!u.hidden?'open':'closed');}
  if(c.disabled||on('aria-disabled'))st.push('disabled');
  /* raw: for "did it change" only, never said */
  const raw=kind==='field'||kind==='select'||kind==='slider'?String(c.value).length+':'+String(c.value).slice(0,40):'';
  /* alt: another name a call may use (a field's placeholder, a button's title), matched, never said */
  const alt=kind==='row'||c.closest(SEE_QUIET)?'':seeClean(c.getAttribute('placeholder')||c.dataset.tip);
  /* ctx: a Settings row's label beside a short button ("Show", "Reset"), said in brackets after the name */
  const name=seeName(c,kind),lb=kind!=='field'&&kind!=='select'&&kind!=='slider'&&kind!=='switch'&&!c.closest(SEE_QUIET)?seeClean(c.closest('.pf-row')?.querySelector('.lb')?.firstChild?.textContent):'';
  /* key: the control's shortcut id (data-key), said after its name: nova_action runs it */
  const key=c.dataset.key&&hkItem(c.dataset.key)?c.dataset.key:'';
  return{el:c,kind,name,ctx:lb&&lb.toLowerCase()!==name.toLowerCase()?ndCut(lb,40):'',alt:alt.length<=NOVA_SEE_NAME?alt:'',st,val,raw,key};
}
/* the whole page now: groups (one per shown region root, top layer first; the front window first among windows), each
   with its controls; rows: the sidebar's file rows too */
function seeScan(o={}){
  const groups=[];
  for(const R of SEE_REGIONS){
    let els=[...document.querySelectorAll(R.sel)].filter(el=>seeShown(el)&&!el.closest(SEE_OUT));
    if(R.top)els.reverse();
    if(R.id==='window')els=els.map(el=>({el,t:seeWin(el)})).filter(x=>x.t&&hkLive(x.t))
      .sort((a,b)=>(b.t===front)-(a.t===front)||(+b.el.style.zIndex||0)-(+a.el.style.zIndex||0)).map(x=>x.el);
    for(const el of els)groups.push({R,el,label:R.name(el),short:R.short(el),info:R.info?.(el)||'',ctrls:[],answers:0});
  }
  const other={R:{id:'other'},el:null,label:'other',short:'Nova',info:'',ctrls:[],answers:0};
  let unnamed=0;const bare=[];
  for(const c of document.querySelectorAll(o.rows?SEE_CTRL+',#tree .row':SEE_CTRL)){
    if(c.closest(SEE_OUT)||c.parentElement?.closest('button,a[href]')||!seeShown(c))continue;
    const g=groups.find(x=>x.el.contains(c))||other;
    if(c.matches(SEE_ANSWER)){g.answers++;continue;}
    const x=seeCtrl(c);if(!x.name){unnamed++;bare.push({el:c,g});continue;}
    x.g=g;g.ctrls.push(x);
  }
  /* the scroll areas that can scroll (SEE_SCROLLS), last in their group: kind scroll, state its place (seeScrollAt) */
  const seen=new Set();
  for(const S of SEE_SCROLLS)for(const el of document.querySelectorAll(S.sel)){
    if(seen.has(el)||!seeScrollShown(el,S))continue;seen.add(el);
    const g=groups.find(x=>x.el.contains(el))||other,name=ndCut(S.name(el),NOVA_SEE_NAME);if(!name)continue;
    g.ctrls.push({el,kind:'scroll',name,ctx:'',alt:'',st:[seeScrollAt(el)],val:null,raw:'',g,minor:!!S.minor});
  }
  if(other.ctrls.length)groups.push(other);
  return{groups,unnamed,bare,modal:groups.find(g=>g.R.id==='dialog')||null};
}
const seeCtrls=gs=>gs.flatMap(g=>g.ctrls);
/* the groups where names: null (none), the groups, or {error} */
function seeWhere(s,where){
  const w=seeClean(where).toLowerCase();if(!w)return null;
  if(/^(?:all|everything|הכל|כל)$/.test(w))return s.groups;
  const k=Object.hasOwn(SEE_WHERE,w)?SEE_WHERE[w]:Object.hasOwn(SEE_WHERE,w.replace(/^the\s+/,''))?SEE_WHERE[w.replace(/^the\s+/,'')]:null;
  if(k)return s.groups.filter(g=>typeof k==='function'?k(g):g.R.id===k);
  const r=novaWins(where,false);
  if(r.error)return r.choices?r:{error:'Nova has no region or window called '+seeQ(where)+'. Say all, a region (question, menu, settings, toast, cockpit, sidebar, search, bars, windows) or a window.'};
  return s.groups.filter(g=>g.el===r.ts[0].el);
}
/* what see_app and a name look at without where: the top layer when a question is up, else everything but the
   windows behind the front one */
function seeDefault(s){
  if(s.modal)return[s.modal];
  return s.groups.filter(g=>g.R.id!=='window'||(hkLive(front)&&g.el===front.el));
}
/* [b4 switch Wake on Hey Nova: on], [b3 Settings (key app.settings)] */
function seeFmt(r,x){
  const k=x.kind==='button'||x.kind==='item'?'':x.kind==='row'?(x.el.classList.contains('dir')?'folder ':'file '):x.kind+' ';
  const v=x.val==null?'':' = '+(x.kind==='field'?JSON.stringify(ndCut(x.val,NOVA_SEE_VAL)):ndCut(x.val,40));
  return '['+r+' '+k+x.name+(x.key?' (key '+x.key+')':'')+(x.ctx?' ('+x.ctx+')':'')+v+(x.st.length?': '+x.st.join(', '):'')+']';
}
/* the outline: new refs, the caps, the rest summarized */
function seeText(s,gs,where){
  NOVA_SEE.refs=new Map();NOVA_SEE.n=0;
  const lines=[];let n=0,chars=0,cut=false;
  for(const g of gs){
    const parts=[],scr=[];let left=0;
    for(const x of g.ctrls){
      /* a scroll area is a few words and the way to move a long list: never cut by the caps */
      const sc=x.kind==='scroll';
      if(!sc&&(n>=NOVA_SEE_CTRLS||chars>=NOVA_SEE_CHARS)){left++;continue;}
      const r='b'+(NOVA_SEE.n+1),f=seeFmt(r,x);
      if(!sc&&chars+f.length+1>NOVA_SEE_CHARS){left++;chars=NOVA_SEE_CHARS;continue;}
      NOVA_SEE.n++;NOVA_SEE.refs.set(r,x.el);(sc?scr:parts).push(f);n++;chars+=f.length+1;
    }
    if(!parts.length&&!scr.length&&!g.info&&!g.answers&&!left&&g.R.id!=='window')continue;
    let line=g.label+(g.info?' ('+g.info+')':'')+':'+(parts.length?' '+parts.join(' '):'');
    if(g.answers)line+=' Claude asks you something here ('+novaS(g.answers,'answer','answers')+'); only you answer it.';
    if(left){line+=' and '+left+' more';cut=true;}
    if(scr.length)line+=' '+scr.join(' ');
    lines.push(line);chars+=g.label.length+2;
  }
  if(!where){
    if(s.modal){const b=[...new Set(s.groups.filter(g=>g!==s.modal&&(g.ctrls.length||g.answers)).map(g=>g.short))];
      if(b.length)lines.push('Behind the question (answer it first): '+ndCut(b.join(', '),300)+'.');}
    else{const ws=s.groups.filter(g=>g.R.id==='window'&&!gs.includes(g));
      if(ws.length)lines.push(novaS(ws.length,'more window','more windows')+': '+ws.slice(0,NOVA_SEE_WINS).map(g=>g.label.replace(/^window /,'')).join(', ')+(ws.length>NOVA_SEE_WINS?' and '+(ws.length-NOVA_SEE_WINS)+' more':'')+'. Say where to see one.');}}
  if(cut)lines.push('Some controls were left out: call see_app with where (a region or a window) to see them.');
  return{text:lines.join('\n')||'Nova shows nothing Nova AI can use right now.',count:n};
}
/* the top question on screen (askChoice, the clone wizard): while it is up only its own controls take presses */
const seeModal=()=>[...document.querySelectorAll('.dlg')].reverse().find(seeShown)||null;
/* the page's state for "did it change": the regions, the front window, every control's name, kind and state */
function seeSig(){
  const s=seeScan({rows:true});
  return (hkLive(front)?front.wid:'')+'|'+s.groups.map(g=>g.label+'('+g.info+')'+g.answers+':'+g.ctrls.map(x=>x.name+'/'+x.kind+'/'+x.st.join(',')+'/'+x.raw).join(';')).join('|');
}
const seeFrame=()=>new Promise(r=>{let d=false;const f=()=>{if(!d){d=true;r();}};requestAnimationFrame(f);setTimeout(f,80);});
/* a ref for el: its ref in the last outline, else a new one (choices name controls by ref) */
function seeRef(el){for(const [r,e] of NOVA_SEE.refs)if(e===el)return r;const r='b'+(++NOVA_SEE.n);NOVA_SEE.refs.set(r,el);return r;}

/* ---- use_app's approvals: Nova's own ids, each entry with why ----
   NOVA_PRESS_NEVER: refused with the reason (type: only for typing). NOVA_PRESS_ASK: the user's spoken approval
   first (verb: the phrase's verb, "I approve pushing ..."). Nova draws no approval control of its own for Nova AI's
   requests (they are spoken), so the "approval Nova AI cannot press for the user" on screen is Nova's own question:
   its answers ask (seeAsk), and one that deletes for good is never pressed. */
const NOVA_PRESS_NEVER=[
  /* the answers to Claude's question (the window's tray, the cockpit's Needs you, the work drawer): only the user */
  {sel:SEE_ANSWER,why:"That answers Claude's question, which only you do: click your answer in Nova."},
  /* agents together (parts 136, 324 and 3244): starting an agent on another agent's request, an answer to a
     member's question, Continue, Push, the work into the project and Stop for one agent; they act only on the user's own click
     too. Her own way is nova_tool team */
  {sel:'.tm-ask button,.tm-ask input,.tmg [data-g=go],.tmg [data-g=ans],.tmg [data-g=push],.tmg [data-g=nopush],.tmg [data-g=tta],.tmg [data-g=ttsend],.tmg [data-g=putin],.tt-own,.tt-stop,.tm-msg button',why:'Only you start agents this way, answer them or decide about their work: click it yourself.'},
  /* the Status panel of a team (part 3247): each press can send what the agents wrote to Claude */
  {sel:'.tmg [data-g=status],.tmg [data-g=stagain],.tmg [data-g=stshut]',why:'Only you ask for the team\'s status: click it yourself.'},
  /* the card at the end of a team (part 3245): Send, Close, Stay, a push, and the field */
  {sel:'.tt-pop button,.tt-pop textarea',why:'Only you say what the team does next'},
  /* what would take the keys from where the user types: in the team, or in a window that goes when the team fills the board (part 3244) */
  {test:el=>ttHidesKeys(el),why:'The user is typing in a window of the team, or in its card at the end, and that would take the keys away from there. They can click it themselves.'},
  {test:el=>ttFillHides(el),why:'The user is typing in another window, and that would hide it. They can click it themselves.'},
  /* the start window of a team (part 324): what the user starts is what they read there, so nothing in it changes by her */
  {test:el=>!!el.closest('.tm-sheet')&&el.dataset?.a!=='no',why:'Only you change what is in this window and start the team: do it yourself, or cancel it and ask for another goal or size.'},
  /* what else types into, or stops, an agent of a team that is at work or waits for the user (part 757) */
  {test:el=>tmHandsOff(el),why:'That goes into the window of an agent of a team, or stops it. Only you do that: click it yourself.'},
  /* the mockup preview's Send (part 470): it types into a program, or answers the agent that asked about the mockups */
  {sel:'[data-wv="send"]',why:'That tells an agent which mockup you want, and only you choose: click Send yourself.'},
  /* the inner browser (parts 326 and 327): which site an agent may use, what Point sends, Take over, and what is allowed or kept in Settings */
  {sel:'.br-ask button,.br-note button,.br-note textarea,.br-drive button,[data-sw="agentWeb"],[data-act^="web-"]',why:'Only you decide what agents do in the browser: click it yourself.'},
  /* Settings > Agents: whether the user's own agent windows ask before they act (part 135, agFree) */
  {sel:'[data-ai="free"]',why:'Only you decide whether agents ask for permission: click it yourself in Settings > Agents.'},
  /* the task card's Keep waiting (slice 6, Task 3): after a restart a stored task goes into Claude only by the user's click */
  {sel:'[data-tk="keep"]',why:'Only you let a task wait again after Nova restarted: click Keep waiting.'},
  /* NOVA AI, its key and Nova AI's menu item "Start a talk" / "End the talk" */
  {sel:'[data-key="nova.talk"],[data-mid="nova.talk"]',why:'That starts or ends this talk. Say goodbye to end it.'},
  /* Settings > Nova AI's head switch turns Nova AI off */
  {sel:'[data-sw="nova"]',why:'That turns Nova AI off; only you do that, in Settings > Nova AI.'},
  /* the Nova AI hub's Dock: Left, Center and Right (the user, 2026-12-14): only the user moves the dock */
  {sel:'[data-mid^="hub.pos."]',why:'Only you move the Nova AI hub: right-click it and pick Dock: Left, Center or Right yourself.'},
  /* the top bar's close: Nova and every terminal in it close */
  {sel:'#tb-close',why:'That closes Nova with every terminal in it; only you close Nova.'},
  /* Settings > Nova AI keys and usage > Web answers: the Tavily key's Paste, Save and test, Test, Remove and its confirm (ws-site, the
     link to Tavily's site, is a link and follows the link rule); the same buttons act only on a trusted click (novaWebClick) */
  {sel:'[data-act^="ws-"]:not([data-act="ws-site"])',why:'Only you change the web search key: click it yourself in Settings > Nova AI keys and usage.'},
  /* the Google AI keys (the user, 2026-12-13: Nova AI presses no API key button, not even Remove with a spoken approval):
     Settings > Nova AI keys and usage's Save and test, Test, Up, Remove and its confirm, the needs-a-key strip's Save and test on
     Settings > Nova AI, the tour's and the one-time card's Save; the same buttons and Enter in a key field act only on the
     user's own click or key (NOVA_KEY_ACTS, e.isTrusted) */
  {sel:'[data-act="nova-save"],[data-act="nova-test"],[data-act="nova-up"],[data-act="nova-rm"],[data-act="nova-rm-yes"],[data-o="nova-save"]',why:'Only you change or test your Google AI keys: click it yourself in Settings > Nova AI keys and usage.'},
  /* the agents list's Install runs the maker's installer (part 135); it acts only on a trusted click too */
  {sel:'[data-act="mods-install"],[data-act="mods-remove"],[data-act="codex-hooks"],.nwz.su button',why:'Only you change what Nova adds to your agents and set Nova up: click it yourself.'},
  {sel:'[data-ai="install"]',why:'Only you install a program: click Install yourself.'},
  /* Settings > Backup (part 082): what is saved, uploaded and restored; its buttons act only on a trusted click too */
  {sel:'[data-ab]',why:'Only you decide what is saved, uploaded and restored: click it yourself in Settings > Backup.'},
  /* the setup wizard's key buttons (round 71 A): the Google key's Paste, Save and test, Test and Use another key, the Tavily
     key's Paste, Save and test and Use another key; they act only on the user's own click or key (nwzClick, e.isTrusted) */
  {sel:'[data-nwz-key]',why:'Only you add or test your keys: click it yourself in the setup.'},
  /* key fields (Settings > Nova AI keys and usage's, the strip's add row on Settings > Nova AI, the tour's): Nova AI never reads or types a key */
  {sel:'input[type=password],[data-nova=key],[data-onb-key]',why:'Nova AI never handles key secrets: paste the key yourself.'},
  /* the sidebar's folder field: Nova AI's files stay inside the sidebar folder (side.root) */
  {sel:'#root-in',type:true,why:'Nova AI works only inside the sidebar folder; only you change the folder.'},
  /* the file editor: typing would replace the whole file */
  {sel:'.ed textarea',type:true,why:'Nova AI never types into the file editor. Ask Claude to change the file.'},
  /* the answer card's follow-up field and Nova AI's suggested follow-ups: what they send reaches Nova AI as the user's own
     typed words, so Nova AI never types into the field nor presses a pill (nsTypeToNova refuses such events too) */
  {sel:'input[data-key="nova.ask"],.ns-an-sug button',why:"Those are the user's typed words to Nova AI; only the user types or picks them."},
  /* the error card's Send to Claude (part 7694, the button from slice 4's Task 5) and the items of the menu it opens
     (tfSendMenu with a src: data-mid="er.send"): they paste Nova AI's suggestion into Claude, so only the user's own
     click sends it (ruling F6) */
  {sel:'[data-er="send"],[data-mid="er.send"]',why:"Only you send it: the card's Send is your click."},
  /* the error card's Copy and Copy the fix (part 7694) and What Claude did's Copy (part 7696): they write the clipboard,
     which only the user's own click overwrites */
  {sel:'[data-er="copy"],[data-er="copyfix"],[data-cd="copy"]',why:"Only you copy it: the card's Copy is your click."},
  /* the plan and command cards (slice 5, parts 7697 to 7699): Approve, Run this step, Commit, Push, Stop, Cancel, the
     message editor and every field or link there are the user's own click or typing; Nova AI never presses or types there
     (only you approve) */
  {sel:'.ns-pl button,.ns-pl [contenteditable],.ns-pl input,.ns-pl textarea,.ns-pl select,.ns-pl [role=button],.ns-pl a[href]',why:"Only you approve: the plan and command cards' buttons are your click."},
  /* Nova AI's memory (part 76951): the Memory card's buttons and fields, the About you form, Settings > Nova AI's memory
     switch and Change folder, and Nova's question before a note is forgotten. Nova AI keeps and forgets notes only through
     her own tools and the user's yes; Keep and Skip act only on the user's own click (memKeep, memSkip) */
  {sel:'.nmc button:not([data-mc=folder]),.nmc textarea,.nmc input,.nmc [role=button],.nmf button,.nmf input,.nmf textarea,[data-sw="novaMemory"],[data-act="mem-change"]',why:'Only you change your notes and profile on the Memory card or in Settings. Ask Nova AI to remember or forget something instead.'},
  {test:el=>!!el.closest('.dlg[aria-label="Forget this note?"],.dlg[aria-label="Turn memory on?"]'),why:'Only you answer that question about your notes.'},
  /* a team with several builders (parts 3242 and 3244): whether it, or one of its agents, goes on or stops (tt-), and what
     becomes of its merged work */
  {test:el=>!!el.closest('.dlg')&&/^tt-/.test(el.dataset?.ans||'')||!!el.closest('.dlg[aria-label="Stop the team?"],.dlg[aria-label="Close the team?"]')&&['drop','keep','put'].includes(el.dataset?.ans),why:'Only you decide about the team and its work: click your answer in Nova.'},
  /* the Nova AI check card's Fix buttons (round 81 B, part 76992): one opens Windows Settings, outside Nova; they act only on
     the user's own click (nkClick, e.isTrusted) */
  {sel:'[data-nk-fix]',why:'Only you fix that: click the button on the Nova AI check card.'},
  /* Nova's question for Shift+Delete: Nova AI never deletes for good */
  {test:el=>!!el.closest('.dlg')&&/permanently|for good/i.test(el.textContent),why:'Nova AI never deletes for good.'}];
const NOVA_PRESS_ASK=[
  /* the cockpit's and a row's Stop: Ctrl+C to Claude or the command (as term.ctrlc), then it offers to end it */
  {sel:'[data-ck="stop"]',verb:'stopping'},
  /* a dev server's Stop, Restart and Restart on the network: Ctrl+C, or its process ends */
  {sel:'[data-sv="stop"],[data-sv="restart"],[data-sv="host"]',verb:'stopping'},
  /* Kill port (it also asks on screen, naming the process) */
  {sel:'[data-sv="kill"]',verb:'killing'},
  /* the Machine's End process and GPU power presets, a scheduled task's Pause (they ask on screen too) */
  {sel:'[data-mx="kill"]',verb:'ending'},
  {sel:'[data-mx="power"]',verb:'changing'},
  {sel:'[data-mx="jb-pause"]',verb:'pausing'},
  /* a watch, a phone pairing or a Ship convention removed (a Google AI key's Remove is NOVA_PRESS_NEVER) */
  {sel:'[data-mx="wt-rm"],[data-mx="pair-rm"],[data-act="conv-rm"]',verb:'removing'},
  /* pushes: Ship's Ship and Push all, the window git chip's Push */
  {sel:'[data-sh="ship"],[data-sh="pushall"],[data-mid="wg.push"]',verb:'pushing'},
  /* a Ship step's Retry (runs that step again, the push too) and Hand to Claude (Claude pulls, commits and pushes) */
  {sel:'[data-sh="hand"],[data-sh="retry"]',verb:'pushing'},
  /* the review's Apply in the search bar (data-ap: rpBar marks it in the review only): one approval for the whole
     set, keyed on that review (rpPressAsk), so it is never spent on another */
  {sel:'[data-rv="go"][data-ap]',verb:'replacing',ask:()=>rpPressAsk()},
  /* a file's menu item Run <file> (fileRunners): keyed on the file's exact path too, so an approval for one file
     never runs another; the user's own click runs at once, as ever */
  {sel:'[data-mid="file.run"]',verb:'running',ask:x=>seeAskOf(x,'running',x.el._path||'')},
  /* Restart now (Start as administrator) and installing an update: Nova restarts and every terminal ends */
  {sel:'[data-act="restart"],[data-up="go"],[data-wn="now"]',verb:'restarting'},
  /* resets that drop the user's own choices: Settings' defaults, shortcuts, Ship's conventions, the models */
  {sel:'[data-act="reset"],[data-act="keys-reset"],[data-act="conv-reset"],[data-am="reset"]',verb:'resetting'},
  /* Settings > Nova AI's changes thrown away */
  {sel:'[data-act="nova-discard"],[data-act="nv-dlg-discard"]',verb:'discarding'},
  /* What Nova AI did's Clear (both talks go) */
  {sel:'[data-nd-a="yes"]',verb:'clearing'},
  /* menu items (use_app menu): a folder's Stop the dev server, the window git menu's Pull and its Switch branch list */
  {sel:'[data-mid="sv.stop"]',verb:'stopping'},
  {sel:'[data-mid="wg.pull"]',verb:'pulling'},
  {sel:'[data-mid="wg.switch"]',verb:'switching'}];
const SEE_TERMY=/\b(?:terminal|shell|console|powershell|cmd|bash|claude)\b|טרמינל|מסוף|קלוד/i;
const SEE_TERM='Nova AI never types into a terminal. To give Claude text, use send_to_claude; a paste into a terminal is nova_action term.paste.';
function seeNever(el,act){
  if(el.closest('.xterm'))return SEE_TERM;
  for(const e of NOVA_PRESS_NEVER){if(e.type&&act!=='type')continue;if(e.sel?el.matches(e.sel):e.test(el))return e.why;}
  return '';
}
/* the approval this press needs (novaApprove's request), or null */
function seeAsk(x){
  const el=x.el,e=NOVA_PRESS_ASK.find(e=>el.matches(e.sel));let verb=e?.verb||null;
  /* an entry with its own request (ask: what exactly runs, in its key) */
  if(e?.ask)return e.ask(x);
  const q=el.closest('.dlg[role=alertdialog]');
  if(!verb&&q&&el.dataset.ans&&el.dataset.ans!=='cancel'&&NOVA_SEE.cover!==q)verb='answering';
  if(!verb)return null;
  return seeAskOf(x,verb);
}
/* the request for x's press: its phrase names the control and its region; also (a path) joins the key only */
function seeAskOf(x,verb,also){
  const act=(verb+' '+x.name+(x.ctx?' ('+x.ctx+')':'')+' in '+x.g.short).slice(0,140);
  return{tool:'use_app',key:['use_app',verb,x.name,x.g.short,...(also==null?[]:[also])].join('|'),act,words:novaSubject(novaWordsOf(act,[x.name]),1)};
}
/* the control a call names: {x} (seeCtrl with its group) or {error, choices?} */
const SEE_FITS={type:['field'],pick:['select'],toggle:['switch','checkbox'],scroll:['scroll']};
/* novaScore, but a name under 6 letters ("Push") only by its letters (whole, a start or a part), never by a
   sound-alike skeleton ("api.ts" sounds like "push" there) */
const seeScore=(q,n)=>{const v=novaScore(q,n),a=novaNorm(q),b=novaNorm(n);
  return a.length>=6||v===1||(a.length>=3&&b.includes(a))?v:0;};
/* the controls of cands a name fits: its exact name, else another name (alt), else the best novaScore fits */
function seeHits(name,cands){
  const low=name.toLowerCase();
  let hits=cands.filter(c=>c.name.toLowerCase()===low);
  if(!hits.length)hits=cands.filter(c=>c.alt&&c.alt.toLowerCase()===low);
  if(!hits.length){const sc=cands.map(c=>({c,v:Math.max(seeScore(name,c.name),c.alt?seeScore(name,c.alt):0)})).filter(z=>z.v>=NOVA_GOOD).sort((p,q)=>q.v-p.v);
    /* the best fit only: "Push" is the menu's "Push" (a start) before "Git: 2 to push" (a part) */
    if(sc.length)hits=sc.filter(z=>z.v===sc[0].v).map(z=>z.c);}
  return hits;
}
function seeFind(a,act){
  const ref=novaStr(a.ref).toLowerCase(),name=novaStr(a.name),where=novaStr(a.where);
  if(ref){
    const el=NOVA_SEE.refs.get(ref);
    if(!el)return{error:'There is no '+ref.slice(0,12)+' in the last outline. Call see_app first.'};
    if(!seeShown(el))return{error:ref+' is not shown any more. Call see_app again.'};
    const s=seeScan({rows:true}),x=seeCtrls(s.groups).find(c=>c.el===el);
    return x?{x,s}:el.matches(SEE_ANSWER)?{error:NOVA_PRESS_NEVER[0].why}:{error:ref+' is not shown any more. Call see_app again.'};}
  if(!name)return{error:'Say which control: a ref from see_app, or its name.'};
  const s=seeScan({rows:true});
  let gs=seeWhere(s,where);if(gs?.error)return gs;
  /* while a question is up, only its own controls; without where, the front of Nova first, then everything */
  if(s.modal)gs=(gs||[s.modal]).filter(g=>g===s.modal);
  const tries=gs?[gs]:[seeDefault(s),s.groups];
  /* the kinds the action works on first (type: a field, not the button of the same name), then any */
  const fits=SEE_FITS[act];
  for(const g of tries)for(const only of fits?[true,false]:[false]){
    const cands=seeCtrls(g).filter(c=>!only||fits.includes(c.kind));if(!cands.length)continue;
    const hits=seeHits(name,cands);
    if(!hits.length)continue;
    if(hits.length>1)return{error:'More than one control is called that. Which one?',choices:hits.slice(0,10).map(c=>seeRef(c.el)+': '+c.name+' in '+c.g.short)};
    return{x:hits[0],s};
  }
  if(s.modal)return{error:novaBusy};
  return{error:'Nothing Nova shows'+(where?' there':'')+' is called '+seeQ(name)+'. Call see_app to see the names.'};
}
/* what a mouse click sends, at the control's center */
function seePress(el){
  const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
  const o={bubbles:true,cancelable:true,composed:true,view:window,clientX:x,clientY:y,screenX:x,screenY:y,button:0};
  const p={pointerId:1,pointerType:'mouse',isPrimary:true};
  const down=new PointerEvent('pointerdown',{...o,...p,buttons:1});el.dispatchEvent(down);
  if(!down.defaultPrevented)el.dispatchEvent(new MouseEvent('mousedown',{...o,buttons:1}));
  el.dispatchEvent(new PointerEvent('pointerup',{...o,...p,buttons:0}));
  el.dispatchEvent(new MouseEvent('mouseup',{...o,buttons:0}));
  if(el.isConnected)el.dispatchEvent(new MouseEvent('click',{...o,buttons:0,detail:1}));
}
/* typing: the field's value as typed (Hebrew too), the input events typing sends, Enter when asked */
function seeType(el,text,enter){
  el.focus({preventScroll:true});
  const P=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(P,'value').set.call(el,text);
  el.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,inputType:'insertText',data:text}));
  el.dispatchEvent(new Event('change',{bubbles:true}));
  if(!enter)return;
  const k={key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true,composed:true};
  const d=new KeyboardEvent('keydown',k);el.dispatchEvent(d);
  if(!d.defaultPrevented)el.dispatchEvent(new KeyboardEvent('keypress',k));
  el.dispatchEvent(new KeyboardEvent('keyup',k));
  if(!d.defaultPrevented&&el.tagName==='INPUT'&&el.form?.requestSubmit)el.form.requestSubmit();
}
/* the press, typing or pick itself, then Nova read again (two frames, then up to NOVA_USE_WAIT): [answer, the log's
   outcome]. o: approved (the user's spoken approval came first), q0 (the question up before), want, text, opt, enter */
async function seeAct(act,x,ctx,o){
  const el=x.el,{approved,q0,want,text,opt}=o;
  const before=seeSig(),spot=!!el.closest('.spot'),tap=[];TOAST_TAPS.add(tap);
  let ok=false,changed=false;
  try{
    if(act==='type')seeType(el,text,o.enter);else if(act==='pick')seePick(el,opt);
    /* round 54 A: a window this press closes (its close light, the bar menu's Close) closes into Nova AI */
    else{NOVA.pressing=(NOVA.pressing||0)+1;try{seePress(el);}finally{NOVA.pressing--;}}
    await seeFrame();await seeFrame();
    ok=seeDid(act,x,want,text,opt);changed=seeSig()!==before;
    const end=performance.now()+novaLeft(ctx,NOVA_USE_WAIT);
    while(!ok&&!changed&&!ctx.cancelled&&performance.now()<end){await ckSleep(100);ok=seeDid(act,x,want,text,opt);changed=seeSig()!==before;}}
  finally{TOAST_TAPS.delete(tap);}
  /* the search bar Nova AI used is the user's now: it stays (novaSearchDone) */
  if(spot)NOVA.spMine=false;
  const q1=seeModal();
  if(q1&&q1!==q0){
    /* Nova asks first: an approved press covers the question it opened (no second approval for its answer) */
    if(approved)NOVA_SEE.cover=q1;
    const bs=[...q1.querySelectorAll('button')].filter(seeShown).map(b=>seeName(b,'button')).filter(Boolean);
    return [{ok:true,said:'Nova asks '+seeQ(q1.getAttribute('aria-label')||q1.querySelector('h3,h2')?.textContent||'')+(bs.length?'. Its buttons: '+ndCut(bs.join(', '),160):'')+'.'},'question'];}
  if(tap.length)return [{ok:true,said:'Nova says: '+ndCut(tap[tap.length-1],200)},'ok'];
  if(!ok&&!changed)return [{ok:true,unverified:true,said:'Done, but nothing in Nova changed.'},'unverified'];
  return [{ok:true},'ok'];
}
function seePick(el,opt){el.value=opt.value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}
/* did it do what was asked (type, pick, toggle read the control back; a press only shows in the page) */
function seeDid(act,x,want,text,opt){
  const el=x.el;if(!el.isConnected)return false;
  if(act==='type')return el.value===text;
  if(act==='pick')return el.value===opt.value;
  if(act==='toggle')return seeCtrl(el).st.includes('on')===want;
  return false;
}
