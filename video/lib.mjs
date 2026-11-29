/* Shared helpers for recording the Helm video from the demo page (demo data only: the fake ~/Code folder,
   fake shells and the fake Claude; nothing on this PC is read). */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..');
const require = createRequire(path.join(REPO, 'e2e', 'package.json'));
export const { chromium } = require('@playwright/test');

/* The page is laid out at 1920 x 1080 (a maximized Helm on a 1080p screen), so the frames are 1920 x 1080. */
export const VIEW = { width: 1920, height: 1080 }, DSF = 1;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
/** Serves the repo folder (for _preview.html) on a free loopback port. */
export async function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const file = path.resolve(REPO, '.' + rel);
    if (!file.startsWith(REPO + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

/* Overlays drawn into the page for the video only: a pointer, a click ring, a key caption and full-screen cards. */
const OVERLAY = `
(() => {
  const css = \`
  .banner{display:none!important}
  #vid-cur{position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);transition:opacity .2s}
  #vid-cur svg{filter:drop-shadow(0 2px 4px rgba(0,0,0,.55))}
  .vid-ring{position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid rgba(255,255,255,.9);z-index:2147483646;pointer-events:none;animation:vidRing .45s ease-out forwards}
  @keyframes vidRing{from{transform:scale(.3);opacity:1}to{transform:scale(1.25);opacity:0}}
  #vid-key{position:fixed;left:50%;bottom:72px;transform:translateX(-50%) translateY(10px);z-index:2147483646;pointer-events:none;opacity:0;
    font:600 20px/1 "Segoe UI",system-ui,sans-serif;color:#fff;padding:12px 18px;border-radius:14px;background:rgba(20,20,28,.82);
    border:1px solid rgba(255,255,255,.16);box-shadow:0 12px 40px rgba(0,0,0,.5);transition:opacity .2s,transform .25s cubic-bezier(.2,.8,.2,1);letter-spacing:.2px}
  #vid-key.on{opacity:1;transform:translateX(-50%) translateY(0)}
  #vid-key kbd{font:inherit;display:inline-block;padding:4px 9px;margin:0 3px;border-radius:7px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2)}
  #vid-card{position:fixed;inset:0;z-index:2147483645;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;
    background:radial-gradient(1200px 700px at 50% 40%,#1d1d2b,#09090f);color:#f2f2f7;font-family:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;
    transition:opacity .9s ease}
  #vid-card.off{opacity:0;pointer-events:none}
  #vid-card .vl{font-size:44px;font-weight:600;letter-spacing:-.5px;opacity:0;transform:translateY(14px);transition:opacity .6s ease,transform .7s cubic-bezier(.2,.8,.2,1)}
  #vid-card .vs{font-size:26px;font-weight:500;color:#a1a1aa;opacity:0;transform:translateY(10px);transition:opacity .5s ease,transform .6s cubic-bezier(.2,.8,.2,1)}
  #vid-card .von{opacity:1;transform:none}
  #vid-card .vrow{display:flex;gap:14px;flex-wrap:wrap;justify-content:center;max-width:1100px}
  #vid-card .vchip{font-size:22px;font-weight:600;padding:10px 18px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);
    opacity:0;transform:scale(.85);transition:opacity .35s ease,transform .45s cubic-bezier(.2,1.4,.4,1)}
  #vid-card .vchip.von{opacity:1;transform:none}
  #vid-card .vlogo{width:132px;height:132px;opacity:0;transform:scale(.8);transition:opacity .8s ease,transform 1s cubic-bezier(.2,1.2,.3,1)}
  #vid-card .vlogo.von{opacity:1;transform:none}
  #vid-card .vbig{font-size:84px;font-weight:700;letter-spacing:-2px}
  #vid-cap{position:fixed;left:50%;bottom:46px;z-index:2147483646;pointer-events:none;opacity:0;white-space:nowrap;
    transform:translate(-50%,14px);font:600 34px/1.2 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;color:#fff;
    padding:14px 28px;border-radius:16px;background:rgba(14,14,22,.86);border:1px solid rgba(255,255,255,.14);box-shadow:0 14px 44px rgba(0,0,0,.5);
    transition:opacity .35s ease,transform .45s cubic-bezier(.2,.8,.2,1)}
  #vid-cap.on{opacity:1;transform:translate(-50%,0)}
  \`;
  const add = () => {
    if (document.getElementById('vid-cur')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const c = document.createElement('div'); c.id = 'vid-cur';
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l15 9-6.5 1.6L8.5 19z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
    const k = document.createElement('div'); k.id = 'vid-key'; document.body.appendChild(k);
    const cp = document.createElement('div'); cp.id = 'vid-cap'; document.body.appendChild(cp);
  };
  /* on-screen text: a lower third that explains the moment ('' hides it) */
  window.__cap = (text) => { const c = document.getElementById('vid-cap'); if (!c) return; c.textContent = text || '';
    c.classList.toggle('on', !!text); };
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
  window.__cur = (x, y) => { const c = document.getElementById('vid-cur'); if (c) c.style.transform = 'translate(' + (x - 3) + 'px,' + (y - 2) + 'px)'; };
  window.__hideCur = (h) => { const c = document.getElementById('vid-cur'); if (c) c.style.opacity = h ? 0 : 1; };
  window.__ring = (x, y) => { const r = document.createElement('div'); r.className = 'vid-ring'; r.style.left = x + 'px'; r.style.top = y + 'px';
    document.body.appendChild(r); setTimeout(() => r.remove(), 600); };
  let kt = 0;
  window.__key = (html, ms) => { const k = document.getElementById('vid-key'); if (!k) return; k.innerHTML = html; k.classList.add('on');
    clearTimeout(kt); kt = setTimeout(() => k.classList.remove('on'), ms || 1400); };
})();
`;

/** Opens the demo page at video size with the overlays, and starts capturing frames. */
export async function open(url, { headless = true } = {}) {
  const browser = await chromium.launch({ headless, args: ['--autoplay-policy=no-user-gesture-required', '--hide-scrollbars'] });
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: DSF, colorScheme: 'dark' });
  await context.addInitScript(OVERLAY);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url + '/_preview.html');
  return { browser, context, page, errors };
}

