/* ==================== Nova's surface: the show tool ====================
   One declared tool for every card kind (spec docs/superpowers/specs/2026-12-10-nova-visual-surface-design.md, "How
   Nova shows a card"), built like helm_tool's map: show {kind, args?, open?, details?}. kind is an enum of the
   registered kinds (NS_KINDS; test kinds, whose names start with __, run but are never declared); its description is
   one head sentence, the time now (nsNowLine, so Gemini can turn "Friday" or "at three" into a date) and one
   'kind: line' per kind. details:true answers the kind's line and schema and runs nothing; args (a JSON object as a
   string, nulls dropped) is checked with novaSchemaCheck against the kind's params and a bad call answers the error
   and the schema and runs nothing; then the kind's act runs and, when it did not fail, the kind is shown: open:true
   (the user asked to see it) opens its card with the fresh ring, unless a question (dialogOpen) or the tour is on
   screen; otherwise its chip lands with the gold dot and a ping (nsChip). The log: nsChip's surface shown line
   (the kind's key, asked); never arguments or answers. */
const NS_SHOW_HEAD="Shows Nova's cards in her dock and changes what they hold. kind picks the card; args is a JSON object of the kind's fields, as its line says (leave it out to just show the card); open:true only when the user asked to see it. details:true answers a kind's fields.";
const NS_DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
/* "Now: Thursday 2026-12-10 14:05 local." from the surface's clock, in the PC's own time zone */
function nsNowLine(){
  const d=new Date(nsClock()),p=n=>String(n).padStart(2,'0');
  return 'Now: '+NS_DAYS[d.getDay()]+' '+d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())+' local.';
}
/* the kinds the catalog declares: registered, never a test kind and never one with def.noShow (the web card: Nova shows
   it through its alias kinds, answer and news, whose schemas stay as they are) */
const nsShowKinds=()=>Object.keys(NS_KINDS).filter(k=>!k.startsWith('__')&&!NS_KINDS[k].noShow);
async function nsShowTool(a,ctx){
  const kind=novaStr(a.kind),def=kind&&Object.hasOwn(NS_KINDS,kind)&&!NS_KINDS[kind].noShow?NS_KINDS[kind]:null;
  if(!def){const ks=nsShowKinds();return{error:'No such card.'+(ks.length?' Kinds: '+ks.join(', ')+'.':''),choices:ks};}
  const schema=def.params||{type:'object',properties:{}},text=JSON.stringify(schema);
  if(novaBool(a.details)===true)return{ok:true,tool:kind,description:def.line,parameters:text};
  /* she is showing the answer or the news herself (the call may fail its check and be sent again): no item of Helm's own
     in the Web card for the search besides (the user, 2026-12-15: it opened the answer and the news together) */
  if(nsKindOf(kind)==='web')wsAutoOff();
  let args=a.args;
  if(args==null||(typeof args==='string'&&!args.trim()))args={};
  else if(typeof args==='string'){try{args=JSON.parse(args);}catch{return{error:'show: args must be a JSON object.',parameters:text};}}
  /* a call without args is a read: its required fields are for calls that set something (one sent as null still asks) */
  const read=!!args&&typeof args==='object'&&!Array.isArray(args)&&!Object.keys(args).length;
  /* fields sent as null count as left out, so a kind never sees null */
  if(args&&typeof args==='object'&&!Array.isArray(args))args=Object.fromEntries(Object.entries(args).filter(([,v])=>v!=null));
  const bad=read?null:novaSchemaCheck(kind,schema,args);if(bad)return{error:bad,parameters:text};
  const r=def.act?await def.act(args,ctx):{ok:true};
  /* a failed act, or one waiting for the user's approval, shows nothing; so does an act that says shown:false */
  if(r&&typeof r==='object'&&(r.error!=null||r.needs_approval||r.shown===false))return r;
  /* an answer and the news are what a search was for: they open by themselves (def.opens) */
  nsLand(kind,novaBool(a.open)===true||def.opens===true&&!read);
  return r;
}
/* a kind whose content changed lands: its open card comes to the front with the fresh ring; else its chip lands, and
   opens its card when want (the user asked, or the kind opens by itself) and no question (dialogOpen) or the tour is on
   screen. An answer or news lands on the web card (nsKindOf); so does the item Helm adds by itself for a search Nova
   did not show (part 7671) */
function nsLand(kind,want){
  kind=nsKindOf(kind);
  const open=NS.chips.get(kind);
  if(open?.card&&!open.closing){
    /* its card is open: the user sees the change there, so the chip gets no gold dot and no ping, only the fresh ring */
    open.btn.classList.remove('new');open.unseen=false;nsRender();
    nsFront(open.card);nsFresh(open.card);
    log.info('nova','surface',{what:'shown',kind:nsKindLog(kind),asked:true});
  }else{
    const asked=!!want&&!dialogOpen&&!ONB;
    nsChip(kind,{asked,by:'nova'});
    if(asked)nsOpen(kind,{fresh:true});
  }
  /* what the act changed: the chip and an open card repaint in the next frame */
  nsPaintSoon(kind);
}
Object.assign(NOVA_TOOLS,{
  show:{
    decl:all=>{const ks=nsShowKinds(),lines=ks.map(k=>k+': '+NS_KINDS[k].line).join('; ');
      return{name:'show',description:NS_SHOW_HEAD+' '+nsNowLine()+(lines?' Kinds: '+lines:''),
        parameters:{type:'object',properties:{kind:ks.length?{type:'string',enum:ks}:{type:'string'},args:{type:'string'},open:{type:'boolean'},details:{type:'boolean'}},required:['kind']}};},
    run:(a,ctx)=>nsShowTool(a,ctx)}});
