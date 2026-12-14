/* ==================== media previews: images, video and audio ====================
   mockups/round8-media-scroll.html, variant 1 ("Quiet"): the picture fills the view, its controls float in a
   capsule (hidden while a video plays and the pointer rests), and the Inspector (Ctrl+I) holds the facts and,
   for images, the navigator. Images show from a data URL in an <img>: an SVG too, so it never runs its scripts
   or loads anything. ICO files show their largest size; the Inspector lists the others. Video and audio stream:
   in the Helm app from http://helmmedia.localhost/<token> (media.rs: ranges of the one file the token was made
   for, read from disk as the player asks), in the demo from a data URL up to PV_B64. Audio gets
   a waveform from WebAudio (decoded off the main thread, peaks gathered in slices). The log gets types, sizes
   and times only. */
Object.assign(PIC,{
  play:'<path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke-width="1.4"/>',pause:'<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="3.4"/>',
  loop:'<path d="M17 3.5l3 3-3 3"/><path d="M4 11.5v-1a4 4 0 0 1 4-4h12"/><path d="M7 20.5l-3-3 3-3"/><path d="M20 12.5v1a4 4 0 0 1-4 4H4"/>',
  stepb:'<path d="M18 6.5L10 12l8 5.5z" fill="currentColor" stroke-width="1.4"/><path d="M6.5 6v12"/>',stepf:'<path d="M6 6.5L14 12l-8 5.5z" fill="currentColor" stroke-width="1.4"/><path d="M17.5 6v12"/>',
  back5:'<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.5H8"/>',fwd5:'<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v3.5H16"/>',
  fit:'<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>',
  vol:'<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke-width="1.4"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute:'<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke-width="1.4"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  checker:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4.6 4.6h7.4v7.4H4.6zM12 12h7.4v7.4H12z" fill="currentColor" stroke="none"/>',
  dark:'<circle cx="12" cy="12" r="7.5" fill="currentColor"/>',light:'<circle cx="12" cy="12" r="7.5"/>',wave:'<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3"/>'});
const MEDIA_MIME={mp4:'video/mp4',m4v:'video/mp4',mov:'video/mp4',webm:'video/webm',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',flac:'audio/flac',weba:'audio/webm'};
/* the largest image read */
const IMG_MAX=48*1048576;
/* the largest audio file read again for its waveform: a WAV decodes cheaply, compressed audio grows ~10x at 8 kHz */
const waveCap=p=>extOf(p)==='wav'?96*1048576:16*1048576;
const fmtT=(t,dec=0)=>{t=Math.max(0,t||0);const m=Math.floor(t/60),s=t-m*60;return m+':'+(dec?s.toFixed(dec).padStart(3+dec,'0'):String(Math.floor(s)).padStart(2,'0'));};
function dataUrl(bytes,mime){return new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(fr.result);fr.onerror=()=>rej(fr.error||new Error('could not read'));fr.readAsDataURL(new Blob([bytes],{type:mime}));});}
const ibtn=(icon,label,cls='ib')=>{const b=document.createElement('button');b.className=cls;b.innerHTML=pic(icon);b.dataset.tip=label;b.setAttribute('aria-label',label);return b;};
const csep=()=>pvDiv('csep');

/* ---- what an image file says about itself (dimensions come from the decoder) ---- */
function pngChunks(u){const out=new Set();let o=8;while(o+8<=u.length&&out.size<64){const n=(u[o]<<24|u[o+1]<<16|u[o+2]<<8|u[o+3])>>>0,t=String.fromCharCode(u[o+4],u[o+5],u[o+6],u[o+7]);out.add(t);if(t==='IDAT'||t==='IEND')break;o+=12+n;}return out;}
function gifInfo(u){const r={frames:0,ms:0,trans:false};if(u.length<13||u[0]!==0x47)return r;let o=13;if(u[10]&0x80)o+=3*(2<<(u[10]&7));
  const skip=()=>{while(o<u.length){const n=u[o++];if(!n)return;o+=n;}};
  for(let guard=0;o<u.length&&guard<200000;guard++){const b=u[o++];
    if(b===0x21){const l=u[o++];if(l===0xF9&&u[o]===4){r.ms+=(u[o+2]|u[o+3]<<8)*10;if(u[o+1]&1)r.trans=true;}skip();}
    else if(b===0x2C){r.frames++;const pk=u[o+8];o+=9;if(pk&0x80)o+=3*(2<<(pk&7));o++;skip();}
    else break;}
  return r;}
function webpInfo(u){const t=String.fromCharCode(u[12],u[13],u[14],u[15]);if(t==='VP8X')return{alpha:!!(u[20]&0x10),anim:!!(u[20]&0x02)};if(t==='VP8L')return{alpha:!!(u[24]&0x10),anim:false};return{alpha:false,anim:false};}
function icoEntries(u){if(u.length<6)return[];const dv=new DataView(u.buffer,u.byteOffset,u.byteLength);if(dv.getUint16(0,true)!==0||dv.getUint16(2,true)!==1)return[];
  const out=[],n=Math.min(dv.getUint16(4,true),256);
  for(let i=0;i<n&&6+16*(i+1)<=u.length;i++){const o=6+16*i,size=dv.getUint32(o+8,true),off=dv.getUint32(o+12,true);if(!size||off+size>u.length)continue;
    out.push({w:u[o]||256,h:u[o+1]||256,bpp:dv.getUint16(o+6,true)||32,size,off,png:u[off]===0x89&&u[off+1]===0x50,dir:u.slice(o,o+16)});}
  return out.sort((a,b)=>b.w*b.h-a.w*a.h||b.bpp-a.bpp);}
/* one size of an ICO: its PNG as it is, or a one-entry ICO around its bitmap (the decoder reads that) */
function icoUrl(u,e){if(e.png)return dataUrl(u.subarray(e.off,e.off+e.size),'image/png');
  const b=new Uint8Array(22+e.size);b.set([0,0,1,0,1,0]);b.set(e.dir,6);new DataView(b.buffer).setUint32(18,22,true);b.set(u.subarray(e.off,e.off+e.size),22);return dataUrl(b,'image/x-icon');}
function svgSize(text){const m=/<svg\b[^>]*>/i.exec(text||'');if(!m)return null;const a=n=>{const r=new RegExp('\\s'+n+'\\s*=\\s*["\']([^"\']*)["\']','i').exec(m[0]);return r?r[1]:null;};
  const w=parseFloat(a('width')),h=parseFloat(a('height')),vb=(a('viewBox')||'').trim().split(/[\s,]+/).map(Number);
  if(w>0&&h>0&&!/%/.test(a('width')||''))return{w,h};if(vb.length===4&&vb[2]>0&&vb[3]>0)return{w:vb[2],h:vb[3]};return null;}
