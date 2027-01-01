/* ==================== dev servers and the preview window (round 11) ====================
   mockups/round11-devservers.html, the user's pick: variant 1's rail (each project's chip and row get a live dot with
   the port; resting on the dot shows the server card), variant 2's Servers tab in the cockpit (every server across
   projects with its log, local and LAN addresses, QR, actions, plus Other ports) and variant 3's preview window with
   its side strip (Mockups, Phone, Server), which a button on the window shows or hides (remembered).
   Servers come from two places:
   - Nova terminals: the screen is read on the terminal's busy and idle edges (ckScan, AGP.term), never per output
     chunk: a local address ("Local: http://localhost:5173/", "Serving HTTP on ...") with no shell prompt after it is a
     running server of that terminal and its project; a prompt after it, a stopped one (Start runs it again).
   - Listening ports on the PC (SV.ports), asked only while the Servers tab, a server card or a preview window is open,
     every 3 s while Nova has the focus, and once when Nova gets the focus back. The Nova
     app's Rust (servers.rs) gives each port's process, its command line and folder, the Nova terminal it runs under
     and its project; the demo has fake ones. A port under no Nova terminal is an Other
     port, with Kill (asks first, naming the process).
   The preview frame shows a real page from localhost; in the Nova app the frame's origin is never Nova's own, Tauri
   gives that origin no command, and frames may only go to localhost and 127.0.0.1 (preview.rs). The log gets ports,
   counts and times, an address as host and port only: never page contents, command lines or full addresses. */
const SV={b:null,ports:[],portsAt:0,polls:0,timer:0,busy:false,lan:null,lanAt:0,lanP:null,card:null,cardA:null,cardEl:null,showT:0,hideT:0,
  tail:0,qr:new Set(),qrCard:new Set(),open:new Set(),raf:0};
const SV_KEY='canvas-terminal-preview';
/* the preview window's remembered choices: the strip shown, its tab, the device, rotated, reload on save */
const SVP=(()=>{const d={strip:true,tab:'mockups',dev:'desktop',rot:false,live:true},v=store.get(SV_KEY);
  return v&&typeof v==='object'&&!Array.isArray(v)?{...d,...v}:d;})();
const svSave=()=>store.set(SV_KEY,SVP);
const SV_IC={globe:'<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.6 3.6 5.4 3.6 8.5s-1.2 5.9-3.6 8.5c-2.4-2.6-3.6-5.4-3.6-8.5S9.6 6.1 12 3.5z"/>',
  ext:'<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  reload:'<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.5H15"/>',stop:'<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',play:'<path d="M8 5.5v13l10-6.5z"/>',
  qr:'<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 19h1M19 14h1"/>',
  kill:'<circle cx="12" cy="12" r="8.5"/><path d="M9 9l6 6M15 9l-6 6"/>',back:'<path d="M15 5l-7 7 7 7"/>',fwd:'<path d="M9 5l7 7-7 7"/>',
  bolt:'<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',phone:'<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
  tablet:'<rect x="4.5" y="3" width="15" height="18" rx="2.5"/><path d="M11 18h2"/>',desktop:'<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/>',
  rotate:'<rect x="4" y="9" width="11" height="11" rx="2"/><path d="M12 3.5h2.5a5 5 0 0 1 5 5V11"/><path d="M17.5 9l2 2 2-2"/>',
  strip:'<rect x="3" y="4.5" width="18" height="15" rx="3.5"/><path d="M14.5 4.5v15"/>',warn:'<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  folder:'<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',send:'<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',grid:'<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'};
const svIc=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SV_IC[k]}</svg>`;

/* ---- QR codes: byte mode, error correction M, versions 1 to 10 (up to 213 bytes, plenty for a LAN address), drawn
   as SVG. After Project Nayuki's reference encoder, cut down to what Nova needs. ---- */
const QR=(()=>{
  const ECC=[0,10,16,26,18,24,16,18,22,22,26],NB=[0,1,1,1,2,2,4,4,4,5,5];
  const raw=v=>{let r=(16*v+128)*v+64;if(v>=2){const n=Math.floor(v/7)+2;r-=(25*n-10)*n-55;if(v>=7)r-=36;}return r;};
  const dataCw=v=>Math.floor(raw(v)/8)-ECC[v]*NB[v];
  const mul=(x,y)=>{let z=0;for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11D);z^=((y>>>i)&1)*x;}return z;};
  function divisor(d){const r=new Array(d).fill(0);r[d-1]=1;let root=1;
    for(let i=0;i<d;i++){for(let j=0;j<d;j++){r[j]=mul(r[j],root);if(j+1<d)r[j]^=r[j+1];}root=mul(root,2);}return r;}
  function rem(data,div){const r=div.map(()=>0);for(const b of data){const f=b^r.shift();r.push(0);div.forEach((c,i)=>{r[i]^=mul(c,f);});}return r;}
  function align(v){if(v===1)return[];const n=Math.floor(v/7)+2,step=Math.ceil((v*4+4)/(n*2-2))*2,out=[6];
    for(let i=0,p=v*4+10;i<n-1;i++,p-=step)out.splice(1,0,p);return out;}
  const MASK=[(x,y)=>(x+y)%2===0,(x,y)=>y%2===0,x=>x%3===0,(x,y)=>(x+y)%3===0,(x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,
    (x,y)=>x*y%2+x*y%3===0,(x,y)=>(x*y%2+x*y%3)%2===0,(x,y)=>((x+y)%2+x*y%3)%2===0];
  function matrix(text){
    const bytes=[...new TextEncoder().encode(text)];let v=1;
    for(;v<=10;v++)if(4+(v<10?8:16)+bytes.length*8<=dataCw(v)*8)break;
    if(v>10)return null;
    const bits=[],put=(val,n)=>{for(let i=n-1;i>=0;i--)bits.push((val>>>i)&1);},cap=dataCw(v)*8;
    put(4,4);put(bytes.length,v<10?8:16);for(const b of bytes)put(b,8);
    put(0,Math.min(4,cap-bits.length));put(0,(8-bits.length%8)%8);for(let p=0xEC;bits.length<cap;p^=0xEC^0x11)put(p,8);
    const data=[];for(let i=0;i<bits.length;i+=8){let b=0;for(let j=0;j<8;j++)b=b<<1|bits[i+j];data.push(b);}
    const nb=NB[v],ec=ECC[v],rc=Math.floor(raw(v)/8),nShort=nb-rc%nb,shortLen=Math.floor(rc/nb),div=divisor(ec),blocks=[];
    for(let i=0,k=0;i<nb;i++){const d=data.slice(k,k+shortLen-ec+(i<nShort?0:1));k+=d.length;const e=rem(d,div);if(i<nShort)d.push(0);blocks.push(d.concat(e));}
    const cw=[];for(let i=0;i<blocks[0].length;i++)blocks.forEach((b,j)=>{if(i!==shortLen-ec||j>=nShort)cw.push(b[i]);});
    const n=v*4+17,M=[...Array(n)].map(()=>new Array(n).fill(false)),F=[...Array(n)].map(()=>new Array(n).fill(false));
    const set=(x,y,d)=>{M[y][x]=d;F[y][x]=true;};
    for(let i=0;i<n;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
    for(const [cx,cy] of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const x=cx+dx,y=cy+dy;if(x<0||y<0||x>=n||y>=n)continue;const d=Math.max(Math.abs(dx),Math.abs(dy));set(x,y,d!==2&&d!==4);}
    const al=align(v);al.forEach((a,i)=>al.forEach((b,j)=>{if((i===0&&j===0)||(i===0&&j===al.length-1)||(i===al.length-1&&j===0))return;
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(a+dx,b+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);}));
    const format=mask=>{const d=(0<<3)|mask;let r=d;for(let i=0;i<10;i++)r=(r<<1)^((r>>>9)*0x537);const b=((d<<10)|r)^0x5412,bit=i=>((b>>>i)&1)===1;
      for(let i=0;i<=5;i++)set(8,i,bit(i));set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));for(let i=9;i<15;i++)set(14-i,8,bit(i));
      for(let i=0;i<8;i++)set(n-1-i,8,bit(i));for(let i=8;i<15;i++)set(8,n-15+i,bit(i));set(8,n-8,true);};
    format(0);
    if(v>=7){let r=v;for(let i=0;i<12;i++)r=(r<<1)^((r>>>11)*0x1F25);const b=v<<12|r;
      for(let i=0;i<18;i++){const d=((b>>>i)&1)===1,a=n-11+i%3,c=Math.floor(i/3);set(a,c,d);set(c,a,d);}}
    let i=0;
    for(let right=n-1;right>=1;right-=2){if(right===6)right=5;
      for(let vert=0;vert<n;vert++)for(let j=0;j<2;j++){const x=right-j,up=((right+1)&2)===0,y=up?n-1-vert:vert;
        if(!F[y][x]&&i<cw.length*8){M[y][x]=((cw[i>>>3]>>>(7-(i&7)))&1)===1;i++;}}}
    /* the mask with the lowest penalty (runs, 2x2 blocks, balance) */
    const apply=m=>{for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(!F[y][x]&&MASK[m](x,y))M[y][x]=!M[y][x];};
    const penalty=()=>{let p=0,dark=0;
      for(let a=0;a<2;a++)for(let y=0;y<n;y++){let run=1;for(let x=1;x<=n;x++){const c=x<n&&(a?M[x][y]:M[y][x])===(a?M[x-1][y]:M[y][x-1]);if(c)run++;else{if(run>=5)p+=run-2;run=1;}}}
      for(let y=0;y<n-1;y++)for(let x=0;x<n-1;x++){const c=M[y][x];if(c===M[y][x+1]&&c===M[y+1][x]&&c===M[y+1][x+1])p+=3;}
      for(const row of M)for(const c of row)if(c)dark++;
      return p+Math.floor(Math.abs(dark*20-n*n*10)/(n*n))*10;};
    let best=0,bp=Infinity;for(let m=0;m<8;m++){apply(m);format(m);const p=penalty();if(p<bp){bp=p;best=m;}apply(m);}
    apply(best);format(best);return M;}
  /* an SVG with a quiet zone of 4 modules, dark modules on white */
  function svg(text){const M=matrix(text);if(!M)return '';const n=M.length,s=n+8;let d='';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(M[y][x])d+=`M${x+4} ${y+4}h1v1h-1z`;
    return `<svg viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;}
  return{matrix,svg};
})();

