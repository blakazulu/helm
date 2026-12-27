/* ==================== Nova AI's answer: the answer block (round 67 B, in the web card since round 77 A) ====================
   The kind 'answer' of Nova AI's surface (plan docs/superpowers/plans/2026-12-10-nova-surface-slice-2.md, Task 4; spec
   docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Answer page"; the look mockups/round67/b-page-answer.html;
   since docs/superpowers/plans/2026-12-15-nova-web-card.md, Task 4, the answer pane of the web card,
   mockups/round77/a-one-feed.html): Nova AI answers a web question with show {kind:'answer', args:{q, a, more, next}}. The
   kind has no chip or card of its own (alias 'web'): its answers are rows of the web card's list (part 7690) and the
   selected answer shows in this part's answer block (WEB_PANES.a). The block shows the question, the short
   answer in large type, the longer text with numbered citation buttons, and the sources Google Search gave that reply's
   turn (part 767: nsSourcesNear(ctx.turn) at the call, the last search's when the call came turns after it; later ones
   through the kind's ground hook, ansGround), each with the
   answer sentence it backs up and Open source (nsOpenSource: http and https only, quietly). The line under the answer names
   the search that found the sources, Google Search or Tavily (round 69 D), with its queries. The web card's list holds
   the answers kept (ANS_KEEP; ANS, memory only: no store key, gone with a reload). Ask more offers Nova AI's follow-up questions and a
   field (nova.ask) whose words go into the live talk (nsTypeToNova, nsTypeField). Copy copies the answer and its
   sources. Everything from Nova AI or the web is set as text (citations are DOM nodes), never as HTML; the body is .ns-q, so
   see_app names its controls by their labels only. A read without args answers counts only. Logs answer {op, sources}
   only: never a question, answer, title, URI, domain or query. */
const ANS_KEEP=7,ANS_Q=300,ANS_A=300,ANS_MORE=4000,ANS_NEXT=120,ANS_BACKS=200;
/* list: the answers kept, oldest first (which one shows is the web card's selection, WEB.sel); more: Ask more is open;
   field: the follow-up field (its label), made once inside the block; block: the answer block (ansBlock), made once
   and moved into each new web card body, so the field, a line still with Rust (nsTypeField's sending state and busy
   guard) and words typed but not sent survive a story selected in between, a fold and a reopen; asking: pill texts on
   their way */
const ANS={list:[],more:false,seq:0,field:null,block:null,asking:new Set()};
const ANS_IC={
  web:nsSv('<circle cx="8" cy="8" r="5.8"/><path d="M2.4 8h11.2M8 2.2c1.7 1.6 2.5 3.6 2.5 5.8S9.7 12.2 8 13.8C6.3 12.2 5.5 10.2 5.5 8S6.3 3.8 8 2.2z"/>'),
  open:nsSv('<path d="M6 3.5H3.5v9h9V10M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/>'),
  ok:nsSv('<path d="M3.5 8.5l3 3 6-6.5"/>'),
  copy:nsSv('<rect x="5.5" y="5.5" width="8" height="8" rx="2"/><path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5"/>'),
  plus:nsSv('<path d="M8 3.5v9M3.5 8h9"/>')};
/* the answer the web card has selected, or null (a story selected, or nothing) */
const ansShown=()=>WEB.sel?.k==='a'?ANS.list.find(x=>x.id===WEB.sel.id)??null:null;
const ansCut=(s,n)=>{const c=[...String(s??'')];return c.length>n?c.slice(0,n).join(''):c.join('');};
const ansLine=s=>String(s??'').replace(/[\r\n\t]+/g,' ').trim();
const ansHm=ms=>{const d=new Date(ms),p=n=>String(n).padStart(2,'0');return p(d.getHours())+':'+p(d.getMinutes());};
const ansSrcWord=n=>n===1?'1 source':n+' sources';
/* the longer text split at its [k] markers: a marker of a source that exists (1 to n) becomes the number k, any other
   is taken out; the texts beside a removed marker join */