/* an image's size from its header, before anything decodes it (PNG, GIF, WebP, BMP, ICO, JPEG, AVIF) */
function imgDims(u,ext){if(!u||u.length<16)return null;const dv=new DataView(u.buffer,u.byteOffset,u.byteLength),s4=o=>String.fromCharCode(u[o],u[o+1],u[o+2],u[o+3]);
  try{
    if(u[0]===0x89&&u[1]===0x50&&u.length>=24)return{w:dv.getUint32(16),h:dv.getUint32(20)};
    if(s4(0)==='GIF8')return{w:dv.getUint16(6,true),h:dv.getUint16(8,true)};
    if(s4(0)==='RIFF'&&s4(8)==='WEBP'&&u.length>=30){const t=s4(12);
      if(t==='VP8X')return{w:1+(u[24]|u[25]<<8|u[26]<<16),h:1+(u[27]|u[28]<<8|u[29]<<16)};
      if(t==='VP8L'){const b=dv.getUint32(21,true);return{w:1+(b&0x3FFF),h:1+((b>>>14)&0x3FFF)};}
      if(t==='VP8 ')return{w:dv.getUint16(26,true)&0x3FFF,h:dv.getUint16(28,true)&0x3FFF};}
    if(u[0]===0x42&&u[1]===0x4D&&u.length>=26)return{w:Math.abs(dv.getInt32(18,true)),h:Math.abs(dv.getInt32(22,true))};
    if(ext==='ico'){const e=icoEntries(u);return e.length?{w:e[0].w,h:e[0].h}:null;}
    if(u[0]===0xFF&&u[1]===0xD8){let o=2;while(o+9<u.length){if(u[o]!==0xFF){o++;continue;}const mk=u[o+1];if(mk===0xD8||mk===0x01||(mk>=0xD0&&mk<=0xD7)){o+=2;continue;}
        const len=dv.getUint16(o+2);if(mk>=0xC0&&mk<=0xCF&&mk!==0xC4&&mk!==0xC8&&mk!==0xCC)return{w:dv.getUint16(o+7),h:dv.getUint16(o+5)};o+=2+len;}return null;}
    if(ext==='avif'){const n=Math.min(u.length-16,65536);for(let o=4;o<n;o++)if(u[o]===0x69&&s4(o)==='ispe')return{w:dv.getUint32(o+8),h:dv.getUint32(o+12)};}
  }catch{}
  return null;}
/* the most pixels Helm decodes (about 100 megapixels: 400 MB as RGBA); a bigger image keeps Open in its app */
const IMG_PIXELS=100e6;
const IMG_KIND={png:'PNG image',jpg:'JPEG image',jpeg:'JPEG image',gif:'GIF image',webp:'WebP image',svg:'SVG drawing',ico:'Windows icon',bmp:'Bitmap image',avif:'AVIF image'};

