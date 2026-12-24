/* ==================== Markdown preview ====================
   markdown-it (lib/markdown-it) loads on the first Markdown preview, as the find add-on does (tfLib): Helm's own file,
   never the network. HTML in a file stays text. Links and pictures are the view's business (mdMount): a web link opens
   the browser, a file opens in Helm and never runs, and nothing on a network share is ever touched (reading \\host\x
   sends the user's Windows login to that host). */
let mdLibP=null,mdIt=null;
function mdLib(){
  if(window.markdownit)return Promise.resolve();
  return mdLibP||(mdLibP=new Promise((ok,fail)=>{
    const s=document.createElement('script');s.src='lib/markdown-it/markdown-it.umd.min.js';
    s.onload=()=>window.markdownit?ok():(mdLibP=null,fail(new Error('Markdown library missing')));
    s.onerror=()=>{mdLibP=null;fail(new Error('Markdown library failed to load'));};
    document.head.appendChild(s);
  }));
}
/* a heading's id as GitHub makes it (md- keeps it apart from Helm's own ids) */
const mdSlug=s=>'md-'+s.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu,'').replace(/ /g,'-');
function mdSetup(){
  const md=markdownit({html:false,linkify:true}),R=md.renderer.rules;
  md.linkify.set({fuzzyLink:false,fuzzyEmail:false});
  md.core.ruler.push('helm',state=>{
    const T=state.tokens,used=new Map();
    T.forEach((t,i)=>{if(t.type!=='inline')return;
      const up=T[i-1],li=T[i-2],c=t.children;
      if(up?.type==='heading_open'){
        const id=mdSlug(c.map(x=>x.type==='text'||x.type==='code_inline'?x.content:'').join('')),n=used.get(id)||0;
        used.set(id,n+1);up.attrSet('id',n?id+'-'+n:id);}
      const m=li?.type==='list_item_open'&&c[0]?.type==='text'&&/^\[([ xX])\] /.exec(c[0].content);
      if(m){c[0].content=c[0].content.slice(4);const b=new state.Token('helm_check','input',0);b.meta=m[1]!==' ';c.unshift(b);li.attrJoin('class','task');}});
  });
  R.helm_check=(T,i)=>`<input type="checkbox" disabled${T[i].meta?' checked':''}> `;
  R.fence=(T,i)=>`<pre><code>${hl(T[i].content,(T[i].info.trim().split(/\s+/)[0]||'').toLowerCase())}</code></pre>\n`;
  R.table_open=()=>'<div class="tbl"><table>\n';R.table_close=()=>'</table></div>\n';
  R.image=(T,i,o,env,self)=>{
    const t=T[i],src=t.attrGet('src')||'',alt=self.renderInlineAsText(t.children||[],o,env);
    if(/^data:/i.test(src))return`<img src="${esc(src)}" alt="${esc(alt)}">`;
    if(!/^(https?:|\/\/)/i.test(src))return`<img data-src="${esc(src)}" alt="${esc(alt)}">`;
    /* not loaded: its text, as a link to it unless it is already inside one (a badge) */
    let open=0;for(let k=0;k<i;k++)open+=T[k].type==='link_open'?1:T[k].type==='link_close'?-1:0;
    const text=esc(alt||'image');return open?text:`<a href="${esc(src)}">${text}</a>`;};
  return md;
}
function mdRender(src){
  mdIt||=mdSetup();
  /* settings between --- lines at the top (front matter): a code block */
  const m=/^\uFEFF?---[ \t]*\n((?=\s*(?:#|[\w.-]+[ \t]*:))[\s\S]*?\n)---[ \t]*(?:\n|$)/.exec(src);
  return(m?`<pre><code>${hl(m[1],'yaml')}</code></pre>\n`:'')+mdIt.render(m?src.slice(m[0].length):src);
}
/* where a link or picture in a file of the folder dir points; root: the project's folder, for a path from / (as on
   GitHub). Everything but the web, a file of this PC and a place in the text is none. */
function mdTarget(href,dir,root){
  const none={kind:'none',to:''};let h=(href||'').trim();
  if(!h)return none;
  if(/^https?:\/\//i.test(h))return{kind:'web',to:h};
  try{if(h[0]==='#')return{kind:'hash',to:decodeURIComponent(h.slice(1))};h=decodeURIComponent(h.replace(/[?#].*$/,''));}catch{return none;}
  const win=dir.includes('\\'),drive=win&&/^[a-z]:[\\/]/i.test(h);
  if(!h||/^[\\/]{2}/.test(h)||/[\0-\x1f]/.test(h)||(drive?h.slice(2):h).includes(':'))return none;
  const sep=win?'\\':'/',abs=/^[\\/]/.test(h),base=drive?h.slice(0,2):abs?root||dir:dir;
  /* what .. never climbs out of: the drive, a share the file itself is on, the demo's home */
  const top=/^(?:[\\/]{2}[^\\/]+[\\/][^\\/]+|[a-z]:|~)?/i.exec(base)[0],out=[];
  for(const p of(base.slice(top.length)+sep+(drive?h.slice(2):h)).split(win?/[\\/]+/:/\/+/)){if(p==='..')out.pop();else if(p&&p!=='.')out.push(p);}
  return{kind:'file',to:top+sep+out.join(sep)};
}
/* the preview in box. alive: false once the view shows something else; sized: a picture changed the height */
async function mdMount(box,src,path,alive,sized){
  if(!window.markdownit)try{await mdLib();}catch(e){
    if(!alive())return;log.warn('preview','Markdown library failed',{reason:e.message});
    const p=document.createElement('pre');p.textContent=src;box.replaceChildren(p);return;}
  if(!alive())return;
  box.innerHTML=mdRender(src);
  const at=h=>mdTarget(h,FS.parent(path),rootPath&&within(path,rootPath)?rootPath:null);
  /* a link never moves Helm's own page: every click (the middle button too) is taken here */
  const go=async e=>{const a=e.target.closest('a');if(!a||!box.contains(a))return;e.preventDefault();if(e.button)return;
    const href=a.getAttribute('href')||'';let t=at(href);
    /* this file with a place in it: the place */
    if(t.kind==='file'&&href.includes('#')&&FS.norm(t.to)===FS.norm(path))t=at(href.slice(href.indexOf('#')));
    if(t.kind==='web')openLink(t.to);
    else if(t.kind==='hash'){const el=[...box.querySelectorAll('[id]')].find(x=>x.id==='md-'+t.to.toLowerCase());
      if(el)box.scrollTo({top:box.scrollTop+el.getBoundingClientRect().top-box.getBoundingClientRect().top-8,behavior:RM.matches?'auto':'smooth'});}
    else if(t.kind==='file'){const k=await pathKind(t.to);if(!alive())return;
      if(k==='file')openPeek(t.to,extOf(t.to)==='md'?{tab:'Preview'}:{});else if(k!=='dir')toast('File not found');else if(!sideShow(t.to))toast('This folder is not in the sidebar');}};
  box.onclick=box.onauxclick=go;box.ondragstart=e=>{if(e.target.closest?.('a,img'))e.preventDefault();};
  /* pictures one after another; one that cannot show leaves its text */
  for(const img of box.querySelectorAll('img[data-src]')){
    const t=at(img.dataset.src),ext=extOf(t.to);let url=null;
    if(t.kind==='file'&&IMG_MIME[ext])try{
      if(await pathKind(t.to)==='file'&&alive()){const r=await FS.bytes(t.to,IMG_MAX),d=r.bytes&&imgDims(r.bytes,ext);
        if(r.bytes&&alive()&&!(d&&d.w*d.h>IMG_PIXELS))url=await dataUrl(r.bytes,IMG_MIME[ext]);}}catch{}
    if(!alive())return;
    if(url){img.onload=sized;img.src=url;}else img.replaceWith(Object.assign(document.createElement('span'),{className:'noimg',textContent:img.alt||'image'}));}
}
