/* Records the Helm video's screen footage from the demo page (demo data only) and puts it together with the narration.

   node video/record.mjs            record all scenes, then build video/out/helm-video.mp4
   node video/record.mjs --shots    also save a still at the end of each scene (video/out/shots)

   The scenes, their on-screen captions and timings are in video/script.json (slot = seconds).
   Needs _preview.html (tools/preview.ps1), e2e's node_modules (Playwright) and ffmpeg on PATH.
   Narration: video/narrate.mjs writes one WAV per scene (01-*.wav ... 11-*.wav) into HELM_NARRATION. */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { HERE, serve, open, startCapture, js, sleep, pointer, keycap } from './lib.mjs';

const OUT = path.join(HERE, 'out');
const SHORT = process.argv.includes('--short');   /* the 1-minute explainer: video/script-60.json, helm-video-60.mp4 */
const TAG = SHORT ? 'helm-video-60' : 'helm-video';
const NARRATION = process.env.HELM_NARRATION ?? `C:/Code/Tools/Voice Studio/output/${TAG}`;
const SHOTS = process.argv.includes('--shots');
fs.mkdirSync(OUT, { recursive: true });

const SCENES = JSON.parse(fs.readFileSync(path.join(HERE, SHORT ? 'script-60.json' : 'script.json'), 'utf8')).scenes;
const SLOTS = SCENES.map((s) => s.slot);

const s = await serve();
const { browser, page, errors } = await open(s.url);
const P = pointer(page);
const kc = (k, ms) => keycap(page, k, ms);
const at = (sel) => page.locator(sel);
const row = (name) => page.locator('#tree .row', { hasText: name }).first();
/* on-screen text (captions); --no-captions records the picture without it */
const CAPTIONS = !process.argv.includes('--no-captions');
const cap = (text) => (CAPTIONS ? page.evaluate((t) => window.__cap?.(t), text ?? '') : Promise.resolve());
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

/* ---------- ready: the demo's projects are found; the intro card covers the page before the first frame ---------- */
await poll(`REPOS.size===3&&tiles.length>=2`);
await card(SHORT ? `<div class="vl" data-a>${SCENES[0].card[0]}</div><div class="vs" data-b>${SCENES[0].card[1]}</div>`
  : `<div class="vl vbig" data-a>IDEs are dead.</div><div class="vs" data-b>Now it's time for something new.</div>`);
await js(page, `window.__hideCur(true)`);
await sleep(600);

const cap0 = await startCapture(page, path.join(OUT, 'frames'));
const marks = [];
const T0 = Date.now();
let next = T0;
const shot = async (i) => { if (SHOTS) await page.screenshot({ path: path.join(OUT, 'shots', `s${i + 1}.png`) }); };
if (SHOTS) fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });

const chapters = [
  /* 1. intro: two lines on the card */
  async () => {
    await sleep(250); await reveal('[data-a]');
    await sleep(1500); await reveal('[data-b]');
    await sleep(2600);
  },
  /* 2. meet Helm: the logo, then the board fills; each window opens linked to the one before it, so the lines draw in */
  async () => {
    const icon = await js(page, 'drawIcon()');
    await card(`<img class="vlogo" src="${icon}"><div class="vl vbig" data-a>Helm</div>`);
    await sleep(120); await reveal('.vlogo'); await sleep(300); await reveal('[data-a]');
    await js(page, `tiles.slice().forEach(t=>closeTile(t))`);
    await sleep(900);
    await cardOff(); await sleep(900); await cardGone();
    await js(page, `window.__hideCur(false)`);
    await cap(SCENES[1].caption);
    /* placed with gaps between them, so each link line shows while it draws in from the window it came from */
    /* a window links to its project's home terminal (the first terminal opened in that project), so each project's home opens first */
    await js(page, `createTerm({cwd:dfull('nebula-app'),x:830,y:90,w:560,h:300,type:'git status'})`); await sleep(1300);
    await js(page, `openAgent(DEMO_ROOT+'/styles',{x:90,y:90,w:600,h:400})`); await sleep(1300);
    await js(page, `createTerm({cwd:dfull('orbit-api'),x:830,y:470,w:560,h:300,type:'git status'})`); await sleep(1300);
    await js(page, `openAgent(DEMO_ROOT+'/scripts',{x:90,y:540,w:600,h:400})`); await sleep(1300);
    await js(page, `svRun(dfull('pixel-notes'),'npm run dev')`); await sleep(1300);
  },
  /* 3. right-click the board, pick the shell: the window opens where the click was, linked to the board's front window */
  async () => {
    await cap(SCENES[2].caption);
    await P.move(1380, 780, 800); await sleep(250);
    await js(page, `board.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:1380,clientY:780}))`);
    await sleep(900);
    const pick = at('.menu .mi', { hasText: 'PowerShell 7' }).first();
    if (await pick.count()) {
      await P.hover(pick, { ms: 700 }); await sleep(700);
      await P.click(pick, { ms: 400 });
    }
    await sleep(2600);
  },
  /* 4. drag a folder from the sidebar onto Claude: Claude starts in that folder */
  async () => {
    await cap(SCENES[3].caption);
    const r = row('orbit-api');
    await r.scrollIntoViewIfNeeded();
    await P.to(r, { ms: 800 }); await sleep(250);
    await P.to(at('#claude-drop'), { ms: 1100 }); await sleep(200);
    await js(page, `(()=>{window.__vdt=new DataTransfer();__vdt.setData('application/x-canvas-path',dfull('orbit-api'));__vdt.setData('application/x-canvas-dir','1');
      const el=document.getElementById('claude-drop');for(const t of ['dragenter','dragover'])el.dispatchEvent(new DragEvent(t,{dataTransfer:__vdt,bubbles:true,cancelable:true}));return true;})()`);
    await sleep(700);
    await js(page, `document.getElementById('claude-drop').dispatchEvent(new DragEvent('drop',{dataTransfer:__vdt,bubbles:true,cancelable:true}))`);
    await sleep(2600);
  },
  /* 5. the cockpit: Needs you, Ctrl+J, one-click answers, the hover card, the panel */
  async () => {
    await cap(SCENES[4].caption);
    await poll(`tiles.filter(t=>t.kind==='agent'&&t.ag?.st==='waiting').length>=3`, (v) => v, 20000).catch(() => {});
    await P.hover(at('#ck-need'), { ms: 800 });
    await sleep(800);
    for (let i = 0; i < 2; i++) {
      await kc('Ctrl + J'); await page.keyboard.press('Control+KeyJ'); await sleep(700);
      await markFront();
      await P.click(at('[data-vfront] .ck-tray.on .ck-opt').first(), { ms: 700 });
      await sleep(900);
    }
    const amber = at('#strip .items button.waiting').first();
    if (await amber.count()) { await P.hover(amber, { ms: 700 }); await sleep(1500); }
    await kc('Ctrl + .'); await page.keyboard.press('Control+Period'); await sleep(1600);
    await P.click(at('#ck-panel [data-ck=tab][data-v=run]'), { ms: 600 }); await sleep(1200);
    await kc('Ctrl + .'); await page.keyboard.press('Control+Period');
    await js(page, `tiles.filter(t=>t.kind==='agent'&&t.ag?.st==='waiting').forEach(t=>t.el.querySelector('.ck-tray.on .ck-opt')?.click())`);
  },
  /* 6. the mockup chooser: three mockups, pick one, send it back to the agent */
  async () => {
    await cap(SCENES[5].caption);
    await answerAll();
    await js(page, `tiles.filter(t=>!t.mz).forEach((t,i)=>setTimeout(()=>minimize(t),i*90))`);
    await sleep(700);
    await poll(`svState().servers.find(s=>s.st==='running')?.port`);
    await js(page, `openAgent(dfull('pixel-notes'),{cmd:'claude'})`); await sleep(400);
    await js(page, `window.__vidMock()`);
    await js(page, `svPreview(svState().servers.find(s=>s.st==='running'))`); await sleep(400);
    await js(page, `arrange('cols')`);
    await sleep(1100);
    const win = page.locator('section.tile.k-preview');
    await P.click(win.locator('[data-wvt=mockups]'), { ms: 700 }); await sleep(1000);
    for (const v of ['v1-classic', 'v3-floating', 'v2-compact']) { await P.click(win.locator('.sv-mk', { hasText: v }), { ms: 550 }); await sleep(900); }
    await P.click(win.locator('.sv-mk', { hasText: 'v2-compact' }), { ms: 300 }); await sleep(600);
    await P.click(win.locator('[data-wv=send]'), { ms: 600 });
    await sleep(900);
    await js(page, `tiles.find(t=>t.kind==='agent'&&/pixel-notes$/.test(t.cwd))?.sess.write('\\r')`);
    await sleep(1600);
  },
  /* 7. review and ship */
  async () => {
    await cap(SCENES[6].caption);
    await P.hover(row('nebula-app'), { ms: 700 }); await sleep(1500);
    await P.to(at('#gpop .g-row').first(), { ms: 500 }).catch(() => {});
    await js(page, `hideGit?.();openPeek(dfull(NP+'src/routes/auth.ts'),{tab:'Diff'})`);
    await sleep(2600);
    await page.keyboard.press('Escape'); await sleep(400);
    await P.click(at('[data-ck=open-ship]'), { ms: 700 }); await sleep(800);
    const sheet = at('.prefs.ck-ship');
    await P.click(sheet.locator('.pf-it', { hasText: 'nebula-app' }), { ms: 500 }); await sleep(500);
    await P.click(sheet.locator('[data-sh-msg]'), { ms: 400 });
    await sheet.locator('[data-sh-msg]').pressSequentially('feat: rate limit the login route', { delay: 18 });
    await sleep(150);
    await P.click(sheet.locator('[data-sh=ship]'), { ms: 500 });
    await poll(`document.querySelectorAll('.prefs.ck-ship .ck-zz').length>=2`, (v) => v, 20000).catch(() => {});
    await sleep(1200);
    await page.keyboard.press('Escape');
  },
  /* 8. dev servers, the phone frame, reload on save, the QR */
  async () => {
    await cap(SCENES[7].caption);
    const r = row('pixel-notes');
    await r.scrollIntoViewIfNeeded();
    await P.hover(r.locator('.sv-pill'), { ms: 800 }); await sleep(1300);
    const c = at('#svcard.on');
    await P.click(c.locator('[data-sv=qr]'), { ms: 600 }); await sleep(1300);
    /* the dev server only listens on this PC until it is restarted with --host: the QR needs that */
    const host = c.locator('[data-sv=host]');
    if (await host.count()) {
      await P.click(host, { ms: 500 }).catch(() => host.evaluate((b) => b.click()).catch(() => {}));
      await poll(`svState().servers[0]?.local===false`).catch(() => {});
      await sleep(900);
    }
    await P.move(1300, 160, 500); await sleep(300);
    await js(page, `(()=>{const t=svPreviews()[0];if(t){if(t.pv.mock)t.el.querySelector('[data-wv=pick]')?.click();jump(t);}return !!t;})()`);
    const sv = page.locator('.menu .mi', { hasText: ':5173' });
    await sleep(300);
    if (await sv.count()) await sv.click();
    const win = page.locator('section.tile.k-preview');
    await sleep(400);
    await P.click(win.locator('[data-wvd=phone]'), { ms: 600 }); await sleep(1100);
    await P.click(win.locator('[data-wv=rot]'), { ms: 450 }); await sleep(1100);
    await P.click(win.locator('[data-wv=rot]'), { ms: 300 }); await sleep(400);
    if ((await win.locator('[data-wv=live]').getAttribute('aria-pressed')) !== 'true') await P.click(win.locator('[data-wv=live]'), { ms: 450 });
    await sleep(1300);
    await js(page, `openPeek(dfull('pixel-notes/src/App.tsx'),{tab:'Edit'})`);
    const ta = at('.peek textarea');
    await ta.waitFor();
    await sleep(400);
    await js(page, `(()=>{const t=document.querySelector('.peek textarea');t.focus();const i=t.value.indexOf('Pixel Notes');if(i>=0)t.setSelectionRange(i,i+11);return true;})()`);
    await page.keyboard.insertText('Pixel Notes 2.0');
    await sleep(400);
    await ta.press('Control+s'); await sleep(300);
    await page.keyboard.press('Escape'); await sleep(1500);
    await P.click(win.locator('[data-wvt=phone]'), { ms: 600 }); await sleep(2200);
  },
  /* 9. the Control center */
  async () => {
    await cap(SCENES[8].caption);
    await answerAll();
    await js(page, `tiles.filter(t=>!t.mz).forEach((t,i)=>setTimeout(()=>minimize(t),i*90))`);
    await P.click(at('#ms'), { ms: 800 }); await sleep(2000);
    const drop = at('.mdrop');
    const py = drop.locator('.pr', { hasText: 'python.exe' }).locator('.kill');
    if (await py.count()) {
      await P.click(py, { ms: 600 }); await sleep(1000);
      await P.click(at('.dlg.top').getByRole('button', { name: 'End process' }), { ms: 500 }); await sleep(1000);
    }
    await P.click(drop.getByRole('button', { name: 'Open Control center' }), { ms: 600 }); await sleep(900);
    const cc = at('.ccs');
    await P.click(cc.locator('.pf-it[data-sec=android]'), { ms: 600 }); await sleep(2800);
    await P.click(cc.locator('.pf-it[data-sec=jobs]'), { ms: 600 }); await sleep(1800);
    await P.click(cc.locator('.pf-it[data-sec=watches]'), { ms: 600 }); await sleep(1800);
    await P.click(cc.locator('.pf-head [data-mx=dock]'), { ms: 600 }); await sleep(900);
    await ccClosed();
    await js(page, `wtTile(WT.list.find(w=>w.name==='Netlify deploy'),{x:Math.round(board.clientWidth*.62),y:Math.round(board.clientHeight*.16)})`); await sleep(800);
    const tile = at('.tile.k-watch', { hasText: 'Netlify deploy' });
    await P.click(tile.locator('[data-mx=wt-check]'), { ms: 600 }); await sleep(1300);
    await P.click(tile.locator('[data-mx=wt-check]'), { ms: 300 }); await sleep(1600);
  },
  /* 10. find, resume, open anything */
  async () => {
    await cap(SCENES[9].caption);
    await ccClosed();
    await P.move(760, 420, 500);
    await js(page, `document.activeElement?.blur?.();true`);
    await kc('Shift  Shift'); await page.keyboard.press('Shift'); await sleep(90); await page.keyboard.press('Shift'); await sleep(450);
    if (!(await at('.spot.on').count())) await js(page, `spOpen('names')`);
    await at('.spot .sp-in').pressSequentially('hdr', { delay: 90 }); await sleep(800);
    await page.keyboard.press('Enter'); await sleep(1000);
    await page.keyboard.press('Escape'); await sleep(200);
    await P.click(at('#claude-drop'), { ms: 600 }); await sleep(800);
    const sess = at('.cp-row[data-k=s]').first();
    if (await sess.count()) await P.click(sess, { ms: 450 });
    await sleep(900);
    const docs = row('docs');
    await docs.scrollIntoViewIfNeeded();
    await P.click(docs, { ms: 700 }); await sleep(300);
    for (const f of ['customers.csv', 'Q3-report.pdf', 'hero-dusk.webp', 'title-card.webm', 'narration.wav', 'landing.html']) {
      const r = row(f);
      await r.scrollIntoViewIfNeeded();
      await P.click(r, { ms: 350 });
      await sleep(300);
      if (/\.(webm|wav)$/.test(f)) await js(page, `document.querySelector('.peek video,.peek audio')?.play?.()`).catch(() => {});
      await sleep(f === 'title-card.webm' ? 1500 : 1100);
    }
    await sleep(300);
    await page.keyboard.press('Escape');
  },
  /* 11. close: the line, the logo */
  async () => {
    await answerAll();
    await js(page, `closePeek(true)`).catch(() => {});
    await js(page, `tiles.filter(t=>t.mz).forEach((t,i)=>setTimeout(()=>jump(t,true),i*60))`);
    await sleep(700);
    await js(page, `arrange('grid')`);
    await P.move(1500, 830, 900);
    await sleep(500);
    const icon = await js(page, 'drawIcon()');
    await js(page, `window.__hideCur(true)`);
    await card(`<div class="vl" data-a>VS Code is where you write code.</div><div class="vl" data-b>Helm is where you run the people who write it for you.</div>`);
    await sleep(150); await reveal('[data-a]'); await sleep(1700); await reveal('[data-b]'); await sleep(2000);
    await card(`<img class="vlogo" src="${icon}"><div class="vl vbig" data-a>Helm</div><div class="vs" data-b>Mission control for your agents.</div>`);
    await sleep(120); await reveal('.vlogo'); await sleep(300); await reveal('[data-a]'); await sleep(700); await reveal('[data-b]'); await sleep(1600);
  },
];

