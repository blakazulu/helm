/* ==================== Nova AI's tool map (nova_tool) ====================
   Gemini fixes the tools when a talk starts (spec 2026-12-09, "One fact checked"), so the rarer flows sit behind one
   declared tool: nova_tool's description is a map, one 'name: line' per NOVA_MAP entry. A call with tool and
   details:true answers the entry's description and its parameters as JSON schema text and runs nothing; a call with
   tool and args (a JSON object as a string) checks them against the schema (novaSchemaCheck) and runs the entry, even
   without a details call first; a bad call answers the error naming the field plus the schema. An unknown name goes
   through novaPick over the names and lines (one good match runs, two or more answer choices). A KEYS id with details
   answers the shortcut's label and what it takes (NOVA_LABEL, NOVA_CATALOG_NOTE), "Run it with nova_action": every
   KEYS id runs through nova_action only. NOVA_MAP: name -> {line (about 50 to 70 characters, no name in it), nd (What
   Nova AI did's label), decl:{description, parameters}, run(args, ctx), app? (true or args => true: only in the app),
   main? (the argument What Nova AI did shows)}. Entries answer in the shapes of every tool. The log: the entry's name
   (NOVA_MAP's own keys, else other), list, details or run, ok and ms; never arguments. */
const NOVA_MAP={};
/* JSON text Nova AI cut off (2026-12-16: the live model often ends an args string early, '{"query":"latest RAM prices',
   and says the rest aloud): parsed as it is, else with its open string, objects and arrays closed (a dangling ',' or
   ':' dropped); undefined when even that is not JSON */
function novaJsonLoose(s){
  if(typeof s!=='string')return undefined;
  const t=s.trim();try{return JSON.parse(t);}catch{}
  if(t[0]!=='{'&&t[0]!=='[')return undefined;
  const st=[];let q=false,esc=false;
  for(const ch of t){
    if(q){if(esc)esc=false;else if(ch==='\\')esc=true;else if(ch==='"')q=false;continue;}
    if(ch==='"')q=true;else if(ch==='{')st.push('}');else if(ch==='[')st.push(']');
    else if(ch==='}'||ch===']'){if(st.pop()!==ch)return undefined;}}
  let m=q?(esc?t.slice(0,-1):t)+'"':t;m=m.replace(/[,:]\s*$/,'');
  try{return JSON.parse(m+st.reverse().join(''));}catch{return undefined;}
}
/* the head reads whole with the map empty too: "Map:" only when lines follow */
const NOVA_MAP_HEAD="More of Nova's tools, one line each. To use one, call with tool and details:true to get what it does and its arguments, then with tool and args.";
const novaMapSchema=e=>JSON.stringify(e.decl?.parameters||{type:'object',properties:{}});
/* null when args fit the schema; else one sentence naming the field. Types: string, integer, number, boolean, array
   (of strings, or of objects: each item checked with this same function under "<name>: <k> <i>", 1-based); enum,
   required, minimum / maximum, maxItems; fields the schema does not name are refused */
function novaSchemaCheck(name,schema,args){
  if(!args||typeof args!=='object'||Array.isArray(args))return name+': args must be a JSON object.';
  const props=schema?.properties||{};
  for(const k of Object.keys(args))if(!Object.hasOwn(props,k))return name+': '+k+' is not one of its arguments.';
  for(const k of schema?.required||[])if(args[k]==null||args[k]==='')return name+': '+k+' is needed.';
  for(const [k,v] of Object.entries(args)){
    if(v==null)continue;const p=props[k]||{},bad=s=>name+': '+k+' must be '+s+'.';
    const lo=p.minimum,hi=p.maximum,range=lo!=null&&hi!=null?' from '+lo+' to '+hi:lo!=null?' from '+lo+' up':hi!=null?' up to '+hi:'';
    if(p.type==='string'&&typeof v!=='string')return bad('text');
    if(p.type==='boolean'&&typeof v!=='boolean')return bad('true or false');
    if(p.type==='integer'&&!Number.isInteger(v))return bad((range?'a number':'a whole number')+range);
    if(p.type==='number'&&!(typeof v==='number'&&Number.isFinite(v)))return bad('a number'+range);
    if(p.type==='array'){
      const obj=p.items?.type==='object';
      if(obj&&(!Array.isArray(v)||v.some(x=>!x||typeof x!=='object'||Array.isArray(x))))return bad('a list of objects');
      if(!Array.isArray(v)||(p.items?.type==='string'&&v.some(x=>typeof x!=='string')))return bad('a list'+(p.items?.type==='string'?' of text':''));
      if(Number.isInteger(p.maxItems)&&v.length>p.maxItems)return bad('a list of at most '+p.maxItems);
      /* each object checked as args of its own, named by its place: "news: stories 2: h is needed." */
      if(obj)for(let i=0;i<v.length;i++){const e=novaSchemaCheck(name+': '+k+' '+(i+1),p.items,v[i]);if(e)return e;}
      continue;}
    if(Array.isArray(p.enum)&&!p.enum.includes(v))return bad('one of '+p.enum.join(', '));
    if(typeof v==='number'&&((lo!=null&&v<lo)||(hi!=null&&v>hi)))return bad('a number'+range);}
  return null;
}
const novaMapApp=(e,args)=>typeof e.app==='function'?!!e.app(args):!!e.app;
/* the entries this world lists (catalog, list, a near name): an app-only one (app true) only in the app, or with all
   (the app's catalog as sent, in tests); an entry that is app-only in part (app a function) is listed and refuses
   only those calls */
