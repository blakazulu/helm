/* What the website's captures share: the demo built from the page, a browser, Nova as the installed app shows it, a drawn
   pointer, and filming. Sample data only: the made-up ~/Code folder, its made-up shells and agents. Nothing on this PC is read. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../../tools/build-site.mjs';
import { SEED } from './seed.mjs';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
export const OUT = path.join(REPO, 'site', 'media', 'nova');
export const TMP = path.join(REPO, 'video', 'out', 'site');
/* the page the demo is built from: this copy, or another checkout (only read) */
export const PAGE_ROOT = path.resolve(process.env.NOVA_PAGE_ROOT || REPO);

/* Playwright is in e2e/node_modules: here, in the page's checkout, or in the main checkout of this worktree */
function playwright() {
  const main = path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: REPO, encoding: 'utf8' }).trim());
  for (const root of [REPO, PAGE_ROOT, main]) {
    try { return createRequire(path.join(root, 'e2e', 'package.json'))('@playwright/test'); } catch { /* the next one */ }
  }
  throw new Error('Playwright is missing: run npm install in e2e');
}
export const { chromium } = playwright();

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Runs an expression in the page (Nova's names live in its inline script, so through eval). */
export const js = (page, expr) => page.evaluate((e) => globalThis.eval(e), expr);
export async function until(page, expr, ms = 20000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(60)) if (await js(page, expr)) return;
  throw new Error('waited too long for ' + expr);
}
export const run = (name, args) => execFileSync(name, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
export const ff = (...args) => run('ffmpeg', ['-v', 'error', '-y', ...args]);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
export function serve() {
  const server = http.createServer((req, res) => {
    const file = path.resolve(REPO, '.' + decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
    if (!file.startsWith(REPO + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}
export const buildDemo = () => build({ root: PAGE_ROOT, out: path.join(REPO, 'site', 'demo') });

/* drawn by the graphics card: without it the glass and the big clips come to about 9 frames a second, with it to 60 */
export const GPU = ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])];

const OVERLAY = `.banner{display:none!important}
#cap-cur{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);filter:drop-shadow(0 2px 4px #0009)}
.cap-ring{position:fixed;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;border:2px solid #fff;z-index:2147483646;pointer-events:none;animation:capRing .5s ease-out forwards}
@keyframes capRing{from{transform:scale(.3);opacity:1}to{transform:scale(1.3);opacity:0}}
/* the installed window lets Windows' own backdrop through: here it is the same dark ground, opaque */
html.tauri,html.tauri body{background:#0b0b14!important}`;

/** Nova at w x h, with the app's top bar, an empty board, and nothing that reaches the network. film: a browser whose real
    scale is dsf, because filmed frames ignore an emulated one. */
export async function openNova(url, { w, h, dsf = 2, film = false, side = false }) {
  const browser = await chromium.launch({ args: [...GPU, '--hide-scrollbars', ...(film ? [`--force-device-scale-factor=${dsf}`, `--window-size=${w},${h}`] : [])] });
  const context = await browser.newContext({ colorScheme: 'dark', locale: 'en-US', ...(film ? { viewport: null } : { viewport: { width: w, height: h }, deviceScaleFactor: dsf }) });
  await context.route('**/*', (r) => (r.request().url().startsWith(url) ? r.continue() : r.abort()));
  /* without WebGL the terminals draw their text as the page does: sharp at every scale */
  await context.addInitScript(() => Object.defineProperty(window, 'WebglAddon', { get: () => undefined, set() {}, configurable: true }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url + '/site/demo/index.html');
  if (film) {
    /* the window's own frame takes some of the size asked for */
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 0, mobile: false });
  }
  await page.addStyleTag({ content: OVERLAY });
  await page.waitForFunction(() => document.documentElement.dataset.novaScene, null, { timeout: 20000 });
  await js(page, SEED);
  await js(page, `__cap.start(${side})`);
  await until(page, 'tiles.length===0');
  await sleep(1000);
  return { browser, page, errors, async close() { await browser.close(); if (errors.length) throw new Error('page errors: ' + errors.join('; ')); } };
}

/** A pointer that moves like a hand: eased, by the clock, and drawn. */
export function pointer(page) {
  let x = -40, y = -40;
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const self = {
    async move(tx, ty, ms = 700) {
      const x0 = x, y0 = y, t0 = Date.now();
      for (let k = 0; k < 1; await sleep(10)) {
        k = Math.min(1, (Date.now() - t0) / ms);
        const e = ease(k), nx = x0 + (tx - x0) * e, ny = y0 + (ty - y0) * e;
        await page.mouse.move(nx, ny);
        await page.evaluate(([a, b]) => window.__cur(a, b), [nx, ny]);
      }
      x = tx; y = ty;
    },
    async click(loc, ms = 800) {
      await loc.waitFor({ state: 'visible', timeout: 15000 });
      const b = await loc.boundingBox();
      await self.move(b.x + b.width / 2, b.y + b.height / 2, ms);
      await sleep(140);
      await page.evaluate(([a, c]) => window.__ring(a, c), [x, y]);
      await page.mouse.down(); await sleep(70); await page.mouse.up();
    },
  };
  return self;
}

/** Films `act`; at() in it is the time so far. Answers {dir, frames, end}: the frames with their times. */
export async function film(page, name, act) {
  const dir = path.join(TMP, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page), frames = [];
  let on = true;
  cdp.on('Page.screencastFrame', (f) => {
    if (on) {
      const file = String(frames.length).padStart(5, '0') + '.jpg';
      fs.writeFileSync(path.join(dir, file), Buffer.from(f.data, 'base64'));
      frames.push({ file, t: f.metadata.timestamp });
    }
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 1920, maxHeight: 1200, everyNthFrame: 1 });
  await until(page, 'true'); await sleep(250);
  const t0 = Date.now() / 1000;
  await act(() => Date.now() / 1000 - t0);
  const end = Date.now() / 1000;
  on = false;
  await cdp.send('Page.stopScreencast').catch(() => {});
  /* the picture there is at t0 is the last one painted before it */
  const first = Math.max(0, frames.findLastIndex((f) => f.t <= t0));
  const list = frames.slice(first).filter((f) => f.t < end).map((f) => ({ ...f, t: Math.max(0, f.t - t0) }));
  if (list.length < 20 * (end - t0)) throw new Error(`${name}: only ${list.length} frames in ${(end - t0).toFixed(1)} s, too few for a smooth clip`);
  const lines = list.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.001, (list[i + 1]?.t ?? end - t0) - f.t).toFixed(4)}`);
  fs.writeFileSync(path.join(dir, 'list.txt'), [...lines, `file '${list.at(-1).file}'`].join('\n'));
  return { dir, frames: list.length, seconds: end - t0 };
}

/** The filmed frames as an MP4 for the web: H.264, yuv420p, 30 frames a second, no sound, and it can start before it is all there. */
export function encode({ dir }, file, { w, h, crf }) {
  ff('-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'),
    '-vf', `fps=30,scale=${w}:${h}:flags=lanczos:in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-crf', String(crf), '-g', '60',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-an', '-movflags', '+faststart', file);
}
export const webp = (png, file, quality = 84) => ff('-i', png, '-c:v', 'libwebp', '-preset', 'text', '-quality', String(quality), '-compression_level', '6', file);
