/* ==================== sticky layouts ====================
   Grid, side by side, stacked and focus stay on once picked (LAY, part 240): the windows are fitted again when the
   sidebar, Nova's window, or the set of windows changes. The user may adjust it (part 3221): windows swapped, the
   lines between them dragged, one moved or sized by hand (t.float), whose spot stays empty until it is put back. Cascade is laid out once. A refit is Nova's doing, so it never changes a window's own place (t.home). */
const LAY_KEY='canvas-terminal-sticky',LAY_TREE_KEY='canvas-terminal-sticky-tree',LAY_MODES=['grid','cols','rows','focus'];
/* every window of the board, with a team's group as one of them (TMG, part 324) */
const layTiles=()=>teamOn()?.el&&TMG.w?[...tiles,TMG]:tiles;
/* the windows a layout holds: not a watch card, not one pinned to a corner. laySlot: has a spot now (a minimized one
   does not, unless the user had moved it: that spot stays empty). layIn: and is in it, not moved out by the user */
const layHolds=t=>layTiles().includes(t)&&!t.el.classList.contains('closing')&&t.kind!=='watch'&&!t.corner&&!t.tm;
const laySlot=t=>layHolds(t)&&(!t.mz||!!t.float);
const layIn=t=>layHolds(t)&&!t.mz&&!t.float;
function laySet(mode,ts){
  if(!LAY_MODES.includes(mode))return layEnd();
  LAY.mode=mode;LAY.order=[...ts,...layTiles().filter(t=>!ts.includes(t))];LAY.tree=null;store.set(LAY_KEY,mode);store.set(LAY_TREE_KEY,null);
}
function layEnd(){
  if(!LAY.mode)return;LAY.mode=null;LAY.order=[];LAY.tree=LAY.now=null;store.set(LAY_KEY,null);store.set(LAY_TREE_KEY,null);
  for(const t of layTiles())t.float=false;layLines();
}
/* the board's width once the sidebar rests */
const layWide=()=>board.offsetWidth-(side.moving&&!side.dragging&&!NARROW.matches?SW.to-SW.x:0)-(side.br?BR.to-BRS.x:0);
/* fits the windows again. jump: true puts them there at once (the board's own size follows the mouse), a window puts
   only that one there; the others go by the layout's springs */
function layRefit(jump=false){
  if(!LAY.mode)return;
  LAY.order=LAY.order.filter(t=>layTiles().includes(t)&&!t.el.classList.contains('closing'));
  for(const t of layTiles())if(!LAY.order.includes(t)&&layHolds(t))LAY.order.push(t);
  if(!LAY.order.some(layHolds))return layEnd();
  arrange(LAY.mode,LAY.order,{refit:true,jump});layLines();
}
/* the even places of a layout. A team has the larger part: a column of its own at the left, or the top row (teamBeside) */
function layEven(mode,ids,area,g){
  const rest=ids.filter(x=>x!==TMG.wid);if(mode==='focus'||rest.length===ids.length||!rest.length)return LT.build(mode,ids,area,g);
  const s=1-layTeamPart(mode,rest.length),part=mode==='rows'?{...area,h:area.h*s}:{...area,w:area.w*s};
  return teamBeside(mode,LT.build(mode,rest,part,g),rest.length);}
const layTeamPart=(mode,n)=>mode==='rows'?Math.max(.5,1/(n+1)):.58;
const teamBeside=(mode,rest,n)=>{const s=layTeamPart(mode,n);return{d:mode==='rows'?'v':'h',k:[{id:TMG.wid},rest],s:[s,1-s]};};
/* the user's places, fitted to the windows there are now: a closed one's room goes to its neighbour, a new one shares the
   smaller places (LT.add), a minimized one keeps its place for later. One window left: even again */
function layFit(ts,area,g){
  const held=new Set(LAY.order.filter(layHolds).map(t=>t.wid)),here=new Set(ts.map(t=>t.wid));
  let tree=LT.prune(LAY.tree,id=>held.has(id));
  const have=new Set(LT.ids(tree));
  for(const t of ts)if(!have.has(t.wid)){tree=t===TMG&&tree?teamBeside(LAY.mode,tree,have.size):LT.add(tree,t.wid,LT.rects(tree,area,id=>here.has(id)&&have.has(id),g).slots,g);have.add(t.wid);}
  return LAY.tree=LT.ids(tree).length>1?tree:null;
}
/* one refit a frame, however many windows came or went */
let layRaf=0;
function layRefitSoon(){if(LAY.mode&&!layRaf)layRaf=requestAnimationFrame(()=>{layRaf=0;layRefit();});}
/* the windows came back after a restart: the layout they were in is on again, in its order */
function layRestore(made,order){
  const mode=store.get(LAY_KEY);if(!LAY_MODES.includes(mode))return;
  const at=t=>{const o=order[made.indexOf(t)];return Number.isFinite(o)&&o>=0?o:1e6;};
  const kept=store.get(LAY_TREE_KEY);
  laySet(mode,made.filter(Boolean).sort((a,b)=>at(a)-at(b)));
  if(kept&&LT.ok(kept))LAY.tree=LT.map(kept,i=>made[i]?.wid);
  layRefitSoon();
}