function ansCites(more,n){
  const out=[],re=/\[(\d{1,2})\]/g,s=String(more??'');let at=0,m;
  const text=t=>{if(!t)return;if(typeof out.at(-1)==='string')out[out.length-1]+=t;else out.push(t);};
  while((m=re.exec(s))){text(s.slice(at,m.index));at=re.lastIndex;const k=+m[1];if(k>=1&&k<=n)out.push(k);}
  text(s.slice(at));
  return out;
}
/* how many of the sources the supports cite (each once) */
function ansAgree(x){const s=new Set();for(const u of x?.sup||[])for(const i of u.src||[])s.add(i);return s.size;}
/* the copied text: the answer, the longer text without its markers, a blank line, then one line per source */
function ansCopy(x){
  const more=String(x.more||'').replace(/\[\d{1,2}\]/g,'').replace(/[ \t]{2,}/g,' ').replace(/ +([.,;:!?])/g,'$1').trim();
  let t=x.a+(more?'\n'+more:'');
  if(x.src.length)t+='\n\n'+x.src.map((s,i)=>'['+(i+1)+'] '+(s.title||s.domain||'Source')+(s.domain?' ('+s.domain+')':'')).join('\n');
  return t;
}

/* ---- what Nova AI does (show answer) ---- */
function ansAct(a,ctx){
  const keys=Object.keys(a||{});
  if(!keys.length){
    /* a read: counts only, never the text kept (Nova AI would read her own answer back, and the titles are web text) */
    if(!ANS.list.length)return{ok:true,said:'No answer yet.',shown:false};
    return{ok:true,said:'Answers kept: '+ANS.list.length+'. Sources of the one shown: '+(ansShown()?.src.length??0)+'.'};
  }
  const demo=!!ctx?.demo;
  if(!IN_TAURI&&!demo)return{error:NOVA_APP_ONLY};
  const q=ansCut(ansLine(a.q),ANS_Q),ans=ansCut(ansLine(a.a),ANS_A);
  if(!q)return{error:'answer: q is needed.'};
  if(!ans)return{error:'answer: a is needed.'};
  const more=ansCut(String(a.more??'').trim(),ANS_MORE);
  /* the schema refuses more than 3 (maxItems); kept to 3 here all the same */
  const next=(Array.isArray(a.next)?a.next:[]).map(t=>ansCut(ansLine(t),ANS_NEXT)).filter(Boolean).slice(0,3);
  let s={src:[],sup:[],searched:[]},turn=null;
  if(demo){
    /* the demo's sample sources (Task 6), or the demo's web_search results of the call's turn (part 7671); its earlier
       answers go first, so a replay replaces its answer */
    const d=typeof DEMO_ANSWER!=='undefined'?DEMO_ANSWER:null;
    const near=Number.isInteger(ctx?.turn)?nsSourcesNear(ctx.turn):null;
    if(near?.src.length)s=near;
    else if(d)s={src:(d.src||[]).map(x=>({...x})),sup:(d.sup||[]).map(x=>({text:x.text,src:[...x.src]})),searched:[...(d.searched||[])]};
    ANS.list=ANS.list.filter(x=>!x.demo);
  }else{
    /* the sources of the call's turn, else of the last search before it in this talk: Nova AI often shows the answer
       turns after she searched */
    turn=Number.isInteger(ctx?.turn)?ctx.turn:null;s=nsSourcesNear(turn);
  }
  /* Nova AI showed what her search found: Nova opens no card for it by itself, and the item Nova added for it (the newest,
     this talk's, of the turn whose sources hers takes) gives way to hers (part 7671, webAutoGive); one of an earlier
     search stays */
  wsAutoOff();
  webAutoGive(Number.isInteger(ctx?.turn)?ctx.turn:null);
  /* sess: the talk the turn number belongs to (Rust counts turns from 0 in every talk); via: the search that found the
     sources, named on the card's line; seen: read in the web card (part 7690: its gold dot while any is unread) */
  const x={id:'a'+(++ANS.seq),sess:demo?null:NOVA.sess,turn,q,a:ans,more,next,at:nsClock(),src:s.src,sup:s.sup,searched:s.searched,via:s.via||'',seen:false,...(demo?{demo:true}:{})};
  ansKeepNew(x);
  log.info('nova','answer',{op:'shown',sources:x.src.length});
  return{ok:true,said:'Shown.'};
}
/* the card Nova opens by itself for a web search Nova AI did not show (part 7671, wsAutoFire): the search's query as "You
   asked", its results as the sources with their links, and no answer text of Nova AI's (none was given): the heading only
   counts the results. auto: Nova AI's own show later in this talk takes its place (ansAct). Answers how many sources it
   holds (0: none, nothing kept); the caller logs */
