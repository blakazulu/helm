/* ==================== demo world (until the app is installed) ==================== */
const DEMO_TOP='~/Code',NP='nebula-app/',DEMO_ROOT=DEMO_TOP+'/nebula-app';
const L=a=>a.join('\n');
const INIT0={
 'package.json':L(['{','  "name": "nebula-app",','  "version": "1.4.0",','  "scripts": {','    "dev": "tsx watch src/index.ts",','    "test": "vitest run"','  }','}']),
 'README.md':L(['# nebula-app','','A small API server with a typed client and a deploy script.','','## Getting started','','- Install with `npm install`','- Run `npm run dev` and open **localhost:3000**','- Deploy with `python scripts/deploy.py staging`','','## Layout','','- `src/` server, routes and components','- `styles/` theme tokens','- `scripts/` deploy and seed tools']),
 'CHANGELOG.md':L(['# Changelog','','## [Unreleased]','','### Added','- Health check at `/health`','','## [1.4.0] - 2026-11-02','','### Fixed','- Session cookies now expire on logout']),
 'assets/logo.png':'',
 'src/index.ts':L(['import { createServer } from "./server";','','const port = Number(process.env.PORT ?? 3000);','createServer().listen(port, () => {','  console.log(`Listening on ${port}`);','});']),
 'src/server.ts':L(['import express from "express";','import { api } from "./routes/api";','import { auth } from "./routes/auth";','','export function createServer() {','  const app = express();','  app.use(express.json({ limit: "1mb" }));','  app.use("/api", api);','  app.use("/auth", auth);','  app.get("/health", (_req, res) => res.json({ ok: true }));','  return app;','}']),
 'src/routes/api.ts':L(['import { Router } from "express";','','export const api = Router();','','api.get("/projects", async (_req, res) => {','  res.json(await db.projects.all());','});']),
 'src/routes/auth.ts':L(['import { Router } from "express";','','export const auth = Router();','','auth.post("/login", async (req, res) => {','  const user = await verify(req.body);','  res.json({ token: sign(user) });','});']),
 'src/components/Header.tsx':L(['export function Header({ user }: { user?: string }) {','  return (','    <header className="header">','      <h1>Nebula</h1>','      {user && <span>{user}</span>}','    </header>','  );','}']),
 'src/components/Card.tsx':L(['export function Card({ title }: { title: string }) {','  return <article className="card">{title}</article>;','}']),
 'styles/main.css':L(['@import "./theme.css";','','body {','  margin: 0;','  font-family: system-ui, sans-serif;','  background: var(--bg);','}']),
 'styles/theme.css':L([':root {','  --bg: #0b0b14;','  --accent: #BF5AF2;','  --radius: 14px;','}']),
 'scripts/deploy.py':L(['import subprocess','','def deploy(env="staging"):','    # build, then copy the output to the server','    subprocess.run(["npm", "run", "build"], check=True)','    subprocess.run(["rsync", "-a", "dist/", f"{env}:/srv/app"], check=True)','','if __name__ == "__main__":','    deploy()']),
 'scripts/seed.js':L(['export async function seed(db) {','  await db.users.insertMany(fixtures);','}'])
};
const ORIG0={...INIT0,
 'src/server.ts':L(['import express from "express";','import { api } from "./routes/api";','import { auth } from "./routes/auth";','','export function createServer() {','  const app = express();','  app.use(express.json());','  app.use("/api", api);','  app.use("/auth", auth);','  return app;','}']),
 'styles/theme.css':L([':root {','  --bg: #0b0b14;','  --accent: #5E5CE6;','}']),
 'scripts/seed.js':null};
