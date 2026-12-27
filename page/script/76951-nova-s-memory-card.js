/* ==================== Nova AI's memory: the Memory card, the About you form and Settings > Nova AI's memory rows ====================
   Plan docs/superpowers/plans/2026-12-16-nova-memory.md, Task 6; spec docs/superpowers/specs/2026-12-16-nova-memory-design.md,
   "The Memory card", "About you, at setup", "Settings > Nova AI". The look is the user's pick D of round 80
   (mockups/round80/d-tabs-stickers.html): one card with the tabs Notes and About you in its header, the gold band of the
   memory question that is up (Keep and Skip), the notes as a table (date, text, tags) with search and tag filters, the
   profile as one colored sticker per section (click one to edit it in place), and a footer with the count, the
   profile's fill and Open folder. Memory off: one band that says so, with Turn on.
   - The kind 'memory' (nsReg, always: its chip is made at start and never taken away; noShow: Nova AI never shows it by
     name). Its chip carries the gold dot while MEM.dot (Nova AI saved something the user has not seen; the card's open
     clears it) or while the memory question is up (memOpen). Everything goes through memoryApi() (the app's vault in
     Rust, the demo's DEMO_MEM); the card's data (MCD) is read when it opens (so outside edits show) and after each
     change, never polled.
   - Keep and Skip call memKeep(e) / memSkip(e) with the click itself: only the user's own click (e.isTrusted) settles
     the question (part 7695). Edit overwrites the note and keeps its date (memory.edit); Forget asks with askChoice
     first, then memory.forget (to the Recycle Bin). A sticker's Save writes that section (memory.section; empty text
     takes it out). Enter saves a field, Shift+Enter is a new line, Esc puts it back.
   - The About you form (memAboutOpen; MFM): "Want Nova AI to know anything about you?", the five sections and "Anything
     else" (one note per line, memory.remember with source asked). Save writes each changed section and the notes,
     Skip closes; both mark nova_memory.asked (dirSet({asked:true})). It shows by itself once, after a Google AI key is
     first saved and works (novaAddTested -> memAboutSoon), when nothing covers the board (novaIntroBusy, the setup
     wizard), never under automation unless MFM.force, never with memory off or Nova AI off; any time from the card's Tell
     Nova AI about you.
   - Settings > Nova AI's Memory group (memSetHTML, memSetClick): the switch (dirSet({on}), also MEM.on), the folder line,
     Open folder, Change folder (Windows' folder picker, clonePick; dirSet({dir})) and the note that the profile and
     recalled notes go to Google with the talk. Switch and folder apply from the next talk.
   Text from the vault is set as text, never as HTML, with dir="auto"; the card body and the form are .ns-q, so see_app
   names their controls by label only. Logs: memory {op, ok, ms, n} only, never a note, title, tag or path. */
const MC_IC={
  mem:nsSv('<path d="M4 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 2z"/><path d="M2.5 12.5A1.5 1.5 0 0 1 4 11h9"/><path d="M9.5 2v4.5L8 5.5 6.5 6.5V2"/>'),
  folder:nsSv('<path d="M2 5a1.3 1.3 0 0 1 1.3-1.3h2.7l1.3 1.3h5.4A1.3 1.3 0 0 1 14 6.3v5.4a1.3 1.3 0 0 1-1.3 1.3H3.3A1.3 1.3 0 0 1 2 11.7z"/>'),
  search:nsSv('<circle cx="7.3" cy="7.3" r="4.7"/><path d="m13.3 13.3-2.4-2.4"/>'),
  edit:nsSv('<path d="M2.7 13.3h2.6l7.4-7.4-2.6-2.6-7.4 7.4z"/><path d="m9 4.3 2.7 2.7"/>'),
  trash:nsSv('<path d="M2.7 4.7h10.6M6.7 7.3v4M9.3 7.3v4M4 4.7l.7 8.6h6.6l.7-8.6M6 4.7v-2h4v2"/>'),
  check:nsSv('<path d="m3.3 8 3.4 3.4 6-6.7"/>'),
  user:nsSv('<circle cx="8" cy="5.3" r="2.7"/><path d="M2.7 14a5.3 5.3 0 0 1 10.6 0"/>')};
/* the stickers: each section's color and place in the grid (two to a row) */
const MC_SEC={Name:{c:'#FFC83C',cls:'name'},Location:{c:'#BF5AF2',label:'Where you live'},Work:{c:'#64D2FF'},Projects:{c:'#30D158'},Preferences:{c:'#FF9F0A'},Interests:{c:'#FF375F'}};
const MC_PROFILE_MAX=2000,MC_PILLS=5;
/* on, dir, asked: what dirGet said; notes and profile: the vault as last read; read: read once; tab, f (tag filter, lower
   case, '' all), q (search): the card's view; edit: the note being edited (id); stk: the sticker being edited */
var MCD={on:true,dir:'',asked:true,notes:[],profile:'',read:false,err:false,dirRead:false,seq:0,tab:'notes',f:'',q:'',edit:null,stk:null,busy:false,lapseT:0};
const mcdLen=s=>[...String(s??'')].length;
const mcdNum=n=>Number(n).toLocaleString('en-US');
const mcdS=(n,one,many)=>n===1?'1 '+one:mcdNum(n)+' '+many;
/* "Dec 16" (this year) or "Dec 16, 2025" from a note's created */
function mcdDate(s){
  const d=new Date(String(s??''));if(isNaN(d))return '';
  const o={month:'short',day:'numeric'};if(d.getFullYear()!==new Date().getFullYear())o.year='numeric';
  return d.toLocaleDateString('en-US',o);
}
/* the profile's known sections by name (## Name ...); anything else in it stays as it is (Rust keeps it) */
function mcdSections(text){
  const out={};let cur=null;
  for(const line of String(text??'').replace(/\r\n?/g,'\n').split('\n')){
    if(line.startsWith('## ')){const h=line.slice(3).trim();cur=MEM_SECTIONS.find(s=>s.toLowerCase()===h.toLowerCase())||null;if(cur)out[cur]='';continue;}
    if(cur)out[cur]+=line+'\n';
  }
  for(const k of Object.keys(out))out[k]=out[k].trim();
  return out;
}
const mcdEl=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const mcdLog=(op,ok,t0,n=0)=>log.info('nova','memory',{op,ok,ms:Math.round(performance.now()-t0),n});
/* the open card's body, or null */
const mcdBodyEl=()=>NS.chips.get('memory')?.card?.querySelector('.ns-body')||null;

