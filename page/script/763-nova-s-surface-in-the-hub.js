/* ==================== Nova's surface in the hub (round 73 C) ====================
   Docked (hubOn), the dock of chips (NS.el) is a flex child of the hub's right wing (HUB.wingR): one slim row in the
   user's order (NS.S.order) with the "N hidden" tray at its end, no grip, no tab, no snap outline. The edge it sits at
   is 'hub' (nsEdge), its cards open above it (side 'above'): a card nobody pinned, moved or keeps live opens straight
   above its chip, its bottom NS_HUB_UP px over the dock's top, and closes the other such card (the user's answer to
   question 9). Hiding the chips collapses the right wing with the FLIP glide and leaves no tab; Ctrl+Shift+, (or
   Nova's menu) brings them back. NS.S.edge stays the floating mode's: floating, the dock goes back to its saved edge
   with its tab and snap outline as before. */
const NS_HUB_UP=38;
/* hubApply (315) runs before NS exists: it moves the chips only once this part has run */
HUB.ns=true;
const nsInHub=()=>!!NS.el&&SET.nova!==false&&hubOn()&&!!HUB.wingR;
/* the edge the dock sits at now: 'hub' while it is in the hub, else the saved one */
const nsEdge=()=>nsInHub()?'hub':NS.S.edge;
/* moves the dock into the right wing or back to the surface; from hubApply, nsMount and nsApply */
function nsHubSync(){
  if(!NS.el)return;
  const inHub=nsInHub(),d=NS.el;
  if(inHub&&d.parentNode!==HUB.wingR){
    NS.dockAnim?.cancel();NS.dockAnim=null;
    HUB.wingR.appendChild(d);d.classList.add('in-hub');d.style.left=d.style.top='';
    log.info('hub','chips in');
  }else if(!inHub&&d.parentNode===HUB.wingR){
    surface.insertBefore(d,NS.tab);d.classList.remove('in-hub');
    log.info('hub','chips out');
  }else if(!inHub)return;
  for(const c of NS.chips.values())c.btn.classList.toggle('sm',inHub);
  NS.tray.classList.toggle('sm',inHub);
  HUB.wingR.classList.toggle('gone',inHub&&NS.S.hidden);HUB.el.classList.toggle('r-gone',inHub&&NS.S.hidden);
  d.classList.toggle('gone',!inHub&&NS.S.hidden);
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
   the new one (the FLIP glide; the columns held at their new widths meanwhile, so the bar's wing and the hub slide with
   the glass and nothing jumps); showing fades the chips back in with the same spring */
function nsHubHide(on){
  if(on)for(const c of nsOpenCards())if(!nsPinned(c.kind))nsFold(c.kind);
  const el=HUB.el,w0=el.getBoundingClientRect().width;
  HUB.wingR.classList.toggle('gone',on);el.classList.toggle('r-gone',on);NS.el.classList.remove('gone');
  nsPlaceDock();nsLayout();hubFit();nsPlaceTab();
  const w1=el.getBoundingClientRect().width;
  if(RM.matches||Math.abs(w0-w1)<.5)return;
  const o={duration:NS_SP.dur,easing:NS_SP.easing};
  HUB.flip?.cancel();el.style.gridTemplateColumns=getComputedStyle(el).gridTemplateColumns;el.style.justifyContent='start';
  const a=HUB.flip=el.animate([{width:w0+'px',boxSizing:'border-box'},{width:w1+'px',boxSizing:'border-box'}],o);
  a.onfinish=a.oncancel=()=>{if(HUB.flip!==a)return;HUB.flip=null;el.style.gridTemplateColumns=el.style.justifyContent='';};
  if(!on)NS.el.animate([{opacity:0,transform:'scale(.8)'},{opacity:1,transform:'none'}],o);
}
