/* ==================== picking a mockup inside the team ====================
   A question that has mockups (c.files, each {file, at}: its name for the agent, and where its copy is in the project, '' for one that
   could not be copied) is answered in the team: the one that is looked at large, a small picture of each beside it, and the answers
   under them (docs/superpowers/specs/2026-12-28-team-map-design.md, D2). The card, its buttons and its field are ttAskCard's (part
   3244), which also opens and closes this. What is looked at is kept with the call (T.calls, look), so it is the same one when the
   question is opened again.
   The frames are those of the mockup preview (svMockFrame and svMockInto, part 460): a sandbox without allow-same-origin, the page through
   pvSrcdoc, in the app from novapreview and in the demo as srcdoc. The small ones run no scripts. Its words are in TMR.PICK */
/* the page of the large one is as wide as a laptop's, and drawn smaller when there is less room */
const TT_PAGE=1280;
/* Use waits at most this long (ms) for the large one to load: a page that never gets there does not keep the user from answering */
const TT_LOOK=5000;
/* where the copy of f is, or '' */
const ttCopyAt=f=>f?.at?[TT.cwd,...f.at.split('/')].join(FS.sep):'';
/* p is the copy of a mockup in an open question, which the team shows, or the team writes it into the project now or did a moment ago (ttLays, part
   3241): the preview does not open for it by itself (mockWritten, part 460). Only for these: a preview too many is a nuisance, but one that does not
   open for the user's own mockup is a fault, also when the team has one of the same name */
const ttPickHas=p=>{const T=TT;return!!T&&[...T.asks.flatMap(q=>q.files||[]).map(f=>f.at),...(T.lays||[]).filter(l=>l.till>Date.now()).flatMap(l=>l.at)].some(x=>x&&within(p,[T.cwd,...x.split('/')].join(FS.sep)));};
/* the one of call c that is looked at: what the user clicked, else the first one that can be shown */
const ttPickOne=c=>{const l=TT.calls.get(c.id)?.look;return c.files.find(f=>f.file===l)||c.files.find(f=>f.at)||c.files[0];};
/* its place among the choices. Only Nova's own question has the mockups as choices; in an agent's own one nothing is guessed: -1 */
const ttChoiceOf=(c,f)=>c.kind==='mockups'?c.tips.indexOf(f.file):-1;
/* its name: the words of its choice, else the file's name, with its folders when two have the same */
function ttPickName(c,f){
  const base=x=>x.split('/').at(-1),i=ttChoiceOf(c,f);return i>=0?c.choices[i]:c.files.filter(o=>base(o.file)===base(f.file)).length>1?f.file:base(f.file);}
