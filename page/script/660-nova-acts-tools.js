/* ==================== Nova AI acts: tools (nova_action runs Nova's own actions) ====================
   Rust (nova_session) sends each tool call Gemini makes as a 'tool' event with Nova's own id; novaToolCall runs it
   (novaRunTool) and answers it once (desktop.nova.novaToolResult), whatever happens: an error is an answer too. A
   'toolcancel' (Gemini cancelled it, it took over 30 s, the link dropped) or the session's end marks the call
   cancelled: its answer is never sent, and a tool that runs long checks ctx.cancelled where it can stop. The catalog
   (novaTools) goes to Rust with nova_start, once per session. NOVA_TOOLS: name -> {decl, run(args, ctx), app?}; the
   Claude and file tools are added to it. Answers are small: {ok:true, said?, items?, count?} or {error, choices?}.
   The log gets the tool's name (this fixed table's, else "other"), ok and ms; never arguments or answers. Tests call
   novaRunTool directly (the demo too, no Gemini). */
const NOVA_CALLS=new Map();
const NOVA_APP_ONLY='Only in the Nova app.';
/* Rust answers a call "too long" 30 s after it sent it: every wait inside a call ends by NOVA_BUDGET from the call's
   start (ctx.t0, stamped when the call arrives, so the queue counts too), and the call answers itself in time */
const NOVA_BUDGET=27000;
const novaLeft=(ctx,ms)=>Math.max(0,Math.min(ms,NOVA_BUDGET-(performance.now()-(ctx?.t0??performance.now()))));
/* ---- what nova_action runs (the user: "make sure all keyboard shortcuts can be done by nova") ----
   Every KEYS id is one of: runnable (an HK_RUN entry its key runs too, or a NOVA_RUN entry for an id whose key acts
   on what has the keys: a terminal, a viewer, the search bar, a list of tabs), the same as another id (NOVA_SAME),
   done by a typed tool (NOVA_BY_TOOL), or skipped with why (NOVA_SKIP: pure key and mouse mechanics, answering a
   question or Claude, and what Nova AI must not do). e2e/tests/nova-acts.spec.ts fails on an id that is none of them */
const NOVA_SKIP={'br.address':'a key inside the browser panel; nova_tool browser opens pages','br.new':'a key inside the browser panel','br.close':'a key inside the browser panel','br.reload':'a key inside the browser panel','br.nav':'a key inside the browser panel','br.go':'a key in the browser\'s address field; nova_tool browser opens pages',
  'br.width':'a key on the browser\'s edge','br.note':'only the user sends what Point picked',
  'side.clone':'a clone needs a repo typed or picked in the clone dialog; it is not a Nova AI tool yet',
  'clone.next':'Enter inside the clone dialog, which only you fill in','clone.close':'Esc inside the clone dialog','nova.talk':'Nova AI is already talking; saying goodbye ends the talk',
  'nova.custom':'a key in the box for your own words in Settings (it applies the draft); Nova AI changes her style with nova_settings',
  'nova.ask':"typed words to Nova AI herself, from the Web card's answer block",
  'nova.next':"keys of the Web card's stories; use_app presses its Next story button",
  'nova.prev':"keys of the Web card's stories; use_app presses its Previous story button",
  'nova.open':"keys of the Web card's stories; use_app presses its Open in browser button",
  'nova.tiles':"arrow keys between the digest's tiles; use_app presses a tile",
  'nova.keysave':'a key in the field the user pastes a key into; Nova AI never handles key secrets',
  'nova.hush':'only you stop her voice: Esc while she speaks; saying stop does the same',
  'nova.approve':'only the user approves','nova.cancel':'only the user approves',
  'app.menu-keys':'arrow keys inside an open menu','app.submenu':'an arrow key inside an open menu',
  'app.dialog':'answers a question on screen, which only you do','app.keytips':'Ctrl held down alone',
  'app.reload':'reload is turned off','win.talk':"Claude's dictation needs the microphone Nova AI is using",
  'win.board-menu':'a menu at the place you right-click on the board; win.new and open_claude open windows',
  'term.undo':"a key for the shell's own line editing",'term.rclick':'a right-click; term.copy and term.paste do the same',
  'file.tab':'typing in the editor','file.clear':'Esc in the field that has the keys','file.fit':'a column edge under the mouse',
  'search.at':'typing @ in a Claude window','search.move':'arrow keys through the results',
  'side.move':'arrow keys in the sidebar list','side.fold':'arrow and Enter keys on a group header in the sidebar','side.extend':'arrow keys in the sidebar list','side.focus':'arrow keys in the sidebar list',
  'side.all':'selects in the sidebar list','side.toggle':'a click in the sidebar list','side.range':'a click in the sidebar list',
  'side.root':'typing in the folder field; Nova AI works only inside the sidebar folder','side.purge':'Nova AI never deletes for good',
  'claude.move':'arrow keys through the Claude list','app.wheelsize':'the mouse wheel','lay.line':'arrow keys on a focused line between windows','lay.cancel':'only while a window is dragged','prev.address':'typing in the preview address',
  'agent.answer':'answers Claude, which only you do','agent.send':'sends your answer to Claude, which only you do',
  'tf.next':'keys of the find field','tf.prev':'keys of the find field','tf.case':'keys of the find field','tf.regex':'keys of the find field',
  'tf.err-next':'keys of the find field','tf.err-prev':'keys of the find field','tf.close':'keys of the find field'};
/* ids that are another id's action (the catalog lists the other one) */
const NOVA_SAME={'win.fill':'win.max','agent.next-term':'agent.next','win.board-dbl':'win.claude'};
/* ids a typed tool does (it takes the names the key takes from the selection or the pointer) */
const NOVA_BY_TOOL={'app.escape':'close_panel','file.peek':'open_file','file.window':'open_file','side.open':'open_file',
  'search.folder':'search_files','side.rename':'files','side.newdir':'files','side.delete':'files',
  'side.copy':'files','side.cut':'files','side.paste':'files','side.drag':'files','side.dragcopy':'files',
  'claude.drop':'open_claude','nova.cardadd':'show'};
/* nova_action's words for actions whose KEYS label tells where the key works rather than what it does */
const NOVA_LABEL={'win.claude':'New window of the first agent (Claude unless changed) in the sidebar folder itself, never in a project (Claude in a project: open_claude)',
  'win.new':'New terminal in the sidebar folder itself (a terminal in a project: open_terminal)',
  'win.jump':'Show a window (n: its place in the bar, 1 to 9)',
  'win.layouts':'Open the bar\'s menu: show, minimize, fold or close windows, and layouts',
  'win.close':'Close windows (Claude and terminal windows too)','win.fold':'Fold or unfold windows','win.minimize':'Minimize windows, or bring minimized ones back',
  'win.max':'Fill the board with a window, again to restore it','win.focus':'Arrange: one window big on the left, the others beside it',
  'win.foldall':'Fold or unfold all windows','win.git':'Open a window\'s git menu','win.mockups':'Open the mockups of a window\'s project',
  'ship.open':'Open Ship: commit, push and merge each project by its convention','app.drift':'Start or stop Drift, a 3D boat race',
  'app.tour':'Start the welcome tour (it starts once this talk ends)','app.sections':'Next or previous section of the open Settings or Control center',
  'side.focus-list':'Show the sidebar file list and put the keys in it',
  'side.back':'Go back in the sidebar to the project cards','side.forward':'Go forward in the sidebar: into the project last left',
  'app.side-hide':'Hide the sidebar completely (no rail either), or bring a hidden sidebar back as it was',
  'app.fullscreen':'Full screen on or off',
  'app.bigger':'Larger text, the terminals\' in a terminal window, else Nova\'s (not you: nova_settings size)','app.smaller':'Smaller text, the same way (not you: nova_settings size)',
  'term.copy':'Copy the selected text of a terminal','term.paste':'Paste the clipboard into a terminal',
  'term.ctrlc':'Send Ctrl+C to a terminal: stops its running command','term.scroll':'Scroll a terminal a page, or to its top or bottom',
  'term.find':'Find words in a terminal\'s output',
  'term.send':'Send a terminal\'s output since its last Enter to its project\'s Claude (no Enter)',
  'term.copy-output':'Copy a terminal\'s output since its last Enter',
  'file.save':'Save the open file (the peek, else the front file window)','file.view':'Show the open file as Preview, Edit or Diff','file.inspector':'Show or hide the Inspector of the open preview',
  'file.find':'Search the open PDF','file.next':'Next or previous match of the PDF search','file.page':'Go to page n of the open PDF',
  'file.pin':'Pin the open peek as a window','file.app':'Open the open file in its own app',
  'file.wrap':'Word wrap on or off in the open file\'s editor (the Edit view)',
  'file.zoom':'Zoom the open picture or PDF in or out','file.zoomfit':'Fit the open picture to its window','file.zoom1':'Show the open picture at its actual size',
  'file.pan':'Move around the zoomed picture','file.play':'Play or pause the open video or audio','file.seek':'5 seconds back or forward in the open video or audio',
  'file.ends':'To the start or end of the open video or audio','file.frame':'One frame back or forward in the open video',
  'file.loop':'Loop the open video or audio on or off','file.mute':'Sound of the open video or audio on or off',
  'search.close':'Close the search bar','search.mode':'Switch the open search bar between file names and search in files',
  'search.toggles':'Match case, Whole word or Regular expression on or off in search in files',
  'search.peek':'Peek the highlighted search result (n: that file name result)','search.pin':'Open the highlighted search result as a window (n as in search.peek)',
  'search.next':'Next or previous matching line in a peek opened from search',
  'nova.dock':'Show or hide your dock (your chips, not you)','side.edge':'Reset the sidebar to its default width','claude.open':'Open the highlighted session of the Claude list',
  'claude.close':'Close the Claude list','agent.tabs':'Next or previous tab of the agent panel',
  'prev.reload':'Reload the page in a preview window','prev.nav':'Back or forward in a preview window'};
/* Actions people rarely say (Now 3, docs/superpowers/specs/2026-12-08-nova-tool-room-design.md): still runnable, but the
   catalog names them by id only, in one line, to keep its size down; every other action gets its labelled line */
const NOVA_RARE=new Set(['app.size0','app.sections','app.side-hide','win.layouts','file.zoomfit','file.zoom1','file.pan','file.frame',
  'file.ends','file.loop','file.play','file.seek','file.mute','file.wrap','file.pin','search.mode','search.toggles','search.next','search.close','side.edge','side.focus-list',
  'claude.open','claude.close','agent.tabs','nova.chime']);
