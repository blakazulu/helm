/* ==================== Nova AI's surface: the talk's web sources, typed turns and quiet links ====================
   (plan docs/superpowers/plans/2026-12-10-nova-surface-slice-2.md, Task 3.) On the grounded rungs Google Search backs
   Nova AI's answers: Rust sends one 'grounding' event per frame's groundingMetadata, stamped with the reply's turn (the
   same number its 'tool' events carry, ctx.turn), and novaGrounding keeps them per turn in memory only (NG, the newest
   NG_TURNS turns): sources {title, uri, domain} merged across frames (a turn's metadata can come in two frames, before
   or after its show call), supports {text, src} whose src are indexes into the turn's merged list (each once), and the Google
   queries as plain text (searched). Every kind hears of a turn's new sources through its ground(turn) hook and reads
   them with nsSources(turn), a copy (a card shown in a later turn than its search: nsSourcesNear). via: which web path filled the turn, 'google' here or 'tavily' (Tavily's results
   through ngTake, part 7671; the answer card's line names it). Links: only http and https (URIs Rust already checked are checked again here),
   opened through nsOpenSource -> openLink(uri, true), so Rust logs no host. Typed turns: nsTypeToNova sends a line
   into the live talk (nova_text_turn) and nsTypeField runs a card's field around it: the text stays in the field until
   the page knows it went out (sent clears it; busy, none and the demo keep it and say why; queued keeps it marked
   sending until Rust's 'typed' event: sent clears it, dropped leaves it editable with its text). Typed words never count as a spoken
   approval (novaHeard is never called). Logs counts and fixed words only: never a question, answer, title, URI,
   domain, query or typed text. */
const NG_TURNS=8,NG_SRC=10,NG_SUP=40,NG_Q=5,NG_QLEN=100,NS_TYPE_MAX=2000;
const NG={turns:new Map()};
/* wait: typed lines Rust answered 'queued' for, oldest first ({el, text, onDone}); each 'typed' event resolves the
   oldest. early: {outcome, at} of 'typed' events that came before their line's 'queued' answer (the two travel
   apart), kept NT_EARLY_MS at most */
const NT={wait:[],early:[]};
const NG_URI=/^https?:\/\/\S+$/i,NG_DOMAIN=/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i,NG_REDIRECT='vertexaisearch.cloud.google.com';
/* a talk's start and end: its sources go, and a typed line still waiting gets its text back */
function ngReset(){
  NG.turns.clear();
  /* a search's card still waiting to open by itself goes with its talk (part 7671) */
  wsAutoOff();
  while(NT.wait.length)nsTypedDone('dropped',true);
  NT.early.length=0;
}
/* the name shown for a source: its URI's host without www., else (no URI, or Google's grounding redirect) the title
   when it looks like a domain, else '' */
function nsDomain(title,uri){
  let host='';
  if(uri){try{host=new URL(String(uri)).hostname.toLowerCase();}catch{host='';}}
  if(host&&host!==NG_REDIRECT)return host.replace(/^www\./,'');
  const t=String(title??'').trim();
  return NG_DOMAIN.test(t)?t.toLowerCase().replace(/^www\./,''):'';
}
/* a source's mark: the domain's first letter on its own color */
function nsFav(domain){
  const d=String(domain??''),i=document.createElement('i');
  i.className='ns-fv';i.setAttribute('aria-hidden','true');
  i.textContent=(d[0]||'?').toUpperCase();i.style.setProperty('--sc',hashColor(d||'?'));
  return i;
}
/* one 'grounding' event (Rust's NovaEvent::Grounding: {turn, chunks: [{title, uri}], supports: [{text, chunks}],
   queries}) merged into its turn. Support.chunks index the frame's chunks; the page keeps them as src, indexes into
   the turn's merged list */