/* draws the mockups of call c into host, an element in its card. close() frees every page that was given to the app */
function ttPickMake(host,c){
  const W=TMR.PICK,ids=new Set(),x=TT.calls.get(c.id),use=host.closest('.tt-ask').querySelector('.tt-use');let dead=false,gen=0,due=0,late=0,fr=null,id='';
  host.innerHTML=`<div class="tt-big"></div><div class="tt-side"><div class="tt-pis" role="group" aria-label="${W.list}"></div><button class="mini" data-g="mock" aria-label="${W.full}">${W.full}</button></div>`;
  const [big,side]=host.children,[list,full]=side.children;
  const drop=i=>{ids.delete(i);desktop.nova.previewDrop(i).catch(()=>{});};
  /* gives frame e the page of f, as svMockInto does */
  const load=async(e,f,scripts,still)=>{const i=await svMockInto(e,ttCopyAt(f),scripts,still,'agents');if(i)ids.add(i);return i;};
  /* Use answers for a page that the user sees: it waits (x.wait) until the large one is there, or cannot be, or takes too long. From then on
     it is a new button for a moment (ttFit) */
  const wait=on=>{clearTimeout(late);x.wait=on;use?.setAttribute('aria-disabled',String(on));};
  const there=g=>{if(!dead&&g===gen&&x.wait){wait(false);ttDraw();}};
  /* the picture of the one that is looked at is in sight, with its name over the faded edge (.more) */
  const near=()=>{const b=list.querySelector('[aria-pressed=true]')?.getBoundingClientRect(),l=list.getBoundingClientRect();if(b)list.scrollTop+=b.top<l.top?b.top-l.top:Math.max(0,Math.min(b.bottom+36-l.bottom,b.top-l.top));};
  const fit=()=>{
    const w=big.clientWidth,h=big.clientHeight,box=list.querySelector('.sv-thumb'),k=(box?.clientWidth||0)/1000;
    if(fr&&w){const s=Math.min(1,w/TT_PAGE);fr.style.width=w/s+'px';fr.style.height=h/s+'px';fr.style.transform=s<1?`scale(${s})`:'';}
    if(k)for(const e of list.querySelectorAll('.sv-thumb iframe'))e.style.transform=`scale(${k})`;};
  /* instead of the large one, when it cannot be shown */
  const none=text=>{if(id)drop(id);id='';fr=null;const m=document.createElement('p');m.className='tt-none';m.textContent=text;big.replaceChildren(m);};
  /* its load counts for the page that it was given last, not for one before that */
  const big1=()=>{const e=svMockFrame('');e.addEventListener('load',()=>there(due));return e;};
  async function show(f){
    const g=++gen,i=ttChoiceOf(c,f),name=ttPickName(c,f),still=()=>!dead&&g===gen;x.look=f.file;if(use)wait(true);
    for(const b of list.children)b.setAttribute('aria-pressed',String(b.dataset.f===f.file));
    full.hidden=!f.at;if(use){use.hidden=i<0;use.dataset.i=String(i);use.lastElementChild.textContent=W.use+name;}near();
    if(!f.at){wait(false);none(W.lost);return;}
    late=setTimeout(()=>there(g),TT_LOOK);
    /* the same frame goes on to the next page, so nothing flashes between them. It joins the page only with its first one */
    const e=fr||big1(),was=id,n=await load(e,f,REAL,still);if(!still())return;if(n===null){none(W.bad);there(g);return;}
    due=g;if(was)drop(was);id=n;e.title=name+', mockup';if(fr!==e)big.replaceChildren(fr=e);fit();}
  /* a small one gets its page when it comes into view */
  const io=new IntersectionObserver(l=>{for(const {isIntersecting,target:b} of l)if(isIntersecting){
    io.unobserve(b);const f=c.files.find(f=>f.file===b.dataset.f),e=svMockFrame('');e.tabIndex=-1;
    load(e,f,false,()=>!dead).then(n=>{if(n!==null&&!dead){b.firstElementChild.append(e);fit();}});}},{root:list});
  for(const f of c.files){
    const b=document.createElement('button'),name=ttPickName(c,f),base=f.file.split('/').at(-1);b.className='tt-pi';b.dataset.f=f.file;if(name!==f.file)b.dataset.tip=f.file;
    b.innerHTML='<span class="sv-thumb" aria-hidden="true"></span>';const add=ttAdd(b);add('b','',name).setAttribute('dir','auto');
    if(!f.at)add('small','miss',W.miss);else if(!name.endsWith(base))add('small','',base).setAttribute('dir','auto');
    list.append(b);if(f.at)io.observe(b);}
  list.addEventListener('click',e=>{const b=e.target.closest('.tt-pi'),f=b&&c.files.find(f=>f.file===b.dataset.f);if(f&&f!==ttPickOne(c)){show(f);/* Use is another button now (ttFit) */ttDraw();}});
  /* the last one's name is not in sight: there is more below, and the edge shows it */
  const more=new IntersectionObserver(l=>list.classList.toggle('more',l.at(-1).intersectionRatio<.9),{root:list,threshold:.9});more.observe(list.lastElementChild.lastElementChild);
  let first=true;const ro=new ResizeObserver(()=>{fit();if(first){first=false;near();}});ro.observe(big);show(ttPickOne(c));
  return{close(){dead=true;clearTimeout(late);ro.disconnect();io.disconnect();more.disconnect();for(const i of [...ids])drop(i);host.replaceChildren();}};}
/* a click into the large one is seen only as the page losing the focus to it: the team comes to the front, as a window does (part 190) */
addEventListener('blur',()=>setTimeout(()=>{const f=document.activeElement;if(f?.tagName==='IFRAME'&&f.closest('.tt-big')&&TT?.el?.contains(f))ttFront();},0));
