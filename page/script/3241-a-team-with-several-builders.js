/* ==================== a team with several builders: its messages ====================
   The orchestrator opens builders, a builder opens its reviewers, and a git reviewer solves clashes. Each may only talk to
   some of the others (the rules and the boxes are TMR's, part 323). Here their calls meet the windows: an agent waits inside
   a call (t.tmHold, part 136), so a message reaches it as that call's answer and nothing is typed. Who calls is known by the
   window's own key, never by what it says. Nothing of a message is logged.
   TT: {agents, asks, ...}, or null without such a team. An agent: {id, role, opener, t, step, box, out, waits, ...}; role
   is TMR's word, t its window. t.tmRole holds the other word of the same table (TMR.ROLES). */
let TT=null;
const ttOf=t=>TT?.agents.find(a=>a.t===t);
/* m: {kind, from, id?, text}; from is an agent's id, or '' for Helm. kind note wakes nobody */
function ttSend(to,m){TMR.send(TT,to,m);ttTake(to);}
/* all that waits for a, if its get_work does (any: a call whose answer failed); fresh: that call came just now */
function ttTake(a,fresh=false){
  const h=a.t?.tmHold;if(h?.tool!=='get_work'&&!h?.any)return false;
  const s=TMR.take(a,h.n,fresh);if(s===null)return false;tmSay(a.t,s);return true;}
const ttOpen=a=>TMR.open(TT,a);
/* an answer (TMR.answer, TMR.gone) on its way to the one who asked */
function ttReply(r){
  if(r.n!==null){if(r.to.t?.tmHold?.n===r.n){tmSay(r.to.t,r.say);return;}
    /* its window has no such call any more: into the box */
    TMR.off(TT,r.to,r.n);}
  ttTake(r.to);}
/* the program gave up on call n. That can be told after its next call came */
function ttOff(a,n){TMR.off(TT,a,n);ttTake(a,true);}
/* a was stopped or closed: nobody waits for its answers */
function ttGone(a){TMR.gone(TT,a).forEach(ttReply);}
/* a asks again what its waiting call asks: the program gave that one up, and says so later */
const ttAgain=(a,tool,x)=>tool==='ask_opener'&&TT.asks.some(q=>q.st==='open'&&q.from===a.id&&q.n===a.t.tmHold?.n&&q.text===String(x.question??'').trim());
/* the calls that are messages, and the end of work that is still open. false: the call is the engine's */
function ttTalk(a,tool,x){
  const t=a.t,n=t.tmHold.n,text=v=>String(v??'').trim(),bad=why=>tmSay(t,why,true);TMR.called(TT,a,n);
  if(tool==='get_work')ttTake(a,true);
  else if(tool==='ask_opener'){const r=TMR.ask(TT,a,n,text(x.question));if(!r.ok)bad(r.why);else if(r.say)tmSay(t,r.say);else ttTake(r.to);}
  else if(tool==='answer'){const r=TMR.answer(TT,a,text(x.id),text(x.text));if(r.ok){tmSay(t,'Your answer is on its way. Go on, or call get_work.');ttReply(r);}else bad(r.why);}
  else if(tool==='tell'){const r=TMR.tell(TT,a,text(x.agent),text(x.text));if(r.ok){tmSay(t,'It gets your note with its next call. Go on, or call get_work.');ttTake(r.to);}else bad(r.why);}
  else{const l=tool==='finish_work'||tool==='goal_met'?ttOpen(a):[];if(!l.length)return false;bad(TMR.still(l));}
  return true;}
/* every call of the team's agents (tmCall, part 136) */
function ttCall(a,tool,x){
  if(!ttTalk(a,tool,x))tmSay(a.t,'That cannot be done now. Call get_work.',true);}
