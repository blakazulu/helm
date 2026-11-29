/* Records the Helm video's screen footage from the demo page (demo data only) and puts it together with the narration.

   node video/record.mjs            record all chapters, then build video/out/helm-video.mp4
   node video/record.mjs --shots    also save a still at the end of each chapter (video/out/shots)

   Needs _preview.html (tools/preview.ps1), e2e's node_modules (Playwright) and ffmpeg on PATH.
   Narration clips are read from NARRATION (one WAV per chapter, 01-*.wav ... 09-*.wav). */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { HERE, serve, open, startCapture, js, sleep, pointer, keycap } from './lib.mjs';

const OUT = path.join(HERE, 'out');
const NARRATION = process.env.HELM_NARRATION ?? 'C:/Code/Tools/Voice Studio/output/helm-video';
const SHOTS = process.argv.includes('--shots');
fs.mkdirSync(OUT, { recursive: true });

/* each chapter's slot in seconds (the script in docs/VIDEO.md) */
const SLOTS = [15, 10, 24, 20, 22, 22, 30, 26, 11];

const s = await serve();
const { browser, page, errors } = await open(s.url);
const P = pointer(page);
const kc = (k, ms) => keycap(page, k, ms);
const at = (sel) => page.locator(sel);
const row = (name) => page.locator('#tree .row', { hasText: name }).first();
const poll = async (expr, ok = (v) => !!v, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await js(page, expr).catch(() => undefined);
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error('timed out waiting for ' + expr);
    await sleep(120);
  }
};
const card = (html, cls = '') => js(page, `(()=>{let c=document.getElementById('vid-card');if(!c){c=document.createElement('div');c.id='vid-card';document.body.appendChild(c);}
  c.className=${JSON.stringify(cls)};c.innerHTML=${JSON.stringify(html)};return true;})()`);
const reveal = (sel) => js(page, `document.querySelectorAll('#vid-card ${sel}').forEach(e=>e.classList.add('von'))`);
const cardOff = () => js(page, `document.getElementById('vid-card')?.classList.add('off')`);
const cardGone = () => js(page, `document.getElementById('vid-card')?.remove()`);
const markFront = () => js(page, `(()=>{document.querySelectorAll('[data-vfront]').forEach(e=>e.removeAttribute('data-vfront'));front?.el.setAttribute('data-vfront','1');return true;})()`);
const answerAll = () => js(page, `tiles.filter(t=>t.kind==='agent'&&t.ag?.st==='waiting').forEach(t=>t.el.querySelector('.ck-tray.on .ck-opt,.ck-tray.on .ck-qk')?.click())`);
const ccClosed = async () => { if (await at('.ccs.on').count()) { await page.keyboard.press('Control+Shift+KeyM'); await sleep(400); } };

/* The pixel-notes Claude window is scripted for the video (the demo's own Claude works on nebula-app's files): it makes
   the three mockups the demo folder already has, then builds the one that is sent to it. Demo data only. */
