/* ---- media keys while a video is in front: Space, K, comma, period, L and M reach the video or audio preview that is
   in front even when the focus is on the page, or on its window's title bar. In front = the open peek, else the
   topmost file window, and only while it is really seen (not minimized or folded, its center on the page and not
   covered by another window). Never from a terminal, a field, a button, the sidebar tree, a menu or the search bar,
   and never while a sheet or question covers the page. Arrow keys stay inside the view. Its own bubble-phase
   listener: the document's key chain is a capture-phase one, so this runs after the target's own handlers. */
function mediaShown(v){
  if(!fvMedia(v))return false;
  const pk=peek&&peek.v===v,t=pk?null:tiles.find(x=>x.view===v),frame=pk?peek.card:t?.el;
  if(!frame||(t&&(!hkLive(t)||away(t))))return false;
  const r=(v.pv.el||v.el).getBoundingClientRect();if(r.width<1||r.height<1)return false;
  const cx=r.left+r.width/2,cy=r.top+r.height/2;
  if(cx<0||cy<0||cx>=innerWidth||cy>=innerHeight)return false;
  const at=document.elementFromPoint(cx,cy);return !!at&&frame.contains(at);
}
function mediaFront(e){
  const a=e.target,body=!a||a===document.body;
  if(peek)return fvMedia(peek.v)&&mediaShown(peek.v)?peek.v:null;
  const v=fvTarget(e);if(v&&mediaShown(v))return v;
  if(!body)return null;
  const fs=tiles.filter(t=>t.kind==='file'&&t.view&&hkLive(t)&&!away(t)).sort((x,y)=>(+y.el.style.zIndex||0)-(+x.el.style.zIndex||0));
  for(const t of fs)if(mediaShown(t.view))return t.view;
  return null;
}
/* keys: file.play file.frame file.loop file.mute */
function mediaKey(e){
  if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.defaultPrevented||hkCovered()||dialogOpen||menu)return false;
  const k=e.key;if(!(k===' '||k==='k'||k==='K'||k===','||k==='.'||k==='l'||k==='L'||k==='m'||k==='M'))return false;
  if(e.repeat&&k!==','&&k!=='.')return false;
  const a=e.target;
  if(a?.closest?.('.xterm,#tree,#deck-list,.menu,.spot,button,a,[role=button],[role=slider],[role=menu]')||a?.matches?.(HK_FIELD))return false;
  const v=mediaFront(e);if(!v)return false;
  if(a&&a!==document.body){const fr=peek&&peek.v===v?peek.card:tiles.find(x=>x.view===v)?.el;if(!v.el.contains(a)&&!fr?.contains(a))return false;}
  if(!v.pv.key(e))return false;
  e.preventDefault();return true;
}
document.addEventListener('keydown',e=>{if(!e.defaultPrevented)mediaKey(e);});
/* keys: prev.reload prev.nav
   F5 reloads the page of the preview window, Alt+Left and Alt+Right go back and forward in it: only while that
   window has the keys (the focus is in it, or nothing has it and it is in front). They press its own buttons.
   Helm's page itself never reloads (guardPage keeps F5's default blocked everywhere). */
function pvwKey(e){
  if(e.metaKey||e.isComposing||e.ctrlKey||e.shiftKey)return false;
  const c=hkOfEvent(e);if(c!=='F5'&&c!=='Alt+ArrowLeft'&&c!=='Alt+ArrowRight')return false;
  const a=e.target;if(a?.closest?.('.xterm')||hkCovered())return false;
  const el=a?.closest?.('section.tile'),t=el?tiles.find(x=>x.el===el):(!a||a===document.body)?front:null;
  if(!t||t.kind!=='preview'||!hkLive(t)||!t.pv)return false;
  e.preventDefault();e.stopPropagation();if(e.repeat)return true;
  const b=t.body.querySelector(c==='F5'?'[data-wv=reload]':c==='Alt+ArrowLeft'?'[data-wv=back]':'[data-wv=fwd]');
  if(b&&!b.disabled)b.click();return true;
}
/* keys: agent.tabs
   Left and Right on a tab of the cockpit: the previous or next tab (they wrap), the focus goes with it. At once, no motion. */
function tabsKey(e){
  if((e.key!=='ArrowLeft'&&e.key!=='ArrowRight')||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||e.isComposing)return false;
  const cur=e.target?.closest?.('.ck-tabs button');if(!cur)return false;
  const its=[...cur.parentElement.querySelectorAll('button')].filter(b=>b.getClientRects().length),i=its.indexOf(cur);if(i<0)return false;
  e.preventDefault();e.stopPropagation();
  const n=its[(i+(e.key==='ArrowRight'?1:its.length-1))%its.length];
  if(n!==cur){ckTab(n.dataset.v);for(const p of document.querySelectorAll('.ck-pane.in'))p.classList.remove('in');n.focus({preventScroll:true});}
  return true;
}

