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
const DECK_BUILD=true;
const SET_DEFAULT={ui:'system',code:'cascadia',size:16,tsize:16,history:2000,mode:'dark',look:'glass',term:'same',lite:false,flow:'smooth',detailedLogs:false,codexAuto:false,notify:true,notifyText:false,shiftSearch:false,claudeRow:true,agentHelp:true,agentWeb:true,agentFree:true,webIn:false,follow:true,nova:true,novaShow:true,novaCaps:true,novaChime:true,
  novaDone:'chime',novaDnd:false,novaQuiet:false,novaQFrom:'22:00',novaQTo:'07:00',deck:DECK_BUILD};
const HISTORY_OPTS=[1000,2000,5000,10000];
const FLOW_OPTS=[{id:'smooth',name:'Smooth (default)'},{id:'fps20',name:'20 frames a second'},{id:'fps10',name:'10 frames a second, lightest'}];
const SET=Object.assign({},SET_DEFAULT,store.get('canvas-terminal-settings')||{});
SET.deck=DECK_BUILD;
/* two text sizes: size is Nova's, tsize the terminals'. Saved before there were two: both are the one that was saved */
if(!Object.hasOwn(store.get('canvas-terminal-settings')||{},'tsize'))SET.tsize=SET.size;
/* the look: SET.mode light, dark or auto (Windows' own), SET.look glass or flat, SET.term same, light or dark. The page
   reads html's data-mode, data-look and data-term (012-look.css); lookLit(t) says it to what draws by itself */
const LOOK_OPTS={mode:[['light','Light'],['dark','Dark'],['auto','Match Windows']],look:[['glass','Glass'],['flat','Quiet and flat']],term:[['same','Same as Nova'],['light','Light'],['dark','Dark']]};
const LOOK={os:matchMedia('(prefers-color-scheme:light)').matches?'light':'dark',was:''};
const lookMode=()=>SET.mode==='auto'?LOOK.os:SET.mode==='light'?'light':'dark';
const lookTerm=()=>SET.term==='light'||SET.term==='dark'?SET.term:lookMode();
const lookLit=t=>(t&&(t.kind==='term'||t.kind==='agent')?lookTerm():lookMode())==='light';
const liteOn=()=>!!SET.lite||SET.look==='flat';
/* true when something changed; before the first paint, so Nova never starts in the other look */
function lookSet(){
  const d=document.documentElement,now=[lookMode(),SET.look==='flat'?'flat':'glass',lookTerm()];
  [d.dataset.mode,d.dataset.look,d.dataset.term]=now;d.classList.toggle('lite',liteOn());
  const k=now.join();if(k===LOOK.was)return false;LOOK.was=k;return true;}
lookSet();
/* Windows changed between light and dark (Match Windows) */
function lookOs(v){if(v!==LOOK.os){LOOK.os=v;if(SET.mode==='auto')applySettings(false);}}
matchMedia('(prefers-color-scheme:light)').addEventListener('change',e=>{if(!IN_TAURI)lookOs(e.matches?'light':'dark');});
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
  root.setProperty('--k',String(SET.size/13));root.setProperty('--ui',ui.css);root.setProperty('--tsize',SET.tsize+'px');sideSized();pfSync();tbIcon();
  views.forEach(v=>v.inspSync?.(false));
  if(lookSet())lookPaint();
  document.documentElement.dataset.flow=FLOW_OPTS.some(o=>o.id===SET.flow)?SET.flow:'smooth';
  if(DR?.on)drSize();
  novaApply();hubApply();hubLabel();deckApply();
  if(IN_TAURI)frameEffects();
  log.setDetailed(SET.detailedLogs);
  if(save)store.set('canvas-terminal-settings',SET);
  for(const t of tiles)if(t.term&&t.term.options.scrollback!==SET.history)t.term.options.scrollback=SET.history;
  loadFont(ui);await loadFont(code);if(id!==applyId)return;
  root.setProperty('--mono',code.css);
  for(const t of tiles)if(t.term){t.term.options.fontFamily=code.css;t.term.options.fontSize=SET.tsize;t.onFit();}
  requestAnimationFrame(clampAll);
}
/* k: 'size' (Nova's text) or 'tsize' (the terminals') */
function setSize(n,k='size'){SET[k]=clamp(11,Math.round(n),24);applySettings(true);}

