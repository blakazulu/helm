/* Makes the 60-second Nova film: 1920 x 1080, 1080 x 1920, and the website's copy with its captions and poster.
     node video/nova-film/film.mjs                        everything
     node video/nova-film/film.mjs --look 3,24.5,57       only pictures of these seconds (video/out/nova-film/look)
     node video/nova-film/film.mjs --only vertical        one format (landscape also makes the website's copy)
     node video/nova-film/film.mjs --encode               only the videos again, from the frames of the last run
     node video/nova-film/film.mjs --keep-sound           only the website's copy, with the sound it has now (README.md, "the voice in the repo is an older one")
   Before it: node video/nova-film/agents.mjs. It films the three agents of the first seconds.
   Reads  video/nova-social.json (words and times), video/social/voice/nova-voice.flac, site/media/nova and site/fonts.
     NOVA_FILM_MEDIA, NOVA_FILM_FONTS   other folders for the clips and pictures, and for the fonts
     A sharper copy (1920 px wide) is used instead of a clip when it is there: video/nova-capture/film/<clip>-master.mp4,
     from capture.mjs --clips --master. A copy in video/out/nova-film/in/ goes before both.
   edit.js says what shows when. film.html draws one moment of it. Needs ffmpeg on PATH, and Playwright (e2e). */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPS, POSTER } from './edit.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.resolve(HERE, '../..'), WORK = path.join(REPO, 'video/out/nova-film'), MASTERS = path.join(REPO, 'video/nova-capture/film');
const MEDIA = path.resolve(process.env.NOVA_FILM_MEDIA || path.join(REPO, 'site/media/nova')), FONTS = path.resolve(process.env.NOVA_FILM_FONTS || path.join(REPO, 'site/fonts'));
const VOICE = path.join(REPO, 'video/social/voice/nova-voice.flac'), SCRIPT = path.join(REPO, 'video/nova-social.json');
const args = process.argv.slice(2), opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : '');
const FPS = 30, SIZE = { landscape: [1920, 1080], vertical: [1080, 1920] }, S = JSON.parse(fs.readFileSync(SCRIPT, 'utf8')), TOTAL = S.duration * FPS;
const KEEP = args.includes('--keep-sound'); /* the website's copy alone: the social videos have the voice of the repo */
const formats = KEEP ? ['landscape'] : opt('--only') ? [opt('--only')] : Object.keys(SIZE), WORKERS = 3; /* pages for each format */
if (formats.some((f) => !SIZE[f])) throw new Error('--only landscape or --only vertical');
const run = (name, a) => { const r = spawnSync(name, a, { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.error || r.status !== 0) throw new Error(`${name}: ${r.error?.message ?? r.stderr.slice(-900)}`); return r.stdout; };
const ff = (...a) => run('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]);

/* ---- the clips as pictures ---- */
const frames = {};
function unpack() {
  for (const [name, files] of Object.entries(CLIPS)) {
    const src = files.flatMap((f) => [path.join(WORK, 'in', f), path.join(MASTERS, f), path.join(MEDIA, f)]).find((f) => fs.existsSync(f));
    if (!src) throw new Error(`no clip ${files.join(' or ')}` + (name === 'agents' ? ': run node video/nova-film/agents.mjs' : ''));
    const dir = path.join(WORK, 'frames', name), stamp = path.join(dir, 'from.txt'), st = fs.statSync(src), is = `${src} ${st.size} ${st.mtimeMs}`;
    if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== is) {
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
      ff('-i', src, '-vf', 'scale=1920:1120:flags=lanczos', '-q:v', '2', path.join(dir, '%05d.jpg'));
      fs.writeFileSync(stamp, is);
    }
    frames[name] = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).length;
  }
}