/* other sample projects in the Code folder */
const OTHER={
 'orbit-api/go.mod':L(['module github.com/demo/orbit-api','','go 1.23']),
 'orbit-api/main.go':L(['package main','','import "net/http"','','func main() {','\thttp.HandleFunc("/ping", func(w http.ResponseWriter, r *http.Request) {','\t\tw.Write([]byte("pong"))','\t})','\thttp.ListenAndServe(":8080", nil)','}']),
 'orbit-api/README.md':L(['# orbit-api','','A tiny Go service. Run it with `go run .`']),
 'pixel-notes/package.json':L(['{','  "name": "pixel-notes",','  "private": true,','  "scripts": { "dev": "vite" }','}']),
 'pixel-notes/src/App.tsx':L(['export default function App() {','  return <main className="notes">Pixel Notes</main>;','}']),
 'pixel-notes/README.md':L(['# pixel-notes','','A note-taking app built with Vite and React.']),
 /* three player bar mockups an agent made (the preview window's Mockups strip) */
 'pixel-notes/mockups/v1-classic.html':L(['<!doctype html>','<html><head><title>v1 classic</title><style>body{margin:0;font:15px system-ui;background:#0d0d16;color:#eee}header{padding:16px 22px;font-weight:700}h1{margin:24px 22px;font-size:34px}.bar{position:fixed;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;gap:18px;padding:14px;background:#1c1c2a;border-top:1px solid #333}.bar i{width:34px;height:34px;border-radius:50%;background:#BF5AF2}</style></head>','<body><header>Pixel Notes</header><h1>Notes that keep up.</h1><div class="bar"><span>Prev</span><i></i><span>Next</span></div></body></html>']),
 'pixel-notes/mockups/v2-compact.html':L(['<!doctype html>','<html><head><title>v2 compact</title><style>body{margin:0;font:15px system-ui;background:#0d0d16;color:#eee}header{padding:16px 22px;font-weight:700}h1{margin:24px 22px;font-size:34px}.bar{position:fixed;left:0;right:0;bottom:0;height:46px;display:flex;align-items:center;gap:12px;padding:0 16px;background:#141420}.bar:before{content:"";position:absolute;left:0;top:0;height:3px;width:42%;background:#0A84FF}</style></head>','<body><header>Pixel Notes</header><h1>Notes that keep up.</h1><div class="bar">Now playing: Neon Rain</div></body></html>']),
 'pixel-notes/mockups/v3-floating.html':L(['<!doctype html>','<html><head><title>v3 floating</title><style>body{margin:0;font:15px system-ui;background:#0d0d16;color:#eee}header{padding:16px 22px;font-weight:700}h1{margin:24px 22px;font-size:34px}.pill{position:fixed;left:50%;bottom:22px;translate:-50% 0;display:flex;gap:14px;align-items:center;padding:10px 18px;border-radius:999px;background:#26263a;box-shadow:0 10px 30px #000a}</style></head>','<body><header>Pixel Notes</header><h1>Notes that keep up.</h1><div class="pill">Neon Rain <b>Play</b></div></body></html>']),
 'scripts/backup.ps1':L(['# Copy the Code folder to the backup drive','robocopy "$HOME\\Code" "D:\\Backup\\Code" /MIR /XD node_modules']),
 'scripts/notes.md':L(['# Notes','','- Rotate API keys on the 1st']),
 /* a folder that only groups projects (the Fleet Deck shows it as a section of cards) and a loose file in the root */
 'Work/atlas-web/package.json':L(['{','  "name": "atlas-web",','  "private": true,','  "scripts": { "dev": "vite" }','}']),
 'Work/atlas-web/README.md':L(['# atlas-web','','The client portal.']),
 'Work/ledger-cli/Cargo.toml':L(['[package]','name = "ledger-cli"','version = "0.3.0"','edition = "2021"']),
 'Work/ledger-cli/src/main.rs':L(['fn main() {','    println!("ledger");','}']),
 'TODO.md':L(['# To do','','- Move the old scripts into Work'])};
const DEMO_REPOS={'nebula-app':'main','orbit-api':'dev','pixel-notes':'main','Work/atlas-web':'main','Work/ledger-cli':'main'};
const pre=(o,p)=>Object.fromEntries(Object.entries(o).map(([k,v])=>[p+k,v]));
const INIT={...pre(INIT0,NP),...OTHER},ORIG={...pre(ORIG0,NP),...OTHER,'pixel-notes/src/App.tsx':L(['export default function App() {','  return <main>Notes</main>;','}'])};
const FILES={...INIT};
const drel=p=>p===DEMO_TOP?'':p.slice(DEMO_TOP.length+1);
const dfull=r=>r?DEMO_TOP+'/'+r:DEMO_TOP;
/* empty folders made while the demo runs (Nova AI's files new_folder); a folder with files is known by its files */
const DEMO_DIRS=new Set();
const demoIsDir=r=>r===''||DEMO_DIRS.has(r)||Object.keys(FILES).some(k=>k.startsWith(r+'/'));
const DEMO_AT={}; /* when a file was made while the demo runs */
function demoList(r){const pre=r?r+'/':'',seen=new Map();
  for(const k of DEMO_DIRS)if(k.startsWith(pre)){const nm=k.slice(pre.length).split('/')[0];if(nm)seen.set(nm,true);}
  for(const k of Object.keys(FILES)){if(!k.startsWith(pre))continue;const rest=k.slice(pre.length),i=rest.indexOf('/');const nm=i<0?rest:rest.slice(0,i);if(!seen.has(nm))seen.set(nm,i>=0);}
  return [...seen].map(([name,dir])=>({name,dir,path:dfull(pre+name),at:DEMO_AT[pre+name]||0}));}
