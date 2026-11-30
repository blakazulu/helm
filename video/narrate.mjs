/* Renders the Helm video's narration, one WAV per scene, from video/script.json with VoiceStudio.

   node video/narrate.mjs <profile-id> <output-folder> [seed]

   Needs the VoiceStudio service running (service\vs.ps1 start). The voice is a profile id from GET /profiles. */
import fs from 'node:fs';
import path from 'node:path';
import { HERE } from './lib.mjs';

const [profile, outDir, seedArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!profile || !outDir) {
  console.log('usage: node video/narrate.mjs <profile-id> <output-folder> [seed]');
  process.exit(1);
}
const API = 'http://127.0.0.1:3900';
const script = JSON.parse(fs.readFileSync(path.join(HERE, process.argv.includes('--short') ? 'script-60.json' : 'script.json'), 'utf8'));
fs.mkdirSync(outDir, { recursive: true });

for (let i = 0; i < script.scenes.length; i++) {
  const scene = script.scenes[i];
  const form = new FormData();
  form.set('text', scene.narration);
  form.set('profile_id', profile);
  form.set('language', 'en');
  form.set('speed', '1.08');
  form.set('num_step', '64');
  form.set('seed', seedArg ?? '101');
  form.set('wav_bits', '24');
  const res = await fetch(`${API}/generate`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`scene ${scene.id}: HTTP ${res.status} ${await res.text()}`);
  const name = `${String(i + 1).padStart(2, '0')}-${scene.id}.wav`;
  fs.writeFileSync(path.join(outDir, name), Buffer.from(await res.arrayBuffer()));
  console.log('wrote', name);
}
