/* ==================== Drift has the keys ====================
   While a race is up (DR.up, part 770) every key is the race's: this part comes before every other key listener of the
   page, so a key pressed in the race reaches no terminal, no field under it and no other shortcut (two quick taps on
   Shift are two boosts, not the search). Three shortcuts go on as ever: Drift's own, Talk to Nova AI and full screen, and
   Windows' Alt+F4. What the game did not use keeps its default without Ctrl, Alt or the Windows key, so Enter and Space
   work on the buttons of its cards. Tab never leaves the race: the game moves it round those buttons. A sheet that was
   opened from the top bar lies over the race (drUnderSheet) and has the keys then, and a menu has the ones that work it.
   A key that is still held when the race goes away (W, or the Enter that pressed Leave) stays the race's until it is let
   go: its repeats would go into the terminal that gets the keys back.
   When a race goes on hold (DR.calm, drHold), or goes away without the user (drStop), the fingers still steer and fire: for a
   moment no plain key does anything, whatever has the focus then: a terminal where an agent asks, a question, a card of
   Nova AI's, the search. Shift alone is plain;
   a key that went down in that time stays swallowed until it is let go. Only the user's own keys: an Enter that Nova AI
   sends to a field (seeType, 690) goes through, and leaves alone what is held. */
const DR_HELD=new Set();
/* a question, Settings, the Control center, Ship, What's new, the Captain's log, the tour or the setup wizard is open */
const drUnderSheet=()=>hkCovered()||CAPX.on||!!(ONB||NWZ.el);
/* the keys of a menu that was opened from the top bar over a race */
const DR_MENU=new Set(['Escape','Enter',' ','Tab','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
const drMenu=e=>!!menu&&!menu.inert&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&DR_MENU.has(e.key);
/* three shortcuts that a race never takes */
const drPass=c=>c===hkGet('app.drift')||c===hkGet('nova.talk')||c==='F11'||c==='Alt+F4';
/* keys: app.drift nova.talk app.fullscreen */
function drGate(e){
  const k=e.code||e.key;
  if(!DR?.up||drUnderSheet()||drMenu(e)){
    if(!e.isTrusted)return;
    /* pressed anew: its release was missed */
    if(e.type==='keydown'&&!e.repeat)DR_HELD.delete(k);
    if(!DR_HELD.has(k)){
      if(e.type!=='keydown'||!(performance.now()<DR?.calm)||e.ctrlKey||e.altKey||e.metaKey||drPass(hkOfEvent(e)))return;
      DR_HELD.add(k);}
    if(e.type==='keyup')DR_HELD.delete(k);
    e.preventDefault();e.stopImmediatePropagation();return;
  }
  if(e.type==='keydown')DR_HELD.add(k);else if(e.type==='keyup')DR_HELD.delete(k);
  if(drPass(hkOfEvent(e)))return;
  /* a keypress only follows a keydown that the race has seen already */
  if(e.type!=='keypress')DR.race?.key(e);
  e.stopImmediatePropagation();
  if(e.ctrlKey||e.altKey||e.metaKey||/^(F\d+|Tab)$/.test(e.code||e.key))e.preventDefault();
}
for(const k of['keydown','keyup','keypress'])window.addEventListener(k,drGate,{capture:true});
/* a key let go in another program is never heard of here */
window.addEventListener('blur',()=>DR_HELD.clear());