/** Records every painted frame (CDP screencast) with its time, to frames/NNNNNN.jpg plus frames.json. */
export async function startCapture(page, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const list = [];
  let n = 0, stopped = false;
  cdp.on('Page.screencastFrame', async (f) => {
    if (!stopped) {
      const name = String(n++).padStart(6, '0') + '.jpg';
      fs.writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'));
      list.push({ name, t: f.metadata.timestamp });
    }
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  return {
    async stop() {
      stopped = true;
      await cdp.send('Page.stopScreencast').catch(() => {});
      fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(list));
      return list;
    },
  };
}

/** Runs an expression in the page (Helm's globals live in the inline script's scope, so through eval). */
export const js = (page, expr) => page.evaluate((e) => globalThis.eval(e), expr);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A pointer that moves like a hand: eased, and drawn by the overlay. */
export function pointer(page) {
  let x = VIEW.width / 2, y = VIEW.height / 2;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const self = {
    get pos() { return { x, y }; },
    async move(tx, ty, ms = 650) {
      /* by the clock, so a move takes the time asked for however slow each step is */
      const x0 = x, y0 = y, t0 = Date.now();
      for (;;) {
        const k = Math.min(1, (Date.now() - t0) / ms), e = ease(k), nx = x0 + (tx - x0) * e, ny = y0 + (ty - y0) * e;
        await page.mouse.move(nx, ny);
        await page.evaluate(([a, b]) => window.__cur?.(a, b), [nx, ny]);
        if (k >= 1) break;
        await sleep(12);
      }
      x = tx; y = ty;
    },
    async to(loc, { ms, dx = 0, dy = 0 } = {}) {
      await loc.waitFor({ state: 'visible', timeout: 15000 });
      const b = await loc.boundingBox();
      if (!b) throw new Error('no box for ' + loc);
      await self.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, ms);
    },
    async click(loc, o = {}) {
      if (loc) await self.to(loc, o);
      await page.evaluate(([a, b]) => window.__ring?.(a, b), [x, y]);
      await page.mouse.down(o.button ? { button: o.button } : undefined);
      await sleep(70);
      await page.mouse.up(o.button ? { button: o.button } : undefined);
    },
    async hover(loc, o = {}) { await self.to(loc, o); },
  };
  return self;
}

/** Shows a key caption (for shortcuts pressed in the video). */
export const keycap = (page, keys, ms) =>
  page.evaluate(([h, m]) => window.__key?.(h, m), [keys.split(' ').map((k) => (k === '+' ? '+' : `<kbd>${k}</kbd>`)).join(''), ms]);