/* a demo file's bytes: generated samples and files tests put in (DEMO_BIN), and any other image as the app icon */
function demoBin(r){if(DEMO_BIN[r])return DEMO_BYTES[r]??=DEMO_BIN[r]();if(IMG_MIME[extOf(r)]&&extOf(r)!=='svg'&&FILES[r]==='')return DEMO_BYTES[r]??=demoPng();return null;}
function demoChanges(){const m=new Map();for(const k of Object.keys(FILES)){if(k.endsWith('.png'))continue;if(ORIG[k]===null)m.set(dfull(k),{st:'U'});else if(FILES[k]!==ORIG[k])m.set(dfull(k),{st:'M'});}return m;}
const demoFS={sep:'/',home:DEMO_TOP,norm:p=>p,
  async list(dir){const r=drel(dir);if(!demoIsDir(r))throw new Error('ENOENT');return demoList(r);},
  async load(p){const r=drel(p);if(DEMO_BIG[r])return{kind:'large',size:DEMO_BIG[r]};if(!(r in FILES))throw new Error('Not found');if(DEMO_BIN[r])return{kind:'binary'};return{kind:'text',text:demoText(r),lossy:false};},
  /* a file's bytes for the previews (the first `cap` with `head`, else the whole file or "large") */
  async bytes(p,cap,head){const r=drel(p);if(DEMO_BIG[r])return{kind:'large',size:DEMO_BIG[r]};let b=demoBin(r);
    if(!b){if(r in FILES)b=new TextEncoder().encode(demoText(r));else throw new Error('Not found');}
    if(b.length>cap&&!head)return{kind:'large',size:b.length};return{kind:'bytes',bytes:b.length>cap?b.subarray(0,cap):b,size:b.length,partial:b.length>cap};},
  /* video and audio as a data URL (the demo's samples, or files a test put in) */
  async media(p){const r=drel(p);if(DEMO_BIG[r])return{kind:'large',size:DEMO_BIG[r]};const b=demoBin(r);if(!b)throw new Error('Not found');
    if(b.length>PV_B64)return{kind:'large',size:b.length};const mime=MEDIA_MIME[extOf(r)]||'application/octet-stream';
    return{kind:'url',url:await dataUrl(b,mime),size:b.length,mime,stream:false,read:async()=>b.length<=waveCap(r)?b.slice():null,close(){}};},
  async orig(p){const o=ORIG[drel(p)];return o==null?'':o;},
  async write(p,text){const r=drel(p);if(!(r in FILES))DEMO_AT[r]=Date.now();FILES[r]=text;},
  parent:p=>p.slice(0,p.lastIndexOf('/'))||p};

