/* Renders the voice of the 60-second Nova film (video/nova-social.json) with VoiceStudio, on this PC.

   node video/nova-voice.mjs                 render what is missing, build the master, check it
   node video/nova-voice.mjs --redo ask,team render these scenes again
   node video/nova-voice.mjs --seed team=7   render a scene with another seed (kept in the script)
   node video/nova-voice.mjs --check         check the script, its times and the captions: nothing is rendered or written

   Needs ffmpeg and ffprobe on PATH, and VoiceStudio running (its service\vs.ps1 start; stop it afterwards).
   The voice is one of VoiceStudio's saved voices. Their ids belong to this PC, so none is in the project: list them
   with GET http://127.0.0.1:3900/profiles and put one in NOVA_VOICE_PROFILE
   (PowerShell: $env:NOVA_VOICE_PROFILE = '<id>'). Without it, the reference take that is there is used again.
   The master, the captions and the times are replaced only when every check passed.
   Raw takes stay in video/out/nova-voice (git-ignored). The results go to video/social/voice, and the
   measured times into nova-social.json. Every scene copies the sound of one reference take, so the voice
   stays the same person from scene to scene. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(HERE, 'nova-social.json'), RAW = path.join(HERE, 'out/nova-voice'), OUT = path.join(HERE, 'social/voice');
const API = 'http://127.0.0.1:3900';
const REF = 'Now open the page, right beside your agents. Nova shows you what every one of them is doing.';
const args = process.argv.slice(2), opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] ?? '' : '');
const S = JSON.parse(fs.readFileSync(FILE, 'utf8')), V = S.voice;
const r2 = (n) => Math.round(n * 100) / 100;
const die = (m) => { console.error(m); process.exit(1); };

function run(name, a) {
  const r = spawnSync(name, a, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.error) die(r.error.code === 'ENOENT' ? name + ' is not on PATH' : `${name}: ${r.error.message}`);
  if (r.status !== 0) die(`${name}: ${(r.stderr || 'it was stopped').slice(-900)}`);
  return r;
}
const ff = (a) => run('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...a]).stderr;
function seconds(f) {
  const n = parseFloat(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).stdout);
  if (!Number.isFinite(n) || n <= 0) die('no length for ' + path.basename(f));
  return n;
}
const clock = (t) => { const ms = Math.round(t * 1000), p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`; };
const vtt = () => 'WEBVTT\n\n' + S.scenes.flatMap((s) => s.lines).map((l, i) => `${i + 1}\n${clock(l.from)} --> ${clock(l.to)}\n${l.text}\n`).join('\n');
/* what is wrong with the times in S: each line has a length, comes after the one before and stays inside its scene */
function badTimes() {
  const bad = [], num = Number.isFinite;
  for (const s of S.scenes) {
    let last = s.start;
    if (!num(s.voice?.from) || !num(s.voice?.to) || s.voice.from < s.start || s.voice.to > s.end - 0.15) bad.push(`${s.id}: the voice (${s.voice?.from} to ${s.voice?.to}) does not fit in ${s.start} to ${s.end}`);
    else if (s.voice.to <= s.voice.from || s.voice.from !== r2(s.start + s.voiceAt) || s.voice.from !== s.lines[0].from || s.voice.to !== s.lines.at(-1).to) bad.push(`${s.id}: the voice (${s.voice.from} to ${s.voice.to}) does not match voiceAt or its lines: render again`);
    for (const l of s.lines) {
      if (!num(l.from) || !num(l.to) || l.from < last || l.to <= l.from || l.to > s.end) bad.push(`${s.id}: "${l.say}" has no good time (${l.from} to ${l.to})`);
      if (num(l.to)) last = l.to;
    }
  }
  return bad;
}

