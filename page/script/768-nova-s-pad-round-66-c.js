/* ==================== Nova AI's pad: the checklist card (round 66 C) ====================
   The kind 'pad' of Nova AI's surface (spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "Pad"; the
   look mockups/round66/c-pad-checklist.html): to-dos the user types into the card or says to Nova AI (show pad). Kept in
   canvas-terminal-nova-pad (PAD: items, file, seq; a broken value starts empty and logs surface reset store). Each
   to-do: its text (cut to PAD_TEXT), done, a due day ('YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM', padDueWord words it), whether
   Nova AI added it, and where it went: Send to Claude pastes it into a Claude window's input without Enter
   (novaPasteNoEnter, the rules of terminal Send: nothing while Claude asks or shows a menu, a working Claude is waited
   for, a prompt the user sends meanwhile calls it off) and the row then follows that window's state (nsAgentState,
   from ckApply on a state change only). Text is set as text, never as HTML; the card body is .ns-q, so see_app names
   its controls by their labels only ("Tick to-do 3") and never reads a to-do. Nova AI hears to-do text only for a read,
   at most PAD_READ open lines inside novaUntrusted. Logs: pad {op, n} only, never text, file names or paths.
   Keep in a file (the chip menu): the pad links a Markdown checklist under the sidebar folder (padLink; the card's
   foot turns into a file name field). While linked the store keeps only {file}; the file is read (padRead) when the
   card opens and before every change and written after it (padWrite), one at a time (padDo, PAD_Q). Lines that are
   not checklist lines (padParse's other) and checklist lines nothing changed go back byte for byte, line endings
   kept (padFormat); a read that fails changes nothing and the card says so. */
const PAD_KEY='canvas-terminal-nova-pad',PAD_MAX=200,PAD_TEXT=300,PAD_READ=5,PAD_PLAN=1600;
/* other, src: the linked file's lines that are not to-dos (padParse) and its text as last read or written; err: what
   the card says when the file could not be read or written; rev: counts changes (padDo writes only after one) */
const PAD_DEF=()=>({items:[],file:null,seq:0,other:null,src:null,err:null,rev:0});
let PAD=PAD_DEF();
/* ids of to-dos whose Send waits for Claude (one at a time per to-do) */
const PAD_SENDING=new Set();
const PAD_DUE_RE=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
/* a due value as a Date at local midnight and its minutes (null when there is no time); null when it is no real date */
function padDueParts(due){
  const m=PAD_DUE_RE.exec(String(due??''));if(!m)return null;
  const [y,mo,d]=[+m[1],+m[2],+m[3]],day=new Date(y,mo-1,d);
  if(day.getFullYear()!==y||day.getMonth()!==mo-1||day.getDate()!==d)return null;
  if(m[4]!=null&&(+m[4]>23||+m[5]>59))return null;
  return{day,min:m[4]!=null?+m[4]*60+ +m[5]:null};
}
const padDueOk=due=>!!padDueParts(due);
const padP2=n=>String(n).padStart(2,'0');
const padYmd=d=>d.getFullYear()+'-'+padP2(d.getMonth()+1)+'-'+padP2(d.getDate());
const PAD_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/* whole days from today (the surface's clock) to a local midnight */
function padDays(day){const n=new Date(nsClock());return Math.round((day-new Date(n.getFullYear(),n.getMonth(),n.getDate()))/864e5);}
/* the due button's word and class: "Today 17:00", "Tomorrow", "Friday" (within the week), "12 Dec"; past: "Yesterday"
   or the date, class od (a time today that has passed is overdue too) */
function padDueWord(due){
  const p=padDueParts(due);if(!p)return{text:'No date',cls:''};
  const dd=padDays(p.day),tm=p.min!=null?' '+padP2(Math.floor(p.min/60))+':'+padP2(p.min%60):'';
  const date=p.day.getDate()+' '+PAD_MON[p.day.getMonth()];
  if(dd<0)return{text:dd===-1?'Yesterday':date,cls:'od'};
  if(dd===0){const n=new Date(nsClock()),late=p.min!=null&&n.getHours()*60+n.getMinutes()>p.min;return{text:'Today'+tm,cls:late?'od':'today'};}
  if(dd===1)return{text:'Tomorrow'+tm,cls:''};
  if(dd<7)return{text:NS_DAYS[p.day.getDay()]+tm,cls:''};
  return{text:date+tm,cls:''};
}
const padOverdue=i=>!i.done&&padDueWord(i.due).cls==='od';
const padToday=i=>!i.done&&padDueWord(i.due).cls==='today';
const padLeft=()=>PAD.items.filter(i=>!i.done).length;

