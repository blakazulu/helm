/* ---- the model and effort Codex starts with (round 92 C) ----
   Rows as Claude's (part 080), but one model is on at a time: nothing picks a model for each Codex task. CXM.look: what
   Codex lists and what its config.toml says (codexmodels.rs), null until read; CXM.old: the older models show. Each
   model keeps its own effort (CXM_KEY). The newest of each kind shows first. The demo changes only itself */
const CXM_KEY='canvas-terminal-codex-efforts',CXM={look:null,old:false,busy:false,bad:'',t:0,mv:null};
const CXM_KINDS=[['luna','Fast, for easier tasks','#4ADE80'],['terra','Efficient, good with images and computer use','#60A5FA'],['sol','Fast, for coding and everyday work','#D97757'],['astra','Most capable and intuitive','#A78BFA']];
const CXM_WORD={low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Max',ultra:'Ultra',persistent:'Persistent'};
const cxmWord=e=>CXM_WORD[e]||String(e||'').replace(/^./,c=>c.toUpperCase());
const cxmDemo=()=>{const L=['low','medium','high','xhigh','max','ultra'],m=(id,name,efforts)=>({id,name,about:'Previous version',efforts,base:'medium'});
  return {list:[m('gpt-6.3-astra','GPT-6.3-Astra',[...L,'persistent']),m('gpt-6.2-astra','GPT-6.2-Astra',L),m('gpt-6.2-sol','GPT-6.2-Sol',L),m('gpt-6.1-terra','GPT-6.1 Terra',L),m('gpt-6-luna','GPT-6-Luna',L.slice(0,5))],model:'gpt-6.3-astra',effort:'medium'};};
/* the rows: {id, name, ver, about, color, efforts, base, old}, the newest of each kind first, then the older ones */
function cxmRows(){
  const seen=new Set(),num=v=>v.split('.').map(Number),newer=(a,b)=>{const x=num(a.ver),y=num(b.ver);return (y[0]||0)-(x[0]||0)||(y[1]||0)-(x[1]||0);};
  const all=(CXM.look?.list||[]).map(m=>{const p=/^gpt-([\d.]+)[- ]([a-z]+)$/i.exec(m.name),kind=p?p[2].toLowerCase():m.id,k=CXM_KINDS.findIndex(x=>x[0]===kind);
    return {...m,kind,k,name:p?p[2]:m.name,ver:p?p[1]:'',color:CXM_KINDS[k]?.[2]||'#98989D'};}).sort(newer);
  for(const m of all){m.old=seen.has(m.kind);seen.add(m.kind);m.about=!m.old&&CXM_KINDS[m.k]?.[1]||String(m.about||'').replace(/\.$/,'');}
  const at=m=>m.k<0?99:m.k;
  return [...all.filter(m=>!m.old).sort((a,b)=>at(a)-at(b)),...all.filter(m=>m.old)];
}
const cxmFull=m=>(m.name+' '+m.ver).trim();
const cxmOn=()=>cxmRows().find(m=>m.id===CXM.look?.model);
/* a model's effort: a move not saved yet, the one Codex has now, the one it had last, else Codex's own */
function cxmEffort(m){
  const kept=store.get(CXM_KEY)||{},ok=e=>m.efforts.includes(e)?e:'';
  return ok(CXM.mv?.id===m.id?CXM.mv.e:'')||ok(m.id===CXM.look?.model?CXM.look.effort:'')||ok(kept[m.id])||ok(m.base)||m.efforts[0]||'';
}
function cxmHTML(){
  const all=cxmRows(),old=all.filter(m=>m.old),show=CXM.old||old.some(m=>m.id===CXM.look?.model);
  if(!all.length)return `<div class="pf-row"><div class="lb"><small>${CXM.bad?esc(CXM.bad):CXM.look?'Codex has no list of models on this PC yet. Open Codex once, then come back':'Looking...'}</small></div></div>`;
  return all.filter(m=>show||!m.old).map(m=>`<div class="am-m" style="--c:${m.color}"><i></i><b>${esc(m.name)}${m.ver?` <span>${esc(m.ver)}</span>`:''}</b><small>${esc(m.about)}</small><span class="sp" aria-hidden="true"></span><button class="switch" role="switch" data-cxm="${esc(m.id)}" aria-label="${esc(cxmFull(m))}"></button>${m.efforts.length>1?`<div class="am-e"><input type="range" min="0" max="${m.efforts.length-1}" step="1" data-cxm-e="${esc(m.id)}" aria-label="Effort for ${esc(cxmFull(m))}"><output></output></div>`:''}</div>`).join('')
    +(old.length&&!old.some(m=>m.id===CXM.look?.model)?`<button class="pf-more cxm-old" data-act="cxm-old" aria-expanded="${show}">${show?'Hide older models':'Show '+old.length+' older model'+(old.length===1?'':'s')}</button>`:'');
}
/* drawn anew only when the rows change; otherwise the switches and sliders follow in place and keep their motion */
function cxmPaint(wait){
  const box=PF.el?.querySelector('[data-cxm-box]');pfFoldSums();if(!box)return;
  const all=cxmRows(),k=all.map(m=>m.id).join()+CXM.old+all.some(m=>m.old&&m.id===CXM.look?.model)+!!CXM.look+CXM.bad;
  if(box._k!==k){box._k=k;box.innerHTML=cxmHTML();}
  if(!box._s){box._s=true;box.addEventListener('input',e=>{const id=e.target.dataset.cxmE,m=id&&cxmRows().find(x=>x.id===id);if(!m)return;e.stopPropagation();
    CXM.mv={id,e:m.efforts[+e.target.value]};clearTimeout(CXM.t);CXM.t=setTimeout(()=>{const v=CXM.mv;if(v)cxmSet(v.id,v.e).catch(()=>{});},400);cxmPaint();});
    box.addEventListener('change',e=>{if(e.target.dataset.cxmE)e.stopPropagation();});}
  for(const b of box.querySelectorAll('[data-cxm]')){
    const m=all.find(x=>x.id===b.dataset.cxm),on=m.id===CXM.look.model,row=b.parentElement,r=row.querySelector('[data-cxm-e]'),e=cxmEffort(m);
    b.setAttribute('aria-checked',String(on));b.disabled=CXM.busy;b.dataset.tip=on?'Codex starts with this one. Turn on another to change it':'';
    row.classList.toggle('off',!on);row.classList.toggle('pend',wait===m.id);b.setAttribute('aria-busy',String(wait===m.id));
    if(!r)continue;const i=Math.max(0,m.efforts.indexOf(e));r.disabled=!on;if(+r.value!==i)r.value=i;
    r.style.setProperty('--p',i/(m.efforts.length-1));r.setAttribute('aria-valuetext',cxmWord(e));r.nextElementSibling.textContent=cxmWord(e);}
}
async function cxmRead(){
  if(CXM.busy)return;
  if(!IN_TAURI)CXM.look??=cxmDemo();
  else try{const l=await desktop.helm.codexModels();if(!CXM.busy){CXM.look=l;CXM.bad='';}}
    catch(e){CXM.look=null;CXM.bad='Cannot read the models of Codex: '+(e?.message||e);log.warn('agents','codex models could not be read');}
  cxmPaint();
}
/* saved in Codex's own settings at once; it throws when it was not (a toast says so) */
async function cxmSet(id,e){
  const m=cxmRows().find(x=>x.id===id);clearTimeout(CXM.t);
  if(!m||CXM.busy){if(CXM.busy)CXM.t=setTimeout(()=>{const v=CXM.mv;if(v)cxmSet(v.id,v.e).catch(()=>{});},400);return;}
  CXM.mv=null;const was=CXM.look,kept={...(store.get(CXM_KEY)||{})};if(was.model&&was.effort)kept[was.model]=was.effort;kept[id]=e;
  CXM.busy=true;CXM.look={...was,model:id,effort:e};cxmPaint(id);
  try{if(IN_TAURI)CXM.look=await desktop.helm.setCodexModel(id,e);store.set(CXM_KEY,kept);log.info('agents','codex model saved',{});}
  catch(x){CXM.look=was;log.warn('agents','codex model not saved');toast('Could not change the model of Codex: '+(x?.message||x),5000);throw x;}
  finally{CXM.busy=false;cxmPaint();}
}
function cxmClick(id){const m=cxmRows().find(x=>x.id===id);if(m&&m.id!==CXM.look.model)cxmSet(id,cxmEffort(m)).catch(()=>{});}

/* ---- Settings > Agents: Claude Code and Codex fold ----
   Folded, the title says in short what is set. What is folded is kept */
const PF_FOLD='canvas-terminal-agents-fold';
const pfFolded=id=>!!(store.get(PF_FOLD)||{})[id];
const pfFoldHTML=(id,name,inner)=>{const on=!pfFolded(id);return `<section class="pf-fold"><button class="pf-fold-h" data-act="ag-fold" data-f="${id}" aria-expanded="${on}"><svg viewBox="0 0 8 12" aria-hidden="true"><path d="M1.5 1.5 6 6l-4.5 4.5"/></svg><span>${name}</span><small data-fsum="${id}"></small></button><div class="pf-fold-b"${on?'':' inert'}><div>${inner}</div></div></section>`;};
function pfFoldSums(){
  const put=(id,l)=>{const o=PF.el?.querySelector(`[data-fsum=${id}]`),t=l.filter(Boolean).join(', ');if(o&&o.textContent!==t)o.textContent=t;};
  const n=AM.all?.models.length,m=cxmOn();
  put('claude',['Status '+(SET.claudeRow!==false?'on':'off'),n?n+' model'+(n===1?'':'s'):'']);
  put('codex',[m?cxmFull(m)+' at '+cxmWord(cxmEffort(m)).toLowerCase():'']);
}
function pfFoldGo(b){
  const id=b.dataset.f,on=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',String(on));b.nextElementSibling.inert=!on;
  store.set(PF_FOLD,{...(store.get(PF_FOLD)||{}),[id]:!on});pfFoldSums();
}