/* ---- the script ---- */
if (Math.abs(S.scenes.reduce((n, s) => n + s.slot, 0) - S.duration) > 0.001) die('the slots do not add up to ' + S.duration + ' s');
if (/[\u2013\u2014]/.test(JSON.stringify(S))) die('the script has an en dash or an em dash');
for (const c of S.chapters) if (!S.scenes.some((s) => s.id === c.scene)) die('no scene ' + c.scene);
const MASTER = path.join(OUT, 'nova-voice.flac'), VTT = path.join(OUT, 'nova-voice.vtt');
const stored = JSON.stringify([S.scenes.map((s) => [s.start, s.end]), S.chapters.map((c) => c.start)]);
let at = 0;
for (const s of S.scenes) { s.start = r2(at); at += s.slot; s.end = r2(at); }
for (const c of S.chapters) c.start = S.scenes.find((s) => s.id === c.scene).start;
if (args.includes('--check')) {
  const bad = badTimes();
  if (stored !== JSON.stringify([S.scenes.map((s) => [s.start, s.end]), S.chapters.map((c) => c.start)])) bad.push('the scene or chapter times do not match the slots: render again');
  if (!bad.length && (!fs.existsSync(VTT) || fs.readFileSync(VTT, 'utf8').replace(/\r/g, '') !== vtt())) bad.push('the captions do not match the script: render again');
  if (!fs.existsSync(MASTER)) bad.push('there is no master');
  else if (Math.abs(seconds(MASTER) - S.duration) > 0.01) bad.push('the master is not ' + S.duration + ' s');
  if (bad.length) die(bad.join('\n'));
  console.log('the script, its times, the captions and the master agree');
  process.exit(0);
}
for (const p of opt('--seed').split(',').filter(Boolean)) {
  const [id, n] = p.split('='), s = S.scenes.find((x) => x.id === id);
  if (!s || !Number.isInteger(+n)) die('--seed takes scene=number');
  s.seed = +n;
}

/* ---- the takes ---- */
fs.mkdirSync(RAW, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
async function speak(file, fields, ref) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ language: 'en', num_step: V.steps, effect_preset: 'raw', wav_bits: 24, ...fields })) f.set(k, String(v));
  if (ref) f.set('ref_audio', new Blob([fs.readFileSync(ref)], { type: 'audio/wav' }), 'ref.wav');
  const res = await fetch(API + '/generate', { method: 'POST', body: f });
  if (!res.ok) die(`${path.basename(file)}: HTTP ${res.status} ${(await res.text()).slice(0, 400)}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}
async function words(file) {
  const f = new FormData();
  f.set('file', new Blob([fs.readFileSync(file)], { type: 'audio/wav' }), 'a.wav');
  for (const [k, v] of [['model', 'whisper-1'], ['language', 'en'], ['response_format', 'verbose_json'], ['timestamp_granularities[]', 'word']]) f.set(k, v);
  const res = await fetch(API + '/v1/audio/transcriptions', { method: 'POST', body: f });
  if (!res.ok) die(`transcription: HTTP ${res.status} ${(await res.text()).slice(0, 400)}`);
  return res.json();
}
const redo = new Set([...opt('--redo').split(','), ...opt('--seed').split(',').map((p) => p.split('=')[0])]);
const ref = path.join(RAW, 'reference.wav');
const kept = (f, key) => fs.existsSync(f) && fs.readFileSync(f, 'utf8') === key;
const refKeyFile = path.join(RAW, 'reference.key');
const voice = process.env.NOVA_VOICE_PROFILE || (fs.existsSync(ref) && fs.existsSync(refKeyFile) ? JSON.parse(fs.readFileSync(refKeyFile, 'utf8'))[0].profile_id : '');
if (!voice) die('no voice: put the id of a saved VoiceStudio voice in NOVA_VOICE_PROFILE (GET ' + API + '/profiles lists them)');
const refAsk = { text: REF, profile_id: voice, seed: V.seed, speed: 1 }, refKey = JSON.stringify([refAsk, V.steps]);
if (!fs.existsSync(ref) || !kept(refKeyFile, refKey)) { await speak(ref, refAsk); fs.writeFileSync(refKeyFile, refKey); }
/* part of every take's key: another reference means new takes */
const refHash = createHash('sha256').update(fs.readFileSync(ref)).digest('hex');

const norm = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
/* which heard word each written word is: the longest common run of words, in order */
function match(a, b) {
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0)), m = new Map();
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  for (let i = 0, j = 0; i < a.length && j < b.length;) if (a[i] === b[j]) m.set(i++, j++); else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  return m;
}
const heard = [], problems = [];
for (const s of S.scenes) {
  const raw = path.join(RAW, s.id + '.raw.wav'), wav = path.join(RAW, s.id + '.wav');
  const text = s.lines.map((l, i) => (l.tts ?? l.say) + (!s.lines[i + 1] ? '' : /,$/.test(l.say) ? ' ' : ` [pause ${V.pause}ms] `)).join('');
  const key = JSON.stringify([text, s.seed ?? V.seed, s.speed ?? V.speed, V.steps, REF, refHash]), keyFile = path.join(RAW, s.id + '.key');
  if (redo.has(s.id) || !fs.existsSync(raw) || !kept(keyFile, key)) {
    await speak(raw, { text, ref_text: REF, seed: s.seed ?? V.seed, speed: s.speed ?? V.speed }, ref);
    fs.writeFileSync(keyFile, key);
    fs.rmSync(path.join(RAW, s.id + '.heard.json'), { force: true });
  }
  /* the silence at both ends off, a little cleaning, 48 kHz for the film */
  const cut = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03';
  ff(['-i', raw, '-af', `${cut},areverse,${cut},areverse,highpass=f=70,deesser=i=0.25,afade=t=in:d=0.01,aresample=48000`, '-c:a', 'pcm_s24le', wav]);
  const long = seconds(wav), t0 = s.start + s.voiceAt;
  s.voice = { from: r2(t0), to: r2(t0 + long) };

  const heardFile = path.join(RAW, s.id + '.heard.json');
  if (!fs.existsSync(heardFile)) fs.writeFileSync(heardFile, JSON.stringify(await words(wav)));
  const w = JSON.parse(fs.readFileSync(heardFile, 'utf8')), list = (w.words ?? w.segments?.flatMap((g) => g.words ?? []) ?? []).flatMap((x) => norm(x.word ?? x.text).map((t) => ({ t, a: x.start, b: x.end })));
  const said = s.lines.flatMap((l, i) => norm(l.say).map((t) => ({ t, i }))), m = match(said.map((x) => x.t), list.map((x) => x.t));
  const missed = said.filter((_, i) => !m.has(i)).map((x) => x.t);
  heard.push({ scene: s.id, seconds: r2(long), heard: w.text.trim(), notHeard: missed });
  s.lines.forEach((l, i) => {
    const own = said.map((x, k) => [x, k]).filter(([x, k]) => x.i === i && m.has(k)).map(([, k]) => list[m.get(k)]);
    l.from = i ? (own.length ? r2(t0 + own[0].a) : null) : r2(t0);
    if (i === s.lines.length - 1) l.to = r2(t0 + long);
  });
  s.lines.forEach((l, i) => { if (s.lines[i + 1]) l.to = s.lines[i + 1].from; });
}

problems.push(...badTimes());
if (problems.length) { console.log(JSON.stringify({ heard, problems }, null, 1)); die('nothing was replaced'); }

/* ---- the master: every scene at its place, one level for all, exactly as long as the film ---- */
const mix = path.join(RAW, 'mix.wav'), master = path.join(RAW, 'master.flac');
ff([...S.scenes.flatMap((s) => ['-i', path.join(RAW, s.id + '.wav')]), '-filter_complex',
  S.scenes.map((s, i) => `[${i}]adelay=${Math.round(s.voice.from * 1000)}[a${i}]`).join(';') + ';' +
  S.scenes.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${S.scenes.length}:normalize=0,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=1.5,apad,atrim=0:${S.duration}[o]`,
  '-map', '[o]', '-ac', '1', '-c:a', 'pcm_s24le', mix]);
