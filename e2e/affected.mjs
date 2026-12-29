#!/usr/bin/env node
/**
 * Affected tests: run only the e2e areas a change touches (map: e2e/areas.json).
 *
 *   npm run e2e:affected                     what changed since each test last passed (smart/memory.mjs); a test with no
 *                                            result yet: changes since origin/master
 *   npm run e2e:affected -- --base <ref>     changes since <ref>, whatever passed before
 *   npm run e2e:affected -- --working        only uncommitted changes (and untracked files), whatever passed before
 *   npm run e2e:full                         every test, the demo's twins too
 *   npm run e2e:area -- windows sidebar      chosen areas (the @ is optional)
 *   npm run check:tags                       every test has @app/@demo and an area tag; the page parts in page/order.txt are all mapped
 *
 * Flags: --dry (print the selection and test counts, run nothing), --rust (also run `cargo test` for the
 * changed Rust modules; without it the command is printed), --no-e2e (with --rust: Rust only),
 * --no-check (skip the tag check, e.g. while a new spec is still a draft).
 * Anything after `--` that is left over goes to Playwright (e.g. --headed, -x).
 *
 * The smoke tests (@smoke) run whenever anything runs. A change in a shared file (page/order.txt, lib.rs, commands.rs,
 * Cargo.toml) asks for the tags of the part or module it is about (smart/shared.mjs), and so does a new version number in
 * tauri.conf.json. A change nothing can place (fixtures, the rest of tauri.conf.json, an unknown file, start-up code) runs every area and says why.
 * A test that is the same in the app and the demo runs in the app; the demo runs its own, and the first twin of each file
 * (--twins: all of them). Files with a failure run once more on their own: a test that passes then is reported as
 * unreliable, and only what fails twice fails the run.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoNovaHtml, partList } from '../tools/stitch.mjs';
import { DIR, changed, keyOf, note, plan, recall, snapshot, snapshotAt, tidy } from './smart/memory.mjs';
import { SHARED, sharedChange } from './smart/shared.mjs';

const E2E = dirname(fileURLToPath(import.meta.url));
const ROOT = join(E2E, '..');
const MAP = JSON.parse(readFileSync(join(E2E, 'areas.json'), 'utf8'));
const AREAS = Object.keys(MAP.areas);
const KNOWN = new Set([...AREAS, '@app', '@demo', MAP.smoke]);
const PW = join(E2E, 'node_modules', '@playwright', 'test', 'cli.js');
/** Started from the command line (and not imported by a test)? */
const MAIN = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

/* ---- arguments ---- */
const argv = MAIN ? process.argv.slice(2) : [];
const opt = { base: null, full: false, twins: false, working: false, dry: false, rust: false, e2e: true, area: null, check: false, pw: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--base') opt.base = argv[++i];
  else if (a === '--working') opt.working = true;
  else if (a === '--dry') opt.dry = true;
  else if (a === '--full') opt.full = true;
  else if (a === '--twins') opt.twins = true;
  else if (a === '--rust') opt.rust = true;
  else if (a === '--no-e2e') opt.e2e = false;
  else if (a === '--check') opt.check = true;
  else if (a === '--no-check') opt.noCheck = true;
  else if (a === '--area') opt.area = [];
  else if (opt.area && !a.startsWith('-')) opt.area.push(a.startsWith('@') ? a : '@' + a);
  else opt.pw.push(a);
}