/* An id nova_action runs (in this world: app-only ones need the Nova app); NOVA_RUN wins over HK_RUN for Nova AI */
const novaActable=id=>!!(NOVA_RUN[id]||HK_RUN[id])&&!NOVA_SKIP[id]&&!NOVA_SAME[id]&&!NOVA_BY_TOOL[id];
const novaActs=all=>KEYS.flatMap(g=>g.items).filter(it=>novaActable(it.id)&&(!it.app||IN_TAURI||all));
/* What each action takes and whether it needs the user's spoken approval (one table, so it is visible and tested).
   approve: true; actions not here, or without approve, run at once. verb and what: the action's words in the phrase
   ("pasting into" "the nova window"; what defaults to the windows it acts on). win: takes window, 'one' or 'many'
   (several, or "all"); dir: the directions it takes (the first is the default unless needDir; free: prep picks it);
   n / needN: a number; opt: one of these options; text: some words; need: the open file view it works on ('file',
   'pdf', 'image', 'zoom', 'media'); prep(x): checks and settles the call before any approval, answers an error (or a
   said) to stop. Approval only for (the user, 2026-12-08): delete (files delete), paste into a terminal and Ctrl+C
   in a terminal. Closing windows and panels, move, copy, rename and saving a file run at once. */
const NOVA_ACTS={
  'app.sections':{dir:['next','previous']},
  /* (the user, 2026-12-08) closing windows, terminals and previews needs no approval: an unsaved file still stops it,
     and a window still running gets requestClose's question on screen */
  'win.close':{win:'many',def:novaGroup,
    prep:x=>{const d=x.ts.find(t=>t.kind==='file'&&t.view?.dirty);if(d)return{error:baseName(d.path)+' has unsaved changes. Save it first (file.save), or close it yourself.'};}},
  'win.fold':{win:'many',dir:['fold','unfold'],free:true,def:novaGroup,
    prep:x=>{x.ts=x.ts.filter(t=>!hkMz(t));if(!x.ts.length)return{error:'Those windows are minimized. Bring them back first.'};
      x.dir??=x.ts.some(t=>!hkMin(t))?'fold':'unfold';
      x.ts=x.ts.filter(t=>hkMin(t)!==(x.dir==='fold'));if(!x.ts.length)return{said:'Those windows are '+x.dir+'ed already.'};}},
  'win.minimize':{win:'many',dir:['minimize','restore'],def:x=>x.dir==='restore'?hkOrder().filter(hkMz):novaGroup(),
    prep:x=>{x.ts=x.ts.filter(t=>hkMz(t)===(x.dir==='restore'));
      if(!x.ts.length)return{error:x.dir==='restore'?'No window there is minimized.':'Those windows are minimized already.'};}},
  'win.max':{win:'one',def:novaGroup},
  'win.jump':{n:true,win:'one'},
  'win.focus':{win:'one'},
  'win.foldall':{dir:['fold','unfold'],free:true,
    prep:x=>{const ts=tiles.filter(t=>hkLive(t)&&!hkMz(t)&&hkOwn(t));if(!ts.length)return{error:'No windows'};
      x.dir??=ts.some(t=>!hkMin(t))?'fold':'unfold';
      if(!ts.some(t=>hkMin(t)!==(x.dir==='fold')))return{said:'All windows are '+x.dir+'ed already.'};}},
  'win.git':{win:'one',prep:novaShows},'win.mockups':{win:'one',prep:novaShows},
  'term.copy':{win:'one',prep:x=>novaTermOk(x.t,true)},
  /* never into Claude: Nova AI types into Claude only through novaClaudeReady + novaType (send_to_claude) */
  'term.paste':{approve:true,verb:'pasting into',win:'one',
    prep:x=>novaTermOk(x.t)||(x.t.kind==='agent'?{error:'Nova AI never pastes into a Claude window. To give Claude text, use send_to_claude.'}:null)},
  'term.ctrlc':{approve:true,verb:x=>x.t.kind==='agent'?'stopping Claude in':'stopping the command in',win:'one',prep:x=>novaTermOk(x.t)||novaClaudeStop(x.t)},
  'term.scroll':{win:'one',dir:['up','down','top','bottom'],prep:x=>novaTermOk(x.t,true)},
  'term.find':{win:'one',text:true,prep:x=>novaTermOk(x.t,true)||(x.t.kind!=='term'?{error:'Find works in terminals; '+novaWinsSay([x.t])+' is not one.'}:null)},
  /* the output since the last Enter (the find strip's Send and Copy): from the named terminal, else the front one when it
     is a terminal, else the topmost terminal that has some */
  'term.send':{win:'one',def:()=>novaTfDef(),prep:x=>novaTfOk(x.t)},
  'term.copy-output':{win:'one',def:()=>novaTfDef(),prep:x=>novaTfOk(x.t)},
  'file.view':{opt:['preview','edit','diff']},
  'file.save':{need:'file',prep:x=>x.v.dirty?null:{said:'No unsaved changes in '+baseName(x.v.path)+'.'}},
  'file.find':{text:true,need:'pdf'},'file.next':{dir:['next','previous'],need:'pdf'},'file.page':{n:true,needN:'Say which page.',need:'pdf'},
  'file.zoom':{dir:['in','out'],need:'zoom'},'file.zoomfit':{need:'image'},'file.zoom1':{need:'image'},
  'file.pan':{dir:['left','right','up','down'],needDir:true,need:'image'},
  'file.play':{need:'media'},'file.seek':{dir:['forward','back'],need:'media'},'file.ends':{dir:['start','end'],needDir:true,need:'media'},
  'file.frame':{dir:['forward','back'],need:'media'},'file.loop':{need:'media'},'file.mute':{need:'media'},
  'search.toggles':{opt:['case','word','regex']},'search.peek':{n:true},'search.pin':{n:true},'search.next':{dir:['next','previous']},
  'claude.open':{prep:()=>!cpAnchor?{error:'The Claude list is not open'}:!cpRows()[cpAct]?{error:'Nothing is highlighted in the Claude list'}:null},
  'agent.tabs':{dir:['next','previous']},
  'prev.reload':{win:'one'},'prev.nav':{win:'one',dir:['back','forward']}};
const NOVA_DIR={prev:'previous',previous:'previous',last:'previous',backward:'back',backwards:'back',back:'back',forward:'forward',forwards:'forward',
  next:'next',up:'up',down:'down',left:'left',right:'right',in:'in',out:'out',start:'start',beginning:'start',end:'end',top:'top',bottom:'bottom',
  fold:'fold',unfold:'unfold',collapse:'fold',expand:'unfold',minimize:'minimize',restore:'restore',show:'restore'};
const NOVA_DIR_ALT={next:'forward',forward:'next',previous:'back',back:'previous',top:'start',start:'top',bottom:'end',end:'bottom'};
const NOVA_OPT={case:'case','match case':'case',word:'word','whole word':'word',regex:'regex','regular expression':'regex'};
const novaOr=l=>l.length>1?l.slice(0,-1).join(', ')+' or '+l[l.length-1]:l.join('');
/* ---- windows by name or number: "the dagi window", "2", ["dagi","nova"], ["all"] ---- */
const NOVA_KIND={agent:'claude',term:'terminal',file:'file',preview:'preview',dock:'panel'};
const novaWinName=t=>t.kind==='agent'?ckName(t):t.kind==='file'?baseName(t.path||''):t.kind==='term'?baseName(t.cwd||''):String(t.label||t.kind).replace(/^\S+ · /,'');
function novaAnyWinCands(order){
  return order.map(t=>{const n=novaWinName(t)||t.kind,k=NOVA_KIND[t.kind]||t.kind;
    return{names:[n,t.label,k,k+' '+n,n+' '+k].filter(Boolean),label:n+(order.filter(o=>novaWinName(o)===n).length>1?novaBarSay(t):''),v:t};});
}
const NOVA_ALL=/^(?:all|all (?:the )?windows|every window|everything|all of them|כל החלונות|כולם|הכל|את כולם)$/i;
/* the group of a team with several builders, while it is in front and no window is named: only for what is done to a whole window */
function novaGroup(){return ttUp()&&ttTile()?[ttTile()]:null;}
/* an agent's window of a team that stays hidden is never in front, and then nothing is done to another window in its place */
function novaShows(x){return ttOf(x.t)&&x.t.mz?{error:'No window in front'}:null;}
/* the windows w names (a list, or one string with commas or "and"): {ts, all?} or {error, choices?}; none: the front one.
   A number counts a team as one, as the bar does; by name, and with all, each of its agents' windows is there */
function novaWins(w,many,def){
  let l=(Array.isArray(w)?w:w==null?[]:[w]).flatMap(v=>typeof v==='number'?[String(v)]:typeof v==='string'?v.split(/\s*,\s*|\s+and\s+/):[]).map(s=>s.trim().slice(0,120)).filter(Boolean);
  const order=hkOrder(),every=hkAll();
  if(!l.length){if(def)return{ts:def,all:false};return hkLive(front)&&front.kind!=='watch'?{ts:[front]}:{error:'No window in front'};}
  if(l.some(s=>NOVA_ALL.test(s))){if(!many)return{error:'That works on one window at a time. Which one?'};if(!every.length)return{error:'No windows'};return{ts:every,all:true};}
  const ts=[];
  for(const s of l){
    /* a window's id (list_windows) wins over a name */
    if(/^w\d+$/i.test(s)){const t=tiles.find(o=>o.wid===s.toLowerCase()&&hkLive(o));if(!t)return{error:'No window has the id '+s.toLowerCase()+' now. Call list_windows for the open ones.'};ts.push(t);continue;}
    const m=/^(?:(?:the\s+)?window\s*|חלון\s*)?(?:number\s*)?#?(\d{1,2})$/i.exec(s);
    if(m){const t=order[+m[1]-1];if(!t)return{error:'There is no window '+m[1]+' in the bar.'};ts.push(t);continue;}
    const p=novaPick(s.replace(/^the\s+|\s+window$/gi,''),novaAnyWinCands(every));
    if(p.error)return p.choices?{error:'More than one window fits '+JSON.stringify(s.slice(0,60))+'. Which one?',choices:p.choices,vals:p.vals}:{error:'No window is called '+JSON.stringify(s.slice(0,60))+'.'};
    ts.push(p.item);}
  const u=[...new Set(ts)];
  if(!many&&u.length>1)return{error:'That works on one window at a time. Which one?'};
  return{ts:u};
}
/* windows as said in a phrase or an answer: "the dagi window", "dagi and nova", "4 windows", "all windows" */
function novaWinsSay(ts,all){
  if(all&&ts.length>1)return 'all windows';
  const n=ts.map(t=>novaWinName(t)||NOVA_KIND[t.kind]||t.kind);
  if(ts.length===1)return 'the '+n[0]+' window';
  /* two are named (an approval for two needs a name said back, never "2 windows") */
  if(ts.length===2)return n[0]!==n[1]?n[0]+' and '+n[1]:'the 2 '+n[0]+' windows';
  return ts.length+' windows';
}
const novaTfDef=()=>{if(hkLive(front)&&front.kind==='term')return null;
  const ts=tiles.filter(o=>o.kind==='term'&&hkLive(o)&&tfCan(o)).sort((a,b)=>(+b.el.style.zIndex||0)-(+a.el.style.zIndex||0));return ts.length?[ts[0]]:null;};