/* ---- the backends: the Nova app (Rust), the demo ---- */
/* only addresses on this PC or its network open in a browser (and nothing a command line could misread) */
const svUrlOk=u=>/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d{1,5})?(\/[\w\-.~\/?=&#+:@!$,;]*)?$/i.test(u||'');
/* @svp-start: pure readers (no DOM), checked by e2e/tests/devservers.spec.ts */
/* "npm run dev" with --host for the dev server (npm and pnpm pass it after --) */
function svWithHost(cmd){cmd=String(cmd).trim();
  /* Python's http.server takes --bind (never --host) */
  if(/\bhttp\.server\b/.test(cmd))return /(^|\s)--bind(\s+|=)\S+/.test(cmd)?cmd.replace(/(^|\s)--bind(\s+|=)\S+/,'$1--bind 0.0.0.0'):cmd+' --bind 0.0.0.0';
  if(/(^|\s)--host(\s|=|$)/.test(cmd))return cmd;
  if(/^(npm|pnpm)\s+(run\s+)?\S+/.test(cmd))return cmd+(/\s--(\s|$)/.test(cmd)?' --host':' -- --host');
  return cmd+' --host';}
/* the line Send to Claude types for a picked mockup: a file name can hold anything, so control characters (an Enter,
   an escape sequence) and bidi or zero-width marks never reach the agent */
const svClean=x=>String(x).replace(/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\ufeff]/g,'');
function svSendText(pick,top){const rel=(top&&pick.toLowerCase().startsWith(top.toLowerCase()+pick.charAt(top.length))&&pick.length>top.length?pick.slice(top.length+1):pick).replace(/\\/g,'/');
  return `Go with ${svClean(rel.split('/').pop())} (${svClean(rel)}).`;}
/* @svp-end */
function svBackend(){
  if(IN_TAURI)return{kind:'tauri',every:3000,ports:()=>desktop.nova.portsList(rootPath,[...REPOS.values()].map(r=>r.top)),
    kill:p=>desktop.nova.portKill(p.pid,p.name,String(p.started||'0')),lan:()=>desktop.nova.lanIp(),open:u=>desktop.nova.openUrl(u)};
  return svDemoBackend();
}
/* the demo: what the mockup shows, an Other port (orbit-api, started outside Nova) and servers its terminals start */
function svDemoBackend(){
  const S={ports:[{port:8080,pid:30412,name:'orbit-api.exe',cmd:'go run .',cwd:dfull('orbit-api'),started:String((Date.now()-26*3600000+11644473600000)*1e4),localOnly:false,term:null,top:dfull('orbit-api')}]};
  return{kind:'demo',every:3000,ports:async()=>S.ports.slice(),
    kill:async p=>{await new Promise(r=>setTimeout(r,240));S.ports=S.ports.filter(x=>x.pid!==p.pid);return{ended:1};},
    lan:async()=>'192.168.1.24',open:async u=>{toast('Demo: the app opens '+svHostPort(u)+' in your browser');}};
}

/* ---- the model: every server, from terminals and ports ---- */
const svPortOf=u=>{const m=/^https?:\/\/[^/?#]*:(\d{2,5})(?:[/?#]|$)/i.exec(u||'');return m?+m[1]:0;};
const svHostPort=u=>{const m=/^https?:\/\/([^/?#]+)/i.exec(u||'');return m?m[1]:'';};
const svNormUrl=u=>String(u||'').replace(/^(https?:\/\/)(?:0\.0\.0\.0|\[::1?\])(?=[:/]|$)/i,'$1localhost');
const svLocalUrl=u=>/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?([/?#]|$)/i.test(u||'');
const svTicksMs=s=>{const n=Number(s||0);return n>0?Math.round(n/1e4-11644473600000):0;};
const svTopOf=p=>{if(!p)return null;const r=repoFor(p);return r?r.top:p;};
const svName=s=>s.name||'server';
function svState(){
  const now=Date.now(),servers=[],used=new Set(),byTerm=new Map();
  for(const p of SV.ports)if(p.term!=null){const a=byTerm.get(p.term)||[];a.push(p);byTerm.set(p.term,a);}
  /* a fresh port list (the app's, which has every port under a Nova terminal) tells a server that stopped listening */
  const fresh=SV.b?.kind==='tauri'&&SV.portsAt&&now-SV.portsAt<10000;
  for(const t of tiles){
    /* an agent window's own servers (started by the agent in its shell): listed from the ports, never stopped with Ctrl+C */
    if(t.kind==='agent'||t.ai){const tid=t.sess?.pid,mine=tid!=null?byTerm.get(tid)||[]:[];if(t.state==='dead')continue;
      for(const p of mine){used.add(p);const top=svTopOf(t.cwd);
        servers.push({k:'a'+t.aid+':'+p.port,t,p,url:'http://localhost:'+p.port+'/',port:p.port,st:'running',top,name:baseName(top||t.cwd),fw:'',cmd:p.cmd||'',
          local:p.localOnly,since:svTicksMs(p.started),nets:[],agent:true});}
      continue;}
    if(t.kind!=='term')continue;
    const tid=t.sess?.pid,mine=tid!=null?byTerm.get(tid)||[]:[];
    let url=t.dev?svNormUrl(t.dev):'';const p0=svPortOf(url);
    let p=p0?SV.ports.find(x=>x.port===p0&&(x.term==null||x.term===tid)):null;
    if(!p&&mine.length)p=mine[0];
    if(!url&&p&&t.state!=='dead')url='http://localhost:'+p.port+'/';
    mine.forEach(x=>used.add(x));if(p)used.add(p);
    let running=!!url&&t.state!=='dead',gone=false;
    /* its terminal still shows the address, but nothing listens there any more (it crashed or hangs) */
    if(running&&fresh&&!p&&SV.portsAt-(t.svSince||now)>2000&&!SV.ports.some(x=>x.port===p0)){running=false;gone=true;}
    let st;
    if(running){st='running';if(!t.svSince)t.svSince=now;t.svLast={url};}
    else if(gone){st='stopped';t.svLast={url};}
    else{t.svSince=0;if(t.svWant&&t.state!=='dead'&&(t.state==='busy'||now-t.svWant.at<15000))st='starting';else if(t.svLast)st='stopped';else continue;}
    const u=url||t.svLast?.url||'',top=svTopOf(t.cwd);
    servers.push({k:'t'+t.aid,t,p,url:u,port:svPortOf(u),st,top,name:baseName(top||t.cwd),fw:t.svFw||'',cmd:t.svCmd||t.svWant?.cmd||'',
      local:p?p.localOnly:t.svLocal??null,since:t.svSince||0,nets:t.svNets||[],gone});
  }
  const live=new Set(tiles.filter(t=>(t.kind==='term'||t.kind==='agent')&&t.state!=='dead').map(t=>t.sess?.pid).filter(x=>x!=null));
  const other=SV.ports.filter(p=>!used.has(p)&&!(p.term!=null&&live.has(p.term))).map(p=>({k:'p'+p.pid+':'+p.port,t:null,p,url:'http://localhost:'+p.port+'/',port:p.port,st:'running',
    top:p.top||null,name:p.top?baseName(p.top):p.name,fw:'',cmd:p.cmd||'',local:p.localOnly,since:svTicksMs(p.started),nets:[],other:true}));
  const rank=s=>s.st==='running'?0:s.st==='starting'?1:2;
  servers.sort((a,b)=>rank(a)-rank(b)||NAME_CMP.compare(a.name,b.name)||a.port-b.port);
  return{servers,other};
}
const svFind=k=>{if(!k)return null;const {servers,other}=svState();return servers.find(s=>s.k===k)||other.find(s=>s.k===k)||null;};
/* a terminal's screen just said something new about its server (ckScan) */
function svDetected(t,was){
  if(t.dev&&!was)log.info('servers','detected',{at:svHostPort(svNormUrl(t.dev)),fw:t.svFw||'unknown'});
  svPaint();
}

/* ---- polling: only while something shows ports, and only while Nova has the focus ---- */
const svPreviews=()=>tiles.filter(t=>t.kind==='preview'&&!t.el.classList.contains('closing'));
function svNeed(){return !document.hidden&&document.hasFocus()&&((CK.panel&&CK.tab==='servers')||!!SV.card||svPreviews().length>0||(BR.open&&!!BR.cur&&!BR.cur.id&&!BR.cur.url));}
function svSync(){
  const on=!!SV.b&&SV.b.every>0&&svNeed();
  if(on&&!SV.timer){SV.timer=setInterval(svPoll,SV.b.every);svPoll();}
  else if(!on&&SV.timer){clearInterval(SV.timer);SV.timer=0;}
  svTailSync();
}
async function svPoll(){
  if(!SV.b||SV.busy)return;SV.busy=true;SV.polls++;const t0=performance.now();
  try{SV.ports=await SV.b.ports();SV.portsAt=Date.now();log.debug('servers','ports',{n:SV.ports.length,ms:Math.round(performance.now()-t0)});}
  catch(e){log.warn('servers','ports could not be listed',{reason:String(e?.message||e).slice(0,200)});}
  finally{SV.busy=false;}
  svPaint();
}
function svLanSoon(){
  if(!SV.b||SV.lanP||(SV.lanAt&&Date.now()-SV.lanAt<60000))return;
  SV.lanP=SV.b.lan().then(ip=>{SV.lan=ip||null;},()=>{SV.lan=null;}).then(()=>{SV.lanAt=Date.now();SV.lanP=null;svPaint();});
}
/* the logs in a card, the Servers tab and a preview's Server pane follow the terminal once a second while one shows */
function svTailSync(){
  const need=!document.hidden&&document.hasFocus()&&(!!SV.card||(CK.panel&&CK.tab==='servers')||svPreviews().some(t=>SVP.strip&&t.pv.tab==='server'&&!away(t)));
  if(need&&!SV.tail)SV.tail=setInterval(svTails,1000);else if(!need&&SV.tail){clearInterval(SV.tail);SV.tail=0;}
}
addEventListener('focus',svSync);addEventListener('blur',svSync);document.addEventListener('visibilitychange',svSync);
/* the last lines of a server's terminal (bounded: 4 lines of at most 160 characters) */
function svTailLines(s,n=4){if(!s?.t?.term)return[];return ckLines(s.t,40).filter(l=>l.trim()).slice(-n).map(l=>l.replace(/\s+$/,'').slice(0,160));}
const svTailClass=l=>/error|failed|EADDRINUSE|ERR!/i.test(l)?'r':/warn/i.test(l)?'o':/https?:\/\//.test(l)?'b':/ready|compiled|✓|listening/i.test(l)?'g':'';
function svFillTail(el,s){if(!el)return;const L=svTailLines(s),h=L.length?L.map(l=>`<span class="${svTailClass(l)}">${esc(l)}</span>`).join(''):'<span class="f">No output yet</span>';if(el._h!==h){el._h=h;el.innerHTML=h;}}
function svTails(){for(const el of document.querySelectorAll('[data-svtail]'))svFillTail(el,svFind(el.dataset.svtail));}

/* ---- painting: the rail, the project rows, the card, the Servers tab, preview windows ---- */
function svPaint(){if(!SV.raf)SV.raf=requestAnimationFrame(()=>{SV.raf=0;svPaintNow();});}
function svPaintNow(){
  const st=svState();
  svPaintRail(st);
  if(SV.card)svCardPaint();
  if(CK.panel&&CK.tab==='servers')svRenderTab(st);
  for(const t of svPreviews())svPvChrome(t);
  const n=st.servers.filter(s=>s.st==='running').length+st.other.length;
  for(const el of document.querySelectorAll('[data-ckn=servers]'))if(el.textContent!==String(n)){el.textContent=n;el.dataset.n=n;}
}
function svBest(st){const best=new Map();
  for(const s of st.servers.concat(st.other)){if(s.st==='stopped'||!s.top)continue;const k=FS.norm(s.top),b=best.get(k);if(!b||(b.st!=='running'&&s.st==='running'))best.set(k,s);}
  return best;}
function svPaintRail(st){
  const best=svBest(st);
  railPaint(best);
  /* the project rows (any folder row a server's project is); a Fleet Deck card has its own port badge (deckCardHTML) */
  const want=new Map();for(const s of best.values()){const row=rowFor(s.top);if(row&&!row.classList.contains('pcard'))want.set(row,s);}
  for(const p of document.querySelectorAll('#tree .row>.sv-pill'))if(!want.has(p.parentElement))p.remove();
  for(const [row,s] of want){let p=row.querySelector(':scope>.sv-pill');if(!p){p=document.createElement('span');row.appendChild(p);}
    p.className='sv-pill '+s.st;p.dataset.svk=s.k;const h=`<span class="sv-dot ${s.st}" aria-hidden="true"></span>${s.port||'…'}`;if(p._h!==h){p._h=h;p.innerHTML=h;}
    p.dataset.tip=s.st==='running'?'Dev server on '+svHostPort(s.url):'Dev server starting';}
}

/* ---- the server card (variant 1): rest on a dot or a port for it, like the git popover beside it ---- */
function svCardEl(){
  if(SV.cardEl)return SV.cardEl;const c=document.createElement('div');c.className='gpop svc';c.id='svcard';c.setAttribute('role','dialog');c.setAttribute('aria-label','Dev server');
  app.appendChild(c);c.addEventListener('pointerenter',()=>clearTimeout(SV.hideT));
  c.addEventListener('pointerleave',e=>{if(e.relatedTarget?.closest?.('[data-svk]'))return;svCardHideSoon();});
  c.addEventListener('click',svClick);return SV.cardEl=c;
}
function svCardPlace(a,fresh){
  const c=SV.cardEl,host=a.closest('.rpeek')||sideEl,hr=host.getBoundingClientRect(),ar=a.getBoundingClientRect(),rr=app.getBoundingClientRect();
  const left=hr.right-rr.left+10,cy=ar.top+ar.height/2-rr.top,H=c.offsetHeight,top=clamp(12,cy-30,Math.max(12,rr.height-12-H)),ny=clamp(14,cy-top,H-14);
  if(fresh)c.style.transition='none';c.style.translate=`${left}px ${top}px`;c.style.setProperty('--ny',ny+'px');if(fresh){void c.offsetWidth;c.style.transition='';}
}
function svCardShow(a){
  const fresh=!SV.card;SV.card=a.dataset.svk;SV.cardA=a;hideGit();svCardEl();svCardPaint();svCardPlace(a,fresh);SV.cardEl.classList.add('on');
  svLanSoon();svSync();
}
function svCardHide(){clearTimeout(SV.showT);clearTimeout(SV.hideT);if(!SV.card)return;SV.card=null;SV.cardA=null;SV.cardEl?.classList.remove('on');svSync();}
function svCardHideSoon(){clearTimeout(SV.hideT);SV.hideT=setTimeout(svCardHide,200);}
function svCardPaint(){
  const s=svFind(SV.card),c=SV.cardEl;if(!c)return;
  if(!s){svCardHide();return;}
  const h=svCardHTML(s);if(c._h!==h){c._h=h;c.innerHTML=h;svFillTail(c.querySelector('[data-svtail]'),s);if(SV.cardA?.isConnected)svCardPlace(SV.cardA,false);}
}
function svHead(s){
  const label=s.other?(s.top?'Not in Nova':'No project'):s.st==='running'?'Running':s.st==='starting'?'Starting':'Stopped';
  const chip=s.top?projChip(baseName(s.top),s.top):`<span class="sv-warn">${svIc('warn')}</span>`;
  return `<div class="sv-h">${chip}<b>${esc(s.other&&!s.top?'Port '+s.port:svName(s))}</b>${s.fw?`<span class="sv-fw">${esc(s.fw)}</span>`:s.other?`<span class="sv-fw">${esc(s.p.name)}</span>`:''}<span class="sp"></span><span class="sv-lbl ${s.other?'warn':s.st}">${label}</span></div>`;
}
function svActs(s,where){
  const ib=(a,ic,title,dis)=>`<button class="ib sv-ib" data-sv="${a}" data-tip="${title}" aria-label="${title}"${dis?' disabled':''}>${svIc(ic)}</button>`;
  const run=s.st==='running',term=!!s.t&&s.t.state!=='dead';
  let h=s.st==='stopped'?`<button class="mini pri" data-sv="start">${svIc('play')}Start</button>`:`<button class="mini pri" data-sv="preview"${run?'':' disabled'}>${svIc('globe')}${where==='pv'?'Show here':'Open preview'}</button>`;
  h+=ib('browser','ext','Open in your browser',!run);
  if(s.t&&!s.agent){h+=ib('restart','reload',s.cmd?'Restart: Ctrl+C, then '+esc(s.cmd):'Restart (Nova did not see the command that started it)',!term||!s.cmd);h+=ib('stop','stop','Stop (Ctrl+C, then end what holds the port after a few seconds)',s.st==='stopped'||!term);}
  h+='<span class="sp"></span>';
  if(where!=='pv'&&run)h+=`<button class="ib sv-ib wl" data-sv="qr" aria-expanded="${(where==='card'?SV.qrCard:SV.qr).has(s.k)}" data-tip="Open it on your phone">${svIc('qr')}Phone</button>`;
  return `<div class="sv-acts">${h}</div>`;
}
function svFoot(s){
  const p=s.p,cmd=s.cmd||p?.cmd||'';
  return `<div class="sv-foot">${p?`<span>${esc(p.name)} ${p.pid}</span>`:''}${cmd?`<code data-tip="${esc(cmd)}">${esc(cmd)}</code>`:''}<span class="sp"></span>${s.port&&s.st!=='stopped'&&SV.b?.kill?`<button class="sv-kill" data-sv="kill" aria-label="Kill port ${s.port}">Kill port ${s.port}</button>`:''}</div>`;
}
function svOtherNote(s,short){const p=s.p,started=svTicksMs(p.started),when=started?'Started '+esc(ago(started))+'. ':'';
  if(short)return `<p class="sv-p">${when}It runs outside Nova: no Nova window owns it.</p>`;
  return `<p class="sv-p">${p.cmd?`<code>${esc(p.cmd.length>90?p.cmd.slice(0,90)+'…':p.cmd)}</code>`:esc(p.name)}${p.cwd?' in <code>'+esc(p.cwd)+'</code>':''}${started?', started '+esc(ago(started)):''}. No Nova window owns it.</p>`;}
function svCardHTML(s){
  const url=s.url?`<div class="sv-url"><span class="sv-dot ${s.st}" aria-hidden="true"></span><button class="sv-link" data-sv="preview" data-tip="Open the preview">${esc(svHostPort(s.url))}</button><span class="sp"></span>${s.since&&s.st==='running'&&!s.other?`<span class="sv-up" data-ck-t0="${s.since}">${ckFmt((Date.now()-s.since)/1000)}</span>`:''}</div>`:'';
  return `<div class="gin sv-in" data-svk="${esc(s.k)}">${svHead(s)}${url}${s.other?svOtherNote(s):`<div class="sv-tail" data-svtail="${esc(s.k)}"></div>`}${svActs(s,'card')}<div class="sv-fold${SV.qrCard.has(s.k)?' open':''}"><div>${SV.qrCard.has(s.k)?svQrHTML(s):''}</div></div>${svFoot(s)}</div>`;
}
/* the phone: a QR of the LAN address, or why there is none (a Vite or Astro server listening on this PC only gets
   Restart with --host) */
function svLanUrl(s,lan){const hit=(s.nets||[]).find(n=>svHostPort(n).split(':')[0]===lan);return hit||s.url.replace(/^(https?:\/\/)[^/:?#]+/,'$1'+lan);}
/* page: the address shown, when it is this server's: the phone opens that page, not the first one */
function svQrHTML(s,big,page){
  if(!s||s.st!=='running')return `<div class="sv-qroff"><b>Nothing to open yet</b><span>Start the server first.</span></div>`;
  if(s.local&&s.t&&!s.agent&&/^(Vite|Astro)\b/.test(s.fw))return `<div class="sv-qroff"><b>${esc(s.fw)} only listens on this PC.</b><span>Restart it with <code>--host</code> so a phone on the same Wi-Fi can reach it.</span><button class="mini pri" data-sv="host">${svIc('reload')}Restart with --host</button></div>`;
  if(s.local&&s.t&&!s.agent&&/^http\.server\b/.test(s.fw)&&s.cmd)return `<div class="sv-qroff"><b>http.server only listens on this PC.</b><span>Restart it with <code>--bind 0.0.0.0</code> so a phone on the same Wi-Fi can reach it (Windows may ask to let Python through the firewall).</span><button class="mini pri" data-sv="host">${svIc('reload')}Restart with --bind 0.0.0.0</button></div>`;
  if(s.local)return `<div class="sv-qroff"><b>It only listens on this PC.</b><span>Start it on all network addresses (0.0.0.0) to reach it from a phone.</span></div>`;
  if(!SV.lan)return `<div class="sv-qroff"><b>${SV.lanAt?'No network address':'Finding this PC on the network'}</b>${SV.lanAt?'<span>Connect to Wi-Fi or Ethernet to test on a phone.</span>':''}</div>`;
  let u=svLanUrl(s,SV.lan);if(page&&svPortOf(page)===s.port)try{const a=new URL(page);u=new URL(a.pathname+a.search+a.hash,u).href;}catch{}
  return `<div class="sv-qrw${big?' big':''}"><div class="sv-qr" data-qr="${esc(u)}">${QR.svg(u)}</div><div class="sv-qrt"><span>On a phone on the same Wi-Fi</span><code>${esc(u)}</code><button class="mini" data-sv="copy" data-text="${esc(u)}">${CLIP_ICONS.copy}Copy</button></div></div>`;
}
app.addEventListener('pointerover',e=>{
  const a=e.target.closest?.('[data-svk]');if(!a||!a.closest('#rail,#tree,#rpeek,#deck-list')||menu||dialogOpen)return;
  clearTimeout(SV.hideT);if(SV.card===a.dataset.svk&&SV.cardA===a)return;clearTimeout(SV.showT);
  if(SV.card)svCardShow(a);else SV.showT=setTimeout(()=>{if(a.isConnected)svCardShow(a);},120);
});
app.addEventListener('pointerout',e=>{
  const a=e.target.closest?.('[data-svk]');if(!a||!a.closest('#rail,#tree,#rpeek,#deck-list')||a.contains(e.relatedTarget))return;
  const to=e.relatedTarget;if(to&&(SV.cardEl?.contains(to)||to.closest?.('#rail [data-svk],#tree [data-svk],#rpeek [data-svk],#deck-list [data-svk]')))return;
  clearTimeout(SV.showT);svCardHideSoon();
});
/* a click on a dot or a port opens the preview (the chip's own click still opens the rail peek) */
app.addEventListener('click',e=>{const a=e.target.closest?.('#rail [data-svk],#tree [data-svk],#rpeek [data-svk],#deck-list [data-svk]');if(!a)return;e.stopPropagation();e.preventDefault();
  const s=svFind(a.dataset.svk);svCardHide();if(s)svPreview(s);},true);
document.addEventListener('pointerdown',e=>{if(SV.card&&!SV.cardEl?.contains(e.target)&&!e.target.closest?.('[data-svk]'))svCardHide();},true);

/* ---- the Servers tab (variant 2) ---- */
function svTabCard(s,i){
  const open=SV.open.has(s.k)||(!SV.open.size&&i===0&&!s.other);
  if(s.other)return `<div class="ck-card sv-card other ck-li" data-svk="${esc(s.k)}"><div class="sv-row" data-sv="toggle"><span class="sv-warn">${svIc('warn')}</span><div class="m"><b>${esc(s.p.name)} <small>PID ${s.p.pid}</small></b><small>${esc(s.p.cmd||'')}${s.p.cwd?' in '+esc(s.p.cwd):''}</small></div><span class="sv-pt warn">:${s.port}</span></div>
    ${svOtherNote(s,true)}<div class="sv-acts"><button class="mini" data-sv="preview" aria-label="Preview the server">${svIc('globe')}Preview</button><span class="sp"></span>${SV.b?.kill?`<button class="mini sv-danger" data-sv="kill" aria-label="Kill port ${s.port}">${svIc('kill')}Kill port ${s.port}</button>`:'<small class="sv-off">Kill port is in the Nova app</small>'}</div></div>`;
  const sub=[s.fw,s.cmd].filter(Boolean).join(', ')||'dev server';
  const lan=SV.lan&&s.st==='running'&&!s.local?svLanUrl(s,SV.lan):'';
  return `<div class="ck-card sv-card ck-li${open?' open':''}" data-svk="${esc(s.k)}"><div class="sv-row" data-sv="toggle">${s.top?projChip(baseName(s.top),s.top):''}<div class="m"><b>${esc(svName(s))}</b><small>${esc(sub)}</small></div>${s.since&&s.st==='running'?`<span class="el"><span class="ck-tm" data-ck-t0="${s.since}">${ckFmt((Date.now()-s.since)/1000)}</span></span>`:''}<span class="sv-pt ${s.st}">${s.port?':'+s.port:s.st}</span></div>
    <div class="sv-fold${open?' open':''}"><div><div class="sv-tail" data-svtail="${esc(s.k)}"></div>
    <div class="sv-urls"><span>Local</span><button class="sv-link" data-sv="preview">${esc(s.url||'')}</button><button class="ib sv-ib" data-sv="copy" data-text="${esc(s.url||'')}" data-tip="Copy" aria-label="Copy the local address">${CLIP_ICONS.copy}</button>
    <span>Network</span>${lan?`<code class="sv-lan">${esc(lan)}</code><button class="ib sv-ib" data-sv="qr" aria-expanded="${SV.qr.has(s.k)}" data-tip="QR code for a phone" aria-label="QR code for a phone">${svIc('qr')}</button>`:`<span class="sv-off">${s.local?'off, this PC only':s.st!=='running'?'-':SV.lanAt?'no network address':'finding...'}</span>${s.local&&s.t&&!s.agent&&/^(Vite|Astro)\b/.test(s.fw)?'<button class="sv-link" data-sv="host">--host</button>':s.local&&s.t&&!s.agent&&/^http\.server\b/.test(s.fw)?'<button class="sv-link" data-sv="host">--bind 0.0.0.0</button>':'<span></span>'}`}</div>
    <div class="sv-fold${SV.qr.has(s.k)?' open':''}"><div>${SV.qr.has(s.k)?svQrHTML(s):''}</div></div>
    ${svActs(s,'tab')}${svFoot(s)}</div></div></div>`;
}
function svRenderTab(st){
  const box=$('#sv-list');if(!box)return;st=st||svState();svLanSoon();
  const sig=s=>JSON.stringify([s.st,s.port,s.fw,s.cmd,s.local,s.top,s.since>0,SV.qr.has(s.k),SV.open.has(s.k),SV.lan,SV.lanAt>0,s.p?.pid,s.t?.state==='dead']);
  const first=st.servers[0]?.k;
  ckSync(box,st.servers.map((s,i)=>({k:s.k,s,i})),it=>svTabCard(it.s,it.i),it=>sig(it.s)+(it.s.k===first?'1':''));
  ckSync($('#sv-other'),st.other.map(s=>({k:s.k,s})),it=>svTabCard(it.s),it=>sig(it.s));
  $('#sv-on').textContent=st.other.length;$('#sv-oh').hidden=!st.other.length;
  const run=st.servers.filter(s=>s.st==='running').length;$('#sv-run').textContent=run+' running';
  $('#sv-src').textContent=SV.b?.kind==='tauri'?'Ports from Windows, matched to projects by the folder each process runs in.':SV.b?.kind==='demo'?'Demo: a sample of what the app finds.':'';
  svTails();
}

/* ---- actions ---- */
async function svClick(e){
  const el=e.target.closest('[data-sv]');if(!el||el.disabled)return;
  const host=el.closest('[data-svk]'),k=host?.dataset.svk||'',s=svFind(k),a=el.dataset.sv;
  if(a==='copy'){navigator.clipboard?.writeText(el.dataset.text||'').then(()=>toast('Copied'),()=>toast('Copy was blocked'));return;}
  if(a==='scan'){svPoll();return;}
  if(a==='toggle'){if(!k)return;const card=el.closest('.sv-card');if(card?.classList.contains('other'))return;
    const open=!card.classList.contains('open');if(open)SV.open.add(k);else SV.open.delete(k);
    if(!SV.open.size&&!open)SV.open.add('-');card.classList.toggle('open',open);card.querySelector(':scope>.sv-fold')?.classList.toggle('open',open);return;}
  if(!s){toast('That server is gone');svPaint();return;}
  switch(a){
    case 'preview':svCardHide();svPreview(s);break;
    case 'browser':svBrowser(s.url);break;
    case 'restart':svRestart(s);break;
    case 'host':svRestart(s,{host:true});break;
    case 'stop':svStop(s);break;
    case 'start':svStartAgain(s);break;
    case 'kill':svCardHide();svKill(s);break;
    case 'qr':{const q=el.closest('#svcard')?SV.qrCard:SV.qr;if(q.has(s.k))q.delete(s.k);else q.add(s.k);svLanSoon();if(SV.cardEl)SV.cardEl._h='';svPaintNow();break;}
  }
}
$('#ck-panel').addEventListener('click',e=>{if(e.target.closest('[data-sv]'))svClick(e);});
function svBrowser(u){
  if(!u)return;if(!svUrlOk(u)){toast('Nova only opens addresses on this PC or its network');return;}
  SV.b.open(u).then(()=>{if(SV.b.kind!=='demo')toast('Opened '+svHostPort(u)+' in your browser');},e=>toast('Could not open: '+String(e?.message||e),5000));
}
/* the commands that start a project's dev server: package.json's dev, start, preview and serve scripts (with the
   folder's package manager), else Python's http.server for a folder with an index.html. {all} (Nova AI's scripts tool):
   every package.json script in the file's order, each with its name; one whose name needs quoting in the default shell
   is listed with bad:true and no command (it is never typed: the menu and Nova AI do not start it) */
async function svCommands(dir,{all}={}){
  const out=[],k=shellKind(defaultShell().id);let pkg=null;
  try{const r=await FS.load(dir+FS.sep+'package.json');if(r.kind==='text')pkg=JSON.parse(r.text||'{}');}catch{}
  if(pkg&&pkg.scripts&&typeof pkg.scripts==='object'){
    let pm='npm';if(REAL)for(const [f,m] of [['pnpm-lock.yaml','pnpm'],['yarn.lock','yarn'],['bun.lockb','bun'],['bun.lock','bun']])if(await desktop.fs.exists(dir+FS.sep+f).catch(()=>false)){pm=m;break;}
    if(all){for(const s of Object.keys(pkg.scripts))if(typeof pkg.scripts[s]==='string'){const ok=quoteFor(k,s)===s;
      out.push({label:pm+' run '+s,cmd:ok?pm+' run '+s:'',sub:pkg.scripts[s],name:s,pm,bad:!ok});}}
    else for(const s of ['dev','start','preview','serve'])if(typeof pkg.scripts[s]==='string'&&quoteFor(k,s)===s)out.push({label:pm+' run '+s,cmd:pm+' run '+s,sub:pkg.scripts[s],name:s});}
  if(!out.length){let html=false;try{html=(await FS.list(dir)).some(e=>!e.dir&&/^index\.html?$/i.test(e.name));}catch{}
    if(html)out.push({label:'python -m http.server',cmd:'python -m http.server --bind 127.0.0.1',sub:'serves this folder on port 8000, this PC only',name:'http.server'});}
  return out;
}
function svRun(dir,cmd){
  const t=runIn(dir,cmd,cmd);t.svCmd=cmd;t.svOwn=true;t.svWant={at:Date.now(),cmd};
  log.info('servers','start',{how:cmd.split(' ')[0]});svPaint();return t;
}
/* the right-click items for a folder: start its dev server, or show and stop the one that runs */
async function svMenuItems(dir){
  const top=svTopOf(dir),{servers,other}=svState(),run=servers.concat(other).filter(s=>s.st!=='stopped'&&s.top&&FS.norm(s.top)===FS.norm(top));
  const its=run.map(s=>[svIc('globe'),'Preview '+svHostPort(s.url),'#30D158',()=>svPreview(s),s.fw||s.cmd||'']);
  if(run.some(s=>s.t))its.push([svIc('stop'),'Stop the dev server','#FF453A',()=>svStop(run.find(s=>s.t)),'','sv.stop']);
  if(!run.length)for(const c of (await svCommands(dir)).slice(0,4))its.push([svIc('play'),'Start '+c.label,'#30D158',()=>svRun(dir,c.cmd),c.sub]);
  return its;
}
/* Ctrl+C, a "Terminate batch job (Y/N)?" answered with Y, then wait for the shell's prompt (true once it is back) */
async function svCtrlC(t,ms=5000){
  t.sess.write('\x03');const end=Date.now()+ms;let yes=false;
  while(Date.now()<end){await ckSleep(250);if(!tiles.includes(t)||t.state==='dead')return false;
    const L=ckLines(t,60),last=(L.filter(l=>l.trim()).pop()||'').trim();
    if(!yes&&/Terminate batch job \(Y\/N\)\?$/i.test(last)){yes=true;t.sess.write('Y\r');continue;}
    if(AGP.term(L).prompt){t.dev='';return true;}}
  return false;
}
async function svRestart(s,{host}={}){
  const t=s.t;if(!t||t.state==='dead'){toast('Its terminal is closed. Start it from the project');return;}
  let cmd=s.cmd||t.svCmd;if(!cmd){toast('Nova did not see the command that started it. Run it again in its terminal');return;}
  if(host)cmd=svWithHost(cmd);
  log.info('servers','restart',{port:s.port,host:!!host});toast((host?'Restarting on the network: ':'Restarting ')+svName(s));
  if(s.st!=='stopped'&&!(await svCtrlC(t))){toast(svName(s)+' is still running after Ctrl+C');return;}
  t.svCmd=cmd;t.svOwn=true;t.svWant={at:Date.now(),cmd};t.dev='';t.sess.write(cmd+'\r');svPaint();
}
async function svStartAgain(s){
  const t=s.t;
  if(t&&t.state!=='dead'&&AGP.term(ckLines(t,60)).prompt&&(s.cmd||t.svCmd)){const cmd=s.cmd||t.svCmd;t.svWant={at:Date.now(),cmd};t.sess.write(cmd+'\r');jump(t);svPaint();return;}
  const dir=t?.cwd||s.top;if(!dir)return;const c=s.cmd||(await svCommands(dir))[0]?.cmd;if(!c){toast('Nothing to start in '+baseName(dir));return;}svRun(dir,c);
}
/* Stop: Ctrl+C; still running a few seconds later, end what holds its port (Nova's own terminal's child: no question) */
async function svStop(s){
  const t=s.t;if(!t||t.state==='dead'||s.agent)return svKill(s);
  log.info('servers','stop',{port:s.port});
  /* the ports are read again: polling runs only while something shows them, and the old list still has this port */
  if(await svCtrlC(t,4000)){toast('Stopped '+svName(s)+(s.port?' :'+s.port:''));svPaint();if(SV.b?.every)svPoll();return;}
  let p=s.p;if(!p&&SV.b.every){await svPoll();p=svFind(s.k)?.p;}
  const mine=p&&SV.b.kill&&p.term!=null&&p.term===t.sess?.pid;
  if(mine){try{await SV.b.kill(p);log.info('servers','ended after stop',{port:p.port});toast('Stopped '+svName(s)+' :'+p.port);}catch(e){toast(String(e?.message||e),6000);}svPoll();return;}
  /* anything else holding the port is not provably this terminal's: Kill asks first */
  if(p&&SV.b.kill)return svKill({...s,p});
  ckStop(t);
}
/* Kill port: asks first, naming the process, then ends it (and what it started) with the Machine dropdown's checks */
async function svKill(s){
  if(!SV.b?.kill){toast('Kill port is in the Nova app');return;}
  let p=s.p;if(!p&&s.port){await svPoll();p=SV.ports.find(x=>x.port===s.port)||null;}
  if(!p){toast('Nothing listens on port '+s.port+' now');return;}
  const started=svTicksMs(p.started);
  const info=['Process  '+p.name+', PID '+p.pid,p.cmd?'Command  '+(p.cmd.length>300?p.cmd.slice(0,300)+'…':p.cmd):'',p.cwd?'Folder   '+p.cwd:'',started?'Started  '+ago(started):''].filter(Boolean).join('\n');
  const r=await askChoice('End '+p.name+' on port '+p.port+'?','This is what holds the port. Ending it stops anything it serves, and work it has not saved is lost.',[['cancel','Cancel',false,true],['end','End '+p.name,true]],document.body,null,info);
  if(r!=='end')return;
  try{const d=await SV.b.kill(p);log.info('servers','port freed',{port:p.port,name:p.name,ended:d?.ended??1});toast('Ended '+p.name+' :'+p.port);
    SV.ports=SV.ports.filter(x=>x!==p);}
  catch(e){log.warn('servers','kill port failed',{port:p.port,reason:String(e?.message||e).slice(0,200)});toast(String(e?.message||e),6000);}
  svPaint();setTimeout(()=>{if(svNeed())svPoll();},500);
}
function svPreview(s){
  const ex=svPreviews().find(t=>t.pv.k===s.k&&!t.pv.mock);if(ex){jump(ex);return ex;}
  return openPreview({k:s.k,url:s.url,top:s.top});
}

/* ---- the preview window (variant 3): a localhost page at phone, tablet or desktop size, reload on save, and its strip
   (Mockups, Phone, Server). ---- */
const SV_SIZES={phone:[375,812],tablet:[768,1024]};
const SV_SKIP=/[\\/](node_modules|\.git|\.next|\.nuxt|\.turbo|\.cache|\.vite|\.svelte-kit|\.astro|\.angular|__pycache__)([\\/]|$)|\.(log|sqlite\d?|sqlite\d?-\w+|db|db-\w+|tmp|lock|pid)$|-journal$|~$/i;
/* servers that reload the page themselves (hot module replacement): reload on save starts off for them */
const SV_HMR=/^(Vite|Next\.js|Astro|SvelteKit|Angular|webpack)\b/;
/* what a page's own load writes (logs, a database) lands within this long of the load and is never a save */
const SV_QUIET=1500;
function openPreview(o={}){
  const W=board.clientWidth,H=boardH(),n=svPreviews().length,top=o.top||null;
  const w=Math.max(360,Math.min(1040,W-40)),h=Math.max(260,Math.min(660,H-70));
  const t=makeWindow({kind:'preview',title:top?baseName(top):'Preview',sub:o.url||'',color:top?pathColor(top):'#0A84FF',x:Math.max(0,(W-w)/2+n*26),y:Math.max(0,(H-h)/2-24+n*26),w,h});
  t.label='Preview'+(top?' · '+baseName(top):'');t.pvTop=top;
  const s0=o.k?svFind(o.k):null,hmr=!!s0&&SV_HMR.test(s0.fw||'');
  t.pv={k:o.k||'',url:'',top,hist:[],hi:-1,loads:0,saveReloads:0,hmr,live:hmr?false:SVP.live,mock:null,mockDir:null,mockFiles:[],pick:null,target:null,gen:0,pid:null,down:false,
    tab:SVP.tab,strip:SVP.strip,busyT:0,saveT:0,io:null,thumbs:new Map()};
  t.body.classList.add('wv');if(!t.pv.strip)t.body.classList.add('nostrip');
  t.body.innerHTML=`<div class="wv-nav"><button class="wv-pick" data-wv="pick" aria-haspopup="menu" data-tip="Pick a dev server"><span class="sv-dot"></span><b></b><span class="pt"></span><span class="chev">▾</span></button>
    <button class="ib" data-wv="back"${hkAttrs('prev.nav','Back',1)} aria-label="Back">${svIc('back')}</button><button class="ib" data-wv="fwd"${hkAttrs('prev.nav','Forward',2)} aria-label="Forward">${svIc('fwd')}</button><button class="ib" data-wv="reload"${hkAttrs('prev.reload','Reload')} aria-label="Reload">${svIc('reload')}</button>
    <label class="wv-url"><span class="sv-dot"></span><input spellcheck="false" autocomplete="off" aria-label="Address (this PC only)"></label>
    <button class="ib" data-wv="live" aria-pressed="${t.pv.live}" data-tip="Reload on save: the page reloads when a file in the project changes${t.pv.hmr?' (off: this server reloads the page itself)':''}" aria-label="Reload on save">${svIc('bolt')}</button>
    <div class="seg wv-devs" role="group" aria-label="Size">${['phone','tablet','desktop'].map(d=>`<button data-wvd="${d}" aria-pressed="${SVP.dev===d}" data-tip="${d==='phone'?'Phone, 375 px':d==='tablet'?'Tablet, 768 px':'Desktop: the whole window'}" aria-label="${d}">${svIc(d)}</button>`).join('')}</div>
    <button class="ib" data-wv="rot" aria-pressed="${SVP.rot}" data-tip="Rotate" aria-label="Rotate">${svIc('rotate')}</button>
    <button class="ib" data-wv="browser" data-tip="Open in your browser" aria-label="Open in your browser">${svIc('ext')}</button>
    <button class="ib" data-wv="strip" aria-pressed="${t.pv.strip}" data-tip="Show or hide the side strip (Mockups, Phone, Server)" aria-label="Side strip">${svIc('strip')}</button></div>
    <div class="wv-main"><div class="wv-stage"><div class="wv-load"><i></i></div><div class="wv-frame"></div><div class="wv-size"></div>
      <div class="wv-over"><div class="box"><span class="em">${svIc('globe')}</span><h4></h4><p></p><div class="sv-tail"></div><div class="acts"></div></div></div></div>
    <aside class="wv-strip" aria-label="Preview strip"><div class="seg wv-tabs" role="tablist">${['mockups','phone','server'].map(v=>`<button role="tab" data-wvt="${v}" aria-pressed="${t.pv.tab===v}">${v[0].toUpperCase()+v.slice(1)}</button>`).join('')}</div><div class="wv-sb"></div></aside></div>`;
  const pv=t.pv,input=t.body.querySelector('.wv-url input');
  t.body.addEventListener('click',e=>svPvClick(t,e));
  /* keys: prev.address */
  input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(svPvGo(t,input.value,true))input.blur();}else if(e.key==='Escape'){input.value=svPvShown(t);input.blur();}});
  const ro=new ResizeObserver(()=>svPvLayout(t));ro.observe(t.body.querySelector('.wv-stage'));
  t.onFit=()=>svPvLayout(t);
  t.onClose=()=>{ro.disconnect();pv.io?.disconnect();pv.rdAc?.abort();clearTimeout(pv.saveT);clearTimeout(pv.busyT);clearTimeout(pv.noteT);pv.gen++;if(pv.pid&&IN_TAURI)desktop.nova.previewDrop(pv.pid).catch(()=>{});
    for(const id of pv.thumbs.values())if(id&&IN_TAURI)desktop.nova.previewDrop(id).catch(()=>{});requestAnimationFrame(()=>{svSync();watchSoon();});};
  if(o.mock||o.fill){t.saved={x:t.x,y:t.y,w:t.w,h:t.h};board.scrollLeft=board.scrollTop=0;fillBoard(t);}
  /* o.file: the mockup the caller shows (svMockOpen), so the newest is not loaded first; pv.mocked: the list is in */
  if(o.mock){pv.mock=o.file||null;pv.mocked=svPvMocks(t,o.mock,true);}else if(o.url)svPvGo(t,o.url,true);else svPvChrome(t);
  svPvStrip(t);renderStrip();svSync();watchSoon();svLanSoon();ping(t);
  log.info('servers','preview opened',{at:o.url?svHostPort(o.url):'mockups'});
  return t;
}
const svPvServer=t=>svFind(t.pv.k)||(t.pv.url?(()=>{const p=svPortOf(t.pv.url),{servers,other}=svState();return servers.find(s=>s.port===p&&s.st==='running')||other.find(s=>s.port===p)||null;})():null);
const svPvShown=t=>t.pv.mock?(t.pv.top&&within(t.pv.mock,t.pv.top)?t.pv.mock.slice(t.pv.top.length+1):t.pv.mock).replace(/\\/g,'/'):t.pv.url;
function svPvFrame(t){
  const pv=t.pv;if(pv.fr)return pv.fr;const fr=document.createElement('iframe');
  /* the name tags it before it joins the page: in the Nova app only a frame created with it may go to a dev server
     (preview::DEV_FRAME); HTML previews and thumbnails stay on the preview origin */
  fr.name='nova-dev-preview';
  fr.setAttribute('referrerpolicy','no-referrer');fr.setAttribute('allow','');fr.title='Preview';
  fr.addEventListener('load',()=>{if(fr.getAttribute('src')==='about:blank')return;pv.loads++;pv.loadedAt=Date.now();svPvBusy(t,false);});
  t.body.querySelector('.wv-frame').appendChild(fr);pv.fr=fr;svPvLayout(t);return fr;
}
function svPvBusy(t,on){const l=t.body.querySelector('.wv-load');clearTimeout(t.pv.busyT);
  if(on){l.classList.remove('on');void l.offsetWidth;l.classList.add('on');t.pv.busyT=setTimeout(()=>l.classList.remove('on'),8000);}else l.classList.remove('on');}
function svPvBad(t,msg){const u=t.body.querySelector('.wv-url');u.classList.remove('bad');void u.offsetWidth;u.classList.add('bad');toast(msg,3200);}
/* go to an address on this PC (http://localhost or 127.0.0.1 only) */
function svPvGo(t,url,push){
  const pv=t.pv;url=svNormUrl(String(url||'').trim());if(!url)return false;
  if(!/^[a-z][\w+.-]*:\/\//i.test(url))url='http://'+url;
  if(!svLocalUrl(url)){svPvBad(t,'The preview shows pages on this PC only (http://localhost or 127.0.0.1)');return false;}
  pv.mock=null;pv.sm=null;pv.url=url;if(push){pv.hist=pv.hist.slice(0,pv.hi+1);pv.hist.push(url);pv.hi=pv.hist.length-1;}
  if(!pv.k||svFind(pv.k)?.port!==svPortOf(url)){const s=svState(),p=svPortOf(url),m=s.servers.find(x=>x.port===p&&x.st!=='stopped')||s.other.find(x=>x.port===p);if(m){pv.k=m.k;svPvTop(t,m.top);}}
  svPvLoad(t);return true;
}
function svPvTop(t,top){if(!top||t.pv.top===top)return;t.pv.top=t.pvTop=top;t.label='Preview · '+baseName(top);t.el.querySelector('.bar b').textContent=baseName(top);
  t.color=pathColor(top);t.el.style.setProperty('--c',t.color);renderStrip();watchSoon();}
/* a frame for a mockup, not in the page yet: no scripts until svMockInto allows them, and never Nova's own origin. Also for the small pictures
   (svPvThumb, part 470) and for the question of a team (part 3246) */
function svMockFrame(title){
  const fr=document.createElement('iframe');fr.setAttribute('sandbox','');fr.setAttribute('referrerpolicy','no-referrer');fr.setAttribute('allow','');fr.title=title;return fr;}
/* gives frame fr the mockup in file p. still: is it wanted by then? Gives the id of its page, which the caller drops (previewDrop), '' in
   the demo, or null when it is not wanted any more or the app did not take it */
async function svMockInto(fr,p,scripts,still,area){
  let text='',big=0;try{const r=await FS.load(p,PAGE_MAX);if(r.kind==='text')text=r.text;else if(r.kind==='large')big=r.size;}catch{}
  if(!still())return null;
  const viaApp=IN_TAURI&&!!desktop?.nova?.previewPut,doc=pvSrcdoc(text||(big?'<p>This file is too large to preview ('+fmtSize(big)+'). The limit is 10 MB.</p>':'<p>Cannot read this file.</p>'),scripts,viaApp);
  fr.setAttribute('sandbox',scripts?'allow-scripts':'');
  if(!viaApp){fr.removeAttribute('src');fr.srcdoc=doc;return'';}
  try{
    const id=await desktop.nova.previewPut(doc,scripts,FS.parent(p),baseName(p));if(!still()){desktop.nova.previewDrop(id).catch(()=>{});return null;}
    fr.removeAttribute('srcdoc');fr.src=pvPageUrl(id,baseName(p));return id;}
  catch(e){log.warn(area,'mockup not kept',{reason:e?.name||'Error'});return null;}}
async function svPvLoad(t){
  const pv=t.pv,fr=svPvFrame(t),g=++pv.gen;svPvBusy(t,true);pv.at=Date.now();
  if(pv.mock){
    const id=await svMockInto(fr,pv.mock,REAL,()=>g===pv.gen,'servers');if(g!==pv.gen)return;
    if(id){if(pv.pid)desktop.nova.previewDrop(pv.pid).catch(()=>{});pv.pid=id;}
  }else if(!REAL){fr.setAttribute('sandbox','');fr.removeAttribute('src');fr.srcdoc=svDemoPage(t);}
  else{fr.removeAttribute('srcdoc');
    /* a dev app needs scripts and its own origin (localhost, never Nova's); it never gets the top window or modal
       dialogs. In the Nova app the page sits inside the dev wrapper (http://novadev.localhost, no script, Rust
       preview::dev_respond), so Nova's own CSP never names localhost and no other Nova frame can reach a dev server */
    fr.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');
    fr.src=IN_TAURI?'http://novadev.localhost/?u='+encodeURIComponent(pv.url):pv.url;}
  svPvChrome(t);
}
/* the page a demo preview shows: a sample app for the project, at the address */
function svDemoPage(t){
  const pv=t.pv,name=pv.top?baseName(pv.top):'app',path=(/^https?:\/\/[^/]+(\/[^?#]*)/.exec(pv.url)||[])[1]||'/',saves=pv.saveReloads;
  const cards=['Neon Rain','Paper Planes','Static Hearts','Glasshouse','Night Market','Slow Orbit'].map((c,i)=>`<div class="c"><i style="background:linear-gradient(135deg,${PALETTE[i%9]},${PALETTE[(i+3)%9]})"></i><b>${c}</b><span>${80+i*9} BPM</span></div>`).join('');
  return pvSrcdoc(`<!doctype html><html><head><title>${esc(name)}</title><style>body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#0d0d16;color:#eee}header{display:flex;align-items:center;gap:10px;padding:14px 20px;border-bottom:1px solid #222}header b{font-size:17px}header i{width:22px;height:22px;border-radius:7px;background:linear-gradient(135deg,#BF5AF2,#FF375F)}main{padding:24px 20px}h1{font-size:30px;line-height:1.1;margin:8px 0 10px}.tag{display:inline-block;font:700 11px system-ui;letter-spacing:.06em;color:#c9b8ff;background:#2a2248;padding:3px 8px;border-radius:6px}p{color:#aab}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:14px;margin-top:18px}.c i{display:block;aspect-ratio:1;border-radius:12px}.c b{display:block;margin-top:6px}.c span{font-size:12px;color:#889}small{color:#667}</style></head><body><header><i></i><b>${esc(name)}</b></header><main><span class="tag">LIVE ON ${esc(svHostPort(pv.url))}</span><h1>Find the song from that stream.</h1><p>The ${esc(name)} dev server, page <code>${esc(path)}</code>.</p><div class="g">${cards}</div><p><small>${saves?'Reloaded on save '+saves+(saves>1?' times':' time'):'Demo page: the app shows your real dev server here'}</small></p></main></body></html>`,false);
}
function svPvLayout(t){
  const pv=t.pv,st=t.body.querySelector('.wv-stage'),box=t.body.querySelector('.wv-frame');if(!st||!st.clientWidth)return;
  const W=st.clientWidth,H=st.clientHeight,d=SV_SIZES[SVP.dev];let w,h,s=1;
  if(!d){w=W;h=H;}else{[w,h]=SVP.rot?[d[1],d[0]]:d;s=Math.min(1,(W-28)/w,(H-28)/h);}
  const cls='wv-frame '+(d?SVP.dev:'full');if(box.className!==cls)box.className=cls;
  box.style.width=Math.round(w*s)+'px';box.style.height=Math.round(h*s)+'px';box.style.left=Math.round((W-w*s)/2)+'px';box.style.top=(d?Math.round((H-h*s)/2):0)+'px';
  if(pv.fr){pv.fr.style.width=w+'px';pv.fr.style.height=h+'px';pv.fr.style.transform=s<1?`scale(${s})`:'';}
  pv.scale=s;pv.size=[w,h];const lab=t.body.querySelector('.wv-size'),txt=d?`${w} x ${h}, ${Math.round(s*100)}%`:'';if(lab.textContent!==txt)lab.textContent=txt;lab.classList.toggle('on',!!d);
}
/* the nav row, the title bar, the overlay for a server that is not running, and the strip's server panes */
function svPvChrome(t){
  const pv=t.pv,s=svPvServer(t),b=t.body,pick=b.querySelector('.wv-pick');
  const name=pv.mock?'Mockups':s?svName(s):pv.url?svHostPort(pv.url):'Pick a server';
  pick.querySelector('b').textContent=name;pick.querySelector('.pt').textContent=!pv.mock&&s?.port?':'+s.port:'';
  pick.querySelector('.sv-dot').className='sv-dot '+(pv.mock?'mock':s?.st||'stopped');
  const shown=svPvShown(t),inp=b.querySelector('.wv-url input');if(document.activeElement!==inp&&inp.value!==shown)inp.value=shown;
  b.querySelector('.wv-url .sv-dot').className='sv-dot '+(pv.mock?'mock':s?.st||'stopped');
  const sub=t.el.querySelector('.bar .path bdi'),subT=pv.mock?shown:s?.fw?s.fw+', '+svHostPort(pv.url):svHostPort(pv.url);if(sub.textContent!==subT){sub.textContent=subT;sub.parentElement.dataset.tip=subT;}
  b.querySelector('[data-wv=back]').disabled=pv.hi<=0;b.querySelector('[data-wv=fwd]').disabled=pv.hi>=pv.hist.length-1;
  b.querySelector('[data-wv=browser]').disabled=!!pv.mock||!pv.url;
  /* down: its server stopped or is starting, or (the app) nothing listens on its port any more */
  const port=svPortOf(pv.url),gone=!s&&REAL&&SV.b?.kind==='tauri'&&SV.portsAt>(pv.at||0)&&!SV.ports.some(p=>p.port===port);
  const down=!pv.mock&&!!pv.url&&((s&&s.st!=='running')||gone);
  if(down!==pv.down){pv.down=down;b.classList.toggle('down',down);if(!down&&pv.url)svPvLoad(t);}
  if(down){const box=b.querySelector('.wv-over .box');box.querySelector('h4').textContent=(s?svName(s):svHostPort(pv.url))+(s?.st==='starting'?' is starting':' is not running');
    box.querySelector('p').innerHTML=s?.st==='starting'?'The page loads once it is ready.':`Nothing answers on <code>${esc(svHostPort(pv.url))}</code>.`;
    const tl=box.querySelector('.sv-tail');tl.dataset.svtail=s?.k||'';svFillTail(tl,s);tl.hidden=!s?.t;
    const acts=s?.st==='stopped'?`<button class="mini pri" data-wvs="start">${svIc('play')}Start ${esc(svName(s))}</button>`:'';
    const a=box.querySelector('.acts');if(a._h!==acts){a._h=acts;a.innerHTML=acts;}}
  if(pv.strip&&pv.tab!=='mockups')svPvStripPaint(t);
}
async function svPvClick(t,e){
  const pv=t.pv,b=e.target.closest('button');if(!b||b.disabled)return;
  if(b.dataset.wvd){SVP.dev=b.dataset.wvd;svSave();for(const x of t.body.querySelectorAll('.wv-devs button'))x.setAttribute('aria-pressed',String(x.dataset.wvd===SVP.dev));svPvLayout(t);return;}
  if(b.dataset.wvt){pv.tab=SVP.tab=b.dataset.wvt;svSave();for(const x of t.body.querySelectorAll('.wv-tabs button'))x.setAttribute('aria-pressed',String(x.dataset.wvt===pv.tab));svPvStrip(t);svTailSync();return;}
  switch(b.dataset.wvs){
    case 'start':{const s=svPvServer(t);if(s)svStartAgain(s);return;}
    case 'serve':if(pv.mock)svPvServe(t);return;
    case 'run':{const c=pv.cmds?.list?.[+b.dataset.i];if(c)svPvStart(t,pv.cmds.top,c.cmd);return;}
    case 'project':svPvProject(t,b);return;
    case 'running':svPvPick(t,b);return;
    case 'term':if(pv.wait&&tiles.includes(pv.wait.r))jump(pv.wait.r);return;
  }
  if(b.dataset.mk){svPvMockClick(t,b.dataset.mk);return;}
  if(b.dataset.rd!=null){svPvRounds(t,false);t.body.querySelector('.wv-rc')?.focus({preventScroll:true});svPvRdShow(t,b.dataset.rd);return;}
  if(b.dataset.sv){svClick(e);return;}
  switch(b.dataset.wv){
    case 'pick':svPvPick(t,b);break;
    case 'back':if(pv.hi>0){pv.hi--;pv.mock=null;pv.sm=null;pv.url=pv.hist[pv.hi];svPvLoad(t);}break;
    case 'fwd':if(pv.hi<pv.hist.length-1){pv.hi++;pv.mock=null;pv.sm=null;pv.url=pv.hist[pv.hi];svPvLoad(t);}break;
    case 'reload':svPvLoad(t);break;
    case 'live':pv.live=!pv.live;if(!pv.hmr){SVP.live=pv.live;svSave();}b.setAttribute('aria-pressed',String(pv.live));toast(pv.live?'Reload on save is on':'Reload on save is off');break;
    case 'rot':SVP.rot=!SVP.rot;svSave();b.setAttribute('aria-pressed',String(SVP.rot));svPvLayout(t);break;
    case 'browser':svBrowser(pv.url);break;
    case 'strip':pv.strip=SVP.strip=!pv.strip;svSave();b.setAttribute('aria-pressed',String(pv.strip));t.body.classList.toggle('nostrip',!pv.strip);
      if(pv.strip){const a=t.body.querySelector('.wv-strip');a.classList.remove('in');void a.offsetWidth;a.classList.add('in');svPvStrip(t);}svTailSync();break;
    case 'folder':svPvFolderMenu(t,b);break;
    case 'rounds':svPvRounds(t,b.getAttribute('aria-expanded')!=='true');break;
    case 'send':svPvSend(t,e);break;
    case 'target':svPvTargetMenu(t,b);break;
  }
}
/* the server picker: every server on this PC, the Other ports, and Mockups */
function svPvPick(t,b){
  if(SV.b?.every)svPoll();
  const {servers,other}=svState(),r=b.getBoundingClientRect();
  const it=s=>[s.top?chipCode(baseName(s.top)):'●',s.other&&!s.top?s.p.name:svName(s),s.top?pathColor(s.top):'#FFC53D',()=>{if(s.st==='stopped'){svStartAgain(s);t.pv.k=s.k;svPvTop(t,s.top);t.pv.url=s.url;svPvChrome(t);return;}t.pv.k=s.k;svPvTop(t,s.top);svPvGo(t,s.url,true);},
    (s.port?':'+s.port:'')+(s.fw?' '+s.fw:s.other&&s.top?' '+s.p.name:'')+(s.st==='stopped'?', stopped':'')];
  const groups=[{title:'',items:servers.map(it)}];
  if(other.length)groups.push({title:'Other ports',items:other.map(it)});
  const top=t.pv.top||svTopOf(rootPath);
  groups.push({title:'',items:[[svIc('grid'),'Mockups','#D97757',()=>{t.pv.mock=null;svPvMocks(t,null,true);},top?baseName(top):'']]});
  if(!servers.length&&!other.length)groups[0]={title:'',items:[['·','No dev servers found','#98989D',()=>{},'start one from a project']]};
  openMenu(r.left,r.bottom+6,{title:'Dev servers on this PC',noShells:true,groups});
}
/* reload on save: a file in the project changed (the app's watcher, or a save in Nova) */
function svChanged(p){
  if(!p||SV_SKIP.test(p))return;
  for(const t of svPreviews()){const pv=t.pv,root=pv.mock?FS.parent(pv.mock):pv.top;if(!pv.live||!root||!within(p,root))continue;
    /* still loading, or loaded less than SV_QUIET ago: what changed is the page's own doing */
    if(((pv.at||0)>(pv.loadedAt||0)&&Date.now()-pv.at<10000)||Date.now()-(pv.loadedAt||0)<SV_QUIET){pv.quietSkips=(pv.quietSkips||0)+1;continue;}
    clearTimeout(pv.saveT);pv.saveT=setTimeout(()=>{if(!tiles.includes(t))return;pv.saveReloads++;log.debug('servers','reload on save',{n:pv.saveReloads});
      svPvLoad(t);if(pv.mock&&within(p,pv.mockDir||''))svPvMocks(t,pv.mockDir,false,true);},350);}
}

/* mockups made by an agent open themselves: an HTML file written in a "mockups" or "mocks" folder (Nova's hook tells
   Claude to save them there: MOCKUPS_NOTE in agents.rs) while a terminal or Claude window
   in that project is working shows in the preview window's Mockups strip (the mockup button's window, svMockOpen). Files that
   change while nothing in the project works (git pull, an editor) are left alone. Only the path is read, never logged. */
const MOCK_RE=/[\\/](?:mockups?|mocks)[\\/](?:[^\\/]+[\\/])*[^\\/]+\.html?$/i,mockT=new Map();
function mockWritten(p){
  if(!p||!MOCK_RE.test(p)||SV_SKIP.test(p))return;const k=FS.norm(p);clearTimeout(mockT.get(k));
  mockT.set(k,setTimeout(async()=>{mockT.delete(k);
    const top=svTopOf(p);if(!top||!tiles.some(x=>(x.kind==='term'||x.kind==='agent')&&x.cwd&&within(x.cwd,top)&&(x.state==='busy'||x.ag?.st==='working')))return;
    let there=false;try{there=(await FS.list(FS.parent(p))).some(e=>!e.dir&&FS.norm(e.path)===k);}catch{}
    if(!there)return;
    /* a team asks about it, and shows it in its question (part 3246) */
    if(ttPickHas(p))return;
    /* a mockup a window knows already was saved again: reload on save shows it */
    if(svPreviews().some(x=>x.pv.mockDir&&(x.pv.mock===p||x.pv.mockFiles.some(f=>FS.norm(f)===k))))return;
    /* the same window as the title bar's mockup button (svMockOpen), on the whole folder of mockups with its rounds */
    if(await svMockOpen(top,svMockRoot(p),p))log.info('servers','mockup preview opened',{});},600));
}
/* the folder of mockups a mockup belongs to: its nearest mockups (or mocks) folder, as deep as the strip lists
   (three subfolders, svMockFiles); a file deeper than that gets its own folder */
function svMockRoot(p){
  let d=FS.parent(p);for(let i=0;i<4&&d;i++){if(MOCK_DIR.test(baseName(d)))return d;const u=FS.parent(d);if(!u||u===d)break;d=u;}
  return FS.parent(p);
}
/* the one way Nova opens a project's mockups, for the title bar's mockup button (ckMockups) and for a mockup an agent
   saved (mockWritten), so both give the same window: the whole folder of mockups with its rounds (the round chooser,
   round 59 A), on the board's full size. The window that shows that folder or the project's mockups already is reused
   (one on a dev server keeps its page). file: the mockup to show, else the newest. Answers the window, or null */
async function svMockOpen(top,dir,file){
  const ok=x=>x.pv.mock||x.pv.sm||!x.pv.url,ps=svPreviews();
  let t=ps.find(x=>ok(x)&&x.pv.mockDir&&FS.norm(x.pv.mockDir)===FS.norm(dir))||ps.find(x=>ok(x)&&x.pv.top&&FS.norm(x.pv.top)===FS.norm(top));
  if(t){if(file)t.pv.mock=file;else if(t.pv.mock&&!within(t.pv.mock,dir))t.pv.mock=null;await svPvMocks(t,dir,true);}
  else{t=openPreview({top,mock:dir,file});await t.pv.mocked;}
  if(!tiles.includes(t))return null;
  if(file)svPvMockClick(t,file,true);else svPvChrome(t);
  jumpLate(t);if(DR?.up)toast('A new mockup in '+baseName(top)+' is open under the race');return t;
}