/* The 1-minute cut: the same demo with shorter beats (slots in script-60.json). */
const shortChapters = [
  /* 1. hook */
  async () => {
    await sleep(250); await reveal('[data-a]');
    await sleep(1500); await reveal('[data-b]');
    await sleep(2000);
  },
  /* 2. what it is: the board fills, each window linked to the one it came from */
  async () => {
    await js(page, `tiles.slice().forEach(t=>closeTile(t))`);
    await sleep(300);
    await cardOff(); await sleep(700); await cardGone();
    await js(page, `window.__hideCur(false)`);
    await cap(SCENES[1].caption);
    await js(page, `createTerm({cwd:dfull('nebula-app'),x:830,y:90,w:560,h:300,type:'git status'})`); await sleep(1000);
    await js(page, `openAgent(DEMO_ROOT+'/styles',{x:90,y:90,w:600,h:400})`); await sleep(1000);
    await js(page, `createTerm({cwd:dfull('orbit-api'),x:830,y:470,w:560,h:300,type:'git status'})`); await sleep(1000);
    await js(page, `openAgent(DEMO_ROOT+'/scripts',{x:90,y:540,w:600,h:400})`); await sleep(1000);
    await js(page, `svRun(dfull('pixel-notes'),'npm run dev')`); await sleep(500);
    await js(page, `tiles.filter(t=>t.kind==='term'&&/pixel-notes$/.test(t.cwd||'')).forEach(t=>minimize(t))`); await sleep(400);
  },
  /* 3. the cockpit: Needs you, Ctrl+J, one click */
  async () => {
    await cap(SCENES[2].caption);
    await poll(`tiles.filter(t=>t.kind==='agent'&&t.ag?.st==='waiting').length>=2`, (v) => v, 8000).catch(() => {});
    await P.hover(at('#ck-need'), { ms: 700 });
    await sleep(400);
    for (let i = 0; i < 2; i++) {
      await kc('Ctrl + J', 900); await page.keyboard.press('Control+KeyJ'); await sleep(600);
      await markFront();
      await P.click(at('[data-vfront] .ck-tray.on .ck-opt').first(), { ms: 600 });
      await sleep(600);
    }
  },
  /* 4. review: the diff, then the mockup chooser */
  async () => {
    await cap(SCENES[3].caption);
    await answerAll();
    await js(page, `openPeek(dfull(NP+'styles/theme.css'),{tab:'Diff'})`);
    await sleep(1800);
    await page.keyboard.press('Escape'); await sleep(200);
    await js(page, `tiles.filter(t=>!t.mz).forEach((t,i)=>setTimeout(()=>minimize(t),i*60))`);
    await sleep(400);
    await poll(`svState().servers.find(s=>s.st==='running')?.port`);
    await js(page, `openAgent(dfull('pixel-notes'),{cmd:'claude'})`); await sleep(300);
    await js(page, `window.__vidMock()`);
    await js(page, `svPreview(svState().servers.find(s=>s.st==='running'))`); await sleep(300);
    await js(page, `arrange('cols')`);
    await sleep(900);
    const win = page.locator('section.tile.k-preview');
    await P.click(win.locator('[data-wvt=mockups]'), { ms: 600 }); await sleep(800);
    for (const v of ['v3-floating', 'v2-compact']) { await P.click(win.locator('.sv-mk', { hasText: v }), { ms: 450 }); await sleep(650); }
    await P.click(win.locator('[data-wv=send]'), { ms: 500 });
    await sleep(600);
    await js(page, `tiles.find(t=>t.kind==='agent'&&/pixel-notes$/.test(t.cwd))?.sess.write('\\r')`);
    await sleep(900);
  },
  /* 5. phone preview, then ship */
  async () => {
    await cap(SCENES[4].caption);
    const win = page.locator('section.tile.k-preview');
    /* the size buttons work on the running site, not on a mockup: switch the window to the dev server first */
    await js(page, `(()=>{const t=svPreviews()[0];if(t&&t.pv.mock)t.el.querySelector('[data-wv=pick]')?.click();return true;})()`);
    const sv = page.locator('.menu .mi', { hasText: ':5173' });
    await sleep(300);
    if (await sv.count()) await sv.click();
    await sleep(400);
    await P.click(win.locator('[data-wvd=phone]'), { ms: 500 }); await sleep(900);
    await P.click(win.locator('[data-wv=rot]'), { ms: 400 }); await sleep(800);
    await P.click(at('[data-ck=open-ship]'), { ms: 500 }); await sleep(500);
    const sheet = at('.prefs.ck-ship');
    await P.click(sheet.locator('.pf-it', { hasText: 'nebula-app' }), { ms: 450 }); await sleep(400);
    await P.click(sheet.locator('[data-sh-msg]'), { ms: 350 });
    await sheet.locator('[data-sh-msg]').pressSequentially('feat: rate limit the login route', { delay: 10 });
    await sleep(100);
    await P.click(sheet.locator('[data-sh=ship]'), { ms: 450 });
    await poll(`document.querySelectorAll('.prefs.ck-ship .ck-zz').length>=2`, (v) => v, 2500).catch(() => {});
    await sleep(300);
    await page.keyboard.press('Escape');
  },
  /* 6. find anything, open anything */
  async () => {
    await cap(SCENES[5].caption);
    await P.move(760, 420, 400);
    await js(page, `document.activeElement?.blur?.();true`);
    await page.keyboard.press('Shift'); await sleep(90); await page.keyboard.press('Shift'); await sleep(400);
    if (!(await at('.spot.on').count())) await js(page, `spOpen('names')`);
    await at('.spot .sp-in').pressSequentially('hdr', { delay: 60 }); await sleep(450);
    await page.keyboard.press('Enter'); await sleep(700);
    await page.keyboard.press('Escape'); await sleep(150);
    const docs = row('docs');
    await docs.scrollIntoViewIfNeeded();
    await P.click(docs, { ms: 400 }); await sleep(150);
    for (const f of ['hero-dusk.webp', 'customers.csv']) {
      const r = row(f);
      await r.scrollIntoViewIfNeeded();
      await P.click(r, { ms: 300 });
      await sleep(800);
    }
    await page.keyboard.press('Escape');
  },
  /* 7. close */
  async () => {
    await answerAll();
    await js(page, `closePeek(true)`).catch(() => {});
    await js(page, `tiles.filter(t=>t.mz).forEach((t,i)=>setTimeout(()=>jump(t,true),i*50))`);
    await sleep(500);
    await js(page, `arrange('grid')`);
    await P.move(1500, 830, 600);
    await sleep(300);
    const icon = await js(page, 'drawIcon()');
    await js(page, `window.__hideCur(true)`);
    await card(`<div class="vl" data-a>VS Code is where you write code.</div><div class="vl" data-b>Helm is where you run the people who write it for you.</div>`);
    await sleep(100); await reveal('[data-a]'); await sleep(1300); await reveal('[data-b]'); await sleep(1500);
    await card(`<img class="vlogo" src="${icon}"><div class="vl vbig" data-a>Helm</div><div class="vs" data-b>Mission control for your agents.</div>`);
    await sleep(100); await reveal('.vlogo'); await sleep(250); await reveal('[data-a]'); await sleep(500); await reveal('[data-b]'); await sleep(900);
  },
];