function ansAuto(q,turn){
  const s=nsSourcesNear(turn),n=s.src.length;
  if(!n)return 0;
  const x={id:'a'+(++ANS.seq),sess:NOVA.sess,turn,q:ansCut(ansLine(q),ANS_Q)||'Web search',a:(n===1?'1 result':n+' results')+' from the web',
    more:'',next:[],at:nsClock(),src:s.src,sup:s.sup,searched:s.searched,via:s.via||'',auto:true,seen:false};
  ansKeepNew(x);
  return n;
}
/* a new answer x goes last (the oldest beyond ANS_KEEP leave) and the web card selects it, so it shows: on its own
   (the narrow card shows it, not the list) and with the filter on News turned back to All. It stays unread until the
   open card paints it selected (webPaint); a selection of an answer that left goes with it */
function ansKeepNew(x){
  ANS.list.push(x);
  while(ANS.list.length>ANS_KEEP)ANS.list.shift();
  WEB.sel={k:'a',id:x.id};WEB.reading=true;
  if(WEB.f!=='all'&&WEB.f!=='a')WEB.f='all';
  ANS.more=ansFieldBusy();
}
/* web sources came for a reply's turn of this talk: every answer of that turn in this talk takes them (and every later
   one that has none of its own and so shows that turn's, nsNearTurn) (an answer kept
   from an earlier talk never does: its turn numbers were another talk's); the open card repaints when it shows one */
function ansGround(turn){
  if(!NG.turns.has(turn))return;
  let shown=false;
  for(const x of ANS.list){
    /* that turn's answers, and later ones that take that turn's sources (nsSourcesNear) */
    if(x.sess!==NOVA.sess||x.turn==null||x.turn<turn||nsNearTurn(x.turn)!==turn)continue;
    const s=nsSources(turn);x.src=s.src;x.sup=s.sup;x.searched=s.searched;x.via=s.via||'';
    if(x===ansShown())shown=true;
  }
  if(shown)nsPaintSoon('web');
}

/* ---- the answer block (the web card's reader while an answer is selected) ---- */
const ansEl=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
/* the block (WEB_PANES.a.frame), made once: the web card moves it into each new card body and hides it while a story is
   selected, so the follow-up field keeps its text, its focus and its sending state. The answer scrolls; Ask more and
   the footer stay under it. Its clicks and hovers are wired once (ansWire) */
function ansBlock(){
  if(ANS.block)return ANS.block;
  const b=document.createElement('div');b.className='ns-an';
  b.innerHTML=`<div class="ns-an-sc"><div class="ns-an-in"><div class="ns-an-q"><span class="ns-an-you">${PAD_IC.mic}You asked</span><span class="ns-an-qt" dir="auto"></span><span class="ns-an-tm"></span></div>`+
    `<div class="ns-an-main"><p class="ns-an-a" dir="auto"></p><p class="ns-an-m" dir="auto"></p><div class="ns-an-ag"></div><div class="ns-an-g"></div></div>`+
    `<ol class="ns-an-s"></ol></div></div>`+
    `<div class="ns-an-bt"><div class="ns-an-more"><div class="ns-an-mi"><div class="ns-an-sug"></div></div></div>`+
    `<div class="ns-an-ft"><button type="button" class="ns-an-b ns-an-ask" data-an="more" aria-expanded="false" aria-label="Ask more">${ANS_IC.plus}<span>Ask more</span></button>`+
    `<button type="button" class="ns-an-b ns-an-cp" data-an="copy" aria-label="Copy">${ANS_IC.copy}<span>Copy</span></button><span class="ns-an-note"></span></div></div>`;
  b.querySelector('.ns-an-mi').append(ansField());
  ansWire(b);
  return ANS.block=b;
}
/* the answer x in the block b (WEB_PANES.a.fill), keeping the control that had the keys. Another answer chosen (sel,
   from webSelect) starts at the top; a repaint of the same one keeps where it was read */