const LN = 'loudnorm=I=-16:TP=-1.5:LRA=11', loud = (f) => JSON.parse(ff(['-i', f, '-af', LN + ':print_format=json', '-f', 'null', '-']).match(/\{[^{}]*\}\s*$/m)[0]);
const q = loud(mix), gain = -16 - +q.input_i;
ff(['-i', mix, '-af', `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=0.8:level=0,aresample=48000`, '-sample_fmt', 's16', '-c:a', 'flac', master]);

/* ---- the check, then the results go to their place ---- */
const end = loud(master), gaps = [...ff(['-i', master, '-af', 'silencedetect=noise=-45dB:d=0.7', '-f', 'null', '-']).matchAll(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)].map((g) => ({ to: r2(+g[1]), seconds: r2(+g[2]) }));
if (Math.abs(seconds(master) - S.duration) > 0.01) problems.push('the master is not ' + S.duration + ' s');
if (!(Math.abs(+end.input_i + 16) < 1) || !(+end.input_tp < -1)) problems.push(`the level is off: ${end.input_i} LUFS, peak ${end.input_tp} dB`);
console.log(JSON.stringify({ seconds: seconds(master), KB: Math.round(fs.statSync(master).size / 1024), loudness: +end.input_i, peak: +end.input_tp, silences: gaps, heard, problems }, null, 1));
if (problems.length) die('nothing was replaced');
S.transcript = S.scenes.map((s) => s.lines.map((l) => l.text).join(' ')).join(' ');
fs.copyFileSync(master, MASTER);
fs.writeFileSync(VTT, vtt());
fs.writeFileSync(FILE, JSON.stringify(S, null, 2) + '\n');
