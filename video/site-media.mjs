// Captures the website's clips and stills (site/media/) from the demo: sample data only, nothing from this PC.
//   node tools/build-site.mjs; node video/site-media.mjs [name ...]
// Names: agents servers drift hero mockups share icon. No name: all of them. Needs ffmpeg and ffprobe on PATH.
// Terminals are drawn without xterm's WebGL addon: in a headless browser at 1.5x or 2x it drew the text too big.
// Clips are filmed at 1.5x and cropped to the part that matters, so the text can be read on a phone.
// These are the pictures of the site before the Nova redesign (2026-12-28). The site's pictures and clips now come from
// video/nova-capture/capture.mjs, into site/media/nova/; nothing here writes there.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, chromium, js, pointer, serve, sleep, startCapture } from './lib.mjs';

const OUT = path.join(REPO, 'site', 'media');
const TMP = path.join(REPO, 'video', 'out', 'site');
const CLIP = { w: 780, h: 584, dsf: 1.5, max: 1.5 * 1024 * 1024 };
const only = process.argv.slice(2);
const want = (n) => !only.length || only.includes(n);
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
const server = await serve();
const browser = await chromium.launch({ args: ['--hide-scrollbars'] });
/* for clips: screencast frames ignore an emulated scale, so this browser really runs at 1.5x */
const VIEW = { width: 1040, height: 720, cursor: true }; /* startCapture's frames are at most 1920 x 1080 */
const filming = await chromium.launch({ args: ['--hide-scrollbars', `--force-device-scale-factor=${CLIP.dsf}`, `--window-size=${VIEW.width},${VIEW.height}`] });
const errors = [];

/** A page with no WebGL terminals, no banner, and (for clips) a drawn pointer. */
async function newPage({ width, height, dsf, url = '/site/demo/index.html', cursor = false }) {
  const context = await (cursor ? filming.newContext({ viewport: null, colorScheme: 'dark' })
    : browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, colorScheme: 'dark' }));
  await context.addInitScript(() => Object.defineProperty(window, 'WebglAddon', { get: () => undefined, set() {}, configurable: true }));
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.url + url);
  if (url.endsWith('/demo/index.html')) {
    await page.addStyleTag({ content: '.banner{display:none!important}#site-cur{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px)}.site-ring{position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid #fff;z-index:2147483646;pointer-events:none;animation:siteRing .45s ease-out forwards}@keyframes siteRing{from{transform:scale(.3);opacity:1}to{transform:scale(1.25);opacity:0}}' });
    await page.waitForFunction(() => document.documentElement.dataset.novaScene, null, { timeout: 20000 });
  }
  if (cursor) {
    await page.evaluate(() => {
      const c = document.createElement('div');
      c.id = 'site-cur';
      c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 9-6.5 1.6L8.5 19z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';
      document.body.append(c);
      window.__cur = (x, y) => { c.style.transform = `translate(${x - 3}px,${y - 2}px)`; };
      window.__ring = (x, y) => {
        const r = document.createElement('div');
        r.className = 'site-ring'; r.style.left = x + 'px'; r.style.top = y + 'px';
        document.body.append(r); setTimeout(() => r.remove(), 600);
      };
    });
  }
  return page;
}

async function poll(page, expr, ms = 15000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (await js(page, expr)) return;
  throw new Error('waited too long for ' + expr);
}

/** Closes every window, and folds the sidebar so the board has the room. */
async function clear(page) {
  await js(page, 'tiles.slice().forEach(t=>closeTile(t));setCollapsed(true)');
  await poll(page, 'tiles.length===0');
  await sleep(900);
}

const webp = (png, name, filter = null) =>
  ff('-i', png, ...(filter ? ['-vf', filter] : []), '-c:v', 'libwebp', '-quality', '84', path.join(OUT, name));

