/* ==================== viewers ==================== */
const scrollIntoPanel=(b,sc,pad)=>{if(!b||!sc)return;const br=b.getBoundingClientRect(),sr=sc.getBoundingClientRect();if(br.top<sr.top||br.bottom>sr.bottom)sc.scrollTo({top:sc.scrollTop+br.top-sr.top-pad,behavior:pvBeh()});};

async function pdfViewer(host){
  const lib=await pdfLib();if(host.dead())return null;
  const t0=performance.now(),task=lib.getDocument({data:host.bytes.slice(),verbosity:0,disableWorkerRendering:true,enableXfa:false,isEvalSupported:false});
  let doc;try{doc=await task.promise;}catch(e){task.destroy();throw e;}
  if(host.dead()){task.destroy();return null;}
  const N=doc.numPages,first=(await doc.getPage(1)).getViewport({scale:1}),W0=first.width,H0=first.height;
  const ev=pvEmitter(),el=pvDiv('pdfv');el.tabIndex=0;el.setAttribute('aria-label','PDF pages');
  let h='';for(let i=0;i<N;i++)h+=`<div class="pg" data-p="${i}" style="--pw:${W0}px;--ph:${H0}px"></div>`;el.innerHTML=h;
  const P=[...el.children].map(e=>({el:e,w:W0,h:H0,drawn:0,canvas:null,layer:null,tl:null,task:null,marked:null,marks:null}));
  let dead=false,mode='auto',page=0,q='',hits=[],cur=-1,gen=0,pend=-1,searching=false,lt=0,busy=false;const vis=new Set(),texts=[],offs=[];
  const fitW=()=>Math.max(.25,(el.clientWidth-44)/W0);
  const target=()=>mode==='fit'?fitW():mode==='auto'?Math.min(1,fitW()):null;
  const later=()=>{clearTimeout(lt);lt=setTimeout(pump,120);};
  const Z=sval(1,(z,done)=>{const ax=(el.scrollLeft+el.clientWidth/2)/Math.max(1,el.scrollWidth),ay=(el.scrollTop+el.clientHeight/2)/Math.max(1,el.scrollHeight);
    el.style.setProperty('--z',z);el.scrollTop=ay*el.scrollHeight-el.clientHeight/2;el.scrollLeft=ax*el.scrollWidth-el.clientWidth/2;if(done)later();},{response:.36,eps:.0005});
  const ro=new ResizeObserver(()=>{const t=target();if(t!=null&&el.clientWidth&&Math.abs(t-Z.target)>.001)Z.jump(t);ev.emit('zoom');});ro.observe(el);
  /* only pages near the view are drawn (nearest to the current page first), at most 14 kept */
  const io=new IntersectionObserver(es=>{for(const e of es){const i=+e.target.dataset.p;if(e.isIntersecting)vis.add(i);else vis.delete(i);}later();},{root:el,rootMargin:'60% 0px'});
  P.forEach(p=>io.observe(p.el));
  const onVis=()=>{if(!document.hidden)later();};document.addEventListener('visibilitychange',onVis);
  async function pump(){
    if(busy||dead||document.hidden)return;const z=Z.target;
    const i=[...vis].sort((a,b)=>Math.abs(a-page)-Math.abs(b-page)).find(k=>P[k].drawn!==z);
    if(i==null){trim();return;}
    busy=true;try{await draw(i,z);}catch(e){if(!dead&&e?.name!=='RenderingCancelledException'){log.warn('preview','pdf page failed',{reason:e?.name||'Error'});P[i].drawn=z;}}finally{busy=false;}
    if(!dead)setTimeout(pump,0);}
  async function draw(i,z){const pg=P[i],page=await doc.getPage(i+1);if(dead)return;
    const v1=page.getViewport({scale:1});
    if(v1.width!==pg.w||v1.height!==pg.h){pg.w=v1.width;pg.h=v1.height;pg.el.style.setProperty('--pw',pg.w+'px');pg.el.style.setProperty('--ph',pg.h+'px');}
    const s=Math.min(z*Math.min(2,devicePixelRatio||1),Math.sqrt(16e6/(v1.width*v1.height))),vp=page.getViewport({scale:s});
    const c=document.createElement('canvas');c.width=Math.max(1,Math.floor(vp.width));c.height=Math.max(1,Math.floor(vp.height));
    const t=pg.task=page.render({canvas:c,canvasContext:c.getContext('2d'),viewport:vp});await t.promise;pg.task=null;if(dead)return;
    if(pg.canvas)pg.canvas.replaceWith(c);else pg.el.prepend(c);pg.canvas=c;pg.drawn=z;pg.el.classList.add('drawn');
    if(!pg.layer){const tl=pvDiv('textLayer');pg.el.append(tl);const layer=new lib.TextLayer({textContentSource:page.streamTextContent(),container:tl,viewport:v1});
      await layer.render();if(dead)return;pg.tl=tl;pg.layer=layer;pg.marked=null;mark(i);}}
  function trim(){const drawn=P.filter(p=>p.canvas);if(drawn.length<=14)return;
    for(const [i,p] of P.entries()){if(!p.canvas||vis.has(i))continue;p.canvas.remove();p.canvas=null;p.tl?.remove();p.tl=null;p.layer=null;p.marked=null;p.marks=null;p.drawn=0;p.el.classList.remove('drawn');}}
  /* the current page: the one at the middle of the view, or the last one once the view reaches the end */
  let sr=0;el.addEventListener('scroll',()=>{if(sr)return;sr=requestAnimationFrame(()=>{sr=0;const y=el.scrollTop+el.clientHeight*.5;let a=0,b=N-1;
    if(el.scrollTop+el.clientHeight>=el.scrollHeight-2)a=N-1;else while(a<b){const m=(a+b+1)>>1;if(P[m].el.offsetTop<=y)a=m;else b=m-1;}
    if(a!==page){page=a;ev.emit('page');}});},{passive:true});
  /* search: each page's text is its text items joined (a line break after the items that end a line), so a
     match can run across items; hits are marked inside the text layer's spans of the drawn pages */
  async function textOf(i){if(texts[i])return texts[i];const tc=await (await doc.getPage(i+1)).getTextContent();let s='';const st=[],strs=[];
    for(const it of tc.items){if(it.str===undefined)continue;st.push(s.length);strs.push(it.str);s+=it.str;if(it.hasEOL)s+='\n';}return texts[i]={s,st,strs};}
  function unmark(i){const pg=P[i];if(pg.marked&&pg.layer){const d=pg.layer.textDivs,s=pg.layer.textContentItemsStr;for(const k of pg.marked)if(d[k])d[k].textContent=s[k];}pg.marked=null;pg.marks=null;}
  function mark(i){const pg=P[i];if(!pg.layer)return;unmark(i);const t=texts[i];if(!t||!hits.length)return;
    const per=new Map();
    for(let j=0;j<hits.length;j++){const hh=hits[j];if(hh.p!==i)continue;let lo=0,hi=t.st.length;while(lo<hi){const m=(lo+hi)>>1;if(t.st[m]<=hh.a)lo=m+1;else hi=m;}
      for(let k=Math.max(0,lo-1);k<t.st.length&&t.st[k]<hh.b;k++){const s0=t.st[k],x=Math.max(hh.a,s0),y=Math.min(hh.b,s0+t.strs[k].length);if(y>x){if(!per.has(k))per.set(k,[]);per.get(k).push([x-s0,y-s0,j]);}}}
    pg.marked=[...per.keys()];pg.marks=new Map();const divs=pg.layer.textDivs;
    for(const [k,rs] of per){const d=divs[k];if(!d)continue;const str=t.strs[k],f=document.createDocumentFragment();let last=0;
      for(const [x,y,j] of rs){if(x<last)continue;f.append(str.slice(last,x));const m=document.createElement('mark');m.className='hit'+(j===cur?' cur':'');m.textContent=str.slice(x,y);f.append(m);
        if(!pg.marks.has(j))pg.marks.set(j,[]);pg.marks.get(j).push(m);last=y;}
      f.append(str.slice(last));d.textContent='';d.append(f);}
    if(pend>=0&&hits[pend]?.p===i)place(pend);}
  function place(j){const hh=hits[j];if(!hh)return;const pg=P[hh.p],ms=pg.marks?.get(j);
    if(!ms){pend=j;el.scrollTo({top:pg.el.offsetTop-16,behavior:'auto'});later();return;}
    pend=-1;for(const m of ms){m.classList.remove('cur');void m.offsetWidth;m.classList.add('cur');}
    const r=ms[0].getBoundingClientRect(),er=el.getBoundingClientRect();
    const left=(r.left<er.left+20||r.right>er.right-20)?el.scrollLeft+r.left-er.left-el.clientWidth/2:el.scrollLeft;
    /* while the zoom spring runs it sets the scroll every frame, which would stop a smooth scroll: jump then */
    el.scrollTo({top:el.scrollTop+r.top-er.top-el.clientHeight/2,left,behavior:Z.moving?'auto':pvBeh()});}
  const STEPS=[.25,.5,.67,.75,.9,1,1.1,1.25,1.5,1.75,2,2.5,3];
  let tcleanup=null;
  const v={type:'pdf',el,ev,pages:N,
    get page(){return page;},get zoom(){return Z.target;},get mode(){return mode;},get hits(){return hits;},get cur(){return cur;},get query(){return q;},get searching(){return searching;},
    goto(n){n=clamp(0,n,N-1);el.scrollTo({top:P[n].el.offsetTop-16,behavior:Z.moving?'auto':pvBeh()});if(page!==n){page=n;ev.emit('page');}},
    setZoom(z){if(z==='fit'||z==='auto'){mode=z;Z.to(target());}else{mode='num';Z.to(clamp(.25,z,3));}ev.emit('zoom');},
    zoomBy(d){const c=Z.target;v.setZoom(d>0?(STEPS.find(s=>s>c+.001)||3):([...STEPS].reverse().find(s=>s<c-.001)||.25));},
    async search(qq){qq=qq.trim();if(qq===q)return;q=qq;const g=++gen;hits=[];cur=-1;pend=-1;P.forEach((_,i)=>unmark(i));
      if(!q){searching=false;ev.emit('search');return;}
      searching=true;ev.emit('search');
      const re=new RegExp(q.split(/\s+/).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+'),'gi'),found=[];
      for(let i=0;i<N&&found.length<5000;i++){let t;try{t=await textOf(i);}catch{continue;}if(g!==gen||dead)return;
        re.lastIndex=0;let m;while((m=re.exec(t.s))&&found.length<5000){if(!m[0].length){re.lastIndex++;continue;}found.push({p:i,a:m.index,b:m.index+m[0].length});}}
      hits=found;searching=false;P.forEach((p,i)=>{if(p.layer)mark(i);});
      if(hits.length)v.focusHit(0,true);ev.emit('search');},
    focusHit(j,quiet){if(!hits.length)return;cur=(j+hits.length)%hits.length;
      for(const p of P)p.marks?.forEach((ms,k)=>{if(k!==cur)ms.forEach(m=>m.classList.remove('cur'));});
      place(cur);if(!quiet)ev.emit('cur');},
    next(){v.focusHit(cur+1);},prev(){v.focusHit(cur-1);},
    hitPage:j=>hits[j].p,
    perPage(){const a=new Array(N).fill(0);for(const x of hits)a[x.p]++;return a;},
    snippet(j){const x=hits[j],t=texts[x.p].s.replace(/\n/g,' '),a=Math.max(0,x.a-38),b=Math.min(t.length,x.b+56);
      return (a?'...':'')+esc(t.slice(a,x.a))+'<b>'+esc(t.slice(x.a,x.b))+'</b>'+esc(t.slice(x.b,b))+(b<t.length?'...':'');},
    /* page thumbnails for the Inspector: drawn small, only near its visible part, one at a time */
    thumbs(sc){const w=pvDiv('thumbs');let hh='';for(let i=0;i<N;i++)hh+=`<button class="th" data-p="${i}" aria-label="Page ${i+1}"><span class="tpg" style="aspect-ratio:${P[i].w}/${P[i].h}"><span class="hc"></span></span>${i+1}</button>`;
      w.innerHTML=hh;const bs=[...w.children],tq=new Set(),done=new Set();let tb=false;
      async function tpump(){if(tb||dead||!INSP.open||document.hidden)return;const i=[...tq].find(k=>!done.has(k));if(i==null)return;tb=true;tq.delete(i);done.add(i);
        try{const pg=await doc.getPage(i+1),v1=pg.getViewport({scale:1}),vp=pg.getViewport({scale:(bs[i].firstChild.clientWidth||150)*Math.min(2,devicePixelRatio||1)/v1.width}),c=document.createElement('canvas');
          c.width=Math.max(1,Math.floor(vp.width));c.height=Math.max(1,Math.floor(vp.height));await pg.render({canvas:c,canvasContext:c.getContext('2d'),viewport:vp}).promise;if(!dead)bs[i].firstChild.prepend(c);}
        catch{}finally{tb=false;}if(!dead)setTimeout(tpump,busy?80:0);}
      const tio=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting)tq.add(+e.target.dataset.p);tpump();},{root:sc,rootMargin:'300px 0px'});bs.forEach(b=>tio.observe(b));
      const upd=()=>bs.forEach((b,i)=>{b.classList.toggle('on',i===page);if(i===page)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');});
      const updHits=()=>{const pp=v.perPage();bs.forEach((b,i)=>{b.querySelector('.hc').textContent=pp[i]||'';});};
      w.addEventListener('click',e=>{const b=e.target.closest('.th');if(b)v.goto(+b.dataset.p);});
      const off=ev.on(k=>{if(k==='page'){upd();if(w.isConnected&&w.offsetParent)scrollIntoPanel(bs[page],sc,40);}if(k==='search')updHits();});
      tcleanup=()=>{tio.disconnect();off();};v.onInsp=tpump;
      upd();updHits();return w;},
    stat(){return `${N} page${N>1?'s':''}  ·  ${fmtSize(host.size)}`;},
    tools(){return [pageBox(v),zoomBox(v)];},
    destroy(){dead=true;ro.disconnect();io.disconnect();Z.stop();clearTimeout(lt);tcleanup?.();document.removeEventListener('visibilitychange',onVis);P.forEach(p=>p.task?.cancel());task.destroy();}};
  log.info('preview','opened',{type:'pdf',bytes:host.size,pages:N,ms:Math.round(performance.now()-t0)});
  return v;
}