function novaGrounding(m){
  if(!m||typeof m!=='object'||!Number.isInteger(m.turn)||!Array.isArray(m.chunks))return;
  const turn=m.turn;
  let e=NG.turns.get(turn);
  if(!e){
    e={src:[],sup:[],searched:[],via:'google'};NG.turns.set(turn,e);
    /* the oldest turn goes first */
    while(NG.turns.size>NG_TURNS)NG.turns.delete(Math.min(...NG.turns.keys()));
  }else if(!e.via)e.via='google';
  const map=m.chunks.map(c=>{
    if(!c||typeof c!=='object')return -1;
    const title=typeof c.title==='string'?c.title:'';
    const uri=typeof c.uri==='string'&&NG_URI.test(c.uri)?c.uri:'';
    if(!uri&&!title.trim())return -1;
    let i=uri?e.src.findIndex(s=>s.uri===uri):e.src.findIndex(s=>!s.uri&&s.title===title);
    if(i<0){
      if(e.src.length>=NG_SRC)return -1;
      e.src.push({title,uri,domain:nsDomain(title,uri)});i=e.src.length-1;
    }
    return i;
  });
  for(const s of Array.isArray(m.supports)?m.supports:[]){
    if(e.sup.length>=NG_SUP)break;
    if(!s||typeof s!=='object'||typeof s.text!=='string'||!Array.isArray(s.chunks))continue;
    const src=[...new Set(s.chunks.filter(Number.isInteger).map(k=>map[k]??-1).filter(k=>k>=0))];
    /* a frame sent twice adds nothing */
    if(!src.length||e.sup.some(x=>x.text===s.text&&x.src.join()===src.join()))continue;
    e.sup.push({text:s.text,src});
  }
  for(const q of Array.isArray(m.queries)?m.queries:[]){
    if(typeof q!=='string')continue;
    const t=q.slice(0,NG_QLEN);
    if(!t.trim()||e.searched.includes(t))continue;
    if(e.searched.length>=NG_Q)break;
    e.searched.push(t);
  }
  ngGround(turn);
  log.info('nova','grounding',{sources:e.src.length,supports:e.sup.length,queries:e.searched.length});
}
/* every kind hears of a turn's new sources (Google's grounding here, Tavily's results through ngTake, part 7671) */
function ngGround(turn){
  for(const k of Object.keys(NS_KINDS)){
    try{NS_KINDS[k].ground?.(turn);}catch(err){log.warn('nova','surface',{what:'ground failed',kind:nsKindLog(k),reason:err?.name??'error'});}
  }
}
/* a turn's sources as copies (a card keeps them after the talk ends); empty for null or a turn not kept */
function nsSources(turn){
  const e=turn==null?null:NG.turns.get(turn);
  if(!e)return{src:[],sup:[],searched:[]};
  const o={src:e.src.map(s=>({...s})),sup:e.sup.map(s=>({text:s.text,src:[...s.src]})),searched:[...e.searched]};
  if(e.via)o.via=e.via;
  return o;
}
/* the sources a card shown in turn takes: that turn's own, else those of the latest earlier turn of this talk that has
   any (NG holds only the live talk's turns). Nova AI often searches in one turn and shows the answer or the news turns
   later ("I don't see it. Show it to me."), and that card still lists what the search found */
function nsSourcesNear(turn){return nsSources(nsNearTurn(turn));}
/* the turn whose sources nsSourcesNear(turn) gives: turn itself, or the latest earlier one with sources (a kind's
   ground hook refreshes the cards that borrow from the turn that got new ones) */
