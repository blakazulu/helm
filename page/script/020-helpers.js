/* ==================== helpers ==================== */
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PALETTE=['#0A84FF','#BF5AF2','#FF375F','#30D158','#FF9F0A','#64D2FF','#5E5CE6','#66D4CF','#FFD60A'];
const EXT_C={ts:'#64D2FF',tsx:'#66D4CF',js:'#FFD60A',jsx:'#FFD60A',mjs:'#FFD60A',cjs:'#FFD60A',json:'#FF9F0A',md:'#30D158',css:'#FF375F',scss:'#FF375F',html:'#FF9F0A',py:'#5E5CE6',ps1:'#0A84FF',sh:'#30D158',bat:'#30D158',cmd:'#30D158',exe:'#FF453A',png:'#BF5AF2',jpg:'#BF5AF2',jpeg:'#BF5AF2',gif:'#BF5AF2',svg:'#BF5AF2',webp:'#BF5AF2',ico:'#BF5AF2',pdf:'#FF453A',txt:'#98989D',log:'#98989D',zip:'#FF9F0A',yml:'#FF9F0A',yaml:'#FF9F0A',toml:'#FF9F0A',lock:'#98989D',env:'#98989D',cs:'#5E5CE6',go:'#64D2FF',rs:'#FF9F0A',java:'#FF9F0A',swift:'#FF9F0A',mp3:'#BF5AF2',mp4:'#BF5AF2'};
/* a string's unsigned 32-bit hash (h*31+code); hashColor's colours and Nova AI's news motifs pick by it */
const hashNum=s=>{let h=0;for(const ch of s)h=(h*31+ch.charCodeAt(0))>>>0;return h;};
const hashColor=s=>PALETTE[hashNum(s)%PALETTE.length];
const baseName=p=>p.replace(/[\\/]+$/,'').split(/[\\/]/).pop()||p;
const extOf=p=>{const b=baseName(p);return b.includes('.')?b.split('.').pop().toLowerCase():'';};
const fileColor=p=>EXT_C[extOf(p)]||'#98989D';
/* file icons: "chips", tinted rounded tiles carrying a short code for the file type (drawn for Nova) */
Object.assign(EXT_C,{html:'#FF9F0A',xml:'#FF9F0A',vue:'#30D158',svelte:'#FF6A3D',sql:'#64D2FF',rb:'#FF453A',php:'#7D7AFF',kt:'#BF5AF2',c:'#64D2FF',cpp:'#0A84FF',h:'#98989D',wav:'#BF5AF2',mov:'#BF5AF2',docx:'#0A84FF',xlsx:'#30D158',csv:'#66D4CF',tsv:'#66D4CF'});
const MONO={ts:'TS',tsx:'TX',js:'JS',jsx:'JX',mjs:'JS',cjs:'JS',json:'{}',md:'MD',css:'CS',scss:'SC',html:'<>',xml:'<>',py:'PY',ps1:'>_',sh:'>_',bat:'>_',cmd:'>_',go:'GO',rs:'RS',cs:'C#',java:'JV',swift:'SW',kt:'KT',rb:'RB',php:'PH',c:'C',cpp:'C+',h:'H',yml:'YM',yaml:'YM',toml:'TM',lock:'LK',env:'··',txt:'≡',log:'≡',pdf:'PD',zip:'ZP',exe:'EX',sql:'SQ',vue:'VU',svelte:'SV',docx:'W',xlsx:'XL',csv:'CV',tsv:'TV'};
const hexA=(h,a)=>h+Math.round(a*255).toString(16).padStart(2,'0');
function fileIcon(name,isDir){
  const c=isDir?hashColor(name):fileColor(name);
  let inner;
  if(isDir)return `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6.5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" style="fill:color-mix(in srgb,var(--fc,${c}) 30%,transparent);stroke:var(--fc,${c})" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
  const e=extOf(name);
  if(IMG_MIME[e])inner=`<circle cx="7.5" cy="8" r="1.6" fill="${c}"/><path d="M4.5 14.5l3.5-3.5 2.6 2.6 1.9-1.9 3 3" fill="none" stroke="${c}" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>`;
  else if(/^(mp4|m4v|mov|webm)$/.test(e))inner=`<path d="M8 6.5v7l5.5-3.5z" fill="${c}"/>`;
  else if(/^(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba)$/.test(e))inner=`<path d="M6.5 9v2M8.8 7.2v5.6M11.2 6v8M13.5 8.2v3.6" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/>`;
  else{const m=MONO[e]||(e?e.slice(0,2).toUpperCase():'·');inner=`<text x="10" y="13.2" text-anchor="middle" font-family="ui-monospace,Menlo,Consolas,monospace" font-size="${m.length>1?7.2:9}" font-weight="700" fill="${c}">${esc(m)}</text>`;}
  return `<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="2.5" width="15" height="15" rx="4.5" fill="${hexA(c,.2)}" stroke="${hexA(c,.75)}" stroke-width="1"/>${inner}</svg>`;
}
const IMG_MIME={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',ico:'image/x-icon',bmp:'image/bmp',avif:'image/avif'};
const CLAUDE='#D97757';
const clamp=(a,v,b)=>Math.max(a,Math.min(b,v));
const store={get(k){try{return JSON.parse(localStorage.getItem(k));}catch{return null;}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch{}}};
/* a race lies over the board and its toasts, so it has a place of its own for them (#drift, part 770) */
const toastAt=()=>{const b=$('#toast'),d=DR?.up&&$('#drift .toast');if(d)b.classList.remove('on');return d||b;};
/* while Nova AI runs a tool, every toast is also kept in its tap (novaAction), so a failure Nova toasts is Nova AI's answer */
const TOAST_TAPS=new Set();
/* o.untapped: a toast no running Nova AI call caused (a background wait's note), so no tap takes it for its answer */
let toastTimer;function toast(msg,ms=2600,o){if(!o?.untapped)for(const a of TOAST_TAPS)a.push(String(msg));const t=$('.prefs.on .toast')||toastAt();t.textContent=msg;t.classList.add('on');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('on'),ms);}
/* a toast that stays until the next toast (progress of a long paste) */
function toastHold(msg){const t=toastAt();t.textContent=msg;t.classList.add('on');clearTimeout(toastTimer);}
function spring(from,to,v0,{response=.45,damping=1}={},onUpdate){
  const k=Math.pow(2*Math.PI/response,2),c=4*Math.PI*damping/response;
  let x=from,v=v0,last=performance.now(),id;
  const tick=now=>{let dt=Math.min(.064,(now-last)/1000);last=now;
    while(dt>0){const h=Math.min(dt,1/240);v+=(-k*(x-to)-c*v)*h;x+=v*h;dt-=h;}
    if(Math.abs(x-to)<.3&&Math.abs(v)<5){onUpdate(to,true);return;}
    onUpdate(x,false);id=requestAnimationFrame(tick);};
  id=requestAnimationFrame(tick);return()=>cancelAnimationFrame(id);
}
const project=(v,d=.992)=>(v/1000)*d/(1-d);
const rubber=(o,dim,k=.55)=>(o*dim*k)/(dim+k*Math.abs(o));
const rgb=h=>{const n=parseInt(h.slice(1),16);return `${n>>16&255};${n>>8&255};${n&255}`;};
const C=(hex,s)=>`\x1b[38;2;${rgb(hex)}m${s}\x1b[0m`;