/* Word, read-only: mammoth's HTML rebuilt from an allowlist in a fresh document (no scripts, styles,
   event handlers, frames or forms; images only as inline raster data; links only within the document) */
const DOC_TAGS=new Set('P H1 H2 H3 H4 H5 H6 UL OL LI TABLE THEAD TBODY TFOOT TR TD TH STRONG B EM I U S SUB SUP BR A IMG BLOCKQUOTE PRE CODE SPAN DIV CAPTION HR'.split(' '));
const DOC_DROP=/^(SCRIPT|STYLE|IFRAME|FRAME|OBJECT|EMBED|TEMPLATE|NOSCRIPT|SVG|MATH|LINK|META|BASE|FORM|INPUT|BUTTON|TEXTAREA|SELECT|VIDEO|AUDIO|SOURCE|TRACK|CANVAS|PORTAL)$/;
function cleanDocHtml(html){
  const src=new DOMParser().parseFromString(html,'text/html'),out=document.createDocumentFragment();
  const walk=(from,to,depth)=>{if(depth>60)return;for(const n of from.childNodes){
    if(n.nodeType===3){to.append(n.data);continue;}
    if(n.nodeType!==1)continue;const tag=n.tagName;
    if(!DOC_TAGS.has(tag)){if(!DOC_DROP.test(tag))walk(n,to,depth+1);continue;}
    const e=document.createElement(tag.toLowerCase());
    for(const a of ['colspan','rowspan'])if(/^\d{1,3}$/.test(n.getAttribute(a)||''))e.setAttribute(a,n.getAttribute(a));
    if(tag==='IMG'){const s=n.getAttribute('src')||'';if(!/^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i.test(s))continue;e.src=s;e.alt=(n.getAttribute('alt')||'').slice(0,300);e.loading='lazy';e.decoding='async';}
    if(tag==='A'){const hr=n.getAttribute('href')||'';if(/^#[\w.:-]{1,200}$/.test(hr))e.setAttribute('href','#doc-'+hr.slice(1));else if(hr)e.dataset.tip=hr.slice(0,300);}
    if(n.id&&/^[\w.:-]{1,200}$/.test(n.id))e.id='doc-'+n.id;
    walk(n,e,depth+1);to.append(e);}};
  walk(src.body,out,0);return out;
}
async function docViewer(host){
  const m=await pvLib('docx');if(host.dead())return null;const t0=performance.now();
  const r=await m.convertToHtml({arrayBuffer:host.bytes.slice().buffer},{externalFileAccess:false});if(host.dead())return null;
  const ev=pvEmitter(),el=pvDiv('docv');el.tabIndex=0;el.setAttribute('aria-label','Word document, read-only');
  const art=document.createElement('article');art.className='dpage';art.append(cleanDocHtml(r.value));el.append(art);
  if(!art.textContent.trim()&&!art.querySelector('img'))art.append(pvDiv('dempty','This document has no text to show.'));
  const heads=[...art.querySelectorAll('h1,h2,h3')];heads.forEach((x,i)=>{x.id='dh'+i;});
  const outline=heads.map(x=>({id:x.id,level:x.tagName==='H1'?1:2,text:x.textContent.trim()||'(untitled)'}));
  const words=(art.textContent.match(/\S+/g)||[]).length;
  let meta={};try{const core=await unzipEntry(host.bytes,'docProps/core.xml');if(core){const x=new DOMParser().parseFromString(new TextDecoder().decode(core),'application/xml'),g=n=>x.getElementsByTagNameNS('*',n)[0]?.textContent?.trim()||'';
    meta={author:g('creator')||g('lastModifiedBy'),modified:g('modified')};}}catch{}
  let mode='auto',active=outline[0]?.id||null,dead=false;
  const fit=()=>Math.min(1,Math.max(.4,(el.clientWidth-40)/680));
  const Z=sval(1,z=>{const ay=(el.scrollTop+el.clientHeight/2)/Math.max(1,el.scrollHeight);el.style.setProperty('--dz',z);el.scrollTop=ay*el.scrollHeight-el.clientHeight/2;},{response:.36,eps:.0005});
  const ro=new ResizeObserver(()=>{if(mode==='auto'&&el.clientWidth&&Math.abs(fit()-Z.target)>.001)Z.jump(fit());ev.emit('zoom');});ro.observe(el);
  const top=x=>el.scrollTop+x.getBoundingClientRect().top-el.getBoundingClientRect().top;
  /* the current heading is the last one above the top band; a heading picked in the outline stays current while it is
     in view (in a short document, or near the end, the scroll stops before it reaches the top) */
  let sr=0,pick=null;el.addEventListener('scroll',()=>{if(sr||!heads.length)return;sr=requestAnimationFrame(()=>{sr=0;const y=el.scrollTop+80;let a=heads[0].id;for(const x of heads){if(top(x)<=y)a=x.id;else break;}
    if(pick){const p=heads.find(x=>x.id===pick),t=top(p);if(t>=el.scrollTop-4&&t<el.scrollTop+el.clientHeight)a=pick;else pick=null;}
    if(a!==active){active=a;ev.emit('active');}});},{passive:true});
  /* links within the document scroll to their target; nothing navigates the page */
  el.addEventListener('click',e=>{const a=e.target.closest('a');if(!a)return;e.preventDefault();const hr=a.getAttribute('href');if(hr){const t=art.querySelector('#'+CSS.escape(hr.slice(1)));if(t)el.scrollTo({top:top(t)-18,behavior:pvBeh()});}});
  const STEPS=[.5,.67,.75,.9,1,1.1,1.25,1.5,2];
  const v={type:'doc',el,ev,outline,words,meta,
    get active(){return active;},get zoom(){return Z.target;},get mode(){return mode;},
    goto(id){const x=heads.find(y=>y.id===id);if(!x)return;pick=id;el.scrollTo({top:top(x)-18,behavior:pvBeh()});active=id;ev.emit('active');},
    setZoom(z){if(z==='auto'){mode='auto';Z.to(fit());}else{mode='num';Z.to(clamp(.5,z,2));}ev.emit('zoom');},
    zoomBy(d){const c=Z.target;v.setZoom(d>0?(STEPS.find(s=>s>c+.001)||2):([...STEPS].reverse().find(s=>s<c-.001)||.5));},
    stat(){return `Read-only  ·  Word  ·  ${nf(words)} words`;},
    tools(){return [zoomBox(v)];},
    destroy(){dead=true;ro.disconnect();Z.stop();}};
  log.info('preview','opened',{type:'docx',bytes:host.size,ms:Math.round(performance.now()-t0)});
  return v;
}

/* HTML: a sandboxed frame (no allow-same-origin: no access to Helm, its storage or its APIs) with a CSP inside
   the page that blocks every network load; scripts only after "Run scripts" (allow-scripts). In the Helm app the
   frame loads the page from its own origin (helmpreview, served by Rust with the same CSP as a header), since a
   srcdoc frame would inherit the app's script hashes and could never run a script; elsewhere it is a srcdoc. */
/* files: the page is served by the Helm app with its folder (preview.rs), so its CSS, images, fonts and media (and
   scripts, while on) may load from the preview origin, which serves only files of that folder; never the network */
const PV_ORIGINS='http://helmpreview.localhost helmpreview:';
const pvPageUrl=(id,name)=>window.__TAURI__.core.convertFileSrc(id,'helmpreview')+'/'+encodeURIComponent(name||'index.html');
function pvSrcdoc(text,scripts,files){
  /* scripts off: they are taken out too (the sandbox would block them anyway, but noisily). Handler attributes
     go before the page is parsed, since a parsed one counts as a blocked inline handler under Helm's own CSP. */
  if(!scripts){try{for(let was='';was!==text;){was=text;text=text.replace(/(<[a-z][^>]*?)\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,'$1');}
    const d=new DOMParser().parseFromString(text,'text/html');d.querySelectorAll('script,meta[http-equiv="refresh" i]').forEach(x=>x.remove());
    for(const e of d.querySelectorAll('*'))for(const a of [...e.attributes])if(/^on/i.test(a.name)||/^\s*javascript:/i.test(a.value))e.removeAttribute(a.name);
    text=(d.doctype?'<!doctype html>':'')+d.documentElement.outerHTML;}catch{text='';}}
  const o=files?' '+PV_ORIGINS:'';
  const csp=`default-src 'none'; img-src data: blob:${o}; media-src data: blob:${o}; font-src data:${o}; style-src 'unsafe-inline'${o}; script-src ${scripts?"'unsafe-inline'"+o:"'none'"}; form-action 'none'; base-uri 'none'`;
  /* with scripts on, Ctrl+I inside the page still toggles the Inspector: one fixed message to the parent, which
     takes it only from this frame and only toggles the panel (PV_CTRL_I). Keys with Ctrl or Alt go up too, for
     Next and Previous window (PV_KEY) */
  const relay=scripts?`<script>addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&(e.code==='KeyI'||e.key==='i'||e.key==='I')){e.preventDefault();parent.postMessage('${PV_CTRL_I}','*');}else if((e.ctrlKey||e.altKey)&&!e.metaKey){if(e.code==='Tab')e.preventDefault();parent.postMessage({t:'${PV_KEY}',code:e.code,ctrl:e.ctrlKey,alt:e.altKey,shift:e.shiftKey},'*');}},true);<\/script>`:'';
  const meta=`<meta http-equiv="Content-Security-Policy" content="${csp}">`+relay,m=/^\uFEFF?\s*<!doctype[^>]*>/i.exec(text);
  return m?text.slice(0,m[0].length)+meta+text.slice(m[0].length):meta+text;
}
const DEVICES=[[375,'Phone'],[768,'Tablet'],[1280,'Laptop'],[0,'Fill']],PV_CTRL_I='helm-preview:ctrl-i',PV_KEY='helm-preview:key';
function htmlViewer(host){
  const ev=pvEmitter(),el=pvDiv('htv'),text=host.text;
  el.innerHTML=`<div class="hstage"><div class="hdev"></div></div>`;
  const stage=el.querySelector('.hstage'),dev=el.querySelector('.hdev'),fr=document.createElement('iframe');
  /* the frame joins the page only once it has its page (in the app an empty frame would load about:blank first) */
  fr.setAttribute('sandbox','');fr.setAttribute('referrerpolicy','no-referrer');fr.setAttribute('allow','');fr.title=host.name+', sandboxed preview';
  let device=0,scripts=false,scale=1;
  /* the title without parsing the page (its handler attributes would count as blocked inline scripts) */
  const title=(()=>{const m=/<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);if(!m)return '';const t=document.createElement('textarea');t.innerHTML=m[1].slice(0,500);return t.value.trim();})();
  const lines=text.split('\n').length;
  let pid=null,gen=0;const viaApp=IN_TAURI&&!!desktop?.helm?.previewPut;
  async function load(on){const doc=pvSrcdoc(text,on,viaApp&&!!host.path),g=++gen;fr.setAttribute('sandbox',on?'allow-scripts':'');
    if(!viaApp){fr.srcdoc=doc;if(!fr.isConnected)dev.append(fr);return;}
    const drop=id=>{desktop.helm.previewDrop(id).catch(()=>{});};
    try{const id=await desktop.helm.previewPut(doc,on,host.path?FS.parent(host.path):null,host.name);if(g!==gen||dead){drop(id);return;}
      /* at /<id>/<name>, so the page's relative links resolve to /<id>/<path>: files of its folder */
      if(pid)drop(pid);pid=id;fr.src=pvPageUrl(id,host.name);if(!fr.isConnected)dev.append(fr);}
    catch(e){if(g!==gen||dead)return;log.warn('preview','html page not kept',{reason:e?.name||'Error'});fr.remove();
      const m=pvDiv('msg');m.textContent='Cannot show this page. '+String(e?.message||e).slice(0,200);dev.replaceChildren(m);}}
  let dead=false;load(false);
  const avail=()=>({w:Math.max(200,stage.clientWidth-32),h:Math.max(200,stage.clientHeight-32)});
  function layout(w){const a=avail();if(!w)w=a.w;scale=Math.min(1,a.w/w);dev.style.width=w+'px';dev.style.height=(a.h/scale)+'px';dev.style.transform=`scale(${scale})`;}
  const W=sval(0,(w,done)=>{layout(w);if(done)ev.emit('device');},{response:.44,eps:.3});
  const ro=new ResizeObserver(()=>{if(!stage.clientWidth)return;if(!W.moving)W.jump(device||avail().w);});ro.observe(stage);
  const v={type:'html',el,ev,lines,title,files:viaApp&&!!host.path,
    get device(){return device;},get scale(){return scale;},get scripts(){return scripts;},get frameWin(){return fr.contentWindow;},
    setDevice(d){device=d;W.to(d||avail().w);ev.emit('device');},
    setScripts(on){scripts=on;load(on);log.info('preview','html scripts',{on});ev.emit('scripts');},
    stat(){return (scripts?'Sandboxed: scripts on, network off':'Sandboxed: scripts and network off')+(device?`  ·  ${device} px${scale<1?' at '+Math.round(scale*100)+'%':''}`:'');},
    destroy(){dead=true;gen++;ro.disconnect();W.stop();if(pid)desktop.helm.previewDrop(pid).catch(()=>{});pid=null;fr.remove();}};
  log.info('preview','opened',{type:'html',bytes:host.size});
  return v;
}

/* CSV and TSV: quoted fields, doubled quotes and line breaks inside quotes; it pauses every ~12 ms so a big
   file never holds the page */
async function parseDelimited(text,sep,dead){
  const rows=[],n=text.length,S=sep.charCodeAt(0);let row=[],f='',i=text.charCodeAt(0)===0xFEFF?1:0,t=performance.now();
  while(i<n){
    if((i&65535)===0&&performance.now()-t>12){await new Promise(r=>setTimeout(r));if(dead())return null;t=performance.now();}
    const c=text.charCodeAt(i);
    if(c===34&&f===''){let j=i+1,s='';for(;;){const k=text.indexOf('"',j);if(k<0){s+=text.slice(j);j=n;break;}s+=text.slice(j,k);if(text.charCodeAt(k+1)===34){s+='"';j=k+2;}else{j=k+1;break;}}
      f=s;i=j;while(i<n){const d=text.charCodeAt(i);if(d===S||d===10||d===13)break;f+=text[i++];}continue;}
    if(c===S){row.push(f);f='';i++;continue;}
    if(c===10||c===13){row.push(f);f='';rows.push(row);row=[];i+=c===13&&text.charCodeAt(i+1)===10?2:1;continue;}
    let j=i;while(j<n){const d=text.charCodeAt(j);if(d===S||d===10||d===13||d===34&&j===i)break;j++;}
    if(j===i){f+=text[i++];continue;}f+=text.slice(i,j);i=j;}
  if(f!==''||row.length){row.push(f);rows.push(row);}
  return rows;
}
/* what splits a .csv file: Excel writes semicolons where the comma is the decimal sign. Excel's own "sep=;" line says it;
   else the character the first lines hold as often as the header does (outside quotes), the comma unless another does
   better. skip: the length of the sep= line, which is no row */
function csvSep(text){
  const at=text.charCodeAt(0)===0xFEFF?1:0,own=/^"?sep=([,;|\t])"?(?:\r\n|\n|\r|$)/i.exec(text.slice(at,at+12));
  if(own)return{sep:own[1],skip:at+own[0].length};
  const seps=[',',';','\t','|'],end=Math.min(text.length,65536),lines=[];let q=false,n=[0,0,0,0],any=false;
  for(let i=at;i<end&&lines.length<20;i++){const c=text[i];
    if(c==='"')q=!q;else if(!q&&(c==='\n'||c==='\r')){if(any)lines.push(n);n=[0,0,0,0];any=false;continue;}
    else if(!q){const k=seps.indexOf(c);if(k>=0)n[k]++;}
    any=true;}
  if(any&&lines.length<20&&(end===text.length||!lines.length))lines.push(n);
  let best=0,top=0;
  seps.forEach((_,k)=>{const h=lines[0]?.[k];if(!h)return;const same=lines.filter(l=>l[k]===h).length/lines.length;if(same>top){top=same;best=k;}});
  return{sep:seps[best],skip:0};
}
const NUM_RE=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/,DATE_RE=/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/;
/* rows of cell values (the first is the header) into a sheet: column types (text, number, date, true/false) and widths */
function makeSheet(name,rows){
  /* at most SHEET_COLS columns are shown (allCols keeps the real count for the notes) */
  let all=head0(rows);const head=rows[0]||[],body=rows.slice(1);for(let i=0;i<Math.min(body.length,2000);i++)if(body[i].length>all)all=body[i].length;
  const w=Math.max(1,Math.min(SHEET_COLS,all)),cols=[];
  for(let c=0;c<w;c++){let t=null;
    for(const r of body){const x=r[c];if(x==null||x==='')continue;
      const k=typeof x==='number'?'num':typeof x==='boolean'?'bool':x instanceof Date?'date':NUM_RE.test(x)?'num':DATE_RE.test(x)?'date':'text';
      if(t===null)t=k;else if(t!==k){t='text';break;}}
    cols.push({n:head[c]!=null&&String(head[c]).trim()?String(head[c]):'Column '+String.fromCharCode(65+c%26)+(c>=26?Math.floor(c/26):''),t:t||'text'});}
  /* to the second: Excel's times are fractions of a day, so 14:30 can arrive as 14:29:59.999 */
  const iso=d=>{const s=new Date(Math.round(d/1000)*1000).toISOString();return s.slice(11,19)==='00:00:00'?s.slice(0,10):s.slice(0,16).replace('T',' ');};
  const out=body.map((r,i)=>{const o=new Array(w);for(let c=0;c<w;c++){let x=r[c];if(x==null||x===''){o[c]=null;continue;}const t=cols[c].t;
      if(x instanceof Date)x=iso(x);if(t==='num')x=typeof x==='number'?x:+x;else if(t==='bool')x=!!x;else if(t!=='date')x=typeof x==='boolean'?(x?'TRUE':'FALSE'):String(x);o[c]=x;}
    o.i=i;return o;});
  cols.forEach((col,c)=>{let m=col.n.length+3;for(let i=0;i<Math.min(80,out.length);i++){const x=out[i][c];if(x!=null)m=Math.max(m,sheetFmt(x,col.t).length);}col.w=Math.round(clamp(64,m*7.4+28,320));});
  return{name,cols,rows:out,allCols:Math.max(all,w)};
}
const SHEET_COLS=500,head0=rows=>(rows[0]||[]).length;
function sheetFmt(v,t){if(v==null)return '';if(t==='num'&&typeof v==='number')return nf(v);if(t==='bool')return v?'TRUE':'FALSE';return String(v);}
const sheetNum=t=>t==='num';
const TYPE_TAG={text:['ABC','#98989D'],num:['123','#64D2FF'],date:['DATE','#BF5AF2'],bool:['T/F','#FF9F0A']};
const TYPE_NAME={text:'Text',num:'Number',date:'Date',bool:'True or false'};
async function csvBook(host){
  const t0=performance.now(),text=host.text??new TextDecoder().decode(host.bytes);
  const {sep,skip}=host.kind==='tsv'?{sep:'\t',skip:0}:csvSep(text);
  const rows=await parseDelimited(skip?text.slice(skip):text,sep,host.dead);if(!rows)return null;
  if(host.partial&&rows.length>2)rows.pop();
  log.info('preview','opened',{type:host.kind,bytes:host.size,rows:rows.length,partial:host.partial||null,ms:Math.round(performance.now()-t0)});
  return{sheets:[makeSheet(host.name,rows)],csv:true};
}
async function xlsxBook(host){
  const read=await pvLib('xlsx');if(host.dead())return null;const t0=performance.now();
  const all=await read(host.bytes.slice().buffer);if(host.dead())return null;
  log.info('preview','opened',{type:'xlsx',bytes:host.size,sheets:all.length,ms:Math.round(performance.now()-t0)});
  return{sheets:all.map(s=>makeSheet(s.sheet,s.data||[]))};
}
const PAGE_ROWS=1000;
function sheetViewer(host,book){
  const ev=pvEmitter(),el=pvDiv('shv'),multi=book.sheets.length>1;
  const st=book.sheets.map(s=>({shown:Math.min(PAGE_ROWS,s.rows.length),sort:null,filter:null,widths:s.cols.map(c=>c.w),sel:-1,view:null,sx:0,sy:0}));
  let si=0;
  el.innerHTML=`<div class="grid" tabindex="0" role="region"></div>${multi?'<div class="stabs" role="tablist" aria-label="Sheets"></div>':''}`;
  const grid=el.querySelector('.grid'),tabsEl=el.querySelector('.stabs');
  const sh=()=>book.sheets[si],S=()=>st[si];
  function view(){const s=S(),h=sh();if(s.view)return s.view;let r=h.rows;
    if(s.filter&&s.filter.q){const c=s.filter.c,q=s.filter.q.toLowerCase(),t=h.cols[c].t;r=r.filter(x=>sheetFmt(x[c],t).toLowerCase().includes(q));}
    if(s.sort){const c=s.sort.c,d=s.sort.dir,n=sheetNum(h.cols[c].t);r=r.slice().sort((a,b)=>{const x=a[c],y=b[c];if(x==null&&y==null)return a.i-b.i;if(x==null)return 1;if(y==null)return -1;return (n?x-y:String(x).localeCompare(String(y),undefined,{numeric:true}))*d||a.i-b.i;});}
    return s.view=r;}
  const rowsHTML=(rows,a,b,fresh)=>{const cols=sh().cols;let h='';for(let i=a;i<b;i++){const r=rows[i];h+=`<tr${fresh?' class="fresh"':''}><td class="rn">${r.i+2}</td>`;
    for(let c=0;c<cols.length;c++){const t=cols[c].t,x=sheetFmt(r[c],t);h+=`<td class="${sheetNum(t)?'n':''}${c===0?' f':''}"${x.length>14?` data-tip="${esc(x.length>400?x.slice(0,400)+'...':x)}"`:''}>${esc(x)}</td>`;}h+='</tr>';}return h;};
  function moreHTML(){const s=S(),n=view().length,all=sh().rows.length;
    const part=(host.partial?` <span class="part">(first ${fmtSize(host.bytes.length)} of ${fmtSize(host.size)})</span>`:'')+colsNote();
    if(s.shown<n)return `<div class="more"><span>Showing <b>${nf(s.shown)}</b> of <b>${nf(n)}</b> rows${n<all?' (filtered)':''}${part}</span><button class="mini" data-more>Load ${nf(Math.min(PAGE_ROWS,n-s.shown))} more</button></div>`;
    return `<div class="more"><span>${n<all?`<b>${nf(n)}</b> of ${nf(all)} rows match`:`All <b>${nf(n)}</b> rows`}${part}</span></div>`;}
  const colsNote=()=>{const h=sh();return h.allCols>h.cols.length?`<span class="part">, the first <b>${nf(h.cols.length)}</b> of <b>${nf(h.allCols)}</b> columns</span>`:'';};
  const tw=()=>56+S().widths.reduce((a,b)=>a+b,0);
  function render(){const h=sh(),s=S(),rows=view();
    grid.innerHTML=`<table class="sheet" style="width:${tw()}px"><colgroup><col style="width:56px">${h.cols.map((c,i)=>`<col style="width:${s.widths[i]}px"${s.sel===i?' class="sel"':''}>`).join('')}</colgroup>
      <thead><tr><th class="rn">1</th>${h.cols.map((c,i)=>`<th data-c="${i}" class="${sheetNum(c.t)?'n':''}${i===0?' f':''}" data-tip="Sort by ${esc(c.n)}" aria-sort="${s.sort&&s.sort.c===i?(s.sort.dir>0?'ascending':'descending'):'none'}"><span class="hn">${esc(c.n)}</span><span class="so">${pic('sortUp')}</span><span class="rz" data-rz="${i}" data-tip="Drag to resize, double-click to fit"></span></th>`).join('')}</tr></thead>
      <tbody>${rowsHTML(rows,0,Math.min(s.shown,rows.length))}</tbody></table>${moreHTML()}`;
    grid.setAttribute('aria-label',h.name+', '+nf(rows.length)+' rows');
    if(tabsEl)tabsEl.innerHTML=book.sheets.map((x,i)=>`<button role="tab" aria-pressed="${i===si}" aria-selected="${i===si}" data-s="${i}">${esc(x.name)}</button>`).join('')+`<span class="rc">${nf(sh().rows.length)} rows</span>`;}
  grid.addEventListener('click',e=>{
    if(e.target.closest('[data-more]')){v.loadMore();return;}
    const th=e.target.closest('th[data-c]');if(!th||e.target.closest('.rz'))return;
    const c=+th.dataset.c,s=S(),first=sheetNum(sh().cols[c].t)?-1:1;const dir=!s.sort||s.sort.c!==c?first:s.sort.dir===first?-first:0;
    v.sort(c,dir);v.select(c);});
  grid.addEventListener('pointerdown',e=>{const rz=e.target.closest('.rz');if(!rz||e.button!==0)return;e.preventDefault();
    const c=+rz.dataset.rz,s=S(),x0=e.clientX,w0=s.widths[c],col=grid.querySelectorAll('col')[c+1],tbl=grid.querySelector('table');
    rz.setPointerCapture(e.pointerId);rz.classList.add('on');grid.classList.add('resizing');
    const mv=e2=>{s.widths[c]=Math.round(clamp(48,w0+e2.clientX-x0,640));col.style.width=s.widths[c]+'px';tbl.style.width=tw()+'px';};
    const up=()=>{rz.removeEventListener('pointermove',mv);rz.removeEventListener('pointerup',up);rz.removeEventListener('pointercancel',up);rz.classList.remove('on');grid.classList.remove('resizing');};
    rz.addEventListener('pointermove',mv);rz.addEventListener('pointerup',up);rz.addEventListener('pointercancel',up);});
  /* keys: file.fit */
  grid.addEventListener('dblclick',e=>{const rz=e.target.closest('.rz');if(!rz)return;const c=+rz.dataset.rz,s=S(),t=sh().cols[c].t,rows=view();
    let m=sh().cols[c].n.length+2;for(let i=0;i<Math.min(s.shown,rows.length);i++)m=Math.max(m,sheetFmt(rows[i][c],t).length);
    s.widths[c]=Math.round(clamp(56,m*7.6+28,520));grid.querySelectorAll('col')[c+1].style.width=s.widths[c]+'px';grid.querySelector('table').style.width=tw()+'px';});
  tabsEl?.addEventListener('click',e=>{const b=e.target.closest('[data-s]');if(b)v.setSheet(+b.dataset.s);});
  const v={type:'sheet',el,ev,book,
    get sheets(){return book.sheets;},get si(){return si;},get sheet(){return sh();},get state(){return S();},
    info(){const s=S(),n=view().length;return{shown:Math.min(s.shown,n),total:n,all:sh().rows.length,sort:s.sort,filter:s.filter,cols:sh().cols};},
    setSheet(i){if(i===si)return;S().sx=grid.scrollLeft;S().sy=grid.scrollTop;si=i;render();grid.scrollLeft=S().sx;grid.scrollTop=S().sy;ev.emit('sheet');ev.emit('rows');},
    sort(c,dir){const s=S(),x=grid.scrollLeft;s.sort=dir?{c,dir}:null;s.view=null;s.shown=Math.min(PAGE_ROWS,view().length);render();grid.scrollLeft=x;grid.scrollTop=0;ev.emit('rows');},
    filter(c,q){const s=S();s.filter=q?{c,q}:null;s.view=null;s.shown=Math.min(PAGE_ROWS,view().length);const x=grid.scrollLeft;render();grid.scrollLeft=x;grid.scrollTop=0;ev.emit('rows');},
    select(c){const s=S();s.sel=c;grid.querySelectorAll('col').forEach((x,i)=>x.classList.toggle('sel',i-1===c));ev.emit('select');},
    loadMore(){const s=S(),rows=view(),a=s.shown;if(a>=rows.length)return;s.shown=Math.min(rows.length,a+PAGE_ROWS);
      grid.querySelector('tbody').insertAdjacentHTML('beforeend',rowsHTML(rows,a,s.shown,!pvRM()));grid.querySelector('.more').outerHTML=moreHTML();ev.emit('rows');},
    stats(c){const rows=view(),t=sh().cols[c].t;
      if(sheetNum(t)){let sum=0,mn=Infinity,mx=-Infinity,n=0;for(const r of rows){const x=r[c];if(x==null)continue;sum+=x;n++;if(x<mn)mn=x;if(x>mx)mx=x;}return{t,n,sum,avg:n?sum/n:0,min:mn,max:mx};}
      const cnt=new Map();let n=0;for(const r of rows){const x=r[c];if(x==null)continue;n++;cnt.set(x,(cnt.get(x)||0)+1);}
      const top=[...cnt].sort((a,b)=>b[1]-a[1]).slice(0,4);
      if(t==='date'){let mn=null,mx=null;for(const k of cnt.keys()){if(mn===null||k<mn)mn=k;if(mx===null||k>mx)mx=k;}return{t,n,distinct:cnt.size,min:mn,max:mx,top};}
      return{t,n,distinct:cnt.size,top};},
    stat(){const i=v.info();let s=i.shown<i.total?`Showing ${nf(i.shown)} of ${nf(i.total)} rows`:`${nf(i.total)} row${i.total===1?'':'s'}`;
      if(i.filter)s+='  ·  filtered';if(i.sort){const col=i.cols[i.sort.c];s+=`  ·  by ${col.n}, ${sheetNum(col.t)?(i.sort.dir<0?'high to low':'low to high'):(i.sort.dir>0?'A to Z':'Z to A')}`;}
      if(sh().allCols>i.cols.length)s+=`  ·  ${nf(i.cols.length)} of ${nf(sh().allCols)} columns`;
      if(host.partial)s+=`  ·  first ${fmtSize(host.bytes.length)}`;return s;},
    destroy(){}};
  render();
  return v;
}

/* ---- controls in the window's bar ---- */
function pageBox(v){const w=pvDiv('tg');w.setAttribute('role','group');w.setAttribute('aria-label','Pages');
  w.innerHTML=`<button class="ib" data-a="p" data-tip="Previous page" aria-label="Previous page">${pic('u')}</button><span class="pgno"><input aria-label="Page number" inputmode="numeric" spellcheck="false"><span>/ ${v.pages}</span></span><button class="ib" data-a="n" data-tip="Next page" aria-label="Next page">${pic('d')}</button>`;
  const inp=w.querySelector('input'),p=w.querySelector('[data-a=p]'),n=w.querySelector('[data-a=n]');
  const upd=()=>{if(document.activeElement!==inp)inp.value=v.page+1;p.disabled=v.page===0;n.disabled=v.page===v.pages-1;};
  p.onclick=()=>v.goto(v.page-1);n.onclick=()=>v.goto(v.page+1);
  /* keys: file.page */
  inp.addEventListener('keydown',e=>{if(e.key==='Enter'){const x=parseInt(inp.value,10);if(x>=1&&x<=v.pages)v.goto(x-1);inp.blur();}else if(e.key==='Escape'){e.stopPropagation();inp.blur();}});
  inp.addEventListener('focus',()=>inp.select());inp.addEventListener('blur',()=>{inp.value=v.page+1;});
  v.ev.on(k=>{if(k==='page')upd();});upd();return w;}
function zoomBox(v){const w=pvDiv('tg');w.setAttribute('role','group');w.setAttribute('aria-label','Zoom');
  w.innerHTML=`<button class="ib" data-a="o" data-tip="Zoom out" aria-label="Zoom out">${pic('minus')}</button><button class="zl"></button><button class="ib" data-a="i" data-tip="Zoom in" aria-label="Zoom in">${pic('plus')}</button>`;
  const zl=w.querySelector('.zl'),fitName=v.type==='pdf'?'fit':'auto';
  const upd=()=>{zl.textContent=Math.round(v.zoom*100)+'%';zl.dataset.tip=v.mode===fitName?'Actual size':(v.type==='pdf'?'Fit width':'Fit window');zl.setAttribute('aria-label','Zoom '+zl.textContent+'. '+zl.dataset.tip);};
  w.querySelector('[data-a=o]').onclick=()=>v.zoomBy(-1);w.querySelector('[data-a=i]').onclick=()=>v.zoomBy(1);
  zl.onclick=()=>v.setZoom(v.mode===fitName?1:fitName);
  v.ev.on(k=>{if(k==='zoom')upd();});upd();return w;}
function segOf(items,cur,onPick,label){const s=pvDiv('seg');s.setAttribute('role','group');if(label)s.setAttribute('aria-label',label);
  const r=c=>{s.innerHTML='';items.forEach(([val,txt,title])=>{const b=document.createElement('button');b.textContent=txt;if(title)b.dataset.tip=title;b.dataset.v=val;b.setAttribute('aria-pressed',String(val===c));b.onclick=()=>{r(val);onPick(val);};s.append(b);});};
  r(cur);s.set=r;return s;}

/* ---- the Inspector: one panel per type ---- */
function inspPanel(host,v){
  const P=pvDiv('insp-in');
  if(v.inspector){P.append(v.inspector());return P;}
  if(v.type==='pdf'){
    let mode='pages';const tabs=segOf([['pages','Pages'],['search','Search']],mode,m=>{mode=m;draw();},'Inspector');tabs.style.margin='2px 2px 8px';
    const box=pvDiv();P.append(tabs,box);const th=v.thumbs(P);
    const sw=pvDiv();sw.innerHTML=`<input class="is-in" placeholder="Find in document" aria-label="Find in document" spellcheck="false"><div class="is-sum" aria-live="polite"></div><div class="rl"></div>`;
    const inp=sw.querySelector('input'),sum=sw.querySelector('.is-sum'),rl=sw.querySelector('.rl');let t=0;
    inp.addEventListener('input',()=>{clearTimeout(t);t=setTimeout(()=>v.search(inp.value),110);});
    /* keys: file.next */
    inp.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(t);if(v.query!==inp.value.trim())v.search(inp.value);else e.shiftKey?v.prev():v.next();}
      else if(e.key==='Escape'&&inp.value){e.stopPropagation();e.preventDefault();inp.value='';v.search('');}});
    const results=()=>{const h=v.hits,pp=v.perPage().filter(Boolean).length;sum.classList.toggle('none',!!v.query&&!v.searching&&!h.length);
      sum.textContent=!v.query?`Type to search all ${nf(v.pages)} page${v.pages>1?'s':''}.`:v.searching?'Searching...':h.length?`${nf(h.length)}${h.length>=5000?'+':''} match${h.length>1?'es':''} on ${pp} page${pp>1?'s':''}`:'No matches';
      let html='',lp=-1;const lim=Math.min(h.length,500);for(let i=0;i<lim;i++){const p=v.hitPage(i);if(p!==lp){html+=`<div class="res-pg">Page ${p+1}</div>`;lp=p;}html+=`<button class="res" data-i="${i}"${i===v.cur?' aria-current="true"':''}>${v.snippet(i)}</button>`;}
      if(h.length>lim)html+=`<div class="is-sum">The first ${lim} matches are listed.</div>`;rl.innerHTML=html;};
    const curOnly=()=>{rl.querySelectorAll('.res').forEach(b=>{if(+b.dataset.i===v.cur){b.setAttribute('aria-current','true');if(mode==='search')scrollIntoPanel(b,P,80);}else b.removeAttribute('aria-current');});
      if(v.hits.length)sum.textContent=`${nf(v.cur+1)} of ${nf(v.hits.length)} matches`;};
    rl.addEventListener('click',e=>{const b=e.target.closest('.res');if(b)v.focusHit(+b.dataset.i);});
    v.ev.on(k=>{if(k==='search')results();if(k==='cur')curOnly();});results();
    function draw(){box.replaceChildren(mode==='pages'?th:sw);if(mode==='search')requestAnimationFrame(()=>inp.focus({preventScroll:true}));else v.onInsp?.();}
    draw();P.openSearch=()=>{tabs.set('search');mode='search';draw();};
  }
  else if(v.type==='sheet'){
    const draw=()=>{const i=v.info(),s=v.state,sel=s.sel>=0?s.sel:0,col=i.cols[sel];
      let h=`<div class="is-h">${host.kind==='xlsx'?'Sheets':'File'}<span class="r">${v.sheets.length}</span></div><div class="is-list">${v.sheets.map((x,k)=>`<button class="is-item" data-s="${k}"${k===v.si?' aria-current="true"':''}><span class="t">${esc(x.name)}</span><span class="r">${nf(x.rows.length)} rows</span></button>`).join('')}</div>`;
      if(host.partial)h+=`<div class="is-sum">Only the first ${fmtSize(host.bytes.length)} of ${fmtSize(host.size)} is shown. Open it in its app for the rest.</div>`;
      h+=`<div class="is-h">Columns<span class="r">${v.sheet.allCols>i.cols.length?`${nf(i.cols.length)} of ${nf(v.sheet.allCols)}`:i.cols.length}</span></div><div class="is-list">${i.cols.map((c,k)=>{const tag=TYPE_TAG[c.t];const note=[i.filter&&i.filter.c===k?'Filtered':'',i.sort&&i.sort.c===k?(i.sort.dir>0?'Ascending':'Descending'):''].filter(Boolean).join(', ');
        return `<button class="is-item" data-c="${k}"${k===sel?' aria-current="true"':''}><span class="tt" style="--c:${tag[1]}">${tag[0]}</span><span class="t">${esc(c.n)}</span>${note?`<span class="r">${note}</span>`:''}</button>`;}).join('')}</div>`;
      if(col){const stt=v.stats(sel),num=sheetNum(col.t);
        h+=`<div class="is-h"><span class="t">${esc(col.n)}</span><span class="r">${TYPE_NAME[col.t]}</span></div><dl class="kv">`;
        if(num)h+=`<dt>Values</dt><dd>${nf(stt.n)}</dd>${stt.n?`<dt>Sum</dt><dd>${nf(stt.sum)}</dd><dt>Average</dt><dd>${nf(Math.round(stt.avg*100)/100)}</dd><dt>Min</dt><dd>${nf(stt.min)}</dd><dt>Max</dt><dd>${nf(stt.max)}</dd>`:''}`;
        else h+=`<dt>Values</dt><dd>${nf(stt.n)}</dd><dt>Distinct</dt><dd>${nf(stt.distinct)}</dd>${col.t==='date'&&stt.min?`<dt>Earliest</dt><dd>${esc(stt.min)}</dd><dt>Latest</dt><dd>${esc(stt.max)}</dd>`:''}`;
        h+='</dl>';
        if(!num&&col.t!=='date'&&stt.top.length&&stt.distinct<stt.n){const mx=stt.top[0][1];h+=`<div class="top3">${stt.top.map(([k,n])=>`<div><i style="width:${Math.max(4,n/mx*60)}px"></i><span>${esc(sheetFmt(k,col.t))}</span><em>${nf(n)}</em></div>`).join('')}</div>`;}
        const sd=i.sort&&i.sort.c===sel?i.sort.dir:0,lo=num?'Low to high':'A to Z',hi=num?'High to low':'Z to A';
        h+=`<div class="is-h">Sort and filter</div><div class="is-row"><div class="seg" role="group" aria-label="Sort"><button data-sort="1" aria-pressed="${sd===1}">${lo}</button><button data-sort="-1" aria-pressed="${sd===-1}">${hi}</button><button data-sort="0" aria-pressed="${!sd}">None</button></div></div>`;
        h+=`<div class="is-row"><input class="is-in" data-filter placeholder="${esc(col.n)} contains..." aria-label="Filter ${esc(col.n)}" spellcheck="false" value="${i.filter&&i.filter.c===sel?esc(i.filter.q):''}"></div><div class="is-sum">${i.filter?`${nf(i.total)} of ${nf(i.all)} rows match`:`${nf(i.all)} rows`}</div>`;}
      const sy=P.scrollTop,a=document.activeElement,foc=a&&P.contains(a)&&a.matches('[data-filter]'),cpos=foc?a.selectionStart:0;
      P.innerHTML=h;P.scrollTop=sy;P.dataset.sel=sel;
      if(foc){const fi=P.querySelector('[data-filter]');fi.focus({preventScroll:true});fi.setSelectionRange(cpos,cpos);}};
    let ft=0;
    P.addEventListener('click',e=>{const s=e.target.closest('[data-s]'),cl=e.target.closest('[data-c]'),so=e.target.closest('[data-sort]');
      if(s)v.setSheet(+s.dataset.s);else if(cl)v.select(+cl.dataset.c);else if(so)v.sort(+P.dataset.sel,+so.dataset.sort);});
    P.addEventListener('input',e=>{if(!e.target.matches('[data-filter]'))return;clearTimeout(ft);const q=e.target.value.trim(),c2=+P.dataset.sel;ft=setTimeout(()=>v.filter(c2,q),140);});
    /* keys: file.clear */
    P.addEventListener('keydown',e=>{if(e.key==='Escape'&&e.target.matches('[data-filter]')&&e.target.value){e.stopPropagation();e.preventDefault();e.target.value='';v.filter(+P.dataset.sel,'');}});
    v.ev.on(k=>{if(k==='sheet'||k==='rows'||k==='select')draw();});draw();
  }
  else if(v.type==='doc'){
    const when=v.meta.modified&&!isNaN(Date.parse(v.meta.modified))?new Date(v.meta.modified).toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric'}):'';
    P.innerHTML=`<div class="is-h">Outline<span class="r">${v.outline.length||''}</span></div>${v.outline.length?`<div class="is-list ol">${v.outline.map(o=>`<button class="is-item${o.level>1?' l2':''}" data-id="${o.id}"><span class="t">${esc(o.text)}</span></button>`).join('')}</div>`:'<div class="is-sum">No headings in this document.</div>'}
      <div class="is-h">Document</div><dl class="kv"><dt>Kind</dt><dd>Word (.docx)</dd><dt>Words</dt><dd>${nf(v.words)}</dd>${v.meta.author?`<dt>Author</dt><dd>${esc(v.meta.author)}</dd>`:''}${when?`<dt>Modified</dt><dd>${esc(when)}</dd>`:''}<dt>Size</dt><dd>${fmtSize(host.size)}</dd></dl>
      <div class="is-sum">Converted for reading. Open it in Word to edit or to see tracked changes.</div>`;
    const upd=()=>P.querySelectorAll('[data-id]').forEach(b=>{if(b.dataset.id===v.active)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');});
    P.addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b)v.goto(b.dataset.id);});v.ev.on(k=>{if(k==='active')upd();});upd();
  }
  else if(v.type==='html'){
    const draw=()=>{const a=document.activeElement,had=a&&P.contains(a)?(a.dataset.w??(a.matches('[data-sw]')?'sw':null)):null;
      P.innerHTML=`<div class="is-h">Device width</div><div class="devs">${DEVICES.map(([w,n])=>`<button class="dev" data-w="${w}" aria-pressed="${v.device===w}"><b>${n}</b><span>${w?w+' px':'window'}</span></button>`).join('')}</div>
      <div class="is-sum">${v.device?`${v.device} px wide${v.scale<1?`, scaled to ${Math.round(v.scale*100)}% to fit`:''}`:'The page fills the window.'}</div>
      <div class="is-h">Sandbox</div><button class="sw" role="switch" aria-checked="${v.scripts}" data-sw>Run scripts<span class="switch" aria-hidden="true"></span></button>
      <div class="is-fixed">Network<span>blocked</span></div><div class="is-fixed">Cookies and storage<span>blocked</span></div><div class="is-fixed">Forms and pop-ups<span>blocked</span></div>
      <div class="is-sum">${v.files?`Files in its folder (CSS, images, fonts, media${v.scripts?', scripts':''}) load. Nothing loads from the internet, so web fonts and CDN styles do not.`:'Files next to it (CSS, images, scripts) do not load here, so the page may look unstyled.'}</div>
      <div class="is-h">Page</div><dl class="kv">${v.title?`<dt>Title</dt><dd data-tip="${esc(v.title)}">${esc(v.title)}</dd>`:''}<dt>Lines</dt><dd>${nf(v.lines)}</dd><dt>Size</dt><dd>${fmtSize(host.size)}</dd></dl>`;
      if(had!=null)P.querySelector(had==='sw'?'[data-sw]':`[data-w="${had}"]`)?.focus();};
    P.addEventListener('click',e=>{const d=e.target.closest('[data-w]');if(d)v.setDevice(+d.dataset.w);if(e.target.closest('[data-sw]'))v.setScripts(!v.scripts);});
    v.ev.on(k=>{if(k==='device'||k==='scripts')draw();});draw();
  }
  return P;
}
async function makePreview(host){
  if(host.kind==='image')return imageViewer(host);
  if(host.kind==='video'||host.kind==='audio')return mediaViewer(host);
  if(host.kind==='pdf')return pdfViewer(host);
  if(host.kind==='docx')return docViewer(host);
  if(host.kind==='html')return htmlViewer(host);
  const book=host.kind==='xlsx'?await xlsxBook(host):await csvBook(host);
  return book&&!host.dead()?sheetViewer(host,book):null;
}
/* Ctrl+I shows or hides the Inspector (everywhere, remembered); no motion from the keyboard, a spring from the button */
function setInsp(open,from){INSP.open=open;store.set(INSP_KEY,{open});views.forEach(x=>x.inspSync?.(x===from));}
/* the file view the keyboard is in: focus inside a file window, or the peek while the focus is on the page or the sidebar */
function pvFocused(){
  const a=document.activeElement;if(a?.closest?.('.xterm'))return null;
  for(const x of views)if(x.pv&&a&&x.el.contains(a))return x;
  if(peek?.v.pv&&(!a||a===document.body||a.closest?.('#tree,#deck-list,.peek')))return peek.v;
  return null;
}
/* keys: file.inspector file.find */
function pvKey(e){
  if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey)return false;
  const k=e.code==='KeyI'?'i':e.code==='KeyF'?'f':e.key.toLowerCase();if(k!=='i'&&k!=='f')return false;
  const x=hkCovered()?null:pvFocused();if(!x)return false;
  if(k==='i'){e.preventDefault();e.stopPropagation();setInsp(!INSP.open,null);return true;}
  if(x.pv.type!=='pdf')return false;
  e.preventDefault();e.stopPropagation();if(!INSP.open)setInsp(true,null);x.pv.panel?.openSearch?.();return true;
}
addEventListener('message',e=>{if(e.data!==PV_CTRL_I||!e.source)return;
  for(const x of views)if(x.pv?.type==='html'&&x.pv.frameWin===e.source){setInsp(!INSP.open,null);return;}});