const novaTfOk=t=>novaTermOk(t,true)||(t.kind!=='term'?{error:'That works from a terminal; '+novaWinsSay([t])+' is not one.'}:
  !tfCan(t)?{error:'There is no output to take from '+novaWinsSay([t])+': it counts from the last Enter there, and not while a full-screen program is up.'}:null);
const novaTermOk=(t,any)=>!t.term?{error:novaWinsSay([t])+' is not a terminal.'}:!any&&(!t.sess||t.state==='dead')?{error:'The shell in '+novaWinsSay([t])+' has ended.'}
  :!any&&tmNeeds(t)?{error:novaWinsSay([t])+' is asking you something. Only you answer it.'}
  :!any&&tmShut(t)?{error:novaWinsSay([t])+' is an agent at work in a team. Only you type there or stop it, with the Stop button in its title bar.'}:null;
/* Ctrl+C into a Claude window only while that Claude is working and not waiting on a question (the cockpit's model,
   read from its screen now); a terminal's is always fine */
function novaClaudeStop(t){
  if(t.kind!=='agent')return null;
  ckScan(t);const a=t.ag||{};
  if(a.st==='working'&&!a.ask)return null;
  return{error:a.st==='waiting'||a.ask?'Claude in '+ckName(t)+' is asking you something. Answer it there; Nova AI never stops it then.':'Claude in '+ckName(t)+' is not working, so there is nothing to stop.'};
}
/* the open file view (the peek, else the front file window) and its preview of kind need */
const novaFV=()=>peek?peek.v:front?.kind==='file'&&hkLive(front)&&!front.mz&&!front.el.classList.contains('min')&&front.view?front.view:null;
const NOVA_NEED={pdf:[['pdf'],'a PDF'],image:[['image'],'a picture'],zoom:[['image','pdf'],'a picture or a PDF'],media:[['video','audio'],'a video or audio file']};
function novaView(need){
  const v=novaFV();if(!v)return{error:'No file is open in front.'};if(need==='file')return{v};
  const [types,what]=NOVA_NEED[need],p=v.pv;
  return p&&types.includes(p.type)?{v,p}:{error:baseName(v.path)+' is not '+what+', or is still loading.'};
}
/* nova_action's arguments into x (n, dir, opt, text, the windows ts / t, the file view v and its preview p): an
   answer when they do not fit the action */
function novaArgs(a,spec,x,id){
  if(a.n!=null&&a.n!==''){if(!spec.n)return{error:id+' takes no number.'};const n=Number(a.n);
    if(!Number.isInteger(n)||n<1||(id==='win.jump'&&n>9))return{error:id==='win.jump'?'Say which window, 1 to 9.':'Say a number from 1.'};x.n=n;}
  const named=a.window!=null&&a.window!==''&&!(Array.isArray(a.window)&&!a.window.length);
  if(id==='win.jump'&&x.n==null&&!named)return{error:'Say which window, 1 to 9.'};
  if(spec.needN&&x.n==null)return{error:spec.needN};
  const d=novaStr(a.direction).toLowerCase();
  if(d){if(!spec.dir)return{error:id+' takes no direction.'};let v=NOVA_DIR[d]||d;
    if(!spec.dir.includes(v)&&spec.dir.includes(NOVA_DIR_ALT[v]))v=NOVA_DIR_ALT[v];
    if(!spec.dir.includes(v))return{error:'Say '+novaOr(spec.dir)+'.'};x.dir=v;}
  else if(spec.dir&&spec.needDir)return{error:'Say '+novaOr(spec.dir)+'.'};
  else if(spec.dir&&!spec.free)x.dir=spec.dir[0];
  const o=novaStr(a.option).toLowerCase();
  if(spec.opt){const v=NOVA_OPT[o]||o;if(!spec.opt.includes(v))return{error:'Say '+novaOr(spec.opt)+'.'};x.opt=v;}
  else if(o)return{error:id+' takes no option.'};
  if(spec.text)x.text=novaStr(a.text).slice(0,200);
  /* win.jump by its number needs no window in front */
  if(spec.win&&!(id==='win.jump'&&!named)){const w=novaWins(named?a.window:null,spec.win==='many',named?null:spec.def?.(x));if(w.error)return w;
    x.ts=w.ts;x.all=!!w.all;x.t=w.ts[0];x.named=named;if(id==='win.jump'&&named)x.n=hkOrder().indexOf(x.t)+1;}
  else if(named)return{error:id+' takes no window: it works on what is open in front.'};
  if(spec.need){const r=novaView(spec.need);if(r.error)return r;x.v=r.v;x.p=r.p;}
  return null;
}
/* the actions whose key acts on what has the keys, run for Nova AI on what the call names (the same calls the keys make);
   and the window actions on several windows at once */
const novaGone=t=>!tiles.includes(t)||t.el.classList.contains('closing');
function novaSpOpen(x,pin){
  if(!SP.open||SP.mention)return{error:'The search bar is not open.'};
  if(SP.mode==='names'){
    if(x.n!=null){if(x.n>SP.items.length)return{error:'The search bar lists '+novaS(SP.items.length,'file','files')+'.'};spNameSel(x.n-1,false);}
    if(!SP.items[SP.sel])return{error:'Nothing is highlighted in the search bar.'};spNameOpen(pin);return;}
  if(x.n!=null)return{error:'Result numbers are for file names; in search in files the highlighted match opens.'};
  SP.c.open(pin);
}
const NOVA_RUN={
  /* she ends the race or brings it back, not the user: their fingers may be on the keys (770) */
  'app.drift':()=>drToggle('nova'),
  'win.close':x=>{const ts=x.ts.filter(t=>!novaGone(t));if(!ts.length)return{error:'Those windows are closed already.'};
    /* running ones (a command, Claude) get requestClose's question on screen: only the user answers it. An agent's of a team
       with several builders goes there too, as the last one closes the team */
    const ask=ts.filter(t=>stillRunning(t,true)||ttOf(t)),now=ts.filter(t=>!ask.includes(t)),was=front,up=ttUp();
    /* round 54 A: each breaks into dots that fly into Nova AI (novaClose), 70 ms apart; the close never waits for it */
    for(const t of now)closeTile(t,true);
    /* the next one up takes the front and the keys once the user answered, and only when what was in front is gone: a window, or
       the group of a team, which is in front with no window */
    const next=()=>{if(!hkLive(front)&&!(up&&!was&&ttUp()))hkNext();};
    if(ask.length)return (async()=>{for(const t of ask)if(!novaGone(t))await requestClose(t,true,true);next();})();
    next();return;},
  /* a named window, also one the bar does not list (a watch), else the bar's window n */
  'win.jump':x=>{const t=x.named?x.t:hkOrder()[x.n-1];if(!t)return{error:'There is no window '+x.n+' in the bar.'};hkShow(t);},
  'win.minimize':x=>{const ts=x.ts.filter(t=>!novaGone(t));
    if(x.dir==='restore'){for(const t of ts)restore(t,true);const l=ts[ts.length-1];if(l){bringToFront(l);hkFocus(l);}return;}
    for(const t of ts){if(ttOf(t))ttMode('min');else if(canMin(t))minimize(t,true);else if(!t.el.classList.contains('min'))fold(t);}
    if(ts.some(t=>t.el.contains(document.activeElement)))document.activeElement.blur();
    return;},
  'win.fold':x=>{const ts=x.ts.filter(t=>!novaGone(t)),f=x.dir==='fold';
    for(const t of ts)if(hkMin(t)!==f)fold(t);
    if(f){if(ts.some(t=>t.el.contains(document.activeElement)))document.activeElement.blur();}else if(ts.length===1){bringToFront(ts[0]);hkFocus(ts[0]);}
    return;},
  'win.foldall':x=>{hkFoldAll(x.dir);},
  'app.tour':()=>{if(NOVA.live){NAP.tourAfter=true;return{said:'It starts when this talk ends.'};}return HK_RUN['app.tour']();},
  'app.sections':x=>{const root=PF.el||CC.el;if(!root)return{error:'Settings and the Control center are closed.'};
    const its=[...root.querySelectorAll('.pf-nav .pf-it')].filter(b=>!b.classList.contains('dim')||b.getAttribute('aria-current')==='true');if(!its.length)return{error:'There are no sections to move through.'};
    const i=Math.max(0,its.findIndex(b=>b.getAttribute('aria-current')==='true')),n=its[(i+(x.dir==='previous'?its.length-1:1))%its.length];
    if(PF.el)pfShow(n.dataset.sec,false);else ccShow(n.dataset.sec,false);
    return{said:(PF.el?'Settings':'The Control center')+' shows '+n.textContent.trim().slice(0,40)+'.'};},
  'agent.tabs':x=>{if(!CK.panel)return{error:'The agent panel is closed.'};
    const its=[...document.querySelectorAll('.ck-tabs button')].filter(b=>b.getClientRects().length);if(!its.length)return{error:'The agent panel shows no tabs.'};
    const i=Math.max(0,its.findIndex(b=>b.dataset.v===CK.tab)),n=its[(i+(x.dir==='previous'?its.length-1:1))%its.length];
    ckTab(n.dataset.v);
    return{said:'The agent panel shows '+n.textContent.trim().slice(0,40)+'.'};},
  'term.copy':x=>{const s=x.t.term.getSelection();if(!s)return{error:'Nothing is selected in '+novaWinsSay([x.t])+'.'};
    return (navigator.clipboard?navigator.clipboard.writeText(s):Promise.reject(new Error('no clipboard'))).then(()=>null,()=>({error:'Copy was blocked'}));},
  'term.paste':x=>Promise.resolve(x.t.clipPaste?.()).then(()=>null),
  'term.ctrlc':x=>{const t=x.t,no=novaTermOk(t)||novaClaudeStop(t);if(no)return no;t.sess.write('\x03');if(t.kind==='agent'){ckTyped(t,'\x03');ckSoon(t,900);}},
  /* opens the find strip on the named terminal, with the words in its field when Nova AI was given some */
  'term.find':x=>{const t=x.t;if(x.named&&(t!==front||away(t)))hkShow(t);
    return tfOpen(t).then(()=>{const f=t.tf;if(!tfIsOpen(t))return{error:'Find could not open in '+novaWinsSay([t])+'.'};
      if(x.text){f.inp.value=x.text;f.q=x.text;tfRun(t,-1,true);return{said:f.n?f.n+' matches.':'No results.'};}});},
  /* the strip's Send: one Claude window of the project gets it at once; else the menu to pick from stays on screen */
  'term.send':x=>tfSend(x.t).then(r=>r?.menu?{said:'Nova shows the Claude windows to send it to. Pick one on screen.'}:r),
  'term.copy-output':x=>tfCopy(x.t),
  'term.scroll':x=>{const tm=x.t.term;if(x.dir==='top')tm.scrollToTop();else if(x.dir==='bottom')tm.scrollToBottom();else tm.scrollPages(x.dir==='up'?-1:1);qsbTermScrolled(x.t);},
  /* the file_view tool before 2026-12-10: the peek, else the front file window (folded too), once it has loaded */
  'file.view':x=>{const v=peek?peek.v:hkLive(front)&&front.kind==='file'&&!front.mz&&front.view?front.view:null,n={preview:'Preview',edit:'Edit',diff:'Diff'}[x.opt];
    if(!v)return{error:'No file is open in front.'};
    return Promise.race([Promise.resolve(v.ready).catch(()=>{}),ckSleep(NOVA_SETTLE_MS-500)]).then(()=>{
      if(!(v.tabs?.()||[]).includes(n))return{error:baseName(v.path)+' has no '+n+' view'+(n==='Diff'?': it has no changes since the last commit.':'.')};
      if(v.tab!==n)v.show(n);});},
  'file.find':x=>{const p=x.p;if(!INSP.open)setInsp(true,null);p.panel?.openSearch?.();
    if(x.text){const inp=p.panel?.querySelector?.('.is-in');if(inp)inp.value=x.text;p.search(x.text);return;}
    return{said:'The search of '+baseName(x.v.path)+' is open.'};},
  'file.next':x=>{if(!x.p.query)return{error:'Search the PDF first (file.find).'};if(x.dir==='previous')x.p.prev();else x.p.next();},
  'file.page':x=>{const p=x.p;if(x.n>p.pages)return{error:baseName(x.v.path)+' has '+novaS(p.pages,'page','pages')+'.'};p.goto(x.n-1);},
  'file.zoom':x=>{const p=x.p,i=x.dir==='in';if(p.type==='image'){if(i)p.zoomIn();else p.zoomOut();}else if(typeof p.zoomBy==='function')p.zoomBy(i?1:-1);else return{error:'That preview does not zoom.'};},
  'file.zoomfit':x=>{x.p.fit();},'file.zoom1':x=>{x.p.actual();},
  'file.pan':x=>{const p=x.p,s=p.state(),d=80,k=x.dir;p.centerOn((s.vw/2-s.x)/s.z+(k==='right'?d:k==='left'?-d:0)/s.z,(s.vh/2-s.y)/s.z+(k==='down'?d:k==='up'?-d:0)/s.z,true);},
  'file.play':x=>{const m=x.p.p,was=m.playing;m.toggle();return{said:was?'Paused.':'Playing.'};},
  'file.seek':x=>{const m=x.p.p;m.seek(m.t+(x.dir==='back'?-5:5));},
  'file.ends':x=>{const m=x.p.p;m.seek(x.dir==='start'?0:m.dur);},
  'file.frame':x=>{const m=x.p.p,b=x.dir==='back';if(x.p.type==='video')m.step(b?-1:1);else m.seek(m.t+(b?-.1:.1));},
  'file.loop':x=>{const m=x.p.p;m.setLoop(!m.loop);return{said:'Loop is '+(m.loop?'on':'off')+'.'};},
  'file.mute':x=>{const m=x.p.p;m.setMuted(!m.muted);return{said:'Sound is '+(m.muted?'off':'on')+'.'};},
  'search.mode':()=>{if(!SP.open||SP.mention)return{error:'The search bar is not open.'};spMode(SP.mode==='names'?'content':'names');
    return{said:SP.mode==='names'?'The search bar searches file names.':'The search bar searches in files.'};},
  'search.toggles':x=>{if(!SP.open||SP.mention)return{error:'The search bar is not open.'};
    if(SP.mode!=='content')return{error:'Those are options of search in files; switch the search bar first (search.mode).'};
    const k={case:'cs',word:'ww',regex:'rx'}[x.opt];SP.st[k]=!SP.st[k];spSyncFilters();SP.c.run(true);
    return{said:{case:'Match case',word:'Whole word',regex:'Regular expression'}[x.opt]+' is '+(SP.st[k]?'on':'off')+'.'};},
  'search.peek':x=>novaSpOpen(x,false),'search.pin':x=>novaSpOpen(x,true),
  'search.next':x=>{if(!peek?.go)return{error:'No peek opened from a search match is open.'};peek.go(x.dir==='previous'?-1:1);},
  'prev.nav':x=>{const t=x.t;if(t.kind!=='preview'||!t.pv)return{error:novaWinsSay([t])+' is not a preview window.'};
    const b=t.body.querySelector(x.dir==='back'?'[data-wv=back]':'[data-wv=fwd]');if(!b||b.disabled)return{error:'The preview window cannot go '+x.dir+'.'};b.click();}};
