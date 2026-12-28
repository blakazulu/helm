/**
 * What passed, and on which code. A snapshot is the hash of every file of the repo (and the text of the shared ones); each
 * test remembers the snapshot it last passed on. A test is needed again only when a change since then asks for it.
 * Kept in e2e/.memory (git-ignored): `snap-<id>.json`, and `results.jsonl`, one line per result, the last one counts.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHARED } from './shared.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DIR = process.env.NOVA_E2E_MEMORY || join(ROOT, 'e2e', '.memory');
const RESULTS = 'results.jsonl';

const git = (args, input) => {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: ROOT, encoding: 'utf8', input, maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr}`);
  return r.stdout;
};
const withId = (files, text) => ({ id: createHash('sha1').update(JSON.stringify(Object.entries(files).sort())).digest('hex').slice(0, 12), files, text });

/** The repo's files as they are now. */
export function snapshot() {
  const list = [...new Set(git(['ls-files', '--cached', '--others', '--exclude-standard']).split('\n'))].filter((f) => f && existsSync(join(ROOT, f))).sort();
  const hash = git(['hash-object', '--stdin-paths'], list.join('\n')).trim().split('\n');
  const text = Object.fromEntries(SHARED.filter((f) => existsSync(join(ROOT, f))).map((f) => [f, readFileSync(join(ROOT, f), 'utf8')]));
  return withId(Object.fromEntries(list.map((f, i) => [f, hash[i]])), text);
}

/** The repo's files at a commit. */
export function snapshotAt(ref) {
  const files = {};
  for (const l of git(['ls-tree', '-r', ref]).split('\n')) { const m = /^\d+ blob (\w+)\t(.+)$/.exec(l); if (m) files[m[2]] = m[1]; }
  return withId(files, Object.fromEntries(SHARED.filter((f) => files[f]).map((f) => [f, git(['show', `${ref}:${f}`])])));
}

export const changed = (a, b) => [...new Set([...Object.keys(a.files), ...Object.keys(b.files)])].filter((f) => a.files[f] !== b.files[f]).sort();

export function keep(snap, dir = DIR) {
  mkdirSync(dir, { recursive: true });
  const f = join(dir, `snap-${snap.id}.json`);
  if (!existsSync(f)) writeFileSync(f, JSON.stringify(snap));
}
export const note = (r, dir = DIR) => { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, RESULTS), JSON.stringify(r) + '\n'); };

/** `{ last: Map(key -> result), all: [result], snap(id) }`. A line cut off by a crash is skipped. */
export function recall(dir = DIR) {
  const all = [], last = new Map(), snaps = new Map(), f = join(dir, RESULTS);
  for (const l of existsSync(f) ? readFileSync(f, 'utf8').split('\n') : []) { try { const r = JSON.parse(l); all.push(r); last.set(r.k, r); } catch { /* cut off, or empty */ } }
  return { all, last, snap(id) {
    if (!snaps.has(id)) { const p = join(dir, `snap-${id}.json`); let s = null; try { s = JSON.parse(readFileSync(p, 'utf8')); } catch { /* gone */ }
      // kept before a file became a shared one: its text comes from git, when it was committed
      for (const n of s ? SHARED : []) if (s.files[n] && s.text && s.text[n] == null) try { s.text[n] = git(['cat-file', 'blob', s.files[n]]); } catch { /* never committed */ }
      snaps.set(id, s); }
    return snaps.get(id);
  } };
}

/** Keeps the last result of each test, the results of unreliable ones, and only the snapshots still in use. */
export function tidy(dir = DIR) {
  const { last, all } = recall(dir);
  if (all.length < 20_000) return;
  const f = join(dir, RESULTS), rows = [...all.filter((r) => r.shaky).slice(-500), ...last.values()];
  writeFileSync(f + '.tmp', rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); renameSync(f + '.tmp', f);
  const used = new Set(rows.map((r) => `snap-${r.s}.json`));
  for (const n of readdirSync(dir)) if (n.startsWith('snap-') && !used.has(n)) rmSync(join(dir, n));
}

export const keyOf = (t) => `${t.project}|${t.file}|${t.title}`;
const twinName = (t) => `${t.file}|${t.title.replace(/\b(app|demo)\b/g, '*')}`;

/**
 * The tests to run. `need(snap)` says what the change since a snapshot asks for: `{ full, tags: Set, specs: Set }`.
 * `base` is the snapshot for a test that has no result yet. An app test brings its whole file (one app per file: later
 * tests build on earlier ones). A demo test with a twin in the app is left out, but for the first of each file.
 */
export function plan(tests, mem, { need, base, smoke = '@smoke', twins = false }) {
  const asks = new Map(), why = { failed: 0, changed: 0, fresh: 0, unknown: 0 };
  const ask = (s) => { if (!asks.has(s.id)) asks.set(s.id, need(s)); return asks.get(s.id); };
  const app = new Map(tests.filter((t) => t.project === 'app').map((t) => [twinName(t), t]));
  // demo tests that the app covers: the app's result is theirs, and they stay out
  const covered = new Map(), first = new Set();
  for (const t of tests) {
    const twin = t.project === 'demo' && !twins && app.get(twinName(t));
    if (!twin || mem.last.get(keyOf(twin))?.skip) continue;
    if (first.has(t.file) && !t.tags.includes(smoke)) covered.set(t, twin);
    first.add(t.file);
  }
  const hit = new Set();
  for (const t of tests) {
    const r = mem.last.get(keyOf(covered.get(t) ?? t));
    if (r && !r.ok) { why.failed++; hit.add(t); continue; }
    if (!r) why.unknown++;
    const n = ask((r && mem.snap(r.s)) || base);
    if (n.full || n.specs.has(t.file) || t.tags.some((x) => n.tags.has(x))) { why.changed++; hit.add(t); } else why.fresh++;
  }
  if (!hit.size) return { run: [], left: [], why };
  const files = new Set([...hit].filter((t) => t.project === 'app').map((t) => t.file));
  const run = tests.filter((t) => t.tags.includes(smoke) || (t.project === 'app' ? files.has(t.file) : hit.has(t) && !covered.has(t)));
  return { run, left: [...covered.keys()].filter((t) => hit.has(t)), why, twinOf: (t) => covered.get(t) };
}
