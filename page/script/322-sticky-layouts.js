/* ==================== sticky layouts ====================
   Grid, side by side, stacked and focus stay on once picked (LAY, part 240): the windows are fitted again when the
   sidebar, Helm's window, or the set of windows changes, until the user moves or resizes one (layEnd). Cascade is laid
   out once. A refit is Helm's doing, so it never changes a window's own place (t.home). */
const LAY_KEY='canvas-terminal-sticky',LAY_MODES=['grid','cols','rows','focus'];
/* the windows a layout holds: not a watch card, not one pinned to a corner (nor, for now, a minimized one) */
const layHolds=t=>tiles.includes(t)&&!t.el.classList.contains('closing')&&t.kind!=='watch'&&!t.corner&&!t.tm;
const layIn=t=>layHolds(t)&&!t.mz;
function laySet(mode,ts){
  if(!LAY_MODES.includes(mode))return layEnd();
  LAY.mode=mode;LAY.order=[...ts,...tiles.filter(t=>!ts.includes(t))];store.set(LAY_KEY,mode);
}
function layEnd(){if(!LAY.mode)return;LAY.mode=null;LAY.order=[];store.set(LAY_KEY,null);teamStay();}
/* the board's width once the sidebar rests */
const layWide=()=>board.offsetWidth-(side.moving&&!side.dragging&&!NARROW.matches?SW.to-SW.x:0)-(side.br?BR.to-BRS.x:0);
/* fits the windows again. jump: true puts them there at once (the board's own size follows the mouse), a window puts
   only that one there; the others go by the layout's springs */
function layRefit(jump=false){
  if(!LAY.mode)return;
  LAY.order=LAY.order.filter(t=>tiles.includes(t)&&!t.el.classList.contains('closing'));
  for(const t of tiles)if(!LAY.order.includes(t)&&layHolds(t))LAY.order.push(t);
  if(!LAY.order.some(layHolds))return layEnd();
  arrange(LAY.mode,LAY.order,{refit:true,jump});
}
/* one refit a frame, however many windows came or went */
let layRaf=0;
function layRefitSoon(){if(LAY.mode&&!layRaf)layRaf=requestAnimationFrame(()=>{layRaf=0;layRefit();});}
/* the windows came back after a restart: the layout they were in is on again, in its order */
function layRestore(made,order){
  const mode=store.get(LAY_KEY);if(!LAY_MODES.includes(mode))return;
  const at=t=>{const o=order[made.indexOf(t)];return Number.isFinite(o)&&o>=0?o:1e6;};
  laySet(mode,made.filter(Boolean).sort((a,b)=>at(a)-at(b)));layRefitSoon();
}
