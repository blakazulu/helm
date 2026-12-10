/* ==================== terminal find and Send to Claude ==================== */
/* The search add-on is part of Helm (lib/xterm/addon-search.js) but loads on the first find, not at start: one shared
   promise, a <script> by relative path (the app's CSP allows Helm's own files), never from the network. */
let tfLibP=null;
function tfLib(){
  if(window.SearchAddon)return Promise.resolve();
  return tfLibP||(tfLibP=new Promise((ok,fail)=>{
    const s=document.createElement('script');s.src='lib/xterm/addon-search.js';
    s.onload=()=>window.SearchAddon?ok():(tfLibP=null,fail(new Error('search add-on missing')));
    s.onerror=()=>{tfLibP=null;fail(new Error('search add-on failed to load'));};
    document.head.appendChild(s);
  }));
}
