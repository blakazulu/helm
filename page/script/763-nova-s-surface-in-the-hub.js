/* ==================== Nova AI's surface in the hub (round 73 C) ====================
   The dock of chips (NS.el) is a flex child of the hub's right wing (HUB.wingR) whenever Nova AI is on (the bar never
   floats, the user, 2026-12-14): one slim row in the user's order (NS.S.order) with the "N hidden" tray at its end. Its
   cards open above it (side 'above'): a card nobody pinned, moved or keeps live opens straight above its chip, its
   bottom NS_HUB_UP px over the dock's top, and closes the other such card (the user's answer to question 9), at every
   Dock place (left, center, right: it reads the chip where it is). Hiding the chips collapses the right wing with the
   FLIP glide and leaves no tab; Ctrl+Shift+, (or Nova AI's menu) brings them back. With Nova AI off the dock waits in the
   surface out of view (ns-off). */
const NS_HUB_UP=38;
/* hubApply (315) runs before NS exists: it moves the chips only once this part has run */
HUB.ns=true;
const nsInHub=()=>!!NS.el&&SET.nova!==false&&hubOn()&&!!HUB.wingR;
/* moves the dock into the right wing or back to the surface; from hubApply, nsMount and nsApply */
function nsHubSync(){
  if(!NS.el)return;
  const inHub=nsInHub(),d=NS.el;
  if(inHub&&d.parentNode!==HUB.wingR){
    HUB.wingR.appendChild(d);d.classList.add('in-hub');d.style.left=d.style.top='';
    log.info('hub','chips in');
  }else if(!inHub&&d.parentNode===HUB.wingR){
    surface.append(d);d.classList.remove('in-hub');
    log.info('hub','chips out');
  }else if(!inHub)return;
  for(const c of NS.chips.values())c.btn.classList.toggle('sm',inHub);
  NS.tray.classList.toggle('sm',inHub);
  HUB.wingR.classList.toggle('gone',inHub&&NS.S.hidden);HUB.el.classList.toggle('r-gone',inHub&&NS.S.hidden);
  nsPlaceDock();nsLayout();hubFitSoon();
}
/* a card's place straight above its chip, in board px: centered on the chip, its bottom NS_HUB_UP px over the dock's
   top, kept 8 px inside the board */
function nsAboveChip(card,chip){
  const r=hubRect(),b=board.getBoundingClientRect(),c=chip.getBoundingClientRect(),W=board.clientWidth;
  const top=(r?r.t:board.clientHeight)-NS_HUB_UP-card.offsetHeight;
  return{l:clamp(8,c.left-b.left+c.width/2-card.offsetWidth/2,Math.max(8,W-8-card.offsetWidth)),t:Math.max(8,top)};
}
/* a card that opens above its chip and gives way to the next such card: not pinned, not moved, not live */
const nsLoose=k=>!nsPinned(k)&&!NS.S.geo[k]&&!nsLive(k);
/* the hub's hide and show: the right wing collapses, no tab, no hint. The dock's glass glides from its old width to
   the new one (the FLIP glide; the columns go along from their old widths, so the bar's wing and the hub slide with
   the glass and nothing jumps); showing fades the chips back in with the same spring */
function nsHubHide(on){
  if(on)for(const c of nsOpenCards())if(!nsPinned(c.kind))nsFold(c.kind);
  const el=HUB.el,w0=el.getBoundingClientRect().width,cx0=HUB.cx,g0=getComputedStyle(el).gridTemplateColumns;
  HUB.wingR.classList.toggle('gone',on);el.classList.toggle('r-gone',on);NS.el.classList.remove('gone');
  nsPlaceDock();nsLayout();hubFit();
  const w1=el.getBoundingClientRect().width,cx1=HUB.cx;
  if(RM.matches||Math.abs(w0-w1)<.5)return;
  const o={duration:NS_SP.dur,easing:NS_SP.easing};
  HUB.flip?.cancel();const g1=el.style.gridTemplateColumns=getComputedStyle(el).gridTemplateColumns;el.style.justifyContent='start';
  /* Dock: Center kept inside the board (hubCenter) moves its middle with its width: the glide carries it from the old
     middle to the new one, so the hub does not jump at the start */
  const mid=HUB.pos!=='l'&&HUB.pos!=='r'&&cx0&&cx1&&cx0!==cx1;
  const a=HUB.flip=el.animate([{width:w0+'px',gridTemplateColumns:g0,boxSizing:'border-box',...(mid?{left:cx0}:{})},{width:w1+'px',gridTemplateColumns:g1,boxSizing:'border-box',...(mid?{left:cx1}:{})}],o);
  a.onfinish=a.oncancel=()=>{if(HUB.flip!==a)return;HUB.flip=null;el.style.gridTemplateColumns=el.style.justifyContent='';};
  if(!on)NS.el.animate([{opacity:0,transform:'scale(.8)'},{opacity:1,transform:'none'}],o);
}
