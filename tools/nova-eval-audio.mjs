// Makes the speech for Nova AI's routing eval (src-tauri/src/nova_eval.rs, NOVA_ROUTE_AUDIO) with the
// local VoiceStudio service: one WAV per case and turn, <out>/<case>.<turn>.wav, spoken from the
// case's `say` line (else its text) in src-tauri/tests/fixtures/nova/eval-cases.json.
//
// Two designed voices per language (a man and a woman, fixed seeds), taking turns case by case;
// --swap gives every case the other voice, so two folders cover both voices on every case.
// Start VoiceStudio first (its service\vs.ps1 start) and stop it when done.
//
// Every clip made is checked with VoiceStudio's Whisper: a take whose transcript has fewer than
// half of the line's words (the voice model sometimes gives noise or a wrong language) is made
// again with another seed, up to 4 takes; the best one is kept. --check checks the clips that
// are there already the same way and remakes the bad ones.
//
//   node tools/nova-eval-audio.mjs --out <folder> [--swap] [--only <part of a name>] [--force]
//     [--check] [--url http://127.0.0.1:3900]
//
// Keep the audio out of the repo. Files that are there already are kept unless --force.
// Hebrew lines are spoken from `say` with points (nikud): without them the voice misreads them.
// A turn that starts with "Nova notes: " (a cue) gets no file: the eval sends it as text.

import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { Blob } from 'node:buffer';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const CASES = join(here, '..', 'src-tauri', 'tests', 'fixtures', 'nova', 'eval-cases.json');

/* the voices: VoiceStudio design tags (gender, age, pitch, accent) and a seed each */
const VOICES = {
  en: [
    { id: 'en-man', instruct: 'male, middle-aged, moderate pitch, american accent', seed: 1101 },
    { id: 'en-woman', instruct: 'female, young adult, moderate pitch, american accent', seed: 2202 },
  ],
  he: [
    { id: 'he-man', instruct: 'male, middle-aged, low pitch', seed: 3303 },
    { id: 'he-woman', instruct: 'female, young adult, moderate pitch', seed: 4404 },
  ],
};

function arg(name, dflt) {
  const i = process.argv.indexOf(name);
  return i < 0 ? dflt : process.argv[i + 1];
}
const flag = (name) => process.argv.includes(name);

const out = arg('--out');
if (!out) {
  console.error('usage: node tools/nova-eval-audio.mjs --out <folder> [--swap] [--only <name part>] [--force]');
  process.exit(2);
}
const url = arg('--url', 'http://127.0.0.1:3900');
const only = arg('--only', '');
const swap = flag('--swap');
const force = flag('--force');
const check = flag('--check');
const TAKES = 4;

const exists = (p) => access(p).then(() => true, () => false);

/* words for the check: lower case, Hebrew points and punctuation dropped */
const words = (s) => s.toLowerCase().replace(/[֑-ׇ]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/* how much of the line Whisper hears in a take: the share of the line's words in its transcript */
async function heard(body, text, lang) {
  const form = new FormData();
  form.set('file', new Blob([body], { type: 'audio/wav' }), 'take.wav');
  form.set('model', 'whisper-1');
  form.set('language', lang);
  form.set('response_format', 'text');
  const res = await fetch(url + '/v1/audio/transcriptions', { method: 'POST', body: form });
  if (!res.ok) throw new Error(`transcription failed (${res.status})`);
  const got = new Set(words(await res.text()));
  const want = words(text);
  return want.length ? want.filter((w) => got.has(w)).length / want.length : 1;
}

async function say(text, lang, voice, seed) {
  const form = new FormData();
  form.set('text', text);
  form.set('instruct', voice.instruct);
  form.set('language', lang);
  form.set('seed', String(seed));
  form.set('speed', '1.0');
  form.set('effect_preset', 'raw');
  form.set('wav_bits', '16');
  const res = await fetch(url + '/generate', { method: 'POST', body: form });
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok) throw new Error(`generate failed (${res.status}): ${body.toString('utf8').slice(0, 300)}`);
  if (body.subarray(0, 4).toString('latin1') !== 'RIFF') throw new Error('the answer is not a WAV file');
  return { body, seconds: Number(res.headers.get('x-audio-duration') || 0) };
}

const { cases } = JSON.parse(await readFile(CASES, 'utf8'));
await mkdir(out, { recursive: true });
const used = {};
const count = { en: 0, he: 0 };
let made = 0, kept = 0, weak = 0;
for (const c of cases) {
  const lang = c.name.endsWith('-he') ? 'he' : 'en';
  const k = count[lang]++;
  const voice = VOICES[lang][(k + (swap ? 1 : 0)) % 2];
  used[c.name] = voice.id;
  if (only && !c.name.includes(only)) continue;
  for (let i = 0; i < c.turns.length; i++) {
    const file = join(out, `${c.name}.${i}.wav`);
    const text = (c.say && c.say[i]) || c.turns[i];
    // a cue (Rust's CUE_PREFIX, the n-cue-name cases) is Nova's note, never spoken: the eval sends it as text
    if (c.turns[i].startsWith('Nova notes: ')) continue;
    if (!force && (await exists(file))) {
      if (!check || (await heard(await readFile(file), text, lang)) >= 0.5) { kept++; continue; }
    }
    let best = null;
    for (let t = 0; t < TAKES; t++) {
      const seed = voice.seed + t * 7919;
      const take = await say(text, lang, voice, seed);
      take.score = await heard(take.body, text, lang);
      take.seed = seed;
      if (!best || take.score > best.score) best = take;
      if (take.score >= 0.5) break;
    }
    await writeFile(file, best.body);
    made++;
    if (best.score < 0.5) weak++;
    console.log(`${c.name}.${i} ${voice.id} seed ${best.seed} heard ${Math.round(best.score * 100)}% ${best.seconds ? best.seconds.toFixed(1) + ' s' : ''}`);
  }
}
await writeFile(join(out, 'voices.json'), JSON.stringify({ swap, voices: VOICES, cases: used }, null, 1));
console.log(`made ${made}, kept ${kept}, weak ${weak} (under half the words heard), in ${out}`);