/* ---- the saved pad: a bad value starts empty, a bad to-do is dropped (Review Focus 4) ---- */
function padItemOk(i){
  return!!i&&typeof i==='object'&&!Array.isArray(i)&&typeof i.id==='string'&&!!i.id&&typeof i.t==='string'&&typeof i.done==='boolean'&&
    (i.due===null||i.due===undefined||padDueOk(i.due))&&(i.nova===undefined||typeof i.nova==='boolean')&&(i.at===undefined||typeof i.at==='number'&&isFinite(i.at))&&
    (i.demo===undefined||typeof i.demo==='boolean');
}
function padLoad(){
  const d=PAD_DEF(),reset=()=>log.info('nova','surface',{what:'reset store',kind:'pad'});
  let r;try{r=store.get(PAD_KEY);}catch{r=null;}
  if(r==null){PAD=d;return;}
  /* a linked pad keeps only {file}: its to-dos are in the file */
  const linked=r&&typeof r==='object'&&!Array.isArray(r)&&r.items===undefined&&typeof r.file==='string'&&!!r.file;
  if(typeof r!=='object'||Array.isArray(r)||!Array.isArray(r.items)&&!linked){reset();PAD=d;return;}
  let bad=false;
  const ids=new Set();
  for(const i of r.items||[]){
    if(!padItemOk(i)||ids.has(i.id)){bad=true;continue;}
    ids.add(i.id);
    /* a window id names a window of this run only, so where a to-do went is not kept across a restart */
    d.items.push({id:i.id,t:i.t.slice(0,PAD_TEXT),done:i.done,due:i.due??null,nova:!!i.nova,at:i.at??0,sent:null,...(i.demo?{demo:true}:{})});
    if(d.items.length>=PAD_MAX)break;
  }
  if(r.file===null||r.file===undefined||typeof r.file==='string')d.file=r.file??null;else bad=true;
  d.seq=typeof r.seq==='number'&&isFinite(r.seq)?Math.max(0,Math.floor(r.seq)):0;
  /* the next id never repeats a kept one */
  for(const i of d.items){const n=+String(i.id).replace(/^p/,'');if(isFinite(n)&&n>d.seq)d.seq=n;}
  if(bad)reset();
  PAD=d;
}
function padSave(){store.set(PAD_KEY,PAD.file?{file:PAD.file}:{items:PAD.items.map(({f,...i})=>i),file:null,seq:PAD.seq});}
/* after every change: kept, and the chip and an open card repaint in the next frame */
function padChanged(){PAD.rev++;padSave();nsPaintSoon('pad');}
/* o.demo: added by the demo's scripted talk (demo, kept), which takes its earlier ones away before it adds again */
const padNew=(t,o={})=>({id:'p'+(++PAD.seq),t:String(t).replace(/[\r\n\t]+/g,' ').trim().slice(0,PAD_TEXT),done:false,due:o.due??null,nova:!!o.nova,at:nsClock(),sent:null,...(o.demo?{demo:true}:{})});

/* ---- the pad in a file (Keep in a file...) ---- */
/* a checklist line: its start (indent and bullet), the box, the text with an optional (due ...) at its end */
const PAD_LINE=/^(\s*[-*+] )\[([ xX])\] (.*)$/,PAD_DUE_AT=/^(.*?)\s*\(due (\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)\)\s*$/;
/* a file's text as to-dos ({t, done, due, f: what the line said}) and other: one entry per line, in place, the line
   with its own ending for every line that is not a to-do (headings, notes, blank lines, the empty last piece after
   a final line break) and null where a to-do stood. f keeps the to-do's place (k, its index in other) and its whole
   text as written (body: t is cut to PAD_TEXT for the card only). Pure. */
function padParse(text){
  const parts=String(text??'').split(/(\r\n|\n)/),items=[],other=[];
  for(let k=0;k<parts.length;k+=2){
    const s=parts[k],e=parts[k+1]??'',m=items.length<PAD_MAX?PAD_LINE.exec(s):null;
    let it=null;
    if(m){
      let body=m[3],due=null;const d=PAD_DUE_AT.exec(body);
      if(d&&padDueOk(d[2])){body=d[1];due=d[2];}
      const t=body.replace(/\t/g,' ').trim().slice(0,PAD_TEXT),done=m[2]!==' ';
      if(t)it={t,done,due,f:{raw:s,eol:e,pre:m[1],t,done,due,body,k:other.length}};
    }
    if(it){items.push(it);other.push(null);}else other.push(s+e);
  }
  return{items,other};
}
/* which to-dos stand in which of the file's places (each its own, f.k) and which are new: the file's order is the
   places in turn, then the new ones */
function padOrder(items,other){
  const slot=new Map(),fresh=[];
  for(const i of items){const k=i.f?.k;if(Number.isInteger(k)&&other[k]===null&&!slot.has(k))slot.set(k,i);else fresh.push(i);}
  return{slot,fresh,list:[...[...slot.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]),...fresh]};
}
/* the same layout back: other lines as they were, each to-do in its own place (a removed one's line goes; one nothing
   changed is its line as it was; a changed one is rebuilt from its whole text), new ones after the file's last
   to-do (else at the end), the file's own line ending. Pure: an untouched file comes back byte for byte. */