function demoSession(cwd,cols,rows,sh){
  let buf='',dataCb=()=>{},stateCb=()=>{};const intro='Demo '+((sh&&sh.name)||'shell')+'. Type help.';
  const prompt=()=>C(hashColor(baseName(cwd)),baseName(cwd))+C('#BF5AF2',' ❯ ');
  const resolve=a=>{let parts=drel(cwd)?drel(cwd).split('/'):[];a=a.replace(/^["']|["']$/g,'');
    if(a.startsWith(DEMO_TOP)){parts=[];a=a.slice(DEMO_TOP.length);}
    for(const s of a.split('/')){if(s==='..')parts.pop();else if(s&&s!=='.')parts.push(s);}return parts.join('/');};
  function run(line){
    const [cmd,...rest]=line.trim().split(/\s+/);const a=rest.join(' ');
    switch(cmd){
      case undefined:case '':return '';
      case 'help':return 'Demo commands: ls, cd, cat, pwd, git status, clear.\r\nGet the Nova app for your real shell.';
      case 'pwd':return cwd;
      case 'clear':case 'cls':return '\x1b[2J\x1b[H';
      case 'ls':case 'dir':{const r=a?resolve(a):drel(cwd);if(!demoIsDir(r))return C('#FF453A','No such folder: '+a);
        return demoList(r).sort((x,y)=>(y.dir-x.dir)||x.name.localeCompare(y.name)).map(e=>e.dir?C(hashColor(e.name),e.name+'/'):C(CHG.has(e.path)?'#FFD60A':fileColor(e.name),e.name)).join('   ');}
      case 'cd':{if(!a){cwd=DEMO_ROOT;return '';}const r=resolve(a);if(!demoIsDir(r))return C('#FF453A','No such folder: '+a);cwd=dfull(r);return '';}
      case 'cat':case 'type':{const r=resolve(a);if(!(r in FILES))return C('#FF453A','Not a file: '+a);
        return FILES[r].split('\n').map(l=>l.replace(/"[^"]*"/g,m=>C('#30D158',m))).join('\r\n');}
      case 'git':{if(rest[0]!=='status')return C('#FF453A','Only "git status" works in the demo.');
        const rel=drel(cwd),proj=Object.keys(DEMO_REPOS).find(k=>rel===k||rel.startsWith(k+'/'))||rel.split('/')[0];if(!DEMO_REPOS[proj])return C('#FF453A','fatal: not a git repository');
        const ch=[...demoChanges()].map(([p,o])=>[drel(p),o.st]).filter(x=>x[0].startsWith(proj+'/')).map(x=>[x[0].slice(proj.length+1),x[1]]),mod=ch.filter(x=>x[1]==='M'),nw=ch.filter(x=>x[1]==='U');
        return ['On branch '+C('#BF5AF2',DEMO_REPOS[proj]),...(mod.length?['Changes not staged:',...mod.map(x=>'  '+C('#FFD60A','modified:')+' '+x[0])]:[]),...(nw.length?['Untracked:',...nw.map(x=>'  '+C('#30D158','new:')+'      '+x[0])]:[])].join('\r\n');}
      case 'npm':case 'pnpm':case 'yarn':case 'node':case 'python':
        if(cmd==='python'&&rest[0]==='-m'&&rest[1]==='http.server')return demoServe(baseName(cwd),'',/^\d+$/.test(rest[2]||'')?+rest[2]:8000,'http.server',!/--bind\s+127\./.test(a));
        if(rest[0]==='run'&&rest[1]){let sc='';try{sc=(JSON.parse(FILES[resolve('package.json')]||'{}').scripts||{})[rest[1]]||'';}catch{}
          const fw=/\bvite\b/.test(sc)?'vite':/\bnext\b/.test(sc)?'next':/\bastro\b/.test(sc)?'astro':/tsx watch|nodemon|\bnode\b/.test(sc)?'node':'';
          if(fw)return demoServe(baseName(cwd),rest[1]+' '+sc,{vite:5173,next:3000,astro:4321,node:3000}[fw],fw,/--host\b/.test(a));
          return C('#98989D','> '+baseName(cwd)+' '+rest[1])+'\r\n'+C('#98989D','> '+sc)+'\r\n\r\n'+C('#FFD60A','Demo: scripts run for real in the Nova app.');}
        return C('#FFD60A','Demo: '+cmd+' runs for real in the Nova app.');
      case 'codex':case 'opencode':return C(aiOf(cmd==='codex'?'codex':'open').c,cmd==='codex'?'Codex':'OpenCode')+'\r\n'+C('#98989D','It runs for real in the Nova app.');
      default:return C('#98989D',cmd+': not in the demo. Get the Nova app to run real commands.');
    }
  }
  let serving=0;
  const s={
    onData(cb){dataCb=cb;setTimeout(()=>dataCb(C('#98989D',intro)+'\r\n'+prompt()),0);},
    onState(cb){stateCb=cb;},onExit(){},onError(){},resize(){},kill(){},
    write(d){if(d.startsWith('\x1b'))return;
      for(const ch of d){
        if(serving&&ch!=='\x03')continue;
        if(ch==='\r'){stateCb('busy');const out=run(buf);buf='';
          /* a dev server: its banner, then it keeps running (no prompt) until Ctrl+C */
          if(out&&out.serve){serving=out.serve;setTimeout(()=>{dataCb('\r\n'+out.text+'\r\n');stateCb('idle');},380);continue;}
          setTimeout(()=>{dataCb('\r\n'+(out?out+(out.startsWith('\x1b[2J')?'':'\r\n'):'')+prompt());stateCb('idle');},380);}
        else if(ch==='\x7f'||ch==='\b'){if(buf){buf=buf.slice(0,-1);dataCb('\b \b');}}
        else if(ch==='\x03'){buf='';if(serving){DEMO_PORTS.delete(serving);serving=0;}dataCb('^C\r\n'+prompt());}
        else if(ch>=' '){buf+=ch;dataCb(ch);}
      }}};
  s.type=typer(s);return s;
}
/* the demo's dev servers: the banner each prints (Vite, Next.js, Astro, a Node server, Python's http.server), on the
   next free port as the real ones do */
const DEMO_PORTS=new Set();
function demoServe(name,script,port,fw,host){
  while(DEMO_PORTS.has(port))port++;DEMO_PORTS.add(port);
  const loc='http://localhost:'+port+'/',lan='http://192.168.1.24:'+port+'/',g=s=>C('#98989D',s),u=s=>C('#64D2FF',s);
  const head=script?g('> '+name+'@0.1.0 '+script.split(' ')[0])+'\r\n'+g('> '+script.split(' ').slice(1).join(' '))+'\r\n\r\n':'';
  const text={vite:head+'  '+C('#30D158','VITE v6.0.3')+'  ready in 312 ms\r\n\r\n  ➜  Local:   '+u(loc)+'\r\n  ➜  Network: '+(host?u(lan):g('use --host to expose'))+'\r\n  '+g('➜  press h + enter to show help'),
    next:head+'   ▲ Next.js 15.1.0\r\n   - Local:        '+u(loc.slice(0,-1))+'\r\n   - Network:      '+u(lan.slice(0,-1))+'\r\n\r\n '+C('#30D158','✓')+' Starting...\r\n '+C('#30D158','✓')+' Ready in 1.4s',
    astro:head+' '+C('#30D158','astro')+'  v5.1.1 ready in 412 ms\r\n\r\n┃ Local    '+u(loc)+'\r\n┃ Network  '+(host?u(lan):g('use --host to expose')),
    node:head+'Server ready at '+u(loc),
    'http.server':host?'Serving HTTP on :: port '+port+' (http://[::]:'+port+'/) ...':'Serving HTTP on 127.0.0.1 port '+port+' (http://127.0.0.1:'+port+'/) ...'}[fw];
  return{serve:port,text};
}
function typer(s){return cmd=>{let i=0;const step=()=>{if(i<cmd.length){s.write(cmd[i++]);setTimeout(step,26);}else s.write('\r');};setTimeout(step,500);};}
/* Nova AI's demo talk (round 67 B and C, invented sample data, demo only): the web answer's sources and the six stories.
   newsAct and ansAct read them for the demo only; the stories have no link (no uri), and the answer's three sources are samples that open only when a user clicks one */
const DEMO_ANSWER={
  src:[{title:'Node.js Releases',uri:'https://nodejs.org/en/about/previous-releases',domain:'nodejs.org'},
    {title:'nodejs/Release: release schedule',uri:'https://github.com/nodejs/Release',domain:'github.com'},
    {title:'Node.js end of life dates',uri:'https://endoflife.date/nodejs',domain:'endoflife.date'}],
  sup:[{text:'Node.js 26 is the Active LTS.',src:[0]},{text:'It became the LTS line in October 2026.',src:[1]}],
  searched:['current Node LTS']};
/* Nova AI's demo web search (nova_tool's web_search, part 7671; invented titles on example hosts, demo only): three results
   per topic in the shape Rust's nova_web_search answers ({title, uri, snippet, date}); nothing is fetched from them */
const DEMO_WEB={
  general:[{title:'Release lines explained: which version to run',uri:'https://docs.example.org/releases',snippet:'The newest even-numbered line becomes the long-term support line in October and gets fixes for about two and a half years.',date:''},
    {title:'Upgrade guide for long-term support lines',uri:'https://guides.example.net/upgrade-lts',snippet:'Move one major line at a time, run the test suite after each step, and read the breaking changes first.',date:''},
    {title:'End of support dates, one table',uri:'https://dates.example.com/runtime',snippet:'Each line with its start, its active support end and its security fix end, updated by volunteers.',date:''}],
  news:[{title:'Runtime 26 becomes the long-term support line',uri:'https://news.example.org/runtime-26-lts',snippet:'The project moved version 26 to long-term support this week; version 24 keeps getting fixes until 2028.',date:'2026-12-10'},
    {title:'Faster startup lands in the next minor release',uri:'https://weekly.example.net/startup',snippet:'A snapshot of the standard library cuts cold start by about a third on small scripts.',date:'2026-12-08'},
    {title:'Package registry adds signed builds for every upload',uri:'https://registry.example.com/blog/signed',snippet:'Every new package version now carries a build record that tools can check before install.',date:'2026-12-05'}]};
/* Nova AI's demo memory (invented sample data, demo only): the vault's profile and notes, kept in memory (no files). demoMemory is
   desktop.nova.memory's twin (nova_memory.rs; same calls, answers, limits and error words), so page tests behave alike;
   memoryApi() picks the one in use */
const DEMO_MEM={on:true,asked:false,dir:'',
  profile:'## Name\nSam\n\n## Interests\nGPUs, Rust',
  notes:[{id:'2026-12-14 Prefers pnpm.md',title:'Prefers pnpm',text:'Sam uses pnpm, not npm, in every project.',tags:['tools'],created:'2026-12-14T10:12:00',edited:null,source:'asked'},
    {id:'2026-12-12 nebula-app deploys on Fridays.md',title:'nebula-app deploys on Fridays',text:'nebula-app goes to staging every Friday afternoon; production waits for Monday.',tags:['nebula-app','deploy'],created:'2026-12-12T16:40:00',edited:null,source:'proposed'},
    {id:'2026-12-09 Short answers.md',title:'Short answers',text:'Sam likes the short answer first, the details only when asked.',tags:['style'],created:'2026-12-09T09:05:00',edited:null,source:'asked'}]};
const MEM_SECTIONS=['Name','Location','Work','Projects','Preferences','Interests'],MEM_DIR='C:\\Users\\sam\\Documents\\Helm\\Memory';
const memLen=s=>[...s].length,memLines=s=>String(s??'').replace(/\r\n?/g,'\n');
/* Rust's is_format: invisible format characters (soft hyphen, direction marks, zero-width space, BOM...) */
const MEM_FMT=/[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890\u0891\u08E2\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB]|\u{E0001}/gu;
const memTitle=t=>{const c=[...String(t??'').replace(/[\p{Cc}<>:"/\\|?*]/gu,'').replace(MEM_FMT,'').split(/\s+/).filter(Boolean).join(' ')].slice(0,60).join('').trim().replace(/[. ]+$/,'');return c||'Note';};
const memTags=tags=>{const out=[];for(const t of Array.isArray(tags)?tags:[]){const g=[...String(t).replace(/[\p{Cc},[\]{}"'#:]/gu,'').replace(MEM_FMT,'').split(/\s+/).filter(Boolean).join(' ')].slice(0,40).join('').trim();
  if(g&&!out.some(o=>o.toLowerCase()===g.toLowerCase()))out.push(g);if(out.length===10)break;}return out;};
const memText=t=>{t=memLines(t).trim();if(!t)throw new Error('note: empty');if(memLen(t)>1000)throw new Error('note: too long (at most 1,000 characters)');return t;};
const memNow=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0'),day=`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;return[day,`${day}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`];};
const memOn=()=>{if(!DEMO_MEM.on)throw new Error('memory: off');};
/* id_ok: a plain .md file name in Notes (no folders, no names Windows forbids) */
const memId=id=>{id=String(id??'');if(!/^[^.\\/:*?"<>|\p{Cc}][^\\/:*?"<>|\p{Cc}]*\.md$/iu.test(id)||/[. ]$/.test(id.slice(0,-3)))throw new Error('note: bad id');return id;};
const memCopy=n=>({...n,tags:[...n.tags]});
/* newest first: created (whole seconds), then the order saved (Rust: the file's modified time), then the name */
const MEM_SEQ=new WeakMap();let memSeq=0;
const memNewest=(a,b)=>b.created.localeCompare(a.created)||(MEM_SEQ.get(b)??0)-(MEM_SEQ.get(a)??0)||b.id.localeCompare(a.id);
/* with_section: the section replaced (empty text takes it out), the known ones in order, hand-made ones after */
function memWithSection(profile,name,body){let pre='';const secs=[];
  for(const line of profile.split('\n')){if(line.startsWith('## ')){secs.push([line.slice(3).trim(),'']);continue;}
    if(secs.length)secs[secs.length-1][1]+=line+'\n';else pre+=line+'\n';}
  const keep=secs.filter(([h])=>h.toLowerCase()!==name.toLowerCase());if(body)keep.push([name,body]);
  const rank=h=>{const i=MEM_SECTIONS.findIndex(s=>s.toLowerCase()===h.toLowerCase());return i<0?MEM_SECTIONS.length:i;};
  keep.sort((a,b)=>rank(a[0])-rank(b[0]));
  const parts=pre.trim()?[pre.trim()]:[];for(const[h,b]of keep){const t=b.trim();parts.push(t?`## ${h}\n${t}`:`## ${h}`);}
  return parts.join('\n\n');}
const demoMemory={
  async profile(){memOn();return DEMO_MEM.profile?DEMO_MEM.profile+'\n':'';},
  async profileSet(text){memOn();const t=memLines(text).trim();if(memLen(t)>2000)throw new Error('profile: too long');DEMO_MEM.profile=t;},
  async section(section,text){memOn();const name=MEM_SECTIONS.find(s=>s.toLowerCase()===String(section??'').trim().toLowerCase());
    if(!name)throw new Error('profile: unknown section (Name, Location, Work, Projects, Preferences or Interests)');
    const body=memLines(text).split('\n').map(l=>l.startsWith('## ')?'#'+l:l).join('\n').trim();
    const out=memWithSection(DEMO_MEM.profile,name,body);if(memLen(out)>2000)throw new Error('profile: too long, shorten it');DEMO_MEM.profile=out;},
  async recall(query){memOn();let words=[];for(const w of String(query??'').split(/\s+/)){const x=w.replace(/^[^\p{L}\p{N}+#]+|[^\p{L}\p{N}+#]+$/gu,'').toLowerCase();if(x&&!words.includes(x))words.push(x);}
    if(words.some(w=>memLen(w)>1))words=words.filter(w=>memLen(w)>1);words=words.slice(0,12);
    if(!words.length)throw new Error('recall: say what to look for');
    return DEMO_MEM.notes.map(n=>{const hay=(n.title+'\n'+n.tags.join(' ')+'\n'+n.text).toLowerCase();return[words.filter(w=>hay.includes(w)).length,n];})
      .filter(([k])=>k>0).sort((a,b)=>b[0]-a[0]||memNewest(a[1],b[1])).slice(0,8).map(([,n])=>memCopy(n));},
  async remember(title,text,tags,source){memOn();text=memText(text);if(source!=='asked'&&source!=='proposed')throw new Error('note: source must be asked or proposed');
    if(DEMO_MEM.notes.length>=1000)throw new Error('memory: full (at most 1,000 notes); ask the user to forget some first');
    const[day,created]=memNow(),base=memTitle(title);let t=base;for(let i=2;DEMO_MEM.notes.some(n=>n.id===`${day} ${t}.md`);i++)t=`${base} ${i}`;
    const n={id:`${day} ${t}.md`,title:t,text,tags:memTags(tags),created,edited:null,source};MEM_SEQ.set(n,++memSeq);DEMO_MEM.notes.push(n);return memCopy(n);},
  async edit(id,text,tags){memOn();memId(id);text=memText(text);const n=DEMO_MEM.notes.find(x=>x.id===id);if(!n)throw new Error('note: not found, or not readable');
    n.text=text;n.tags=memTags(tags);n.edited=memNow()[1];return memCopy(n);},
  async forget(id){memOn();memId(id);const i=DEMO_MEM.notes.findIndex(x=>x.id===id);if(i<0)throw new Error('note: not found');DEMO_MEM.notes.splice(i,1);},
  async list(){memOn();return DEMO_MEM.notes.slice().sort(memNewest).map(memCopy);},
  async dirGet(){return{dir:DEMO_MEM.dir||MEM_DIR,on:DEMO_MEM.on,asked:DEMO_MEM.asked};},
  /* Rust's is_absolute on Windows: a drive path (C:\ or C:/) or a UNC path (\\server\share) only */
  async dirSet({dir,on,asked}={}){if(dir!=null){const d=String(dir).trim();if(d&&!/^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(d))throw new Error('memory: not a folder');DEMO_MEM.dir=d;}
    if(on!=null)DEMO_MEM.on=!!on;if(asked!=null)DEMO_MEM.asked=!!asked;return this.dirGet();},
  async openDir(){toast('The demo has no folder.');}};
const memoryApi=()=>IN_TAURI&&desktop?desktop.nova.memory:demoMemory;
const DEMO_NEWS=[
  {h:'Chip makers agree on one standard for on-device AI',src:'The Ledger',
   dek:'Five of the largest chip makers will ship a common interface for running models on laptops and phones from next year, so apps no longer need one build per vendor.',
   body:'The interface covers loading a model, running it and sharing memory with the graphics chip. An app written for it runs on any of the five vendors without a separate build.\n\nThe first devices that support it are due in the spring. Older laptops get it through a driver update where the hardware allows it.\n\nDevelopers welcomed the move but said speed will still differ a lot from one chip to the next, so the same app may feel quick on one laptop and slow on another.'},
  {h:'City ends its four-day school week trial early',src:'Morning Post',
   dek:'Parents said the long weekend was hard to cover with work. The council returns to five days after the winter break.',
   body:'The trial was meant to run for a full year. After four months, two in three parents asked for the fifth day back.\n\nTeachers were split: most liked the planning day, few liked the longer school days that paid for it.\n\nThe council will publish the full survey next week and said a shorter Friday is still on the table.'},
  {h:'Open-source terminal font adds Hebrew and Arabic',src:'Dev Weekly',
   dek:'Version 3 brings right-to-left scripts, new arrow ligatures and a narrower width for side-by-side panes.',
   body:"The new glyphs were drawn to share the Latin letters' stroke and height, so mixed lines keep an even rhythm.\n\nThe narrow width fits about ten more columns in a half-screen pane, which the authors say was the most asked-for change."},
  {h:'Storm warning lifted along the coast',src:'Weather Desk',
   dek:'Winds dropped overnight. Ferries run again from noon and the beaches reopen tomorrow morning.',
   body:'Gusts peaked just after midnight and fell below the warning level by four in the morning.\n\nSome roads near the harbor stay closed while crews clear sand and fallen branches.'},
  {h:'Backyard team finds a comet that returns every nine years',src:'Field Notes',
   dek:'Three friends with a small telescope saw it first. It is brightest in March, low in the west after sunset.',
   body:'The comet is faint now, but should reach binocular brightness for about two weeks in March.\n\nIt is the first comet found from the region by amateurs in more than twenty years.'},
  {h:'Port brings back its night ferry after two years',src:'Harbor Times',
   dek:'The late crossing runs Thursday to Sunday from January, with bikes allowed on board.',
   body:'The night crossing stopped when the old boat was retired. The new one is quieter and carries forty bikes.\n\nTickets go on sale next week; the first month is half price.'}];
/* Nova AI's demo talk, slice 4 (round 68 B and C, invented sample data, demo only): a linter's error in orbit-api (its cited
   file is the demo's orbit-api/main.go, read on the page as the app reads one) and Claude's last turn in nebula-app, in the
   shape claude_last_turn answers plus demoFiles (each file's counts and diff, which the app gets from git). erAct and
   cdAct read them only for a demo step (ctx.demo); a real call reads a demo terminal (error) or answers NOVA_APP_ONLY */
const DEMO_ERROR={name:'orbit-api',top:DEMO_TOP+'/orbit-api',sh:'pwsh',cmd:'golangci-lint run',lines:[
  'main.go:9:21: Error return value of `http.ListenAndServe` is not checked (errcheck)',
  '    http.ListenAndServe(":8080", nil)',
  '                       ^',
  '1 issues:',
  '* errcheck: 1']};
const DEMO_CLAUDE={name:'nebula-app',top:DEMO_ROOT,prompt:'Add rate limiting to the login route',
  said:'I added a rate limit to POST /auth/login: five tries a minute per address, then 429 with a Retry-After header. The limiter lives in src/limits.ts so other routes can use it, and the new tests cover the limit and the reset.',
  tools:[['Read',4],['Edit',2],['Write',2],['Bash',3]],tests:{passed:12,failed:1},
  from:'2026-12-11T09:12:00',to:'2026-12-11T09:19:00',
  demoFiles:[
    {rel:'src/routes/auth.ts',a:2,d:0,diff:[[' ','import { Router } from "express";'],['+','import { rateLimit } from "../limits";'],[' ',''],[' ','export const auth = Router();'],['+','auth.use("/login", rateLimit({ max: 5, window: "1m" }));']]},
    {rel:'src/limits.ts',a:18,d:0,diff:[['+','export function rateLimit({ max, window }: { max: number; window: string }) {'],['+','  const hits = new Map<string, number[]>();'],['+','  const span = parseWindow(window);'],['+','  return (req, res, next) => {'],['+','    const now = Date.now(), list = (hits.get(req.ip) ?? []).filter((t) => now - t < span);'],['+','    if (list.length >= max) return res.status(429).set("Retry-After", "60").end();'],['+','    hits.set(req.ip, [...list, now]);'],['+','    next();'],['+','  };'],['+','}']]},
    {rel:'test/auth.test.ts',a:24,d:0,diff:[['+','it("refuses the sixth login in a minute", async () => {'],['+','  for (let i = 0; i < 5; i++) await login();'],['+','  expect((await login()).status).toBe(429);'],['+','});']]}]};
/* Nova AI's demo talk, slice 5 (round 68 D, invented, demo only): the planner's answer to "Get nebula-app ready for review",
   in the shape Rust's nova_plan gives (each step's args a JSON object written as a string). plPlan reads it only for a
   demo step (ctx.demo); plCheck checks it as it checks a real answer. The steps run in the demo world: the project's
   changes, Claude's sessions, then Ctrl+C in a terminal, which asks first (NOVA_ACTS' term.ctrlc approves) */
const DEMO_PLAN={title:'Get nebula-app ready for review',
  say:'Three steps: see what changed in nebula-app, check that Claude finished, then stop the command in its terminal, which asks you first.',
  not:'Nothing is committed or pushed.',
  steps:[{t:'See what changed in nebula-app',tool:'project_status',args:'{"project":"nebula-app"}'},
    {t:'Check that Claude finished',tool:'claude_status',args:'{}'},
    {t:'Stop the command in the terminal',tool:'nova_action',args:'{"id":"term.ctrlc","window":["terminal"]}'}]};
const APPLIED=new Set();
function demoTask(cwd){const r=drel(cwd).replace(/^nebula-app\/?/,'');
  if(r.startsWith('styles'))return{ask:'Add a focus ring token to the theme',file:'styles/theme.css',edit:s=>s.replace(/\n}$/,'\n  --focus: 0 0 0 3px #0A84FF66;\n}'),p:1,m:0};
  if(r.startsWith('scripts'))return{ask:'Let deploy read the environment from the command line',file:'scripts/deploy.py',edit:s=>s.replace('import subprocess','import subprocess\nimport sys').replace('    deploy()','    deploy(sys.argv[1] if len(sys.argv) > 1 else "staging")'),p:2,m:1};
  return{ask:'Add rate limiting to the login route',file:'src/routes/auth.ts',edit:s=>s.replace('import { Router } from "express";','import { Router } from "express";\nimport { rateLimit } from "../limits";').replace('export const auth = Router();','export const auth = Router();\nauth.use("/login", rateLimit({ max: 5, window: "1m" }));'),p:2,m:0};}
