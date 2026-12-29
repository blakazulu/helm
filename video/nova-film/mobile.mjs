/* Makes the website's film for phones: the tall cut of the 60-second film, 810 x 990, without captions in the picture.
   The page shows them from site/media/nova-tour.vtt, the same file as for the wide film.
     node video/nova-film/mobile.mjs                    both files
     node video/nova-film/mobile.mjs --look 3,24.5,57   only pictures of these seconds (video/out/nova-film/look)
     node video/nova-film/mobile.mjs --encode           only the files again, from the frames of the last run
     node video/nova-film/mobile.mjs --keep-sound       with the sound the file has now (README.md, "the voice in the repo is an older one")
   Before it: node video/nova-film/agents.mjs. Nothing else runs this: run it by hand after a change to the film.
   Result: site/media/nova-tour-mobile.mp4 and .webp. The words, the times and the camera are those of the vertical
   social video (film.html, edit.js). Only the layout differs: no space is kept free for the buttons of social apps.
   NOVA_FILM_MEDIA, NOVA_FILM_FONTS: as in film.mjs. Needs ffmpeg on PATH, and Playwright (e2e). */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPS, POSTER } from './edit.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.resolve(HERE, '../..'), WORK = path.join(REPO, 'video/out/nova-film'), MASTERS = path.join(REPO, 'video/nova-capture/film');
const MEDIA = path.resolve(process.env.NOVA_FILM_MEDIA || path.join(REPO, 'site/media/nova')), FONTS = path.resolve(process.env.NOVA_FILM_FONTS || path.join(REPO, 'site/fonts'));
const CUT = path.join(WORK, 'cut/mobile'), WEB = path.join(REPO, 'site/media/nova-tour-mobile'), S = JSON.parse(fs.readFileSync(path.join(REPO, 'video/nova-social.json'), 'utf8'));
const args = process.argv.slice(2), FPS = 30, TOTAL = S.duration * FPS, PAGES = 6, look = args.includes('--look') ? args[args.indexOf('--look') + 1].split(',').map(Number) : null;
const run = (name, a) => { const r = spawnSync(name, a, { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.error || r.status !== 0) throw new Error(`${name}: ${r.error?.message ?? r.stderr.slice(-900)}`); return r.stdout; };
const ff = (...a) => run('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]), name = (i) => String(i).padStart(5, '0') + '.jpg';

/* 1080 x 1320: words, picture, and a free band for the captions */
const W = 1080, H = 1320, SCALE = 0.75, CSS = `
.vertical #stage{top:236px;height:904px}.vertical #head,.vertical #head.noted{top:14px;left:40px;right:40px;height:176px}.vertical h1{font-size:68px}.vertical #head.noted h1{font-size:62px}.vertical #note{font-size:36px;margin-top:8px}
.vertical #tag{top:194px;font-size:28px;line-height:1.1}.vertical.end #tag{top:auto;bottom:22px}
.vertical #end{top:56px}.vertical #end div{margin-bottom:34px}.vertical #end p{margin:26px 110px 40px}`;

/* the clips as pictures: the same folders as film.mjs, made again only when a clip changed */
function unpack() {
  const n = {};
  for (const [clip, files] of Object.entries(CLIPS)) {
    const src = files.flatMap((f) => [path.join(WORK, 'in', f), path.join(MASTERS, f), path.join(MEDIA, f)]).find((f) => fs.existsSync(f));
    if (!src) throw new Error(`no clip ${files.join(' or ')}` + (clip === 'agents' ? ': run node video/nova-film/agents.mjs' : ''));
    const dir = path.join(WORK, 'frames', clip), stamp = path.join(dir, 'from.txt'), st = fs.statSync(src), is = `${src} ${st.size} ${st.mtimeMs}`;
    if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== is) {
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
      ff('-i', src, '-vf', 'scale=1920:1120:flags=lanczos', '-q:v', '2', path.join(dir, '%05d.jpg'));
      fs.writeFileSync(stamp, is);
    }
    n[clip] = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).length;
  }
  return n;
}
function playwright() {
  const main = path.dirname(run('git', ['-C', REPO, 'rev-parse', '--path-format=absolute', '--git-common-dir']).trim());
  for (const root of [REPO, main]) try { return createRequire(path.join(root, 'e2e/package.json'))('@playwright/test'); } catch { /* the next one */ }
  throw new Error('Playwright is missing: run npm install in e2e');
}

