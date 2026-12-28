/* Checks the website's files without a browser: both pages, every local link and picture, the films, captions and chapters.
     node tools/nova-site-check.mjs
   Prints one line for each problem and ends with 1 when there is any. tools/build-site.test.mjs checks the demo build and more
   of the pages' text; this one is about what has to fit together after the pictures or the film were made again. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), SITE = join(ROOT, 'site'), HOST = 'https://nova.esekpo.co.il';
const bad = [], ok = (is, what) => { if (!is) bad.push(what); return is; };
const read = (f) => (ok(existsSync(join(SITE, f)), `missing: ${f}`) ? readFileSync(join(SITE, f), 'utf8') : ''), plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const PAGES = { '/': read('index.html'), '/features/': read('features/index.html') }, css = read('nova.css'), js = read('nova.js'), S = JSON.parse(readFileSync(join(ROOT, 'video/nova-social.json'), 'utf8'));

/** The attributes of one opening tag, whatever their quotes and order. One without a value is ''. */
const attrs = (tag = '') => Object.fromEntries([...tag.replace(/^<[\w-]+/, '').matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '']));
const tags = (html, name) => [...html.replace(/<!--[\s\S]*?-->/g, '').matchAll(new RegExp(`<${name}(?=[\\s>/])(?:"[^"]*"|'[^']*'|[^"'>])*>`, 'gi'))].map((m) => attrs(m[0]));