/* ---- the data: read when the card opens, after each change, and when Settings > Nova AI shows the group ---- */
async function mcdLoad(){
  const s=++MCD.seq,api=memoryApi(),t0=performance.now();
  try{
    const d=await api.dirGet();if(s!==MCD.seq)return;
    MCD.on=d?.on!==false;MCD.dir=String(d?.dir??'');MCD.asked=!!d?.asked;MEM.on=MCD.on;MCD.dirRead=true;
    if(MCD.on){const [l,p]=await Promise.all([api.list(),api.profile()]);if(s!==MCD.seq)return;
      MCD.notes=Array.isArray(l)?l:[];MCD.profile=String(p??'').trim();}
    MCD.read=true;MCD.err=false;mcdLog('card',true,t0,MCD.notes.length);
  }catch(e){if(s!==MCD.seq)return;MCD.read=true;MCD.err=true;mcdLog('card',false,t0);}
  nsPaintSoon('memory');memSetPaint();
}
/* from part 7695 (a save, a question, Keep, Skip, a talk's end, a new turn): the chip and the open card repaint once a
   frame; reload reads the vault again while the card is open; ask pings the chip (a new question is up) */
function memCardSoon(o={}){
  if(typeof NS==='undefined')return;
  const c=NS.chips.get('memory');
  if(o.reload&&c?.card)mcdLoad();
  if(o.ask&&c)nsPing(c.btn);
  nsPaintSoon('memory');
}

/* ---- the card ---- */
function mcdBody(b){
  if(!b._mc){
    b._mc=true;b.classList.add('ns-q');
    b.innerHTML=`<div class="nmc">`+
      `<div class="nmc-offp" hidden><div class="nmc-band off"><span class="w">Memory is off</span><button type="button" class="nmc-btn" data-mc="on">Turn on</button></div>`+
        `<p class="nmc-quiet">Nova AI does not read or keep notes while it is off. Your files stay in the folder.</p></div>`+
      `<div class="nmc-band q" hidden><span class="k">Nova AI asks</span><span class="w"></span><button type="button" class="nmc-btn nmc-solid" data-mc="keep">${MC_IC.check}<span>Keep</span></button><button type="button" class="nmc-btn nmc-ghost" data-mc="skip">Skip</button></div>`+
      `<div class="nmc-pane" data-pane="notes">`+
        `<div class="nmc-tbar"><label class="nmc-srch">${MC_IC.search}<input data-mc="search" placeholder="Search notes" aria-label="Search notes" spellcheck="false" autocomplete="off"></label><div class="nmc-pills" role="group" aria-label="Tags"></div></div>`+
        `<div class="nmc-th"><span>Date</span><span>Note · newest first</span><span>Tags</span></div>`+
        `<div class="nmc-tbl" role="list" aria-label="Notes"></div>`+
        `<div class="nmc-empty" hidden><p class="nmc-quiet">Nothing kept yet. Ask Nova AI to remember something.</p><button type="button" class="nmc-btn nmc-gold" data-mc="tell">${MC_IC.user}<span>Tell Nova AI about you</span></button></div>`+
        `<p class="nmc-none" hidden></p></div>`+
      `<div class="nmc-pane" data-pane="about" hidden><div class="nmc-prof"><div class="nmc-sh">About you<span>click a sticker to edit</span></div>`+
        `<div class="nmc-stk"></div><div class="nmc-tell" hidden><button type="button" class="nmc-btn nmc-gold" data-mc="tell">${MC_IC.user}<span>Tell Nova AI about you</span></button></div>`+
        `<p class="nmc-pnote">Nova AI reads the whole profile at the start of each talk.</p></div></div>`+
      `<div class="nmc-ft"><span data-mc-count></span><span class="nmc-meter"><i><b></b></i><span data-mc-fill></span></span><button type="button" class="nmc-lk" data-mc="folder">${MC_IC.folder}<span>Open folder</span></button></div>`+
      `</div>`;
    mcdHead(b);mcdWire(b);
  }
  mcdPaint(b);
}
/* the tabs and the folder button in the card's header (D); the header is the card's own, made with the card */
function mcdHead(b){
  const card=b.closest('.ns-card'),h=card?.querySelector('.ns-h');if(!h||h.querySelector('.nmc-seg'))return;
  const seg=mcdEl('div','nmc-seg');seg.setAttribute('role','tablist');seg.setAttribute('aria-label','Memory');
  seg.innerHTML=`<button type="button" role="tab" data-mc-tab="notes" aria-label="Notes" aria-selected="false">Notes <span class="n"></span></button><button type="button" role="tab" data-mc-tab="about" aria-label="About you" aria-selected="false">About you</button>`;
  h.querySelector('.ns-t').after(seg);
  const f=mcdEl('button','nmc-hf');f.type='button';f.dataset.mc='folder';f.dataset.tip='Open folder';f.setAttribute('aria-label','Open folder');f.innerHTML=MC_IC.folder;
  h.querySelector('.ns-tools').prepend(f);
  card.addEventListener('click',e=>{const t=e.target.closest('[data-mc-tab]');if(t&&seg.contains(t))mcdTab(t.dataset.mcTab);
    else if(e.target.closest('.nmc-hf'))mcdFolder();});
}
function mcdTab(t){
  if(t!=='notes'&&t!=='about'||MCD.tab===t)return;
  MCD.tab=t;const b=mcdBodyEl();if(b)mcdPaint(b);
}
/* the question that is up, as the band says it (text only) */
function mcdAsk(){
  const q=MEM.q;if(!memOpen()||!q?.args)return null;
  if(q.kind==='forget'){const n=MCD.notes.find(x=>x.id===q.args.id);return{forget:true,lead:'Should I forget this note?',text:n?n.title||n.text:''};}
  return{forget:false,lead:q.args.section?`Should I set ${q.args.section} to this?`:'Should I remember this?',text:String(q.args.text??'')};
}
/* everything but a field being edited: on or off, the band, the tabs, the table (rebuilt only when what it lists
   changed and no note is being edited), the stickers (unless one is being edited), the footer */
