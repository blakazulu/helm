/* ==================== file previews: PDF, Word, HTML, CSV and Excel ====================
   The Inspector design (mockups/round5-previews.html, variant 2): Preview shows the file next to a side panel
   for its type (pages and search, outline, device width and sandbox, sheets and columns). Ctrl+I or the
   panel button shows and hides it everywhere, and the choice is remembered (canvas-terminal-inspector).
   Libraries come from jsdelivr, pinned with SRI, and load only when such a file is first opened:
   pdf.js (PDF; in the Nova app its parser runs in a worker), mammoth (Word, read-only) and read-excel-file
   (Excel, read-only; the npm "xlsx" package is outdated and has open advisories). CSV and TSV use Nova's
   own parser. Nothing a file holds ever runs in Nova: Word's HTML is rebuilt from an allowlist, and HTML
   files render in a sandboxed frame without allow-same-origin and with network off (scripts only after
   "Run scripts"). The log gets types, sizes and times, never names or contents. */
const PV_LIBS={
  pdf:{label:'PDF',global:'pdfjsLib',module:true,src:'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs',sri:'sha384-6MTG6VynDVMfHzijur0VKc9BdrA6HaXHZd+pK6iGWh2acDj3CibR0CRwHizMoy1N'},
  pdfWorker:{label:'PDF',global:'pdfjsWorker',module:true,src:'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs',sri:'sha384-/+r9qqXFj/8aZJ0d2yiuf6sqAR9T1UyN6NdZoI8cMvzccicdUNx62wDS8JsPedce'},
  docx:{label:'Word',global:'mammoth',src:'https://cdn.jsdelivr.net/npm/mammoth@1.13.0/mammoth.browser.min.js',sri:'sha384-8NWE3bZDrmRI4IePMoQaEoLhAQ1MmRMJkdNgnGiHRFanTqsFKr0TmK6aSZvFJ/PO'},
  xlsx:{label:'Excel',global:'readXlsxFile',src:'https://cdn.jsdelivr.net/npm/read-excel-file@9.3.15/bundle/read-excel-file.min.js',sri:'sha384-yfXfzfpiOwy96Yoz4xMnb3z0AXgn4IPyMQGQzh+rI0zcS+3Td3wbGbWEi06HHoY/'}};
const PV_KIND={pdf:'pdf',docx:'docx',htm:'html',html:'html',csv:'csv',tsv:'tsv',xlsx:'xlsx',
  png:'image',jpg:'image',jpeg:'image',gif:'image',webp:'image',svg:'image',ico:'image',bmp:'image',avif:'image',
  mp4:'video',m4v:'video',webm:'video',mov:'video',mp3:'audio',wav:'audio',ogg:'audio',oga:'audio',opus:'audio',m4a:'audio',aac:'audio',flac:'audio',weba:'audio'};
const pvKind=p=>PV_KIND[extOf(p)]||null;
/* the largest file each binary preview reads; a bigger one keeps "Open in its app" */
const PV_MAX={pdf:64*1048576,docx:32*1048576,xlsx:24*1048576};
/* an HTML page or a mockup previews up to 10 MB; over the text limit (2 MB) it is not opened for editing */
const PAGE_MAX=10*1048576,TEXT_MAX=2*1048576;
/* a CSV or TSV over the text limit (2 MB) shows its first 16 MB */
const PV_HEAD=16*1048576;
/* the demo's media are data URLs, at most this big */
const PV_B64=48*1048576;
const INSP_KEY='canvas-terminal-inspector',INSP={open:store.get(INSP_KEY)?.open!==false};
/* word wrap in the editor: on unless turned off, one choice for every file window and the peek */
const WRAP_KEY='canvas-terminal-wrap',WRAP={on:store.get(WRAP_KEY)?.on!==false};
function setWrap(on){WRAP.on=!!on;store.set(WRAP_KEY,{on:WRAP.on});views.forEach(x=>x.wrapSync?.());}
const NF=new Intl.NumberFormat('en-US',{maximumFractionDigits:6}),nf=n=>NF.format(n);
const fmtSize=b=>b<1024?b+' B':b<1048576?Math.round(b/1024)+' KB':b<1073741824?(b/1048576).toFixed(b<10485760?1:0)+' MB':(b/1073741824).toFixed(2)+' GB';
/* reduced motion and forced colors, read once and kept current (wheel and pointer handlers ask on every event) */
const MQ=(()=>{const o={},w=(k,q)=>{const m=matchMedia(q);o[k]=m.matches;m.addEventListener?.('change',e=>{o[k]=e.matches;});};
  w('rm','(prefers-reduced-motion: reduce)');w('fc','(forced-colors: active)');return o;})();