await js(page, `(()=>{const orig=makeAgent;
  makeAgent=(cwd,cols,rows,sh,cmd,resumed,env)=>{if(!/pixel-notes$/.test(cwd))return orig(cwd,cols,rows,sh,cmd,resumed,env);
    let dataCb=()=>{},stateCb=()=>{},W=Math.max(40,cols||80),H=Math.max(12,rows||24),mode='idle',input='',spin=0,spinT=0,task='',todos=null,t0=0;
    const tr=[],GL='·✢✳✶✻✽',rule=()=>'─'.repeat(Math.min(W-2,120)),say=(...l)=>tr.push(...l);
    const draw=()=>{const b=[];if(mode==='working'){b.push(C(CLAUDE,GL[spin%6])+' '+task+'… '+C('#8E8E93','('+Math.floor((Date.now()-t0)/1000)+'s · esc to interrupt)'));
        if(todos)todos.forEach((x,i)=>b.push((i?'     ':'  ⎿  ')+(x[1]?'☒ ':'☐ ')+x[0]));b.push('');}
      b.push(C('#8E8E93',rule()),C(CLAUDE,'❯ ')+input,C('#8E8E93',rule()),C('#8E8E93','  ? for shortcuts'));
      dataCb('\\x1b[H\\x1b[2J'+[...tr.slice(-Math.max(1,H-b.length)),...b].join('\\r\\n'));};
    const work=(what,ms,td,next)=>{mode='working';task=what;todos=td;t0=Date.now();stateCb('busy');clearInterval(spinT);
      spinT=setInterval(()=>{spin++;if(td&&ms>1500){const k=Math.floor((Date.now()-t0)/ms*td.length);td.forEach((x,i)=>x[1]=i<k);}draw();},160);draw();
      setTimeout(()=>{clearInterval(spinT);mode='idle';todos=null;next();stateCb('idle');draw();},ms);};
    window.__vidMock=()=>{say(C(CLAUDE,'❯ ')+'Show me 3 mockups for the player bar','');
      work('Designing mockups',3200,[['v1 classic',false],['v2 compact',false],['v3 floating',false]],()=>{
        say(C(CLAUDE,'● ')+'Write(mockups/v1-classic.html)',C(CLAUDE,'● ')+'Write(mockups/v2-compact.html)',C(CLAUDE,'● ')+'Write(mockups/v3-floating.html)','',
          C(CLAUDE,'● ')+'Three player bars are ready in mockups/. Pick one and I will build it.','');});};
    const s={onData(cb){dataCb=cb;setTimeout(()=>{say(C(CLAUDE,'✻ ')+'\\x1b[1mClaude Code\\x1b[0m',C('#8E8E93',cwd),'');draw();},0);},
      onState(cb){stateCb=cb;},onExit(){},onError(){},kill(){clearInterval(spinT);},resize(c,r){W=Math.max(40,c);H=Math.max(12,r);draw();},
      write(d){if(mode==='working'||d.startsWith('\\x1b'))return;
        for(const ch of d){if(ch==='\\r'){const a=input.trim();input='';if(!a){draw();continue;}say(C(CLAUDE,'❯ ')+a,'');
            work('Building the compact player bar',6000,[['Build PlayerBar from v2-compact',false],['Wire it to the player store',false],['Run the tests',false]],
              ()=>say(C(CLAUDE,'● ')+'Done. The compact player bar is in src/PlayerBar.tsx.',''));}
          else if(ch==='\\x7f'){input=input.slice(0,-1);draw();}else if(ch>=' '){input+=ch;draw();}}}};
    s.type=typer(s);return s;};return true;})()`);

/* ---------- ready: the demo's projects are found; the first card covers the page before any frame ---------- */
await poll(`REPOS.size===3&&tiles.length===3`);
await card(`<div class="vl" data-a>I barely write code anymore.</div><div class="vs" data-b>I write prompts. I review. I decide.</div>
<div class="vrow">${['5 agents', '3 projects', 'GitHub', 'Netlify', 'localhost:5173', 'my phone', 'GPU 96%', '12 terminals', 'a dozen tabs']
  .map((c, i) => `<span class="vchip" data-c="${i}">${c}</span>`).join('')}</div><div class="vs" data-d>My IDE was built for a job I don't really do now.</div>`);
await js(page, `window.__hideCur(true)`);
await sleep(600);

const cap = await startCapture(page, path.join(OUT, 'frames'));
const marks = [];
const T0 = Date.now();
let next = T0;
const shot = async (i) => { if (SHOTS) await page.screenshot({ path: path.join(OUT, 'shots', `ch${i + 1}.png`) }); };
if (SHOTS) fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });

const chapters = [
  /* 1. the problem (title card) */
  async () => {
    await sleep(700); await reveal('[data-a]');
    await sleep(3300); await reveal('[data-b]');
    for (let i = 0; i < 9; i++) { await sleep(620); await reveal(`[data-c="${i}"]`); }
    await sleep(900); await reveal('[data-d]');
  },
  /* 2. meet Helm: the logo, then the board fills */
  async () => {
    const icon = await js(page, 'drawIcon()');
    await card(`<img class="vlogo" src="${icon}"><div class="vl vbig" data-a>Helm</div><div class="vs" data-b>A home for my agents.</div>`);
    await sleep(150); await reveal('.vlogo'); await sleep(350); await reveal('[data-a]'); await sleep(900); await reveal('[data-b]');
    await sleep(1800); await cardOff();
    await js(page, `openAgent(DEMO_ROOT+'/styles')`); await sleep(700);
    await js(page, `openAgent(DEMO_ROOT+'/scripts')`); await sleep(700);
    await js(page, `createTerm({cwd:dfull('orbit-api'),x:40+tiles.length*28,y:56+tiles.length*28,type:'git status'})`); await sleep(500);
    await js(page, `svRun(dfull('pixel-notes'),'npm run dev')`); await sleep(900);
    await cardGone();
    await js(page, `window.__hideCur(false)`);
    /* the demo's two starting terminals go to the bar, so the Claude windows stay tall enough to show their questions */
    await js(page, `tiles.filter(t=>t.kind==='term'&&/nebula-app(\\/styles)?$/.test(t.cwd)).forEach(t=>minimize(t,true))`);
    await sleep(350);
    await js(page, `arrange('grid')`);
  },
  /* 3. the cockpit: Needs you, Ctrl+J, one-click answers, the hover card, the panel */
  async () => {
    await poll(`tiles.filter(t=>t.kind==='agent'&&t.ag?.st==='waiting').length>=3`, (v) => v, 20000).catch(() => {});
    await P.hover(at('#ck-need'), { ms: 900 });
    await sleep(1000);
    for (let i = 0; i < 2; i++) {
      await kc('Ctrl + J'); await page.keyboard.press('Control+KeyJ'); await sleep(900);
      await markFront();
      await P.click(at('[data-vfront] .ck-tray.on .ck-opt').first(), { ms: 800 });
      await sleep(1300);
    }
    const amber = at('#strip .items button.waiting').first();
    if (await amber.count()) { await P.hover(amber, { ms: 800 }); await sleep(2000); }
    await kc('Ctrl + .'); await page.keyboard.press('Control+Period'); await sleep(2000);
    await P.click(at('#ck-panel [data-ck=tab][data-v=run]'), { ms: 700 }); await sleep(1800);
    await kc('Ctrl + .'); await page.keyboard.press('Control+Period');
    /* answer whatever still waits */
    await js(page, `tiles.filter(t=>t.kind==='agent'&&t.ag?.st==='waiting').forEach(t=>t.el.querySelector('.ck-tray.on .ck-opt')?.click())`);
  },
  /* 4. the mockup chooser */
  async () => {
    await answerAll();
    await js(page, `tiles.filter(t=>!t.mz).forEach((t,i)=>setTimeout(()=>minimize(t),i*90))`);
    await sleep(900);
    await poll(`svState().servers.find(s=>s.st==='running')?.port`);
    await js(page, `openAgent(dfull('pixel-notes'),{cmd:'claude'})`); await sleep(400);
    await js(page, `window.__vidMock()`);
    await js(page, `svPreview(svState().servers.find(s=>s.st==='running'))`); await sleep(500);
    await js(page, `arrange('cols')`);
    await sleep(1400);
    const win = page.locator('section.tile.k-preview');
    await P.click(win.locator('[data-wvt=mockups]'), { ms: 800 }); await sleep(1300);
    for (const v of ['v1-classic', 'v3-floating', 'v2-compact']) { await P.click(win.locator('.sv-mk', { hasText: v }), { ms: 600 }); await sleep(1200); }
    await P.click(win.locator('.sv-mk', { hasText: 'v2-compact' }), { ms: 300 }); await sleep(800);
    await P.click(win.locator('[data-wv=send]'), { ms: 700 });
    await sleep(1200);
    await js(page, `tiles.find(t=>t.kind==='agent'&&/pixel-notes$/.test(t.cwd))?.sess.write('\\r')`);
    await sleep(2000);
  },
  /* 5. review and ship */
  async () => {
    await P.hover(row('nebula-app'), { ms: 800 }); await sleep(1900);
    await P.to(at('#gpop .g-row').first(), { ms: 600 }).catch(() => {});
    await js(page, `hideGit?.();openPeek(dfull(NP+'src/routes/auth.ts'),{tab:'Diff'})`);
    await sleep(3200);
    await page.keyboard.press('Escape'); await sleep(500);
    await P.click(at('[data-ck=open-ship]'), { ms: 800 }); await sleep(900);
    const sheet = at('.prefs.ck-ship');
    await P.click(sheet.locator('.pf-it', { hasText: 'nebula-app' }), { ms: 600 }); await sleep(600);
    await P.click(sheet.locator('[data-sh-msg]'), { ms: 500 });
    await sheet.locator('[data-sh-msg]').pressSequentially('feat: rate limit the login route', { delay: 22 });
    await sleep(200);
    await P.click(sheet.locator('[data-sh=ship]'), { ms: 600 });
    await poll(`document.querySelectorAll('.prefs.ck-ship .ck-zz').length>=2`, (v) => v, 20000).catch(() => {});
    await sleep(1500);
    await page.keyboard.press('Escape');
  },
  /* 6. dev servers, the phone frame, reload on save, the QR */
  async () => {
    const r = row('pixel-notes');
    await r.scrollIntoViewIfNeeded();
    await P.hover(r.locator('.sv-pill'), { ms: 900 }); await sleep(1500);
    const c = at('#svcard.on');
    await P.click(c.locator('[data-sv=qr]'), { ms: 600 }); await sleep(1100);
    const host = c.locator('[data-sv=host]');
    if (await host.count()) { await P.click(host, { ms: 500 }).catch(() => host.evaluate((b) => b.click()).catch(() => {})); await poll(`svState().servers[0]?.local===false`).catch(() => {}); }
    await sleep(600);
    await P.move(1300, 160, 500); await sleep(300);
    await js(page, `(()=>{const t=svPreviews()[0];if(t){if(t.pv.mock)t.el.querySelector('[data-wv=pick]')?.click();jump(t);}return !!t;})()`);
    const sv = page.locator('.menu .mi', { hasText: ':5173' });
    await sleep(300);
    if (await sv.count()) await sv.click();
    const win = page.locator('section.tile.k-preview');
    await sleep(500);
    await P.click(win.locator('[data-wvd=phone]'), { ms: 700 }); await sleep(1300);
    await P.click(win.locator('[data-wv=rot]'), { ms: 500 }); await sleep(1300);
    await P.click(win.locator('[data-wv=rot]'), { ms: 300 }); await sleep(500);
    if ((await win.locator('[data-wv=live]').getAttribute('aria-pressed')) !== 'true') await P.click(win.locator('[data-wv=live]'), { ms: 500 });
    await sleep(1600);
    await js(page, `openPeek(dfull('pixel-notes/src/App.tsx'),{tab:'Edit'})`);
    const ta = at('.peek textarea');
    await ta.waitFor();
    await sleep(500);
    await js(page, `(()=>{const t=document.querySelector('.peek textarea');t.focus();const i=t.value.indexOf('Pixel Notes');if(i>=0)t.setSelectionRange(i,i+11);return true;})()`);
    await page.keyboard.insertText('Pixel Notes 2.0');
    await sleep(500);
    await kc('Ctrl + S'); await ta.press('Control+s'); await sleep(400);
    await page.keyboard.press('Escape'); await sleep(1800);
    await P.click(win.locator('[data-wvt=phone]'), { ms: 700 }); await sleep(2500);
  },
  /* 7. the Control center */
  async () => {
    await answerAll();
    await js(page, `tiles.filter(t=>!t.mz).forEach((t,i)=>setTimeout(()=>minimize(t),i*90))`);
    await P.click(at('#ms'), { ms: 900 }); await sleep(2400);
    const drop = at('.mdrop');
    const py = drop.locator('.pr', { hasText: 'python.exe' }).locator('.kill');
    if (await py.count()) {
      await P.click(py, { ms: 700 }); await sleep(1200);
      await P.click(at('.dlg.top').getByRole('button', { name: 'End process' }), { ms: 600 }); await sleep(1200);
    }
    await P.click(drop.getByRole('button', { name: 'Open Control center' }), { ms: 700 }); await sleep(1000);
    const cc = at('.ccs');
    await P.click(cc.locator('.pf-it[data-sec=android]'), { ms: 700 }); await sleep(3600);
    await P.click(cc.locator('.pf-it[data-sec=jobs]'), { ms: 700 }); await sleep(2400);
    await P.click(cc.locator('.pf-it[data-sec=watches]'), { ms: 700 }); await sleep(2600);
    await P.click(cc.locator('.pf-head [data-mx=dock]'), { ms: 700 }); await sleep(1200);
    await ccClosed();
    await js(page, `wtTile(WT.list.find(w=>w.name==='Netlify deploy'),{x:Math.round(board.clientWidth*.62),y:Math.round(board.clientHeight*.16)})`); await sleep(900);
    const tile = at('.tile.k-watch', { hasText: 'Netlify deploy' });
    await P.click(tile.locator('[data-mx=wt-check]'), { ms: 700 }); await sleep(1500);
    await P.click(tile.locator('[data-mx=wt-check]'), { ms: 300 }); await sleep(2200);
  },
  /* 8. find, resume, open anything */
  async () => {
    await ccClosed();
    await P.move(760, 420, 500);
    await js(page, `document.activeElement?.blur?.();true`);
    await kc('Shift  Shift'); await page.keyboard.press('Shift'); await sleep(90); await page.keyboard.press('Shift'); await sleep(500);
    if (!(await at('.spot.on').count())) await js(page, `spOpen('names')`);
    await at('.spot .sp-in').pressSequentially('hdr', { delay: 110 }); await sleep(900);
    await page.keyboard.press('Enter'); await sleep(1200);
    await page.keyboard.press('Escape'); await sleep(250);
    await P.click(at('#claude-drop'), { ms: 700 }); await sleep(1000);
    const sess = at('.cp-row[data-k=s]').first();
    if (await sess.count()) await P.click(sess, { ms: 500 });
    await sleep(1100);
    const docs = row('docs');
    await docs.scrollIntoViewIfNeeded();
    await P.click(docs, { ms: 800 }); await sleep(400);
    for (const f of ['customers.csv', 'Q3-report.pdf', 'hero-dusk.webp', 'title-card.webm', 'narration.wav', 'landing.html']) {
      const r = row(f);
      await r.scrollIntoViewIfNeeded();
      await P.click(r, { ms: 400 });
      await sleep(350);
      if (/\.(webm|wav)$/.test(f)) await js(page, `document.querySelector('.peek video,.peek audio')?.play?.()`).catch(() => {});
      await sleep(f === 'title-card.webm' ? 1700 : 1350);
    }
    await sleep(400);
    await page.keyboard.press('Escape');
  },
  /* 9. everything at once, then the logo */
  async () => {
    await answerAll();
    await js(page, `closePeek(true)`).catch(() => {});
    await js(page, `tiles.filter(t=>t.mz).forEach((t,i)=>setTimeout(()=>jump(t,true),i*60))`);
    await sleep(900);
    await js(page, `arrange('grid')`);
    await P.move(1500, 830, 1200);
    await sleep(3000);
    const icon = await js(page, 'drawIcon()');
    await card(`<img class="vlogo" src="${icon}"><div class="vl vbig" data-a>Helm</div><div class="vs" data-b>Mission control for your agents.</div>`, 'off');
    await sleep(50); await js(page, `window.__hideCur(true);document.getElementById('vid-card').classList.remove('off')`);
    await sleep(500); await reveal('.vlogo'); await sleep(400); await reveal('[data-a]'); await sleep(900); await reveal('[data-b]');
  },
];