function mcdPaint(b){
  const root=b?.querySelector('.nmc');if(!root)return;
  const card=b.closest('.ns-card'),on=MCD.on;
  root.querySelector('.nmc-offp').hidden=on;
  for(const p of root.querySelectorAll('.nmc-pane'))p.hidden=!on||p.dataset.pane!==MCD.tab;
  root.querySelector('.nmc-ft').hidden=!on;
  card?.querySelector('.nmc-seg')?.classList.toggle('nmc-gone',!on);
  for(const t of card?.querySelectorAll('[data-mc-tab]')||[])t.setAttribute('aria-selected',String(t.dataset.mcTab===MCD.tab));
  const nn=card?.querySelector('.nmc-seg .n');if(nn)nn.textContent=MCD.read?mcdNum(MCD.notes.length):'';
  /* the band */
  const band=root.querySelector('.nmc-band.q'),a=on?mcdAsk():null;
  band.hidden=!a;
  clearTimeout(MCD.lapseT);MCD.lapseT=0;
  if(a){
    const w=band.querySelector('.w');w.replaceChildren(document.createTextNode(a.lead+' '));
    if(a.text){const s=mcdEl('span','nmc-qt',a.text);s.setAttribute('dir','auto');w.append(s);}
    band.querySelector('[data-mc=keep] span').textContent=a.forget?'Forget':'Keep';
    band.querySelector('[data-mc=skip]').textContent=a.forget?'Keep it':'Skip';
    /* it lapses after MEM_Q_MS: the band goes with it */
    MCD.lapseT=setTimeout(()=>nsPaintSoon('memory'),Math.max(50,MEM_Q_MS-(performance.now()-MEM.q.at)+50));
  }
  if(on){mcdTable(root);mcdStickers(root);}
  const n=MCD.notes.length,fill=mcdLen(MCD.profile);
  root.querySelector('[data-mc-count]').textContent=MCD.read?mcdS(n,'note','notes'):'';
  root.querySelector('[data-mc-fill]').textContent=`Profile ${mcdNum(fill)} / ${mcdNum(MC_PROFILE_MAX)}`;
  root.querySelector('.nmc-meter b').style.width=Math.min(100,fill/MC_PROFILE_MAX*100).toFixed(1)+'%';
}
/* the tags of the notes, most used first: All and the first MC_PILLS */
function mcdTags(){
  const n=new Map();
  for(const x of MCD.notes)for(const t of x.tags||[]){const k=String(t).toLowerCase();const o=n.get(k);if(o)o.n++;else n.set(k,{t:String(t),n:1});}
  return [...n.entries()].sort((a,b)=>b[1].n-a[1].n||a[0].localeCompare(b[0])).slice(0,MC_PILLS);
}
const mcdHit=(x,q)=>!q||[x.title,x.text,...(x.tags||[])].some(s=>String(s??'').toLowerCase().includes(q));
const mcdInTag=(x,f)=>!f||(x.tags||[]).some(t=>String(t).toLowerCase()===f);
function mcdTable(root){
  const tbl=root.querySelector('.nmc-tbl'),pills=root.querySelector('.nmc-pills');
  const tags=mcdTags();if(MCD.f&&!tags.some(([k])=>k===MCD.f))MCD.f='';
  const psig=JSON.stringify([tags.map(t=>t[0]),MCD.f]);
  if(pills._sig!==psig){pills._sig=psig;
    pills.replaceChildren(...[['','All'],...tags.map(([k,v])=>[k,v.t])].map(([k,t])=>{const p=mcdEl('button',k===MCD.f?'on':'',t);p.type='button';p.dataset.mcTag=k;p.setAttribute('aria-pressed',String(k===MCD.f));p.setAttribute('dir','auto');return p;}));}
  const sig=JSON.stringify(MCD.notes.map(x=>[x.id,x.text,x.tags,x.created]));
  if(tbl._sig!==sig&&!MCD.edit){tbl._sig=sig;tbl.replaceChildren(...MCD.notes.map(mcdRow));}
  const q=MCD.q.trim().toLowerCase();let shown=0;
  for(const r of tbl.children){const x=MCD.notes.find(n=>n.id===r.dataset.id),hit=!!x&&mcdHit(x,q)&&mcdInTag(x,MCD.f);r.hidden=!hit&&r.dataset.id!==MCD.edit;if(!r.hidden)shown++;}
  const empty=MCD.read&&!MCD.notes.length;
  root.querySelector('.nmc-empty').hidden=!empty;
  /* the empty card offers the About you form while the profile is empty too (D's empty frame) */
  root.querySelector('.nmc-empty [data-mc=tell]').hidden=!!MCD.profile;
  root.querySelector('.nmc-th').hidden=empty;root.querySelector('.nmc-tbar').hidden=empty;tbl.hidden=empty;
  const none=root.querySelector('.nmc-none');none.hidden=empty||shown>0||!MCD.read;
  if(!none.hidden)none.textContent=q?`No note matches "${MCD.q.trim()}".`:'No note has that tag.';
}
function mcdRow(x){
  const r=mcdEl('div','nmc-tr');r.dataset.id=x.id;r.setAttribute('role','listitem');
  const d=mcdEl('span','nmc-date',mcdDate(x.created));
  const tx=mcdEl('div','nmc-tx',x.text);tx.setAttribute('dir','auto');
  const tg=mcdEl('div','nmc-tgs');for(const t of x.tags||[]){const s=mcdEl('span','nmc-tg',t);s.setAttribute('dir','auto');tg.append(s);}
  const ia=mcdEl('div','nmc-ia');
  ia.innerHTML=`<button type="button" class="nmc-ib" data-mc="edit" data-tip="Edit" aria-label="Edit note">${MC_IC.edit}<span>Edit</span></button><button type="button" class="nmc-ib" data-mc="forget" data-tip="Forget" aria-label="Forget note">${MC_IC.trash}<span>Forget</span></button>`;
  r.append(d,tx,tg,ia);
  return r;
}
function mcdStickers(root){
  const box=root.querySelector('.nmc-stk'),sec=mcdSections(MCD.profile);
  root.querySelector('.nmc-tell').hidden=!MCD.read||!!MCD.profile;
  const sig=JSON.stringify(sec);
  if(box._sig===sig&&box.children.length||MCD.stk)return;
  box._sig=sig;
  box.replaceChildren(...MEM_SECTIONS.map(k=>{
    const m=MC_SEC[k],st=mcdEl('div','nmc-st'+(m.cls?' '+m.cls:''));st.style.setProperty('--c',m.c);st.dataset.sec=k;
    st.tabIndex=0;st.setAttribute('role','button');st.setAttribute('aria-label','Edit '+(m.label||k));
    const kk=mcdEl('div','k',m.label||k);kk.insertAdjacentHTML('beforeend',MC_IC.edit);
    const v=mcdEl('div','v'+(sec[k]?'':' ph'),sec[k]||'Click to add');v.setAttribute('dir','auto');
    st.append(kk,v);return st;}));
}