/* [what it takes]: w and ws stand for the window argument (the legend is in the description's first lines) */
const NOVA_CATALOG_NOTE=s=>[s.win==='many'?'ws':s.win==='one'?'w':'',
  s.dir?'direction: '+novaOr(s.dir):'',s.n?'n':'',s.opt?'option: '+novaOr(s.opt):'',s.text?'text: the words':''].filter(Boolean).join('; ');
const NOVA_TOOLS={
  nova_action:{
    decl:all=>({name:'nova_action',
      description:"Runs one of Nova's own actions, as its keyboard shortcut does. Without window, an action works on the front window. In [what it takes], w is window: one window's id, name or bar number; ws is window: several, or all. The actions (id: what it does [what it takes]):\n"+
        novaActs(all).filter(it=>!NOVA_RARE.has(it.id)).map(it=>{const s=NOVA_ACTS[it.id],n=s?NOVA_CATALOG_NOTE(s):'';return it.id+': '+(NOVA_LABEL[it.id]||it.d)+(n?' ['+n+']':'');}).join('\n')+
        '\nAlso, by id (each does what its id says; direction or option as the id suggests; never guess what one does or takes: nova_tool with tool:<id> and details:true says it): '+novaActs(all).filter(it=>NOVA_RARE.has(it.id)).map(it=>it.id).join(', '),
      parameters:{type:'object',properties:{id:{type:'string',description:'The id of the action, from the list'},
        window:{type:'array',items:{type:'string'},description:'Ids from list_windows ("w3"), names (a project, a file, claude, terminal), bar numbers ("2"), or ["all"]. Leave out for the front window'},
        n:{type:'integer'},direction:{type:'string',description:'next, previous, back, forward, up, down, left, right, in, out, start, end, top, bottom, fold, unfold, minimize or restore'},
        option:{type:'string',description:'search.toggles: case, word or regex; file.view: preview, edit or diff'},text:{type:'string'}},required:['id']}}),
    run:(a,ctx)=>novaAction(a,ctx)},
  /* the user, 2026-12-07: "each open window should get an id and description"; at once, no approval */
  list_windows:{
    decl:{name:'list_windows',description:"Lists the open windows: id (nova_action's window; a Claude window's is send_to_claude's target), kind, title, project, state (working, waiting, idle, done, running), place in the bar, and front, minimized or folded."},
    run:()=>{const order=hkOrder(),ts=tiles.filter(t=>hkLive(t));
      if(!ts.length)return{ok:true,said:'No windows are open.',count:0};
      const items=ts.map(novaWinInfo).sort((x,y)=>(x.bar??99)-(y.bar??99));
      return{ok:true,said:novaS(ts.length,'window','windows')+(order.length<ts.length?' ('+(ts.length-order.length)+' not in the bar)':''),items,count:ts.length,cap:NOVA_WIN_LIST};}}};
const NOVA_WIN_LIST=20;
/* one window as list_windows says it: no paths, only the project folder's name */
function novaWinInfo(t){
  const bar=hkOrder().indexOf(t),p=t.kind==='file'?(t.path?repoFor(t.path)?.top||FS.parent(t.path):''):t.cwd?repoFor(t.cwd)?.top||t.cwd:'';
  const st=t.kind==='agent'?(t.state==='dead'?'ended':t.ag?.st||'starting'):t.kind==='term'?(t.state==='dead'?'ended':t.aiSt||(t.state==='busy'?'running':'idle')):'';
  const o={id:t.wid,kind:t.ai?aiOf(t.ai).bin:NOVA_KIND[t.kind]||t.kind,title:String((t.kind==='agent'||t.kind==='term'?novaWinName(t):t.label)||novaWinName(t)||t.kind).slice(0,60)};
  if(p)o.project=baseName(String(p).replace(/[\\/]+$/,'')).slice(0,60);
  if(st)o.state=st;
  if(bar>=0)o.bar=bar+1;
  /* the group of a team is in front as its orchestrator's window, though that one need not show; an agent's window is minimized or
     folded with the group, as the actions have it (hkMz, hkMin) */
  if(t===front||ttUp()&&t===ttTile())o.front=true;if(hkMz(t))o.minimized=true;else if(hkMin(t))o.folded=true;
  return o;
}
/* the catalog for nova_start: one declaration per tool */
/* all: with the app-only actions also outside the app (the tests measure the app's catalog in the demo too) */
/* a decl that is null leaves its tool out (Nova AI's memory while it is off, part 7695) */
function novaTools(all){return Object.values(NOVA_TOOLS).map(t=>typeof t.decl==='function'?t.decl(all):t.decl).filter(Boolean);}

/* ---- spoken approval (the user, 2026-12-07: "if an action requires user approval - ask for it specifically") ----
   The user's three (2026-12-08): delete (files delete), paste into a terminal and Ctrl+C in a terminal (NOVA_ACTS'
   approve). Later actions ask too, each where novaApprove is called: a commit, a push, a git pull, a switch of branch,
   Replace in files, stopping a dev server, a text that waits for Claude, some presses in Nova, and a command or a plan
   on a card. Closing windows, terminals, previews and panels, move, copy, rename and saving a file run at once
   (their own checks stay: unsaved changes, a running window's question, never over a taken name).
   A team with several builders asks too (part 757; the user, 2026-12-26), with all that she must read out first (read).
   An action that needs approval never runs on its first call: novaApprove answers {needs_approval, phrase, said}
   and keeps ONE pending approval (NAP.apr: the tool, its key, the phrase, the words that name the action, when,
   the session). Gemini asks the user to say the phrase and calls the same tool again with the same arguments; that
   call runs only if the user was heard approving it, and uses the approval up. One approval at a time: while one is
   pending, a call for anything else that needs approval is answered "One approval at a time" and never replaces it
   (one the user refused, or older than NOVA_APPROVE_MS, can be replaced). Everything else runs at once.
   Heard approval (novaHeard, from the 'heard' captions: Gemini's transcript of the microphone, never Nova AI's words):
   "approve" (any form) or the Hebrew root (מאשר, מאשרת, מאשרים, אישור), no negation just before it, and at least one
   word that names the action (a target's name or the object's noun, English or Hebrew, fuzzy as novaScore; generic
   words and counts only for 3 or more things); Nova AI finished speaking after the approval was asked for (she asked
   for it), and the caption's first piece came after that, within NOVA_APPROVE_MS, in the same talk, while Nova AI was
   not speaking and at least NOVA_QUIET_MS after she stopped (NAP.talking / talkEnd, from the 'state' events). A
   later "no" (on its own or first), "cancel", "wait", "לא", "בטל" or "אל תעשה" takes it back; "no problem" after
   the approval does not. Rust never sends the microphone to Gemini while Nova AI's
   voice plays or for 300 ms after (nova_audio.rs BargeGate; only a barge sends it, and that stops her voice first),
   so her own "I approve ..." cannot come back as the user's words; the quiet rule is a second guard. The second call
   waits up to NOVA_HEAR_LAG for a caption still on its way (the transcript can lag the call); approval waiting is
   never a wait inside a call: the first call answers at once. Never logged: phrases, words or captions. */