const RUN = SHORT ? shortChapters : chapters;
if (RUN.length !== SCENES.length) throw new Error(`the script has ${SCENES.length} scenes, the recorder ${RUN.length}`);
for (let i = 0; i < RUN.length; i++) {
  marks.push((Date.now() - T0) / 1000);
  next += SLOTS[i] * 1000;
  try { await RUN[i](); } catch (e) { console.log(`scene ${i + 1} failed: ${e.message.split('\n')[0]}`); }
  await cap('');
  await shot(i);
  const over = Date.now() - next; if (SHORT) console.log(`scene ${i + 1}: took ${((Date.now() - (T0 + marks[i] * 1000)) / 1000).toFixed(1)} s of ${SLOTS[i]}`);
  if (over > 0) { console.log(`scene ${i + 1} ran ${(over / 1000).toFixed(1)} s over its slot`); next = Date.now(); }
  else await sleep(-over);
}
const end = (Date.now() - T0) / 1000;
const frames = await cap0.stop();
console.log(`recorded ${frames.length} frames, ${end.toFixed(1)} s; scenes start at ${marks.map((m) => m.toFixed(1)).join(', ')}`);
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
const silent = path.join(OUT, `${TAG}-silent.mp4`);
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(fdir, 'list.txt'),
  '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-movflags', '+faststart', silent], { stdio: 'inherit' });