/* ---- the card's input (once per card body) ---- */
function mcdWire(b){
  b.addEventListener('click',e=>{
    const tag=e.target.closest('[data-mc-tag]');if(tag&&b.contains(tag)){MCD.f=tag.dataset.mcTag;mcdPaint(b);return;}
    const st=e.target.closest('.nmc-st');if(st&&!e.target.closest('textarea')){if(e.isTrusted)mcdStkEdit(e,b,st.dataset.sec);return;}
    const btn=e.target.closest('[data-mc]');if(!btn||!b.contains(btn))return;
    const a=btn.dataset.mc,row=btn.closest('.nmc-tr');
    if(a==='keep')mcdKeep(e);
    else if(a==='skip')mcdSkip(e);
    else if(a==='edit'&&row)mcdEdit(e,b,row.dataset.id);
    else if(a==='save'&&row)mcdEditSave(e,b,row.dataset.id);
    else if(a==='forget'&&row)mcdForget(e,row.dataset.id);
    else if(a==='folder')mcdFolder();
    else if(a==='tell')mcdTell(e);
    else if(a==='on')mcdTurnOn(e);
  });
  b.addEventListener('input',e=>{if(e.target.matches?.('[data-mc=search]')){MCD.q=e.target.value;mcdPaint(b);}});
  /* keys: nova.cardadd app.escape
     in a note or sticker being edited: Enter saves (Shift+Enter a new line), Esc puts it back (and the card stays open);
     Enter or Space on a sticker opens it for editing */
  b.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;
    const ta=e.target.closest?.('textarea.nmc-ed');
    if(ta){
      if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();e.stopPropagation();if(ta.dataset.id)mcdEditSave(e,b,ta.dataset.id);else mcdStkSave(e,b,ta.dataset.sec);}
      /* Esc puts back only the row or sticker it was pressed in */
      else if(e.key==='Escape'&&!e.shiftKey){e.preventDefault();e.stopPropagation();if(ta.dataset.id){if(ta.dataset.id===MCD.edit)mcdEditEnd(b);}else if(ta.dataset.sec===MCD.stk)mcdStkEnd(b);}
      return;
    }
    const st=e.target.closest?.('.nmc-st');
    if(st&&(e.key==='Enter'||e.key===' ')&&!e.shiftKey){e.preventDefault();if(e.isTrusted)mcdStkEdit(e,b,st.dataset.sec);}
  });
  /* a sticker saves when it loses the keys (D) */
  b.addEventListener('focusout',e=>{const ta=e.target.closest?.('textarea.nmc-ed[data-sec]');if(ta&&MCD.stk===ta.dataset.sec)setTimeout(()=>{if(MCD.stk===ta.dataset.sec&&ta.isConnected&&document.activeElement!==ta)mcdStkSave(e,b,ta.dataset.sec);},0);});
}
/* a textarea as tall as its text */
function mcdGrow(ta){ta.style.height='auto';ta.style.height=ta.scrollHeight+'px';}
function mcdField(cls,value,label){
  const ta=mcdEl('textarea','nmc-ed '+cls);ta.value=value;ta.rows=1;ta.setAttribute('aria-label',label);ta.setAttribute('dir','auto');ta.spellcheck=true;
  ta.addEventListener('input',()=>mcdGrow(ta));return ta;
}
const mcdFocusEnd=ta=>{ta.focus({preventScroll:true});ta.setSelectionRange(ta.value.length,ta.value.length);mcdGrow(ta);};
function mcdErr(e){
  const m=String(e?.message??e??'');
  if(/^memory: off/.test(m))return 'Memory is off in Settings > Nova AI.';
  return /^(?:memory|note|profile|recall): /.test(m)?m.replace(/^\w+: /,'').replace(/^./,c=>c.toUpperCase()).slice(0,200):'That did not work.';
}
/* Edit: the note's text in a field; its Edit button says Save */
async function mcdEdit(e,b,id){
  if(!e.isTrusted||MCD.busy)return;
  if(MCD.edit===id)return mcdEditSave(e,b,id);
  /* another row in edit: it finishes first (saved when its text changed, else put back); a save that failed keeps it */
  if(MCD.edit){const was=MCD.edit;await mcdEditSave(e,b,was);if(MCD.edit===was||MCD.edit)return;
    /* the rows drawn again now (the frame's repaint comes later and skips a table in edit) */
    const t=b.querySelector('.nmc-tbl');if(t)t._sig=null;mcdPaint(b);}
  const row=b.querySelector(`.nmc-tr[data-id="${CSS.escape(id)}"]`),x=MCD.notes.find(n=>n.id===id);if(!row||!x)return;
  MCD.edit=id;row.classList.add('editing');
  const ta=mcdField('note',x.text,'Note text');ta.dataset.id=id;
  row.querySelector('.nmc-tx').replaceChildren(ta);
  const eb=row.querySelector('[data-mc=edit]');eb.dataset.mc='save';eb.dataset.tip='Save';eb.setAttribute('aria-label','Save note');eb.innerHTML=MC_IC.check+'<span>Save</span>';
  mcdFocusEnd(ta);
}
/* the edit ends: the row as it was (quiet: no repaint, mcdLoad repaints next) */
function mcdEditEnd(b,quiet){
  MCD.edit=null;const t=b.querySelector('.nmc-tbl');if(t)t._sig=null;
  if(!quiet)mcdPaint(b);
}
async function mcdEditSave(e,b,id){
  if(!e.isTrusted||MCD.busy||MCD.edit!==id)return;
  const row=b.querySelector(`.nmc-tr[data-id="${CSS.escape(id)}"]`),ta=row?.querySelector('textarea.nmc-ed'),x=MCD.notes.find(n=>n.id===id);
  if(!ta||!x){mcdEditEnd(b);return;}
  const text=ta.value.trim();
  if(text===x.text){mcdEditEnd(b);return;}
  if(!text){toast('A note cannot be empty. Forget it instead.');return;}
  MCD.busy=true;const t0=performance.now();
  try{await memoryApi().edit(id,text,x.tags||[]);mcdLog('edit',true,t0,1);mcdEditEnd(b,true);toast('Note saved. Its date stays.');await mcdLoad();}
  catch(e){mcdLog('edit',false,t0);toast('Could not save the note: '+mcdErr(e),5000);}
  MCD.busy=false;
}
/* Forget: Nova's question first, then to the Recycle Bin. Only the user's own click (Nova AI forgets through her tool) */
async function mcdForget(e,id){
  if(!e.isTrusted||MCD.busy)return;
  const x=MCD.notes.find(n=>n.id===id);if(!x)return;
  const ans=await askChoice('Forget this note?',IN_TAURI?'It moves to the Recycle Bin, where you can bring it back.':'The demo removes it from its sample notes.',[['cancel','Keep',false,true],['forget','Forget',true]]);
  if(ans!=='forget')return;
  MCD.busy=true;const t0=performance.now();
  try{await memoryApi().forget(id);mcdLog('forget',true,t0,1);if(MCD.edit===id)MCD.edit=null;toast(IN_TAURI?'Moved to the Recycle Bin':'Note forgotten');await mcdLoad();}
  catch(err){mcdLog('forget',false,t0);toast('Could not forget the note: '+mcdErr(err),5000);}
  MCD.busy=false;
}
/* a sticker in place: its text in a field; Enter or leaving it saves, Esc puts it back */
function mcdStkEdit(e,b,sec){
  if(!MEM_SECTIONS.includes(sec)||MCD.stk===sec)return;
  if(MCD.stk)mcdStkSave(e,b,MCD.stk);
  const st=b.querySelector(`.nmc-st[data-sec="${sec}"]`);if(!st)return;
  MCD.stk=sec;st.classList.add('editing');
  const ta=mcdField('stk',mcdSections(MCD.profile)[sec]||'',sec);ta.dataset.sec=sec;
  st.querySelector('.v').replaceWith(ta);mcdFocusEnd(ta);
}
function mcdStkEnd(b){MCD.stk=null;const box=b.querySelector('.nmc-stk');if(box)box._sig=null;mcdPaint(b);}
async function mcdStkSave(e,b,sec){
  if(!e.isTrusted)return;
  const ta=b.querySelector(`textarea.nmc-ed[data-sec="${sec}"]`);if(!ta||MCD.stk!==sec)return;
  const text=ta.value.trim(),was=mcdSections(MCD.profile)[sec]||'';
  if(text===was){mcdStkEnd(b);return;}
  MCD.stk=null;const t0=performance.now();
  try{await memoryApi().section(sec,text);mcdLog('section',true,t0,1);toast(text?sec+' saved to the profile':sec+' taken out of the profile');}
  catch(e){mcdLog('section',false,t0);toast('Could not save '+sec+': '+mcdErr(e),5000);}
  const box=b.querySelector('.nmc-stk');if(box)box._sig=null;
  await mcdLoad();
}
/* Keep and Skip: memKeep and memSkip repaint the card themselves (memCardSoon) */
async function mcdKeep(e){const a=mcdAsk();if(await memKeep(e))toast(a?.forget?'Forgotten':'Kept');}
function mcdSkip(e){const a=mcdAsk();if(memSkip(e))toast(a?.forget?'Kept':'Skipped');}
async function mcdFolder(){try{await memoryApi().openDir();}catch(e){toast('Could not open the folder: '+mcdErr(e),5000);}}
async function mcdTurnOn(e){
  if(!e.isTrusted)return;
  try{await memoryApi().dirSet({on:true});MEM.on=true;toast('Memory is on. Nova AI uses it from the next talk.');log.info('nova','memory',{op:'on',ok:true,ms:0,n:0});}
  catch(err){toast('Could not turn memory on: '+mcdErr(err),5000);}
  mcdLoad();
}
/* Tell Nova AI about you: the form; with memory off it asks to turn memory on first */
async function mcdTell(e){
  if(!e.isTrusted)return;
  if(!MCD.on){
    const ans=await askChoice('Turn memory on?','Nova AI keeps a short profile and notes about you in a folder on this PC and reads them in each talk.',[['cancel','Cancel'],['on','Turn on',true]]);
    if(ans!=='on')return;
    try{await memoryApi().dirSet({on:true});MEM.on=MCD.on=true;}catch(err){toast('Could not turn memory on: '+mcdErr(err),5000);return;}
  }
  memAboutOpen({via:'card'});
}

