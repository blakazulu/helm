/* The website's pictures and clips of Nova (site/media/nova): Nova's own page with sample data, the look of the installed app.
     node video/nova-capture/capture.mjs [name ...]     no name: all of them, one after the other
   Names: board narrow teams browser point ask ai usage auto icon share
     --stills   every picture, no clip      --clips   the clips only (teams browser point ask ai): no picture is touched, no font needed
     --dry      only say what would be made
     --no-build use the demo of the last run (it must be from the same page)
     --master   also a 1920 px wide copy of each clip, for a film (video/out/site/<name>-master.mp4)
   Needs ffmpeg on PATH and Playwright (npm install in e2e). It builds site/demo first, from this copy's page or from the
   checkout in NOVA_PAGE_ROOT. The share picture uses the site's Unbounded and Mona Sans (site/fonts, or the folder in NOVA_FONTS).
   Frames and other temporary files: video/out/site (git-ignored). */
import fs from 'node:fs';
import path from 'node:path';
import { PAGE_ROOT, REPO, OUT, TMP, buildDemo, chromium, encode, ff, film, js, openNova, pointer, serve, sleep, until, webp } from './lib.mjs';

const args = process.argv.slice(2), flag = (n) => args.includes('--' + n), names = args.filter((a) => !a.startsWith('--'));
/* every wide picture and clip has the same shape, 12:7, so a poster lies exactly on its clip */
const WIDE = { w: 1200, h: 700 }, CLIP = { w: 1440, h: 840, crf: 23 }, FILM_DSF = 1.6;
const NEBULA = 'DEMO_ROOT', q = JSON.stringify;
const done = (file, more = '') => { const size = fs.statSync(file).size; console.log(`${path.relative(REPO, file).replaceAll('\\', '/')}  ${(size / 1024).toFixed(0)} KB ${more}`); };

async function shot(page, name, { quality, ...options } = {}) {
  const png = path.join(TMP, name + '.png'), file = path.join(OUT, name + '.webp');
  await page.screenshot({ path: png, ...options });
  webp(png, file, quality);
  done(file);
}
const asked = `!!document.querySelector('.ck-tray.on button')`;