/* ---- the page that draws a moment ---- */
const TYPES = { html: 'text/html', js: 'text/javascript', json: 'application/json', jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2' };
const ROOTS = { 'film.html': HERE, 'edit.js': HERE, media: MEDIA, fonts: FONTS, frames: path.join(WORK, 'frames') };
function serve() {
  const server = http.createServer((q, r) => {
    const [first, ...rest] = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1).split('/'), type = { 'content-type': TYPES[q.url.split('?')[0].split('.').pop()] ?? 'text/plain' };
    if (first === 'script.json') return void r.writeHead(200, type).end(JSON.stringify(S));
    if (first === 'frames.json') return void r.writeHead(200, type).end(JSON.stringify(frames));
    const root = ROOTS[first], file = root && path.resolve(root, rest.length ? rest.join('/') : first);
    if (!file || !file.startsWith(root + path.sep) || !fs.existsSync(file)) return void r.writeHead(404).end();
    r.writeHead(200, type); fs.createReadStream(file).pipe(r);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}
function playwright() {
  const main = path.dirname(run('git', ['-C', REPO, 'rev-parse', '--path-format=absolute', '--git-common-dir']).trim());
  for (const root of [REPO, main]) try { return createRequire(path.join(root, 'e2e/package.json'))('@playwright/test'); } catch { /* the next one */ }
  throw new Error('Playwright is missing: run npm install in e2e');
}
async function open(browser, url, format) {
  const [width, height] = SIZE[format], page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  let bad = ''; page.on('pageerror', (e) => { bad ||= String(e); });
  await page.goto(`${url}/film.html?format=${format}`);
  await page.waitForFunction(() => window.ready, null, { timeout: 20000 }).catch(() => { throw new Error('the page did not start: ' + bad); });
  return { page, async shot(t, captions, file) { await page.evaluate(([a, b]) => window.seek(a, b), [t, captions]); await page.screenshot({ path: file, type: 'jpeg', quality: 96 }); } };
}
const place = (format, kind) => path.join(WORK, 'cut', format + kind);
const name = (i) => String(i).padStart(5, '0') + '.jpg';

async function draw() {
  unpack();
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}`, { chromium } = playwright();
  const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] });
  try {
    if (opt('--look')) {
      fs.mkdirSync(path.join(WORK, 'look'), { recursive: true });
      await Promise.all(formats.map(async (f) => { const p = await open(browser, url, f); for (const t of opt('--look').split(',').map(Number)) await p.shot(t, true, path.join(WORK, 'look', `${f}-${t.toFixed(1)}.jpg`)); }));
      return;
    }
    for (const f of formats) for (const k of KEEP ? ['-plain'] : f === 'landscape' ? ['', '-plain'] : ['']) { fs.rmSync(place(f, k), { recursive: true, force: true }); fs.mkdirSync(place(f, k), { recursive: true }); }
    await Promise.all(formats.flatMap((f) => Array.from({ length: WORKERS }, async (_, w) => {
      const p = await open(browser, url, f), from = Math.floor((TOTAL * w) / WORKERS), to = Math.floor((TOTAL * (w + 1)) / WORKERS);
      for (let i = from; i < to; i++) {
        if (!KEEP) await p.shot(i / FPS, true, path.join(place(f, ''), name(i)));
        if (f === 'landscape') await p.shot(i / FPS, false, path.join(place(f, '-plain'), name(i)));
      }
    })));
  } finally { await browser.close(); server.close(); }
}

/* ---- the videos ---- */
const COLOR = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
function encode(dir, file, crf, scale = '') {
  /* the sound goes over as it is, from a copy: the file it comes from is written again */
  let voice = VOICE, sound = ['-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000'];
  if (KEEP) { voice = path.join(WORK, 'sound-wide.m4a'); ff('-i', file, '-map', '0:a', '-c', 'copy', voice); sound = ['-c:a', 'copy']; }
  if (fs.readdirSync(dir).length !== TOTAL) throw new Error(`${dir}: not all ${TOTAL} frames are there`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  ff('-framerate', String(FPS), '-i', path.join(dir, '%05d.jpg'), '-i', voice, '-map', '0:v', '-map', '1:a',
    '-vf', `${scale}scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-threads', '6', '-profile:v', 'high', '-crf', String(crf), '-g', '60', ...COLOR,
    ...sound, '-t', String(S.duration), '-map_metadata', '-1', '-movflags', '+faststart', file);
  console.log(`${path.relative(REPO, file).replaceAll('\\', '/')}  ${(fs.statSync(file).size / 1048576).toFixed(1)} MB`);
}
const clock = (t) => { const ms = Math.round(t * 1000), p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`; };

if (!args.includes('--encode')) await draw();
if (!opt('--look')) {
  if (formats.includes('landscape')) {
    if (!KEEP) encode(place('landscape', ''), path.join(REPO, 'video/social/landscape/nova-60s-landscape.mp4'), 17);
    const web = path.join(REPO, 'site/media/nova-tour');
    encode(place('landscape', '-plain'), web + '.mp4', 24, 'scale=1600:900:flags=lanczos,');
    fs.writeFileSync(web + '.vtt', 'WEBVTT\n\n' + S.scenes.flatMap((x) => x.lines).map((l, i) => `${i + 1}\n${clock(l.from)} --> ${clock(l.to)}\n${l.text}\n`).join('\n'));
    ff('-i', path.join(place('landscape', '-plain'), name(Math.round(POSTER * FPS))), '-vf', 'scale=1600:900:flags=lanczos', '-c:v', 'libwebp', '-quality', '88', web + '.webp');
  }
  if (formats.includes('vertical')) encode(place('vertical', ''), path.join(REPO, 'video/social/vertical/nova-60s-vertical.mp4'), 17);
}
