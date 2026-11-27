#!/usr/bin/env node
/**
 * npm run stress -- [--minutes 60] [--only soak,flood,churn,disk,search,failure,uptime] [--flood-minutes 10]
 *                    [--big 100000] [--exe path\to\helm.exe] [--build] [--sample 15] [--detached]
 *
 * Runs the stress and soak scenarios (e2e/stress/stress.spec.ts) on a release build of
 * Helm in sandbox mode. Without --exe it uses src-tauri/target/perf/release/helm.exe, and
 * builds it first when it is missing or with --build (cargo tauri build --no-bundle with
 * the test config; no installer). Results: e2e/test-results/stress/<time>-<scenario>/
 * (page.csv, proc.csv, the app's log) and <scenario>.json summaries. --detached: the soak
 * runs with no DevTools client attached (Playwright's own agents keep network data and
 * scripts in the page), measuring only the processes until it reconnects at the end.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const ALL = ['soak', 'flood', 'churn', 'disk', 'search', 'failure', 'uptime'];
const only = (opt('only', ALL.join(',')) || '').split(',').filter(Boolean);
for (const s of only) if (!ALL.includes(s)) throw new Error(`unknown scenario ${s} (one of ${ALL.join(', ')})`);

const perfExe = path.join(repo, 'src-tauri', 'target', 'perf', 'release', 'helm.exe');
const exe = opt('exe', perfExe);
if (exe === perfExe && (args.includes('--build') || !fs.existsSync(perfExe))) {
  console.log('[stress] building the release test build (no installer)');
  const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
  const r = spawnSync('cargo', ['tauri', 'build', '--no-bundle', '--config', path.join(repo, 'e2e', 'tauri.e2e.json')], {
    cwd: path.join(repo, 'src-tauri'),
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, PATH: `${cargoBin}${path.delimiter}${process.env.PATH}`, CARGO_TARGET_DIR: path.join(repo, 'src-tauri', 'target', 'perf') },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const env = {
  ...process.env,
  HELM_E2E_EXE: exe,
  HELM_STRESS_MINUTES: opt('minutes', '60'),
  HELM_STRESS_FLOOD_MIN: opt('flood-minutes', '10'),
  HELM_STRESS_BIG: opt('big', '100000'),
  HELM_STRESS_SAMPLE_S: opt('sample', '15'),
  HELM_STRESS_DETACHED: args.includes('--detached') ? '1' : '',
};
const grep = only.map((s) => `@${s}`).join('|');
const r = spawnSync('npx', ['playwright', 'test', '--project=stress', '--workers=1', '--grep', `"${grep}"`], { cwd: path.join(repo, 'e2e'), stdio: 'inherit', shell: true, env });
process.exit(r.status ?? 1);
