/* Films the one clip the website does not have: Claude Code, Codex and OpenCode at work beside each other, for the seconds
   in which the voice names them. Nova's own page with sample data, through the website's capture tools (video/nova-capture/lib.mjs).
     node video/nova-film/agents.mjs
   NOVA_PAGE_ROOT  the checkout whose page is shown (default: this one)
   Result: video/out/nova-film/in/agents-master.mp4 (git-ignored). film.mjs and mobile.mjs read it. It is laid out for them:
   a new place for a window needs a look at the camera in edit.js. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../nova-capture/lib.mjs';

const { js, sleep, until } = L, IN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../out/nova-film/in');
fs.mkdirSync(IN, { recursive: true });
fs.mkdirSync(L.TMP, { recursive: true });
/* what the agent in an OpenCode window has on its screen. Nova only knows the window: it reads no state from OpenCode */
const OPEN = String.raw`(async()=>{
  const was=makeSession;makeSession=(c,cols,rows)=>{let W=cols||80,H=rows||24,out=()=>{},n=0,t=0;const dim=x=>C('#8E8E93',x),mint=x=>C('#5CD6B3',x);
    const draw=()=>{const a=['  '+mint('█ ')+'\x1b[1mOpenCode\x1b[0m','  '+dim('~/Code/pixel-notes'),'',mint('┃ ')+'\x1b[1mWrite tests for the search box\x1b[0m','','  Read src/Search.tsx','  Wrote src/Search.test.tsx','','  '+mint('⠋⠙⠹⠸⠼⠴⠦⠧'[n++%8])+' Running npm test'];
      out('\x1b[H\x1b[2J'+a.flatMap(x=>__cap.fit(x,W-2)).slice(-H).join('\r\n'));};
    return{onData(f){out=f;t=setInterval(draw,120);draw();},onState(){},onExit(){},onError(){},kill(){clearInterval(t);},write(){},type(){},resize(c,r){W=c;H=r;draw();}};};
  await aiOpen('open',DEMO_TOP+'/pixel-notes',{x:board.clientWidth/2+6,y:(board.clientHeight-110)/2+18,w:board.clientWidth/2-18,h:(board.clientHeight-110)/2-6});makeSession=was;return 1;})()`;

await L.buildDemo();
const server = await L.serve();
const n = await L.openNova(server.url, { w: 1200, h: 700, dsf: 2, film: true });
try {
  const { page } = n;
  await js(page, `(__cap.plan=true,openAgent(DEMO_ROOT,{x:12,y:12,w:board.clientWidth/2-18,h:board.clientHeight-110}),0)`);
  await js(page, `__cap.codex(DEMO_TOP+'/orbit-api',{x:board.clientWidth/2+6,y:12,w:board.clientWidth/2-18,h:(board.clientHeight-110)/2-6},'Add a request id to every log line',['• Explored','  └ Read main.go','','• Edited main.go (+9 -2)'],'Running go test ./...').then(()=>1)`);
  await js(page, OPEN);
  await sleep(500);
  await js(page, `(__cap.a.say(C(CLAUDE,'❯ ')+'Add rate limiting to the login route'),__cap.a.say(C(CLAUDE,'● ')+'Read(src/routes/auth.ts)','  ⎿  Read 8 lines'),__cap.a.work('Adding the limit',['Read the login route','Limit failed sign-ins','Run the tests']),__cap.a.tick(),0)`);
  await until(page, 'tiles.length===3');
  await sleep(7000); /* the windows have settled, and their notices are gone */
  console.log(JSON.stringify(await js(page, `tiles.map(t=>{const r=t.el.getBoundingClientRect();return [t.ai||t.kind,Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)]})`)));
  const f = await L.film(page, 'agents', async () => {
    await sleep(3300);
    await js(page, '(__cap.a.tick(),0)');
    await sleep(5000);
  });
  L.encode(f, path.join(IN, 'agents-master.mp4'), { w: 1920, h: 1120, crf: 13 });
  console.log(`${f.frames} frames, ${f.seconds.toFixed(2)} s`);
} finally { await n.close(); server.close(); }