function padFormat(items,other){
  const eolOf=s=>s.endsWith('\r\n')?'\r\n':s.endsWith('\n')?'\n':'';
  let def='';
  for(const s of other)if(s!=null&&(def=eolOf(s)))break;
  if(!def)for(const i of items)if(i.f?.eol){def=i.f.eol;break;}
  def||='\n';
  const line=i=>{
    const f=i.f;
    if(f&&i.t===f.t&&i.done===f.done&&(i.due??null)===f.due)return[f.raw,f.eol];
    const txt=f&&i.t===f.t&&typeof f.body==='string'?f.body:i.t;
    return[(f?.pre??'- ')+'['+(i.done?'x':' ')+'] '+txt+(i.due?' (due '+i.due+')':''),f?.eol??def];
  };
  const {slot,fresh}=padOrder(items,other),out=[];let at=-1;
  other.forEach((s,k)=>{
    if(s==null){const i=slot.get(k);if(i)out.push(line(i));at=out.length;}
    else{const e=eolOf(s);out.push([s.slice(0,s.length-e.length),e]);}
  });
  if(fresh.length){
    const end=out.length&&out[out.length-1][0]===''&&out[out.length-1][1]===''?out.length-1:out.length;
    out.splice(at>=0?at:end,0,...fresh.map(line));
  }
  /* every line but the last ends with a line break */
  return out.map(([s,e],n)=>s+(n<out.length-1?e||def:e)).join('');
}
/* a file's text: {text}, {missing} (nothing there yet), or {error} (dir: it is a folder) */
async function padFileText(p){
  let es;try{es=await FS.list(FS.parent(p));}catch{return{error:true};}
  const k=FS.norm(p),e=es.find(x=>FS.norm(x.path)===k);
  if(!e)return{missing:true};
  if(e.dir)return{error:true,dir:true};
  try{const r=await FS.load(p);return r.kind==='text'&&!r.lossy?{text:r.text}:{error:true};}catch{return{error:true};}
}
/* the file's to-dos become the pad's: one the pad has with the same text keeps its object (id, From Nova AI, where it
   went); answers the pad's to-dos the file does not have */
function padAdopt(q){
  const pool=PAD.items.slice(),out=[];
  for(const x of q.items){
    const k=pool.findIndex(i=>i.t===x.t),o=k>=0?pool.splice(k,1)[0]:{id:'p'+(++PAD.seq),nova:false,at:0,sent:null};
    Object.assign(o,{t:x.t,done:x.done,due:x.due,f:x.f});out.push(o);
  }
  PAD.items=out;PAD.other=q.other;return pool;
}
/* what the card says names the file; what Gemini hears (an act's error) says "the file" only (a name is data, never
   outside an untrusted block) */
const padCantRead=p=>'Could not read '+baseName(p)+'. Nothing was changed.',PAD_CANT_READ='Could not read the file. Nothing was changed.';
const padGoneSay=p=>baseName(p)+' is gone. Keep in Nova, then keep it in a file again.',PAD_GONE='The file is gone. Keep in Nova, then keep it in a file again.';
const PAD_CANT_WRITE='Could not write the file. Nothing was changed.';
/* reads the linked file into the pad. A linked file that is not there (gone since it was read or linked: padLink
   always makes it) refuses: the pad stays as it was and nothing writes it again, so only padLink makes a file */
async function padRead(){
  const p=PAD.file;if(!p)return{ok:true};
  const r=await padFileText(p);
  if(PAD.file!==p)return{error:'pad: the file changed.'};
  if(r.error){PAD.err=padCantRead(p);nsPaintSoon('pad');log.info('nova','pad',{op:'read failed',n:0});return{error:PAD_CANT_READ};}
  if(r.missing){PAD.err=padGoneSay(p);nsPaintSoon('pad');log.info('nova','pad',{op:'file gone',n:0});return{error:PAD_GONE};}
  PAD.err=null;
  PAD.src=r.text;padAdopt(padParse(r.text));
  nsPaintSoon('pad');
  return{ok:true};
}
/* writes the pad into the linked file (nothing when the text is what the file holds) */
async function padWrite(){
  const p=PAD.file;if(!p)return{ok:true};
  /* the pad in the file's order, so the written to-dos and PAD.items line up again below */
  PAD.items=padOrder(PAD.items,PAD.other||['']).list;
  const text=padFormat(PAD.items,PAD.other||['']);
  if(text===PAD.src)return{ok:true};
  try{await FS.write(p,text);}
  catch{PAD.err='Could not write '+baseName(p)+'.';nsPaintSoon('pad');log.info('nova','pad',{op:'write failed',n:0});return{error:PAD_CANT_WRITE};}
  PAD.src=text;PAD.err=null;
  const q=padParse(text);PAD.other=q.other;q.items.forEach((x,k)=>{if(PAD.items[k])PAD.items[k].f=x.f;});
  nsPaintSoon('pad');
  return{ok:true};
}
/* one file job at a time */
let PAD_Q=Promise.resolve();
function padQueue(fn){const run=PAD_Q.then(fn);PAD_Q=run.catch(()=>{});return run;}
/* a change: the file read first (a read error refuses it), fn, then the file written when fn changed something */
function padDo(fn){
  return padQueue(async()=>{
    if(PAD.file){const r=await padRead();if(r.error)return r;}
    const rev=PAD.rev,out=await fn();
    if(PAD.file&&PAD.rev!==rev&&!out?.error){const w=await padWrite();if(w.error)return w;}
    return out;
  });
}
const PAD_OUT='The file must be inside the sidebar folder.';
/* links the pad to a file under the sidebar folder (a relative name is taken from that folder; .md added when the
   name has no extension) or, with null, unlinks it (Keep in Nova; the to-dos stay). An existing file is read first:
   its lines stay and the pad's to-dos it does not have go in after its own; a missing one is made now (empty, or
   holding the pad's to-dos): padLink is the only way a file is made. Answers {ok} or {error} */