/* ---- the image view: zoom at the pointer, pan with momentum and rubber-banded edges, pinch, fit and actual size ---- */
async function imageViewer(host){
  const ext=extOf(host.name),svg=ext==='svg',ev=pvEmitter(),u=host.bytes;const a={fmt:ext.toUpperCase(),kind:IMG_KIND[ext]||'Image',bytes:host.size};
  let url,sizes=null,cur=0;
  if(svg){const t=host.text||'';url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(t);a.svg=svgSize(t);a.elements=(t.match(/<[a-zA-Z][\w:-]*/g)||[]).length;a.alpha='Yes';}
  else if(ext==='ico'){sizes=icoEntries(u);if(sizes.length)url=await icoUrl(u,sizes[0]);else url=await dataUrl(u,'image/x-icon');a.alpha='Yes';}
  else url=await dataUrl(u,IMG_MIME[ext]||'application/octet-stream');
  if(host.dead())return null;
  if(ext==='png'&&u.length>28){const ct=u[25];a.color=(['Grayscale','','RGB','Indexed','Grayscale and alpha','','RGBA'][ct]||'')+', '+u[24]+'-bit';a.alpha=ct===4||ct===6||pngChunks(u).has('tRNS')?'Yes':'No';}
  else if(ext==='gif'){const g=gifInfo(u);a.frames=g.frames;a.ms=g.ms;a.alpha=g.trans?'Yes':'No';}
  else if(ext==='webp'&&u.length>30){const w=webpInfo(u);a.alpha=w.alpha?'Yes':'No';if(w.anim)a.anim=true;}
  else if(ext==='jpg'||ext==='jpeg')a.alpha='No';
  const media=new Image();media.alt='';media.draggable=false;media.decoding='async';media.src=url;
  try{await media.decode();}catch{throw new Error('This image could not be decoded.');}
  if(host.dead())return null;
  let w=media.naturalWidth||a.svg?.w||300,h=media.naturalHeight||a.svg?.h||150;
  /* an SVG's own size (width and height, else its viewBox): the decoder falls back to 300 x 150 shapes */
  if(svg&&a.svg){w=a.svg.w;h=a.svg.h;}
  const root=pvDiv('imv bg-checker'),box=pvDiv('imgc'),hud=pvDiv('hud');root.tabIndex=0;root.setAttribute('role','img');root.setAttribute('aria-label',a.kind+', '+w+' by '+h);
  box.append(media);root.append(box,hud);
  const view=pvDiv('cview');view.append(root);
  let z=1,x=0,y=0,mode='fit',anim=null,glideRaf=0,bg='checker';const raster=!svg,MAXZ=32;
  const vw=()=>root.clientWidth||1,vh=()=>root.clientHeight||1;
  const fitZ=()=>Math.min(Math.min(vw()/w,vh()/h)*.92,w<=64&&h<=64?8:1),minZ=()=>fitZ()*.4;
  function bounds(zz){const W=vw(),H=vh(),iw=w*zz,ih=h*zz;return{lx:iw<=W?(W-iw)/2:W-iw,hx:iw<=W?(W-iw)/2:0,ly:ih<=H?(H-ih)/2:H-ih,hy:ih<=H?(H-ih)/2:0};}
  let vraf=0;const emitView=()=>{if(!vraf)vraf=requestAnimationFrame(()=>{vraf=0;ev.emit('view');});};
  function apply(){box.style.transform=`translate3d(${x}px,${y}px,0) scale(${z})`;box.style.setProperty('--z',z);root.classList.toggle('pix',raster&&z>=3);emitView();}
  function size(){box.style.width=w+'px';box.style.height=h+'px';}size();
  function stopAll(){anim?.stop();anim=null;cancelAnimationFrame(glideRaf);glideRaf=0;}
  let ht=0;function showHud(zz=z){hud.textContent=Math.round(zz*100)+'%';hud.classList.add('on');clearTimeout(ht);ht=setTimeout(()=>hud.classList.remove('on'),900);}
  function tween(z1,x1,y1,animate=true){stopAll();if(!animate||pvRM()){z=z1;x=x1;y=y1;apply();return;}
    const z0=z,x0=x,y0=y;anim=sval(0,p=>{z=z0*Math.pow(z1/z0,p);x=x0+(x1-x0)*p;y=y0+(y1-y0)*p;apply();},{response:.36,eps:.002});anim.to(1);}
  function zoomTo(z1,ax=vw()/2,ay=vh()/2,animate=true){z1=clamp(minZ(),z1,MAXZ);mode=Math.abs(z1-fitZ())<1e-4?'fit':'free';
    const k=z1/z,x1=ax-(ax-x)*k,y1=ay-(ay-y)*k,b=bounds(z1),cx=clamp(b.lx,x1,b.hx)-x1,cy=clamp(b.ly,y1,b.hy)-y1;showHud(z1);
    stopAll();if(!animate||pvRM()){z=z1;x=x1+cx;y=y1+cy;apply();return;}
    const z0=z,x0=x,y0=y;anim=sval(0,p=>{z=z0*Math.pow(z1/z0,p);const kk=z/z0;x=ax-(ax-x0)*kk+cx*p;y=ay-(ay-y0)*kk+cy*p;apply();},{response:.36,eps:.002});anim.to(1);}
  function fit(animate=true){const f=fitZ(),b=bounds(f);mode='fit';tween(f,b.lx,b.ly,animate);emitView();}
  function settle(){const b=bounds(z),tx=clamp(b.lx,x,b.hx),ty=clamp(b.ly,y,b.hy);if(Math.abs(tx-x)<.5&&Math.abs(ty-y)<.5){x=tx;y=ty;apply();return;}tween(z,tx,ty);}
  function centerOn(ix,iy,animate){const b=bounds(z),tx=clamp(b.lx,vw()/2-ix*z,b.hx),ty=clamp(b.ly,vh()/2-iy*z,b.hy);mode='free';if(animate)tween(z,tx,ty);else{stopAll();x=tx;y=ty;apply();}}
  /* the mouse wheel (and a pinch, which arrives as Ctrl+wheel) zooms at the pointer; a trackpad two-finger scroll pans */
  let wt=0;
  root.addEventListener('wheel',e=>{e.preventDefault();const r=root.getBoundingClientRect(),px=e.clientX-r.left,py=e.clientY-r.top,d=e.deltaY*(e.deltaMode===1?16:1);stopAll();
    const pan=!e.ctrlKey&&e.deltaMode===0&&(Math.abs(e.deltaX)>.5||(Math.abs(d)<30&&d%1!==0));
    if(pan){const b=bounds(z);x=clamp(b.lx,x-e.deltaX,b.hx);y=clamp(b.ly,y-d,b.hy);mode='free';apply();return;}
    const z1=clamp(minZ(),z*Math.exp(-d*(e.ctrlKey?.01:.0022)),MAXZ),k=z1/z;x=px-(px-x)*k;y=py-(py-y)*k;z=z1;mode='free';
    const b=bounds(z);x=clamp(b.lx,x,b.hx);y=clamp(b.ly,y,b.hy);apply();showHud();
    clearTimeout(wt);wt=setTimeout(()=>{if(z<fitZ()-1e-4)fit();},170);},{passive:false});
  /* drag pans with momentum and rubber-banded edges (Helm's rubber()); two pointers pinch */
  const pts=new Map();let drag=null,pinch=null;
  const rel=e=>{const r=root.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};};
  root.addEventListener('pointerdown',e=>{if(e.button!==0)return;root.focus({preventScroll:true});root.setPointerCapture(e.pointerId);pts.set(e.pointerId,rel(e));stopAll();
    if(pts.size===2){const [p1,p2]=[...pts.values()];pinch={d0:Math.hypot(p1.x-p2.x,p1.y-p2.y)||1,z0:z,x0:x,y0:y,mx:(p1.x+p2.x)/2,my:(p1.y+p2.y)/2};drag=null;}
    else if(pts.size===1)drag={sx:e.clientX,sy:e.clientY,x0:x,y0:y,hist:[{t:e.timeStamp,x:e.clientX,y:e.clientY}]};});
  root.addEventListener('pointermove',e=>{
    if(pts.has(e.pointerId))pts.set(e.pointerId,rel(e));
    if(pinch&&pts.size>=2){const [p1,p2]=[...pts.values()],d=Math.hypot(p1.x-p2.x,p1.y-p2.y),mx=(p1.x+p2.x)/2,my=(p1.y+p2.y)/2,z1=clamp(minZ(),pinch.z0*d/pinch.d0,MAXZ);
      x=mx-(pinch.mx-pinch.x0)*(z1/pinch.z0);y=my-(pinch.my-pinch.y0)*(z1/pinch.z0);z=z1;mode='free';apply();showHud();return;}
    if(drag){const rx=drag.x0+(e.clientX-drag.sx),ry=drag.y0+(e.clientY-drag.sy),b=bounds(z);
      if(Math.abs(e.clientX-drag.sx)+Math.abs(e.clientY-drag.sy)>3)root.classList.add('drag');
      if(pvRM()){x=clamp(b.lx,rx,b.hx);y=clamp(b.ly,ry,b.hy);}
      else{x=rx<b.lx?b.lx-rubber(b.lx-rx,vw()):rx>b.hx?b.hx+rubber(rx-b.hx,vw()):rx;y=ry<b.ly?b.ly-rubber(b.ly-ry,vh()):ry>b.hy?b.hy+rubber(ry-b.hy,vh()):ry;}
      if(x!==drag.x0||y!==drag.y0)mode='free';
      drag.hist.push({t:e.timeStamp,x:e.clientX,y:e.clientY});if(drag.hist.length>6)drag.hist.shift();apply();}});
  const end=e=>{pts.delete(e.pointerId);root.classList.remove('drag');
    if(pinch){if(pts.size<2){pinch=null;drag=null;if(z<fitZ()-1e-4)fit();else settle();}return;}
    if(drag){const hs=drag.hist,a0=hs.find(p=>e.timeStamp-p.t<90)||hs[hs.length-1],dt=Math.max(1,e.timeStamp-a0.t),vx=(e.clientX-a0.x)/dt,vy=(e.clientY-a0.y)/dt;drag=null;
      const b=bounds(z),out=x<b.lx-.5||x>b.hx+.5||y<b.ly-.5||y>b.hy+.5;if(out||pvRM()||Math.hypot(vx,vy)<.08){settle();return;}glide(vx,vy);}};
  root.addEventListener('pointerup',end);root.addEventListener('pointercancel',end);
  function glide(vx,vy){let last=performance.now();
    const f=now=>{const dt=Math.min(32,now-last);last=now;const b=bounds(z),out=x<b.lx||x>b.hx||y<b.ly||y>b.hy,k=Math.pow(out?.955:.995,dt);vx*=k;vy*=k;x+=vx*dt;y+=vy*dt;apply();
      if(Math.hypot(vx,vy)>(out?.06:.02))glideRaf=requestAnimationFrame(f);else{glideRaf=0;settle();}};
    glideRaf=requestAnimationFrame(f);}
  root.addEventListener('dblclick',e=>{const p=rel(e);if(Math.abs(z-1)<1e-3&&mode!=='fit')fit();else if(Math.abs(z-fitZ())<1e-3&&Math.abs(fitZ()-1)<1e-3)zoomTo(2,p.x,p.y);else zoomTo(1,p.x,p.y);});
  const ro=new ResizeObserver(()=>{if(mode==='fit')fit(false);else settle();});ro.observe(root);
  /* the floating capsule: zoom, fit, actual size, backdrop */
  const cap=pvDiv('cap'),zo=ibtn('minus','Zoom out (-)'),zi=ibtn('plus','Zoom in (+)'),zl=document.createElement('button'),fb=ibtn('fit','Fit (F)'),one=document.createElement('button');
  zl.className='zl';zl.dataset.tip='Fit (F)';one.className='txt';one.textContent='1:1';one.dataset.tip='Actual size (A)';one.setAttribute('aria-label','Actual size');
  const BG=[['checker','Checkerboard backdrop'],['dark','Dark backdrop'],['light','Light backdrop']].map(([k,l])=>{const b=ibtn(k,l);b.dataset.bg=k;b.onclick=()=>v.setBg(k);return b;});
  zo.onclick=()=>v.zoomOut();zi.onclick=()=>v.zoomIn();zl.onclick=()=>fit();fb.onclick=()=>fit();one.onclick=()=>zoomTo(1);
  cap.append(zo,zl,zi,csep(),fb,one,csep(),...BG);view.append(cap);
  const ah=autoHide(view,cap,()=>true);
  const capUpd=()=>{zl.textContent=Math.round(z*100)+'%';zl.setAttribute('aria-label','Zoom '+zl.textContent+'. Fit');one.setAttribute('aria-pressed',String(Math.abs(z-1)<1e-3));fb.setAttribute('aria-pressed',String(mode==='fit'));BG.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.bg===bg)));};
  ev.on(k=>{if(k==='view'||k==='bg')capUpd();});
  const v={type:'image',el:view,ev:pvEmitter(),a,root,
    get z(){return z;},get mode(){return mode;},get w(){return w;},get h(){return h;},get bg(){return bg;},get sizes(){return sizes;},get cur(){return cur;},
    state:()=>({x,y,z,vw:vw(),vh:vh(),w,h}),fitZ,fit,actual:()=>zoomTo(1),zoomTo,zoomIn:()=>zoomTo(z*1.5),zoomOut:()=>zoomTo(z/1.5),centerOn,thumbUrl:()=>media.src,
    setBg(k){bg=k;root.classList.remove('bg-checker','bg-dark','bg-light');root.classList.add('bg-'+k);ev.emit('bg');},
    async setIco(i){if(!sizes?.[i])return;cur=i;const e=sizes[i];media.src=await icoUrl(u,e);try{await media.decode();}catch{}w=media.naturalWidth||e.w;h=media.naturalHeight||e.h;size();
      box.style.animation='none';void box.offsetWidth;box.style.animation='';fit(false);ev.emit('src');v.ev.emit('stat');},
    stat:()=>`${w} x ${h}  ·  ${fmtSize(a.bytes)}  ·  ${Math.round(z*100)}%`,
    inspector:()=>imageInspector(v,ev,host),
    /* keys: file.zoom file.zoomfit file.zoom1 file.pan */
    key(e){const k=e.key;if(e.ctrlKey||e.metaKey||e.altKey)return false;
      if(k==='+'||k==='='){v.zoomIn();return true;}if(k==='-'||k==='_'){v.zoomOut();return true;}
      if(k==='f'||k==='F'||k==='0'){fit();return true;}if(k==='a'||k==='A'||k==='1'){zoomTo(1);return true;}
      if(/^Arrow/.test(k)){const s=v.state(),d=80;centerOn((s.vw/2-s.x)/s.z+(k==='ArrowRight'?d:k==='ArrowLeft'?-d:0)/s.z,(s.vh/2-s.y)/s.z+(k==='ArrowDown'?d:k==='ArrowUp'?-d:0)/s.z,true);return true;}
      return false;},
    destroy(){stopAll();ro.disconnect();clearTimeout(ht);clearTimeout(wt);ah.destroy();cancelAnimationFrame(vraf);}};
  ev.on(k=>{if(k==='view'||k==='src')v.ev.emit('stat');});
  view.addEventListener('keydown',e=>{if(v.key(e)){e.preventDefault();e.stopPropagation();ah.show();}});
  requestAnimationFrame(()=>{fit(false);capUpd();});
  log.info('preview','image shown',{type:ext,bytes:host.size,w,h});
  return v;
}
/* the navigator: the whole picture small, the visible part outlined; drag in it to move the view */
function imgNavigator(v,ev){
  const n=pvDiv('navg'),r=pvDiv('r');let img=null,s=1,ox=0,oy=0;
  function build(){const ar=v.w/v.h,NW=n.clientWidth||268,NH=Math.round(Math.min(170,Math.max(90,NW/ar)));n.style.height=NH+'px';
    let iw=NW,ih=iw/ar;if(ih>NH){ih=NH;iw=ih*ar;}s=iw/v.w;ox=(NW-iw)/2;oy=(NH-ih)/2;
    img?.remove();img=new Image();img.alt='';img.draggable=false;img.src=v.thumbUrl();Object.assign(img.style,{left:ox+'px',top:oy+'px',width:iw+'px',height:ih+'px',imageRendering:v.w<=64?'pixelated':'auto'});n.prepend(img);upd();}
  function upd(){const q=v.state(),x0=Math.max(0,-q.x/q.z),y0=Math.max(0,-q.y/q.z),x1=Math.min(q.w,(q.vw-q.x)/q.z),y1=Math.min(q.h,(q.vh-q.y)/q.z);
    r.classList.toggle('full',x0<=.5&&y0<=.5&&x1>=q.w-.5&&y1>=q.h-.5);
    Object.assign(r.style,{transform:`translate(${ox+x0*s}px,${oy+y0*s}px)`,width:Math.max(4,(x1-x0)*s)+'px',height:Math.max(4,(y1-y0)*s)+'px'});}
  n.append(r);ev.on(k=>{if(k==='view')upd();if(k==='src')build();});
  n.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();n.setPointerCapture(e.pointerId);
    const at=(q,an)=>{const b=n.getBoundingClientRect();v.centerOn((q.clientX-b.left-ox)/s,(q.clientY-b.top-oy)/s,an);};
    if(v.mode==='fit'&&Math.abs(v.z-v.fitZ())<1e-3){v.zoomTo(Math.max(1,v.z*2),undefined,undefined,false);at(e,false);}else at(e,true);
    const mv=q=>at(q,false),up=()=>{n.removeEventListener('pointermove',mv);n.removeEventListener('pointerup',up);n.removeEventListener('pointercancel',up);};
    n.addEventListener('pointermove',mv);n.addEventListener('pointerup',up);n.addEventListener('pointercancel',up);});
  n.setAttribute('aria-label','Navigator: drag to move the view');
  requestAnimationFrame(build);return n;
}
const kvHtml=rows=>`<dl class="kv">${rows.filter(Boolean).map(([k,val])=>`<dt>${esc(k)}</dt><dd data-tip="${esc(val)}">${esc(val)}</dd>`).join('')}</dl>`;
function imageInspector(v,ev,host){
  const P=document.createDocumentFragment(),nav=pvDiv('','<div class="is-h">Navigator<span class="r"></span></div>'),zr=nav.querySelector('.r');
  nav.append(imgNavigator(v,ev));ev.on(k=>{if(k==='view')zr.textContent=Math.round(v.z*100)+'%';});
  const info=pvDiv('img-info');const a=v.a;
  const draw=()=>{info.innerHTML=`<div class="is-h">Image<span class="r">${esc(a.fmt)}</span></div>`+kvHtml([['Kind',a.kind],['Dimensions',`${v.w} x ${v.h}`],['File size',fmtSize(a.bytes)],a.color&&['Color',a.color],a.alpha&&['Transparency',a.alpha],
    a.frames>1&&['Frames',`${a.frames}${a.ms?`, ${(a.ms/1000).toFixed(2)} s per loop`:''}`],a.anim&&['Animation','Yes'],a.elements&&['Elements',String(a.elements)],['Path',host.path]]);};
  draw();ev.on(k=>{if(k==='src')draw();});P.append(nav,info);
  if(v.sizes&&v.sizes.length>1){const h=pvDiv('',`<div class="is-h">Sizes inside<span class="r">${v.sizes.length}</span></div>`),l=pvDiv('is-list ico-sizes');
    const paint=()=>{l.innerHTML=v.sizes.map((e,i)=>`<button class="is-item" data-i="${i}"${i===v.cur?' aria-current="true"':''}><span class="t">${e.w} x ${e.h}</span><span class="r">${e.png?'PNG':e.bpp+'-bit'}  ·  ${fmtSize(e.size)}</span></button>`).join('');};
    paint();l.onclick=async e=>{const b=e.target.closest('[data-i]');if(!b)return;await v.setIco(+b.dataset.i);paint();};h.append(l);P.append(h);}
  P.append(pvDiv('is-sum',a.fmt==='SVG'?'Shown as an image: its scripts and links never run. Edit shows the markup.':'Pixels show as squares from 300% up. Double-click switches between Fit and Actual size.'));
  return P;
}