const NAP={apr:null,cap:null,talking:false,talkEnd:-1e9,tourAfter:false};
const NOVA_APPROVE_MS=120000,NOVA_QUIET_MS=800,NOVA_HEAR_LAG=3000;
const NOVA_YES=/^(?:approve|approved|approves|approving|approval|[ושה]?(?:מאשר|מאשרת|מאשרים|מאשרות|אישור|מאושר))$/;
/* a negation just before the approve word; never "אל" ("to": "תעביר את X אל docs, מאשר" approves) */
const NOVA_NEG=new Set(['not','no','never','dont','לא','איני','אינני','בלי']);
/* a refusal: "no" only as an answer on its own or at the start ("no", "no thanks", "לא"), never in "no problem";
   cancel words anywhere; "אל" only in "אל תעשה" (alone it is also "to") */
const NOVA_NO=new Set(['no','not','nope','לא']);
/* "stop", "enough", "די" and "מספיק" tell Nova AI to stop, so they take a request back too (never "עצור" or "הפסק": the
   Hebrew words of "stopping" a command) */
const NOVA_CANCEL=new Set(['cancel','wait','dont','stop','enough','בטל','ביטול','חכה','רגע','די','מספיק']);
const NOVA_IDIOM={no:/^(?:problem|problems|worries|worry)$/,'לא':/^(?:בעיה)$/};
const NOVA_STOP=new Set(['the','a','an','i','to','of','and','please','yes','ok','okay','it','this','that','my','me','with','for','in','into','on','now','do','is','am',
  'אני','את','של','זה','כן','בבקשה','על','עם']);
const NOVA_NUM={2:['two','שניים','שני','שתי'],3:['three','שלושה','שלוש'],4:['four','ארבעה','ארבע'],5:['five','חמישה','חמש'],6:['six','שישה','שש'],7:['seven','שבעה','שבע'],8:['eight','שמונה']};
/* Hebrew words for the English words of the phrases (the approval may be said in Hebrew, "in any words") */
const NOVA_HE_W={closing:['סגור','סוגר','סגירה','סגירת'],folding:['קפל','קיפול'],unfolding:['פרוס','פריסה','פתח','פתיחה'],minimizing:['מזער','מזעור'],
  filling:['מלא','הגדל'],restoring:['החזר','שחזר'],arranging:['סדר','סידור'],stacking:['סדר','סידור'],cascading:['סדר','סידור','מדורג'],
  stopping:['עצור','עצירה','הפסק'],pasting:['הדבק','הדבקה'],saving:['שמור','שמירה'],hiding:['הסתר','הסתרה'],resetting:['אפס','איפוס'],
  opening:['פתח','פתיחה'],deleting:['מחק','מחיקה'],moving:['העבר','העברה'],copying:['העתק','העתקה'],renaming:['שנה','שינוי'],
  resuming:['המשך','חידוש','חדש','פתח'],settings:['הגדרות'],window:['חלון'],windows:['חלונות'],sidebar:['סרגל','צד'],search:['חיפוש'],
  bar:['סרגל'],items:['פריטים','קבצים'],files:['קבצים'],file:['קובץ'],folder:['תיקיה','תיקייה'],session:['סשן','שיחה'],sessions:['סשנים','שיחות'],
  pushing:['דחוף','דחיפה','פוש'],committing:['קומיט','תעשה קומיט'],plan:['תוכנית','תכנית'],pulling:['משוך','משיכה','פול'],switching:['החלף','החלפה','עבור'],replacing:['החלף','החלפה'],running:['הרץ','הרצה','הפעל','הפעלה'],killing:['הרוג','חסל','סגור'],ending:['סיים','סיום'],changing:['שנה','שינוי'],pausing:['השהה','השהיה'],
  removing:['הסר','הסרה'],starting:['התחל','התחלה','הפעל','הפעלה','פתח','פתיחה'],waiting:['המתנה','להמתין','שימתין','תמתין'],restarting:['אתחל','אתחול'],discarding:['זרוק','השלך'],clearing:['נקה','ניקוי'],answering:['ענה','תשובה','לחץ'],
  claude:['קלוד'],control:['בקרה'],center:['מרכז'],panel:['פאנל','לוח'],list:['רשימה'],grid:['רשת','גריד'],drift:['דריפט','משחק','מרוץ','סירות'],
  inspector:['אינספקטור'],all:['כל','כולם','הכל'],board:['לוח','מסך'],command:['פקודה'],terminal:['טרמינל'],ship:['שיפ'],menu:['תפריט'],peek:['תצוגה']};
