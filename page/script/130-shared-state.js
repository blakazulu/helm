/* ==================== shared state ==================== */
let FS=demoFS,REAL=false,desktop=null,rootPath=DEMO_TOP;
/* end-to-end tests: in the Tauri app with NOVA_E2E=1 this is the sandbox folder to use as the sidebar root (null otherwise) */
let E2E_ROOT=null;
let makeSession=demoSession,makeAgent=demoAgent;
/* the Nova app before startReal has its real makers and root (about the first second after launch): a terminal opened
   then (the + button, a key, a drop, Nova AI) gets a session that waits for them and starts the real shell in the real
   folder, never a demo shell. realUp() is called once they are in; realDown() if real mode failed to start */
let realUp=()=>{},realDown=()=>{},REAL_READY=false;
if(window.__TAURI__){
  const up=new Promise((res,rej)=>{realUp=res;realDown=rej;});up.catch(()=>{});
  const later=agent=>(...args)=>{
    const cb={},q=[];let s=null,dead=false,size=[args[1],args[2]];
    const on=k=>f=>{if(s)s[k]?.(f);else cb[k]=f;};
    const o={get pid(){return s?.pid;},onState:on('onState'),onData:on('onData'),onExit:on('onExit'),onError:on('onError'),onProblem:on('onProblem'),
      write:d=>{if(s)s.write(d);else q.push(d);},resize:(c,r)=>{size=[c,r];s?.resize(c,r);},kill:()=>{dead=true;s?.kill();},ack:n=>s?.ack?.(n)};
    up.then(()=>{if(dead)return;
      const a=[...args];a[1]=size[0];a[2]=size[1];
      /* a demo path or shell picked before the real ones were in: the real root and the shell of that id */
      if(typeof a[0]!=='string'||a[0].startsWith(DEMO_TOP))a[0]=rootPath;
      if(a[3]&&!a[3].file)a[3]=SHELLS.find(x=>x.id===a[3].id&&x.file)||null;
      log.info('term','opened before start, started now',{agent});
      s=agent?makeAgent(...a):makeSession(...a);
      for(const [k,f] of Object.entries(cb))s[k]?.(f);
      for(const d of q)s.write(d);
    },e=>{cb.onError?.(e||new Error('Nova could not start'));});
    return o;};
  makeSession=later(false);makeAgent=later(true);
}
let CHG=new Map();               /* normalized path -> {st:'M'|'U'|'A'|'D', mtime} */
const chgOf=p=>CHG.get(FS.norm(p));

