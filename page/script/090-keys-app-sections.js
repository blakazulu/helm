/* keys: app.sections
   Up and Down on a section of a list of sections (Settings, the Control center): the previous or next section,
   the focus goes with it; they wrap, and the sections the search dimmed are skipped. At once, no motion. */
function secKey(root,e,go){
  if((e.key!=='ArrowUp'&&e.key!=='ArrowDown')||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||e.isComposing)return false;
  const cur=e.target?.closest?.('.pf-nav .pf-it');if(!cur||!root.contains(cur))return false;
  const its=[...root.querySelectorAll('.pf-nav .pf-it')].filter(b=>b===cur||!b.classList.contains('dim')),i=its.indexOf(cur);
  e.preventDefault();e.stopPropagation();
  const n=its[(i+(e.key==='ArrowDown'?1:its.length-1))%its.length];
  if(n!==cur){go(n.dataset.sec);n.focus({preventScroll:true});}
  return true;
}
function prefsKey(e){
  if(PF.el&&PF.rec)return hkRecKey(e);
  if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.metaKey){
    const own='-=+0'.includes(e.key)&&e.key.length===1;
    const c=own?'':e.code==='Comma'?',':e.code==='Slash'?'/':(!e.code||e.code==='Unidentified')?e.key:'';
    if(c==='/'&&e.target?.closest?.('.xterm'))return false;
    if(c===','||c==='/'){e.preventDefault();e.stopPropagation();if(!e.repeat)HK_RUN[c==='/'?'app.shortcuts':'app.settings']();return true;}
  }
  if(!PF.el)return false;
  /* the question about Nova AI's changes holds the keys: Esc keeps editing, Tab stays in it */
  if(NOVA.ask&&e.key==='Escape'){e.preventDefault();e.stopPropagation();NOVA.ask.done('keep');return true;}
  /* the choice of a repo in Backup does too: Esc closes only that. A held Enter never clicks what the first one brought */
  if(AB.pop&&e.key==='Escape'){e.preventDefault();e.stopPropagation();abPopShut();return true;}
  if(e.key==='Enter'&&e.repeat&&e.target?.closest?.('[data-ab]')){e.preventDefault();return true;}
  if(!NOVA.ask&&!AB.pop&&secKey(PF.el,e,id=>pfShow(id,false)))return true;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();
    const a=document.activeElement;
    if(a?.matches?.('.prefs [data-navq],.prefs [data-keyq]')&&a.value){a.value='';a.dispatchEvent(new Event('input',{bubbles:true}));}
    else pfTryClose(true);
    return true;}
  if(e.key==='Tab'){
    /* Nova AI API's focused group title (novaApiGo) lets Tab go on from there; any other element out of the list (a button
       disabled while busy) wraps back into the sheet, so Tab never leaves it */
    const box=NOVA.ask?.sc||AB.pop||PF.el,a=document.activeElement,f=[...box.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')].filter(x=>x.getClientRects().length),i=f.indexOf(a);
    if((i<0&&!(box.contains(a)&&a.matches('[data-na]')))||(!e.shiftKey&&i===f.length-1)||(e.shiftKey&&i===0)){e.preventDefault();(e.shiftKey?f[f.length-1]:f[0])?.focus();}
    return true;}
  if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&(e.key==='='||e.key==='+'||e.key==='-'||e.key==='0'))return false;
  return true;
}