/* ---- video and audio ---- */
/* the capsule fades after a quiet moment while canHide() (a playing video), and comes back on any pointer move */
function autoHide(host,cap,canHide){let t=0;
  const hide=()=>{if(canHide()&&!cap.matches(':hover')&&!cap.querySelector(':focus-visible'))cap.classList.add('idle');};
  const show=()=>{cap.classList.remove('idle');clearTimeout(t);t=setTimeout(hide,1800);};
  host.addEventListener('pointermove',show);host.addEventListener('pointerdown',show);host.addEventListener('pointerleave',()=>{clearTimeout(t);t=setTimeout(hide,500);});
  show();return{show,hide,destroy(){clearTimeout(t);}};}
const mediaErr=m=>{const c=m.error?.code;return c===4?'This format or codec does not play here (Helm plays H.264, VP8, VP9 and AV1 video, and AAC, MP3, Opus, Vorbis, FLAC and WAV audio).':c===3?'The file could not be decoded.':c===2?'The file could not be read.':'The file could not be opened.';};
function wavFacts(u){if(!u||u.length<44||String.fromCharCode(u[0],u[1],u[2],u[3])!=='RIFF'||String.fromCharCode(u[8],u[9],u[10],u[11])!=='WAVE')return null;
  const dv=new DataView(u.buffer,u.byteOffset,u.byteLength);let o=12,f=null;
  while(o+8<=u.length){const id=String.fromCharCode(u[o],u[o+1],u[o+2],u[o+3]),n=dv.getUint32(o+4,true);
    if(id==='fmt '&&o+24<=u.length)f={ch:dv.getUint16(o+10,true),sr:dv.getUint32(o+12,true),bits:dv.getUint16(o+22,true)};
    else if(id==='data'){if(f)f.data=n;break;}
    o+=8+n+(n&1);}
  return f;}
