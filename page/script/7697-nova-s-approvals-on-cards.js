/* ==================== Nova AI's surface: approvals on cards (slice 5) ====================
   The plan and command cards (parts 7698 and 7699; plan docs/superpowers/plans/2026-12-11-nova-surface-slice-5.md,
   rulings P9 to P12, P17 and P18) approve only by the user: a click, Enter inside the card or the spoken phrase; never
   a typed turn, a cue or Nova AI's own call. This part holds what they share:
   - the typing guard (P18): one capture-phase keydown listener (nvTyped) stamps NV.typedAt when a trusted key types into
     a terminal, a text field or a contenteditable (one number, nothing else). A review card takes the focus when it
     opens (nvReviewOpen) only when NV_TYPE_GUARD passed since then and no question, Settings, menu or the tour is up;
     else its chip lands with the gold dot and a ping and the card waits for a click. So an Enter meant for a terminal
     never lands on a card that opened under it.
   - the user's context (P10): nvUserCtx(e) is the only way to a ctx with userOk, and only from a trusted event of the
     cards' own handlers (e.isTrusted on a real Event: a look-alike object or a dispatchEvent copy is not). novaApprove
     takes it once (part 660); novaToolCall never builds one, and nothing reads it from a tool's args.
   - the kind hooks the card's keydown (part 764, nova.approve and nova.cancel) reads: review() (waiting for approval
     or for a step's answer), approve(by), cancel(by) (false when it did nothing) and primary() (the button Enter
     presses).
   Nova AI never presses or types in the cards (NOVA_PRESS_NEVER '.ns-pl ...'), and nova_action never runs nova.approve or
   nova.cancel (NOVA_SKIP). Logs: the plan or command area word, op and by (click, key, voice) only. */
const NV={typedAt:-1e9,holdUntil:-1e9};
const NV_TYPE_GUARD=2000;
const NV_ONLY='<span class="ns-pl-only">Only you approve. Nova AI never does.</span>';
/* the key badge on a card's button (Enter, Esc) */
const nvKb=k=>`<kbd class="ns-kb">${esc(k)}</kbd>`;
const NV_TYPES='.xterm,input,textarea,[contenteditable]:not([contenteditable=false])';
/* a trusted key that types into a terminal or a text field (a modifier alone types nothing) */
function nvTyped(e){
  if(!e.isTrusted||/^(?:Shift|Control|Alt|Meta|AltGraph|CapsLock)$/.test(e.key))return;
  if(e.target?.closest?.(NV_TYPES))NV.typedAt=performance.now();
  /* a printable key that lands on a card (typing meant for somewhere else): its Enter does not approve for a moment */
  else if(e.key.length===1&&e.target?.closest?.('.ns-card'))nvHoldEnter();
}
/* Enter on a card approves nothing for ms (part 764 reads NV.holdUntil): after a stray printable key on the card, and
   when a plan step starts to ask right after an Enter approved the plan (a double Enter never runs that step) */
function nvHoldEnter(ms=600){NV.holdUntil=Math.max(NV.holdUntil,performance.now()+ms);}
addEventListener('keydown',nvTyped,true);
/* a ctx for novaRunTool from the user's own trusted event; null for anything else */
function nvUserCtx(e){
  if(!(e instanceof Event)||!e.isTrusted)return null;
  return{cancelled:false,t0:performance.now(),userOk:true};
}
/* opens a review card with the focus when the user is not typing elsewhere and nothing covers the board; else the
   chip lands unasked (the gold dot and a ping). Answers 'focused' or 'waits' */
function nvReviewOpen(kind){
  const def=NS_KINDS[kind];if(!def)return 'waits';
  /* not while the keys are in a terminal or a field, nor while a sheet, the search bar, a menu or the tour covers the board */
  const free=performance.now()-NV.typedAt>=NV_TYPE_GUARD&&!hkCovered()&&!SP.open&&!ONB&&!menu&&!document.activeElement?.closest?.(NV_TYPES);
  if(free&&def.review?.()){nsOpen(kind,{fresh:true,focus:true});return 'focused';}
  nsChip(kind,{asked:false,by:'nova'});
  return 'waits';
}
/* the approval's log line: fixed words only */
const NV_BY=new Set(['click','key','voice']);
function nvApproved(kind,by){
  log.info('nova',kind==='plan'?'plan':'command',{op:'approved',by:NV_BY.has(by)?by:'other'});
}
/* a click or Enter approved the card keyed key: the spoken approval waiting for it is done (P12) */
function nvDropApr(key){if(NAP.apr&&NAP.apr.key===key)NAP.apr=null;}