/* ---------- narration at each scene's real start ---------- */
const clips = fs.readdirSync(NARRATION).filter((f) => /^\d\d-.*\.wav$/.test(f)).sort();
if (clips.length !== SCENES.length) throw new Error(`${clips.length} narration clips in ${NARRATION}, ${SCENES.length} scenes`);
const args = ['-loglevel', 'error', '-y', '-i', silent];
clips.forEach((c) => args.push('-i', path.join(NARRATION, c)));
const lead = 0.4;
const f = clips.map((_, i) => { const ms = Math.round((marks[i] + lead) * 1000); return `[${i + 1}]adelay=${ms}|${ms}[a${i}]`; }).join(';');
// the ending: hold the last frame HOLD s more, then picture and sound fade out together over FADE s
const HOLD = 1.5, FADE = 1.2, total = end + HOLD;
const mix = clips.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${clips.length}:normalize=0,apad,atrim=0:${total.toFixed(3)},afade=t=out:st=${(total - FADE).toFixed(3)}:d=${FADE}[a]`;
const vid = `[0:v]tpad=stop_mode=clone:stop_duration=${HOLD},fade=t=out:st=${(total - FADE).toFixed(3)}:d=${FADE}[v]`;
args.push('-filter_complex', `${f};${mix};${vid}`, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '192k', '-t', total.toFixed(3), path.join(OUT, `${TAG}.mp4`));
execFileSync('ffmpeg', args, { stdio: 'inherit' });
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', path.join(OUT, `${TAG}.mp4`), '-vn', '-c:a', 'pcm_s24le', path.join(OUT, `${TAG}-narration.wav`)], { stdio: 'inherit' });
fs.writeFileSync(path.join(OUT, `${TAG}-chapters.json`), JSON.stringify({ marks, end }, null, 1));
console.log('wrote', path.join(OUT, `${TAG}.mp4`));