/* what decoding would take: decodeAudioData makes the whole file into floats at its own rate before anything is
   resampled, so the waveform is skipped over WAVE_DECODED (WAV: its header, the larger of the declared data and
   the player's duration; anything else: 48 kHz stereo assumed). Never when the duration is unknown. */
const WAVE_DECODED=256*1048576;
/* the sample rate and channels a compressed file declares (FLAC STREAMINFO, Ogg Vorbis or Opus, an MP3 frame) */
function audioFacts(u,ext){if(!u||u.length<64)return null;const s4=o=>String.fromCharCode(u[o],u[o+1],u[o+2],u[o+3]);
  try{
    if(s4(0)==='fLaC'){const o=8+10;return{sr:(u[o]<<12|u[o+1]<<4|u[o+2]>>4)>>>0,ch:((u[o+2]>>1)&7)+1};}
    if(s4(0)==='OggS'){const n=Math.min(u.length-20,4096);for(let o=0;o<n;o++){
        if(u[o]===1&&String.fromCharCode(...u.subarray(o+1,o+7))==='vorbis')return{ch:u[o+11],sr:(u[o+12]|u[o+13]<<8|u[o+14]<<16|u[o+15]<<24)>>>0};
        if(u[o]===0x4F&&String.fromCharCode(...u.subarray(o,o+8))==='OpusHead')return{ch:u[o+9],sr:48000};}}
    if(ext==='mp3'){let o=0;if(s4(0).startsWith('ID3'))o=10+((u[6]&127)<<21|(u[7]&127)<<14|(u[8]&127)<<7|(u[9]&127));
      for(const e=Math.min(u.length-4,o+8192);o<e;o++)if(u[o]===0xFF&&(u[o+1]&0xE0)===0xE0){const ver=(u[o+1]>>3)&3,ri=(u[o+2]>>2)&3;if(ri===3||ver===1)continue;
        const base=[44100,48000,32000][ri],sr=ver===3?base:ver===2?base/2:base/4;return{sr,ch:(u[o+3]>>6)===3?1:2};}}
  }catch{}
  return null;}
function waveCost(dur,f){
  if(f&&f.sr&&f.ch){const fromData=f.data&&f.bits?f.data/(f.bits/8)/f.ch/f.sr:0,d=Math.max(isFinite(dur)?dur:0,fromData);if(!d&&!isFinite(dur))return Infinity;return d*f.sr*f.ch*4*2;}
  return isFinite(dur)&&dur>0?dur*48000*2*4*2:Infinity;}