/** Films `act` and crops to `crop` (CSS px, 4:3). The poster is the frame `posterAt` seconds in. */
async function film(name, page, crop, act, { posterAt }) {
  const dir = path.join(TMP, name);
  const cap = await startCapture(page, dir);
  const started = Date.now() / 1000;
  await act();
  const ended = Date.now() / 1000;
  const frames = (await cap.stop()).filter((f) => f.t <= ended);
  if (frames.length < 10) throw new Error(`${name}: only ${frames.length} frames`);
  /* each frame stays until the next one, and the last one until the end of the action */
  const list = frames.map((f, i) => `file '${f.name}'\nduration ${Math.max(0.001, (frames[i + 1]?.t ?? ended) - f.t).toFixed(4)}`);
  list.push(`file '${frames.at(-1).name}'`);
  fs.writeFileSync(path.join(dir, 'list.txt'), list.join('\n'));
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width', '-of', 'csv=p=0', path.join(dir, frames[0].name)], { encoding: 'utf8' });
  const k = parseInt(probe, 10) / (await page.evaluate(() => innerWidth));
  if (k < CLIP.dsf) throw new Error(`${name}: frames are only ${k}x`);
  const px = (n) => Math.round(n * k);
  const out = path.join(OUT, name + '.mp4');
  ff('-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'),
    '-vf', `crop=${px(crop.w)}:${px(crop.h)}:${px(crop.x)}:${px(crop.y)},scale=${CLIP.w}:${CLIP.h}:flags=lanczos:in_range=full:out_range=tv,fps=30,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-color_range', 'tv', '-an', '-movflags', '+faststart', '-t', '10', out);
  const size = fs.statSync(out).size;
  if (size > CLIP.max) throw new Error(`${name}: ${size} bytes is over the limit`);
  ff('-ss', String(posterAt), '-i', out, '-frames:v', '1', path.join(dir, 'poster.png'));
  webp(path.join(dir, 'poster.png'), name + '.webp');
  console.log(`${name}: ${(ended - started).toFixed(1)} s of action, ${frames.length} frames at ${k}x, ${size} bytes`);
}

const boardBox = (page) => js(page, '(()=>{const b=board.getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height}})()');

/* Claude works, asks, gets one click, and goes on. */
async function agents() {
  const page = await newPage(VIEW), P = pointer(page);
  await clear(page);
  const b = await boardBox(page);
  const crop = { x: b.x, y: b.y, w: 590, h: 442.5 };
  await js(page, "openAgent(DEMO_ROOT+'/src',{x:12,y:12,w:566,h:418})");
  await P.move(crop.x + 500, crop.y + 400, 50);
  await poll(page, "tiles[0]?.ag?.st==='working'");
  await film('agents', page, crop, async () => {
    await poll(page, "!!document.querySelector('.ck-tray.on button')");
    await sleep(1500);
    await P.click(page.locator('.ck-tray.on button', { hasText: 'Yes' }).first(), { ms: 900 });
    await poll(page, "!document.querySelector('.ck-tray.on')");
    await sleep(3000);
  }, { posterAt: 4.2 });
  await page.context().close();
}

/* A server starts, its address shows, and its preview opens at phone size with the QR code. */
async function servers() {
  const page = await newPage(VIEW), P = pointer(page);
  await clear(page);
  const b = await boardBox(page);
  const crop = { x: b.x, y: b.y, w: 720, h: 540 };
  await js(page, "svRun(dfull('pixel-notes'),'npm run dev -- --host')");
  /* placed at once, before filming: the terminal fills the picture until the preview covers it */
  await js(page, "(()=>{const t=tiles[0];t.stop.forEach(s=>s());t.x=12;t.y=12;t.w=696;t.h=516;t.el.style.width=t.w+'px';t.el.style.height=t.h+'px';place(t);t.onFit();})()");
  await P.move(crop.x + 600, crop.y + 480, 50);
  await film('servers', page, crop, async () => {
    await poll(page, "svState().servers.some(s=>s.st==='running'&&s.port)");
    await sleep(1800);
    await js(page, "(()=>{const s=svState().servers.find(s=>s.st==='running');svPreview(s);const t=svPreviews()[0];t.stop.forEach(x=>x());t.x=12;t.y=12;t.w=696;t.h=516;t.el.style.width=t.w+'px';t.el.style.height=t.h+'px';place(t);t.onFit?.();return 1})()");
    const win = page.locator('section.tile.k-preview');
    await sleep(900);
    await P.click(win.locator('[data-wvd=phone]'), { ms: 600 });
    await sleep(500);
    await P.click(win.locator('[data-wvt=phone]'), { ms: 600 });
    await poll(page, "!!document.querySelector('.k-preview [data-qr]')");
    await P.move(crop.x + 40, crop.y + 500, 400);
    await sleep(2000);
  }, { posterAt: 7 });
  await page.context().close();
}

/* The boat sails between two windows and picks up a light; then Claude asks, and the game pauses. */
async function drift() {
  const page = await newPage(VIEW), P = pointer(page);
  await clear(page);
  const b = await boardBox(page);
  const crop = { x: b.x + (b.w - 720) / 2, y: b.y, w: 720, h: 540 };
  const left = Math.round(crop.x - b.x);
  await js(page, `createTerm({cwd:dfull('orbit-api'),x:${left + 10},y:${70},w:300,h:200,type:'git status'})`);
  await js(page, `openAgent(DEMO_ROOT+'/src',{x:${left + 400},y:${230},w:310,h:300})`);
  await sleep(300);
  await js(page, 'drStart()');
  /* one light where the boat will pass, so every take picks one up */
  await js(page, `(()=>{DR.boat.x=${left + 80};DR.boat.y=400;DR.boat.vx=DR.boat.vy=0;DR.lights[0].x=${left + 250};DR.lights[0].y=400;return 1})()`);
  await P.move(crop.x + 120, crop.y + 400, 50);
  await film('drift', page, crop, async () => {
    await page.mouse.down();
    await P.move(crop.x + 340, crop.y + 400, 1500);
    await P.move(crop.x + 350, crop.y + 180, 1600);
    await poll(page, 'DR.paused');
    await page.mouse.up();
    await sleep(2800);
  }, { posterAt: 1.2 });
  console.log('drift score: ' + await js(page, 'DR.score') + ', paused: ' + await js(page, 'DR.why'));
  await page.context().close();
}

/* The two opening scenes, at the frame's two shapes. */
async function hero() {
  for (const [name, width, height] of [['hero-full', 1240, 740], ['hero-narrow', 976, 600]]) {
    const page = await newPage({ width, height, dsf: 2, url: '/site/demo/frame.html' });
    const frame = page.frames().find((f) => f.url().includes('/demo/index.html'));
    await frame.waitForFunction(() => document.documentElement.dataset.novaScene, null, { timeout: 20000 });
    /* the "needs you" note has gone, and the question is still there */
    await sleep(6500);
    await page.screenshot({ path: path.join(TMP, name + '.png') });
    webp(path.join(TMP, name + '.png'), name + '.webp');
    await page.context().close();
  }
}

/* The tops of the three mockups this site was picked from. */
async function mockups() {
  const names = ['1-nova-glass', '2-clean-product', '3-print-manual'];
  for (const [i, n] of names.entries()) {
    const page = await newPage({ width: 1440, height: 900, dsf: 1, url: `/mockups/round20/${n}.html` });
    await sleep(1200);
    const png = path.join(TMP, `mockup-${i + 1}.png`);
    await page.screenshot({ path: png });
    webp(png, `mockup-${i + 1}.webp`, 'scale=800:-1:flags=lanczos');
    await page.context().close();
  }
}

const icon = () => fs.copyFileSync(path.join(REPO, 'mockups', 'round20', 'icon.png'), path.join(OUT, 'icon.png'));

/* The picture shown when someone shares the link. */
async function share() {
  fs.writeFileSync(path.join(TMP, 'share.html'), `<!doctype html><meta charset="utf-8"><body style="margin:0;height:630px;overflow:hidden;background:radial-gradient(60% 90% at 10% 20%,#173a5c,transparent),radial-gradient(60% 90% at 95% 30%,#5c1a2c,transparent),#0b0b14;color:#fff;font-family:'Segoe UI Variable Display','Segoe UI',sans-serif">
    <div style="display:flex;gap:18px;align-items:center;padding:44px 60px 0;font-size:34px;font-weight:600"><img src="${server.url}/site/media/icon.png" width="60" height="60">Nova</div>
    <h1 style="margin:20px 60px 30px;font-size:60px;line-height:1.05;letter-spacing:-.03em">Run all your coding agents on one board</h1>
    <img src="${server.url}/site/media/hero-full.webp" style="display:block;width:1080px;margin:0 60px;border-radius:18px;box-shadow:0 0 0 1px rgba(255,255,255,.2)"></body>`);
  const page = await newPage({ width: 1200, height: 630, dsf: 1, url: '/video/out/site/share.html' });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  await page.screenshot({ path: path.join(OUT, 'share.jpg'), type: 'jpeg', quality: 86 });
  await page.context().close();
}

try {
  /* a page with the demo in a frame, as on the site; it is part of the git-ignored build and removed again below */
  fs.writeFileSync(path.join(REPO, 'site', 'demo', 'frame.html'), '<!doctype html><body style="margin:0;overflow:hidden"><iframe src="index.html" style="border:0;display:block;width:100vw;height:100vh"></iframe>');
  if (want('icon')) icon();
  if (want('agents')) await agents();
  if (want('servers')) await servers();
  if (want('drift')) await drift();
  if (want('hero')) await hero();
  if (want('mockups')) await mockups();
  if (want('share')) await share();
  if (errors.length) throw new Error('page errors: ' + errors.join('; '));
} finally {
  fs.rmSync(path.join(REPO, 'site', 'demo', 'frame.html'), { force: true });
  await browser.close();
  await filming.close();
  await server.close();
}