const novaMapKeys=all=>Object.keys(NOVA_MAP).filter(k=>NOVA_MAP[k].app!==true||IN_TAURI||all);
/* a KEYS id's lookup: its label and what it takes; it runs only through nova_action */
function novaMapKey(id){
  const it=hkItem(id),to=Object.hasOwn(NOVA_SAME,id)?NOVA_SAME[id]:id;
  const said=NOVA_SKIP[id]?'Nova AI does not run it: '+NOVA_SKIP[id]:NOVA_BY_TOOL[id]?'The '+NOVA_BY_TOOL[id]+' tool does it.':'Run it with nova_action.';
  return{ok:true,tool:id,description:NOVA_LABEL[to]||NOVA_LABEL[id]||hkItem(to)?.d||it.d,parameters:NOVA_CATALOG_NOTE(NOVA_ACTS[to]||{})||'nothing',said};
}
/* one map entry: details, or its args checked and run */
async function novaMapEntry(k,a,details,ctx){
  const e=NOVA_MAP[k],schema=e.decl?.parameters||{type:'object',properties:{}},text=novaMapSchema(e);
  let args=a.args;
  if(args==null||(typeof args==='string'&&!args.trim()))args={};
  else if(typeof args==='string'){const v=novaJsonLoose(args);args=v===undefined?null:v;}
  /* Nova AI sometimes wraps the call in itself ({tool:"browser",args:"{...}"} as its args): what is inside is meant */
  for(let i=0;i<3&&args&&args.tool===k&&!schema.properties?.tool;i++){
    const {tool,details:_,args:inner,...own}=args;
    if(inner==null){args=own;break;}
    const v=typeof inner==='string'?(inner.trim()?novaJsonLoose(inner):{}):inner;args=v===undefined?null:v;}
  /* fields sent as null count as left out (a missing required one is still named), so entries never see null */
  if(args&&typeof args==='object'&&!Array.isArray(args))args=Object.fromEntries(Object.entries(args).filter(([,v])=>v!=null));
  const bad=novaSchemaCheck(k,schema,args);
  /* details asked for: the details, unless the call came with arguments that fit (she then says "Done", so it runs) */
  if(details&&(bad||!Object.keys(args||{}).length))return{ok:true,tool:k,description:e.decl?.description||e.line,parameters:text};
  if(bad)return{error:bad,parameters:text};
  if(novaMapApp(e,args)&&!IN_TAURI)return{error:NOVA_APP_ONLY};
  if(!DR_LOOKS.has(k))novaRaceHold(ctx);
  return await e.run(args,ctx);
}
/* Nova AI often leaves "tool" out of a web search (she then got the list back, again and again, and said nothing was
   found): a call that carries a search query is that search */
function novaMapNameless(a){
  let args=a.args;if(typeof args==='string'&&args.trim()){const v=novaJsonLoose(args);if(v!==undefined)args=v;}
  const q=novaStr(a.query)||novaStr(args?.query);
  if(q)return{...a,tool:'web_search',args:typeof a.query==='string'&&a.args==null?{query:a.query,topic:a.topic,time:a.time}:args};
  return a;
}
async function novaMapRun(a,ctx){
  /* the whole call as its own args ({tool:"nova_tool",args:"{tool:'team',...}"}): the call inside is meant */
  for(let i=0;i<3&&novaStr(a.tool)==='nova_tool';i++){const v=typeof a.args==='string'?novaJsonLoose(a.args):a.args;if(!v||typeof v!=='object'||!novaStr(v.tool))break;a=v;}
  if(!novaStr(a.tool))a=novaMapNameless(a);
  const t0=performance.now();let k=novaStr(a.tool),mode='list',r;
  const details=novaBool(a.details)===true;
  try{
    if(!k&&Object.keys(a).some(x=>x!=='details'&&x!=='tool'&&a[x]!=null&&String(a[x]).trim()&&String(a[x]).trim()!=='{}'))r={error:'nova_tool: no tool named, so nothing ran. Say which one in the field tool, for example web_search.'};
    else if(!k){const items=novaMapKeys(false);r={ok:true,said:'The map lists them.',items,count:items.length,cap:30};}
    else{mode=details?'details':'run';
      if(!Object.hasOwn(NOVA_MAP,k)){
        if(hkItem(k))r=details?novaMapKey(k):{error:k+' is a shortcut: run it with nova_action.'};
        else{const p=novaPick(k,novaMapKeys(false).map(n=>({names:[n,NOVA_MAP[n].line],label:n,v:n})));
          if(p.choices)r={error:'More than one tool fits that name. Which one?',choices:p.choices};
          else if(p.error)r={error:'No such tool. The map lists them.'};
          else k=p.item;}}
      if(!r)r=await novaMapEntry(k,a,details,ctx);}
    return r;}
  finally{log.info('nova','map',{entry:Object.hasOwn(NOVA_MAP,k)?k:'other',mode,ok:!!r&&!r.error,ms:Math.round(performance.now()-t0)});}
}
Object.assign(NOVA_TOOLS,{
  nova_tool:{
    decl:all=>({name:'nova_tool',description:NOVA_MAP_HEAD+(novaMapKeys(all).length?' Map:\n'+novaMapKeys(all).map(k=>k+': '+NOVA_MAP[k].line).join('\n'):''),
      parameters:{type:'object',properties:{tool:{type:'string'},details:{type:'boolean'},args:{type:'string',description:'Its arguments as a JSON object'}}}}),
    run:(a,ctx)=>novaMapRun(a,ctx)}});