/* peaks for the waveform: decoded by WebAudio (off the main thread) at 8 kHz, gathered in slices between frames */
async function audioPeaks(bytes,dead){
  const AC=window.OfflineAudioContext;if(!AC)return null;
  /* the bytes are this view's own copy (FS.media's read()), handed over without another one */
  const whole=bytes.byteOffset===0&&bytes.byteLength===bytes.buffer.byteLength;
  const buf=await new AC(1,1,8000).decodeAudioData(whole?bytes.buffer:bytes.slice().buffer);if(dead())return null;
  const N=1600,len=buf.length,ch=buf.numberOfChannels,data=[];for(let c=0;c<ch;c++)data.push(buf.getChannelData(c));
  const peaks=new Float32Array(N),per=Math.max(1,len/N);let pk=0,sq=0,i=0;
  while(i<len){const end=Math.min(len,i+200000);for(;i<end;i++){let m=0;for(let c=0;c<ch;c++){const v=Math.abs(data[c][i]);if(v>m)m=v;}
      const b=Math.min(N-1,(i/per)|0);if(m>peaks[b])peaks[b]=m;if(m>pk)pk=m;sq+=m*m;}
    if(dead())return null;await new Promise(r=>setTimeout(r,0));}
  return{peaks,ch,dur:buf.duration,peakDb:20*Math.log10(pk||1e-9),rmsDb:10*Math.log10(sq/Math.max(1,len)||1e-12)};}