nsReg('memory',{
  noShow:true,
  title:'Memory',icon:MC_IC.mem,color:'var(--gold)',maxw:900,
  /* D's card at the 16 px size; memory off is one band and a line, as tall as its content */
  get w(){return MCD.on?590:320;},get h(){return MCD.on?540:0;},
  label:()=>'Memory',
  /* the gold dot: Nova AI saved something not seen yet, or her memory question is up */
  chip:b=>b.classList.toggle('new',!!MEM.dot||memOpen()),
  tip:()=>memOpen()?'Memory, Nova AI asks something':'Memory',
  meta:()=>'',
  body:b=>mcdBody(b),
  /* opened: seen, and the vault read again (outside edits show) */
  open:()=>{MEM.dot=false;mcdLoad();},
  always:true});
/* the chips' wing has the room hubWingMax gives the bar's wing: when the chips need more, the Memory chip steps out
   (class mem-fit; the card stays reachable from Settings > Nova AI > Memory's Open card, and opens from the hub button).
   From hubFit only (a change: chips added or taken away, the dock or the board resized), never per frame */
function memChipFit(){
  const c=typeof NS!=='undefined'&&NS.chips?.get('memory');if(!c)return;
  const was=c.btn.classList.contains('mem-fit');c.btn.classList.remove('mem-fit');
  const off=nsInHub()&&!NS.S.hidden&&c.btn.isConnected&&NS.el.offsetWidth>hubWingMax()+.5;
  c.btn.classList.toggle('mem-fit',off);
  if(off!==was)log.info('nova','memory',{op:off?'chip out':'chip in',ok:true,ms:0,n:0});
}