/* A frame (a mockup, an HTML preview, a dev page) keeps its clicks and keys to itself. A click into one is seen as
   the page losing the focus to it, so its window comes to the front; with scripts on, the frame's relay sends the
   keys pressed with Ctrl or Alt, and only Next and Previous window act on them, only from the frame with the focus */
addEventListener('blur',()=>setTimeout(()=>{const a=document.activeElement;if(a?.tagName!=='IFRAME')return;
  const el=a.closest('section.tile'),t=el&&tiles.find(x=>x.el===el);if(t&&hkLive(t))bringToFront(t);},0));
addEventListener('message',e=>{const d=e.data,a=document.activeElement;
  if(d?.t!==PV_KEY||a?.tagName!=='IFRAME'||e.source!==a.contentWindow||dialogOpen||PF.el||SH.el||CC.el)return;
  const c=hkOfEvent({ctrlKey:!!d.ctrl,altKey:!!d.alt,shiftKey:!!d.shift,metaKey:false,code:String(d.code),key:''});
  const id=['win.next','win.prev'].find(x=>hkGet(x)===c);if(id)HK_RUN[id]();});
/* Escape in a preview's field with text clears the field (its own handler) instead of closing the peek */
/* keys: file.clear */
const pvEscape=e=>e.key==='Escape'&&!!document.activeElement?.matches?.('.fv input')&&!!document.activeElement.value;