/* ---- scenes that are a clip and a picture: act(page, pointer, mark). mark(name) is where the picture is taken ---- */
const SCENES = {
  /* a permission question, one click, and Claude goes on */
  ask: {
    async set(page) {
      await js(page, `openAgent(${NEBULA},{x:12,y:12,w:640,h:board.clientHeight-110}),0`);
      await js(page, `__cap.codex(DEMO_TOP+'/orbit-api',{x:664,y:12,w:board.clientWidth-676,h:board.clientHeight-110},'Add a request id to every log line',['• Explored','  └ Read main.go','','• Edited main.go (+9 -2)'],'Running go test ./...').then(()=>1)`);
      await until(page, asked);
      await js(page, `bringToFront(tiles.find(t=>t.kind==='agent')),0`);
      await sleep(6500); /* Nova's notice about the question has gone */
    },
    async act(page, P, mark) {
      await mark('ask');
      await sleep(1100);
      await P.click(page.locator('.ck-tray.on button', { hasText: /^1?\s*Yes$/ }).first(), 1000);
      await sleep(350); await P.move(900, 600, 900);
      await until(page, `tiles.find(t=>t.kind==='agent').ag.st==='waiting'&&${asked}`);
      await sleep(2200);
    },
  },
  /* a team of agents: one builder asks, the other goes on, and the work of both is merged */
  teams: {
    async set(page) {
      await js(page, `__cap.team('Build a login page.',1150)`);
      await until(page, `!!TT&&TT.agents.some(a=>a.id==='r1'&&a.step==='reported')`);
      /* it stays here until the filming starts */
      await js(page, '__cap.held=true,0');
      await sleep(1300);
    },
    async act(page, P, mark) {
      await mark('teams');
      await sleep(1500);
      await P.click(page.locator('.tt-ask button', { hasText: 'Until the browser closes' }), 1100);
      await js(page, '__cap.go(),0');
      await P.move(610, 560, 1000);
      await until(page, `!TT||TT.st==='met'`, 30000);
      await sleep(3600);
      await mark('teams-done');
    },
  },
  /* Claude tries the page it built, in Nova's own browser */
  browser: {
    async set(page) {
      await js(page, `(__cap.plan=true,globalThis.__t=openAgent(${NEBULA},{x:12,y:12,w:board.clientWidth-24,h:board.clientHeight-110}),0)`);
      await sleep(500);
      await js(page, `(__cap.a.say(C(CLAUDE,'❯ ')+'Check that the new sign-in page works'),__cap.a.say(C(CLAUDE,'● ')+'I will sign in as the test user in Nova\\'s browser.'),__cap.a.work('Testing the sign-in page',['Open the page','Sign in as the test user','Check where it lands']),0)`);
      await js(page, `(globalThis.__open=__cap.use(__t,'open',{url:'http://localhost:5173'}),0)`);
      await until(page, `!!document.querySelector('.br-ask')`);
      await sleep(6500);
    },
    async act(page, P, mark) {
      await mark('browser-ask');
      await sleep(1000);
      await P.click(page.locator('.br-ask [data-bk=yes]'), 1000);
      P.move(560, 470, 1000);
      await js(page, '__open.then(()=>1)');
      await js(page, '__cap.a.tick(),0');
      await sleep(700);
      await js(page, `__cap.use(__t,'type',{n:1,text:'sam@example.com'}).then(()=>1)`);
      await sleep(450);
      await js(page, `__cap.use(__t,'type',{n:2,text:'correct-horse'}).then(()=>1)`);
      await sleep(700);
      await mark('browser');
      await js(page, `__cap.use(__t,'click',{n:3}).then(()=>1)`);
      await sleep(900);
      await js(page, '(__cap.a.tick(),0)');
      await sleep(900);
      await js(page, `(__cap.a.tick(),0)`);
      await sleep(700);
      await js(page, `(__cap.a.result(C(CLAUDE,'● ')+'Sign-in works: the test user lands on the projects page.'),0)`);
      await sleep(2400);
      await mark('browser-done');
    },
  },
  /* the user points at a button on the page and says what should change; the note goes to Claude, who starts */
  point: {
    async set(page) {
      await js(page, `(__cap.plan=true,globalThis.__t=openAgent(${NEBULA},{x:12,y:12,w:566,h:board.clientHeight-110}),0)`);
      await sleep(500);
      await js(page, `(__cap.a.say(C(CLAUDE,'❯ ')+'Show me the login page'),__cap.a.say(C(CLAUDE,'● ')+'It runs on localhost:5173.'),__cap.a.idle(),0)`);
      await js(page, `(brTo('http://localhost:5173'),0)`);
      await sleep(6500);
      /* Nova reads its screen, and shows that it waits for a prompt */
      await js(page, `(ckApply(__t,AGP.screen(ckLines(__t))),ckPaint(),0)`);
      await sleep(400);
    },
    async act(page, P, mark) {
      await sleep(700);
      await P.click(page.locator('.br-pt'), 900);
      await sleep(350);
      await P.click(page.locator('.br-demo .go'), 900);
      await page.locator('.br-note textarea').waitFor();
      await sleep(500);
      await page.keyboard.type('Make this button bigger', { delay: 55 });
      await sleep(600);
      await mark('point');
      await sleep(400);
      await P.click(page.locator('.br-note [data-n=go]'), 800);
      await sleep(500); await P.move(560, 470, 900);
      await sleep(4200);
      await mark('point-sent');
    },
  },
  /* a talk with Nova AI: a team is asked for, read back and approved, and it opens */
  ai: {
    crf: 29, /* her thousands of dots are costly, and forgiving */
    async set(page) {
      await js(page, `__cap.codex(DEMO_TOP+'/orbit-api',{x:12,y:12,w:500,h:board.clientHeight-110},'Add a request id to every log line',['• Explored','  └ Read main.go','','• Edited main.go (+9 -2)'],'Running go test ./...').then(()=>1)`);
      await js(page, `(SET.novaShow=SET.novaCaps=true,NOVA.cap.classList.remove('nocap'),NOVA.want=400,NOVA.x=board.clientWidth-300,NOVA.y=215,novaApply(),novaClampAll(true),0)`);
      await sleep(6500);
      await js(page, `novaCaption(''),0`);
      await sleep(600);
    },
    async act(page, P, mark) {
      await js(page, `__cap.talk([{s:'listening',d:3.2,w:'You',c:'Start a team with two builders in nebula-app: build a login page.'},{s:'thinking',d:1,c:''},
        {s:'speaking',d:3.4,w:'Nova AI',c:'The goal: build a login page. The project: nebula-app.'},{s:'speaking',d:3.8,w:'Nova AI',c:'Claude leads and builds, Codex reviews. Up to 2 builders. Say "I approve starting".'},
        {s:'listening',d:2,w:'You',c:'I approve starting.'},{s:'speaking',d:5,w:'Nova AI',c:'Started a team in nebula-app.'}]),0`);
      await until(page, 'NOVA.demo&&NOVA.demo.i===3');
      await sleep(2800);
      await mark('ai');
      await until(page, 'NOVA.demo&&NOVA.demo.i===5');
      await sleep(1900);
      /* she goes back to her place in the bar, and the team opens: its plan, then its two builders */
      await js(page, `(SET.novaShow=SET.novaCaps=false,novaApply(),novaHubSync(),NOVA.cap.classList.add('nocap'),NOVA.cap.style.display='none',0)`);
      await sleep(1100);
      await js(page, `(__cap.team('Build a login page.',1300,0),0)`);
      await until(page, `!!TT&&TT.agents.filter(a=>a.role==='builder'&&a.t).length===2`);
      await js(page, '__cap.held=true,0');
      await sleep(2600);
      await mark('ai-team');
    },
  },
};
async function scene(url, name) {
  const s = SCENES[name];
  if (!flag('clips')) {
    const n = await openNova(url, { ...WIDE, dsf: 2 });
    await s.set(n.page);
    await s.act(n.page, pointer(n.page), async (mark) => { await n.page.evaluate(() => window.__cur(-99, -99)); await shot(n.page, mark); });
    await n.close();
  }
  if (!flag('stills')) {
    const n = await openNova(url, { ...WIDE, dsf: FILM_DSF, film: true });
    await s.set(n.page);
    const marks = [], f = await film(n.page, name, (at) => s.act(n.page, pointer(n.page), async (m) => { marks.push(`${m} ${at().toFixed(1)} s`); }));
    await n.close();
    const file = path.join(OUT, name + '.mp4');
    encode(f, file, { ...CLIP, crf: s.crf ?? CLIP.crf });
    done(file, `${f.seconds.toFixed(1)} s, ${f.frames} frames; ${marks.join(', ')}`);
    if (flag('master')) encode(f, path.join(TMP, name + '-master.mp4'), { w: 1920, h: 1120, crf: 14 });
  }
}