/* ---- the About you form ---- */
const MFM={el:null,t:0,tries:0,force:false,busy:false,via:''};
const MF_WAIT=2000,MF_TRIES=300;
/* Anything else: at most MF_NOTES notes at once, each at most MF_NOTE_MAX characters (Rust's NOTE_MAX); a longer one
   is refused with its count, never cut */
const MF_NOTES=20,MF_NOTE_MAX=1000;
const MF_FIELDS=[['Name','Your name',''],['Location','City, country','','Where you live'],['Work','What you do',''],['Projects','What you work on',''],['Interests','What you like',''],['Preferences','Short answers, metric units','']];
/* after a Google AI key was saved and works (novaAddTested): the form, once, when nothing covers the board */
function memAboutSoon(){clearTimeout(MFM.t);MFM.tries=0;MFM.t=setTimeout(()=>memAboutAfterKey(),0);}
async function memAboutAfterKey(){
  clearTimeout(MFM.t);MFM.t=0;
  if(!MFM.force&&(E2E_ROOT||navigator.webdriver))return false;
  if(SET.nova===false||MFM.el)return false;
  let d;try{d=await memoryApi().dirGet();}catch(e){log.warn('nova','memory',{op:'about',ok:false,ms:0,n:0});return false;}
  if(d?.asked||d?.on===false)return false;
  if(novaIntroBusy()||NWZ.el||document.querySelector('.nmf')){
    if(++MFM.tries<=MF_TRIES)MFM.t=setTimeout(()=>memAboutAfterKey(),MF_WAIT);
    else log.info('nova','memory',{op:'about gave up',ok:false,ms:0,n:MFM.tries});
    return false;}
  return memAboutOpen({via:'key'});
}
async function memAboutOpen(o={}){
  if(MFM.el){MFM.el.querySelector('input')?.focus({preventScroll:true});return true;}
  let profile='';try{profile=String(await memoryApi().profile()??'');}catch(e){if(/^memory: off/.test(String(e?.message??e)))return false;}
  if(MFM.el)return true;
  const sec=mcdSections(profile),f=mcdEl('form','nmf ns-q');f.setAttribute('role','dialog');f.setAttribute('aria-label','About you');f.noValidate=true;
  f.innerHTML=`<div class="nmf-h"><span class="nmf-orb" aria-hidden="true"></span><div><h2>Want Nova AI to know anything about you?</h2><p>All optional. Nova AI reads it at the start of each talk.</p></div></div>`+
    `<div class="nmf-grid">`+MF_FIELDS.map(([k,ph,cls,label])=>`<label class="nmf-fld${cls?' full':''}"><span>${label||k}</span><input class="nmf-in" data-mf-sec="${k}" placeholder="${esc(ph)}" dir="auto" spellcheck="false" autocomplete="off"></label>`).join('')+
    `<label class="nmf-fld full"><span>Anything else<em>one note per line</em></span><textarea class="nmf-in" data-mf-else rows="4" dir="auto"></textarea></label>`+
    `<div class="nmf-cnt full" data-mf-cnt>No notes</div></div>`+
    `<div class="nmf-b"><small data-mf-msg>Edit it any time on the Memory card.</small><button type="button" class="nmc-btn nmc-ghost" data-mf="skip">Skip</button><button type="button" class="nmc-btn nmc-solid" data-mf="save">Save</button></div>`;
  for(const i of f.querySelectorAll('[data-mf-sec]'))i.value=sec[i.dataset.mfSec]||'';
  MFM.el=f;MFM.via=o.via||'';
  f.addEventListener('submit',e=>e.preventDefault());
  f.addEventListener('input',e=>{if(e.target.matches('[data-mf-else]'))mfmCount(f);});
  f.addEventListener('click',e=>{const a=e.target.closest('[data-mf]')?.dataset.mf;if(a==='save')mfmSave(e);else if(a==='skip')mfmSkip(e);});
  /* keys: app.escape
     Esc in the form is its Skip */
  f.addEventListener('keydown',e=>{if(e.isTrusted&&e.key==='Escape'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&!e.isComposing){e.preventDefault();e.stopPropagation();if(!MFM.busy)mfmClose('skip');}});
  surface.append(f);
  if(RM.matches)f.animate([{opacity:0},{opacity:1}],{duration:180});
  else f.animate([{opacity:0,transform:'translate(-50%,8px) scale(.98)'},{opacity:1,transform:'translate(-50%,0) scale(1)'}],{duration:NS_SP.dur,easing:NS_SP.easing});
  requestAnimationFrame(()=>f.querySelector('input')?.focus({preventScroll:true}));
  log.info('nova','memory',{op:'about shown',ok:true,ms:0,n:0});
  return true;
}
const mfmLines=f=>(f.querySelector('[data-mf-else]')?.value||'').split('\n').map(l=>l.trim()).filter(Boolean);
/* what stops a Save of Anything else, or '': too many notes, or a note over the limit (the first one, by its number) */
function mfmBad(lines){
  if(lines.length>MF_NOTES)return `Up to ${MF_NOTES} notes at once.`;
  const i=lines.findIndex(l=>mcdLen(l)>MF_NOTE_MAX);
  return i<0?'':`Note ${i+1} is ${mcdNum(mcdLen(lines[i]))} characters, up to ${mcdNum(MF_NOTE_MAX)}.`;
}
/* the live count under Anything else ("3 of 20 notes"), and the quiet line when a Save would be refused */
function mfmCount(f){
  const lines=mfmLines(f),n=lines.length,bad=mfmBad(lines),cnt=f.querySelector('[data-mf-cnt]');
  cnt.textContent=n?`${mcdNum(n)} of ${MF_NOTES} notes`:'No notes';cnt.classList.toggle('bad',n>MF_NOTES);
  const msg=f.querySelector('[data-mf-msg]');
  if(bad){msg.textContent=bad;msg.classList.add('bad');}
  else if(msg.classList.contains('bad')&&!msg.dataset.err){msg.textContent='Edit it any time on the Memory card.';msg.classList.remove('bad');}
}
async function mfmClose(how){
  const f=MFM.el;if(!f)return;MFM.el=null;
  try{await memoryApi().dirSet({asked:true});MCD.asked=true;}catch(e){log.warn('nova','memory',{op:'asked',ok:false,ms:0,n:0});}
  if(how==='skip')toast('Skipped. It stays on the Memory card for later.');
  log.info('nova','memory',{op:'about '+how,ok:true,ms:0,n:0});
  const done=()=>f.remove();
  if(RM.matches)done();
  else f.animate([{opacity:1},{opacity:0,transform:'translate(-50%,6px) scale(.98)'}],{duration:180,easing:NS_OUT,fill:'forwards'}).onfinish=done;
}
/* Skip and Esc wait while a Save writes (no "Skipped" over notes being kept) */
function mfmSkip(e){if(e.isTrusted&&!MFM.busy)mfmClose('skip');}
/* Save: each section that changed (an emptied one is taken out), then each line of Anything else as a note (source
   asked). A failure keeps the form open and says what went wrong; what was saved stays */