function ansPaneFill(b,x,sel){
  const sc=b.querySelector('.ns-an-sc'),top=b._aid===x?.id&&!sel?sc.scrollTop:0;
  ansKeep(b,()=>ansFill(b,x));
  sc.scrollTop=top;b._aid=x?.id??null;
}
WEB_PANES.a={frame:ansBlock,fill:ansPaneFill};
/* the follow-up field, made once (see ANS.field) */
function ansField(){
  if(ANS.field)return ANS.field;
  const l=document.createElement('label');l.className='ns-add';
  l.innerHTML=`<input type="text" dir="auto" maxlength="${NS_TYPE_MAX}" placeholder="Ask a follow-up" aria-label="Ask a follow-up" data-key="nova.ask"><span>${PAD_IC.mic}or say it</span>`;
  const inp=l.querySelector('input');hkHint(inp);
  /* keys: nova.ask
     Enter in the follow-up field sends its words into the talk; they stay in the field until they went */
  inp.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
    e.preventDefault();e.stopPropagation();
    if(!inp.value.trim())return;
    nsTypeField(inp,{onDone:ansFieldDone,ev:e}).catch(()=>{});
  });
  return ANS.field=l;
}
/* the field holds words (typed, or still with Rust): Ask more stays open for them */
function ansFieldBusy(){const i=ANS.field?.querySelector('input');return !!i&&(!!i.value.trim()||i.classList.contains('sending'));}
/* nsTypeField's final word: a line that did not go is back in the field, so Ask more opens to show it */
function ansFieldDone(word){
  if(word==='sent'||!ansFieldBusy()||ANS.more)return;
  ANS.more=true;nsPaintSoon('web');
}
/* the controls that had the keys have them again after a repaint: a source row's through nsKeepFocus, any other by its
   data-an and data-n */