const sh = (cmd, args, o = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 << 20, ...o });
  if (r.status !== 0 && !o.allowFail) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.stderr || r.stdout}`);
  return r.stdout ?? '';
};
const git = (...args) => sh('git', args);
const fail = (msg) => { console.error(`\n${msg}`); process.exit(1); };

/* ---- page parts (page/order.txt) and what areas.json says about each ---- */
/** The parts of the page in order, each with its tags (html.parts of areas.json); errors when the two disagree or nova.html exists. */
export function pageParts(root = ROOT, map = MAP) {
  const errors = [];
  try { assertNoNovaHtml(root); } catch (e) { errors.push(e.message); }
  let listed = [];
  try { listed = partList(root); } catch (e) { errors.push(e.message); }
  const byFile = new Map();
  for (const p of map.html.parts ?? []) {
    if (byFile.has(p.file)) errors.push(`html.parts names ${p.file} twice`);
    byFile.set(p.file, p);
  }
  const inOrder = new Set(listed);
  for (const f of listed) if (!byFile.has(f)) errors.push(`page/${f} is in page/order.txt but has no entry in areas.json html.parts`);
  for (const f of byFile.keys()) if (!inOrder.has(f)) errors.push(`areas.json html.parts names ${f}, which is not in page/order.txt`);
  const parts = [];
  for (const f of listed) {
    const p = byFile.get(f);
    if (!p) continue;
    for (const t of p.tags) if (!(t in map.areas)) errors.push(`html.parts ${f} has unknown tag ${t}`);
    parts.push({ file: f, tags: p.tags, stress: !!p.stress });
  }
  return { parts, errors };
}

/** The tags a changed file under page/ asks for, or why it needs the full suite. */
export function tagsForChange(file, parts) {
  if (file === 'page/order.txt') return { full: 'page/order.txt: changes what the page is made of' };
  const part = parts.find((p) => file === 'page/' + p.file);
  if (part) return { tags: part.tags, stress: part.stress };
  return { full: `${file}: not a part listed in areas.json html.parts` };
}

/* ---- the tag check: every test has a world (@app/@demo) and an area tag, and only known tags ---- */
export function listTests(grep) {
  const args = [PW, 'test', '--list', '--reporter=json', '--project=app', '--project=demo'];
  if (grep) args.push('--grep', grep);
  const out = sh(process.execPath, args, { cwd: E2E });
  const json = JSON.parse(out.slice(out.indexOf('{')));
  const tests = [];
  // a file's own suite is named after the file; a describe's name belongs to the tests in it
  const walk = (s, above) => {
    const titles = s.title && !s.title.endsWith('.ts') ? [...above, s.title] : above;
    for (const spec of s.specs ?? []) for (const t of spec.tests ?? [])
      tests.push({ file: spec.file, title: [...titles, spec.title].join(' > '), titles: [...titles, spec.title], project: t.projectName, tags: spec.tags.map((x) => '@' + x.replace(/^@/, '')) });
    for (const c of s.suites ?? []) walk(c, titles);
  };
  json.suites.forEach((s) => walk(s, []));
  return tests.filter((t) => t.project === 'app' || t.project === 'demo');
}

/** The key a Rust file has in areas.json "rust": `<file>.rs` for src-tauri/src/<file>.rs, `<dir>/` for a file inside a module directory; with the cargo filter module (`nova_session`). */
export function rustKey(file) {
  const rel = file.replace(/^src-tauri\/src\//, '').split('/');
  return rel.length > 1 ? { key: rel[0] + '/', module: rel[0] } : { key: rel[0], module: rel[0].replace(/\.rs$/, '') };
}

/** The Rust files (the .rs files in src-tauri/src and one level below it) that have no key in areas.json "rust". */
export function rustUnmapped(files, rust = MAP.rust) {
  return files.filter((f) => !rust[rustKey(f).key]);
}

function check() {
  const errors = [];
  const { parts, errors: partErrors } = pageParts();
  errors.push(...partErrors);
  for (const t of MAP.html.head ?? []) if (!AREAS.includes(t)) errors.push(`html.head has unknown tag ${t}`);
  for (const [f, v] of Object.entries(MAP.rust)) if (v !== 'full') for (const t of v.tags) if (!AREAS.includes(t)) errors.push(`rust ${f}: unknown tag ${t}`);
  for (const f of rustUnmapped(sh('git', ['ls-files', 'src-tauri/src/*.rs', 'src-tauri/src/*/*.rs']).split('\n').filter(Boolean)))
    errors.push(`${f} is not in areas.json "rust" (key ${rustKey(f).key})`);
  const tests = listTests();
  for (const t of tests) {
    const where = `${t.file}: ${t.title}`;
    if (!t.tags.includes('@' + t.project)) errors.push(`${where}: listed in ${t.project} without @${t.project}`);
    if (!t.tags.some((x) => AREAS.includes(x))) errors.push(`${where}: no area tag (${t.tags.join(' ')})`);
    for (const x of t.tags) if (!KNOWN.has(x)) errors.push(`${where}: unknown tag ${x} (add it to areas.json "areas")`);
  }
  for (const p of ['app', 'demo']) if (!tests.some((t) => t.project === p && t.tags.includes(MAP.smoke))) errors.push(`no ${MAP.smoke} test in ${p}`);
  if (errors.length) fail(`Tag check failed:\n  ${errors.join('\n  ')}`);
  console.log(`Tag check: ${tests.length} tests, all with an area tag; ${parts.length} page parts in order.`);
  return tests;
}

/* ---- what changed ---- */
const globRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*') + '$');
const RULES = MAP.files.map((r) => ({ ...r, re: globRe(r.glob) }));

/** The Rust modules that use a crate (its name with underscores). */
function users(crate) {
  const dir = join(ROOT, 'src-tauri', 'src');
  return [...new Set(readdirSync(dir, { recursive: true }).map((f) => f.replace(/\\/g, '/')).filter((f) => f.endsWith('.rs') && new RegExp(`\\b${crate}\\b`).test(readFileSync(join(dir, f), 'utf8').replace(/^\s*\/\/.*$/gm, ''))).map((f) => rustKey('src-tauri/src/' + f).module))];
}

/* ---- map changes to areas ---- */
export function select({ files, was = {}, now = {} }) {
  const tags = new Map(); // tag -> reasons
  const add = (t, why) => { if (!tags.has(t)) tags.set(t, new Set()); tags.get(t).add(why); };
  const full = [], none = [], rust = new Set(), stress = new Set();
  const specs = new Set();
  let rustAll = false;
  let page = null;
  for (const file of files.keys()) {
    if (SHARED.includes(file) && was[file] != null) {
      const c = sharedChange(file, was[file], now[file], { rust: MAP.rust, parts: MAP.html.parts, commands: now['src-tauri/src/commands.rs'] ?? '', users });
      if (c.full) { full.push(`${file}: ${c.full}`); rustAll ||= file.startsWith('src-tauri/'); continue; }
      c.tags.forEach((x) => add(x, file));
      c.modules.forEach((m) => rust.add(m));
      continue;
    }
    const rule = RULES.find((r) => r.re.test(file));
    if (!rule) { full.push(`${file}: not in e2e/areas.json`); continue; }
    if (rule.stress) stress.add(file);
    if (rule.tags === 'none') { none.push(file); continue; }
    if (rule.tags === 'full') { full.push(`${file}: used by everything`); continue; }
    if (rule.tags === 'spec') { specs.add(file.replace(/^e2e\//, '')); continue; }
    if (rule.tags === 'rust') {
      const { key, module } = rustKey(file);
      const r = MAP.rust[key];
      if (!r || r === 'full') { full.push(`${file}: ${r ? 'shared by every command' : 'not in areas.json "rust"'}`); rustAll = true; continue; }
      rust.add(module);
      if (r.stress) stress.add(file);
      r.tags.forEach((x) => add(x, file));
      continue;
    }
    if (rule.tags === 'html') {
      page ??= pageParts();
      if (page.errors.length) { full.push(`${file}: areas.json html.parts is stale (${page.errors[0]})`); continue; }
      const r = tagsForChange(file, page.parts);
      if (r.full) { full.push(r.full); continue; }
      r.tags.forEach((x) => add(x, file));
      if (r.stress) stress.add(file);
      continue;
    }
    rule.tags.forEach((x) => add(x, file));
  }
  return { tags, full, none, rust, rustAll, stress, specs };
}

/* ---- running ---- */
const grepFor = (tags) => `(?<![\\w-])(${tags.map((t) => t.replace(/[-]/g, '\\-')).join('|')})(?![\\w-])`;

function counts(grep) {
  const tests = listTests(grep);
  return { app: tests.filter((t) => t.project === 'app').length, demo: tests.filter((t) => t.project === 'demo').length };
}

/** Runs chosen areas, as asked. */
function runArea(tags) {
  const c = counts(grepFor(tags));
  console.log(`\nTests: ${c.app} app + ${c.demo} demo = ${c.app + c.demo}`);
  if (opt.dry) return 0;
  return spawnSync(process.execPath, [PW, 'test', '--project=app', '--project=demo', '--grep', grepFor(tags), REPORT, ...opt.pw], { cwd: E2E, stdio: 'inherit' }).status ?? 1;
}

const RETRY_FILES = 15;
/* the list as always, and the memory of what passed */
const REPORT = `--reporter=list,${join(E2E, 'smart', 'reporter.mjs')}`;
const line = (t) => `[${t.project}] \u203a ${t.file} \u203a ${t.titles.join(' \u203a ')}`;
const named = (l, n = 20) => l.slice(0, n).map((t) => `  [${t.project}] ${t.file}: ${t.title}`).join('\n') + (l.length > n ? `\n  and ${l.length - n} more` : '');

/** Playwright on a list of tests; gives what has no good result after it. */
function runList(name, lines, tests, extra) {
  mkdirSync(DIR, { recursive: true });
  const file = join(DIR, `${name}.txt`), run = `${Date.now()}`;
  writeFileSync(file, lines.join('\n') + '\n');
  const code = spawnSync(process.execPath, [PW, 'test', '--project=app', '--project=demo', '--test-list', file, REPORT, ...extra], { cwd: E2E, stdio: 'inherit', env: { ...process.env, NOVA_E2E_RUN: run } }).status ?? 1;
  const got = new Map(recall().all.filter((r) => r.run === run).map((r) => [r.k, r]));
  return { code, got, failed: tests.filter((t) => got.get(keyOf(t))?.ok === false), missing: tests.filter((t) => !got.has(keyOf(t))) };
}

function runTests(p) {
  const n = (w) => p.run.filter((t) => t.project === w).length;
  console.log(`\nTests: ${n('app')} app + ${n('demo')} demo = ${p.run.length}${p.left.length ? ` (${p.left.length} demo twins of app tests left out)` : ''}`);
  if (opt.dry || !p.run.length) return 0;
  const t0 = Date.now(), done = (code) => { console.log(`\nE2E time: ${((Date.now() - t0) / 1000).toFixed(0)} s`); tidy(); return code; };
  const a = runList('run', p.run.map(line), p.run, opt.pw);
  // a twin that the app skips has to run in the demo after all
  const back = p.left.filter((t) => a.got.get(keyOf(p.twinOf(t)))?.skip);
  const again = [...a.failed, ...a.missing, ...back];
  if (!again.length) return done(a.code);
  const files = new Set(again.map((t) => `${t.project} ${t.file}`));
  if (files.size > RETRY_FILES) {
    console.log(`\n${a.failed.length} failed and ${a.missing.length} have no result, in ${files.size} files: too many to try again.\n${named([...a.failed, ...a.missing])}`);
    return done(1);
  }
  console.log(`\nOnce more, on their own: ${files.size} file(s) with ${a.failed.length} failed, ${a.missing.length} without a result${back.length ? `, ${back.length} the app skips` : ''}.\n`);
  // app tests of a file build on each other: the whole file; the demo starts fresh for each test
  const lines = [...new Set(again.map((t) => (t.project === 'app' ? `[app] \u203a ${t.file}` : line(t))))];
  const whole = new Set(again.filter((t) => t.project === 'app').map((t) => t.file));
  const b = runList('again', lines, [...new Set([...again, ...p.run.filter((t) => t.project === 'app' && whole.has(t.file))])], [...opt.pw, '--workers=2']);
  const shaky = a.failed.filter((t) => b.got.get(keyOf(t))?.ok);
  const first = (t) => a.got.get(keyOf(t))?.err;
  shaky.forEach((t) => note({ ...b.got.get(keyOf(t)), shaky: true, err: first(t) }));
  if (shaky.length) console.log(`\nUnreliable: failed, then passed on their own (${shaky.length}):\n${named(shaky, 40)}\n\nWhy each failed the first time (kept in e2e/.memory/results.jsonl):\n${shaky.map((t) => `  ${t.title}\n    ${(first(t) ?? 'not known').split('\n').join('\n    ')}`).join('\n')}`);
  const bad = [...b.failed, ...b.missing];
  if (bad.length) console.log(`\nFAILED (${bad.length}):\n${named(bad, 40)}`);
  return done(bad.length ? 1 : 0);
}

function runRust(mods, all) {
  const filters = all ? [] : [...mods].sort().map((m) => `${m}::`);
  const args = ['test', '--manifest-path', 'src-tauri/Cargo.toml', '--lib', ...(filters.length ? ['--', ...filters] : [])];
  console.log(`Rust: cargo ${args.join(' ')}`);
  if (!opt.rust || opt.dry) return 0;
  return spawnSync('cargo', args, { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
}

/* ---- main ---- */
if (MAIN) main();

function main() {
  if (opt.check) { check(); process.exit(0); }

  if (opt.area) {
    const bad = opt.area.filter((t) => !AREAS.includes(t) && t !== MAP.smoke);
    if (!opt.area.length || bad.length) fail(`Pick areas from: ${AREAS.map((t) => t.slice(1)).join(' ')}${bad.length ? `\nUnknown: ${bad.join(' ')}` : ''}`);
    console.log(`Areas: ${opt.area.join(' ')}`);
    process.exit(runArea(opt.area));
  }

  const tests = opt.noCheck ? listTests() : check();
  if (opt.full) { console.log('\nEvery test, as asked.'); process.exit(runTests({ run: tests, left: [] })); }

  const now = snapshot(), since = (snap) => select({ files: new Map(changed(snap, now).map((f) => [f, null])), was: snap.text, now: now.text });
  const ref = opt.working ? 'HEAD' : git('merge-base', opt.base ?? 'origin/master', 'HEAD').trim();
  const base = snapshotAt(ref), all = since(base);
  // asked for a base: what passed before does not count
  const mem = opt.base || opt.working ? { last: new Map(), snap: () => null } : recall();
  const asked = new Map();
  const need = (snap) => { const x = snap.id === base.id ? all : since(snap); asked.set(snap.id, x); return { full: x.full.length > 0, tags: new Set(x.tags.keys()), specs: x.specs }; };
  const p = plan(tests, mem, { need, base, smoke: MAP.smoke, twins: opt.twins });

  console.log(`\n${tests.length} tests: ${p.why.fresh} have nothing to test, ${p.why.changed} are asked for by a change, ${p.why.failed} failed last time${p.why.unknown ? `, ${p.why.unknown} have no result yet` : ''}.`);
  const full = new Set(), why = new Map(), specs = new Set();
  // the reasons of the few tests without a result (everything since the last push) would hide the others
  if (p.why.unknown < tests.length / 10) asked.delete(base.id);
  for (const x of asked.values()) {
    x.full.forEach((f) => full.add(f));
    x.specs.forEach((f) => specs.add(f));
    for (const [t, w] of x.tags) why.set(t, new Set([...(why.get(t) ?? []), ...w]));
  }
  if (full.size) console.log(`\nEvery area, because the map cannot place:\n  ${[...full].join('\n  ')}`);
  if (why.size) console.log(`\nAreas:\n${[...why].sort().map(([t, w]) => `  ${t.padEnd(13)} ${[...w].join('; ')}`).join('\n')}`);
  if (specs.size) console.log(`\nChanged tests: ${[...specs].join(', ')}`);
  let status = 0;
  if (all.rust.size || all.rustAll) status = runRust(all.rust, all.rustAll) || status;
  if (all.stress.size) console.log(`\nStress reminder: terminal, pty, watcher or search code changed (${[...all.stress].join(', ')}).\n  Run \`npm run stress\` only when asked to.`);
  if (opt.e2e) status = runTests(p) || status;
  process.exit(status);
}