async function mfmSave(e){
  const f=MFM.el;if(!f||!e.isTrusted||MFM.busy)return;
  const msg=f.querySelector('[data-mf-msg]'),bad=mfmBad(mfmLines(f));
  if(bad){msg.textContent=bad;msg.classList.add('bad');delete msg.dataset.err;return;}
  delete msg.dataset.err;MFM.busy=true;mfmBusy(f,true);const t0=performance.now(),api=memoryApi();
  let was={};try{was=mcdSections(await api.profile());}catch{}
  let secs=0,notes=0,err='';
  for(const i of f.querySelectorAll('[data-mf-sec]')){
    const k=i.dataset.mfSec,v=i.value.trim();if(v===(was[k]||''))continue;
    try{await api.section(k,v);secs++;}catch(x){err=k+': '+mcdErr(x);break;}
  }
  if(!err){const lines=mfmLines(f);
    for(let j=0;j<lines.length;j++){
      try{await api.remember(memTitleOf('',lines[j]),lines[j],[],'asked');notes++;}
      catch(x){err='Note '+(j+1)+': '+mcdErr(x);const ta=f.querySelector('[data-mf-else]');ta.value=lines.slice(j).join('\n');break;}
    }}
  mcdLog('about',!err,t0,secs+notes);
  MFM.busy=false;mfmBusy(f,false);
  if(secs||notes){MEM.dot=true;memCardSoon({reload:true});}
  if(err){msg.textContent='Could not save it all. '+err;msg.classList.add('bad');msg.dataset.err='1';mfmCount(f);return;}
  /* nothing filled in or changed: the form closes quietly */
  if(secs||notes)toast('Saved '+[secs&&mcdS(secs,'profile section','profile sections'),notes&&mcdS(notes,'note','notes')].filter(Boolean).join(' and '));
  mfmClose('save');
}
/* Save while it writes: "Saving...", the form's buttons wait */
function mfmBusy(f,on){
  const sv=f.querySelector('[data-mf=save]'),sk=f.querySelector('[data-mf=skip]');
  sv.textContent=on?'Saving...':'Save';sv.disabled=sk.disabled=on;f.setAttribute('aria-busy',String(on));
}