for (let i = 0; i < chapters.length; i++) {
  marks.push((Date.now() - T0) / 1000);
  next += SLOTS[i] * 1000;
  try { await chapters[i](); } catch (e) { console.log(`chapter ${i + 1} failed: ${e.message.split('\n')[0]}`); }
  await shot(i);
  const over = Date.now() - next;
  if (over > 0) { console.log(`chapter ${i + 1} ran ${(over / 1000).toFixed(1)} s over its slot`); next = Date.now(); }
  else await sleep(-over);
}
const end = (Date.now() - T0) / 1000;
const frames = await cap.stop();
console.log(`recorded ${frames.length} frames, ${end.toFixed(1)} s; chapters at ${marks.map((m) => m.toFixed(1)).join(', ')}`);
if (errors.length) console.log('page errors:', [...new Set(errors)].slice(0, 5));
await browser.close();
await s.close();

/* ---------- video: frames at their times, 30 fps ---------- */
const fdir = path.join(OUT, 'frames');
const t0 = T0 / 1000;
let list = '';
for (let i = 0; i < frames.length; i++) {
  const a = Math.max(frames[i].t, t0), b = i + 1 < frames.length ? frames[i + 1].t : t0 + end;
  if (b <= t0) continue;
  list += `file '${frames[i].name}'\nduration ${Math.max(0.001, b - a).toFixed(4)}\n`;
}
list += `file '${frames[frames.length - 1].name}'\n`;
fs.writeFileSync(path.join(fdir, 'list.txt'), list);
const silent = path.join(OUT, 'helm-video-silent.mp4');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(fdir, 'list.txt'),
  '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-movflags', '+faststart', silent], { stdio: 'inherit' });

/* ---------- narration at each chapter's real start ---------- */
const clips = fs.readdirSync(NARRATION).filter((f) => /^0\d-.*\.wav$/.test(f)).sort();
const args = ['-loglevel', 'error', '-y', '-i', silent];
clips.forEach((c) => args.push('-i', path.join(NARRATION, c)));
const lead = 0.4;
const f = clips.map((_, i) => { const ms = Math.round((marks[i] + lead) * 1000); return `[${i + 1}]adelay=${ms}|${ms}[a${i}]`; }).join(';');
const mix = clips.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${clips.length}:normalize=0,apad[a]`;
args.push('-filter_complex', `${f};${mix}`, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', path.join(OUT, 'helm-video.mp4'));
execFileSync('ffmpeg', args, { stdio: 'inherit' });
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', path.join(OUT, 'helm-video.mp4'), '-vn', '-c:a', 'pcm_s24le', path.join(OUT, 'helm-narration.wav')], { stdio: 'inherit' });
fs.writeFileSync(path.join(OUT, 'chapters.json'), JSON.stringify({ marks, end }, null, 1));
console.log('wrote', path.join(OUT, 'helm-video.mp4'));
