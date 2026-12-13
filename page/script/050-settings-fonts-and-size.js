/* ==================== settings: fonts and size ==================== */
const UI_FONTS=[
  {id:'system',name:'System',css:'-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif'},
  {id:'inter',name:'Inter',css:'"Inter",system-ui,sans-serif',gf:'Inter:wght@400;500;600;700'},
  {id:'geist',name:'Geist',css:'"Geist",system-ui,sans-serif',gf:'Geist:wght@400;500;600;700'},
  {id:'plex',name:'IBM Plex Sans',css:'"IBM Plex Sans",system-ui,sans-serif',gf:'IBM+Plex+Sans:wght@400;500;600;700'},
  {id:'nunito',name:'Nunito Sans',css:'"Nunito Sans",system-ui,sans-serif',gf:'Nunito+Sans:wght@400;500;600;700'}];
const CODE_FONTS=[
  {id:'cascadia',name:'Cascadia Code',css:'"Cascadia Code","Cascadia Mono","SF Mono",Menlo,Consolas,monospace'},
  {id:'consolas',name:'Consolas',css:'Consolas,"Cascadia Mono",monospace'},
  {id:'jetbrains',name:'JetBrains Mono',css:'"JetBrains Mono",monospace',gf:'JetBrains+Mono:wght@400;700'},
  {id:'fira',name:'Fira Code',css:'"Fira Code",monospace',gf:'Fira+Code:wght@400;700'},
  {id:'source',name:'Source Code Pro',css:'"Source Code Pro",monospace',gf:'Source+Code+Pro:wght@400;700'},
  {id:'plexmono',name:'IBM Plex Mono',css:'"IBM Plex Mono",monospace',gf:'IBM+Plex+Mono:wght@400;700'},
  {id:'geistmono',name:'Geist Mono',css:'"Geist Mono",monospace',gf:'Geist+Mono:wght@400;700'}];
/* the Fleet Deck sidebar is a build flag, not a choice: a saved value never wins over the build's (Q15) */
const DECK_BUILD=false;
const SET_DEFAULT={ui:'system',code:'cascadia',size:16,history:2000,lite:false,flow:'smooth',detailedLogs:false,notify:true,notifyText:false,shiftSearch:false,claudeRow:true,follow:true,nova:true,novaShow:true,novaCaps:true,novaChime:true,
  novaDone:'chime',novaDnd:false,novaQuiet:false,novaQFrom:'22:00',novaQTo:'07:00',deck:DECK_BUILD};
const HISTORY_OPTS=[1000,2000,5000,10000];
const FLOW_OPTS=[{id:'smooth',name:'Smooth (default)'},{id:'fps20',name:'20 frames a second'},{id:'fps10',name:'10 frames a second, lightest'}];
const SET=Object.assign({},SET_DEFAULT,store.get('canvas-terminal-settings')||{});
SET.deck=DECK_BUILD;
const uiFont=()=>UI_FONTS.find(f=>f.id===SET.ui)||UI_FONTS[0];
const codeFont=()=>CODE_FONTS.find(f=>f.id===SET.code)||CODE_FONTS[0];
const fontLinks=new Map();
function loadFont(f){
  if(!f.gf)return Promise.resolve();
  if(!fontLinks.has(f.gf))fontLinks.set(f.gf,new Promise(res=>{const l=document.createElement('link');l.rel='stylesheet';l.href='https://fonts.googleapis.com/css2?family='+f.gf+'&display=swap';l.onload=l.onerror=()=>res();(document.head||document.body).appendChild(l);}));
  return fontLinks.get(f.gf).then(()=>document.fonts.load('16px '+f.css.split(',')[0]).catch(()=>{}));
}
let applyId=0;
async function applySettings(save){
  const id=++applyId,ui=uiFont(),code=codeFont(),root=document.documentElement.style;
  root.setProperty('--k',String(SET.size/13));root.setProperty('--ui',ui.css);sideSized();pfSync();tbIcon();
  views.forEach(v=>v.inspSync?.(false));
  document.documentElement.classList.toggle('lite',!!SET.lite);
  document.documentElement.dataset.flow=FLOW_OPTS.some(o=>o.id===SET.flow)?SET.flow:'smooth';
  if(DR?.on)drSize();
  novaApply();hubApply();hubLabel();deckApply();
  if(IN_TAURI)frameEffects();
  log.setDetailed(SET.detailedLogs);
  if(save)store.set('canvas-terminal-settings',SET);
  for(const t of tiles)if(t.term&&t.term.options.scrollback!==SET.history)t.term.options.scrollback=SET.history;
  loadFont(ui);await loadFont(code);if(id!==applyId)return;
  root.setProperty('--mono',code.css);
  for(const t of tiles)if(t.term){t.term.options.fontFamily=code.css;t.term.options.fontSize=SET.size;t.onFit();}
  requestAnimationFrame(clampAll);
}
function setSize(n){SET.size=clamp(11,Math.round(n),24);applySettings(true);}