/* ---- links ---- */
let links = 0, demo = existsSync(join(SITE, 'demo/index.html'));
function link(url, from) {
  const u = new URL(url, HOST + from); if (u.origin !== HOST) return;
  links++;
  if (u.pathname === '/demo/' && !demo) return; /* made by tools/build-site.mjs, not in Git */
  const file = join(SITE, decodeURIComponent(u.pathname), u.pathname.endsWith('/') ? 'index.html' : '');
  if (ok(existsSync(file) && statSync(file).isFile() && statSync(file).size > 0, `${from}: ${url} is not there`) && u.hash) ok(new RegExp(`\\sid="${u.hash.slice(1)}"`).test(PAGES[u.pathname] ?? ''), `${from}: no place ${url}`);
}
for (const [at, html] of Object.entries(PAGES)) {
  for (const t of tags(html, '[a-z][\\w-]*')) for (const k of ['href', 'src', 'poster']) if (t[k]) link(t[k], at);
  ok(tags(html, 'link').some((l) => l.rel === 'canonical' && l.href === HOST + at), `${at}: canonical link`);
  ok((html.match(/<h1[\s>]/g) ?? []).length === 1, `${at}: one h1`);
  const meta = Object.fromEntries(tags(html, 'meta').map((m) => [m.property ?? m.name, m.content]));
  for (const p of ['description', 'og:title', 'og:description', 'twitter:card']) ok(meta[p], `${at}: ${p}`);
  ok(meta['og:url'] === HOST + at, `${at}: og:url is ${meta['og:url']}`);
  for (const p of ['og:image', 'twitter:image']) if (ok(meta[p]?.startsWith(HOST + '/'), `${at}: ${p} is ${meta[p]}`)) link(meta[p], at);
  ok(html.includes('https://github.com/blakazulu/nova/releases'), `${at}: no link to the releases`);
  ok(read('sitemap.xml').includes(`<loc>${HOST}${at}</loc>`), `sitemap.xml: ${at}`);
}
for (const [, url] of css.matchAll(/url\((?!["']?(?:data:|%23))["']?([^)"']+)/g)) link(url, '/');
ok(read('robots.txt').includes(`${HOST}/sitemap.xml`), 'robots.txt: sitemap');

/* ---- the films: size, length, and ready to play before all of it is there ---- */
/** The boxes from a to z: each has to end inside its parent, so a cut file is an error. */
function boxes(b, a, z) {
  const list = [];
  for (let p = a; p < z; ) {
    if (p + 8 > z) throw new Error('it is cut off');
    let n = b.readUInt32BE(p), head = 8; const type = b.toString('latin1', p + 4, p + 8);
    if (n === 1) { if (p + 16 > z) throw new Error('it is cut off'); n = Number(b.readBigUInt64BE(p + 8)); head = 16; } else if (n === 0) n = z - p;
    if (n < head || p + n > z) throw new Error(`it is cut off in "${type}"`);
    list.push({ type, a: p + head, z: p + n }); p += n;
  }
  return list;
}
function mp4(file) {
  const b = readFileSync(join(SITE, file)), top = boxes(b, 0, b.length), need = (list, type) => { const x = list.find((y) => y.type === type); if (!x) throw new Error(`it has no "${type}"`); return x; };
  const inside = (box, ...way) => way.reduce((x, type) => need(boxes(b, x.a, x.z), type), box);
  need(top, 'ftyp'); const data = need(top, 'mdat'), moov = need(top, 'moov'), head = inside(moov, 'mvhd'), long = b[head.a] === 1 ? 8 : 0;
  const kinds = boxes(b, moov.a, moov.z).filter((x) => x.type === 'trak').map((t) => { const d = inside(t, 'mdia', 'minf', 'stbl', 'stsd'); return boxes(b, d.a + 8, d.z)[0]; });
  const picture = kinds.find((k) => k?.type === 'avc1'); if (!picture) throw new Error('it has no H.264 picture');
  return { early: moov.a < data.a, seconds: (long ? Number(b.readBigUInt64BE(head.a + 24)) : b.readUInt32BE(head.a + 16)) / b.readUInt32BE(head.a + 12 + long), w: b.readUInt16BE(picture.a + 24), h: b.readUInt16BE(picture.a + 26), sound: kinds.some((k) => k?.type === 'mp4a'), mb: b.length / 1048576 };
}
function webp(file) {
  const b = readFileSync(join(SITE, file)), kind = b.toString('latin1', 12, 16);
  return kind === 'VP8 ' ? [b.readUInt16LE(26) & 16383, b.readUInt16LE(28) & 16383] : kind === 'VP8X' ? [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1] : [(b.readUInt32LE(21) & 16383) + 1, ((b.readUInt32LE(21) >> 14) & 16383) + 1];
}
for (const [name, ratio, most] of [['nova-tour', '16/9', 12], ['nova-tour-mobile', '9/11', 6]]) {
  if (!ok(['.mp4', '.webp'].every((e) => existsSync(join(SITE, 'media', name + e))), `missing: media/${name}.mp4 or .webp`)) continue;
  let f; try { f = mp4(`media/${name}.mp4`); } catch (e) { bad.push(`${name}.mp4: ${e.message}`); continue; }
  const [w, h] = webp(`media/${name}.webp`), [a, b] = ratio.split('/').map(Number);
  ok(f.early, `${name}.mp4: cannot start before all of it is loaded (+faststart)`);
  ok(Math.abs(f.seconds - S.duration) < 0.1, `${name}.mp4: ${f.seconds} s, the script says ${S.duration}`);
  ok(f.sound, `${name}.mp4: no sound`);
  ok(f.mb < most, `${name}.mp4: ${f.mb.toFixed(1)} MB, more than ${most}`);
  ok(f.w * b === f.h * a && w === f.w && h === f.h, `${name}: film ${f.w}x${f.h}, first picture ${w}x${h}, the page shows ${ratio}`);
  ok(css.includes(`aspect-ratio:${ratio}`) && css.includes(`url(/media/${name}.webp)`), `nova.css: shape or first picture of ${name}`);
}
/* one film for each screen: page, style and script have to ask for the same screens */
const film = PAGES['/'].match(/<video[^>]*\sid="film-video"[\s\S]*?<\/video>/)?.[0] ?? '', player = tags(film, 'video')[0] ?? {}, sources = tags(film, 'source'), tall = sources[0]?.media;
ok(sources.length === 2 && sources[0].src === '/media/nova-tour-mobile.mp4' && sources[1].src === '/media/nova-tour.mp4' && !('media' in sources[1]), 'the film: first the tall one with its screens, then the wide one for all others');
ok(tall && css.includes(`@media ${tall}{`) && js.includes(`matchMedia('${tall}')`), 'index.html, nova.css and nova.js do not agree on who gets the tall film');
const side = js.match(/side=matchMedia\('([^']+)'\)/)?.[1];
ok(side && css.includes(`@media ${side}{`), 'nova.css and nova.js do not agree on when the buttons stand beside the film');
ok(!('autoplay' in player), 'the film: no autoplay (nova.js decides)');
ok(!player.poster || player.poster.startsWith('data:'), 'the film: no picture file in poster (a phone would load both)');
ok('controls' in player && player.preload === 'none', 'the film: controls without scripts, and no load before it is asked for');
const tracks = tags(film, 'track');
ok(tracks.length === 1 && tracks[0].src === '/media/nova-tour.vtt' && tracks[0].kind === 'captions' && tracks[0].srclang === 'en' && 'default' in tracks[0], 'the film: one English captions track, on by default');

/* ---- captions, chapters and the film in words say what the script says ---- */
const sec = (s) => s.split(':').reduce((n, x) => n * 60 + +x, 0), lines = S.scenes.flatMap((x) => x.lines);
const vtt = read('media/nova-tour.vtt').replace(/^\uFEFF/, '').replace(/\r/g, '');
ok(/^WEBVTT(?:[ \t][^\n]*)?\n\n/.test(vtt), 'nova-tour.vtt: does not start with WEBVTT and an empty line');
const cues = [...vtt.matchAll(/([\d:.]+) --> ([\d:.]+)\n(.+(?:\n.+)*)/g)].map((c) => [sec(c[1]), sec(c[2]), c[3]]);
ok(cues.length === lines.length, `nova-tour.vtt: ${cues.length} captions, the script has ${lines.length} lines`);
cues.forEach(([a, b, text], i) => ok(text === lines[i]?.text && Math.abs(a - lines[i].from) < 0.01 && Math.abs(b - lines[i].to) < 0.01 && a < b && b <= (cues[i + 1]?.[0] ?? S.duration) + 0.001, `nova-tour.vtt: caption ${i + 1}`));
const chapters = [...PAGES['/'].matchAll(/data-at="([\d.]+)">([^<]+)</g)].map((m) => [+m[1], m[2]]);
ok(JSON.stringify(chapters) === JSON.stringify(S.chapters.map((c) => [c.start, c.title])), 'index.html: the chapters are not those of the film');
const words = plain(PAGES['/features/'].split('id="film-text"')[1] ?? '');
for (const l of lines) ok(words.includes(l.text), `/features/#film-text: "${l.text}" is missing`);

for (const b of bad) console.log('- ' + b);
console.log(bad.length ? `${bad.length} problem${bad.length > 1 ? 's' : ''}` : `The site fits together: 2 pages, ${links} local links, 2 films, ${cues.length} captions.${demo ? '' : ' The demo is not built here: node tools/build-site.mjs'}`);
process.exitCode = bad.length ? 1 : 0;