function nsNearTurn(turn){
  if(turn==null||NG.turns.get(turn)?.src.length)return turn;
  let best=-1;
  for(const [k,e] of NG.turns)if(k<turn&&k>best&&e.src.length)best=k;
  return best<0?turn:best;
}
/* opens a source in the browser, quietly (Rust logs no host): http and https only */
function nsOpenSource(uri,kind){
  if(typeof uri!=='string'||!/^https?:\/\//i.test(uri))return false;
  openLink(uri,true);
  log.info('nova','surface',{what:'opened link',kind:nsKindLog(kind)});
  return true;
}

/* ---- typed turns into the live talk (nova_text_turn) ---- */
/* the toast for a line that did not go (or went missing after queued: dropped) */
function nsTypeSay(outcome){
  return outcome==='none'?'Nova AI is not in a talk. Click Nova AI, then ask again.':
    outcome==='busy'?"Nova AI can't take typed words right now. Try again in a moment.":
    outcome==='demo'?'In the demo Nova AI only plays her script. In the Nova app this goes to Nova AI.':
    outcome==='dropped'?'Nova AI did not get your typed words. Send them again.':'';
}
/* sends a typed line: sent (in the talk now), queued (the talk is connecting: Rust sends it after the setup and says
   so with a 'typed' event), busy (a sample holds the talk, a goodbye is under way, the text rung, no answer), none (no
   talk, or it ended while Rust answered), demo, empty. Sent and queued show it as the user's words (caption and What
   Nova AI did); busy, none and demo toast why. Never novaHeard: typed words are no spoken approval. el, onDone: the
   field it came from and its callback (nsTypeField); a queued line marks el sending until Rust's 'typed' event.
   ev: the key or click that sent it; a line that comes from Nova AI's own press or typing (NOVA.pressing, or an event
   the page made itself: not isTrusted) is never sent as the user's typed words: busy, nothing goes to Rust */
async function nsTypeToNova(text,el=null,onDone=null,ev=null){
  const t=[...String(text??'').trim()].slice(0,NS_TYPE_MAX).join(''),chars=[...t].length;
  let out,mine=false;
  if(!t)out='empty';
  else if(NOVA.pressing||(ev&&!ev.isTrusted)){out='busy';mine=true;}
  else if(!IN_TAURI)out='demo';
  else if(!NOVA.live)out='none';
  else{
    const id=NOVA.sess;
    try{out=await desktop.nova.novaTextTurn(t);}catch{out='busy';}
    if(!['sent','queued','busy','none'].includes(out))out='busy';
    /* the talk ended while Rust answered: a queued line went with it */
    if(out==='queued'&&(NOVA.sess!==id||!NOVA.live))out='none';
  }
  if((out==='sent'||out==='queued')&&NOVA.live){
    /* a typed turn answers a wake's wait for words too (the speak-up queue's hold, 7693) */
    NOVA.wakeWait=false;
    /* and never keeps an old spoken remember word (Nova AI's memory, part 7695) */
    memTyped();
    const turnEnd=!!(NOVA.saidDone&&NOVA.talks.said);
    ndHeard(t,true,turnEnd);
    if(turnEnd){novaTurn();NOVA.saidDone=false;}
    novaCaption(t,'You');
  }
  const say=nsTypeSay(out);if(say)toast(say,4000);
  log.info('nova','typed',mine?{outcome:out,chars,why:'not the user'}:{outcome:out,chars});
  if(out==='queued'){
    if(el){el.classList.add('sending');el.readOnly=true;el.setAttribute('aria-busy','true');}
    NT.wait.push({el,text:String(text??''),onDone});
    const e=nsTypedEarly();if(e)nsTypedDone(e);
  }
  return out;
}
/* A card's field (an input or textarea) sends its text to Nova AI; the text stays until the page knows it went out.
   Returns the outcome word of nsTypeToNova: sent, queued, busy, none, demo or empty; 'busy' at once, sending nothing,
   while this field's line is still with Rust (its answer, up to a second, or marked sending). The final state shows
   on the field itself: sent empties it (unless the user changed it meanwhile); busy, none, demo and empty leave it
   as it is (with the toast); queued marks it sending (class sending, readOnly, aria-busy) until Rust's 'typed'
   event: sent empties it, dropped makes it editable again with its text (put back only when the field was emptied
   meanwhile: any other value is the text itself or the user's own edit, which is never overwritten). o.onDone(word):
   called once with the final word, never with text: sent, dropped (a queued line that did not go, also at the
   talk's end), busy, none, demo or empty; so a card need not read classes. Keeping the same field element when the
   card rebuilds is the card's job: a field taken out of the page is settled all the same, unseen. o.ev: the key that
   sent it (nsTypeToNova's ev). */
async function nsTypeField(el,o={}){
  const done=typeof o.onDone==='function'?o.onDone:null;
  if(!el||el.classList.contains('sending')||el.dataset.typing){done?.('busy');return'busy';}
  const text=el.value;
  el.dataset.typing='1';
  let out;try{out=await nsTypeToNova(text,el,done,o.ev??null);}finally{delete el.dataset.typing;}
  if(out==='sent'&&el.value===text)el.value='';
  if(out!=='queued')done?.(out);
  return out;
}
/* the oldest 'typed' outcome that came before its line's queued answer, if it is fresh: typed events carry no id, so
   one older than NT_EARLY_MS belongs to no line still on its way and is dropped */
const NT_EARLY_MS=2000;
function nsTypedPrune(){const now=nsClock();while(NT.early.length&&now-NT.early[0].at>NT_EARLY_MS)NT.early.shift();}
function nsTypedEarly(){nsTypedPrune();return NT.early.shift()?.outcome??null;}
/* Rust's 'typed' event: the oldest queued line went (sent: its field empties) or is gone (dropped: the field is
   editable again and keeps its text, and the toast says so; quiet at a talk's end) */
function nsTypedDone(outcome,quiet){
  if(outcome!=='sent'&&outcome!=='dropped')outcome='dropped';
  const w=NT.wait.shift();
  /* no line waits yet: its 'queued' answer is still on the way (quiet: nothing to keep) */
  if(!w){if(!quiet){nsTypedPrune();NT.early.push({outcome,at:nsClock()});}return;}
  const {el,text,onDone}=w;
  if(el){
    el.classList.remove('sending');el.readOnly=false;el.removeAttribute('aria-busy');
    if(outcome==='sent'){if(el.value===text)el.value='';}
    else if(!el.value)el.value=text;
  }
  if(outcome==='dropped'&&!quiet)toast(nsTypeSay('dropped'),4000);
  log.info('nova','typed',{outcome,chars:[...text.trim()].length});
  try{onDone?.(outcome);}catch{}
}