/* ---- Settings > Nova AI: the Memory group ---- */
/* the switch waits, off and disabled, until the settings were read (mcdLoad, from pfShow); a read that failed says so */
const memSetDirText=()=>MCD.dirRead?MCD.dir:MCD.err?'Could not read the memory settings.':'Reading...';
const memSetHTML=()=>`<div class="pf-card"><div class="pf-row top" data-mem-row="on"><div class="lb">Memory<small>Nova AI keeps a short profile and notes about you as Markdown files in a folder, and reads them in each talk. Applies from the next talk.</small></div><button class="mini" data-act="mem-card">Open card</button>${pfSwitch('novaMemory','Memory',MCD.dirRead&&MCD.on,!MCD.dirRead)}</div>`+
    `<div class="pf-row top" data-mem-row="dir"><div class="lb">Folder<small class="url${MCD.dirRead||!MCD.err?'':' bad'}" data-out="memDir">${esc(memSetDirText())}</small><small>Change folder moves nothing. Nova AI uses the new folder from the next talk.</small></div><button class="mini" data-act="mem-open">Open folder</button><button class="mini" data-act="mem-change">Change folder</button></div></div>`+
    `<p class="nv-note">The profile and the notes Nova AI recalls are sent to Google with the talk.</p>`;
NOVA_SUM.memory=()=>!MCD.dirRead?(MCD.err?'Could not read the memory settings.':'Reading...'):MCD.on?'On. Nova AI reads your profile and notes in each talk.':'Off. Nova AI does not read or keep notes.';
function memSetPaint(){
  const el=PF.el;if(!el||PF.cur!=='nova')return;
  const sw=el.querySelector('[data-sw=novaMemory]');if(sw){sw.setAttribute('aria-checked',String(MCD.dirRead&&MCD.on));sw.disabled=!MCD.dirRead;}
  const d=el.querySelector('[data-out=memDir]'),t=memSetDirText();if(d&&d.textContent!==t)d.textContent=t;
  d?.classList.toggle('bad',!MCD.dirRead&&MCD.err);
  const s=el.querySelector('[data-nv-sum=memory]');if(s)s.textContent=NOVA_SUM.memory();
}
/* a click in the group; true when it was the group's. The switch and Change folder act only on the user's own click */
function memSetClick(t,e){
  const sw=t.closest('[data-sw=novaMemory]');
  if(sw){if(e.isTrusted&&MCD.dirRead&&!sw.disabled)memSetOn(!MCD.on);return true;}
  const a=t.closest('[data-act]')?.dataset.act;
  /* Open card: the way to the card when the hub has no room for its chip (memChipFit) */
  if(a==='mem-card'){if(e.isTrusted)memSetCard();return true;}
  if(a==='mem-open'){mcdFolder();return true;}
  if(a==='mem-change'){if(e.isTrusted)memSetDir();return true;}
  return false;
}
async function memSetCard(){await pfTryClose();if(PF.el)return;nsOpen('memory',{asked:true});}
async function memSetOn(on){
  const t0=performance.now();
  MCD.on=on;memSetPaint();
  try{const d=await memoryApi().dirSet({on});MCD.on=MEM.on=d?.on!==false;mcdLog(on?'on':'off',true,t0);
    toast(MCD.on?'Memory is on. Nova AI uses it from the next talk.':'Memory is off from the next talk. Your files stay in the folder.');}
  catch(e){MCD.on=!on;mcdLog(on?'on':'off',false,t0);toast('Could not change memory: '+mcdErr(e),5000);}
  mcdLoad();
}
/* from the path alone: a drive root, a home folder (X:\Users\<name>), Windows or Program Files (any drive); and a
   Notes folder with .md files in it (one listing; unreadable counts as none). The folder in use never asks */
const MEM_DIR_SYS=/^[a-z]:\\(?:windows|program files(?: \(x86\))?)(?:\\|$)/i;
/* also C:\Users itself and a share's root (\\server\share); slashes become backslashes and doubled ones (past a UNC
   start) one */
function memDirPlain(p){
  let s=String(p??'').trim().replace(/\//g,'\\');const unc=/^\\\\[^\\]/.test(s);
  s=(unc?'\\\\':'')+s.slice(unc?2:0).replace(/\\{2,}/g,'\\');
  return /^[a-z]:\\?$/i.test(s)||/^[a-z]:\\users(?:\\[^\\]+)?\\?$/i.test(s)||MEM_DIR_SYS.test(s)||/^\\\\[^\\]+\\[^\\]+\\?$/.test(s);
}
async function memDirRisky(p){
  const s=String(p??'').trim().replace(/[\\/]+$/,'');
  if(MCD.dir&&s.toLowerCase()===String(MCD.dir).replace(/[\\/]+$/,'').toLowerCase())return false;
  if(memDirPlain(p))return true;
  try{return (await FS.list(s+'\\Notes')).some(e=>!e.dir&&/\.md$/i.test(e.name));}catch{return false;}
}
async function memSetDir(){
  if(!IN_TAURI){toast('The demo has no folder.');return;}
  let p;try{p=await desktop.nova.clonePick(MCD.dir||null);}catch(e){toast('Could not open the folder picker: '+mcdErr(e),5000);return;}
  if(!p)return;
  /* a folder that is not Nova AI's own (a drive root, the home folder, a system folder) or already holds notes: ask once */
  if(await memDirRisky(p)){
    const ans=await askChoice('Use this folder?','This folder already holds files. Nova AI will treat every note file in its Notes folder as her memory. Use it anyway?',[['cancel','Cancel',false,true],['use','Use it']]);
    if(ans!=='use')return;}
  const t0=performance.now();
  try{const d=await memoryApi().dirSet({dir:p});MCD.dir=String(d?.dir??p);mcdLog('dir',true,t0);toast('Nova AI uses this folder from the next talk.');}
  catch(e){mcdLog('dir',false,t0);toast('Could not use that folder: '+mcdErr(e),5000);}
  mcdLoad();
}