/* one player for <video> and <audio>: 'time' every frame while playing (and on seeks), 'state', 'rate', 'loop', 'vol', 'fps' */
function mediaPlayer(m,isV){
  const ev=pvEmitter();let raf=0,dead=false,fps=0;
  const tick=()=>{ev.emit('time');raf=requestAnimationFrame(tick);};
  m.addEventListener('play',()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(tick);ev.emit('state');});
  m.addEventListener('pause',()=>{cancelAnimationFrame(raf);ev.emit('time');ev.emit('state');});
  m.addEventListener('ended',()=>{cancelAnimationFrame(raf);ev.emit('time');ev.emit('state');});
  m.addEventListener('seeked',()=>ev.emit('time'));m.addEventListener('timeupdate',()=>{if(m.paused)ev.emit('time');});
  m.addEventListener('ratechange',()=>ev.emit('rate'));m.addEventListener('volumechange',()=>ev.emit('vol'));
  /* frame rate: measured from the frames shown while it plays. The smallest gap between two shown frames is one
     frame (a busy machine drops frames, never shows them closer); 30 until a dozen gaps are in, refined after */
  if(isV&&m.requestVideoFrameCallback){let last=-1,min=Infinity,n=0;const cb=(now,md)=>{if(dead)return;
      if(!m.paused&&last>=0&&md.mediaTime>last&&n<240){const gap=md.mediaTime-last;n++;
        if(gap>1/480&&gap<min-1e-4){min=gap;if(n>=12){const f=Math.round(100/min)/100;if(f>=1&&f<=240&&f!==fps){fps=f;ev.emit('fps');}}}
        else if(n===12&&min<Infinity&&!fps){const f=Math.round(100/min)/100;if(f>=1&&f<=240){fps=f;ev.emit('fps');}}}
      last=md.mediaTime;m.requestVideoFrameCallback(cb);};m.requestVideoFrameCallback(cb);}
  const dur=()=>isFinite(m.duration)?m.duration:0;
  const p={ev,el:m,kind:isV?'video':'audio',
    get t(){return m.currentTime;},get dur(){return dur();},get playing(){return!m.paused&&!m.ended;},get rate(){return m.playbackRate;},get loop(){return m.loop;},
    get volume(){return m.volume;},get muted(){return m.muted;},get fps(){return fps;},get frame(){return Math.floor(m.currentTime*(fps||30)+1e-3);},
    /* resolves true once it plays, false when the browser refused or it stopped first (callers may ignore it) */
    play(){if(dead)return Promise.resolve(false);if(m.ended||m.currentTime>=dur()-.01)m.currentTime=0;return m.play().then(()=>true,e=>{if(!dead&&e?.name!=='AbortError')ev.emit('error',e);return false;});},
    pause(){m.pause();},toggle(){p.playing?p.pause():p.play();},
    seek(x){m.currentTime=clamp(0,x,dur()||0);ev.emit('time');},
    step(n){p.pause();const f=fps||30,last=Math.max(0,Math.ceil(dur()*f)-1);p.seek((clamp(0,p.frame+n,last)+.5)/f);},
    setRate(r){m.playbackRate=r;},setLoop(on){m.loop=on;ev.emit('loop');},setVolume(x){m.volume=clamp(0,x,1);if(x>0)m.muted=false;},setMuted(on){m.muted=on;},
    destroy(){dead=true;cancelAnimationFrame(raf);m.pause();m.removeAttribute('src');m.load();}};
  return p;
}
const RATES=[.5,1,1.5,2],rateTxt=r=>(r===.5?'0.5':String(r))+'x';
/* drag, click or arrow keys on a strip (the timeline or the waveform) move the playhead */
function scrubber(host,p,hover){
  host.tabIndex=0;host.setAttribute('role','slider');host.setAttribute('aria-label','Position');host.setAttribute('aria-valuemin','0');
  const tAt=e=>{const r=host.getBoundingClientRect();return clamp(0,(e.clientX-r.left)/r.width,1)*p.dur;};
  host.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();host.setPointerCapture(e.pointerId);host.classList.add('drag');const was=p.playing;if(was)p.pause();p.seek(tAt(e));hover(e,tAt(e));
    const mv=q=>{p.seek(tAt(q));hover(q,tAt(q));},up=()=>{host.classList.remove('drag');if(was)p.play();host.removeEventListener('pointermove',mv);host.removeEventListener('pointerup',up);host.removeEventListener('pointercancel',up);};
    host.addEventListener('pointermove',mv);host.addEventListener('pointerup',up);host.addEventListener('pointercancel',up);});
  host.addEventListener('pointermove',e=>{if(!host.classList.contains('drag'))hover(e,tAt(e));});
  /* keys: file.seek file.ends */
  host.addEventListener('keydown',e=>{const st=Math.min(5,p.dur/8);if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();p.seek(p.t+(e.key==='ArrowLeft'?-st:st));}
    else if(e.key==='Home'||e.key==='End'){e.preventDefault();e.stopPropagation();p.seek(e.key==='Home'?0:p.dur);}});
  let vn=-1;p.ev.on(k=>{if(k==='time'){const n=Math.round(p.t);if(n!==vn){vn=n;host.setAttribute('aria-valuenow',String(n));host.setAttribute('aria-valuemax',String(Math.round(p.dur)));}}});
}
function timeline(p){
  const tl=pvDiv('tl','<div class="trk"><div class="fill"></div></div><div class="knob"></div><div class="mtip"></div>');
  const fill=tl.querySelector('.fill'),knob=tl.querySelector('.knob'),tip=tl.querySelector('.mtip');let W=0;
  const upd=()=>{const f=p.dur?clamp(0,p.t/p.dur,1):0;fill.style.transform=`scaleX(${f})`;knob.style.transform=`translateX(${f*W}px)`;};
  const ro=new ResizeObserver(()=>{W=tl.clientWidth;upd();});ro.observe(tl);p.ev.on(k=>{if(k==='time')upd();});
  scrubber(tl,p,(e,t)=>{const r=tl.getBoundingClientRect(),xx=clamp(0,e.clientX-r.left,r.width);tip.style.transform=`translateX(${clamp(24,xx,r.width-24)}px)`;tip.textContent=fmtT(t,p.kind==='video'?2:1);});
  tl.destroy=()=>ro.disconnect();return tl;
}
function waveform(p,peaks){
  const wf=pvDiv('wf'),c1=document.createElement('canvas'),c2=document.createElement('canvas'),ph=pvDiv('ph'),tip=pvDiv('mtip');wf.append(c1,c2,ph,tip);
  let W=0,dr=0;const BAR=3,GAP=2;
  function draw(){dr=0;W=wf.clientWidth;const H=wf.clientHeight;if(!W||!H)return;const d=devicePixelRatio||1;
    [c1,c2].forEach((c,i)=>{c.width=Math.round(W*d);c.height=Math.round(H*d);const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
      if(i){const g=x.createLinearGradient(0,0,W,0);g.addColorStop(0,'#8d8bff');g.addColorStop(.5,'#d27bff');g.addColorStop(1,'#ff6d8a');x.fillStyle=g;}else x.fillStyle='rgba(255,255,255,.24)';
      const n=Math.floor(W/(BAR+GAP)),P=peaks;
      for(let b=0;b<n;b++){const a0=Math.floor(b*P.length/n),a1=Math.max(a0+1,Math.floor((b+1)*P.length/n));let m=0;for(let j=a0;j<a1;j++)m=Math.max(m,P[j]);
        const bh=Math.max(2,Math.pow(m,.75)*H*.96);x.beginPath();x.roundRect(b*(BAR+GAP),(H-bh)/2,BAR,bh,BAR/2);x.fill();}});
    upd();}
  function upd(){const f=p.dur?clamp(0,p.t/p.dur,1):0;c2.style.clipPath=`inset(0 ${(1-f)*100}% 0 0)`;ph.style.transform=`translateX(${f*W}px)`;}
  const ro=new ResizeObserver(()=>{if(!dr)dr=requestAnimationFrame(draw);});ro.observe(wf);p.ev.on(k=>{if(k==='time')upd();});
  scrubber(wf,p,(e,t)=>{const r=wf.getBoundingClientRect(),xx=clamp(0,e.clientX-r.left,r.width);tip.style.transform=`translateX(${clamp(24,xx,r.width-24)}px)`;tip.textContent=fmtT(t,1);});
  wf.destroy=()=>{ro.disconnect();cancelAnimationFrame(dr);};return wf;
}
async function mediaViewer(host){
  const isV=host.kind==='video',src=host.media,ext=extOf(host.name),t0=performance.now();
  const m=document.createElement(isV?'video':'audio');m.preload='metadata';if(isV){m.playsInline=true;m.disablePictureInPicture=true;}
  m.src=src.url;
  await new Promise((res,rej)=>{const to=setTimeout(()=>rej(new Error('The file did not start loading.')),30000);
    m.addEventListener('loadedmetadata',()=>{clearTimeout(to);res();},{once:true});m.addEventListener('error',()=>{clearTimeout(to);rej(new Error(mediaErr(m)));},{once:true});})
    .catch(e=>{m.removeAttribute('src');m.load();log.warn('preview','media did not open',{type:ext,bytes:host.size,code:m.error?.code||0});throw e;});
  /* a recording without a duration in its header (some WebM): one seek to the end finds it */
  if(!isFinite(m.duration)){m.currentTime=1e7;await new Promise(r=>{const f=()=>{if(isFinite(m.duration)){m.removeEventListener('durationchange',f);r();}};m.addEventListener('durationchange',f);setTimeout(r,3000);});m.currentTime=0;}
  if(host.dead()){m.removeAttribute('src');m.load();return null;}
  log.info('preview','media opened',{type:ext,bytes:host.size,stream:!!src.stream,ms:Math.round(performance.now()-t0)});
  const p=mediaPlayer(m,isV),view=pvDiv('cview'),parts=[];let wave=null,facts=null,closed=false,tries=0;
  p.ev.on((k,err)=>{if(k==='error')toast('Playback did not start: '+(err?.name||'blocked')+'. Press play again.');});
  /* the stream failed after it opened (the app dropped the token, the file went away): one new token, at the
     same place, twice at most; then a plain message */
  m.addEventListener('error',async()=>{if(closed)return;
    if(!src.reopen||tries>=2){toast('Playback stopped: the file could not be read.',4000);log.warn('preview','media stopped',{type:ext,code:m.error?.code||0});return;}
    tries++;const at=m.currentTime,was=!m.paused;
    try{const u=await src.reopen();if(closed)return;m.addEventListener('loadedmetadata',()=>{m.currentTime=at;if(was)p.play();m.addEventListener('canplay',()=>{tries=0;},{once:true});},{once:true});m.src=u;log.info('preview','media reopened',{type:ext});}
    catch{if(!closed)toast('Playback stopped: the file could not be read.',4000);}});
  let content;
  if(isV){content=pvDiv('vidv');const g=pvDiv('glyph');content.append(m,g);content.tabIndex=0;content.setAttribute('aria-label','Video, '+m.videoWidth+' by '+m.videoHeight);
    content.addEventListener('click',()=>{p.toggle();if(pvRM())return;g.innerHTML=pic(p.playing?'play':'pause');g.classList.remove('go');void g.offsetWidth;g.classList.add('go');});}
  else{content=pvDiv('audv');content.tabIndex=0;content.setAttribute('aria-label','Audio');
    content.innerHTML=`<div class="au-head"><div class="au-art">${pic('wave')}</div><div class="au-t"><b></b><span></span></div><div class="au-time"><b>0:00.0</b><span></span></div></div>`;
    content.querySelector('.au-t b').textContent=host.name;content.querySelector('.au-t span').textContent=ext.toUpperCase()+' audio  ·  '+fmtSize(host.size);
    content.querySelector('.au-time span').textContent='of '+fmtT(p.dur,1);
    const tb=content.querySelector('.au-time b');let last='';p.ev.on(k=>{if(k==='time'){const s=fmtT(p.t,1);if(s!==last){last=s;tb.textContent=s;}}});
    const strip=timeline(p);parts.push(strip);content.append(strip);
    /* the waveform replaces the plain timeline once its peaks are in. A WAV's header comes first (its sample
       rate shows even for huge files); files over waveCap, or that would decode to over WAVE_DECODED, keep the
       timeline with a note */
    const note=pvDiv('au-note');note.hidden=true;content.append(note);
    (async()=>{try{
        const r=await FS.bytes(host.path,65536,true).catch(()=>null),head=r?.kind==='bytes'?r.bytes:null;if(host.dead())return;
        if(ext==='wav'){facts=wavFacts(head);v.ev.emit('wave');}
        const cost=waveCost(m.duration,facts||audioFacts(head,ext));
        if(!(cost<=WAVE_DECODED)||host.size>waveCap(host.name)){note.textContent='Too long for a waveform here: the timeline moves through it.';note.hidden=false;
          log.info('preview','waveform skipped',{type:ext,bytes:host.size});return;}
        const b=await src.read?.();if(!b||host.dead())return;const t1=performance.now();
        const pk=await audioPeaks(b,host.dead);if(!pk||host.dead())return;
        wave=pk;const wf=waveform(p,pk.peaks);parts.push(wf);strip.replaceWith(wf);v.ev.emit('wave');
        log.info('preview','waveform drawn',{type:ext,bytes:b.length,ms:Math.round(performance.now()-t1)});}
      catch(e){log.warn('preview','no waveform',{type:ext,bytes:host.size,reason:e?.name||'Error'});}})();}
  view.append(content);
  /* the floating capsule */
  const cap=pvDiv('cap'),play=ibtn('play','Play (Space)'),loop=ibtn('loop','Loop (L)'),mute=ibtn('vol','Mute (M)'),speed=document.createElement('button'),vol=document.createElement('input');
  speed.className='txt';speed.dataset.tip='Speed';speed.setAttribute('aria-label','Playback speed');
  vol.type='range';vol.className='rg';vol.min=0;vol.max=100;vol.value=100;vol.setAttribute('aria-label','Volume');
  play.onclick=()=>p.toggle();loop.onclick=()=>p.setLoop(!p.loop);mute.onclick=()=>p.setMuted(!p.muted);speed.onclick=()=>p.setRate(RATES[(RATES.indexOf(p.rate)+1)%RATES.length]||1);
  vol.oninput=()=>p.setVolume(vol.value/100);
  const back=ibtn(isV?'stepb':'back5',isV?'Previous frame (,)':'Back 1 second'),fwd=ibtn(isV?'stepf':'fwd5',isV?'Next frame (.)':'Forward 1 second');
  back.onclick=()=>isV?p.step(-1):p.seek(p.t-1);fwd.onclick=()=>isV?p.step(1):p.seek(p.t+1);
  if(isV){const c1=document.createElement('span'),c2=document.createElement('span'),tl=timeline(p);parts.push(tl);c1.className=c2.className='ct';
    let last='';p.ev.on(k=>{if(k==='time'){const s=fmtT(p.t);if(s!==last){last=s;c1.textContent=s;}}});c1.textContent=fmtT(0);c2.textContent=fmtT(p.dur);
    cap.append(play,back,fwd,c1,tl,c2,csep(),speed,loop,mute,vol);}
  else cap.append(back,play,fwd,csep(),speed,loop,mute,vol);
  view.append(cap);const ah=autoHide(view,cap,()=>p.playing);
  const upd={state:()=>{play.innerHTML=pic(p.playing?'pause':'play');const l=p.playing?'Pause (Space)':'Play (Space)';play.dataset.tip=l;play.setAttribute('aria-label',l);if(!p.playing)ah.show();},
    loop:()=>loop.setAttribute('aria-pressed',String(p.loop)),rate:()=>{speed.textContent=rateTxt(p.rate);speed.setAttribute('aria-pressed',String(p.rate!==1));},
    vol:()=>{const off=p.muted||p.volume===0;mute.innerHTML=pic(off?'mute':'vol');mute.setAttribute('aria-pressed',String(p.muted));const val=Math.round(p.muted?0:p.volume*100);vol.value=val;vol.style.setProperty('--p',val+'%');}};
  p.ev.on(k=>upd[k]?.());Object.values(upd).forEach(f=>f());
  const v={type:isV?'video':'audio',el:view,ev:pvEmitter(),p,
    get facts(){return facts;},get wave(){return wave;},
    stat:()=>isV?`${m.videoWidth} x ${m.videoHeight}  ·  ${fmtT(p.dur)}  ·  ${fmtSize(host.size)}`:`${fmtT(p.dur)}  ·  ${ext.toUpperCase()}  ·  ${fmtSize(host.size)}`,
    inspector:()=>mediaInspector(v,host,isV,m,src),
    /* keys: file.play file.seek file.frame file.loop file.mute */
    key(e){const k=e.key;if(e.ctrlKey||e.metaKey||e.altKey)return false;
      if((k===' '&&e.target.tagName!=='BUTTON'&&e.target.tagName!=='INPUT')||k==='k'||k==='K'){p.toggle();return true;}
      if((k==='ArrowLeft'||k==='ArrowRight')&&e.target.getAttribute?.('role')!=='slider'&&e.target.tagName!=='INPUT'){p.seek(p.t+(k==='ArrowLeft'?-5:5));return true;}
      if(k===','||k==='.'){isV?p.step(k===','?-1:1):p.seek(p.t+(k===','?-.1:.1));return true;}
      if(k==='l'||k==='L'){p.setLoop(!p.loop);return true;}if(k==='m'||k==='M'){p.setMuted(!p.muted);return true;}
      return false;},
    destroy(){closed=true;p.destroy();ah.destroy();parts.forEach(x=>x.destroy?.());}};
  view.addEventListener('keydown',e=>{if(v.key(e)){e.preventDefault();e.stopPropagation();ah.show();}});
  return v;
}
function mediaInspector(v,host,isV,m,src){
  const P=pvDiv(),p=v.p,ext=extOf(host.name);
  if(isV){const dl=pvDiv();P.append(dl);let lf=-2;
    const draw=()=>{dl.innerHTML=`<div class="is-h">Video<span class="r">${esc(ext.toUpperCase())}</span></div>`+kvHtml([['Frame size',`${m.videoWidth} x ${m.videoHeight}`],['Duration',fmtT(p.dur,2)],
      ['Frame rate',p.fps?`${nf(p.fps)} fps`:'Measured while it plays'],['Current frame',`${p.frame+1}`],['File size',fmtSize(host.size)],['Loading',src.stream?'Streamed from disk':'Read whole'],['Path',host.path]]);};
    draw();p.ev.on(k=>{if(k==='fps')draw();if(k==='time'&&p.frame!==lf){lf=p.frame;const dd=dl.querySelectorAll('dd')[3];if(dd)dd.textContent=String(lf+1);}});
    P.append(pvDiv('is-sum','Plays mp4 (H.264, AV1), webm (VP8, VP9, AV1) and mov (H.264). Space plays, comma and period step one frame.'));}
  else{const dl=pvDiv();P.append(dl);
    const draw=()=>{const f=v.facts,w=v.wave;dl.innerHTML=`<div class="is-h">Audio<span class="r">${esc(ext.toUpperCase())}</span></div>`+kvHtml([['Duration',fmtT(p.dur,2)],
      f&&['Sample rate',`${nf(f.sr/1000)} kHz`],(f||w)&&['Channels',String(f?.ch||w.ch)],f&&['Bit depth',f.bits+'-bit'],w&&['Peak',w.peakDb.toFixed(1)+' dBFS'],w&&['Loudness (RMS)',w.rmsDb.toFixed(1)+' dBFS'],
      ['File size',fmtSize(host.size)],['Loading',src.stream?'Streamed from disk':'Read whole'],['Path',host.path]]);};
    draw();v.ev.on(k=>{if(k==='wave')draw();});
    P.append(pvDiv('is-sum','Plays mp3, wav, ogg, m4a and flac. Speed keeps the pitch. Files over '+fmtSize(waveCap(host.name))+' show a plain timeline instead of a waveform.'));}
  return P;
}