const pvRM=()=>MQ.rm;
const pvBeh=()=>pvRM()?'auto':'smooth';
const pvDiv=(cls,html)=>{const d=document.createElement('div');if(cls)d.className=cls;if(html!=null)d.innerHTML=html;return d;};
const pvEmitter=()=>{const fns=new Set();return{on(f){fns.add(f);return()=>fns.delete(f);},emit(...a){fns.forEach(f=>f(...a));}};};
const PIC={u:'<path d="M6 14.5l6-6 6 6"/>',d:'<path d="M6 9.5l6 6 6-6"/>',minus:'<path d="M6 12h12"/>',plus:'<path d="M12 6v12M6 12h12"/>',
  panel:'<rect x="3" y="4.5" width="18" height="15" rx="3.5"/><path d="M14.5 4.5v15"/><path d="M17 8.5h1.5M17 11h1.5"/>',
  wrap:'<path d="M4 6h16M4 12h12.5a3 3 0 0 1 0 6H12"/><path d="M14.5 15.5 12 18l2.5 2.5"/><path d="M4 18h4"/>',sortUp:'<path d="M12 19V5M6 11l6-6 6 6"/>'};
const pic=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PIC[n]}</svg>`;
/* Nova's spring that keeps its velocity: retargeting starts from the current value and speed */
function sval(x,onUpdate,{response=.4,damping=1,eps=.3}={}){
  const k=(2*Math.PI/response)**2,c=4*Math.PI*damping/response;let v=0,to=x,raf=0,last=0;
  function tick(now){let dt=Math.min(.064,(now-last)/1000);last=now;
    while(dt>0){const h=Math.min(dt,1/240);v+=(-k*(x-to)-c*v)*h;x+=v*h;dt-=h;}
    if(Math.abs(x-to)<eps&&Math.abs(v)<eps*15){x=to;v=0;raf=0;onUpdate(x,true);return;}
    onUpdate(x,false);raf=requestAnimationFrame(tick);}
  const api={get value(){return x;},get target(){return to;},get moving(){return !!raf;},
    to(t){to=t;if(pvRM()){api.jump(t);return;}if(!raf){last=performance.now();raf=requestAnimationFrame(tick);}},
    jump(t){cancelAnimationFrame(raf);raf=0;x=to=t;v=0;onUpdate(x,true);},
    stop(){cancelAnimationFrame(raf);raf=0;}};
  return api;
}

/* ---- libraries, on demand ---- */
const pvLoaded={};
function pvLib(name){
  if(pvLoaded[name])return pvLoaded[name];
  const L=PV_LIBS[name],t0=performance.now();
  return pvLoaded[name]=new Promise((res,rej)=>{
    if(globalThis[L.global])return res(globalThis[L.global]);
    const s=document.createElement('script');if(L.module)s.type='module';
    s.src=L.src;s.integrity=L.sri;s.crossOrigin='anonymous';s.referrerPolicy='no-referrer';
    s.onload=()=>{const g=globalThis[L.global];if(!g){delete pvLoaded[name];return rej(new Error('The '+L.label+' viewer did not start.'));}
      log.info('preview','library loaded',{lib:name,ms:Math.round(performance.now()-t0)});res(g);};
    s.onerror=()=>{delete pvLoaded[name];s.remove();log.warn('preview','library failed to load',{lib:name});rej(new Error('Could not load the '+L.label+' viewer. Check the connection.'));};
    document.head.appendChild(s);});
}
/* pdf.js with its parser in a worker (Nova app: the worker script is fetched with its SRI hash and started
   from a blob, which the app's CSP allows); elsewhere the parser runs on the page, loaded the same way */
let pdfReady=null;
function pdfLib(){return pdfReady??=(async()=>{
  const lib=await pvLib('pdf');
  if(IN_TAURI){try{
    const r=await fetch(PV_LIBS.pdfWorker.src,{integrity:PV_LIBS.pdfWorker.sri,credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const url=URL.createObjectURL(new Blob([await r.arrayBuffer()],{type:'text/javascript'}));
    lib.GlobalWorkerOptions.workerPort=new Worker(url,{type:'module',name:'pdf'});return lib;}
    catch(e){log.warn('preview','pdf worker unavailable, parsing on the page',{reason:e?.name||'Error'});}}
  await pvLib('pdfWorker');return lib;})().catch(e=>{pdfReady=null;throw e;});}

/* ---- bytes ---- */
function b64bytes(s){if(Uint8Array.fromBase64)return Uint8Array.fromBase64(s);const bin=atob(s),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u;}
/* a zip's central directory: [{name, m (method), cs, us (compressed and declared uncompressed size), lo}], or null */
function zipDir(bytes){
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let e=bytes.length-22;
  while(e>=Math.max(0,bytes.length-65557)&&dv.getUint32(e,true)!==0x06054b50)e--;
  if(e<0||e<bytes.length-65557)return null;
  let n=dv.getUint16(e+10,true),o=dv.getUint32(e+16,true);const td=new TextDecoder(),out=[];
  while(n-->0){if(o+46>bytes.length||dv.getUint32(o,true)!==0x02014b50)return null;
    const fl=dv.getUint16(o+28,true);
    out.push({name:td.decode(bytes.subarray(o+46,Math.min(bytes.length,o+46+fl))),m:dv.getUint16(o+10,true),cs:dv.getUint32(o+20,true),us:dv.getUint32(o+24,true),lo:dv.getUint32(o+42,true)});
    o+=46+fl+dv.getUint16(o+30,true)+dv.getUint16(o+32,true);}
  return out;
}
/* Word and Excel files are zips: one that would unpack to far more than it is (a "zip bomb") is refused before
   a library unpacks it: over 200 MB in all, an entry over 100 MB, or over 100 times its size once past 16 MB */
const ZIP_TOTAL=200*1048576,ZIP_ENTRY=100*1048576,ZIP_RATIO=100;
function zipSafe(bytes){
  const d=zipDir(bytes);if(!d)return{ok:true};let total=0;
  for(const x of d){if(x.us>ZIP_ENTRY)return{ok:false,us:x.us};total+=x.us;}
  if(total>ZIP_TOTAL||(total>16*1048576&&total>bytes.length*ZIP_RATIO))return{ok:false,us:total};
  return{ok:true,us:total};
}
/* one small entry of a zip (docx metadata), or null: at most 1 MB unpacked, and inflating stops there */
async function unzipEntry(bytes,name,max=1048576){
  const d=zipDir(bytes),x=d?.find(y=>y.name===name);if(!x||x.us>max)return null;
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(x.lo+30>bytes.length)return null;
  const at=x.lo+30+dv.getUint16(x.lo+26,true)+dv.getUint16(x.lo+28,true),raw=bytes.subarray(at,at+x.cs);
  if(x.m===0)return raw.length>max?null:raw;if(x.m!==8)return null;
  try{const rd=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts=[];let n=0;
    for(;;){const {done,value}=await rd.read();if(done)break;n+=value.length;if(n>max){rd.cancel().catch(()=>{});return null;}parts.push(value);}
    const out=new Uint8Array(n);let p=0;for(const a of parts){out.set(a,p);p+=a.length;}return out;}
  catch{return null;}
}