/* ---- pictures only ---- */
async function board(url) {
  const n = await openNova(url, { w: 1440, h: 840, dsf: 5 / 3, side: true }), { page } = n;
  await js(page, `openAgent(${NEBULA},{x:576,y:12,w:board.clientWidth-588,h:board.clientHeight-100}),0`);
  await js(page, `__cap.codex(DEMO_TOP+'/orbit-api',{x:12,y:12,w:552,h:350},'Add a request id to every log line',['• Explored','  └ Read main.go','','• Edited main.go (+9 -2)'],'Running go test ./...').then(()=>1)`);
  await js(page, `createTerm({cwd:DEMO_TOP+'/pixel-notes',x:12,y:374,w:552,h:board.clientHeight-462,type:'git status'}),0`);
  await until(page, asked);
  await js(page, `bringToFront(tiles.find(t=>t.kind==='agent')),0`);
  await sleep(7500);
  await shot(page, 'board');
  await n.close();
}
/* for a phone: one window, and the question it asks */
async function narrow(url) {
  const n = await openNova(url, { w: 760, h: 950, dsf: 16 / 9.5 }), { page } = n;
  await js(page, `openAgent(${NEBULA},{x:10,y:10,w:board.clientWidth-20,h:board.clientHeight-100}),0`);
  await until(page, asked);
  await sleep(7500);
  await shot(page, 'board-narrow');
  await n.close();
}
/* a card on its own, with clear corners: a copy of it, alone on the page, and the glass has the board's dark behind it */
async function card(page, selector, name) {
  await js(page, `(()=>{const e=document.querySelector(${q(selector)}),c=e.cloneNode(true),s=document.createElement('style');c.id='cap-solo';c.style.left=c.style.top='20px';c.style.width=e.offsetWidth+'px';s.id='cap-css';
    s.textContent='html,html.tauri,html.tauri body{background:transparent!important}body>*:not(#cap-solo){display:none!important}#cap-solo{box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)!important;background:#23232f!important;backdrop-filter:none!important}';
    document.body.append(c);document.head.append(s);return 1})()`);
  await sleep(300);
  const png = path.join(TMP, name + '.png'), file = path.join(OUT, name + '.webp');
  await page.locator('#cap-solo').screenshot({ path: png, omitBackground: true });
  webp(png, file, 90);
  done(file);
  await js(page, `(document.getElementById('cap-solo').remove(),document.getElementById('cap-css').remove(),0)`);
}
async function usage(url) {
  const n = await openNova(url, { w: 1720, h: 700, dsf: 2.5 }), { page } = n;
  await js(page, `__cap.codex(DEMO_TOP+'/orbit-api',{x:board.clientWidth-752,y:12,w:740,h:520},'Add a request id to every log line',['• Explored','  └ Read main.go','','• Edited main.go (+9 -2)'],'Running go test ./...').then(()=>1)`);
  await sleep(2500);
  await js(page, `(ugOpen('codex'),0)`); await sleep(500);
  await shot(page, 'usage', { clip: { x: 1720 - 780, y: 0, width: 780, height: 455 } });
  await card(page, '.upcard', 'usage-codex');
  await js(page, `(ugOpen('claude'),0)`); await sleep(500);
  await card(page, '.upcard', 'usage-claude');
  await n.close();
}
async function auto(url) {
  const n = await openNova(url, { ...WIDE, dsf: 3 }), { page } = n;
  await js(page, `openAgent(${NEBULA},{x:12,y:12,w:640,h:board.clientHeight-110}),0`);
  await until(page, asked);
  await js(page, `(()=>{const t=tiles[0];wkSet(t,{...t.wk,auto:{...t.wk.auto,models:['haiku','sonnet','opus'],efforts:{haiku:'low',sonnet:'medium',opus:'high',fable:'high'}}});amOpen(t);return 1})()`);
  await sleep(700);
  await card(page, '.am-p', 'auto');
  await n.close();
}
function icon() {
  const file = path.join(OUT, 'icon.png');
  ff('-i', path.join(PAGE_ROOT, 'src-tauri', 'icons', 'icon.png'), '-compression_level', '100', file);
  done(file);
}
/* the picture a shared link shows */
async function share(url) {
  const dir = process.env.NOVA_FONTS || path.join(REPO, 'site', 'fonts'), files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  for (const name of ['unbounded', 'mona']) {
    const file = files.find((f) => f.toLowerCase().includes(name) && f.endsWith('.woff2'));
    if (!file) throw new Error(`share needs ${name}*.woff2 in site/fonts, or in the folder named in NOVA_FONTS`);
    fs.copyFileSync(path.join(dir, file), path.join(TMP, `share-${name}.woff2`));
  }
  fs.copyFileSync(new URL('./share.html', import.meta.url), path.join(TMP, 'share.html'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.goto(url + '/video/out/site/share.html');
    await page.waitForFunction(() => document.fonts.check('620 40px Unbounded') && document.fonts.check('400 25px Mona') && [...document.images].every((i) => i.complete && i.naturalWidth) && window.drawn);
    await page.screenshot({ path: path.join(OUT, 'share.png') });
  } finally { await browser.close(); }
  done(path.join(OUT, 'share.png'));
}

const ALL = { board, narrow, ...Object.fromEntries(Object.keys(SCENES).map((k) => [k, (url) => scene(url, k)])), usage, auto, icon, share };
const wrong = names.filter((n) => !ALL[n]);
if (wrong.length) throw new Error('no such name: ' + wrong.join(', '));
if (flag('clips') && flag('stills')) throw new Error('--clips and --stills: pick one, or none for both');
const still = flag('clips') ? names.filter((n) => !SCENES[n]) : [];
if (still.length) throw new Error('no clip of: ' + still.join(', '));
const jobs = Object.keys(ALL).filter((n) => (names.length ? names.includes(n) : !flag('clips') || SCENES[n]));
if (flag('dry')) { console.log(jobs.map((n) => n + (!SCENES[n] || flag('stills') ? ' (pictures)' : flag('clips') ? ' (clip)' : ' (clip and pictures)')).join('\n')); process.exit(0); }
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });
/* which page the demo was built from is kept next to the frames: --no-build never films another version by mistake */
const stamp = path.join(TMP, 'demo.json'), html = path.join(REPO, 'site', 'demo', 'index.html');
const from = () => JSON.stringify({ page: PAGE_ROOT, version: JSON.parse(fs.readFileSync(path.join(PAGE_ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')).version, built: fs.existsSync(html) ? fs.statSync(html).mtimeMs : 0 });
if (!flag('no-build')) { await buildDemo(); fs.writeFileSync(stamp, from()); }
else if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== from()) throw new Error('site/demo was not built from ' + PAGE_ROOT + ': run once without --no-build');
console.log('Nova ' + JSON.parse(fs.readFileSync(stamp, 'utf8')).version);
const server = await serve();
try {
  for (const name of jobs) await ALL[name](server.url);
} finally { server.close(); }