function padLink(path){
  return padQueue(async()=>{
    if(path==null){
      if(!PAD.file)return{ok:true};
      PAD.file=null;PAD.other=null;PAD.src=null;PAD.err=null;for(const i of PAD.items)delete i.f;
      padChanged();log.info('nova','pad',{op:'unlink',n:PAD.items.length});
      return{ok:true};
    }
    const raw=String(path).replace(/[\r\n\t]+/g,' ').replace(/^["'`\s]+|["'`\s]+$/g,'');
    if(!raw)return{error:'Type a file name, like TODO.md.'};
    if(raw.split(/[\\/]+/).some(x=>/^[. ]+$/.test(x)&&x.includes('..'))||REAL&&/^[a-zA-Z]:(?![\\/])/.test(raw))return{error:PAD_OUT};
    const p=novaJoin(extOf(raw)?raw:raw+'.md');
    if(!within(p,spRoot())||isRoot(p))return{error:PAD_OUT};
    const r=await padFileText(p);
    if(r.dir)return{error:baseName(p)+' is a folder. Name a file.'};
    if(r.error)return{error:padCantRead(p)};
    /* the pad as it was, to put back when the link cannot be made (padAdopt changes the to-dos it matches) */
    const was={items:PAD.items.slice(),file:PAD.file,other:PAD.other,src:PAD.src,seq:PAD.seq,err:PAD.err},
      copies=PAD.items.map(i=>({...i}));
    const back=why=>{
      was.items.forEach((o,k)=>{for(const key of Object.keys(o))delete o[key];Object.assign(o,copies[k]);});
      Object.assign(PAD,was);nsPaintSoon('pad');return{error:why};
    };
    for(const i of PAD.items)delete i.f;
    PAD.file=p;PAD.err=null;
    let add=PAD.items.length;
    if(r.missing){PAD.src=null;PAD.other=[''];}
    else{
      PAD.src=r.text;const rest=padAdopt(padParse(r.text)),room=Math.max(0,PAD_MAX-PAD.items.length);
      /* the file and the pad together hold more than PAD_MAX: no link, nothing lost */
      if(rest.length>room){const n=rest.length-room;
        return back('The list holds at most '+PAD_MAX+' to-dos: '+n+" of Nova's to-dos would not fit in "+baseName(p)+'. Nothing was changed.');}
      PAD.items.push(...rest);add=rest.length;
    }
    if(add||r.missing){
      const w=await padWrite();
      /* the file could not take the pad's to-dos: nothing changes, so none is lost */
      if(w.error)return back('Could not write '+baseName(p)+'. Nothing was changed.');
    }
    padChanged();log.info('nova','pad',{op:'link',n:PAD.items.length});
    return{ok:true};
  });
}

/* ---- names: "3" or "number 3\" in the card's order, else the to-do's words (novaPick); two close ones answer the
   numbers to choose from, never the texts (to-do text reaches Nova AI only inside an untrusted read) ---- */
function padFind(ref){
  const s=String(ref??'').trim();
  if(!s)return{error:'pad: say which to-do (its number or words).'};
  const m=/^(?:number\s*|no\.?\s*|#)?(\d{1,3})$/i.exec(s);
  if(m){const it=PAD.items[+m[1]-1];return it?{item:it}:{error:'pad: there is no to-do number '+m[1]+'. The list has '+PAD.items.length+'.'};}
  if(!PAD.items.length)return{error:'pad: the list is empty.'};
  const r=novaPick(s,PAD.items.map((i,k)=>({names:[i.t],label:String(k+1),v:i})));
  if(r.item)return{item:r.item};
  if(r.choices)return{error:'pad: more than one to-do fits. Which number? They are on the card.',choices:r.choices};
  return{error:'pad: no to-do fits those words.'};
}

/* ---- what Nova AI does (show pad) ---- */
const PAD_DUE_BAD='pad: due must be a date like 2026-12-12.';
function padAct(a,ctx){
  const left=()=>' '+padLeft()+' left.',dueSay=d=>' Due '+padDueWord(d).text+'.';
  if(a.due!=null&&!padDueOk(a.due))return{error:PAD_DUE_BAD};
  if(a.add!=null){
    if(a.item!=null||a.set!=null||a.clear_done)return{error:'pad: add new to-dos in a call of its own.'};
    const ts=a.add.map(t=>String(t).replace(/[\r\n\t]+/g,' ').trim()).filter(Boolean);
    if(!ts.length)return{error:'pad: add needs the to-do text.'};
    /* the demo's talk played again: its own earlier to-dos go first, so they never pile up (the user's stay) */
    const demo=!!ctx?.demo,keep=demo?PAD.items.filter(i=>!i.demo):PAD.items;
    if(keep.length+ts.length>PAD_MAX)return{error:'pad: the list holds at most '+PAD_MAX+' to-dos. Clear the done ones first.'};
    PAD.items=keep;
    for(const t of ts)PAD.items.push(padNew(t,{due:a.due??null,nova:true,demo}));
    padChanged();log.info('nova','pad',{op:'add',n:ts.length});
    return{ok:true,said:ts.length===1?'Added.'+(a.due?dueSay(a.due):'')+left():'Added '+ts.length+'.'};
  }
  if(a.clear_done){
    const n=PAD.items.filter(i=>i.done).length;PAD.items=PAD.items.filter(i=>!i.done);
    padChanged();log.info('nova','pad',{op:'clear',n});
    /* "delete my to-do" comes here too: never let nothing removed pass for cleared */
    if(!n&&PAD.items.length)return{ok:true,said:'Nothing was removed: no to-do is ticked done. '+padLeft()+' left. To delete one, call again with item and set remove.'};
    return{ok:true,said:'Cleared '+n+' done.'};
  }
  if(a.item!=null||a.set!=null){
    if(a.item==null)return{error:'pad: set needs item, the to-do (its number or words).'};
    const set=a.set??(a.due!=null?'due':null);
    if(!set)return{error:'pad: say what to do with it: set done, open, remove or due.'};
    const f=padFind(a.item);if(!f.item)return f;
    const it=f.item;
    if(set==='done'){it.done=true;padChanged();log.info('nova','pad',{op:'done',n:1});return{ok:true,said:'Marked done.'+left()};}
    if(set==='open'){it.done=false;padChanged();log.info('nova','pad',{op:'open',n:1});return{ok:true,said:'Back on the list.'};}
    if(set==='remove'){PAD.items=PAD.items.filter(i=>i!==it);padChanged();log.info('nova','pad',{op:'remove',n:1});return{ok:true,said:'Removed.'};}
    if(set==='due'){if(a.due==null)return{error:PAD_DUE_BAD};it.due=a.due;padChanged();log.info('nova','pad',{op:'due',n:1});return{ok:true,said:'Due '+padDueWord(a.due).text+'.'};}
    return{error:'pad: set must be done, open, remove or due.'};
  }
  /* a read: the counts to say, and at most PAD_READ open lines as data */
  log.info('nova','pad',{op:'read',n:PAD.items.length});
  if(!PAD.items.length)return{ok:true,said:'The list is empty.'};
  const od=PAD.items.filter(padOverdue).length,td=PAD.items.filter(padToday).length;
  const said=[padLeft()+' left',od?od+' overdue':'',td?td+' due today':''].filter(Boolean).join(', ')+'.';
  const open=PAD.items.map((i,k)=>[i,k+1]).filter(([i])=>!i.done).slice(0,PAD_READ);
  if(!open.length)return{ok:true,said};
  /* the wrapped lines always fit novaResult's plan (PAD_PLAN) with the closing tag, also after novaUntrusted's
     escaping: each to-do's text is cut shorter until they do */
  let cap=PAD_TEXT,plan;
  do{plan=novaUntrusted(open.map(([i,n])=>n+'. '+i.t.slice(0,cap)+(i.t.length>cap?'...':'')+(i.due?' (due '+padDueWord(i.due).text+')':'')).join('\n'),'pad');cap-=20;}
  while(plan.length>PAD_PLAN&&cap>0);
  return{ok:true,said:said+' '+NOVA_UNTRUSTED_NOTE,plan};
}

/* ---- the due button's cycle: No date, Today 17:00, Tomorrow, the coming Friday (at least two days on), No date; an
   overdue day goes to No date ---- */
function padCycle(due){
  const p=padDueParts(due);if(!p)return padYmd(new Date(nsClock()))+'T17:00';
  const dd=padDays(p.day),n=new Date(nsClock()),day=k=>{const d=new Date(n.getFullYear(),n.getMonth(),n.getDate()+k);return padYmd(d);};
  if(dd===0)return day(1);
  if(dd===1){let k=2;while(new Date(n.getFullYear(),n.getMonth(),n.getDate()+k).getDay()!==5)k++;return day(k);}
  return null;
}

/* ---- Send to Claude ---- */
const padWin=wid=>tiles.find(o=>o.wid===wid&&tfLive(o))||null;
/* where a to-do went, when that window is still there */
function padSentWin(i){return i.sent?padWin(i.sent.wid):null;}
/* a window closed: its rows drop their Claude line */
function padGone(wid){
  let n=0;for(const i of PAD.items)if(i.sent?.wid===wid){i.sent=null;n++;}
  if(n)padChanged();
}
/* the menu under the row's button: the live Claude windows, front first (state and bar number as hints), then a new
   one in the sidebar folder */
function padSend(id,at){
  const it=PAD.items.find(i=>i.id===id);if(!it||it.done)return;
  const r=(at?.isConnected&&at.getClientRects().length?at:NS.layer).getBoundingClientRect();
  const z=o=>+o.el.style.zIndex||0,wins=tiles.filter(o=>tfLive(o)&&!tmAtWork(o)).sort((a,b)=>z(b)-z(a));
  const item=w=>{const n=hkOrder().indexOf(w)+1;
    return['✻',ckName(w),CLAUDE,()=>{padSendTo(it,w).catch(()=>{});},[CK_LABEL[w.ag?.st]||'',n?'window '+n:''].filter(Boolean).join(', ')];};
  const groups=[];
  if(wins.length)groups.push({items:wins.map(item)});
  groups.push({items:[['✻','New Claude window in '+baseName(rootPath),CLAUDE,()=>{padOpenSend(it).catch(()=>{});}]]});
  const m=openMenu(r.left,r.bottom+6,{title:'Send to Claude',noShells:true,groups});m.dataset.from='ns-pad';
  /* Esc gives the keys back to the row's Send, also when the card drew the row anew meanwhile */
  if(at?.isConnected)m._back=at;
  m._backFind=()=>NS.layer.querySelector('li[data-id="'+CSS.escape(id)+'"] .ns-pd-send');
}
const padNo=why=>{toast(why,4000);return{error:why};};
/* the Waiting for Claude note goes when the wait ends with nothing to say (the to-do was ticked or removed) */
function padUntoast(msg){for(const t of document.querySelectorAll('.toast.on,#toast.on'))if(t.textContent===msg){clearTimeout(toastTimer);t.classList.remove('on');}}
/* the to-do into Claude window w's input as one paste, never Enter (novaPasteNoEnter). A working Claude is waited for
   (TF_WAIT, the screen read again right before); a prompt the user sends there meanwhile, the to-do ticked or removed,
   or the window closing calls it off */
async function padSendTo(it,w){
  if(PAD_SENDING.has(it.id))return padNo('Nova is still sending this to-do.');
  PAD_SENDING.add(it.id);
  try{
    const t0=Date.now(),p0=w.ckPrompts||0,wait='Waiting for Claude in '+ckName(w)+' to finish';let told=false;
    for(;;){
      if(!PAD.items.includes(it)||it.done){if(told)padUntoast(wait);return{error:'gone'};}
      if((w.ckPrompts||0)>p0)return padNo('You sent Claude in '+ckName(w)+' a prompt yourself, so nothing was typed');
      const r=novaPasteNoEnter(w,it.t);
      if(r.ok){
        it.sent={wid:w.wid,p0:w.ckPrompts||0,st:'input'};
        /* closing the window drops the rows' Claude line (onClose: closeTile runs it once; t.stop is for springs and
           runs on every drag, resize or minimize) */
        if(!w.padClose){w.padClose=true;const oc=w.onClose;w.onClose=()=>{try{oc?.();}finally{padGone(w.wid);}};}
        padChanged();jumpLate(w,hkShow);
        log.info('nova','pad',{op:'send',n:1});
        const said='Pasted into Claude in '+ckName(w)+'. Not sent: press Enter there.';toast(said);return{ok:true,said};
      }
      if(!r.wait)return padNo(r.why+' Nothing was typed.');
      if(Date.now()-t0>=TF_WAIT)return padNo('Claude in '+ckName(w)+' was not done after 30 seconds, so nothing was typed');
      if(!told){told=true;toast(wait,TF_WAIT,{untapped:true});}
      await ckSleep(400);
    }
  }finally{PAD_SENDING.delete(it.id);}
}
/* a new Claude window in the sidebar folder; the to-do goes in once Claude sits idle at its input box, at most TF_WAIT */
async function padOpenSend(it){
  const w=openAgent(rootPath,{cmd:CK.agentCmd()});bringToFront(w);ping(w);
  const name=ckName(w),t0=Date.now(),p0=w.ckPrompts||0;
  while(Date.now()-t0<TF_WAIT){
    await ckSleep(400);
    if(!PAD.items.includes(it)||it.done)return{error:'gone'};
    if((w.ckPrompts||0)>p0)return padNo('You sent Claude in '+name+' a prompt yourself, so nothing was typed');
    const r=novaClaudeReady(w);
    if(r.ok)return padSendTo(it,w);
    if(!r.wait)return padNo(r.why+' Nothing was typed.');
  }
  return padNo('Claude in '+name+' was not ready after 30 seconds, so nothing was typed');
}
/* from ckApply, on a state change only: the rows sent to window t follow it. In Claude's input until a prompt is sent
   there and Claude works; working until it is done (or idle); the line goes when Claude ends */
function nsAgentState(t,prev,st){
  try{
    let ch=false;
    for(const i of PAD.items){
      const s=i.sent;if(!s||s.wid!==t.wid)continue;
      if(st==='ended'||!tfLive(t)){i.sent=null;ch=true;}
      else if(s.st==='input'&&st==='working'&&(t.ckPrompts||0)>s.p0){s.st='working';ch=true;}
      else if(s.st==='working'&&(st==='done'||st==='idle'||st==='failed')){s.st='done';ch=true;}
    }
    if(ch)padChanged();
  }catch(e){log.warn('nova','pad state failed',{reason:e?.message??String(e)});}
}

/* ---- the card ---- */
const PAD_IC={
  pad:nsSv('<path d="M4 2.5h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/><path d="M5.5 6.5l1.2 1.2L9 5.4M5.5 10.5h5"/>'),
  check:nsSv('<path d="M3.5 8.5l3 3 6-6.5" stroke-width="2.2"/>'),
  ok:nsSv('<path d="M3.5 8.5l3 3 6-6.5"/>'),
  mic:nsSv('<rect x="6" y="2" width="4" height="7.5" rx="2"/><path d="M3.8 8a4.2 4.2 0 0 0 8.4 0M8 12.2V14"/>'),
  cli:nsSv('<path d="M2.5 8h8M7.5 4.5L11 8l-3.5 3.5M13.5 3v10"/>'),
  file:nsSv('<path d="M4 1.5h5.5L13 5v9a.5.5 0 0 1-.5.5h-8.5A.5.5 0 0 1 3.5 14V2a.5.5 0 0 1 .5-.5z"/><path d="M9.5 1.5V5H13M5.5 8.5h5M5.5 11h3.5"/>')};
const padEl=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
/* the frame once (the add field keeps its focus and what is typed across repaints), then the ring, the summary and
   the rows */
function padBody(b){
  if(!b._pd){
    b._pd=true;b.classList.add('ns-q');
    b.innerHTML=`<div class="ns-pd-hd"><span class="ns-pd-ring"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="tr" cx="18" cy="18" r="15.5" pathLength="100"/><circle class="pg" cx="18" cy="18" r="15.5" pathLength="100"/></svg><b></b></span>`+
      `<div class="ns-pd-sum"><b></b><small></small></div></div><ul class="ns-pd-l"></ul>`+
      `<p class="ns-pd-err" role="alert" dir="auto" hidden></p>`+
      `<label class="ns-add"><input type="text" dir="auto" maxlength="${PAD_TEXT}" placeholder="Add a to-do" aria-label="Add a to-do" data-key="nova.cardadd"><span>${PAD_IC.mic}or say it</span></label>`+
      `<label class="ns-add ns-pd-file" hidden><input type="text" dir="auto" maxlength="400" placeholder="TODO.md" aria-label="File for the to-dos" data-key="nova.cardadd"><span>in the sidebar folder</span></label>`;
    for(const i of b.querySelectorAll('.ns-add input'))hkHint(i);
    padWire(b);
  }
  padPaint(b);
}
function padPaint(b){
  /* a row whose window went away (closed while Nova did not see it) loses its Claude line */
  for(const i of PAD.items)if(i.sent&&!padSentWin(i))i.sent=null;
  const n=PAD.items.length,d=n-padLeft(),od=PAD.items.filter(padOverdue).length,td=PAD.items.filter(padToday).length;
  const cl=PAD.items.filter(i=>!i.done&&i.sent&&i.sent.st!=='done').length;
  b.querySelector('.ns-pd-ring .pg').style.strokeDashoffset=(100*(1-(n?d/n:0))).toFixed(2);
  b.querySelector('.ns-pd-ring b').textContent=d+'/'+n;
  b.querySelector('.ns-pd-sum b').textContent=d+' of '+n+' done';
  const sm=b.querySelector('.ns-pd-sum small'),parts=[];
  if(od){const e=padEl('em','od',od+' overdue');parts.push(e);}
  if(td)parts.push(td+' due today');
  if(cl)parts.push(cl+' with Claude');
  sm.replaceChildren();
  if(!parts.length)sm.textContent='Nothing due';
  else parts.forEach((p,k)=>{if(k)sm.append(' · ');sm.append(p);});
  const ul=b.querySelector('.ns-pd-l');
  /* a row's control that had the keys has them again after the rebuild */
  nsKeepFocus(ul,'pd',()=>ul.replaceChildren(...PAD.items.map((i,k)=>padRow(i,k+1))));
  const er=b.querySelector('.ns-pd-err'),et=b._pdErr||PAD.err||'';er.textContent=et;er.hidden=!et;
}
function padRow(i,n){
  const li=padEl('li');li.dataset.id=i.id;li.setAttribute('dir','auto');
  const w=padSentWin(i),cs=w?i.sent.st:'';
  li.className=(i.done?'done':'')+(cs?' cl-'+cs:'');
  const cb=padEl('button','ns-pd-cb');cb.type='button';cb.dataset.pd='tick';cb.setAttribute('aria-label','Tick to-do '+n);cb.setAttribute('aria-pressed',String(i.done));cb.innerHTML=PAD_IC.check;
  const m=padEl('div','ns-pd-m'),tx=padEl('span','ns-pd-tx',i.t);tx.setAttribute('dir','auto');
  const meta=padEl('span','ns-pd-meta'),dw=padDueWord(i.due);
  const due=padEl('button','ns-pd-due'+(i.due?(dw.cls?' '+dw.cls:''):' none'),dw.text);due.type='button';due.dataset.pd='due';
  due.dataset.tip='Change the date';due.setAttribute('aria-label','Due date of to-do '+n);
  meta.append(due);
  if(i.nova){const f=padEl('span','ns-pd-from');f.innerHTML=PAD_IC.mic;f.append('From Nova AI');meta.append(f);}
  if(w){
    const name=ckName(w),c=padEl('span','ns-pd-cl'+(cs==='done'?' ok':''));
    if(cs==='working'){c.append(padEl('i'),'Claude in '+name+', working');}
    else if(cs==='done'){c.innerHTML=PAD_IC.ok;c.append('Claude finished, check it');}
    else c.textContent="In Claude's input in "+name;
    meta.append(c);
  }
  m.append(tx,meta);li.append(cb,m);
  /* no Send while the to-do sits in that Claude's input or Claude works on it (a second Send would paste it twice) */
  if(!i.done&&cs!=='working'&&cs!=='input'){
    const s=padEl('button','ns-pd-send');s.type='button';s.dataset.pd='send';s.dataset.tip='Send to Claude';s.setAttribute('aria-label','Send to-do '+n+' to Claude');
    s.innerHTML=PAD_IC.cli;s.append(padEl('span',null,'Send to Claude'));li.append(s);
  }
  return li;
}
/* the card's clicks and its add field (once per card body) */
function padWire(b){
  b.addEventListener('click',e=>{
    const btn=e.target.closest('[data-pd]'),li=btn?.closest('li'),id=li?.dataset.id;if(!id||!PAD.items.some(i=>i.id===id))return;
    const k=btn.dataset.pd,find=()=>PAD.items.find(i=>i.id===id);
    if(k==='tick'){
      /* a linked file is read first: the tick applies to that to-do as the file has it now */
      padDo(()=>{const it=find();if(!it)return{error:'gone'};
        it.done=!it.done;padChanged();log.info('nova','pad',{op:it.done?'done':'open',n:1});
        /* the tick pops once the row is painted again */
        if(!RM.matches)requestAnimationFrame(()=>requestAnimationFrame(()=>{
          const cb=b.querySelector(`li[data-id="${CSS.escape(id)}"] .ns-pd-cb`);
          cb?.animate([{transform:'scale(.8)'},{transform:'none'}],{duration:NS_SP.dur,easing:NS_SP.easing});}));
        return{ok:true};}).catch(()=>{});
    }else if(k==='due')padDo(()=>{const it=find();if(!it)return{error:'gone'};it.due=padCycle(it.due);padChanged();log.info('nova','pad',{op:'due',n:1});return{ok:true};}).catch(()=>{});
    else if(k==='send')padSend(id,btn);
  });
  const inp=b.querySelector('.ns-add:not(.ns-pd-file) input'),fin=b.querySelector('.ns-pd-file input');
  /* keys: nova.cardadd
     Enter in the add field adds the to-do; the field keeps the keys for the next one */
  inp.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
    e.preventDefault();e.stopPropagation();
    const t=inp.value.replace(/[\r\n\t]+/g,' ').trim();if(!t)return;
    if(PAD.items.length>=PAD_MAX){toast('The list holds at most '+PAD_MAX+' to-dos. Clear the done ones first.',4000);return;}
    inp.value='';
    padDo(()=>{
      if(PAD.items.length>=PAD_MAX){toast('The list holds at most '+PAD_MAX+' to-dos. Clear the done ones first.',4000);return{error:'full'};}
      const it=padNew(t);PAD.items.push(it);padChanged();log.info('nova','pad',{op:'add',n:1});
      if(!RM.matches)requestAnimationFrame(()=>requestAnimationFrame(()=>{
        b.querySelector(`li[data-id="${CSS.escape(it.id)}"]`)?.animate([{opacity:0,transform:'translateY(-4px)'},{opacity:1,transform:'none'}],{duration:220,easing:NS_OUT});}));
      return{ok:true};
    }).then(r=>{if(r?.error&&!inp.value)inp.value=t;},()=>{if(!inp.value)inp.value=t;});
  });
  /* keys: nova.cardadd app.escape
     the file name field (Keep in a file...): Enter links the pad to that file, Esc goes back to the add field */
  fin.addEventListener('keydown',e=>{
    if(e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();padFileMode(b,false,true);return;}
    if(e.key!=='Enter')return;
    e.preventDefault();e.stopPropagation();
    padLink(fin.value).then(r=>{
      if(r?.error){b._pdErr=r.error;padPaint(b);return;}
      padFileMode(b,false,true);
    },()=>{});
  });
}
/* the card's foot: the file name field (on) or the add field; back: the keys go to the add field */
function padFileMode(b,on,back){
  const add=b.querySelector('.ns-add:not(.ns-pd-file)'),fl=b.querySelector('.ns-pd-file');if(!add||!fl)return;
  add.hidden=on;fl.hidden=!on;b._pdErr=null;
  if(on){const i=fl.querySelector('input');i.value='';i.focus({preventScroll:true});}
  else if(back)add.querySelector('input').focus({preventScroll:true});
  padPaint(b);
}
/* the chip menu's Keep in a file...: the card opens with its foot as the file name field */
function padAskFile(){
  nsOpen('pad');
  const b=NS.chips.get('pad')?.card?.querySelector('.ns-body');
  if(b)padFileMode(b,true);
}

nsReg('pad',{
  title:'To-dos',icon:PAD_IC.pad,color:'var(--yellow)',w:350,hand:'To-dos',
  /* its chip is always in the dock, also with no to-do (the user, 2026-12-14) */
  always:true,
  label:()=>padLeft()+' left',tip:()=>'To-dos, '+padLeft()+' left',meta:()=>padLeft()+' left'+(PAD.file?' · '+baseName(PAD.file):''),
  body:b=>padBody(b),
  /* the chip menu: Keep in a file... or, while linked, Keep in Nova */
  menu:()=>[PAD.file?[PAD_IC.file,'Keep in Nova',NS_G,()=>{padLink(null).catch(()=>{});}]:[PAD_IC.file,'Keep in a file...',NS_G,()=>padAskFile()]],
  /* a linked file is read as the card opens */
  open:()=>{if(PAD.file)padDo(()=>({ok:true})).catch(()=>{});},
  line:'the to-do list. args: add (list), due (YYYY-MM-DD), item (number or words) with set (done, open, remove to delete it, due), clear_done (ticked ones only)',
  params:{type:'object',properties:{add:{type:'array',items:{type:'string'}},due:{type:'string'},item:{type:'string'},set:{type:'string',enum:['done','open','remove','due']},clear_done:{type:'boolean'}}},
  readOpens:true,act:(a,ctx)=>padDo(()=>padAct(a,ctx)),
  /* What Nova AI did (memory only): what the call did, never a to-do's text */
  nd:a=>Array.isArray(a.add)?'Pad: added '+a.add.length:a.clear_done?'Pad: cleared done':
    a.set?{done:'Pad: marked done',open:'Pad: back on the list',remove:'Pad: removed',due:'Pad: new date'}[a.set]||'Pad':a.due?'Pad: new date':'Pad: read'});
try{padLoad();}catch(e){PAD=PAD_DEF();log.error('nova','pad could not start',{reason:e?.message??String(e)});}
