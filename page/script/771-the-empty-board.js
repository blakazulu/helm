/* The empty board: when no window is open (and no race is up) a quiet note says so and points at Drift, or back to the race on hold. Painted from
   renderStrip, which runs on every window change; one element, text only, never per frame. The strip (and its Drift
   button) is hidden while nothing is open, so the note names the key. */
var EB={el:null,sig:''};
function ebPaint(){
  if(!EB)return; /* renderStrip can run before this part's var is set */
  const empty=!tiles.length&&!DR?.up;
  if(!empty){if(EB.el)EB.el.hidden=true;return;}
  if(!EB.el){EB.el=document.createElement('div');EB.el.className='board-empty';EB.el.setAttribute('aria-hidden','true');$('#surface').appendChild(EB.el);}
  const cap=id=>{const k=hkKeysOf(id);return k.length?k.join('+'):'';};
  const nw=cap('win.new'),dr=cap('app.drift'),
    held=!!DR?.on,sig=nw+'|'+dr+'|'+held;
  if(sig!==EB.sig){EB.sig=sig;
    EB.el.innerHTML='<b>Nothing is open</b>'+(nw?`<span>${esc(nw)} opens a terminal, or right-click the board</span>`:'<span>Right-click the board to open a terminal</span>')
      +(dr?`<span class="dr">${held?`${esc(dr)} goes back to the race`:`Bored? ${esc(dr)} starts Drift, a 3D boat race`}</span>`:'');}
  EB.el.hidden=false;
}
/* Nova can start with nothing open: renderStrip already ran before this part, so paint the empty board and bar once more */
setTimeout(()=>{ebPaint();renderStrip();},0);
