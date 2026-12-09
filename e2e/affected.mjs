#!/usr/bin/env node
/**
 * Affected tests: run only the e2e areas a change touches (map: e2e/areas.json).
 *
 *   npm run e2e:affected                     changes since origin/master (commits and uncommitted edits)
 *   npm run e2e:affected -- --base <ref>     changes since <ref>
 *   npm run e2e:affected -- --working        only uncommitted changes (and untracked files)
 *   npm run e2e:area -- windows sidebar      chosen areas (the @ is optional)
 *   npm run check:tags                       every test has @app/@demo and an area tag; the page parts in page/order.txt are all mapped
 *
 * Flags: --dry (print the selection and test counts, run nothing), --rust (also run `cargo test` for the
 * changed Rust modules; without it the command is printed), --no-e2e (with --rust: Rust only),
 * --no-check (skip the tag check, e.g. while a new spec is still a draft).
 * Anything after `--` that is left over goes to Playwright (e.g. --headed, -x).
 *
 * The smoke tests (@smoke) always run. A change the map cannot place (fixtures, config, Cargo.toml,
 * tauri.conf.json, an unknown file, a stale anchor) runs the full suite and says why.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoHelmHtml, partList } from '../tools/stitch.mjs';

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
const opt = { base: 'origin/master', working: false, dry: false, rust: false, e2e: true, area: null, check: false, pw: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--base') opt.base = argv[++i];
  else if (a === '--working') opt.working = true;
  else if (a === '--dry') opt.dry = true;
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
/** The parts of the page in order, each with its tags (html.parts of areas.json); errors when the two disagree or helm.html exists. */
export function pageParts(root = ROOT, map = MAP) {
  const errors = [];
  try { assertNoHelmHtml(root); } catch (e) { errors.push(e.message); }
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
function listTests(grep) {
  const args = [PW, 'test', '--list', '--reporter=json', '--project=app', '--project=demo'];
  if (grep) args.push('--grep', grep);
  const out = sh(process.execPath, args, { cwd: E2E });
  const json = JSON.parse(out.slice(out.indexOf('{')));
  const tests = [];
  const walk = (s, titles) => {
    for (const spec of s.specs ?? []) for (const t of spec.tests ?? [])
      tests.push({ file: spec.file, title: [...titles, spec.title].join(' > '), project: t.projectName, tags: spec.tags.map((x) => '@' + x.replace(/^@/, '')) });
    for (const c of s.suites ?? []) walk(c, s.title && !s.title.endsWith('.ts') ? [...titles, s.title] : titles);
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

/* ---- what changed: files, and the new-side line ranges of each hunk ---- */
function changes() {
  let from;
  if (opt.working) from = 'HEAD';
  else {
    if (sh('git', ['rev-parse', '--verify', '--quiet', opt.base], { allowFail: true }).trim() === '') fail(`Unknown base ${opt.base}.`);
    from = git('merge-base', opt.base, 'HEAD').trim();
  }
  const diff = git('-c', 'core.quotepath=false', 'diff', '-U0', '--no-color', '--no-ext-diff', from);
  const files = new Map();
  let cur = null;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) cur = null;
    else if (l.startsWith('--- a/')) cur = l.slice(6).trim();
    else if (l.startsWith('+++ ')) {
      if (l.startsWith('+++ b/')) cur = l.slice(6).trim();
      if (cur && !files.has(cur)) files.set(cur, []);
    } else if (l.startsWith('@@') && cur) {
      const m = /\+(\d+)(?:,(\d+))?/.exec(l);
      const s = +m[1], n = m[2] === undefined ? 1 : +m[2];
      files.get(cur).push(n === 0 ? [Math.max(1, s), s + 1] : [s, s + n - 1]);
    } else if (l.startsWith('Binary files ') && cur === null) {
      const m = / b\/(.+) differ$/.exec(l);
      if (m) files.set(m[1], []);
    }
  }
  for (const f of git('-c', 'core.quotepath=false', 'ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean)) files.set(f, null);
  return { from: opt.working ? 'HEAD (uncommitted changes)' : `${opt.base} (merge base ${from.slice(0, 7)})`, files };
}

const globRe = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*') + '$');
const RULES = MAP.files.map((r) => ({ ...r, re: globRe(r.glob) }));

function specTags(file) {
  const p = join(ROOT, file);
  if (!existsSync(p)) return [];
  return [...new Set([...readFileSync(p, 'utf8').matchAll(/@[a-z][\w-]*/g)].map((m) => m[0]).filter((t) => AREAS.includes(t)))];
}

/* ---- map changes to areas ---- */
export function select({ files }) {
  const tags = new Map(); // tag -> reasons
  const add = (t, why) => { if (!tags.has(t)) tags.set(t, new Set()); tags.get(t).add(why); };
  const full = [], none = [], rust = new Set(), stress = new Set();
  let rustAll = false;
  let page = null;
  for (const [file, hunks] of files) {
    const rule = RULES.find((r) => r.re.test(file));
    if (!rule) { full.push(`${file}: not in e2e/areas.json`); continue; }
    if (rule.stress) stress.add(file);
    if (rule.tags === 'none') { none.push(file); continue; }
    if (rule.tags === 'full') { full.push(`${file}: used by everything`); continue; }
    if (rule.tags === 'spec') { const t = specTags(file); if (!t.length) full.push(`${file}: no area tags found`); t.forEach((x) => add(x, file)); continue; }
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
  return { tags, full, none, rust, rustAll, stress };
}

/* ---- running ---- */
const grepFor = (tags) => `(?<![\\w-])(${tags.map((t) => t.replace(/[-]/g, '\\-')).join('|')})(?![\\w-])`;

function counts(grep) {
  const tests = listTests(grep);
  return { app: tests.filter((t) => t.project === 'app').length, demo: tests.filter((t) => t.project === 'demo').length };
}

function runE2E(tags) {
  const args = [PW, 'test', '--project=app', '--project=demo'];
  if (tags) args.push('--grep', grepFor(tags));
  const c = counts(tags ? grepFor(tags) : null);
  console.log(`\nTests: ${c.app} app + ${c.demo} demo = ${c.app + c.demo}${tags ? '' : ' (full suite)'}`);
  if (opt.dry) return 0;
  console.log(`> playwright test --project=app --project=demo${tags ? ` --grep "${grepFor(tags)}"` : ''} ${opt.pw.join(' ')}\n`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [...args, ...opt.pw], { cwd: E2E, stdio: 'inherit' });
  console.log(`\nE2E time: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return r.status ?? 1;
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
    process.exit(runE2E(opt.area));
  }

  if (!opt.noCheck) check();
  const ch = changes();
  const sel = select(ch);
  console.log(`\nChanges since ${ch.from}: ${ch.files.size} file(s)`);
  if (sel.none.length) console.log(`  no tests for: ${sel.none.join(', ')}`);
  let status = 0;
  if (sel.full.length) {
    console.log(`\nFull suite, because the map cannot place:\n  ${sel.full.join('\n  ')}`);
  } else {
    console.log(`\nAreas:`);
    for (const [t, why] of [...sel.tags].sort()) console.log(`  ${t.padEnd(13)} ${[...why].join('; ')}`);
    console.log(`  ${MAP.smoke.padEnd(13)} always`);
  }
  if (sel.rust.size || sel.rustAll) status = runRust(sel.rust, sel.rustAll) || status;
  if (sel.stress.size) console.log(`\nStress reminder: terminal, pty, watcher or search code changed (${[...sel.stress].join(', ')}).\n  Run \`npm run stress\` only when asked to.`);
  if (opt.e2e) status = runE2E(sel.full.length ? null : [...sel.tags.keys(), MAP.smoke]) || status;
  process.exit(status);
}