function ansKeep(b,fn){
  const a=document.activeElement;
  if(!a||a===b||!b.contains(a)||a.closest('li[data-id]')){nsKeepFocus(b,'an',fn);return;}
  const k=a.dataset?.an,n=a.dataset?.n;
  fn();
  if(a.isConnected&&document.activeElement===a)return;
  const sel=k?`[data-an="${CSS.escape(k)}"]`:null;
  const to=(sel&&(n!=null&&b.querySelector(sel+`[data-n="${CSS.escape(n)}"]`)||b.querySelector(sel)))||b.closest('.ns-card');
  to?.focus({preventScroll:true});
}
/* the block again with the answer shown (Ask more opened or closed) */
function ansPaint(b){ansKeep(b,()=>ansFill(b,ansShown()));}
function ansFill(b,x){
  const ol=b.querySelector('.ns-an-s');
  const ag=b.querySelector('.ns-an-ag'),g=b.querySelector('.ns-an-g'),sug=b.querySelector('.ns-an-sug');
  const more=b.querySelector('.ns-an-more'),mi=b.querySelector('.ns-an-mi'),ask=b.querySelector('.ns-an-ask'),note=b.querySelector('.ns-an-note');
  b.querySelector('.ns-an-qt').textContent=x?x.q:'';
  b.querySelector('.ns-an-tm').textContent=x?ansHm(x.at):'';
  b.querySelector('.ns-an-a').textContent=x?x.a:'No answer yet.';
  const n=x?x.src.length:0,m=b.querySelector('.ns-an-m');
  const parts=x?ansCites(x.more,n):[];
  m.replaceChildren(...parts.map((p,i)=>{
    /* a space a removed marker left before punctuation goes, unless a citation follows it */
    if(typeof p==='string')return document.createTextNode(typeof parts[i+1]==='number'?p:p.replace(/ +([.,;:!?،])/g,'$1'));
    const c=ansEl('button','ns-an-c',String(p));c.type='button';c.dataset.an='cite';c.dataset.n=String(p);c.setAttribute('aria-label','Source '+p);return c;}));
  m.hidden=!m.childNodes.length;
  /* the sources line, the search's line and the list: only with sources */
  ag.hidden=!n;ag.replaceChildren();
  if(n){
    const k=ansAgree(x),dots=ansEl('span','ns-an-dots');
    for(let i=0;i<Math.min(k>=2?k:n,5);i++)dots.append(ansEl('i'));
    ag.append(dots,k>=2?k+' sources agree':ansSrcWord(n),ansEl('span','ns-an-sep'),'Searched '+ansHm(x.at));
  }
  g.replaceChildren();g.hidden=!n||!x.searched.length;
  if(!g.hidden){
    g.append(ansEl('b',null,x.via==='tavily'?'Tavily':'Google Search'));
    for(const q of x.searched){const s=ansEl('span',null,q);s.setAttribute('dir','auto');g.append(s);}
  }
  ol.hidden=!n;
  ol.replaceChildren(...(n?x.src.map((s,i)=>ansSrc(x,s,i)):[]));
  /* Ask more: Nova AI's follow-up questions and the field; folded, nothing in it takes the keys */
  sug.replaceChildren(...(x?x.next:[]).map((t,i)=>{const p=ansEl('button',null,t);p.type='button';p.dataset.an='next';p.dataset.n=String(i);p.setAttribute('dir','auto');p.setAttribute('aria-label','Suggested follow-up '+(i+1));p.disabled=ANS.asking.has(t);return p;}));
  sug.hidden=!sug.childNodes.length;
  more.classList.toggle('on',ANS.more);mi.inert=!ANS.more;
  ask.classList.toggle('on',ANS.more);ask.setAttribute('aria-expanded',String(ANS.more));
  b.querySelector('.ns-an-cp').disabled=!x;
  note.textContent=n?'Answers can be wrong. Check the sources.':'Answers can be wrong.';
}
/* a source row: number, mark, title, domain, the answer sentence it backs up, Open source */
function ansSrc(x,s,i){
  const k=i+1,li=ansEl('li');li.dataset.id='s'+k;li.dataset.src=String(k);
  const sb=ansEl('div','ns-an-sb'),st=ansEl('span','ns-an-st'),t=ansEl('b',null,s.title||s.domain||'Source');t.setAttribute('dir','auto');
  st.append(nsFav(s.domain),t);sb.append(st);
  if(s.domain)sb.append(ansEl('span','ns-an-d',s.domain));
  const sup=x.sup.find(u=>u.src.includes(i));
  if(sup){
    const c=[...sup.text],bk=ansEl('span','ns-an-bk','Backs up: "'+c.slice(0,ANS_BACKS).join('')+(c.length>ANS_BACKS?'...':'')+'"');
    bk.setAttribute('dir','auto');sb.append(bk);
  }
  li.append(ansEl('span','ns-an-n',String(k)),sb);
  if(s.uri){
    const o=ansEl('button','ns-an-o');o.type='button';o.dataset.an='open';o.dataset.n=String(k);
    o.setAttribute('aria-label','Open source '+k);o.dataset.tip=s.domain?'Opens '+s.domain+' in your browser':'Opens the source in your browser';
    o.append('Open source');o.insertAdjacentHTML('beforeend',ANS_IC.open);li.append(o);
  }
  return li;
}
/* a citation and its source row light up together */
function ansHl(b,k){
  for(const e of b.querySelectorAll('.ns-an-s li'))e.classList.toggle('hl',e.dataset.src===k);
  for(const e of b.querySelectorAll('.ns-an-c'))e.classList.toggle('hl',e.dataset.n===k);
}
/* a pill's words go into the talk (the outcome's toast is nsTypeToNova's); the pill stays off until the line went or
   is gone: Rust's answer, or for a queued line Rust's 'typed' event (nsTypedDone's onDone, also at the talk's end), so
   a second click never sends them twice (Rust would replace the first line with it). ev: the click (a press the page
   made itself sends nothing) */
