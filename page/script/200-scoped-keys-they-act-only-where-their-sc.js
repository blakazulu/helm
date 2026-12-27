/* ---- scoped keys: they act only where their scope has the keys, never inside a terminal ----
   fvKey: Alt+1, Alt+2, Alt+3 (Preview, Edit, Diff), Ctrl+Enter (pin a peek) and Ctrl+O (open in its app) go to the
   file view the keys are in: the focus is inside a file view; else the peek while it is open (it covers the board, so
   the focus may still be on what opened it: a sidebar row, the Changes popover, a picture in a Claude window's strip),
   unless a text field outside it has the keys; else a file window that has the focus itself (the window keys give it
   that: Ctrl+Tab, Ctrl+Shift+1 to 9); else, with the focus nowhere, the front window when it is a file window.
   A terminal keeps all of them (Alt+1 is readline's), and none of them acts while Settings, the Control center, the
   Ship sheet, What's new or a question covers the page. Keys go by their position. */
const hkCovered=()=>!!(dialogOpen||PF.el||CC.el||SH.el||WN.el);
const HK_FIELD='input,textarea,select,[contenteditable]:not([contenteditable=false])';
function fvTarget(e){
  const a=e.target;if(a?.closest?.('.xterm')||hkCovered())return null;
  for(const x of views)if(a&&x.el.contains(a))return x;
  if(peek){if(a?.matches?.(HK_FIELD)&&!a.closest('.peek'))return null;return peek.v;}
  const tl=a?.closest?.('section.tile');
  if(tl){const t=tiles.find(x=>x.el===tl);return t?.kind==='file'&&hkLive(t)&&t.view?t.view:null;}
  if((!a||a===document.body)&&front?.kind==='file'&&hkLive(front)&&!front.mz&&!front.el.classList.contains('min')&&front.view)return front.view;
  return null;
}
/* the video or audio player of a file view v (fvTarget's, or Nova AI's novaFV: the open peek, else the front file
   window): {v, p} with p its mediaViewer view (p.p the player), or null when v shows no video or audio (yet) */
function fvMedia(v){const p=v?.pv;return p&&(p.type==='video'||p.type==='audio')&&p.p?{v,p}:null;}
/* keys: file.view file.wrap file.pin file.app */
function fvKey(e){
  if(e.metaKey||e.isComposing||e.shiftKey||(!e.ctrlKey&&!e.altKey))return false;
  const c=hkOfEvent(e),m=/^Alt\+Digit([123])$/.exec(c);
  if(!m&&c!=='Ctrl+Enter'&&c!=='Ctrl+KeyO'&&c!=='Alt+KeyZ')return false;
  const v=fvTarget(e);if(!v)return false;
  /* Alt+Z: word wrap, where the editor shows (any other view keeps the key) */
  if(c==='Alt+KeyZ'){if(v.tab!=='Edit'||!v.el.querySelector('.ed'))return false;
    e.preventDefault();e.stopPropagation();if(!e.repeat)v.wrapKey();return true;}
  if(m){
    e.preventDefault();e.stopPropagation();
    const n=['Preview','Edit','Diff'][+m[1]-1];if(e.repeat||!v.tabs?.().includes(n))return true;
    v.show(n);(v.el.querySelector('textarea')||v.el).focus({preventScroll:true});return true;}
  if(c==='Ctrl+Enter'){
    const b=peek&&peek.v===v?v.el.querySelector('.fv-pin'):null;if(!b)return false;
    e.preventDefault();e.stopPropagation();if(!e.repeat)b.click();return true;}
  if(!REAL)return false;
  e.preventDefault();e.stopPropagation();if(!e.repeat)v.openApp();return true;
}
