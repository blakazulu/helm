/* ==================== picking a mockup inside the team ====================
   A question that has mockups (c.files, each {file, at}: its name for the agent, and where its copy is in the project, '' for one that
   could not be copied) is answered in the team: the one that is looked at large, a small picture of each beside it, and the answers
   under them (docs/superpowers/specs/2026-12-28-team-map-design.md, D2). The card, its buttons and its field are ttAskCard's (part
   3244), which also opens and closes this. What is looked at is kept with the call (T.calls, look), so it is the same one when the
   question is opened again.
   The frames are those of the mockup preview (svPvLoad in part 460, svPvThumb in part 470): a sandbox without allow-same-origin, the page
   through pvSrcdoc, in the app from novapreview and in the demo as srcdoc. The small ones run no scripts */
/* the page of the large one is as wide as a laptop's, and drawn smaller when there is less room */
const TT_PAGE=1280;
/* where the copy of f is, or '' */
const ttCopyAt=f=>f?.at?[TT.cwd,...f.at.split('/')].join(FS.sep):'';
/* p is a mockup the team asks about, or asked: its copy, or the page itself once it is in the project. The team shows them, so the preview does not
   open for one by itself (mockWritten, part 460) */
const ttPickHas=p=>{const T=TT,at=x=>[T.cwd,...x.split('/')].join(FS.sep);return!!T&&[...T.shown||[],...T.agents.flatMap(a=>a.mocked||[])].some(x=>within(p,at(x)));};
/* the one of call c that is looked at: what the user clicked, else the first one that can be shown */
const ttPickOne=c=>{const l=TT.calls.get(c.id)?.look;return c.files.find(f=>f.file===l)||c.files.find(f=>f.at)||c.files[0];};
/* its place among the choices. Only Nova's own question has the mockups as choices; in an agent's own one nothing is guessed: -1 */
const ttChoiceOf=(c,f)=>c.kind==='mockups'?c.tips.indexOf(f.file):-1;
/* its name: the words of its choice, else the file's name, with its folders when two have the same */
function ttPickName(c,f){
  const base=x=>x.split('/').at(-1),i=ttChoiceOf(c,f);return i>=0?c.choices[i]:c.files.filter(o=>base(o.file)===base(f.file)).length>1?f.file:base(f.file);}
/* draws the mockups of call c into host, an element in its card. close() frees every page that was given to the app */
function ttPickMake(host,c){
  const viaApp=IN_TAURI&&!!desktop?.nova?.previewPut,ids=new Set(),x=TT.calls.get(c.id),use=host.closest('.tt-ask').querySelector('.tt-use');let dead=false,gen=0,fr=null,id='';
  host.innerHTML='<div class="tt-big"></div><div class="tt-side"><div class="tt-pis" role="group" aria-label="Mockups"></div><button class="mini" data-g="mock" aria-label="Open full size">Open full size</button></div>';
  const [big,side]=host.children,[list,full]=side.children;
  const drop=i=>{ids.delete(i);desktop.nova.previewDrop(i).catch(()=>{});};
  const frame=title=>{const e=document.createElement('iframe');e.setAttribute('sandbox','');e.setAttribute('referrerpolicy','no-referrer');e.setAttribute('allow','');e.title=title;return e;};
  /* gives frame e the page of f. still: is it wanted by then? Gives the id of its page ('' in the demo), or null when there is nothing to show */
  async function load(e,f,scripts,still){
    const p=ttCopyAt(f);let text='';try{const r=await FS.load(p);text=r.kind==='text'?r.text:'';}catch{}
    if(!still())return null;const doc=pvSrcdoc(text||'<p>Cannot read this file.</p>',scripts,viaApp);e.setAttribute('sandbox',scripts?'allow-scripts':'');
    if(!viaApp){e.srcdoc=doc;return'';}
    try{const i=await desktop.nova.previewPut(doc,scripts,FS.parent(p),baseName(p));if(!still()){drop(i);return null;}ids.add(i);e.src=pvPageUrl(i,baseName(p));return i;}
    catch(err){log.warn('agents','mockup not kept',{reason:err?.name||'Error'});return null;}}
  const fit=()=>{
    const w=big.clientWidth,h=big.clientHeight,box=list.querySelector('.sv-thumb'),k=(box?.clientWidth||0)/1000;
    if(fr&&w){const s=Math.min(1,w/TT_PAGE);fr.style.width=w/s+'px';fr.style.height=h/s+'px';fr.style.transform=s<1?`scale(${s})`:'';}
    if(k)for(const e of list.querySelectorAll('.sv-thumb iframe'))e.style.transform=`scale(${k})`;};
  /* instead of the large one, when it cannot be shown */
  const none=text=>{if(id)drop(id);id='';fr=null;const m=document.createElement('p');m.className='tt-none';m.textContent=text;big.replaceChildren(m);};
  async function show(f){
    const g=++gen,i=ttChoiceOf(c,f),name=ttPickName(c,f),still=()=>!dead&&g===gen;x.look=f.file;
    for(const b of list.children)b.setAttribute('aria-pressed',String(b.dataset.f===f.file));
    full.hidden=!f.at;if(use){use.hidden=i<0;use.dataset.i=String(i);use.lastElementChild.textContent='Use '+name;}
    if(!f.at){none('This mockup could not be copied into your project, so it cannot be shown here.');return;}
    /* the same frame goes on to the next page, so nothing flashes between them. It joins the page only with its first one */
    const e=fr||frame(''),was=id,n=await load(e,f,REAL,still);if(!still())return;if(n===null){none('This mockup cannot be shown.');return;}
    if(was)drop(was);id=n;e.title=name+', mockup';if(fr!==e)big.replaceChildren(fr=e);fit();}
  /* a small one gets its page when it comes into view */
  const io=new IntersectionObserver(l=>{for(const {isIntersecting,target:b} of l)if(isIntersecting){
    io.unobserve(b);const f=c.files.find(f=>f.file===b.dataset.f),e=frame('');e.tabIndex=-1;
    load(e,f,false,()=>!dead).then(n=>{if(n!==null&&!dead){b.firstElementChild.append(e);fit();}});}},{root:list});
  for(const f of c.files){
    const b=document.createElement('button'),name=ttPickName(c,f),base=f.file.split('/').at(-1);b.className='tt-pi';b.dataset.f=f.file;if(name!==f.file)b.dataset.tip=f.file;
    b.innerHTML='<span class="sv-thumb" aria-hidden="true"></span>';const add=ttAdd(b);add('b','',name).setAttribute('dir','auto');
    if(!f.at)add('small','miss','Not copied');else if(!name.endsWith(base))add('small','',base).setAttribute('dir','auto');
    list.append(b);if(f.at)io.observe(b);}
  list.addEventListener('click',e=>{const b=e.target.closest('.tt-pi'),f=b&&c.files.find(f=>f.file===b.dataset.f);if(f&&f!==ttPickOne(c)){show(f);/* Use is another button now (ttFit) */ttDraw();}});
  const ro=new ResizeObserver(fit);ro.observe(big);show(ttPickOne(c));
  return{close(){dead=true;ro.disconnect();io.disconnect();for(const i of [...ids])drop(i);host.replaceChildren();}};}
/* a click into the large one is seen only as the page losing the focus to it: the team comes to the front, as a window does (part 190) */
addEventListener('blur',()=>setTimeout(()=>{const f=document.activeElement;if(f?.tagName==='IFRAME'&&f.closest('.tt-big')&&TT?.el?.contains(f))ttFront();},0));