function ansAsk(t,btn,ev){
  if(ANS.asking.has(t))return;
  ANS.asking.add(t);if(btn)btn.disabled=true;
  let over=false;
  const done=()=>{if(over)return;over=true;ANS.asking.delete(t);if(btn?.isConnected)btn.disabled=false;nsPaintSoon('web');};
  nsTypeToNova(t,null,done,ev??null).then(out=>{if(out!=='queued')done();},done);
}
/* the block's clicks and hovers (once, ansBlock; the field has its own keys, ansField) */
function ansWire(b){
  const hit=e=>e.target.closest?.('.ns-an-c,.ns-an-s li');
  b.addEventListener('pointerover',e=>{const t=hit(e);ansHl(b,t?(t.dataset.n&&t.classList.contains('ns-an-c')?t.dataset.n:t.dataset.src):'');});
  b.addEventListener('pointerleave',()=>ansHl(b,''));
  b.addEventListener('click',e=>{
    const btn=e.target.closest('[data-an]');if(!btn||!b.contains(btn))return;
    const x=ansShown(),k=btn.dataset.an;
    if(k==='more'){
      ANS.more=!ANS.more;ansPaint(b);
      if(ANS.more)setTimeout(()=>{if(ANS.more&&b.isConnected&&!b.classList.contains('ns-wb-off')&&b.contains(ANS.field))ANS.field.querySelector('input').focus({preventScroll:true});},120);
      /* the card grew or shrank: placed again once the fold settles */
      setTimeout(()=>{if(b.isConnected)nsLayout();},RM.matches?0:400);
      return;
    }
    if(!x)return;
    if(k==='cite'){
      const li=b.querySelector(`.ns-an-s li[data-src="${CSS.escape(btn.dataset.n)}"]`);if(!li)return;
      li.scrollIntoView({block:'nearest',behavior:RM.matches?'auto':'smooth'});
      if(!RM.matches){li.classList.remove('fl');void li.offsetWidth;li.classList.add('fl');clearTimeout(li._flT);li._flT=setTimeout(()=>li.classList.remove('fl'),1800);}
      return;
    }
    if(k==='open'){const s=x.src[+btn.dataset.n-1];if(s?.uri)nsOpenSource(s.uri,'answer');return;}
    if(k==='next'){const t=x.next[+btn.dataset.n];if(t)ansAsk(t,btn,e);return;}
    if(k==='copy'){
      try{navigator.clipboard?.writeText(ansCopy(x)).catch(()=>{});}catch{}
      btn.classList.add('ok');btn.innerHTML=ANS_IC.ok+'<span>Copied</span>';
      clearTimeout(btn._cpT);btn._cpT=setTimeout(()=>{btn.classList.remove('ok');btn.innerHTML=ANS_IC.copy+'<span>Copy</span>';},1600);
    }
  });
}

nsReg('answer',{
  opens:true,
  /* act only: the chip, the card and its words are the web card's (part 7690) */
  title:'Answer',icon:ANS_IC.web,color:'var(--blue)',
  line:'a web answer with its sources. args: q (the question), a (the short answer), more (the longer text; cite sources as [1], [2] in search order), next (up to 3 follow-up questions)',
  params:{type:'object',properties:{q:{type:'string'},a:{type:'string'},more:{type:'string'},next:{type:'array',items:{type:'string'},maxItems:3}},required:['q','a']},
  act:(a,ctx)=>ansAct(a,ctx),
  ground:turn=>ansGround(turn),
  /* no chip or card of its own: what it shows lands on the web card's chip (alias, nsKindOf); memory only, so a restart starts empty */
  alias:'web',
  nd:()=>'Web answer'});