const novaToks=s=>novaBare(s).replace(/n['\u2019`]t\b/g,' not').replace(/['\u2019`]/g,'').split(/[^a-z0-9א-ת]+/).filter(Boolean);
/* the words that name an action's subject: those of its phrase but the verb, and of extra (names), their Hebrew words,
   and numbers as words. Never the verb: "I approve deleting old.log" must not approve deleting another file */
const NOVA_VERBS=new Set(['closing','folding','unfolding','minimizing','filling','restoring','arranging','stacking','cascading','stopping',
  'pasting','saving','hiding','resetting','opening','deleting','moving','copying','renaming','resuming',
  /* use_app's (NOVA_PRESS_ASK) */
  'pushing','killing','ending','changing','pausing','removing','restarting','discarding','clearing','answering','pulling','switching',
  /* replace in files (piece 6 of "Nova AI uses all of Nova"); a file's Run through use_app menu */
  'replacing','running',
  /* Ship by voice's commit card (slice 5 of Nova AI's surface) */
  'committing',
  /* a team with several builders (part 757) */
  'starting']);
function novaWordsOf(act,extra=[]){
  const w=new Set();
  for(const s of [act,...extra]){if(s==null||s==='')continue;const str=String(s);if(str!==act)w.add(str.slice(0,120));
    for(const tk of novaToks(str))if(!NOVA_STOP.has(tk)&&!NOVA_VERBS.has(tk)&&(tk.length>=3||/\d/.test(tk))){w.add(tk);for(const h of NOVA_HE_W[tk]||[])w.add(h);for(const h of NOVA_NUM[tk]||[])w.add(h);}}
  return [...w].slice(0,80);
}
/* does the caption (its tokens) name one of words? Whole multi-word names said with spaces count too */
function novaNamed(words,toks){
  const flat=toks.join(''),use=toks.filter(x=>!NOVA_STOP.has(x)&&!NOVA_YES.test(x));
  return words.some(w=>{const n=novaNorm(w);if(!n)return false;
    if(n.length>=4&&flat.includes(n))return true;
    if(/[א-ת]/.test(n))return use.some(x=>x===n||(x.length-n.length<=2&&x.length>n.length&&(x.endsWith(n)||x.startsWith(n))));
    return use.some(x=>x===n||(x.length>=3&&novaScore(x,w)>=.75));});
}
/* the act's verb as the user may say it (the user, 2026-12-08: "I approve deleting should be enough"): its stem
   ("delet" for deleting, delete, deletion) and its Hebrew words; one approval is pending at a time, so the verb alone
   names it, but only when nothing else is said beside it (novaVerdict) */
function novaVerbsOf(act){
  const v=novaToks(act).find(t=>NOVA_VERBS.has(t));if(!v)return [];
  /* the -ing form and the bare verb: running -> runn, run; stopping -> stopp, stop (a doubled letter the -ing added goes) */
  const st=v.replace(/ing$/,''),bare=st.replace(/([bdgmnprt])\1$/,'$1');
  return [...new Set([st,bare])].concat(NOVA_HE_W[v]||[]);
}
const novaVerbHit=(x,verbs)=>verbs.some(v=>/[א-ת]/.test(v)?x===v||(x.length-v.length<=2&&x.length>v.length&&(x.endsWith(v)||x.startsWith(v))):v.length>=3&&x.startsWith(v));
/* 'yes' (approves the action words name, or its verb said on its own), 'no' (a negation or a cancel), or null
   (neither). toks: novaToks(caption) */
function novaVerdict(toks,words,verbs=[]){
  /* "no problem" is no refusal: its "no" goes */
  const t=toks.filter((x,i)=>!(NOVA_IDIOM[x]?.test(toks[i+1]||''))),i=t.findIndex(x=>NOVA_YES.test(x));
  const dont=t.some((x,k)=>x==='אל'&&/^(?:תעשה|תעשי|תעשו)$/.test(t[k+1]||''));
  if(i<0){
    if(dont||t.some(x=>NOVA_CANCEL.has(x)||x==='never'))return 'no';
    const said=t.filter(x=>!NOVA_STOP.has(x));
    return said.length&&NOVA_NO.has(said[0])?'no':null;}
  /* a negation just before the approve word, or a cancel after it ("I approve closing settings, no problem" approves) */
  /* ("stop" right after it is the verb when the action is a stop: "I approve stop") */
  if(t.slice(Math.max(0,i-3),i).some(x=>NOVA_NEG.has(x))||dont||t.slice(i+1).some((x,k)=>NOVA_CANCEL.has(x)&&!(x==='stop'&&k===0&&verbs.includes('stop'))))return 'no';
  if(novaNamed(words,t))return 'yes';
  /* "I approve deleting (it)": the verb and nothing else that could name another subject */
  const rest=t.filter(x=>!NOVA_STOP.has(x)&&!NOVA_YES.test(x));
  return rest.length&&rest.every(x=>novaVerbHit(x,verbs))?'yes':null;
}
/* Nova AI's voice: speaking from the 'speaking' state until 'listening' or 'resting' ('working' and 'thinking' keep it).
   Back to listening also ends her reply after a web search: its results open in the Web card unless she showed them (wsAutoState) */
function novaSpoke(s){
  if(s==='speaking')NAP.talking=true;
  else if((s==='listening'||s==='resting')&&NAP.talking){NAP.talking=false;NAP.talkEnd=performance.now();}
  wsAutoState(s);
}
/* one 'heard' caption (the text so far; done ends it): approves or takes back the pending approval */
function novaHeard(text,done){
  const now=performance.now();
  /* after: when Nova AI last stopped speaking, as the caption starts */
  if(!NAP.cap)NAP.cap={at:now,clean:!NAP.talking&&now-NAP.talkEnd>=NOVA_QUIET_MS,after:NAP.talkEnd};
  const c=NAP.cap,a=NAP.apr;
  if(a&&a.sess===NOVA.sess&&c.at>=a.at&&c.at-a.at<=NOVA_APPROVE_MS){
    const toks=novaToks(text),v=novaVerdict(toks,a.words,a.verbs||[]);
    /* counts only when Nova AI finished speaking after the request was made (she asked for it) and the caption
       started after that, at least NOVA_QUIET_MS after her voice */
    if(v==='yes'&&c.clean&&c.after>a.at){a.ok=true;a.no=false;a.by=c;}
    else if(v==='no'){a.ok=false;a.by=null;a.no=true;}
    else if(a.by===c&&v!=='yes'){a.ok=false;a.by=null;}}
  /* Nova AI's memory (part 7695): the talk's last heard turn (a remember word) and a yes or a no to her memory question */
  memHeard(text,done);
  if(done)NAP.cap=null;
}
/* the approval gate: null when the user approved this action (the approval is used up), else the answer. o: {tool,
   key (what exactly runs), act (the phrase's words after "I approve"), words, note (said with the request), also (more words that
   count as the verb does: only when nothing else is said beside them)}. One
   approval at a time:
   while one is pending (not refused, not lapsed, same talk), a call for anything else is answered, never replaces it */
/* an approval of this talk that has not lapsed (it may be refused); novaAprOpen: one still waiting for the user's words
   (not refused), which also holds the speak-up queue's cues (7693, dgReady) */
const novaAprLive=a=>!!a&&a.sess===NOVA.sess&&performance.now()-a.at<=NOVA_APPROVE_MS;
const novaAprOpen=()=>novaAprLive(NAP.apr)&&!NAP.apr.no;
/* the cards (slice 5, part 7697): the user's own click or Enter on a card passes ctx.userOk (only nvUserCtx sets it,
   from a trusted event; novaToolCall never does), used once. In a plan context (ctx.plan) a step that asks first
   pauses on the card for the user's click: no spoken approval is registered and NAP stays as it is. A plan step's
   click may be bound to the exact action the card showed (ctx.userKey: only that key is approved; another key asks
   again); ctx.planAsk tells the plan what was asked (the act's words and its key), shown on the card as text */
/* a race that is up (770) goes on hold before she does or asks what the user should see. A step of a plan comes by itself,
   maybe minutes after somebody asked: it never takes the race away (plRunStep lets it wait) */
function novaRaceHold(ctx){if(!ctx?.plan)drHold('nova');}
async function novaApprove(ctx,o){
  if(ctx?.userOk&&!ctx.userOkUsed){ctx.userOkUsed=true;if(ctx.cancelled)return{error:'Called off.',gate:true};if(ctx.userKey==null||ctx.userKey===o.key)return null;}
  if(ctx?.plan){ctx.planAsk={act:String(o.act??''),key:String(o.key??'')};return{needs_approval:true,card:true,phrase:'',said:''};}
  const a=NAP.apr,live=novaAprLive(a);
  if(live&&a.key===o.key){
    if(!a.ok){const end=performance.now()+novaLeft(ctx,NOVA_HEAR_LAG);while(!a.ok&&NAP.apr===a&&!ctx.cancelled&&performance.now()<end)await ckSleep(100);}
    if(ctx.cancelled)return{error:'Called off.',gate:true};
    if(a.ok&&NAP.apr===a){NAP.apr=null;return null;}
    {const v=novaToks(a.phrase).find(t=>NOVA_VERBS.has(t));return{error:'I did not hear the approval. Ask the user to say: "'+(v?'I approve '+v:a.phrase)+'".',gate:true};}}
  /* Gemini is told to settle the pending one with the user first: approved (its phrase) or cancelled. gate (never sent
     to Nova AI, novaResult): the approval's own talk, not a failure (round 57 B) */
  if(live&&!a.no)return{error:'One approval at a time: ask the user to finish the first one (say "'+a.phrase+'") or cancel it, then ask for this one.',gate:true};
  const phrase=('I approve '+o.act).slice(0,160);
  novaRaceHold(ctx);
  NAP.apr={sess:NOVA.sess,tool:o.tool,key:o.key,phrase,words:o.words,verbs:novaVerbsOf(o.act).concat(o.also||[]),at:performance.now(),ok:false,no:false,by:null};
  const verb=novaToks(o.act).find(t=>NOVA_VERBS.has(t)),short=verb?'I approve '+verb:phrase;
  return{needs_approval:true,phrase,said:'Ask the user to approve it: "'+short+'" is enough'+(short!==phrase?' (or "'+phrase+'")':'')+'. Do not say it as if it were theirs; ask them to say it.'+(o.note||'')};
}
/* generic subject words (window, items, a count) name nothing: they count only for 3 or more things */
const NOVA_GENERIC=new Set(['window','windows','חלון','חלונות','items','item','files','file','פריטים','קבצים','קובץ','sessions','session','סשנים','שיחות','סשן','שיחה',
  ...Object.values(NOVA_NUM).flat()]);
const novaGeneric=w=>NOVA_GENERIC.has(w)||/^\d+$/.test(w);
const novaSubject=(words,n)=>n>=3?words:words.filter(w=>!novaGeneric(w));
/* nova_action's approval: the phrase from the table, the key from what exactly runs */
const novaWinKey=t=>t.wid;
function novaActAsk(id,spec,x){
  const verb=typeof spec.verb==='function'?spec.verb(x):spec.verb,what=spec.what==null?(x.ts?novaWinsSay(x.ts,x.all):''):typeof spec.what==='function'?spec.what(x):spec.what;
  const base=verb+(what?' '+what:''),names=(x.ts||[]).map(novaWinName),n=x.ts?x.ts.length:0;
  /* windows named in the phrase must be named back: "window" alone would approve closing any window; "4 windows"
     or "all" count from 3 windows */
  const words=novaWordsOf(base,[...names,...(n>=3?['window','windows',String(n)]:[]),...(x.all?['all']:[])]);
  return{tool:'nova_action',key:['nova_action',id,(x.ts||[]).map(novaWinKey).join(','),x.dir||'',x.v?.path||''].join('|'),act:base,
    words:novaSubject(words,n)};
}
/* a nova_action call: the action runs as from its key; a toast it shows meanwhile (no window, no git repository) is
   the error Nova AI says. An action Nova asks about first leaves its question up: only the user answers it. Nothing runs
   while a question is up. Actions the table marks approve run only after the user's spoken approval */
const NOVA_ASKED={},NOVA_GOING={};
const NOVA_SETTLE_MS=5000;
/* actions that would do nothing right now, with why (said instead of a silent ok) */
const NOVA_WHY={
  'search.names':()=>PF.el?'Settings is open, and the search bar never opens over it. Close Settings first.':'',
  'search.content':()=>PF.el?'Settings is open, and the search bar never opens over it. Close Settings first.':'',
  'app.sidebar':()=>renaming?'A rename is open in the sidebar. Finish it first.':'',
  'app.side-hide':()=>renaming?'A rename is open in the sidebar. Finish it first.':'',
  'app.drift':()=>!DR.up&&drUnderSheet()?'Drift cannot '+(DR.on?'come back':'start')+' until '+drSheet()+' is closed.':'',
  'app.nova':()=>ONB?'The welcome tour is open and shows Nova AI until it ends.':'',
  'nova.dock':()=>ONB?'The welcome tour is open. Try again once it ends.':''};
/* what keeps a race from starting (drUnderSheet, 065) */
const drSheet=()=>PF.el?'Settings':CC.el?'the Control center':SH.el?'Ship':WN.el?"What's new":ONB?'the welcome tour':NWZ.el?'the setup':CAPX.on?"the Captain's log":'the question on screen';
/* toggles say where they left things, so Nova AI tells the user the new state */
const NOVA_NOW={
  'app.sidebar':()=>sideGone()?'The sidebar is hidden.':SIDE.collapsed&&!rp.on?'The sidebar is folded.':'The sidebar is shown.',
  'app.side-hide':()=>sideGone()?'The sidebar is hidden.':SIDE.collapsed?'The sidebar is back, folded to the rail.':'The sidebar is back.',
  'app.control':()=>CC.el?'The Control center is open.':'The Control center is closed.',
  'agent.panel':()=>CK.panel?'The agent panel is open.':'The agent panel is closed.',
  'claude.list':()=>cpAnchor?'The Claude list is open.':'The Claude list is closed.',
  'app.drift':()=>DR.up?'Drift is on.':DR.on?'Drift is on hold.':'Drift is off.',
  /* round 43 A: minimizing keeps the talk going (the captions move under the NOVA AI button) */
  'app.nova':()=>novaVisible()?'Nova AI is out on the board.':'Nova AI is minimized. The talk goes on.',
  'win.max':()=>ttUp()?(TT.mode==='fill'?'The team fills the board.':'The team is back to its own size.'):hkLive(front)?(front.saved?'The front window fills the board.':'The front window is back to its own size.'):'',
  'file.inspector':()=>INSP.open?'The Inspector is shown.':'The Inspector is hidden.',
  'file.wrap':()=>WRAP.on?'Word wrap is on.':'Word wrap is off.',
  'app.fullscreen':()=>FULL.on?'Nova is in full screen. F11 leaves it.':'Nova is not in full screen.',
  'nova.dock':()=>NS.S.hidden?'The dock is hidden.':'The dock is shown.',
  'nova.chime':()=>SET.novaChime===false?'The chime is off.':'The chime is on.'};
async function novaAction(a,ctx){
  let id=typeof a?.id==='string'?a.id.trim():'';
  if(Object.hasOwn(NOVA_SAME,id))id=NOVA_SAME[id];
  const it=id?hkItem(id):null;
  /* a skipped id says why first; one a typed tool does names the tool */
  if(it&&NOVA_SKIP[id])return{error:'Nova AI does not run '+id+': '+NOVA_SKIP[id]};
  if(it&&NOVA_BY_TOOL[id])return{error:'nova_action does not do '+id+'; the '+NOVA_BY_TOOL[id]+' tool does.'};
  if(!it||!novaActable(id))return{error:'Nova has no action '+(id?JSON.stringify(id.slice(0,60)):'without an id')};
  if(it.app&&!IN_TAURI)return{error:NOVA_APP_ONLY};
  if(dialogOpen)return{error:'Nova is asking you something on screen. Answer it first.'};
  const why=NOVA_WHY[id]?.();if(why)return{error:why};
  const spec=NOVA_ACTS[id]||{},x={id};
  const bad=novaArgs(a,spec,x,id);if(bad)return bad;
  /* round 52 A: the one window the call named is what the answer is about (NOVA_POINT) */
  if(x.named&&x.ts?.length===1&&ctx)ctx.win=x.t;
  const stop=spec.prep?.(x);if(stop)return stop;
  /* only now: a call that is refused leaves the race alone */
  if(id!=='app.drift')novaRaceHold(ctx);
  if(spec.approve){
    const g=await novaApprove(ctx,novaActAsk(id,spec,x));if(g)return g;
    if(dialogOpen)return{error:'Nova is asking you something on screen. Answer it first.'};}
  const tap=[];TOAST_TAPS.add(tap);let r;
  try{closeMenu(true);
    if(NOVA_RUN[id])r=NOVA_RUN[id](x);
    else{/* a named window comes to the front first: the key's action works on the front window */
      if(spec.win==='one'&&x.named&&id!=='win.jump'&&(x.t!==front||away(x.t)))hkShow(x.t);
      r=HK_RUN[id](x.n??1);}
    if(r&&typeof r.then==='function')r=await novaSettle(r,novaLeft(ctx,NOVA_SETTLE_MS));}
  finally{TOAST_TAPS.delete(tap);}
  if(r===NOVA_ASKED)return{ok:true,said:'Nova asks first: answer the question on screen.'};
  /* still running when the time was up: no state yet (it would be the one before) */
  if(r===NOVA_GOING)return tap.length?{error:tap[tap.length-1]}:{ok:true,said:'Nova is still doing it.'};
  if(r&&typeof r==='object'&&r.error)return{error:String(r.error)};
  if(r&&typeof r==='object'&&r.said)return{ok:true,said:String(r.said)};
  if(tap.length)return{error:tap[tap.length-1]};
  const now=NOVA_NOW[id]?.();
  return now?{ok:true,said:now}:{ok:true};
}
/* an action that runs on: its end, or NOVA_ASKED once it asks a question, or NOVA_GOING after ms (it goes on) */
function novaSettle(p,ms){return new Promise((res,rej)=>{
  let done=false;const t0=performance.now();
  const end=(f,v)=>{if(done)return;done=true;clearInterval(iv);f(v);};
  const iv=setInterval(()=>{if(dialogOpen)end(res,NOVA_ASKED);else if(performance.now()-t0>ms)end(res,NOVA_GOING);},50);
  p.then(v=>end(res,v),e=>end(rej,e));});}
/* The tools, and the entries of nova_tool's map, that change nothing the user would see: they run while a race goes on. A tool
   that is not in it puts the race on hold first, so a new one is safe by default, and so is one that only reads in some of its
   calls */
const DR_LOOKS=new Set(['list_windows','list_projects','project_status','recent_sessions','claude_status','nova_usage','recall',
  'web_search','machine','claude_usage','codex_usage']);
/* Drift itself needs no hold, nor does a look at Nova that opens no folder. Two hold by themselves, once they know that
   something runs: nova_action after its checks, nova_tool for its entry (novaMapEntry, 710) */
function novaLooks(name,a){
  if(name==='nova_action')return typeof a?.id==='string'&&a.id.trim()==='app.drift';
  if(name==='see_app')return!novaStr(a?.folder);
  return name==='nova_tool'||DR_LOOKS.has(name);
}
/* runs tool name with args: always an answer, never a throw. ctx.cancelled turns true when Rust called it off; ctx.t0
   is when the call came (novaToolCall), else now */
async function novaRunTool(name,args,ctx={cancelled:false}){
  const t0=performance.now(),tool=Object.hasOwn(NOVA_TOOLS,name)?NOVA_TOOLS[name]:null;
  if(ctx.t0==null)ctx.t0=t0;
  let r;
  if(!tool)r={error:'Nova AI has no such tool.'};
  else if(tool.app&&!IN_TAURI)r={error:NOVA_APP_ONLY};
  else try{const a=args&&typeof args==='object'&&!Array.isArray(args)?args:{};if(name!=='nova_action'&&!novaLooks(name,a))novaRaceHold(ctx);r=await tool.run(a,ctx);}
    catch(e){r={error:'That did not work: '+(e?.message||String(e))};}
  const raw=r;r=novaResult(r);
  novaSearchDone(name,r);
  /* rounds 52 A and 53 C: a thread to the window the answer is about, the send's shimmer (never breaks the answer) */
  try{novaPointAfter(name,raw,r,ctx);}catch(e){log.warn('nova','point failed',{reason:novaCode(e)});}
  /* round 57 B: an error Nova AI reports to the user scatters her dots (never an approval request, choices or a call off) */
  try{if(novaFailed(raw,r,ctx))novaFail('tool');}catch(e){log.warn('nova','fail effect failed',{reason:novaCode(e)});}
  log.info('nova','tool',{tool:tool?name:'other',ok:!r.error,ms:Math.round(performance.now()-t0)});
  return r;
}
/* (the user, 2026-12-08) the search bar Nova AI opened closes once she did something with what she found: any call but
   a search, a listing or one still waiting for the user's approval. One the user typed in stays theirs */
const NOVA_SP_KEEP=new Set(['search_files','project_status','list_windows','list_projects','claude_status','nova_usage','see_app']);
function novaSearchDone(name,r){
  if(!NOVA.spMine||NOVA_SP_KEEP.has(name)||r.needs_approval||r.needs_yes)return;
  NOVA.spMine=false;if(SP.open&&!SP.mention)spClose(false,true);
}
/* an answer, small enough to be spoken: lists cut to 10 with their count */
const NOVA_PLAN_MAX=24000,NOVA_RESULTS_MAX=3200,NOVA_TASK_ID=/^t\d{1,9}$/;
const NOVA_NOTES_MAX=12400;
function novaNotesCut(v){let p=String(v);const end='\n</untrusted>';
  if(!(p.startsWith('<untrusted what="')&&p.endsWith(end)&&p.split('<untrusted').length===2&&p.split('</untrusted').length===2))p=novaUntrusted(p,'notes');
  return p.length<=NOVA_NOTES_MAX?p:p.slice(0,NOVA_NOTES_MAX-end.length)+end;}
function novaResult(r){
  if(!r||typeof r!=='object')return{ok:true};
  /* read: what the user must hear before they approve (part 757 asks for no more than fits) */
  if(r.needs_approval&&r.error==null){const o={needs_approval:true,phrase:String(r.phrase??'').slice(0,160),said:String(r.said??'').slice(0,600)};if(r.read!=null)o.read=String(r.read).slice(0,1500);return o;}
  /* Nova AI's memory question (part 7695): a yes it waits for, with the note it is about (untrusted) */
  if(r.needs_yes&&r.error==null){const o={needs_yes:true,said:String(r.said??'').slice(0,600)};if(r.notes!=null)o.notes=novaNotesCut(r.notes);return o;}
  /* parameters: a nova_tool entry's schema text, with its details and with an error in its args */
  if(r.error!=null){const o={error:String(r.error).slice(0,400)};if(Array.isArray(r.choices))o.choices=r.choices.slice(0,10).map(String);
    if(r.parameters!=null)o.parameters=String(r.parameters).slice(0,1500);if(NOVA_TASK_ID.test(r.task??''))o.task=String(r.task);return o;}
  const o={ok:true};if(r.unverified)o.unverified=true;if(r.said!=null)o.said=String(r.said).slice(0,400);
  /* a hand-off's task (slice 6): its id only, never its text */
  if(NOVA_TASK_ID.test(r.task??''))o.task=String(r.task);
  /* a task that waits for a busy Claude (slice 6, Task 3) */
  if(r.queued===true)o.queued=true;
  /* ship run's diff summary (NOVA_DIFF_CHARS inside novaUntrusted's tags) is not cut short */
  /* the error card's read (part 7694: up to 60 lines of 300 characters) asks for more with planMax; a plan cut short
     that was wrapped by novaUntrusted keeps its closing tag, so the untrusted text never runs open */
  if(r.plan!=null){const p=String(r.plan),n=Math.max(1600,Math.min(NOVA_PLAN_MAX,+r.planMax||0)),end='\n</untrusted>';
    o.plan=p.length<=n?p:p.endsWith(end)?p.slice(0,n-end.length)+end:p.slice(0,n);}
  /* web_search's results (part 7671: WS_ANSWER inside novaUntrusted's tags): passed only as exactly one untrusted block,
     anything else is wrapped in one; one cut short keeps its closing tag */
  if(r.results!=null){let p=String(r.results);const end='\n</untrusted>';
    if(!(p.startsWith('<untrusted what="')&&p.endsWith(end)&&p.split('<untrusted').length===2&&p.split('</untrusted').length===2))p=novaUntrusted(p,'web results');
    o.results=p.length<=NOVA_RESULTS_MAX?p:p.endsWith(end)?p.slice(0,NOVA_RESULTS_MAX-end.length)+end:p.slice(0,NOVA_RESULTS_MAX);}
  /* recall's notes (part 7695): one untrusted block, cut with its closing tag kept */
  if(r.notes!=null)o.notes=novaNotesCut(r.notes);
  if(r.tool!=null)o.tool=String(r.tool).slice(0,64);if(r.description!=null)o.description=String(r.description).slice(0,600);
  if(r.parameters!=null)o.parameters=String(r.parameters).slice(0,1500);
  /* see_app's outline (NOVA_SEE_CHARS, a little over at most) */
  if(r.outline!=null)o.outline=String(r.outline).slice(0,3200);
  if(Array.isArray(r.items)){o.items=r.items.slice(0,Math.min(30,r.cap||10));o.count=r.count??r.items.length;}else if(r.count!=null)o.count=r.count;
  return o;
}
/* one 'tool' event of the live session: run it, then answer unless Rust called it off meanwhile. Calls run one at a
   time (NOVA_TQ), so one call's toast tap never catches another call's toast; a call called off while it waits never runs */
let NOVA_TQ=Promise.resolve();
/* The same call again (2026-12-16): Gemini sometimes repeats a call it just made (a few in a row, or after the nudge),
   and an action then happens twice. A call that repeats the last call run (same name and arguments, same turn, within
   NOVA_REPEAT_MS) after its plain success is not run again: it gets that answer with repeated:true. Never for a step
   the user may want twice (a direction or a count, use_app's presses and scrolls, media steps), and never after an
   error, choices, an approval request or a queued task. Memory only; the log gets the fixed tool name. */
const NOVA_REPEAT_MS=20000,NOVA_REPEAT_STEPS=new Set(['seek','speed','frame','next','previous']);
let NOVA_LAST_RUN=null;
const novaStable=v=>Array.isArray(v)?v.map(novaStable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,novaStable(v[k])])):v;
function novaRepeatKey(name,args){
  const a=args&&typeof args==='object'&&!Array.isArray(args)?args:{};
  if(name==='use_app')return null;
  if(name==='media'&&NOVA_REPEAT_STEPS.has(a.action))return null;
  if(name==='nova_action'&&(a.n!=null||a.direction!=null||NOVA_ACTS[a.id]?.dir))return null;
  try{return name+'\n'+JSON.stringify(novaStable(a));}catch{return null;}
}
function novaRepeatOf(m,ctx,key){
  const l=NOVA_LAST_RUN;
  /* only calls from a live session's turn (Rust always sends it), in the same talk */
  if(!key||!l||ctx.turn==null||l.key!==key||l.turn!==ctx.turn||l.sess!==NOVA.sess||ctx.t0-l.at>NOVA_REPEAT_MS)return null;
  const r=l.r;
  if(!r||r.ok!==true||r.queued||r.needs_approval)return null;
  return {...r,repeated:true,done:'This exact call already ran a moment ago and it worked. It was not run again. Do not call it again for this request.'};
}
/* what Gemini reads beside a success, so it never takes a bare ok for "not done yet" and calls again; beside a call
   refused for its arguments (an error with the schema, parameters), to send it again fixed before saying anything:
   every answer makes her speak, and she said the same summary after each failed try (2026-12-16) */
const NOVA_FIX_NOTE='Only the arguments were wrong. Send the corrected call now and say nothing to the user until it worked.';
function novaDoneNote(name,args,r){
  if(r&&r.error!=null&&r.parameters!=null&&!r.fix)return {...r,fix:NOVA_FIX_NOTE};
  if(!r||r.ok!==true||r.done||r.queued||r.unverified)return r;
  const id=name==='nova_action'&&typeof args?.id==='string'?' '+args.id.slice(0,60):'';
  return {...r,done:'Done: '+name+id+' finished. Do not call it again for this request.'};
}
function novaToolCall(m){
  /* turn: the reply the call came in (Rust's reply_turn), so a card gets that turn's web sources (nsSources) */
  const ctx={cancelled:false,t0:performance.now(),turn:Number.isInteger(m.turn)?m.turn:null};NOVA_CALLS.set(m.id,ctx);
  /* What Nova AI did (memory only): the call in plain words, then its result; the thinking pill names the step (652) */
  ndTool(m);ntkStep(m.name,m.args);
  NOVA_TQ=NOVA_TQ.then(async()=>{
    if(ctx.cancelled)return;
    const key=novaRepeatKey(m.name,m.args);
    let r=novaRepeatOf(m,ctx,key);
    if(r)log.info('nova','tool repeat',{tool:Object.hasOwn(NOVA_TOOLS,m.name)?m.name:'other'});
    else{
      try{r=await novaRunTool(m.name,m.args,ctx);}catch{r={error:'That did not work.'};}
      NOVA_LAST_RUN={key,turn:ctx.turn,sess:NOVA.sess,at:ctx.t0,r};}
    if(ctx.cancelled)return;
    ndToolDone(m.id,r);
    NOVA_CALLS.delete(m.id);novaToolAnswer(m.id,novaDoneNote(m.name,m.args,r));
  }).catch(()=>{});
  return NOVA_TQ;
}
function novaToolAnswer(id,r){
  if(!IN_TAURI||!desktop)return;
  desktop.nova.novaToolResult(String(id),r).catch(e=>log.warn('nova','tool answer not sent',{reason:novaCode(e)}));
}

/* ---- names: novaMatch(kind, name, list?) finds a project, a Claude window or a session by a spoken name ----
   Fuzzy and tolerant of Hebrew spoken names ("אלפא" is alpha): the name and every candidate are compared as written
   (exact, a start, a part) and as a consonant skeleton both scripts share (novaSkel: Hebrew letters to their sounds,
   vowels and silent letters dropped, sound-alike letters merged). Two or more good matches close together never pick:
   {error, choices} so Nova AI asks. kind: 'project' (the sidebar root's folders and the git projects under it), 'window'
   (open Claude windows), 'session' (needs list); `list` (strings or {names, label, v}) overrides the candidates, so the
   file tools match their own lists. Answers {item, label} or {error, choices?}. */
const NOVA_HE={'א':'','ב':'B','ג':'G','ד':'D','ה':'','ו':'','ז':'S','ח':'K','ט':'T','י':'','כ':'K','ך':'K','ל':'L','מ':'M','ם':'M',
  'נ':'N','ן':'N','ס':'S','ע':'','פ':'P','ף':'P','צ':'S','ץ':'S','ק':'K','ר':'R','ש':'S','ת':'T'};
const NOVA_GOOD=.6;
const novaBare=s=>String(s??'').normalize('NFKD').replace(/[̀-֑ͯ-ׇ]/g,'').toLowerCase();
const novaNorm=s=>novaBare(s).replace(/[^a-z0-9א-ת]+/g,'');
function novaSkel(s){
  /* Hebrew letters become upper-case sounds first, so the Latin spelling rules below (all lower case) never touch them */
  return novaBare(s).replace(/[גז]['׳]/g,'G').replace(/[צץ]['׳]/g,'K').replace(/[א-ת]/g,c=>NOVA_HE[c]??'')
    .replace(/[^a-zA-Z0-9]+/g,'').replace(/ph/g,'p').replace(/ck/g,'k').replace(/ch/g,'k').replace(/sh/g,'s').replace(/th/g,'t')
    .replace(/t[sz]/g,'s').replace(/c(?=[eiy])/g,'s').replace(/[cq]/g,'k').replace(/x/g,'ks').replace(/j/g,'g').replace(/f/g,'p')
    .replace(/v/g,'b').replace(/z/g,'s').replace(/[aeiouyhw]/g,'').toLowerCase().replace(/(.)\1+/g,'$1');
}
function novaLev(a,b){
  if(a===b)return 0;if(!a.length||!b.length)return Math.max(a.length,b.length);
  let p=Array.from({length:b.length+1},(_,j)=>j);
  for(let i=1;i<=a.length;i++){const c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c;}
  return p[b.length];
}
/* how well spoken name q fits candidate name n, 0 to 1 */
function novaScore(q,n){
  const a=novaNorm(q),b=novaNorm(n);if(!a||!b)return 0;
  if(a===b)return 1;
  if(a.length>=3&&b.startsWith(a))return .9;
  if(a.length>=3&&b.includes(a))return .8;
  if(b.length>=3&&a.startsWith(b))return .8;
  const x=novaSkel(q),y=novaSkel(n);
  if(x.length>=2&&x===y)return .85;
  if(x.length>=3&&y.startsWith(x))return .75;
  if(x.length>=3&&y.includes(x))return .7;
  /* a near spelling counts only for names of 5 or more letters (one letter off a 4-letter name is another name) */
  const near=(u,v)=>{const m=Math.max(u.length,v.length);return m<5?0:1-novaLev(u,v)/m;};
  return Math.max(near(x,y),near(a,b))*.8;
}
const novaCand=c=>typeof c==='string'?{names:[c],label:c,v:c}:{names:(c.names||[c.label]).filter(Boolean).map(String),label:String(c.label??c.names?.[0]??''),v:c.v};
function novaPick(name,list){
  const cands=list.map(novaCand),q=String(name??'').trim().slice(0,200);
  if(!q)return{error:'Say which one.',choices:cands.map(c=>c.label),vals:cands.map(c=>c.v)};
  /* scores rounded, so no float edge (0.6000000000000001) decides */
  const sc=cands.map(c=>({c,s:Math.round(1000*Math.max(0,...c.names.map(n=>novaScore(q,n))))/1000})).filter(x=>x.s>=NOVA_GOOD).sort((a,b)=>b.s-a.s);
  if(!sc.length)return{error:'Nothing here is called that.'};
  const top=sc[0].s,close=sc.filter(x=>top===1?x.s===1:x.s>=Math.round(1000*(top-.1))/1000);
  /* vals: what each choice stands for (a window's choices point at it, novaPointAfter); never in Nova AI's answer */
  if(close.length>1){const m=new Map();for(const x of close)if(!m.has(x.c.label))m.set(x.c.label,x.c.v);
    return{error:'More than one fits that name. Which one?',choices:[...m.keys()],vals:[...m.values()]};}
  return{item:sc[0].c.v,label:sc[0].c.label};
}
/* the projects: the root's own folders (no hidden ones) and every git project under the root, by name (two with one
   name show their last two folders). Git projects deeper down come from the name index (IDX.repos, as the search
   bar's project list has them), so a project in a folder the sidebar never opened is found too */
async function novaProjects(ctx={cancelled:false}){
  const out=new Map(),rk=FS.norm(rootPath),add=p=>{const k=FS.norm(p);if(k&&k!==rk&&!out.has(k))out.set(k,p);};
  try{for(const e of await FS.list(rootPath))if(e.dir&&!e.name.startsWith('.'))add(e.path);}catch{}
  for(const r of REPOS.values())if(within(r.top,rootPath))add(r.top);
  if(REAL&&IN_TAURI){await novaIndex(ctx);
    if(IDX.ready)try{IDX.repos=(await desktop.nova.indexInfo()).repos||IDX.repos;}catch{}}
  for(const r of IDX.repos)if(within(r,rootPath))add(r);
  const l=[...out.values()].map(p=>({p,n:baseName(p.replace(/[\\/]+$/,''))}));
  return l.map(x=>({names:[x.n],label:l.filter(y=>y.n.toLowerCase()===x.n.toLowerCase()).length>1?pathTail(x.p):x.n,v:x.p}))
    .sort((a,b)=>a.label.localeCompare(b.label));
}
/* open Claude windows, in the bar's order (hkOrder, as the window shortcuts count); two in one project are told apart
   by their place in the bar ("window n", what Ctrl+Shift+n shows) */
const novaClaudes=()=>hkAll().filter(t=>t.kind==='agent'&&t.state!=='dead'&&t.ag?.st!=='ended');
const novaBarNo=t=>hkOrder().indexOf(t)+1;
/* what tells two windows of one name apart. An agent of a team other than its orchestrator has no number */
const novaBarSay=t=>` (${novaBarNo(t)?'window '+novaBarNo(t):ttOf(t)?TMR.short(ttOf(t)):'not in the bar'})`;
function novaWinCands(){
  const l=novaClaudes();
  return l.map(t=>({names:[ckName(t),baseName(t.cwd||''),t.label],label:ckName(t)+(l.filter(o=>ckName(o)===ckName(t)).length>1?novaBarSay(t):''),v:t}));
}
const novaSessName=s=>s.title||String(s.prompt||'').slice(0,80)||'a session';
const novaSessCand=s=>({names:[s.title,s.prompt].filter(Boolean),label:novaSessName(s)+' ('+ago(s.modifiedMs)+')',v:s});
async function novaMatch(kind,name,list,ctx){
  const cands=list?list:kind==='project'?await novaProjects(ctx):kind==='window'?novaWinCands():[];
  if(!cands.length)return{error:{project:'There are no projects in the sidebar folder.',window:'No Claude window is open.',session:'There are no recent Claude sessions there.'}[kind]||'There is nothing to pick from.'};
  return novaPick(name,cands);
}