/* film.html, with the files it asks for given straight from the disk */
const ROOTS = { 'film.html': HERE, 'edit.js': HERE, media: MEDIA, fonts: FONTS, frames: path.join(WORK, 'frames') };
async function open(browser, frames) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
  let bad = ''; page.on('pageerror', (e) => { bad ||= String(e); });
  await page.route('**/*', (route) => {
    const [first, ...rest] = decodeURIComponent(new URL(route.request().url()).pathname).slice(1).split('/');
    if (first === 'script.json') return route.fulfill({ json: S });
    if (first === 'frames.json') return route.fulfill({ json: frames });
    if (first === 'film.html') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(HERE, first), 'utf8').replace('</style>', () => CSS + '</style>') });
    const root = ROOTS[first], file = root && path.join(root, rest.length ? rest.join('/') : first);
    return file && fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  await page.goto('http://film.invalid/film.html?format=vertical');
  await page.waitForFunction(() => window.ready, null, { timeout: 20000 }).catch(() => { throw new Error('the page did not start: ' + bad); });
  return async (t, file) => { await page.evaluate((s) => window.seek(s, false), t); await page.screenshot({ path: file, type: 'jpeg', quality: 95 }); };
}
async function draw() {
  const frames = unpack(), { chromium } = playwright();
  const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] });
  try {
    if (look) {
      fs.mkdirSync(path.join(WORK, 'look'), { recursive: true });
      const shot = await open(browser, frames);
      for (const t of look) await shot(t, path.join(WORK, 'look', `mobile-${t.toFixed(1)}.jpg`));
      return;
    }
    fs.rmSync(CUT, { recursive: true, force: true }); fs.mkdirSync(CUT, { recursive: true });
    await Promise.all(Array.from({ length: PAGES }, async (_, w) => {
      const shot = await open(browser, frames);
      for (let i = Math.floor((TOTAL * w) / PAGES); i < Math.floor((TOTAL * (w + 1)) / PAGES); i++) await shot(i / FPS, path.join(CUT, name(i)));
    }));
  } finally { await browser.close(); }
}

if (!args.includes('--encode')) await draw();
if (!look) {
  if (!fs.existsSync(CUT) || fs.readdirSync(CUT).length !== TOTAL) throw new Error(`${CUT}: not all ${TOTAL} frames are there`);
  /* the sound goes over as it is, from a copy: the file it comes from is written again */
  let voice = path.join(REPO, 'video/social/voice/nova-voice.flac'), sound = ['-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-ar', '48000'];
  if (args.includes('--keep-sound')) { voice = path.join(WORK, 'sound-tall.m4a'); ff('-i', WEB + '.mp4', '-map', '0:a', '-c', 'copy', voice); sound = ['-c:a', 'copy']; }
  ff('-framerate', String(FPS), '-i', path.join(CUT, '%05d.jpg'), '-i', voice, '-map', '0:v', '-map', '1:a',
    '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-threads', '6', '-profile:v', 'high', '-crf', '27', '-g', '60',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    ...sound, '-t', String(S.duration), '-map_metadata', '-1', '-movflags', '+faststart', WEB + '.mp4');
  ff('-i', path.join(CUT, name(Math.round(POSTER * FPS))), '-c:v', 'libwebp', '-quality', '84', WEB + '.webp');
  for (const e of ['.mp4', '.webp']) console.log(`${path.relative(REPO, WEB + e).replaceAll('\\', '/')}  ${(fs.statSync(WEB + e).size / 1048576).toFixed(2)} MB`);
}
